import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createDubberCatalog } from '../electron/lib/dubber-catalog.mjs';
import { formatDownloadError } from '../electron/lib/download-errors.js';
import { fetchDirectDownload, directDownloadUrl, directMediaUrl, downloadHeaders, isDirectCorsMedia } from '../electron/lib/direct-media.mjs';

// The same source used by the renderer, with no Vite startup, live credentials or network.
const bundle = (await build({
  stdin: { contents: `
    export * from './src/views/Watch/_utils.ts';
    export * from './src/views/Watch/core/url-cache.ts';
    export * from './src/views/Watch/core/cdn-route.ts';
    export * from './src/views/Watch/core/PlayerCore.ts';
    export * from './src/utils/player-startup.ts';
    export * from './src/services/stream-resolve.ts';
    export * from './src/views/Watch/source-availability.ts';
    export * from './src/services/anixapp-proxy.ts';
    export * from './src/services/app-session.ts';
    export * from './src/stores/auth.ts';
    export * from './src/native/anix-downloads.ts';
    export * from './src/native/custom-sources.ts';
    export * from './src/utils/dubber-sources.ts';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_ANIXBACK_ORIGIN: 'https://api.test' }) },
  plugins: [{ name: 'fake-av-device', setup(builder) {
    builder.onResolve({ filter: /^\.\/(upscale|surround-audio|hls-engine)$/ }, args =>
      args.importer.endsWith('/PlayerCore.ts') ? { path: args.path, namespace: 'av' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'av' }, () => ({ contents: `
      export class UpscaleController { stop() {} }
      export class SurroundController { setOutputLevel() {} dispose() {} }
      export const isGpuAvailable = () => false;
      export const detachHls = () => {};
      export const getAttachedHls = () => undefined;
      export const startHlsFromTime = () => {};
      export const swapMediaSource = (_, url) => ({ isHls: url.includes('.m3u8'), isDash: url.includes('.mpd') });
      export const bufferAheadAtPlayhead = () => false;
    ` }));
  } }],
})).outputFiles[0].text;

const cdn = 'https://cache.libria.fun/series/master.m3u8?x=1&x=2';
const ticket = '/api/anixapp-proxy/media?t=fixture&fmt=m3u8';
const wrap = (target, path = '/api/anixapp-proxy/media') => `${path}?u=${encodeURIComponent(target)}&ck=old`;
let instance = 0;
async function client(t, device = {}, enabled = false) {
  const requests = [];
  const old = Object.getOwnPropertyDescriptors(globalThis);
  const storage = new Map([['anixapp.proxy.settings.v1', JSON.stringify({ enabled, proxySources: true })]]);
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const location = new URL('https://app.test/watch');
  const window = Object.assign(new EventTarget(), device, { localStorage, location, anixApi: {
    client: { appSession: async () => ({ ok: true, session: 'fixture-session' }) }, release: {},
  } });
  const fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    if (url === 'https://api.test/api/anixapp-proxy/media-ticket') return Response.json({ ok: true, url: ticket });
    if (url === 'https://api.test/api/anixapp-proxy/fetch') return Response.json({ ok: true });
    return new Response(null, { status: 403 });
  };
  for (const [key, value] of Object.entries({ window, localStorage, location, fetch })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => old[key] ? Object.defineProperty(globalThis, key, old[key]) : delete globalThis[key]);
  }
  const mod = await import(`data:text/javascript;base64,${Buffer.from(bundle).toString('base64')}#${instance++}`);
  return { mod, requests, window };
}

test('direct downloads unwrap absolute, relative, nested, TV and Capacitor targets without rewriting signed queries', () => {
  assert.equal(directDownloadUrl(wrap(wrap(wrap(cdn, '/tv/media'), '/__anix/media'))), cdn);
  assert.equal(directMediaUrl(wrap('anix-stream://video.test/a.mp4', 'https://app.test/_capacitor_http_interceptor_')), 'https://video.test/a.mp4');
  assert.equal(directDownloadUrl('//v.test/a.mp4:hls:manifest.m3u8?k=2'), 'https://v.test/a.mp4?k=2');
  for (const target of [ticket, 'https://api.test' + ticket, '/foo', wrap('file:///etc/test'), wrap(''), 'https://u:p@cdn.test/a']) {
    assert.equal(directDownloadUrl(target), '');
  }
  assert.deepEqual(downloadHeaders({ Referer: 'https://player.test/', Origin: 'https://player.test', Cookie: 'fixture',
    Authorization: 'fixture', 'X-AnixApp-Proxy-Key': 'fixture', 'User-Agent': 'bad\r\nX: value' }),
  { Referer: 'https://player.test/', Origin: 'https://player.test' });
});

test('web and TV browser require login even for a direct CDN and webplayer route', async t => {
  const { mod, requests, window } = await client(t);
  window.location.search = '?webplayer=1&tv=1';
  assert.equal(mod.pathRequiresAuth('/watch?tv=1'), true);
  assert.equal(mod.pathRequiresAuth('/player/2'), true);
  await assert.rejects(mod.resolveEpisodeUrl(cdn, false), /watch_auth_required/);
  assert.equal(await mod.backupMediaProxyUrl(cdn), null);
  assert.equal(requests.length, 0);
});

for (const [name, device] of [['PC', { electron: {} }], ['Android', { Capacitor: { isNativePlatform: () => true } }]]) {
  test(`${name}: guests use direct media, even when only the image proxy is enabled`, async t => {
    const { mod, requests } = await client(t, device);
    assert.equal(mod.pathRequiresAuth('/watch'), false);
    assert.equal((await mod.resolveEpisodeUrl(cdn, false)).playUrl, cdn);
    assert.equal(await mod.toCorsSafePlayUrl(wrap('https://video.cdnlibs.org/test.mp4')), 'https://video.cdnlibs.org/test.mp4');
    assert.equal(await mod.backupMediaProxyUrl(cdn), null);
    assert.equal(requests.length, 0);
    mod.anixappProxySettings.set({ enabled: true, proxySources: false, proxyImages: true });
    assert.equal(mod.isWatchAuthRequired(), false);
    await mod.fetchProviderData('https://api.cdnlibs.org/fixture');
    assert.deepEqual(requests.map(r => r.url), ['https://api.cdnlibs.org/fixture']);
    mod.anixappProxySettings.set({ enabled: true, proxySources: true });
    assert.equal(mod.pathRequiresAuth('/watch'), true);
    await assert.rejects(mod.resolveEpisodeUrl(cdn, false), /watch_auth_required/);
  });
}

test('proxied Electron playback resolves and requests a ticket on the same session, even without storage', async t => {
  const { mod, window } = await client(t, { electron: {} }, true);
  mod.isAuthenticated.set(true);
  window.localStorage.getItem = window.localStorage.setItem = () => { throw new Error('disabled'); };
  window.anixApi.release.getDirectVideoLink = () => assert.fail('unexpected guest resolver');
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: new Headers(init.headers) });
    return url.endsWith('/stream/resolve')
      ? Response.json({ ok: true, directUrl: 'https://video.sibnet.ru/v/file.mp4' })
      : Response.json({ ok: true, url: '/api/anixapp-proxy/media?t=fixture' });
  };
  const playback = await mod.resolveEpisodeUrl('https://video.sibnet.ru/shell.php?videoid=1', true);
  assert.equal(playback.playUrl, 'https://api.test/api/anixapp-proxy/media?t=fixture');
  assert.deepEqual(calls.map(c => c.url), ['https://api.test/api/stream/resolve','https://api.test/api/anixapp-proxy/media-ticket']);
  const ids = calls.map(c => c.headers.get('X-AnixApp-Client-Id'));
  assert.match(ids[0], /^pc-/);
  assert.equal(ids[0], ids[1]);
  for (const { headers } of calls) assert.equal(headers.get('Authorization'), 'Bearer fixture-session');
});

test('AniLibria master and variants stay direct until the failed-playback hook; no bearer in src', async t => {
  const { mod, requests, window } = await client(t);
  mod.isAuthenticated.set(true);
  window.anixApi.release.getDirectVideoLink = async () => ({ directUrl: cdn, qualityMap: { 720: cdn, 480: 'https://a.aniliberty.top/480.m3u8' } });
  const result = await mod.resolveEpisodeUrl('https://aniliberty.top/public/iframe.php?id=123', true);
  assert.equal(result.playUrl, cdn);
  assert.equal(result.qualityMap[480], 'https://a.aniliberty.top/480.m3u8');
  assert.equal(requests.length, 0);
  assert.equal(isDirectCorsMedia('https://libria.fun.invalid/demo.m3u8'), false);
  const backup = await mod.backupMediaProxyUrl(cdn);
  assert.equal(backup, 'https://api.test' + ticket);
  assert.equal(mod.isHlsUrl(backup), true);
  assert.equal(mod.isDashUrl(backup.replace('fmt=m3u8', 'fmt=mpd')), true);
  assert.equal(await mod.backupMediaProxyUrl(backup), null);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].init.headers.get('Authorization'), 'Bearer fixture-session');
  assert.deepEqual(JSON.parse(requests[0].init.body), { u: cdn, ref: 'https://aniliberty.top/', fmt: 'm3u8' });
});

test('download resolver and Android bridge never submit player tickets or send traffic to the media proxy', async t => {
  const downloads = [];
  const { mod, requests, window } = await client(t, { Capacitor: {
    isNativePlatform: () => true, Plugins: { AnixPlayer: { download: async input => { downloads.push(input); return {}; } } },
  } }, true);
  mod.isAuthenticated.set(true);
  window.anixApi.release.getDirectVideoLink = async () => ({ directUrl: wrap(cdn), downloadHeaders: { Authorization: 'fixture', Cookie: 'fixture' } });
  const file = await mod.resolveDownloadUrl('https://aniliberty.top/iframe.php?id=1', true);
  assert.equal(file.url, cdn);
  assert.deepEqual(file.headers, {});
  assert.equal(await mod.resolveDownloadUrl('https://api.test' + ticket, false), null);
  const meta = { releaseId: 1, sourceId: 2, dubberId: 3, episodePosition: 4 };
  await mod.queueEpisode(meta, wrap(cdn, '/tv/media'));
  assert.equal(downloads[0].embedUrl, cdn);
  await mod.queueEpisode(meta, cdn, undefined, { Referer: 'https://example.test/', Authorization: 'fixture' });
  assert.deepEqual(downloads[1].downloadHeaders, { Referer: 'https://example.test/' });
  await assert.rejects(mod.queueEpisode(meta, ticket));
  assert.equal(downloads.length, 2);
  assert.equal(requests.length, 0);
});

test('provider fetch and media ticket share session, without forwarding application credentials in provider headers', async t => {
  const { mod, requests } = await client(t);
  mod.isAuthenticated.set(true);
  await mod.fetchProviderData('https://api.cdnlibs.org/fixture', { headers: { Authorization: 'never-forward', Cookie: 'never-forward', Accept: 'application/json' } });
  const src = await mod.toCorsSafePlayUrl('https://cdn.test/master.m3u8', 'https://source.test/', 'fixture-cookie');
  assert.equal(src, 'https://api.test' + ticket);
  assert.deepEqual(requests.map(r => r.url), ['https://api.test/api/anixapp-proxy/fetch', 'https://api.test/api/anixapp-proxy/media-ticket']);
  assert.deepEqual(JSON.parse(requests[0].init.body).headers, { Accept: 'application/json' });
  for (const { init } of requests) assert.equal(init.headers.get('Authorization'), 'Bearer fixture-session');
});

test('nested HLS probe uses same API origin for ticket URLs, no forwarded auth or additional tickets', async t => {
  const { mod } = await client(t);
  mod.isAuthenticated.set(true);
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(url);
    if (calls.length === 1) return Response.json({ ok: true, url: ticket });
    assert.equal(new Headers(init.headers).has('Authorization'), false);
    if (calls.length === 2) return new Response(`#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10,RESOLUTION=1280x720\n${ticket.replace('fixture', 'variant')}`);
    if (calls.length === 3) return new Response('#EXTM3U\n#EXTINF:4\n/api/anixapp-proxy/media?t=segment');
    return new Response('data', { status: 206 });
  };
  const result = await mod.checkEpisodeAvailability({ url: 'https://cdn.test/master.m3u8', requireMediaBytes: true });
  assert.equal(result, 'proxy');
  assert.deepEqual(calls, ['https://api.test/api/anixapp-proxy/media-ticket', 'https://api.test' + ticket,
    'https://api.test' + ticket.replace('fixture', 'variant'), 'https://api.test/api/anixapp-proxy/media?t=segment']);
});

test('catalog shares inflight work, previews a partial result and publishes the enriched map without debug metadata', async () => {
  const calls = [];
  const full = Promise.withResolvers();
  const catalog = createDubberCatalog(async (id, wait) => {
    calls.push([id, wait]);
    return wait ? full.promise : { code: 0, types: [{ id: 2 }], partial: true, _debug: { url: 'internal' } };
  });
  assert.equal(catalog.peek(1), null);
  const first = catalog.get(1);
  assert.equal(catalog.get(1), first);
  assert.equal((await first).partial, true);
  assert.equal(catalog.peek(1)._debug, undefined);
  const pending = catalog.get(1, true);
  full.resolve({ code: 0, types: [{ id: 2 }], sources_map: { 2: [{ id: 3, name: 'CDN' }] } });
  assert.equal((await pending).partial, false);
  assert.equal((await catalog.get(1)).sources_map[2].length, 1);
  assert.deepEqual(calls, [[1, false], [1, true]]);
});

test('primed source map cannot be overwritten by a stale lookup; invalidation clears both preview and full', async t => {
  const { mod } = await client(t);
  const late = Promise.withResolvers();
  const api = { getDubberSources: () => late.promise };
  const initial = mod.listPlayableDubberSources(1, 2, api);
  mod.primeDubberSourcesCache(1, { 2: [{ id: 5, name: 'CDN', max_quality: 1080 }] });
  late.resolve({ sources: [{ id: 4, name: 'old' }] });
  await initial;
  assert.equal(mod.peekDubberSourcesCache(1, 2)[0].id, 5);
  assert.equal((await mod.listPlayableDubberSources(1, 2, api))[0].id, 5);
  mod.invalidateDubberSourcesCache(1);
  assert.deepEqual(mod.peekDubberSourcesCache(1, 2), []);
});


test('direct downloader checks redirect destinations and omits browser cookies', async () => {
  const urls = [];
  const session = { fetch: async (url, init) => {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'manual');
    assert.deepEqual(init.headers, {});
    urls.push(url);
    return new Response(null, { status: 302, headers: { Location: urls.length === 1 ? wrap(cdn) : ticket } });
  } };
  await assert.rejects(fetchDirectDownload(session, 'https://cdn.test/start', { Cookie: 'fixture' }), /invalid-url/);
  assert.deepEqual(urls, ['https://cdn.test/start', cdn]);
  assert.equal(directDownloadUrl(wrap('https://localhost/a.mp4')), '');
  assert.equal(directDownloadUrl(wrap('http://127.0.0.1/a.mp4')), '');
  assert.doesNotMatch(formatDownloadError(new Error('HTTP 403 @ https://private.test/a?token=fixture')), /private|fixture/);
  assert.doesNotMatch(formatDownloadError(new Error('FFmpeg: http://private.test/a?token=fixture')), /private|fixture/);
});

test('concurrent 401s refresh the shared session once, logout rejects stale requests and bypasses warm URL cache', async t => {
  const { mod, window } = await client(t);
  let sessions = 0;
  mod.isAuthenticated.set(true);
  window.anixApi.client.appSession = async () => ({ ok: true, session: `fixture-${++sessions}` });
  globalThis.fetch = async (_, { headers }) => headers.get('authorization') === 'Bearer fixture-1'
    ? new Response(null, { status: 401 }) : Response.json({ ok: true, url: ticket });
  const [a,b] = await Promise.all(['a','b'].map(id => mod.toCorsSafePlayUrl(`https://cdn.test/${id}.m3u8`)));
  assert.equal(a, b);
  assert.equal(sessions, 2);
  assert.equal((await mod.resolveEpisodeUrlCached(cdn, false)).playUrl, cdn);
  mod.isAuthenticated.set(false);
  await assert.rejects(mod.resolveEpisodeUrlCached(cdn, false), /watch_auth_required/);
  const pending = mod.authedFetch('/fixture');
  mod.resetAppSession();
  await assert.rejects(pending, /session_changed/);
});

test('ticket acceptance is restricted to the configured endpoint and never falls back to raw target or cookie', async t => {
  const { mod } = await client(t);
  mod.isAuthenticated.set(true);
  for (const url of [ticket + '&ck=fixture', '//other.test' + ticket, '/api/anixapp-proxy/media?t=', ticket + '#fragment']) {
    globalThis.fetch = async () => Response.json({ ok: true, url });
    await assert.rejects(mod.toCorsSafePlayUrl('https://cdn.test/a.m3u8'), /invalid_media_ticket/);
  }
  await assert.rejects(mod.toCorsSafePlayUrl('https://other.test' + ticket));
  assert.equal(await mod.toCorsSafePlayUrl(ticket), 'https://api.test' + ticket);
});

test('catalog does not replace a completed result with a late partial or cache an earlier origin', async () => {
  const early = Promise.withResolvers();
  let origin = 'first';
  const catalog = createDubberCatalog(async (id, wait) => wait ? { code: 0, types: [{ id: 8 }] } : early.promise, () => origin);
  const pending = catalog.get(1);
  await catalog.get(1, true);
  early.resolve({ code: 0, partial: true, types: [{ id: 7 }] });
  await pending;
  assert.equal(catalog.peek(1).types[0].id, 8);
  origin = 'second';
  assert.equal(catalog.peek(1), null);
});


test('standalone Electron: a local download starts offline despite the proxy setting', async t => {
  const { mod, requests, window } = await client(t, { electron: {} }, true);
  window.location.search = '?playbackMode=local';
  let auth = 0;
  window.anixApi.auth = { getStatus: async () => { auth++; return { hasToken: false }; } };
  let mounted = false;
  assert.equal(await mod.startStandalonePlayer(async () => { mounted = true; }), true);
  assert.equal(mounted, true);
  assert.equal(auth, 0);
  assert.equal(requests.length, 0);
});

test('standalone Electron: one-shot content and sync survive delayed login, mount and listener cleanup', async t => {
  const { mod, window } = await client(t, { electron: {} }, true);
  window.location.search = '?playbackMode=external';
  const auth = Promise.withResolvers();
  window.anixApi.auth = { getStatus: () => auth.promise };
  const seen = [];
  const started = mod.startStandalonePlayer(async () => {
    await Promise.resolve();
    for (const type of ['player:changeContent', 'player:applySync']) window.addEventListener(type, event => seen.push(event.detail));
  });
  const send = (type, detail) => window.dispatchEvent(new CustomEvent(`player:${type}`, { detail }));
  send('applySync', 'stale');
  send('changeContent', 'episode');
  send('applySync', 'seek');
  assert.deepEqual(seen, []);
  auth.resolve({ hasToken: true });
  assert.equal(await started, true);
  send('applySync', 'live');
  assert.deepEqual(seen, ['episode', 'seek', 'live']);
});

for (const timing of ['during', 'after']) test(`Electron reuses a player window for local playback ${timing} denied login`, async t => {
  const { mod, requests, window } = await client(t, { electron: {} }, true);
  window.location.search = '?releaseId=53&sourceId=6&ep=1';
  window.history = { replaceState: (_state, _name, url) => { window.location.search = url; } };
  const auth = Promise.withResolvers();
  window.anixApi.auth = { getStatus: () => auth.promise };
  const seen = [];
  const started = mod.startStandalonePlayer(async () => {
    assert.equal(window.location.search, '?playbackMode=local');
    window.addEventListener('player:changeContent', event => seen.push(event.detail.localFile));
  });
  const send = file => window.dispatchEvent(new CustomEvent('player:changeContent', { detail: { localFile: file } }));
  if (timing === 'during') send('first.mp4');
  auth.resolve({ hasToken: false });
  assert.equal(await started, timing === 'during');
  if (timing === 'after') {
    assert.deepEqual(seen, []);
    send('first.mp4');
    await new Promise(resolve => setImmediate(resolve));
  }
  send('next.mp4');
  assert.deepEqual(seen, ['first.mp4', 'next.mp4']);
  assert.equal(requests.length, 0);
});

test('a browser cannot waive standalone login using playbackMode=local', async t => {
  const { mod, window } = await client(t);
  window.location.search = '?playbackMode=local';
  assert.equal(await mod.startStandalonePlayer(async () => assert.fail('must not mount')), false);
});

test('DASH remains direct on every path; a metadata resolver failure does not rotate a media node', async t => {
  const { mod, requests } = await client(t);
  mod.isAuthenticated.set(true);
  const mpd = 'https://cdn.test/master.mpd?expires=10';
  assert.equal(await mod.toCorsSafePlayUrl(mpd), mpd);
  assert.equal(await mod.buildAnixAppProxyMediaUrl(mpd, undefined, undefined, 'mpd'), mpd);
  assert.equal(await mod.backupMediaProxyUrl('https://cache.libria.fun/master.mpd'), null);
  assert.equal(requests.length, 0);
  await assert.rejects(mod.resolveViaAnixback('https://source.test/episode'), /HTTP 403/);
  assert.deepEqual(requests.map(r => r.url), ['https://api.test/api/stream/resolve']);
});

test('DASH byte probes use the manifest transport; a stall keeps dash.js attached', async t => {
  const { mod } = await client(t);
  mod.isAuthenticated.set(true);
  const manifest = 'https://cdn.test/path/master.mpd';
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    return url === manifest ? new Response('<MPD/>') : new Response('media', { status: 206 });
  });
  const previous = globalThis.DOMParser;
  t.after(() => previous ? globalThis.DOMParser = previous : delete globalThis.DOMParser);
  globalThis.DOMParser = class {
    parseFromString() {
      const template = { localName: 'SegmentTemplate', hasAttribute: k => k === 'media',
        getAttribute: () => 'seg-$Number$.m4s', children: [] };
      const video = { children: [template], getAttribute: k => k === 'contentType' ? 'video' : null };
      return { documentElement: { localName: 'MPD', querySelectorAll: () => [], getElementsByTagNameNS: () => [video] } };
    }
  };
  assert.equal(await mod.checkEpisodeAvailability({ url: manifest, requireMediaBytes: true }), 'available');
  assert.deepEqual(urls, [manifest, 'https://cdn.test/path/seg-1.m4s']);
  const core = new mod.PlayerCore();
  t.after(() => core.destroy());
  core.video = Object.assign(new EventTarget(), { currentTime: 42, readyState: 3, paused: false, src: 'blob:dash' });
  core.setOrigEpisodeUrl(manifest);
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const resumed = [];
  core.applySource({ url: manifest, useVideo: true, volume: 60, syncPlaybackRate() {},
    onReresolve: time => resumed.push(time), onFallback: () => assert.fail('unexpected fallback') });
  t.mock.timers.tick(25000);
  assert.equal(core.video.src, 'blob:dash');
  assert.deepEqual(resumed, [42]);
});

test('a hung startup triggers one CDN fallback; repeated errors share the ticket, fresh URLs stay on proxy only for that episode', async t => {
  const { mod, requests } = await client(t);
  mod.isAuthenticated.set(true);
  const route = new mod.EpisodeCdnRoute();
  assert.equal(route.requiresProxy(cdn), false);
  const core = new mod.PlayerCore();
  t.after(() => core.destroy());
  core.video = Object.assign(new EventTarget(), { currentTime: 0, readyState: 0, paused: true });
  core.setOrigEpisodeUrl(cdn);
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const attempts = [];
  core.applySource({ url: cdn, useVideo: true, volume: 60, syncPlaybackRate() {},
    onReresolve: () => attempts.push(route.afterFailure(cdn)),
    onFallback: () => assert.fail('timeout must not end playback'),
    onWatchdogReresolve: () => assert.fail('must not resolve the direct path again'),
  });
  t.mock.timers.tick(5000);
  assert.equal(attempts.length, 0);
  t.mock.timers.tick(15000);
  assert.equal(attempts.length, 1);
  assert.equal(route.afterFailure(cdn), attempts[0]);
  assert.equal(await attempts[0], 'https://api.test' + ticket);
  assert.equal(requests.length, 1);
  const refreshed = cdn + '&expires=20';
  assert.equal(route.requiresProxy(refreshed), true);
  await route.afterFailure(refreshed);
  assert.equal(JSON.parse(requests[1].init.body).u, refreshed);
  assert.equal(new mod.EpisodeCdnRoute().requiresProxy(refreshed), false);
});

test('progressive recovery: load() resets position and pauses; a hung reload keeps its original time and intent', async t => {
  const { mod } = await client(t);
  const core = new mod.PlayerCore();
  t.after(() => core.destroy());
  const url = 'https://video.test/film.mp4';
  const v = core.video = Object.assign(new EventTarget(), {
    currentTime: 53, readyState: 4, paused: false, duration: 300, src: url,
    play() { this.paused = false; return Promise.resolve(); },
    load() { this.currentTime = 0; this.paused = true; this.readyState = 0; },
  });
  core.setOrigEpisodeUrl(url);
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const retries = [];
  const start = () => {
    core.applySource({ url, useVideo: true, volume: 60, syncPlaybackRate() {},
      onReresolve: (at, paused) => retries.push([at, paused]), onFallback: () => assert.fail('unexpected fallback') });
    v.dispatchEvent(new Event('playing'));
    v.dispatchEvent(new Event('waiting'));
    t.mock.timers.tick(10000);
    assert.equal(v.readyState, 0);
  };
  start();
  t.mock.timers.tick(12000);
  assert.deepEqual(retries, [[53, false]]);
  Object.assign(v, { currentTime: 72, readyState: 4 });
  start();
  core.hideMedia();
  t.mock.timers.tick(30000);
  assert.deepEqual(retries, [[53, false]], 'no stale retries after switching providers');
});

test('TV does not reload a playing 2160p stream on stalled with a short forward buffer', async t => {
  const { mod } = await client(t, { electron: { isTv: true } });
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const core = new mod.PlayerCore();
  t.after(() => core.destroy());
  let reloads = 0;
  const v = core.video = Object.assign(new EventTarget(), {
    currentTime: 50, videoHeight: 2160, readyState: 3, paused: false,
    play: async () => {}, load() { reloads++; },
  });
  const url = 'https://video.test/uhd.mp4';
  core.setOrigEpisodeUrl(url);
  core.applySource({ url, useVideo: true, syncPlaybackRate() {},
    onReresolve: () => assert.fail('unexpected retry'), onFallback: () => assert.fail('unexpected fallback') });
  v.dispatchEvent(new Event('playing'));
  v.dispatchEvent(new Event('stalled'));
  v.currentTime = 59.5;
  t.mock.timers.tick(10_000);
  assert.equal(reloads, 0);
  v.dispatchEvent(new Event('waiting'));
  t.mock.timers.tick(10_000);
  assert.equal(reloads, 1, 'a real stall still triggers recovery');
});

test('TV gives a progressing first load extra time, with a finite deadline', async t => {
  const { mod } = await client(t, { electron: { isTv: true } });
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const core = new mod.PlayerCore();
  t.after(() => core.destroy());
  const v = core.video = Object.assign(new EventTarget(), {
    currentTime: 0, readyState: 1, paused: false, videoHeight: 2160,
    play: async () => {}, load() { assert.fail('must not reset a pending first load'); },
  });
  const url = 'https://video.test/uhd.mp4';
  core.setOrigEpisodeUrl(url);
  const retries = [];
  core.applySource({ url, useVideo: true, syncPlaybackRate() {},
    onReresolve: at => retries.push(at), onFallback: () => assert.fail('unexpected fallback') });
  v.dispatchEvent(new Event('waiting'));
  v.dispatchEvent(new Event('progress'));
  t.mock.timers.tick(5_000);
  assert.deepEqual(retries, []);
  t.mock.timers.tick(14_999);
  assert.deepEqual(retries, []);
  t.mock.timers.tick(1);
  assert.deepEqual(retries, [0]);
});
