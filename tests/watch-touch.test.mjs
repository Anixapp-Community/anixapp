import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundled = await build({ stdin: { contents: `
  export * from './src/views/Watch/_touchGestures.ts';
  export * from './src/views/Watch/_clickGate.ts';
  export * from './src/views/Watch/_chatMode.ts';`, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser' });
const { createVideoTaps, createClickOrDblclick, readChatMode, saveChatMode } =
  await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));

const point = (clientX, clientY = 75) => ({ clientX, clientY });
function surface(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const actions = [];
  const taps = createVideoTaps(() => actions.push('controls'), delta => actions.push(delta));
  const tap = (x, start) => {
    taps.start(point(x), 240, start);
    taps.end(point(x), start + 40);
  };
  return { actions, taps, tap, tick: ms => t.mock.timers.tick(ms) };
}

test('a single touch toggles controls exactly once without playing', t => {
  const { tap, actions, tick } = surface(t);
  tap(40, 0);
  tick(180);
  assert.deepEqual(actions, []);
  tick(150);
  assert.deepEqual(actions, ['controls']);
});

test('double tap seeks by 10 s relative to the video pane, even if the second release is later', t => {
  const { taps, tap, actions, tick } = surface(t);
  tap(60, 0);
  tick(230);
  taps.start(point(68), 240, 270);
  tick(80);
  taps.end(point(73), 350);
  tap(330, 400);
  tap(342, 540);
  tick(600);
  assert.deepEqual(actions, [-10, 10]);
});

test('successive double taps seek once per pair, then return to single-tap mode', t => {
  const { tap, actions, tick } = surface(t);
  for (const ms of [0, 130, 260, 390]) {
    tap(400, ms);
    tick(130);
  }
  tick(400);
  assert.deepEqual(actions, [10, 10]);
  tap(400, 920);
  tick(400);
  assert.deepEqual(actions, [10, 10, 'controls']);
});

test('opposite halves, distant taps and long presses cannot seek', t => {
  const { taps, tap, actions, tick } = surface(t);
  tap(234, 0);
  tap(246, 110);
  tap(422, 230);
  tick(400);
  taps.start(point(80), 240, 750);
  taps.end(point(80), 1400);
  tick(500);
  assert.deepEqual(actions, ['controls']);
});

test('a second swipe, cancellation, or teardown cancels any pending single', t => {
  const { taps, tap, actions, tick } = surface(t);
  tap(40, 0);
  taps.start(point(40), 240, 130);
  taps.end(point(95), 190);
  tick(450);
  tap(400, 900);
  taps.cancel();
  tick(450);
  taps.start(point(50), 240, 1600);
  taps.cancel();
  taps.end(point(50), 1650);
  tick(450);
  assert.deepEqual(actions, []);
});

test('synthetic clicks do not trigger the desktop playback or fullscreen handlers', t => {
  const { actions, tick } = surface(t);
  const clicks = createClickOrDblclick({ onSingle: () => actions.push('play'), onDouble: () => actions.push('fullscreen') });
  clicks.handle({ button: 0, pointerType: 'touch' });
  clicks.handle({ button: 0, sourceCapabilities: { firesTouchEvents: true } });
  clicks.handle({ button: 2 });
  tick(400);
  assert.deepEqual(actions, []);
  const mouse = { button: 0, pointerType: 'mouse' };
  clicks.handle(mouse);
  tick(400);
  clicks.handle(mouse);
  clicks.handle(mouse);
  tick(400);
  assert.deepEqual(actions, ['play', 'fullscreen']);
});

test('chat modes survive reopening a room and invalid or inaccessible storage falls back to panel', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const data = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
  } });
  assert.equal(readChatMode(), 'panel');
  for (const mode of ['overlay', 'hidden', 'panel']) {
    saveChatMode(mode);
    assert.equal(readChatMode(), mode);
  }
  data.set(data.keys().next().value, 'invalid');
  assert.equal(readChatMode(), 'panel');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('disabled'); } });
  assert.doesNotThrow(() => saveChatMode('hidden'));
  assert.equal(readChatMode(), 'panel');
});
