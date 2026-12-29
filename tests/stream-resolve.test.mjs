import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createDubberCatalog } from '../electron/lib/dubber-catalog.mjs';

// Exercise the real stores and bridge boundary, never a provider or a real account.
const { outputFiles } = await build({
  stdin: { contents: `
    export * from './src/services/stream-resolve';
    export { initWebAnixApi } from './src/services/anix-api-web';
    export * from './src/views/Watch/_utils';
    export * from './src/stores/auth';
    export * from './src/native/custom-sources';
    export * from './src/services/anixapp-proxy';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'browser', format: 'esm',
  define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_ANIXBACK_ORIGIN: 'https://api.test' }) },
});
let version = 0;
async function setup(t, device = {}, enabled = true) {
  const calls = [];
  const location = new URL('https://app.test/watch');
  const localStorage = { getItem: () => null, setItem() {} };
  const window = Object.assign(new EventTarget(), device, { location, localStorage, anixApi: {
    release: {}, client: { appSession: async () => ({ ok: true, session: 'fixture' }) },
  } });
  const fetch = async (target, init) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
    calls.push({ target: String(target), body, init });
    if (String(target).endsWith('/media-ticket')) {
      if (body.u.includes('failed-variant')) return new Response(null, { status: 503 });
      return Response.json({ ok: true, url: `/api/anixapp-proxy/media?t=ok${calls.length}` });
    }
    if (String(target).endsWith('/stream/resolve')) return Response.json({ ok: true,
      qualities: [{ quality: '720p', href: '//edge.test/video.mp4' }],
      downloadHeaders: { Cookie: 'private', Authorization: 'private', referer: 'https://player.test/' },
    });
    return Response.json({ ok: true });
  };
  for (const [key, value] of Object.entries({ window, localStorage, location, fetch })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}#${++version}`);
  api.anixappProxySettings.set({ enabled, proxySources: true });
  api.isAuthenticated.set(enabled);
  return { api, calls, release: window.anixApi.release };
}

test('direct downloads combine renditions, unwrap legacy targets and reject playback credentials', async t => {
  const { api, calls, release } = await setup(t, { electron: {} });
  release.getDirectVideoLink = async () => ({
    directUrl: 'https://api.test/api/anixapp-proxy/media?t=not-for-download', quality: '720p',
    qualityMap: { '480p': '//edge.test/video.mp4:hls:manifest.m3u8?x=1&x=2', '1080': 'http://127.0.0.1/secret' },
    qualities: [{ quality: '720p', href: '/tv/media?u=https%3A%2F%2Fedge.test%2Fhd.mp4' }],
    downloadHeaders: { Authorization: 'private', Cookie: 'private', referer: 'https://player.test/' },
  });
  const result = await api.resolveDownloadLink('https://kodikplayer.com/seria/1/abcdef/720p', true);
  assert.equal(result.directUrl, 'https://edge.test/hd.mp4');
  assert.deepEqual(result.qualityMap, { 480: 'https://edge.test/video.mp4?x=1&x=2', 720: result.directUrl });
  assert.deepEqual(result.downloadHeaders, { Referer: 'https://player.test/' });
  assert.equal(await api.resolveDownloadLink('/api/anixapp-proxy/media?t=x'), null);
  const pid = 'https://video.sibnet.ru/shell.php?video_pid=123';
  assert.equal((await api.resolveDownloadLink(pid)).directUrl, pid);
  assert.equal(calls.length, 0);
});

test('a browser bridge cannot use the Android download intent to suppress authentication', async t => {
  const { api } = await setup(t);
  delete window.anixApi;
  assert.equal(await api.initWebAnixApi(), true);
  window.anixApi.client.appSession = async () => ({ ok: true, session: 'fixture' });
  const requests = [];
  globalThis.fetch = async (target, init) => {
    requests.push({ target, init });
    return Response.json({ ok: false }, { status: 403 });
  };
  const embed = 'https://aniliberty.top/public/iframe.php?id=10';
  api.anixappProxySettings.set({ enabled: false, proxySources: false });
  await assert.rejects(window.anixApi.release.getDirectVideoLink(embed, 'download'), /HTTP 403/);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].target, 'https://api.test/api/stream/resolve');
  assert.equal(requests[0].init.headers.get('Authorization'), 'Bearer fixture');
});

test('real Android embed bridge resolves locally or via catalog metadata, never a playback session', async t => {
  const { api, calls } = await setup(t, { Capacitor: { isNativePlatform: () => true } });
  delete window.anixApi;
  assert.equal(await api.initWebAnixApi(), true);
  const request = globalThis.fetch;
  const embed = 'https://aniliberty.top/public/iframe.php?id=10';
  globalThis.fetch = async (target, init) => target === embed
    ? new Response('{"file":"[720p]https://cache.libria.fun/hd.m3u8"}') : request(target, init);
  assert.equal((await api.resolveDownloadLink(embed, true))?.directUrl, 'https://cache.libria.fun/hd.m3u8');
  assert.equal(calls.length, 0);
  const result = await api.resolveDownloadLink('https://player.aksor.tv/video/abcd', true);
  assert.equal(result?.directUrl, 'https://edge.test/video.mp4');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].target, 'https://api.test/api/stream/resolve');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(new Headers(calls[0].init.headers).has('Authorization'), false);
});

test('Android sparse download metadata never creates a playback ticket or proxy session', async t => {
  const { api, release } = await setup(t, { Capacitor: { isNativePlatform: () => true } });
  release.getEpisode = () => assert.fail('unexpected playback catalog');
  window.anixApi.client.appSession = () => assert.fail('unexpected app session');
  const calls = [];
  globalThis.fetch = async (target, init) => {
    calls.push({ target, init });
    return Response.json({ code: 0, episode: { position: 2, url: 'https://video.animetop.info/720.mp4', iframe: false } });
  };
  const result = await api.getDownloadEpisode(42, 100000035, 2);
  assert.equal(result.episode.url, 'https://video.animetop.info/720.mp4');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].target, 'https://api.test/api/releases/42/sources/100000035/episode/2?preferEmbed=0');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(new Headers(calls[0].init.headers).has('Authorization'), false);
});

test('missing server metadata uses a separate direct AnimeVost catalog and Range probe on Android', async t => {
  const { api, release } = await setup(t, { Capacitor: { isNativePlatform: () => true } });
  release.info = async () => ({ release: { title_ru: 'Fixture', shikimori_id: 1 } });
  release.getDubbers = async (id, official) => {
    assert.equal(official, true);
    return { types: [{ id: 3, name: 'AnimeVost' }] };
  };
  const calls = [];
  const video = 'https://video.animetop.info/720.mp4';
  globalThis.fetch = async (target, init) => {
    calls.push({ target, init });
    if (target.startsWith('https://api.test/api/releases/')) return Response.json({ code: 0, episode: null });
    if (target === 'https://api.animevost.org/v1/search') return Response.json({ data: [{ id: 123, title: 'Fixture' }] });
    if (target === 'https://api.animevost.org/v1/playlist') return Response.json([{ name: '2', std: 'https://video.animetop.info/480.mp4', hd: video }]);
    if (target === video) return new Response('media', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
    throw new Error('unexpected network request');
  };
  const result = await api.getDownloadEpisode(42, 100000035, 2);
  assert.equal(result.episode?.url, video);
  assert.equal(calls.length, 4);
  assert.equal(calls.at(-1).init.headers.Range, 'bytes=0-31');
  for (const { init } of calls) {
    assert.equal(init.credentials, 'omit');
    assert.equal(new Headers(init.headers).has('Authorization'), false);
  }
});

test('a ready provider file is not sent to an embed parser or used as its own Referer', async t => {
  const { api, calls, release } = await setup(t, { electron: {} });
  let embeds = 0;
  release.getDirectVideoLink = async () => { embeds++; return null; };
  for (const [host, origin] of [
    ['video1.cdnlibs.org', 'anilib.me'], ['video.animetop.info', 'animevost.org'],
    ['cdn.shiza-project.com', 'shiza-project.com'], ['play.dreamerscast.com', 'dreamerscast.com'],
    ['sb.sameband.studio', 'sameband.studio'], ['ya-low1.site', 'aniboom.one'],
    ['v.tut-video.net', 'player.aksor.tv'], ['v.userplay.live', 'alloha.yani.tv'],
    ['p.solodcdn.com', 'kodikplayer.com'],
  ]) {
    const url = `https://${host}/hd.mp4?signature=never-in-referer`;
    const result = await api.resolveEpisodeUrl(url, true);
    assert.ok(result.useVideo, host);
    assert.match(result.playUrl, /\/media\?t=/, host);
    assert.equal(calls.at(-1).body.u, url);
    assert.equal(calls.at(-1).body.ref, `https://${origin}/`);
  }
  assert.equal(embeds, 0);
});

test('Electron tickets use episode headers for unknown CDNs without forwarding playback cookies to sibling origins', async t => {
  const { api, calls } = await setup(t, { electron: {} });
  const url = 'https://external.test/video/720.mp4?sig=fixture';
  const headers = { Referer: 'https://player.shiza-project.com/', Cookie: 'media-only' };
  const media = await api.resolveEpisodeUrlWithRetry(url, false, 1, headers);
  assert.match(media.playUrl, /\/media\?t=/);
  assert.deepEqual(calls[0].body, { u: url, ref: headers.Referer, ck: headers.Cookie });
  await api.routeQualityMap({ 480: 'https://external.test/video/low.mp4', 360: 'https://sibling.test/video/360.mp4' }, headers.Referer, headers.Cookie, url);
  assert.equal(calls.find(c => c.body.u.includes('low.mp4')).body.ck, headers.Cookie);
  const other = calls.find(c => c.body.u.includes('360.mp4')).body;
  assert.equal(other.ref, headers.Referer);
  assert.equal(other.ck, undefined);
  assert.equal(calls.length, 3);
});

test('episode cookie belongs to the embed, not its resolved CDN', async t => {
  const { api, calls, release } = await setup(t);
  const ref = 'https://player.shiza-project.com/';
  release.getDirectVideoLink = async () => ({ directUrl: 'https://different.test/video.mp4' });
  await api.resolveEpisodeUrlWithRetry('https://player.shiza-project.com/embed/42', true, 1, { Referer: ref, Cookie: 'embed-only' });
  assert.deepEqual(calls[0].body, { u: 'https://different.test/video.mp4', ref });
});

test('one bad variant does not discard playable siblings; preferred quality follows the working URL', async t => {
  const { api, release } = await setup(t);
  release.getDirectVideoLink = async () => ({ directUrl: 'https://cdn.test/failed-variant.mp4', quality: '1080p',
    qualityMap: { 1080: 'https://cdn.test/failed-variant.mp4', 360: 'https://cdn.test/low.mp4' },
    qualities: [{ quality: '720p', url: 'https://cdn.test/medium.mp4' }],
  });
  const media = await api.resolveEpisodeUrl('https://kodikplayer.com/seria/1/abcdef/720p', true);
  assert.deepEqual(Object.keys(media.qualityMap), ['360', '720']);
  assert.equal(media.playUrl, media.qualityMap[720]);
  assert.equal(media.currentQuality, '720');
});

test('authenticated resolver handles qualities-only output and never sends app auth to a provider Request', async t => {
  const { api, calls } = await setup(t);
  const media = await api.resolveViaAnixback('https://player.aksor.tv/video/abcd');
  assert.equal(media.directUrl, 'https://edge.test/video.mp4');
  assert.deepEqual(media.downloadHeaders, { Referer: 'https://player.test/' });
  const request = new Request('https://api.animevost.org/v1/search', { method: 'POST',
    body: new URLSearchParams({ name: 'title' }), headers: { Authorization: 'never-forward', Cookie: 'never-forward' } });
  await api.fetchProviderData(request);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].target, 'https://api.test/api/anixapp-proxy/fetch');
  assert.equal(calls[1].init.headers.get('authorization'), 'Bearer fixture');
  assert.equal(calls[1].body.body, 'name=title');
  assert.doesNotMatch(JSON.stringify(calls[1].body), /never-forward|fixture/);
});

test('direct Android requests omit browser credentials; Alloha HTML stays out of video and downloads', async t => {
  const { api, calls } = await setup(t, { Capacitor: { isNativePlatform: () => true } }, false);
  await api.fetchProviderData('https://api.cdnlibs.org/api/episodes/42', { headers: { Authorization: 'never-forward', Cookie: 'never-forward', 'Site-Id': '5' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(new Headers(calls[0].init.headers).get('site-id'), '5');
  assert.equal(new Headers(calls[0].init.headers).get('Authorization'), null);
  const url = 'https://alloha.yani.tv/embed/42';
  assert.ok(api.isAllohaEmbed(url));
  assert.ok(api.allowsIframeFallback(url));
  for (const bad of ['http://alloha.yani.tv/embed', 'https://alloha.yani.tv.invalid/embed', 'https://a@alloha.yani.tv/embed']) {
    assert.equal(api.isAllohaEmbed(bad), false);
    assert.equal(api.allowsIframeFallback(bad), false);
  }
  assert.equal((await api.resolveEpisodeUrlWithRetry(url, false)).useVideo, false);
  assert.equal(await api.resolveDownloadLink(url, true), null);
});

test('direct MP4, HLS and DASH download inputs skip both IPC and proxy, even if iframe was set', async t => {
  const { api, calls, release } = await setup(t, { Capacitor: { isNativePlatform: () => true } });
  release.getDirectVideoLink = () => assert.fail('unexpected metadata lookup');
  for (const suffix of ['clip.mp4', 'master.m3u8', 'playlist.mpd', 'stream?key=fixture#dash.mpd']) {
    const url = `https://cdn.test/${suffix}`;
    assert.equal((await api.resolveDownloadLink(url, true)).directUrl, url);
  }
  assert.equal(calls.length, 0);
});

test('neither a signed cookie nor an embedding page may cross a rendition origin', async t => {
  const { api, calls, release } = await setup(t);
  release.getDirectVideoLink = async () => ({ directUrl: 'https://media.mail.ru/file.mp4',
    qualityMap: { 360: 'https://media.mail.ru/file.mp4', 720: 'https://different.test/file.mp4' },
    downloadHeaders: { Cookie: 'provider-only' } });
  await api.resolveEpisodeUrl('https://my.mail.ru/video/embed/11', true);
  assert.equal(calls.find(x => x.body.u?.includes('media.mail.ru')).body.ck, 'provider-only');
  assert.equal(calls.find(x => x.body.u?.includes('different.test')).body.ck, undefined);
  assert.equal(api.allowsIframeFallback('blob:https://alloha.yani.tv/example'), false);
  assert.equal(api.allowsIframeFallback('https://example.test/other?next=https://kodikplayer.com/'), false);
  assert.equal(api.allowsIframeFallback('https://kodikplayer.com/seria/1/abcd/720p'), true);
});

test('a rejected session cannot retry as a guest or silently select the direct quality', async t => {
  const { api } = await setup(t, { electron: {} });
  let requests = 0;
  globalThis.fetch = async () => { requests++; return Response.json({ ok: false }, { status: 403 }); };
  await assert.rejects(api.resolveEpisodeUrlWithRetry('https://kodikplayer.com/seria/1/abcd/720p', true), /HTTP 403/);
  await assert.rejects(api.routeQualityMap({ 720: 'https://video.animetop.info/720.mp4', 360: 'https://cache.libria.fun/360.mp4' }), /HTTP 403/);
  assert.equal(requests, 2);
});

test('unknown and stalled provider requests are bounded before a bearer can be sent', async t => {
  const { api, calls } = await setup(t);
  await assert.rejects(api.fetchProviderData('https://api.cdnlibs.org.invalid/fixture'), /invalid_provider_request/);
  window.anixApi.client.appSession = () => new Promise(() => {});
  const abort = new AbortController();
  const request = api.fetchProviderData('https://api.cdnlibs.org/fixture', { signal: abort.signal });
  abort.abort();
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(calls.length, 0);
});

test('failure to refresh a full catalog preserves a valid partial without mixing API origins', async () => {
  let origin = 'backend-a';
  const catalog = createDubberCatalog(async (id, wait) => {
    if (wait) throw new Error('deadline');
    return { code: 0, types: [{ id }], partial: true, sources_map: { [id]: [{ id: 2 }] } };
  }, () => origin);
  const quick = await catalog.get(1);
  assert.deepEqual(await catalog.get(1, true), quick);
  origin = 'backend-b';
  assert.equal(await catalog.get(1, true), null);
});
