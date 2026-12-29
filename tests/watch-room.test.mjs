import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundled = await build({ stdin: { contents: `
  export * from './src/router.ts';
  export * from './src/views/Watch/core/room-playback.ts';
  export * from './src/views/Watch/core/episode-route.ts';
  export * from './src/fluo/sync/correction.ts';`, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser' });
const { remapProgress, progressFor, advanceProgress, progressPositions, getWatchParams, replaceWatchParams, RoomPlayback, mediaIdentity, sameMedia, fluoTargetTime, EpisodeRoute, matchEpisode, adjacentEpisode, verifiesEpisodeName, within } =
  await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));

const sample = { roomId: 'room-1', mediaVersion: 4, seq: 10, stateVersion: 13, releaseId: '42', sourceId: '30000000011',
  ep: '0', dubberId: '1234567890', action: 'seek', currentTime: 30, paused: false, sampledAt: 5000 };

test('IPC: seek burst, stale replay and repeated snapshot while video is loading', () => {
  const receiver = new RoomPlayback();
  receiver.reset(sample.roomId, 4);
  assert.equal(receiver.accept(sample).action, 'seek');
  const final = { ...sample, seq: 18, stateVersion: 23, currentTime: 0, sampledAt: 5100 };
  assert.equal(receiver.accept(final).currentTime, 0);
  assert.equal(receiver.accept(sample), null);
  assert.equal(receiver.accept({ ...final, sampledAt: 5000 }), null);
  assert.equal(receiver.accept(final).action, null);
  assert.equal(fluoTargetTime(final, 8800), 3.7);
});

test('IPC: track a large provider ID; reject old quality/source and previous room events', () => {
  const receiver = new RoomPlayback();
  receiver.reset(sample.roomId);
  receiver.accept(sample);
  const next = { ...sample, sourceId: '30000000012', mediaVersion: 5, seq: 11, action: 'changeEpisode' };
  assert.equal(receiver.accept({ ...next, mediaVersion: 4 }), null);
  assert.equal(receiver.accept(next).action, 'changeEpisode');
  assert.ok(sameMedia({ ...next, ep: 0 }, next));
  assert.equal(receiver.accept({ ...sample, seq: 12 }), null);
  receiver.reset('room-2');
  assert.equal(receiver.accept(next), null);
  assert.equal(receiver.accept({ ...next, roomId: 'room-2', mediaVersion: 1, seq: 1 }).seq, 1);
  assert.deepEqual(mediaIdentity(sample.sourceId, 'SHIZA Project'), { provider: 'shizaproject', sourceKey: 'source:30000000011' });
});

test('episode numbering: same dubbed episode, zero-based catalogs, movies and gaps', () => {
  const zero = [0,1,2].map(position => ({ position }));
  const one = [1,2,3].map(position => ({ position }));
  assert.equal(matchEpisode(zero[1], zero, one), 2);
  assert.equal(matchEpisode(one[1], one, zero), 1);
  assert.equal(matchEpisode(one[1], one, [{ position: 1 }]), null);
  assert.equal(matchEpisode(one[0], one, [{ position: 0, name: 'Фильм' }]), 0);
  assert.equal(matchEpisode({ position: 0 }, [], [{ position: 10, name: 'Серия 3' }], 3), 10);
});

test('cross-provider lookup cannot accept a mismatched raw position or skip a numbering gap', () => {
  assert.equal(verifiesEpisodeName(2, '3 серия'), false);
  assert.equal(verifiesEpisodeName(2, 'Серия 2'), true);
  assert.equal(verifiesEpisodeName(2, ''), false);
  assert.equal(adjacentEpisode(1, [{ position: 1 }, { position: 3 }], 1), null);
  assert.equal(adjacentEpisode(1, [{ position: 1, name: 'Серия 1' }, { position: 3, name: 'Серия 2' }], 1), 3);
  assert.equal(matchEpisode({ position: 1 }, [], [{ position: 1 }, { position: 2 }], 2), 2);
  assert.equal(matchEpisode({ position: 2 }, [], [{ position: 0 }, { position: 1 }], 2), 1);
});

test('quality fallback is bounded, ignores URL aliases and does not retry failed heights', () => {
  const route = new EpisodeRoute(1);
  const map = { 360: 'a', 720: 'b', 1080: 'c', auto: 'c' };
  assert.equal(route.nextQuality(map, '1080', 'c').next, '720');
  assert.equal(route.nextQuality({ ...map, 1080: 'renewed', auto: 'b' }, '720', 'b').next, '360');
  assert.equal(route.nextQuality({ 360: 'a' }, '360', 'a'), null);
  for (const id of [2,3,30000000011]) assert.ok(route.tryProvider(id));
  for (const id of [1,2,4,0]) assert.equal(route.tryProvider(id), false);
});

test('an IPC provider which never settles cannot leave the player loading forever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = assert.rejects(within(new Promise(() => {}), 4000), /media_timeout/);
  t.mock.timers.tick(4000);
  await pending;
  assert.equal(await within(Promise.resolve('ready'), 4000), 'ready');
});

test('watch navigation: source switches and leaving Fluo keep the TV flag, hash and history state', (t) => {
  const state = { key: 'watch' };
  const previous = globalThis.window;
  t.after(() => { if (previous) globalThis.window = previous; else delete globalThis.window; });
  const w = globalThis.window = {
    location: new URL('file:///app/index.html#/watch?applyRoomPlayback=1&ep=7'),
    history: { state, replaceState(value, _, url) { assert.equal(value, state); w.location = new URL(url, w.location); } },
  };
  const params = getWatchParams();
  params.delete('applyRoomPlayback');
  replaceWatchParams(params);
  assert.equal(w.location.hash, '#/watch?ep=7');
  replaceWatchParams(new URLSearchParams());
  assert.equal(w.location.href, 'file:///app/index.html#/watch');
  w.location = new URL('https://app.test/watch?tv=1&webplayer=1');
  replaceWatchParams(new URLSearchParams({ ep: '0' }));
  assert.equal(w.location.href, 'https://app.test/watch?ep=0&tv=1');
});

test('A2 → B1 → C9 keeps episode 2 and its original resume address, not episode 1 or 9', () => {
  const a = { releaseId: '4', ep: 2, sourceId: '1', dubberId: '7', dubberName: 'a', sourceName: 'A' };
  const b = { ...a, ep: 1, sourceId: '2', sourceName: 'B' };
  const c = { ...a, ep: 9, sourceId: '3', sourceName: 'C' };
  const positions = progressPositions([1, 2, 3].map(position => ({ position, name: `Серия ${position}` })));
  const first = remapProgress(a, b, 2, positions);
  const bNext = { ...b, ep: 2 };
  const next = advanceProgress(b, first, 3, bNext);
  assert.deepEqual(progressFor(bNext, next), { ...a, ep: 3 }, 'B2 must not overwrite progress for A2');
  assert.deepEqual(progressFor(b, first), a);
  const third = [{ position: 8, name: 'Серия 1' }, { position: 9, name: 'Серия 2' }];
  assert.equal(matchEpisode(b, [], third, first.number), 9);
  const second = remapProgress(progressFor(b, first), c, first.number);
  assert.deepEqual(progressFor(c, structuredClone(second)), a);
  assert.equal(progressFor({ ...c, ep: 10 }, second).ep, 10);
  assert.equal(progressFor({ ...c, releaseId: '5' }, second).ep, 9);
});
