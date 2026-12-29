import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Real Web/renderer modules. Only the DOM, wall clock, network and session storage are simulated.
const bundle = (await build({
  stdin: { contents: `
    export * from './src/fluo/sync/index.ts';
    export * from './src/fluo/sync/clock-offset.ts';
    export * from './src/fluo/sync/correction.ts';
    export * from './src/fluo/player/kernel.ts';
    export * from './src/fluo/rooms-api.ts';
    export * from './src/services/lobby-state.ts';
    export * from './src/services/lobby-ws.ts';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_ANIXBACK_ORIGIN: 'https://api.test' }) },
})).outputFiles[0].text;
let instance = 0;
function loadClient() {
  return import(`data:text/javascript;base64,${Buffer.from(bundle).toString('base64')}#${instance++}`);
}
const media = { releaseId: '23', sourceId: '1', ep: '0', episodeNumber: 1, title: 'Test', sourceName: 'Test', provider: 'ani', sourceKey: 'ani:abc' };
const clock = { content: media, mediaOrigin: 99, t0: 19_000, seq: 4, paused: false, rate: 1 };
const participant = { id: 1, login: 'Tester', peerId: 'me', role: 'host' };
const joined = {
  type: 'joined', roomId: 'room', code: 'ABC', mediaVersion: 2, stateVersion: 6, serverTime: 20_000,
  hostPeerId: 'me', participants: [participant], clock, barrier: false, chatHistory: [],
};

async function fixture(t) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1_000_000 });
  const storage = new Map();
  const sockets = [];
  const events = [];
  const ipc = [];
  const win = Object.assign(new EventTarget(), {
    electron: { sendLobbySyncStateToPlayer: p => ipc.push(p) },
    location: new URL('https://app.test'),
  });
  for (const type of ['lobby:remotePlayback', 'lobby:chat', 'lobby:chatHistory', 'lobby:syncPause', 'lobby:syncResume', 'lobby:viewerState',
    'lobby:participantsChanged', 'lobby:left', 'fluo:commandRejected', 'fluo:session', 'fluo:joined', 'lobby:actionLogIngest']) {
    win.addEventListener(type, ev => events.push({ type, ...ev.detail }));
  }
  class WebSocket {
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    open() { this.readyState = 1; this.onopen(); }
    send(data) { this.sent.push(JSON.parse(data)); }
    message(data) { this.onmessage({ data: JSON.stringify(data) }); }
    close(code = 1006) { this.readyState = 3; this.onclose({ code }); }
  }
  const sessionStorage = {
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: k => storage.delete(k),
  };
  const requests = [];
  const fetch = async (url, opts) => {
    requests.push({ url, body: JSON.parse(opts.body) });
    return Response.json({ ...joined, myPeerId: 'me', peerSecret: 'test-secret', left: true });
  };
  for (const [key, value] of Object.entries({ window: win, sessionStorage, WebSocket, fetch })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const api = await loadClient();
  function start() {
    api.rememberFluoPeerSecret('room', 'ABC', 'me', 'test-secret');
    api.setFluoRoom('room', { myPeerId: 'me', roomCode: 'ABC' });
    return sockets.at(-1);
  }
  function enter(packet = joined) {
    const ws = start();
    ws.open();
    ws.message(packet);
    return ws;
  }
  return { api, start, enter, sockets, ipc, storage, requests, events, by: type => events.filter(e => e.type === type) };
}

class Video extends EventTarget {
  isConnected = true;
  hidden = false;
  duration = 300;
  playbackRate = 1;
  paused = false;
  readyState = 4;
  currentTime = 100;
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
  async play() { this.paused = false; this.dispatchEvent(new Event('play')); }
}

test('drift: boundaries on both sides, no accumulating speed and explicit seek to zero', async () => {
  const { fluoCorrection, fluoTargetTime } = await loadClient();
  for (const sign of [-1, 1]) {
    for (const drift of [0, 0.39, 0.4, 1, 2, 2.01]) {
      const target = 1200 + sign * drift;
      const result = fluoCorrection(1200, target, false);
      assert.equal(result.seek, drift > 2 ? target : null);
      assert.equal(result.rate, drift >= 0.4 && drift <= 2 ? 1 + sign * 0.05 : 1);
      assert.equal(fluoCorrection(1200, target, true).rate, 1);
    }
  }
  assert.equal(fluoCorrection(0.1, 0, true, true).seek, 0);
  assert.equal(fluoCorrection(4, NaN, false).seek, null);
  const sample = { currentTime: 20, sampledAt: 1000, rate: 1.5, paused: false };
  assert.equal(fluoTargetTime(sample, 3000), 23);
  assert.equal(fluoTargetTime(sample, 900), 20);
  assert.equal(fluoTargetTime({ ...sample, paused: true }, 3000), 20);
});

test('NTP removes server processing time and picks the lowest RTT, then expires it', async () => {
  const { fluoClockSample, createFluoClockOffset } = await loadClient();
  assert.equal(fluoClockSample(300, 100, 110, 299), null);
  assert.equal(fluoClockSample(10, 100, 103, 11), null);
  assert.equal(fluoClockSample(10, NaN, 103, 20), null);
  const fast = fluoClockSample(1000, 2050, 2060, 1110);
  assert.deepEqual(fast, { offsetMs: 1000, rttMs: 100 });
  const estimate = createFluoClockOffset(2);
  estimate.add(fast);
  assert.equal(estimate.add({ offsetMs: 900, rttMs: 400 }), 1000);
  assert.equal(estimate.add({ offsetMs: 990, rttMs: 200 }), 990);
});

test('serverTime bootstraps a skewed clock; one solicited pong adjusts IPC position exactly once', async t => {
  const { enter, api, ipc, by } = await fixture(t);
  const ws = enter();
  assert.equal(by('lobby:remotePlayback')[0].playback.currentTime, 100);
  const ping = ws.sent.find(p => p.type === 'ping');
  t.mock.timers.tick(100);
  const pong = { type: 'pong', clientTs: ping.clientTs, t0: 20_000, t2: 20_020 };
  ws.message(pong);
  ws.message({ ...pong, t0: 200_000, t2: 200_020 });
  assert.equal(api.fluoServerNow(), 20_060);
  ws.message({ ...joined, type: 'snapshot' });
  assert.equal(ipc.length, 1);
  assert.equal(ipc[0].position, 100.06);
  assert.equal(ipc[0].sampledAt, Date.now());
  assert.equal(ipc[0].seq, 4);
  assert.equal(ipc[0].mediaVersion, 2);
  assert.equal(ipc[0].sourceKey, media.sourceKey);
  assert.equal(api.fluoTargetTime(ipc[0], Date.now() + 1000), 101.06);
});

test('Web: snapshot gently corrects until aligned; no duplicate IPC, play, pause or sync command echo', async t => {
  const { api, enter, ipc } = await fixture(t);
  const player = api.getFluoPlayer();
  const video = new Video();
  player.bind({ video });
  player.setContent(media);
  const ws = enter();
  const tick = () => ws.message({ ...joined, type: 'snapshot' });
  for (const [local, rate] of [[99, 1.05], [99.2, 1.05], [99.7, 1], [100.8, 0.95]]) {
    video.currentTime = local;
    tick();
    assert.equal(video.playbackRate, rate);
    assert.equal(video.currentTime, local);
  }
  video.currentTime = 96;
  video.seeking = true;
  tick();
  assert.equal(video.currentTime, 96);
  video.seeking = false;
  tick();
  assert.equal(video.currentTime, 100);
  assert.equal(video.playbackRate, 1);
  video.paused = true;
  tick();
  await Promise.resolve();
  assert.equal(video.paused, false);
  video.currentTime = 99;
  tick();
  assert.equal(video.playbackRate, 1.05);
  api.leaveFluo();
  assert.equal(video.playbackRate, 1);
  assert.equal(ipc.length, 0);
  assert.equal(ws.sent.filter(p => p.type === 'command').length, 0);
});

test('final frame stays put during host handover; forced seek remains available', async t => {
  const { enter, api } = await fixture(t);
  const video = new Video();
  const player = api.getFluoPlayer();
  player.bind({ video });
  player.setContent(media);
  const ws = enter();
  video.currentTime = video.duration;
  video.paused = true;
  for (const ended of [false, true]) {
    video.ended = ended;
    ws.message({ ...joined, type: 'snapshot' });
    assert.equal(video.paused, true);
    assert.equal(video.currentTime, video.duration);
  }
  player.applyClockSnapshot({ content: media, currentTime: 0, paused: true, forceSeek: true });
  assert.equal(video.currentTime, 0);
});

test('no fabricated seq; ignore superseded seeks, duplicate ack, stale room and playback revisions', async t => {
  const { api, enter, by, ipc } = await fixture(t);
  const ws = enter();
  const send = currentTime => api.pushFluoCommand('seek', { ...media, mediaVersion: 2, currentTime });
  send(41); send(0);
  assert.deepEqual(ws.sent.filter(p => p.type === 'command').map(p => [p.commandId, p.mediaVersion, p.payload.currentTime]), [[1, 2, 41], [2, 2, 0]]);
  assert.equal(api.getFluoClock().seq, 4);
  ws.message({ ...joined, type: 'snapshot' });
  assert.equal(ipc.length, 0);
  const first = { ...joined, type: 'clock', action: 'seek', fromPeerId: 'me', stateVersion: 7, commandId: 1,
    clock: { ...clock, seq: 5, mediaOrigin: 41, t0: 20_000 } };
  ws.message(first);
  assert.equal(by('lobby:remotePlayback').length, 1);
  const second = { ...first, stateVersion: 8, commandId: 2, clock: { ...first.clock, seq: 6, mediaOrigin: 0 } };
  ws.message(second);
  ws.message({ ...second, type: 'command_ack', ok: true });
  ws.message({ ...second, roomId: 'other', clock: { ...clock, seq: 8 } });
  ws.message({ ...first, fromPeerId: 'other', stateVersion: 100 });
  ws.message({ ...first, stateVersion: 7, type: 'barrier_start', mediaVersion: 3 });
  assert.equal(by('lobby:remotePlayback').length, 2);
  const accepted = by('lobby:remotePlayback')[1];
  assert.equal(accepted.playback.currentTime, 0);
  assert.equal(accepted.playback.action, null);
  assert.equal(accepted.fromPeerId, 'me');
  assert.equal(api.isFluoBarrier(), false);
  send(9);
  ws.message({ ...second, type: 'command_ack', ok: false, reason: 'forbidden', commandId: 3 });
  assert.equal(by('fluo:commandRejected')[0].reason, 'forbidden');
  assert.equal(api.getFluoClock().seq, 6);
  assert.equal(by('lobby:remotePlayback').length, 3);
});

test('own seek echo is soft, peer seek explicit, rejected paused seek restores even sub-threshold drift once', async t => {
  const { api, enter, by, ipc } = await fixture(t);
  const ws = enter();
  const decision = (p, local) => api.fluoCorrection(local, api.fluoTargetTime(p), p.paused, p.action === 'seek' || p.forceSeek === true);
  api.pushFluoCommand('seek', { ...media, currentTime: 50 });
  ws.message({ type: 'clock', action: 'seek', fromPeerId: 'me', commandId: 1, mediaVersion: 2, stateVersion: 7,
    clock: { ...clock, seq: 5, mediaOrigin: 50, t0: 20_000 } });
  const own = by('lobby:remotePlayback').at(-1);
  assert.equal(own.action, null);
  assert.equal(decision(own.playback, 50.15).seek, null);
  const roomClock = { ...clock, seq: 6, mediaOrigin: 60, t0: 20_000, paused: true };
  ws.message({ type: 'clock', action: 'seek', fromPeerId: 'other', mediaVersion: 2, stateVersion: 8, clock: roomClock });
  const remote = by('lobby:remotePlayback').at(-1);
  assert.equal(remote.action, 'seek');
  assert.equal(decision(remote.playback, 60.15).seek, 60);
  api.pushFluoCommand('seek', { ...media, currentTime: 60.15, paused: true });
  ws.message({ type: 'command_ack', commandId: 2, ok: false, reason: 'forbidden', mediaVersion: 2, stateVersion: 8, clock: roomClock });
  const rollback = by('lobby:remotePlayback').at(-1);
  assert.equal(rollback.action, null);
  assert.equal(rollback.forceSeek, true);
  assert.equal(rollback.playback.forceSeek, true);
  assert.equal(decision(rollback.playback, 60.15).seek, 60);
  ws.message({ type: 'snapshot', clock: roomClock, mediaVersion: 2, stateVersion: 8 });
  assert.notEqual(ipc.at(-1).forceSeek, true);
  assert.notEqual(api.getLastPlayback().forceSeek, true);
});

test('barrier preserves source-switch position, fences stale ready/status/preview/playback and heals via snapshot', async t => {
  const { api, enter, by } = await fixture(t);
  const ws = enter();
  const next = { ...media, ep: '1', sourceId: '2', sourceKey: 'ani:other' };
  const barrier = { ...joined, type: 'barrier_start', mediaVersion: 3, stateVersion: 8, barrier: true,
    reason: 'source', action: 'changeEpisode', fromPeerId: 'other', clock: { ...clock, content: next, paused: true, seq: 5, mediaOrigin: 100 } };
  ws.message(barrier);
  assert.equal(api.getFluoMediaVersion(), 3);
  assert.equal(api.getFluoBarrierPayload().playback.currentTime, 100);
  assert.equal(api.getFluoBarrierPayload().playback.episodeNumber, 1);
  assert.equal(api.getFluoBarrierPayload().reason, 'source');
  assert.equal(by('lobby:syncPause')[0].mediaVersion, 3);
  const before = ws.sent.length;
  api.sendFluoSyncReady(20, 2);
  api.sendFluoPresence({ inPlayer: true, currentTime: 20, ready: true, mediaVersion: 2 });
  api.reportFluoSource({ state: 'ready', mediaVersion: 2 });
  api.pushFluoCommand('play', { ...media, mediaVersion: 2 });
  ws.message({ ...joined, stateVersion: 10, type: 'barrier_end' });
  assert.equal(api.isFluoBarrier(), true);
  assert.equal(ws.sent.length, before);
  api.notifyFluoPlayerSynced(100, 3);
  assert.deepEqual(ws.sent.at(-1), { type: 'sync_ready', currentTime: 100, mediaVersion: 3, seq: 5 });
  api.sendFluoPreviewFrame('data:image/jpeg;base64,' + 'A'.repeat(100));
  assert.equal(ws.sent.at(-1).mediaVersion, 3);
  ws.message({ ...barrier, type: 'snapshot', stateVersion: 9, barrier: false, clock: { ...barrier.clock, seq: 6, paused: false, t0: 20_000 } });
  assert.equal(by('lobby:syncResume').length, 1);
  assert.equal(api.getFluoBarrierPayload(), null);
});

test('F5 reclaims only the active peer with its existing secret; leave removes session and chat', async t => {
  const { api, storage, events, sockets, requests } = await fixture(t);
  const seed = { ...media, url: 'https://cdn.test/private', headers: { example: 'no' } };
  const room = await api.createFluoRoom({}, seed, { password: 'test-password' });
  assert.equal(room.peerSecret, undefined);
  assert.deepEqual(requests[0].body.clock.content, media);
  api.setLobbyRoom(room.roomId, { ...room, roomCode: room.code });
  assert.equal(api.getLastPlayback().mediaVersion, 2);
  assert.equal(api.getLastPlayback().currentTime, 100);
  assert.equal(JSON.stringify([...storage]).includes('test-password'), false);
  const reload = await loadClient();
  assert.equal(reload.restoreFluoSession(), true);
  assert.equal(reload.restoreFluoSession(), false);
  assert.equal(requests.length, 1);
  const ws = sockets.at(-1);
  ws.open();
  assert.deepEqual(ws.sent[0], { type: 'join', roomId: 'room', peerId: 'me', peerSecret: 'test-secret' });
  ws.message({ ...joined, barrier: true, chatHistory: [{ id: 'm', text: 'Привет', fromPeerId: 'me' }] });
  assert.equal(reload.getFluoBarrierPayload().mediaVersion, 2);
  assert.equal(reload.getFluoChatHistory()[0].self, true);
  assert.equal(JSON.stringify(events).includes('test-secret'), false);
  reload.leaveFluo();
  assert.equal(reload.getFluoChatHistory().length, 0);
  assert.equal(reload.getLastPlayback(), null);
  assert.equal((await loadClient()).restoreFluoSession(), false);
  assert.equal(JSON.stringify([...storage]).includes('test-secret'), false);
});

test('F5 publishes only the confirmed empty room and does not send an HTTP leave', async t => {
  const { enter, sockets, requests, events, by } = await fixture(t);
  enter();
  events.length = 0;
  const reload = await loadClient();
  assert.equal(reload.restoreFluoSession(), true);
  const ws = sockets.at(-1);
  ws.open();
  assert.equal(reload.getFluoRoomId(), null);
  assert.equal(reload.isFluoRestoring(), true);
  assert.equal(by('fluo:session').length, 0);
  assert.equal(by('lobby:participantsChanged').length, 0);
  ws.message({ ...joined, clock: null, mediaVersion: 0 });
  assert.equal(reload.isFluoRestoring(), false);
  assert.equal(by('fluo:session').at(-1).joined, true);
  assert.equal(reload.getFluoRoomId(), 'room');
  assert.deepEqual(by('fluo:session').map(s => [s.roomId, s.inLobby, s.mediaVersion]), [['room', true, 0]]);
  assert.equal(by('lobby:remotePlayback').length, 0);
  assert.equal(reload.getLastPlayback(), null);
  assert.equal(requests.length, 0);
});

test('changing A to B releases A with its own secret, not on same-room rebind or reconnect', async t => {
  const { api, enter, requests, sockets } = await fixture(t);
  enter();
  api.setFluoRoom('room', { roomCode: 'ABC', myPeerId: 'me' });
  assert.equal(requests.length, 0);
  api.rememberFluoPeerSecret('other', 'NEW', 'me2', 'test-2');
  api.setFluoRoom('other', { roomCode: 'NEW', myPeerId: 'me2' });
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/room\/room\/leave$/);
  assert.deepEqual(requests[0].body, { peerId: 'me', peerSecret: 'test-secret' });
  assert.equal(api.getFluoPeerSecret('room'), null);
  const ws = sockets.at(-1);
  ws.open();
  ws.message({ ...joined, roomId: 'other', code: 'NEW' });
  ws.close();
  t.mock.timers.tick(500);
  sockets.at(-1).open();
  assert.equal(sockets.at(-1).sent[0].peerSecret, 'test-2');
  assert.equal(requests.length, 1);
});

test('leave sends its secret before detach, publishes an empty session and cannot clear a later room', async t => {
  const { api, enter, by, requests } = await fixture(t);
  enter();
  const pendingLeave = api.leaveFluoRoomHttp('room', null, 'me');
  api.leaveLobby();
  assert.equal(requests[0].body.peerSecret, 'test-secret');
  const empty = by('fluo:session').at(-1);
  assert.equal(empty.inLobby, false);
  assert.equal(empty.roomId, null);
  assert.deepEqual(empty.participants, []);
  api.rememberFluoPeerSecret('other', 'NEW', 'me2', 'test-2');
  api.setFluoRoom('other', { myPeerId: 'me2', roomCode: 'NEW' });
  assert.equal(await pendingLeave, true);
  assert.equal(api.getFluoRoomId(), 'other');
  assert.equal(api.getFluoPeerSecret('other', 'me2').secret, 'test-2');
  api.leaveFluo();
});

test('room presence updates and typing propagate even without a new RTT; history replay reflects deletions/reactions', async t => {
  const { api, enter, by } = await fixture(t);
  const ws = enter({ ...joined, chatHistory: [{ id: 'm1', text: 'hi', ts: 1 }] });
  api.sendFluoTyping(true);
  api.sendFluoPresence({ inPlayer: true, ready: false, buffering: true, currentTime: 3 });
  assert.deepEqual(ws.sent.slice(-2), [
    { type: 'typing', typing: true },
    { type: 'presence', inPlayer: true, ready: false, buffering: true, currentTime: 3, mediaVersion: 2 },
  ]);
  for (const typing of [true, false]) ws.message({ type: 'latency', participants: [
    { peerId: 'me', online: true, ready: true, inPlayer: true, typing, currentTime: 15, lagSeconds: 1 },
  ] });
  assert.deepEqual(by('lobby:participantsChanged').filter(e => e.latencyOnly).map(e => e.participants[0].typing), [true, false]);
  assert.equal(api.getCurrentParticipants()[0].lagSeconds, 1);
  assert.deepEqual(by('lobby:viewerState').at(-1).watchingPeerIds, ['me']);
  for (let i = 0; i < 2; i++) ws.message({ type: 'chat', id: 'm2', text: 'Пауза', system: true, systemKind: 'pause', ts: 2 });
  ws.message({ type: 'chat_reaction', messageId: 'm1', reactions: [{ count: 2 }] });
  assert.equal(api.getFluoChatHistory()[0].reactions[0].count, 2);
  ws.message({ type: 'chat_deleted', messageId: 'm1' });
  assert.equal(by('lobby:chat').length, 1);
  assert.deepEqual(api.getFluoChatHistory().map(m => m.systemKind), ['pause']);
});

test('deleted quotes disappear from replay; an empty reconnect history replaces the previous one', async t => {
  const { api, enter, sockets, by } = await fixture(t);
  const ws = enter({ ...joined, chatHistory: [
    { id: 'm1', text: 'original' }, { id: 'm2', text: 'response', reply: { id: 'm1', text: 'original' } },
    { id: 'm3', text: 'different', reply: { id: 'm2', text: 'response' } },
  ] });
  ws.message({ type: 'chat_deleted', messageId: 'm1' });
  assert.deepEqual(api.getFluoChatHistory().map(m => [m.id, m.reply?.id]), [['m2', undefined], ['m3', 'm2']]);
  ws.close();
  t.mock.timers.tick(500);
  const reconnected = sockets.at(-1);
  reconnected.open();
  reconnected.message({ ...joined, chatHistory: [] });
  assert.deepEqual(api.getFluoChatHistory(), []);
  assert.deepEqual(by('lobby:chatHistory').at(-1).messages, []);
});

test('reconnect deadline, exponential backoff and fresh join: no old socket events or stale playback replay', async t => {
  const { api, start, sockets } = await fixture(t);
  const old = start();
  const tick = ms => t.mock.timers.tick(ms);
  tick(8000); tick(399);
  assert.equal(old.readyState, 3);
  assert.equal(sockets.length, 1);
  tick(101);
  assert.equal(sockets.length, 2);
  sockets.at(-1).open();
  tick(8000); tick(799);
  assert.equal(sockets.length, 2);
  tick(201);
  const ws = sockets.at(-1);
  assert.equal(sockets.length, 3);
  ws.open();
  api.pushFluoCommand('seek', { ...media, currentTime: 3 });
  api.sendFluoChat({ text: 'test' });
  assert.deepEqual(ws.sent.map(m => m.type), ['join', 'ping']);
  ws.message(joined);
  old.message({ type: 'kicked' });
  assert.equal(api.isConnected(), true);
  assert.deepEqual(ws.sent.map(m => m.type), ['join', 'ping', 'chat']);
  ws.close();
  tick(500);
  assert.equal(sockets.length, 4);
  const fresh = sockets.at(-1);
  fresh.open();
  fresh.message(joined);
  fresh.close(4001);
  tick(40_000);
  assert.equal(sockets.length, 4);
  assert.equal(api.getFluoRoomId(), null);
});

test('missing pong expires a half-open WS despite snapshots; terminal resume errors stop retries', async t => {
  const { api, enter, sockets, storage } = await fixture(t);
  const ws = enter();
  for (let i = 0; i < 3; i++) {
    ws.message({ ...joined, type: 'snapshot' });
    t.mock.timers.tick(5000);
  }
  assert.equal(ws.readyState, 3);
  t.mock.timers.tick(500);
  assert.equal(sockets.length, 2);
  const next = sockets.at(-1);
  next.open();
  next.message({ type: 'error', code: 'unknown_peer' });
  t.mock.timers.tick(20_000);
  assert.equal(sockets.length, 2);
  assert.equal(api.isConnected(), false);
  assert.equal(JSON.stringify([...storage]).includes('test-secret'), false);
});

test('paused simultaneous seeks and a missed command on reconnect apply the last authorized position once', async t => {
  const { api, enter, sockets, by } = await fixture(t);
  const ws = enter();
  const pause = { ...clock, seq: 5, paused: true, mediaOrigin: 50 };
  ws.message({ ...joined, type: 'clock', action: 'seek', fromPeerId: 'other', stateVersion: 7, clock: pause });
  api.pushFluoCommand('seek', { ...media, currentTime: 51, paused: true });
  ws.message({ ...joined, type: 'clock', action: 'seek', fromPeerId: 'me', commandId: 1, stateVersion: 8,
    clock: { ...pause, seq: 6, mediaOrigin: 51 } });
  const own = by('lobby:remotePlayback').at(-1).playback;
  assert.equal(api.fluoCorrection(50, own.currentTime, own.paused, own.forceSeek).seek, 51);
  assert.equal(own.action, null);
  ws.close();
  t.mock.timers.tick(500);
  const fresh = sockets.at(-1);
  fresh.open();
  fresh.message({ ...joined, stateVersion: 9, clock: { ...pause, seq: 7, mediaOrigin: 9 } });
  const recovered = by('lobby:remotePlayback').at(-1).playback;
  assert.equal(recovered.forceSeek, true);
  assert.equal(recovered.currentTime, 9);
  assert.notEqual(api.getLastPlayback().forceSeek, true);
  assert.equal(fresh.sent.filter(m => m.type === 'command').length, 0);
});
