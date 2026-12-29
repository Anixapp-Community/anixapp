'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { parallelRangeDownload } = require('../parallel-range-download');

async function origin(t, respond) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'anix-range-'));
  const server = http.createServer(respond);
  const agent = new http.Agent({ family: 4, lookup: (_host, _opts, cb) => cb(null, '127.0.0.1', 4) });
  t.after(() => {
    agent.destroy();
    server.close();
    fs.rmSync(root, { force: true, recursive: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://cdn.invalid:${server.address().port}/clip.mp4`, outputPath: path.join(root, 'clip.mp4'), agents: { http: agent }, points: 2 };
}
const size = 2 * 1024 ** 2;
function head(res) { res.writeHead(200, { 'Content-Length': size, 'Accept-Ranges': 'bytes' }).end(); }

test('selected progressive download uses the 720p media over HTTP ranges and stays playable', {
  skip: !fs.existsSync('/usr/bin/ffmpeg') || !fs.existsSync('/usr/bin/ffprobe'),
}, async t => {
  const { execFileSync } = require('node:child_process');
  const { selectDownloadUrl } = require('../download-adaptive');
  const requested = [];
  const opts = await origin(t, (req, res) => {
    requested.push(req.url);
    if (req.method === 'HEAD') return head(res);
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(req.headers.range);
    res.writeHead(206, { 'Content-Range': `bytes ${from}-${to}/${size}` });
    res.end(bytes.subarray(Number(from), Number(to) + 1));
  });
  const clip = `${opts.outputPath}.fixture.mp4`;
  execFileSync('/usr/bin/ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=5',
    '-t', '1', '-threads', '1', '-c:v', 'libx264', '-preset', 'ultrafast', clip]);
  const media = fs.readFileSync(clip);
  // Pad with a legal MP4 free-space box past the range downloader's 2 MiB threshold.
  const bytes = Buffer.alloc(size);
  media.copy(bytes);
  bytes.writeUInt32BE(size - media.length, media.length);
  bytes.write('free', media.length + 4);
  const base = new URL(opts.url).origin;
  const url = selectDownloadUrl({ qualityKey: '720', qualityMap: { 360: `${base}/360.mp4`,
    720: `${base}/720.mp4`, 1080: `${base}/1080.mp4` } });
  await parallelRangeDownload({ ...opts, url });
  assert.deepEqual(requested, ['/720.mp4', '/720.mp4', '/720.mp4']);
  assert.ok(fs.readFileSync(opts.outputPath).equals(bytes));
  const height = execFileSync('/usr/bin/ffprobe', ['-loglevel', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=height', '-of', 'csv=p=0', opts.outputPath], { encoding: 'utf8' });
  assert.equal(height.trim(), '720');
});

test('range downloads never concatenate 99% pieces or mismatched content ranges', async t => {
  const opts = await origin(t, (req, res) => {
    if (req.method === 'HEAD') return head(res);
    res.writeHead(206, { 'Content-Range': `bytes 0-${size / 2 - 1}/${size}` });
    res.end(Buffer.alloc(size / 2 - 1));
  });
  await assert.rejects(() => parallelRangeDownload(opts));
  assert.ok(!fs.existsSync(opts.outputPath));
});

test('parallel range resume does not reuse parts from another quality or URL', async t => {
  const opts = await origin(t, (req, res) => {
    if (req.method === 'HEAD') return head(res);
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(req.headers.range);
    res.writeHead(206, { 'Content-Range': `bytes ${from}-${to}/${size}` });
    res.end(Buffer.alloc(Number(to) - Number(from) + 1, 21));
  });
  const dir = `${opts.outputPath}.range-parts`;
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, '0.bin'), Buffer.alloc(size / 2, 88));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ size, url: 'https://other.invalid/file.mp4', points: 2 }));
  await parallelRangeDownload(opts);
  assert.ok(fs.readFileSync(opts.outputPath).equals(Buffer.alloc(size, 21)));
  assert.ok(!fs.existsSync(dir));
});
