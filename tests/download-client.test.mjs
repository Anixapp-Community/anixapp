import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Exercise the real renderer and resolver with inert platform bridges; never call a live provider.
const compiled = (await build({
  stdin: { contents: `
    export * from './src/utils/download-quality.ts';
    export * from './src/utils/download-queue-client.ts';
    export * from './src/utils/download-progress.ts';
    export * from './src/platform/downloads.ts';
    export * from './src/native/anix-downloads.ts';
    export { downloads } from './src/stores/downloads.ts';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_ANIXBACK_ORIGIN: 'https://api.test' }) },
})).outputFiles[0].text;
const moduleUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`;
let instance = 0;
const cdn = 'https://cdn.test/';
const ticket = 'https://api.test/api/anixapp-proxy/media?t=redacted';
const wrap = url => `https://api.test/api/anixapp-proxy/media?u=${encodeURIComponent(url)}`;
const ctx = { releaseId: 3, sourceId: 8, dubberId: 25, releaseTitle: 'Тест', sourceName: 'Источник', dubberName: 'Дубляж' };
const pc = { electron: { queueEpisodeDownloads: async ({items}) => ({ ok: true, items }) } };
const android = plugin => ({ Capacitor: {
  isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { AnixPlayer: { download: async () => ({}), ...plugin } },
} });
async function client(t, device = pc) {
  const location = new URL('https://app.test/');
  const localStorage = { getItem: key => key === 'anixapp.proxy.settings.v1' ? JSON.stringify({ enabled: true, proxySources: true }) : null };
  const window = Object.assign(new EventTarget(), { location, localStorage, anixApi: { release: {} } }, device);
  const fetchCalls = [];
  for (const [k,v] of Object.entries({ window, localStorage, location, fetch: async url => { fetchCalls.push(url); throw Error('unexpected network'); } })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, k, old) : delete globalThis[k]);
  }
  t.after(() => assert.deepEqual(fetchCalls, []));
  const api = await import(`${moduleUrl}#${instance++}`);
  return { api, release: window.anixApi.release };
}

test('safe to import download navigation without a browser', async () => {
  const api = await import(`${moduleUrl}#ssr`);
  assert.equal(api.canDownloadTitles(), false);
});
for (const [name, device, enabled] of [
  ['browser', {}, false], ['Electron', pc, true], ['Electron TV', { electron: { ...pc.electron, isTv: true } }, false],
  ['Android', android(), true], ['Android TV', { ...android(), AnixTvLan: {} }, false],
  ['Capacitor web shim', { Capacitor: { ...android().Capacitor, isNativePlatform: () => false } }, false],
  ['iOS', { Capacitor: { ...android().Capacitor, getPlatform: () => 'ios' } }, false],
]) {
  test(`title download capability: ${name}`, async t => {
    const { api } = await client(t, device);
    assert.equal(api.canDownloadTitles(), enabled);
    if (!enabled) {
      assert.equal(await api.queueMissingEpisodes({ ...ctx, existingPositions: [] }), 0);
      await assert.rejects(api.queueEpisode({ ...ctx, episodePosition: 0 }, `${cdn}video.mp4`));
    }
  });
}

test('progressive URLs: all provider labels, exact maximum, nearest lower and no synthetic levels', async t => {
  const { api } = await client(t);
  const source = {
    directUrl: `${cdn}360.mp4`,
    qualityMap: { '360p': `${cdn}360.mp4`, q480: wrap(`${cdn}480.mp4`), hd: `${cdn}720.mp4`, '1920x1080': `${cdn}hd.mp4`, '4K': `${cdn}4k.mp4` },
  };
  assert.deepEqual(await api.availableDownloadHeights(source), [2160,1080,720,480,360]);
  for (const [key, file] of [['auto', '4k'], ['2160', '4k'], ['1080p', 'hd'], [1000, '720'], [480,'480'], [240,'360']]) {
    const media = api.selectDownloadMedia(source, key);
    assert.equal(media.url, `${cdn}${file}.mp4`);
    assert.equal(media.format, 'direct');
  }
  assert.deepEqual(await api.availableDownloadHeights({ directUrl: `${cdn}movie.mp4?token=720` }), []);
  assert.deepEqual(await api.availableDownloadHeights({ directUrl: `${cdn}movie-1080p.mp4` }), [1080]);
  assert.equal(api.downloadFormat(`${cdn}movie.mp4?next=a.mpd`), 'direct');
});

for (const [resource, format] of [['master.m3u8?x=1', 'hls'], ['video.mpd', 'dash'], ['file?x=1#dash.mpd', 'dash']]) {
  test(`${format}: probe the unwrapped master, keep alternate audio and explicit choice`, async t => {
    const { api } = await client(t);
    const url = `${cdn}${resource}`;
    const source = { directUrl: wrap(url), qualityMap: { auto: url, '720': `${cdn}no-audio.m3u8` },
      downloadHeaders: { Referer: 'https://embed.test/video', 'User-Agent': 'Test', Cookie: 'private', Authorization: 'private' } };
    const heights = await api.availableDownloadHeights(source, async payload => {
      assert.equal(payload.url, url);
      assert.deepEqual(payload.headers, { Referer: 'https://embed.test/video', Origin: 'https://embed.test', 'User-Agent': 'Test' });
      return { qualities: [0, 360, 480, 720, 1080, 2160, 720, -1] };
    });
    assert.deepEqual(heights, [2160,1080,720,480,360]);
    const result = api.selectDownloadMedia(source, '720');
    assert.equal(result.qualityKey, '720');
    assert.equal(result.format, format);
    assert.equal(result.url, url);
    assert.equal(api.selectDownloadMedia(source).qualityKey, 'auto');
  });
}

test('reject playback-only URLs including every variant; merge sparse episode metadata without losing headers', async t => {
  const { api, release } = await client(t);
  for (const url of [ticket, 'file:///secret', 'https://embed.test/iframe.php', 'http://localhost/movie.mp4']) {
    assert.equal(api.selectDownloadMedia({ directUrl: url, qualityMap: { 720: url } }), null);
  }
  release.getEpisode = async () => ({ episode: { position: 0, url: `${cdn}lo.mp4`, iframe: false, currentQuality: '480',
    qualityMap: { 1080: wrap(`${cdn}full.mp4?x=1&x=2`), 2160: ticket }, downloadHeaders: { Origin: 'https://player.test', Cookie: 'private' } } });
  const item = await api.resolveQueueItem(ctx, { position: 0, name: 'Фильм', url: '', iframe: false }, '1080');
  assert.equal(item.url, `${cdn}full.mp4?x=1&x=2`);
  assert.equal(item.headers.Origin, 'https://player.test');
  assert.equal(item.episodePosition, 0);
  assert.doesNotMatch(JSON.stringify(item), /private|anixapp-proxy/);
});

test('embed variants, direct-only sibling fallback and queue counts reflect accepted jobs', async t => {
  const { api, release } = await client(t);
  release.getDirectVideoLink = async () => ({ directUrl: wrap(`${cdn}a.mp4`), qualities: { 720: `${cdn}a.mp4`, 1080: `${cdn}b.mp4` }, downloadHeaders: { Referer: 'https://embed.test/', Authorization: 'private' } });
  release.getDubberSources = async () => ({ sources: [{ id: 9, name: 'Kodik' }] });
  release.getEpisode = async (id, sid, position) => ({episode: { position, url: sid === 9 ? 'https://embed.test/player' : ticket, iframe: true }});
  const item = await api.resolveQueueItem(ctx, { position: 2, name: '2', url: ticket, iframe: true }, '1080');
  assert.equal(item.url, `${cdn}b.mp4`);
  assert.equal(item.sourceId, 9);
  assert.equal(item.sourceName, 'Kodik');
  assert.equal(item.headers.Origin, 'https://embed.test');
  assert.equal(await api.queueDesktopItems([item]), 1);
  assert.doesNotMatch(JSON.stringify(item), /private|anixapp-proxy/);
});

test('Android: direct-only native probe, explicit quality, per-item controls and retry with fresh URL', async t => {
  const calls = [];
  const { api, release } = await client(t, android({
    download: async input => { calls.push(input); return { skipped: false }; },
    probeDownloadQualities: async input => { calls.push(input); return { qualities: [1080, 720] }; },
    removeDownload: async input => calls.push(input), setDownloadPaused: async input => calls.push(input),
  }));
  const ep = { position: 7, name: 'Седьмая', url: wrap(`${cdn}master.m3u8`), iframe: false, downloadHeaders: { Referer: 'https://player.test/', Cookie: 'private' } };
  const item = await api.resolveQueueItem(ctx, ep, '720');
  assert.deepEqual(await api.probeNativeQualities(item), { qualities: [1080, 720] });
  await api.queueNativeItem(item, ep.name, 12);
  assert.equal(calls[0].url, `${cdn}master.m3u8`);
  assert.equal(calls[1].embedUrl, calls[0].url);
  assert.equal(calls[1].format, 'hls');
  assert.equal(calls[1].quality, '720');
  assert.equal(calls[1].resolved, true);
  assert.equal(calls[1].meta.episodesTotal, 12);
  assert.doesNotMatch(JSON.stringify(calls[1].meta), /https|Headers/);
  const id = '3:8:25:7|720';
  await api.setDownloadPaused(id, true);
  await api.setDownloadPaused(id, false);
  await api.removeDownload(id);
  assert.deepEqual(calls.slice(2), [{downloadId:id, paused:true}, {downloadId:id, paused:false}, {downloadId:id}]);
  release.getEpisode = async () => ({ episode: { ...ep, url: `${cdn}fresh.m3u8` } });
  await api.retryDownload({ id, state: 'failed', meta: { ...calls[1].meta, quality: '720' } });
  assert.equal(calls.at(-1).retryId, id);
  assert.equal(calls.at(-1).embedUrl, `${cdn}fresh.m3u8`);
  assert.doesNotMatch(JSON.stringify(calls), /private|anixapp-proxy/);
});

test('all source families keep their direct episode quality and per-provider headers, including when playback proxy is enabled', async t => {
  const { api, release } = await client(t);
  let metadataCalls = 0;
  release.getEpisode = async () => { metadataCalls++; throw new Error('Already resolved'); };
  release.getDirectVideoLink = async () => { metadataCalls++; throw new Error('Not an embed'); };
  const providers = ['Anixart', 'AnimeLib', 'AniLibria', 'AnimeVost', 'Kodik', 'SHIZA', 'DreamCast', 'Studio Band', 'AnimeGO', 'YummyAnime', 'Aksor', 'Alloha'];
  for (const [index, sourceName] of providers.entries()) {
    const host = `https://p${index}.test`;
    const ext = ['mp4', 'm3u8', 'mpd'][index % 3];
    const link = height => `${host}/video/${height}.${ext}?v=22`;
    const qualityMap = Object.fromEntries([360,480,720,1080,2160].map(height => [height, wrap(link(height))]));
    const episode = { position: 0, url: link(360), name: 'Фильм', iframe: false, qualityMap,
      downloadHeaders: { Referer: `${host}/watch`, Origin: host, 'User-Agent': 'Browser', Authorization: 'private' } };
    for (const quality of ['360','480','720','1080','2160','auto']) {
      const queued = await api.resolveQueueItem({ ...ctx, sourceName }, episode, quality);
      assert.equal(queued.url, link(quality === 'auto' ? 2160 : quality));
      assert.equal(queued.qualityKey, quality);
      assert.equal(queued.sourceName, sourceName);
      assert.deepEqual(queued.headers, { Referer: `${host}/watch`, Origin: host, 'User-Agent': 'Browser' });
      assert.doesNotMatch(JSON.stringify(queued), /private|anixapp-proxy/);
    }
  }
  assert.equal(metadataCalls, 0);
});

test('Sibnet video_pid is downloadable, while HTML videoid and filtered AnimeVost variants are not', async t => {
  const { api } = await client(t);
  const url = 'https://video.sibnet.ru/shell.php?video_pid=123';
  const item = await api.resolveQueueItem(ctx, { position: 0, url, name: 'Фильм', iframe: false });
  assert.equal(item.url, url);
  assert.equal(item.format, 'direct');
  assert.equal(api.selectDownloadMedia({ directUrl: 'https://video.sibnet.ru/shell.php?videoid=123' }), null);
  const variants = { qualityMap: { 480: `${cdn}480.mp4` }, qualities: { 480: `${cdn}480.mp4`, 720: `${cdn}unavailable.mp4` } };
  const selected = await api.resolveQueueItem(ctx, { position: 1, name: '1', iframe: false, url: `${cdn}480.mp4`, ...variants });
  assert.equal(selected.url, `${cdn}480.mp4`);
  assert.deepEqual(selected.qualityMap, variants.qualityMap);
  assert.deepEqual(await api.availableDownloadHeights(variants), [480]);
  assert.deepEqual(await api.availableDownloadHeights({ qualities: [{label:'1080p', src:`${cdn}hd.mp4`}, {quality:'4K',url:`${cdn}4k.mp4`}] }), [2160,1080]);
});

test('clearErrors deletes persisted failed jobs, retains failed IPC removals and active transfers', async t => {
  const calls = [];
  const { api } = await client(t, { electron: { ...pc.electron, removeDownloadEntry: async id => { calls.push(id); return {ok:id !== 'keep'}; } } });
  let files = [];
  const stop = api.downloads.subscribe(list => { files = list; });
  const cleanup = api.downloads.init();
  try {
    for (const [id, status] of [['delete','error'], ['keep','error'], ['stale','cancelled'], ['active','downloading']]) {
      api.downloads.handleProgress({ detail: { id, filename: 'test.mp4', received: 0, total: 0, status } });
    }
    await api.downloads.clearErrors();
    assert.deepEqual(calls.toSorted(), ['delete', 'keep']);
    await api.downloads.removeEntry('keep');
    await api.downloads.removeEntry('active');
    assert.deepEqual(calls.toSorted(), ['delete', 'keep', 'keep']);
    assert.deepEqual(files.map(f => f.id).toSorted(), ['active', 'keep']);
  } finally { cleanup(); stop(); }
});

test('closing the modal stops a pending lookup and suppresses further provider requests', async t => {
  const { api, release } = await client(t);
  let complete;
  let siblingCalls = 0;
  release.getEpisode = () => new Promise(resolve => { complete = resolve; });
  release.getDubberSources = async () => { siblingCalls++; return { sources: [] }; };
  const controller = new AbortController();
  const task = api.resolveDownloadWithSiblingFallback({ ...ctx, position: 0, signal: controller.signal });
  controller.abort();
  assert.equal(await task, null);
  complete({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(siblingCalls, 0);
});

test('speed and ETA only use transferred bytes, including resume, stalled counters, HLS and restart', async t => {
  const { api } = await client(t);
  const rates = api.createRateTracker();
  assert.deepEqual(rates.read('01', 6000, 9000, 0, 0), {});
  assert.deepEqual(rates.read('01', 7000, 9000, 0, 1000), { speedBps: 1000, etaSec: 2 });
  assert.deepEqual(rates.read('01', 7000, 9000, 0, 1050), { speedBps: 1000, etaSec: 2 });
  assert.deepEqual(rates.read('01', 7000, 9000, 0, 6500), {});
  assert.deepEqual(rates.read('01', 0, 0, 0, 6800), {});
  assert.deepEqual(rates.read('01', 2000, 0, 20, 7800), { speedBps: 2000, etaSec: 4 });
  rates.forget('01');
  assert.deepEqual(rates.read('01', 2000, 0, 20, 9000), {});
});
