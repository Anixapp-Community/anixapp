import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Run the actual HLS error handlers without a decoder, browser or network.
const fakeHls = `
  export default class Hls {
    static isSupported() { return true; }
    static ErrorDetails = {};
    static ErrorTypes = { NETWORK_ERROR: 'network' };
    static Events = { MANIFEST_PARSED: 'ready', ERROR: 'error', FRAG_LOADED: 'fragment' };
    stopped = 0;
    started = 0;
    startLoad() { this.started++; }
    on(name, fn) { this[name] = fn; }
    off(name) { delete this[name]; }
    loadSource(url) { this.url = url; }
    attachMedia() {}
    stopLoad() { this.stopped++; }
  }
  export class UpscaleController { stop() {} }
  export class SurroundController { dispose() {} }
  export const notifyHistoryChanged = () => {};
  export const isLocalMediaUrl = () => false;
  export const prefetchEpisodeUrl = () => {};
  export const resolveEpisodeUrlCached = () => {};
  export const invalidateEpisodeUrlCache = () => {};
  export const buildHlsConfig = () => ({});
  export const isTvMode = () => globalThis.window?.electron?.isTv === true;
  export const isDashUrl = () => false;
  export const isHlsUrl = () => true;
  export const canRetryViaProxy = url => url.startsWith('https://cdn.test/');
  export const mediaTicketUrl = url => url.startsWith('https://api.test/api/anixapp-proxy/media?t=') ? url : null;
`;
const output = await build({
  stdin: { contents: `
    export * from './src/views/Watch/core/hls-engine';
    export { PlayerCore } from './src/views/Watch/core/PlayerCore';
  `, resolveDir: process.cwd() }, bundle: true, format: 'esm', write: false,
  plugins: [{ name: 'fake-hls', setup(builder) {
    builder.onResolve({ filter: /^(hls\.js|dashjs)$|\/(hls-config|_utils|tv|anixapp-proxy|upscale|surround-audio|url-cache|local-media-url|favorites-events)$/ }, args =>
      ({ path: args.path, namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: fakeHls }));
  } }],
});
const engine = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
const ticket = 'https://api.test/api/anixapp-proxy/media?t=test&fmt=m3u8';
const video = () => ({ pause() {}, load() {}, removeAttribute() {} });
const denied = { type: 'network', response: { code: 401 } };

test('a burst of expired segment responses requests one fresh ticket without switching nodes', () => {
  const el = video();
  const events = [];
  engine.swapMediaSource(el, ticket, { onFatal: kind => events.push(kind) });
  const hls = engine.getAttachedHls(el);
  hls.error('error', { ...denied, fatal: false });
  assert.deepEqual(events, ['refresh-ticket']);
  for (let i = 0; i < 12; i++) hls.error('error', { ...denied, fatal: true });
  assert.deepEqual(events, ['refresh-ticket']);
  assert.equal(hls.stopped, 1);
  const old = hls.error;
  engine.swapMediaSource(el, ticket + '&new', { forceNew: true, onFatal: kind => events.push(kind) });
  old('error', { ...denied, fatal: true });
  assert.equal(events.length, 1);
  engine.getAttachedHls(el).error('error', { ...denied, fatal: true });
  assert.deepEqual(events, ['refresh-ticket', 'refresh-ticket']);
});

test('a direct CDN denial still follows normal CDN recovery', () => {
  const el = video();
  const events = [];
  engine.swapMediaSource(el, 'https://cdn.test/playlist.m3u8', { onFatal: kind => events.push(kind) });
  engine.getAttachedHls(el).error('error', { ...denied, fatal: true });
  assert.deepEqual(events, ['reresolve']);
});

test('stall checks and media events cannot restart a denied playlist during a slow refresh', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const core = new engine.PlayerCore();
  t.after(() => core.destroy());
  const el = core.video = Object.assign(new EventTarget(), video(), { currentTime: 42, paused: false, readyState: 1 });
  core.setOrigEpisodeUrl('https://cdn.test/episode');
  const refresh = [];
  const play = url => core.applySource({ url, useVideo: true, syncPlaybackRate() {},
    onReresolve: (...args) => refresh.push(args), onFallback: () => assert.fail('unexpected fallback') });
  play(ticket);
  t.mock.timers.tick(6_000);
  const old = engine.getAttachedHls(el);
  old.error('error', { ...denied, response: { code: 403 }, fatal: true });
  t.mock.timers.tick(11_000);
  assert.equal(old.started, 0, 'stall watcher restarted the expired URL');
  el.dispatchEvent(new Event('error'));
  t.mock.timers.tick(4_000);
  assert.deepEqual(refresh, [[42, false, 'refresh-ticket']]);
  play(ticket + '&new');
  t.mock.timers.tick(12_000);
  assert.equal(engine.getAttachedHls(el).started, 1, 'new generation must retain stall recovery');
});

test('TV lets a large HLS fragment finish but recovers if the transfer stops', t => {
  globalThis.window = { electron: { isTv: true } };
  t.after(() => { delete globalThis.window; });
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const core = new engine.PlayerCore();
  t.after(() => core.destroy());
  const el = core.video = Object.assign(new EventTarget(), video(), {
    currentTime: 0, paused: false, readyState: 0,
  });
  const url = 'https://video.test/2160.m3u8';
  core.setOrigEpisodeUrl(url);
  const retries = [];
  core.applySource({ url, useVideo: true, manualHeight: '2160', syncPlaybackRate() {},
    onReresolve: at => retries.push(at), onFallback: () => assert.fail('unexpected fallback') });
  const hls = engine.getAttachedHls(el);
  const stats = { loaded: 16_000_000 };
  hls.inFlightFragments = { main: { frag: { stats } } };
  t.mock.timers.tick(6_500);
  assert.deepEqual(retries, [], 'still receiving first fragment at the startup deadline');
  el.videoHeight = 2160;
  el.readyState = 4;
  el.dispatchEvent(new Event('playing'));
  el.currentTime = 4;
  stats.loaded = 1_000_000;
  t.mock.timers.tick(6_000);
  stats.loaded += 8_000_000;
  t.mock.timers.tick(6_000);
  assert.equal(hls.started, 0, 'startLoad would abort the in-flight fragment');
  t.mock.timers.tick(6_000);
  assert.equal(hls.started, 1, 'no bytes or playback progress for a full tick');
  assert.deepEqual(retries, []);
});
