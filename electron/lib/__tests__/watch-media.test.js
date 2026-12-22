'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { episodeMarks, parseKodikSkipButton } = require('../episode-marks.mjs');
const { parseMasterM3u8Variants } = require('../hls-variants.mjs');

function watchModule(name) {
  const bundle = buildSync({
    entryPoints: [path.resolve(__dirname, '../../../src/views/Watch', name)],
    bundle: true, write: false, platform: 'node', format: 'cjs',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', bundle.outputFiles[0].text)(mod, mod.exports);
  return mod.exports;
}
const { qualityChoices, currentRendition } = watchModule('core/quality.ts');
const { resolveVerifiedSkipMarks } = watchModule('_skipMarks.ts');
const opening = { start: 60, end: 150 };
const ending = { start: 1200, end: 1290 };

test('quality aliases, direct links and episode arrays combine without replacing a resolved URL', () => {
  const map = qualityChoices({ '480p': '//cdn/a', HD: 'https://cdn/b' }, [
    { quality: 480, href: 'https://cdn/stale' }, { height: 1080, src: 'anix-stream://cdn/c' },
  ]);
  assert.deepEqual(map, { 480: 'https://cdn/a', 720: 'https://cdn/b', 1080: 'anix-stream://cdn/c' });
  assert.equal(currentRendition(map, map[480]), '480');
  assert.equal(currentRendition(map, map[480], '720p'), '720');
});

test('one master is not three fake choices', () => {
  const url = 'https://cdn/master.m3u8';
  assert.deepEqual(qualityChoices({ 360: url, 480: url, 720: url }), { auto: url });
  assert.deepEqual(qualityChoices({ 480: url, 720: '' }), { 480: url });
});

test('HLS variants handle split audio, relative URIs and resolution names', () => {
  const result = parseMasterM3u8Variants(`#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="dub",URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=400000,NAME="480p"
../480/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720
720.m3u8?x=1`, 'https://cdn/video/master.m3u8');
  assert.equal(result.hasSeparateAudio, true);
  assert.deepEqual(result.variants.map(v => [v.height, v.url]), [
    [720, 'https://cdn/video/720.m3u8?x=1'], [480, 'https://cdn/480/index.m3u8'],
  ]);
});

test('Kodik bumper never skips an intervening scene', () => {
  assert.deepEqual(parseKodikSkipButton("parseSkipButton('20:00-21:30,0:00-0:08,1:00-2:30','anime')"), { opening, ending });
  assert.equal(parseKodikSkipButton('parseSkipButton("0:00-0:08")'), null);
  assert.deepEqual(parseKodikSkipButton('parseSkipButton("0:00-0:08,20:00-21:30")'), { opening: null, ending });
});

test('independent typed timecodes and partial skips merge, invalid clocks are rejected', () => {
  assert.deepEqual(episodeMarks({ skip: { opening }, timecodes: [
    { skipType: 'ed', interval: { startTime: '00:20:00', endTime: '21:30' } },
  ] }), { opening, ending });
  assert.equal(episodeMarks({ op: [-1, 120], ed: ['23:75', '25:01'] }), null);
});

test('fallback matches display numbers across dubs and rejects conflicting cuts', async t => {
  let calls = 0;
  global.window = { anixApi: { release: {
    getDubbers: async () => { calls++; return { types: [{ id: 2 }] }; },
    getDubberSources: async () => ({ sources: [{ id: 9, name: 'Kodik' }] }),
    getEpisodes: async () => ({ episodes: [{ position: 1, url: 'wrong' }, { position: 2, url: 'right' }] }),
    getDirectVideoLink: async url => url === 'right' ? { skip: { opening, ending } } : null,
  } } };
  t.after(() => { delete global.window; });
  const params = { releaseId: 1, dubberId: 2, episodePosition: 1, episodeName: '2 серия — заголовок' };
  const full = { opening, ending };
  assert.deepEqual(await resolveVerifiedSkipMarks(full, params), full);
  assert.equal(calls, 0);
  assert.deepEqual(await resolveVerifiedSkipMarks(null, params), full);
  const own = { opening: { start: 170, end: 260 }, ending: null };
  assert.deepEqual(await resolveVerifiedSkipMarks(own, params), own);
  assert.equal(await resolveVerifiedSkipMarks(null, { ...params, episodeName: '3 серия' }), null);
});
