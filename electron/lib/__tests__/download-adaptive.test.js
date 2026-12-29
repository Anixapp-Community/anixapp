'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveAdaptive, probeQualities, selectDownloadUrl, mediaFormat } = require('../download-adaptive');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { fastDownloadHls, runFfmpeg } = require('../fast-hls-download');
const base = 'https://cdn.invalid/series/';
const binary = '/usr/bin/ffmpeg';
test('remux actual generated MPEG-TS, reject missing FFmpeg rather than pretending TS is MP4', { skip: !fs.existsSync(binary) }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anix-mux-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const outputPath = path.join(dir, 'video.mp4');
  const bytes = execFileSync(binary, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=5', '-t', '1', '-threads', '1', '-c:v', 'mpeg2video', '-f', 'mpegts', 'pipe:1']);
  const opts = { outputPath, segments: [`${base}chunk.ts`], fetchBuffer: async () => bytes };
  await assert.rejects(() => fastDownloadHls(opts), /FFmpeg/);
  assert.ok(!fs.existsSync(outputPath));
  await fastDownloadHls({ ...opts, ffmpegPath: binary });
  assert.equal(fs.readFileSync(outputPath).toString('ascii', 4, 8), 'ftyp');
  assert.deepEqual(fs.readdirSync(dir), ['video.mp4']);
  const controller = new AbortController();
  const task = runFfmpeg(binary, ['-f', 'lavfi', '-i', 'color=s=128x72:r=5', '-t', '2', '-f', 'null', '-'], { signal: controller.signal });
  controller.abort();
  await assert.rejects(task, /cancelled/);
});
const headers = { Referer: 'https://player.invalid/', Origin: 'https://player.invalid', 'User-Agent': 'Fixture', Cookie: 'private', Authorization: 'private' };
test('real local DASH fixture produces MP4 containing the selected rendition and audio', { skip: !fs.existsSync(binary) || !fs.existsSync('/usr/bin/ffprobe') }, async t => {
  const { muxAdaptive } = require('../download-mux');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anix-dash-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const output = path.join(dir, 'video.mp4');
  const mpd = path.join(dir, 'manifest.mpd');
  execFileSync(binary, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=5', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono',
    '-map', '0:v', '-map', '0:v', '-map', '1:a', '-t', '1', '-threads', '1', '-c:v', 'libx264', '-filter:v:1', 'scale=160:90',
    '-c:a', 'aac', '-adaptation_sets', 'id=0,streams=v id=1,streams=a', '-f', 'dash', mpd]);
  const url = `${base}manifest.mpd`;
  const read = async () => ({ url, text: fs.readFileSync(mpd, 'utf8') });
  const plan = await resolveAdaptive({ url, read, qualityKey: '90' });
  assert.equal(plan.videoIndex, 1);
  const fetched = [];
  const progress = [];
  const fetchToFile = async (target, destination, _headers, _signal, onBytes) => {
    onBytes(16, 128);
    assert.match(target, /^https:\/\/cdn.invalid\/series\/(?:init|chunk)-stream[12]/);
    fetched.push(target);
    fs.copyFileSync(path.join(dir, path.basename(target)), destination);
  };
  await muxAdaptive(binary, plan, output, null, (received, total) => progress.push([received, total]), fetchToFile);
  assert.equal(progress[0][0], 16);
  assert.equal(progress.at(-1)[0], progress.at(-1)[1]);
  assert.equal(fetched.length, 4);
  assert.ok(!fs.existsSync(`${output}.hls-parts`));
  const result = JSON.parse(execFileSync('/usr/bin/ffprobe', ['-loglevel', 'error', '-show_entries', 'stream=height,codec_type', '-of', 'json', output]));
  assert.deepEqual(result.streams.map(s => s.codec_type), ['video', 'audio']);
  assert.equal(result.streams[0].height, 90);
});
test('fMP4 HLS stages a generated local-only playlist and never re-reads the CDN manifest', { skip: !fs.existsSync(binary) }, async t => {
  const { muxAdaptive } = require('../download-mux');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anix-fmp4-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const output = path.join(dir, 'video.mp4');
  const file = path.join(dir, 'media.m3u8');
  execFileSync(binary, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=5', '-t', '2', '-threads', '1',
    '-c:v', 'libx264', '-g', '5', '-f', 'hls', '-hls_time', '1', '-hls_segment_type', 'fmp4', file]);
  const url = `${base}media.m3u8`;
  const plan = await resolveAdaptive({ url, headers, read: async () => ({ url, text: fs.readFileSync(file, 'utf8') }) });
  const fetched = [];
  const fetchToFile = async (target, destination, input) => {
    assert.match(target, /^https:\/\/cdn.invalid\/series\/(?:init\.mp4|media\d+\.m4s)$/);
    assert.equal(input.Cookie, undefined);
    fetched.push(target);
    fs.copyFileSync(path.join(dir, path.basename(target)), destination);
  };
  await muxAdaptive(binary, plan, output, null, null, fetchToFile);
  assert.equal(fetched.length, 3);
  assert.equal(fs.readFileSync(output).toString('ascii', 4, 8), 'ftyp');
});

test('a 360p HLS selection downloads only that variant and produces a 360p MP4', {
  skip: !fs.existsSync(binary) || !fs.existsSync('/usr/bin/ffprobe'),
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anix-quality-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const outputPath = path.join(dir, 'selected.mp4');
  const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080\n1080.m3u8\n'
    + '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n360.m3u8';
  const files = { 'master.m3u8': master, '360.m3u8': '#EXTM3U\n#EXTINF:1,\n360.ts\n#EXT-X-ENDLIST' };
  const read = async url => ({ url, text: files[path.basename(url)] });
  const plan = await resolveAdaptive({ url: `${base}master.m3u8`, qualityKey: '360', read });
  assert.deepEqual(plan.segments, [`${base}360.ts`]);
  const fetchBuffer = async url => {
    assert.equal(url, `${base}360.ts`);
    return execFileSync(binary, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=5', '-t', '1',
      '-threads', '1', '-c:v', 'mpeg2video', '-f', 'mpegts', 'pipe:1']);
  };
  await fastDownloadHls({ ...plan, outputPath, ffmpegPath: binary, fetchBuffer });
  const size = execFileSync('/usr/bin/ffprobe', ['-loglevel', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=height', '-of', 'csv=p=0', outputPath], { encoding: 'utf8' });
  assert.equal(size.trim(), '360');
});
test('expanded DASH references cannot redirect FFmpeg to a playback ticket or local path', async () => {
  const url = `${base}master.mpd`;
  for (const id of ['api/anixapp-proxy/media?t=1', 'file:///local', 'https://localhost/a.mp4']) {
    const text = `<MPD mediaPresentationDuration="PT5S"><Period><AdaptationSet contentType="video"><SegmentTemplate duration="5" media="$RepresentationID$"/><Representation id="${id}" height="720"/></AdaptationSet></Period></MPD>`;
    await assert.rejects(() => resolveAdaptive({ url, read: async () => ({ url, text }) }), /invalid-url/);
  }
});
const hls = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="rus",DEFAULT=YES,URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=20000,RESOLUTION=3840x2160,AUDIO="rus"
hi.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=10000,RESOLUTION=1280x720
lo.m3u8`;
const dash = `<MPD mediaPresentationDuration="PT1M2.5S"><Period><AdaptationSet mimeType="audio/mp4"><Representation id="audio"><BaseURL>audio.m4a</BaseURL></Representation></AdaptationSet>
<AdaptationSet contentType="video"><SegmentTemplate duration="30" media="$RepresentationID$/seg-$Number%02d$.m4s"/><Representation id="low" height="360" bandwidth="5"/><Representation id="standard" height="480" bandwidth="12"/>
<Representation id="hd" height="1080" bandwidth="2500000"/></AdaptationSet></Period></MPD>`;
function fixture(url, text = '') { return { url, text }; }
const reader = async url => fixture(url, url.endsWith('.mpd') ? dash : url.endsWith('master.m3u8') ? hls : '#EXTM3U\n#EXTINF:5,\nchunk.ts\n#EXT-X-ENDLIST');
test('quality probe, nearest lower stream, separate audio and signed URLs remain direct', async () => {
  const url = `${base}master.m3u8`;
  assert.deepEqual(await probeQualities(url, headers, reader), [2160, 720]);
  const selected = await resolveAdaptive({ url, headers, read: reader, qualityKey: '1080' });
  assert.deepEqual(selected.segments, [`${base}chunk.ts`]);
  assert.equal(selected.height, 720);
  const best = await resolveAdaptive({ url, headers, read: reader });
  assert.equal(best.tracks.length, 2);
  assert.equal(best.tracks[0].entries.at(-1).target, `${base}chunk.ts`);
  assert.equal(best.duration, 5);
  assert.equal(best.height, 2160);
  assert.equal(selectDownloadUrl({ url: `${base}lo.m3u8`, qualityMap: { auto: url, '720': `${base}lo.m3u8` } }), url);
  assert.equal(selectDownloadUrl({ url, qualityKey: '720p', qualityMap: { '720': `${base}lo.mp4?v=22`, '1080': `${base}hi.mp4` } }), `${base}lo.mp4?v=22`);
});
test('DASH maps the video stream index, never the audio index, and keeps CDN headers only', async () => {
  const url = `${base}master.mpd`;
  assert.equal(mediaFormat(`${base}manifest?type=dash`), 'dash');
  assert.equal(mediaFormat(`${base}media.mp4#dash.mpd`), 'dash');
  assert.equal(mediaFormat(`${base}manifest?format=m3u8`), 'hls');
  assert.deepEqual(await probeQualities(url, headers, reader), [1080, 480, 360]);
  const plan = await resolveAdaptive({ url, headers, read: reader, qualityKey: '720' });
  assert.equal(plan.videoIndex, 1);
  assert.equal(plan.duration, 62.5);
  assert.deepEqual(plan.tracks[0].urls, ['01', '02', '03'].map(n => `${base}standard/seg-${n}.m4s`));
  assert.deepEqual(plan.tracks[1].urls, [`${base}audio.m4a`]);
  assert.equal(plan.height, 480);
  assert.deepEqual(plan.headers, { Referer: 'https://player.invalid/', Origin: 'https://player.invalid', 'User-Agent': 'Fixture' });
});
test('nested proxy-, ticket- and filesystem-only references cannot reach FFmpeg', async () => {
  const url = `${base}master.m3u8`;
  for (const text of ['#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="file:///test"\npart.ts', '#EXTM3U\n/api/anixapp-proxy/media?t=1', dash.replace('<Period>', '<Period><BaseURL>https://app.invalid/api/anixapp-proxy/media?u=https://cdn.invalid/file</BaseURL>')]) {
    await assert.rejects(() => resolveAdaptive({ url, headers, read: async () => fixture(url, text) }), /invalid-url/);
  }
});
