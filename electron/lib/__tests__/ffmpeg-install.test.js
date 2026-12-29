'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const dialog = {};
const handlers = new Map();
let root;
const electron = require.resolve('electron');
require.cache[electron] = { loaded: true, exports: { app: { getPath: () => root }, dialog, ipcMain: { handle: (key, fn) => handlers.set(key, fn) } } };
const installer = require('../ffmpeg-install');
function fixture(t) {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'anix-ffmpeg-'));
  const dir = installer.toolsDir();
  fs.mkdirSync(dir, { recursive: true });
  const temp = root;
  t.after(() => fs.rmSync(temp, { force: true, recursive: true }));
  return path.join(dir, 'ffmpeg');
}
const haveFfmpeg = process.platform === 'linux' && fs.existsSync('/usr/bin/ffmpeg');
test('native IPC enforces chooser types and queue snapshots never restore from disk', { skip: !haveFfmpeg }, async t => {
  fixture(t);
  const queue = require('../download-queue');
  require('../../services/media').register({});
  let restores = 0;
  t.mock.method(queue, 'restorePersistedJobs', () => restores++);
  await handlers.get('downloads:getActiveQueue')();
  assert.equal(restores, 0);
  assert.ok((await handlers.get('downloads:getFfmpegStatus')()).version);
  await assert.rejects(handlers.get('downloads:chooseFfmpegPath')({}, '/usr/bin/ffmpeg'));
  dialog.showOpenDialog = async () => ({ canceled: true });
  assert.equal((await handlers.get('downloads:chooseFfmpegPath')({}, false)).cancelled, true);
  assert.deepEqual(await handlers.get('episode-download:qualities')({}, { url: 'https://app.invalid/api/anixapp-proxy/media?t=1' }), { qualities: [] });
});

test('an invalid portable file or a stale cache never masks working FFmpeg', { skip: !haveFfmpeg }, async t => {
  const bad = fixture(t);
  fs.writeFileSync(bad, '#!/bin/sh\necho not-ffmpeg\n', { mode: 0o700 });
  const cache = { value: bad, source: 'portable' };
  const status = await installer.getFfmpegStatus(cache);
  assert.notEqual(status.path, bad);
  assert.equal(status.available, true);
  const version = execFileSync(status.path, ['-version'], { encoding: 'utf8' }).match(/^ffmpeg version (\S+)/)[1];
  assert.equal(status.version, version);
});

test('native picker persists a verified path, rejects non-boolean IPC and clears it on reset', { skip: !haveFfmpeg }, async t => {
  const file = fixture(t);
  const cache = {};
  dialog.showOpenDialog = async () => ({ filePaths: ['/usr/bin/ffmpeg'] });
  await assert.rejects(() => installer.chooseFfmpegPath(cache, '/usr/bin/ffmpeg'));
  assert.equal((await installer.chooseFfmpegPath(cache, false)).source, 'custom');
  assert.equal((await installer.getFfmpegStatus({})).customPath, '/usr/bin/ffmpeg');
  fs.writeFileSync(file, 'invalid');
  dialog.showOpenDialog = async () => ({ filePaths: [file] });
  assert.ok((await installer.chooseFfmpegPath(cache, false)).error);
  assert.equal((await installer.getFfmpegStatus({})).customPath, '/usr/bin/ffmpeg');
  assert.equal((await installer.chooseFfmpegPath(cache, true)).customPath, null);
});

test('installer streams a gzip, verifies version before publishing, and retains the previous binary on error', { skip: !haveFfmpeg }, async t => {
  const bin = fixture(t);
  const { gzipSync } = require('node:zlib');
  const { Readable } = require('node:stream');
  const bytes = fs.readFileSync('/usr/bin/ffmpeg');
  const archive = gzipSync(bytes);
  const receive = (body) => async () => ({ stream: Readable.from([body]), total: body.length, compressed: true });
  const phases = [];
  const cache = {};
  const result = await installer.installFfmpeg(cache, (_n, _total, stage) => phases.push(stage), receive(archive));
  assert.equal(result.ok, true);
  assert.equal(result.path, bin);
  assert.ok(result.version);
  assert.ok(phases.includes('download') && phases.includes('verify') && phases.includes('install'));
  const first = await installer.getFfmpegStatus(cache, true);
  assert.equal(first.path, bin);
  assert.equal(first.source, 'portable');
  const reinstalled = await installer.installFfmpeg(cache, null, receive(archive));
  assert.equal(reinstalled.ok, true);
  assert.equal((await installer.getFfmpegStatus(cache, true)).version, result.version);
  for (const payload of [archive.subarray(0, -20), gzipSync(Buffer.from('not an executable'))]) {
    const failed = await installer.installFfmpeg(cache, null, receive(payload));
    assert.equal(failed.ok, false);
    assert.deepEqual(fs.readFileSync(bin), bytes);
    assert.deepEqual(fs.readdirSync(path.dirname(bin)), ['ffmpeg']);
  }
});
