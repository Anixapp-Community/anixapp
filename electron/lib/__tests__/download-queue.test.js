'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setImmediate: nextTurn } = require('node:timers/promises');
let root;
const electron = require.resolve('electron');
const handlers = new Map();
require.cache[electron] = { loaded: true, exports: {
  app: { getPath: () => root }, ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
} };
const persist = require('../download-queue-persist');
function fixture(t, download) {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'anix-queue-'));
  const dir = root;
  const files = path.join(root, 'downloads');
  fs.mkdirSync(files);
  delete require.cache[require.resolve('../download-queue')];
  const ranges = require('../parallel-range-download');
  const original = ranges.parallelRangeDownload;
  if (download) ranges.parallelRangeDownload = download;
  const queue = require('../download-queue');
  ranges.parallelRangeDownload = original;
  const deps = { isEmbedPageUrl: () => false, downloadHlsToFile: async (_, file) => fs.writeFileSync(file, Buffer.alloc(4096)) };
  const events = [];
  queue.setProgressSink(event => events.push(event));
  const item = id => ({ id, filename: `${id}.mp4`, filePath: path.join(files, `${id}.mp4`), url: `https://cdn.invalid/${id}.m3u8`, qualityKey: '720' });
  t.after(() => {
    queue.cancelAll();
    queue.persistQueueNow();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { files, item, queue, events, deps };
}

test('first enqueue during playback keeps dependencies; cancel commits before the next snapshot', async t => {
  const { queue, deps, events, item, files } = fixture(t);
  deps.downloadHlsToFile = async (_url, _file, _headers, _progress, signal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('cancelled')));
  });
  queue.setStreamingHold(true);
  queue.enqueue(item('first'), deps);
  assert.equal(events.at(-1).status, 'paused');
  queue.setStreamingHold(false);
  assert.equal(events.at(-1).status, 'downloading');
  queue.persistQueueNow();
  assert.equal(queue.cancelJob('first'), true);
  assert.deepEqual(persist.loadQueueState(), []);
  assert.deepEqual(queue.getQueueSnapshot(), []);
  await nextTurn();
  assert.equal(queue.restorePersistedJobs(deps, files), 0);
  assert.deepEqual(fs.readdirSync(files), []);
});

test('expired Kodik MP4 refresh stays progressive without FFmpeg', async t => {
  const calls = [];
  const url = 'https://shadow.cloud.solodcdn.com/episode/720.mp4';
  const { item, queue, events, deps } = fixture(t, async opts => {
    calls.push(opts.url);
    if (opts.url === url) throw new Error('HTTP 403');
    fs.writeFileSync(opts.outputPath, Buffer.alloc(4096));
  });
  deps.downloadHlsToFile = async () => { throw new Error('FFmpeg не найден.'); };
  deps.refreshDownloadUrl = async () => ({ url: `${url}?fresh` });
  queue.enqueue({ ...item('mp4'), url, sourceId: 5, releaseId: 7, episodePosition: 1 }, deps);
  await nextTurn();
  assert.deepEqual(calls, [url, `${url}?fresh`]);
  assert.equal(events.at(-1).status, 'done');
});

test('custom sources refresh through the local catalog with matching quality and headers', async () => {
  const { resolveEpisodeDownload } = require('../download-source');
  const calls = [];
  const sourceId = 100_000_011;
  const catalog = async () => ({ getEpisode: (_release, id, sid, ep, preferEmbed) => {
    calls.push([id, sid, ep, preferEmbed]);
    return { episode: { url: 'anix-stream://cdn.invalid/1080.mp4', downloadHeaders: { Referer: 'https://player.invalid/' },
      qualityMap: { 1080: 'anix-stream://cdn.invalid/1080.mp4', 720: 'anix-stream://cdn.invalid/720.mp4' } } };
  } });
  const refreshed = await resolveEpisodeDownload({ getEpisode: () => assert.fail('official route') },
    { releaseId: 5, sourceId, episodePosition: 2, qualityKey: '720' }, catalog);
  assert.deepEqual(calls, [[5, sourceId, 2, false]]);
  assert.equal(refreshed.url, 'https://cdn.invalid/720.mp4');
  assert.equal(refreshed.downloadHeaders.Referer, 'https://player.invalid/');
});

test('retry picks only verified AnimeVost variants, falling back to raw qualities when none were verified', async () => {
  const { resolveEpisodeDownload } = require('../download-source');
  const job = { releaseId: 3, sourceId: 100_000_011, episodePosition: 7, qualityKey: 'auto' };
  const url = 'https://cdn.invalid/480.mp4';
  const episode = { url, iframe: false, qualityMap: { 480: url }, qualities: { 480: url, 720: 'https://cdn.invalid/unavailable.mp4' } };
  const catalog = async () => ({ getEpisode: () => ({ episode }) });
  for (const qualityKey of ['auto', '720']) {
    assert.equal((await resolveEpisodeDownload({}, { ...job, qualityKey }, catalog)).url, url);
  }
  episode.qualityMap = {};
  assert.equal((await resolveEpisodeDownload({}, job, catalog)).url, episode.qualities[720]);
});

test('only Sibnet shell.php with a video_pid is a direct video on refresh', async t => {
  const { resolveEpisodeDownload } = require('../download-source');
  const calls = [];
  const fallback = 'https://cdn.invalid/resolved.mp4';
  t.mock.method(require('../direct-video-link'), 'getDirectVideoLink', async url => { calls.push(url); return { directUrl: fallback }; });
  const job = { releaseId: 3, sourceId: 5, episodePosition: 1 };
  const refresh = url => resolveEpisodeDownload({ getEpisode: () => ({ episode: { url, iframe: false } }) }, job);
  const url = 'https://video.sibnet.ru/shell.php?video_pid=123';
  assert.equal((await refresh(url)).url, url);
  assert.deepEqual(calls, []);
  for (const embed of [url.replace('video_pid', 'videoid'), url.replace('video.sibnet.ru', 'notsibnet.ru'), url.replace('shell.php', 'other.php')]) {
    assert.equal((await refresh(embed)).url, fallback);
    assert.equal(calls.at(-1), embed);
  }
});

test('library and orphan recovery keep episode positions above 99 and ignore duplicate suffixes', () => {
  const { parseEpisodeFromFilename: parse, guessTitleFromFilename } = require('../download-meta');
  assert.equal(guessTitleFromFilename('Длинный тайтл 100 (2).mp4'), 'Длинный тайтл');
  assert.equal(guessTitleFromFilename('Длинный тайтл 01.mp4'), 'Длинный тайтл');
  for (const [file, position] of [['Тайтл 100.mp4', 100], ['Тайтл 1105 (2).mp4', 1105], ['01 (3).mkv', 1], ['Тайтл_00.webm', 0],
    ['Тайтл-126 (12).m4v', 126], ['1001.mp4', 1001], ['Тайтл (2).mp4', null], ['Тайтл 720p.mp4', null], ['Тайтл 03.mp4.part', null]]) {
    assert.equal(parse(file), position, file);
  }
});

test('manifest and adaptive segment redirects never reach playback tickets', async t => {
  const { queue, item } = fixture(t);
  const http = require('node:http');
  const { PassThrough } = require('node:stream');
  const requests = [];
  t.mock.method(http, 'request', (options, respond) => {
    requests.push(options.path);
    const request = new PassThrough();
    request.setTimeout = () => {};
    request.once('finish', () => {
      const response = new PassThrough();
      response.statusCode = 302;
      response.headers = { location: '/api/anixapp-proxy/media?t=playback' };
      respond(response);
      response.end();
    });
    return request;
  });
  await assert.rejects(() => queue.nodeFetchBuffer('http://cdn.invalid/file.mpd', {}, null, { manifest: true }));
  await assert.rejects(() => queue.nodeFetchToFile('http://cdn.invalid/chunk.m4s', item('chunk').filePath));
  assert.deepEqual(requests, ['/file.mpd', '/chunk.m4s']);
});

test('paused DASH jobs keep quality across restart without blocking the next item', async t => {
  const { files, item, queue, events, deps } = fixture(t);
  const paused = { ...item('dash'), url: 'https://cdn.invalid/manifest.mpd', format: 'dash', status: 'paused' };
  persist.saveQueueState([paused, item('other')]);
  let selected;
  deps.downloadHlsToFile = async (url, file, _headers, _progress, _signal, options) => {
    selected = options.qualityKey;
    fs.writeFileSync(file, Buffer.alloc(4096));
  };
  assert.equal(queue.restorePersistedJobs(deps, files), 2);
  await nextTurn();
  assert.ok(events.some(e => e.id === 'other' && e.status === 'done'));
  assert.equal(queue.getQueueSnapshot()[0].status, 'paused');
  assert.ok(queue.resumeJob('dash', deps));
  await nextTurn();
  assert.equal(selected, '720');
  assert.ok(events.some(e => e.id === 'dash' && e.status === 'done'));
});

test('a failed download is not restarted by a snapshot; retry preserves the job and removal cleans its files', async t => {
  const { files, item, queue, deps } = fixture(t);
  const one = item('one');
  let count = 0;
  deps.downloadHlsToFile = async () => {
    count++;
    fs.mkdirSync(`${one.filePath}.hls-parts`, { recursive: true });
    fs.writeFileSync(`${one.filePath}.part`, 'incomplete');
    throw new Error('test failure');
  };
  queue.enqueue(one, deps);
  await nextTurn();
  queue.restorePersistedJobs(deps, files);
  await nextTurn();
  assert.equal(count, 1);
  assert.equal(queue.getQueueSnapshot()[0].status, 'error');
  assert.equal(queue.retryJob(one.id, deps), true);
  await nextTurn();
  assert.equal(count, 2);
  assert.equal(queue.cancelJob(one.id), true);
  assert.deepEqual(fs.readdirSync(files), []);
  assert.equal(queue.restorePersistedJobs(deps, files), 0);
});

test('IPC keeps failed jobs retryable on denied state writes or sidecar cleanup, and confirms only durable removal', async t => {
  const { queue, deps, events, item, files } = fixture(t);
  delete require.cache[require.resolve('../../services/media')];
  require('../../services/media').register({});
  queue.setProgressSink(event => events.push(event));
  const remove = id => handlers.get('downloads:removeEntry')({}, id);
  const job = item('failed');
  const parts = `${job.filePath}.hls-parts`;
  deps.downloadHlsToFile = async () => {
    fs.mkdirSync(parts, { recursive: true });
    throw new Error('test failure');
  };
  queue.enqueue(job, deps);
  await nextTurn();
  for (const [method, target] of [['renameSync', persist.getQueueStatePath()], ['unlinkSync', persist.sidecarPath(job.filePath)], ['rmSync', parts]]) {
    const original = fs[method];
    const block = t.mock.method(fs, method, (...args) => {
      if (args.includes(target)) throw Object.assign(new Error('test IO failure'), { code: 'EACCES' });
      return original(...args);
    });
    try { assert.equal((await remove(job.id)).ok, false, method); }
    finally { block.mock.restore(); }
    assert.equal(queue.getQueueSnapshot()[0]?.status, 'error');
    assert.equal(events.at(-1).status, 'error');
    assert.equal(persist.readSidecar(job.filePath)?.status, 'error');
    assert.equal(persist.loadQueueState()[0]?.status, 'error');
    assert.equal(persist.mergePersistedJobs(files)[0]?.id, job.id);
  }
  assert.equal((await remove(job.id)).ok, true);
  assert.deepEqual(queue.getQueueSnapshot(), []);
  assert.deepEqual(persist.mergePersistedJobs(files), []);
  assert.deepEqual(fs.readdirSync(files), []);
  assert.equal((await remove('unknown')).ok, false);
  queue.setStreamingHold(true);
  queue.enqueue(item('live'), deps);
  assert.equal((await remove('live')).ok, false);
  assert.equal(queue.getQueueSnapshot()[0].status, 'paused');
});

test('stream hold automatically resumes a running download even if the player immediately closes', async t => {
  const { item, queue, deps, events } = fixture(t);
  let count = 0;
  deps.downloadHlsToFile = async (_url, file, _headers, _progress, signal) => {
    if (++count === 1) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled'))));
    fs.writeFileSync(file, Buffer.alloc(4096));
  };
  queue.enqueue(item('one'), deps);
  queue.setStreamingHold(true);
  queue.setStreamingHold(false);
  await nextTurn();
  assert.equal(events.at(-1).status, 'done');
  assert.equal(count, 2);
});

test('aborting a stalled URL refresh releases its slot; orphan metadata cannot escape the library', async t => {
  const { files, item, queue, deps, events } = fixture(t);
  const pending = { ...item('pending'), url: 'https://placeholder.invalid/resume', sourceId: 1, releaseId: 1, episodePosition: 1 };
  persist.saveQueueState([pending, item('next')]);
  const rogue = { ...item('outside'), filePath: path.join(root, 'outside.mp4'), status: 'paused' };
  fs.writeFileSync(path.join(files, 'forged.mp4.anixdl'), JSON.stringify(rogue));
  deps.refreshDownloadUrl = () => new Promise(() => {});
  queue.restorePersistedJobs(deps, files);
  assert.ok(queue.cancelJob('pending'));
  await nextTurn();
  assert.ok(events.some(e => e.id === 'next' && e.status === 'done'));
  assert.ok(!events.some(e => e.id === 'outside'));
  assert.ok(!fs.existsSync(rogue.filePath + '.anixdl'));
});
