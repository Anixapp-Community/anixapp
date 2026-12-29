import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn, setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';

// Keep the real frame clock, controller, lease, graph, policy and persistence. Only
// substitute the browser, Svelte's reactive proxy and the two physical devices.
const compiled = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from './src/upscale/status.svelte';
    export * from './src/upscale/engine';
    export * from './src/views/Watch/core/upscale';` },
  banner: { js: 'const $state = x => x;' },
  bundle: true, write: false, format: 'esm', platform: 'browser', loader: { '.glsl': 'text' },
  define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'fake-renderer', setup(builder) {
    builder.onResolve({ filter: /^(\.\/webgpu|\.\/webgl|\.\.\/platform\/tv)$/ }, args => ({ path: args.path, namespace: 'fake' }));
    builder.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: `
      export const createWebGPU = (...args) => window.openDevice('webgpu', ...args);
      export const createWebGL = (...args) => window.openDevice('webgl2', ...args);
      export const isTvMode = () => false;` }));
  } }],
});
let instance = 0;
async function setup(t, config = {}) {
  const devices = [], order = [], store = new Map(), frames = new Map(), copies = [], visible = [];
  const area = { width: 1920, height: 1080 };
  const host = { parentElement: { getBoundingClientRect: () => area }, style: {}, firstChild: null,
    replaceChildren(canvas = null) { this.firstChild = canvas; } };
  const document = Object.assign(new EventTarget(), { hidden: false, createElement(tag) {
    assert.equal(tag, 'canvas');
    return { remove() { if (host.firstChild === this) host.firstChild = null; },
      getContext(type) {
        assert.equal(type, '2d');
        return { createLinearGradient: () => ({ addColorStop() {} }), fillRect() {},
          // Releasing the GPU resets its canvas; record the pixels and dimensions at copy time.
          drawImage: (source, ...args) => copies.push({ canvas: this, source, args,
            frame: source.frame, size: [source.width, source.height] }) };
      } };
  } });
  const video = { videoWidth: 1280, videoHeight: 720, readyState: 4, playbackRate: 1, currentTime: 0, paused: false,
    requestVideoFrameCallback(cb) { frames.set(0, cb); return 0; }, cancelVideoFrameCallback(id) { frames.delete(id); } };
  let tick = 0, number = 0;
  const window = Object.assign(new EventTarget(), { devicePixelRatio: 1, async openDevice(backend, canvas, lost) {
    order.push(backend);
    if (config.fail === backend) throw new Error('device unavailable');
    const renderer = { backend, canvas, gpu: 'Test ' + backend, float16: true, maxTextureSize: 4096,
      software: config.software === backend, draws: 0, destroyed: 0, prepared: [], lost,
      async prepare(graph) {
        this.prepared.push(graph.tier);
        Object.assign(canvas, graph.target);
        if (config.failPrepare === backend) throw new Error('bad shader');
        if (config.failModel?.includes(graph.tier)) throw new DOMException('bad shader', 'GPUPipelineError');
      },
      async draw(source) {
        if (config.invalidSize) { config.invalidSize = false; throw new Error('input size changed'); }
        this.draws++;
        canvas.frame = { time: source.currentTime, draw: this.draws };
        tick += config.costPerTier?.[this.prepared.at(-1)] ?? config.cost ?? 5;
      },
      destroy() { this.destroyed++; },
    };
    devices.push(renderer);
    if (config.opening) await config.opening.promise;
    return renderer;
  } });
  const globals = { document, window, navigator: { userAgent: config.ua ?? 'Linux', gpu: { requestAdapter() {} } },
    localStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
    performance: { now: () => tick } };
  for (const [k, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, k, original) : delete globalThis[k]);
  }
  const mod = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text + '\n//# sourceURL=upscale-runtime.js').toString('base64') + '#' + ++instance);
  const controller = new mod.UpscaleController();
  controller.onVisible = value => visible.push(value);
  t.after(() => controller.detach());
  const update = (model = 'auto', delay = 0) => controller.update({ model, host, video, limit: null, aspect: 'auto' }, delay);
  const frame = async () => {
    const cb = frames.get(0);
    frames.delete(0);
    video.currentTime = ++number / 24;
    cb(tick, { mediaTime: video.currentTime, presentedFrames: number });
    await turn();
  };
  const waitForStill = async (model, count) => {
    await wait(() => copies.length >= count && devices.at(-1)?.destroyed);
    assert.equal(copies.length, count);
    const { canvas, source, args, frame, size } = copies.at(-1);
    assert.equal(host.firstChild, canvas);
    assert.notEqual(canvas, source);
    assert.equal(source, devices.at(-1).canvas);
    assert.deepEqual(args, [0, 0]);
    assert.deepEqual([canvas.width, canvas.height], size);
    assert.deepEqual(frame, { time: video.currentTime, draw: devices.at(-1).draws });
    assert.ok(devices.every(device => device.destroyed === 1));
    assert.equal(frames.size, 0);
    assert.equal(controller.active, true);
    assert.equal(visible.at(-1), true);
    assert.equal(mod.upscaleStatus.active, model);
    return canvas;
  };
  const assertInactive = still => {
    assert.equal(host.firstChild, null);
    if (still) assert.ok(still.width * still.height <= 1, 'release the detached still’s backing store');
    assert.equal(controller.active, false);
    assert.equal(visible.at(-1), false);
    assert.equal(mod.upscaleStatus.active, null);
    assert.equal(frames.size, 0);
  };
  return { ...mod, update, controller, video, host, area, devices, frames, order, frame, store,
    copies, visible, waitForStill, assertInactive };
}

const wait = async fn => {
  const until = Date.now() + 3000;
  while (!fn() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(fn(), 'timed out waiting for renderer');
};

test('cold start is cancellable, first frame reveals canvas, pause freezes it and resume uses cached calibration', async t => {
  const { update, controller, video, host, area, devices, frame, frames, upscaleStatus,
    copies, visible, waitForStill } = await setup(t);
  update('auto', 2000);
  controller.stop();
  update('off');
  assert.equal(devices.length, 0);
  update('lite');
  await wait(() => frames.size);
  assert.equal(devices[0].draws, 4); // 1 warm-up + median of three completions
  assert.equal(visible.at(-1), false);
  await frame();
  assert.equal(visible.at(-1), true);
  assert.equal(upscaleStatus.active, 'lite');
  const canvas = host.firstChild;
  assert.equal(canvas.width, 1280);
  assert.equal(upscaleStatus.resolution, '1280×720 → 1920×1080');
  area.width = 1460;
  update('lite');
  assert.equal(host.firstChild, canvas);
  assert.equal(devices.length, 1);
  const liveDraws = devices[0].draws;
  video.paused = true;
  update('lite');
  assert.equal(frames.size, 0, 'pause cancels the frame callback synchronously');
  assert.equal(devices[0].destroyed, 0, 'keep the renderer until the final draw completes');
  assert.equal(visible.at(-1), true);
  assert.equal(upscaleStatus.active, 'lite');
  const still = await waitForStill('lite', 1);
  assert.deepEqual([still.width, still.height], [1280, 720]);
  assert.equal(devices.length, 1);
  assert.equal(devices[0].draws, liveDraws + 1);

  update('lite');
  await delay(125); // An unchanged key must stay idle even after the paused render debounce.
  assert.equal(host.firstChild, still);
  assert.equal(visible.at(-1), true);
  assert.equal(upscaleStatus.active, 'lite');
  assert.equal(devices.length, 1);
  assert.equal(devices[0].draws, liveDraws + 1);
  assert.equal(copies.length, 1);
  assert.equal(frames.size, 0);

  video.paused = false;
  update('lite');
  await wait(() => frames.size);
  assert.equal(host.firstChild, devices[1].canvas);
  assert.notEqual(host.firstChild, still);
  assert.equal(devices[1].draws, 0, 'cached profile skipped the calibration');
  await frame();
  assert.equal(devices[1].draws, 1);
  assert.equal(visible.at(-1), true);
  assert.equal(upscaleStatus.active, 'lite');
  document.hidden = true;
  update('lite');
  assert.equal(devices[1].destroyed, 1);
  assert.equal(frames.size, 0);
});

test('paused at time zero: enabling Lite, seeking and switching preset each show a fresh still until off', async t => {
  const { update, video, devices, waitForStill, assertInactive } = await setup(t);
  video.paused = true;
  update('off');
  assert.equal(devices.length, 0);
  update('lite');
  const first = await waitForStill('lite', 1);
  assert.deepEqual([first.width, first.height], [1280, 720]);

  video.currentTime = 12.5;
  update('lite');
  const sought = await waitForStill('lite', 2);
  assert.notEqual(sought, first);
  assert.equal(devices[1].draws, 1, 'a paused seek uses the cached profile for just one draw');

  update('s');
  const switched = await waitForStill('s', 3);
  assert.notEqual(switched, sought);
  assert.deepEqual(devices[2].prepared, ['s']);
  assert.deepEqual([switched.width, switched.height], [1920, 1080]);
  update('off');
  assertInactive(switched);
  assert.equal(devices.length, 3);
});

test('hiding the paused player removes the still; showing it redraws once and detach removes it', async t => {
  const { update, controller, video, waitForStill, assertInactive } = await setup(t);
  video.paused = true;
  update('lite');
  const first = await waitForStill('lite', 1);
  document.hidden = true;
  update('lite');
  assertInactive(first);
  document.hidden = false;
  update('lite');
  const second = await waitForStill('lite', 2);
  assert.notEqual(second, first);
  controller.detach();
  assertInactive(second);
});

test('hardware WebGL2 beats a software WebGPU adapter; no CNN runs on CPU', async t => {
  const { devices, update, frames, order, controller } = await setup(t, { software: 'webgpu' });
  update();
  await wait(() => frames.size);
  assert.deepEqual(order, ['webgpu', 'webgl2']);
  assert.deepEqual(devices[0].prepared, []);
  assert.equal(devices[0].destroyed, 1);
  assert.deepEqual(devices[1].prepared, ['m', 'high']);
  controller.detach();
  assert.equal(devices[1].destroyed, 1);
});

test('shader failure on Android releases WebGL before WebGPU fallback; late loss is inert', async t => {
  const { update, frames, order, devices, controller } = await setup(t, { ua: 'Android', failPrepare: 'webgl2' });
  update('s');
  await wait(() => frames.size);
  assert.deepEqual(order, ['webgl2', 'webgpu']);
  assert.equal(devices[0].destroyed, 1);
  devices[0].lost();
  assert.equal(frames.size, 1);
  controller.detach();
  devices[1].lost();
  assert.equal(devices[1].destroyed, 1);
  assert.equal(frames.size, 0);
});

test('adapter resolving after source teardown is destroyed without preparing a graph', async t => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  const opening = { promise, resolve };
  const { update, devices, controller, frames } = await setup(t, { opening });
  update();
  await wait(() => devices.length);
  controller.detach();
  opening.resolve();
  await turn();
  assert.equal(devices[0].destroyed, 1);
  assert.deepEqual(devices[0].prepared, []);
  assert.equal(frames.size, 0);
});

for (const action of ['resume', 'off']) {
  test(`late adapter for a paused frame is discarded after ${action}`, async t => {
    let resolve;
    const config = { opening: { promise: new Promise(done => { resolve = done; }) } };
    const { video, update, frames, frame, devices, copies, host, upscaleStatus, assertInactive } = await setup(t, config);
    video.paused = true;
    update('lite');
    await wait(() => devices.length);
    assert.equal(frames.size, 0);
    config.opening = null; // Only the paused request is stalled.
    if (action === 'resume') {
      video.paused = false;
      update('lite');
      await wait(() => frames.size);
      await frame();
    } else update('off');

    resolve();
    await turn();
    assert.equal(devices[0].destroyed, 1);
    assert.deepEqual(devices[0].prepared, []);
    assert.equal(devices[0].draws, 0);
    assert.equal(copies.length, 0);
    if (action === 'resume') {
      assert.equal(host.firstChild, devices[1].canvas);
      assert.equal(devices[1].destroyed, 0);
      assert.equal(upscaleStatus.active, 'lite');
      assert.equal(frames.size, 1);
    } else assertInactive();
  });
}

test('manual overload disables the filter, not playback, and is remembered across episodes', async t => {
  const config = {};
  const { update, devices, controller, frames, frame, video, upscaleStatus } = await setup(t, config);
  const notices = [];
  controller.onNotice = text => notices.push(text);
  update('s');
  await wait(() => frames.size);
  config.cost = 200;
  await frame(); await frame(); await frame();
  assert.equal(frames.size, 0);
  assert.equal(upscaleStatus.active, null);
  assert.match(notices[0], /не справляется/);
  assert.ok(!video.paused);
  controller.detach();
  update('s');
  await wait(() => devices.length > 1 && devices[1].destroyed);
  assert.equal(devices[1].draws, 0);
  assert.equal(devices.length, 2);
});

test('auto drops a tier after sustained overload and uses cached lower weights', async t => {
  const config = {};
  const { update, frames, frame, controller, devices, upscaleStatus } = await setup(t, config);
  const notices = [];
  controller.onNotice = text => notices.push(text);
  update();
  await wait(() => frames.size);
  config.cost = 200;
  await frame(); await frame(); await frame();
  config.cost = 5;
  await wait(() => frames.size);
  await frame();
  assert.equal(upscaleStatus.active, 'm');
  assert.deepEqual(devices[1].prepared, ['m']);
  assert.equal(devices[1].draws, 1);
  assert.match(notices[0], /снижен/);
});


test('Auto fits real device pixels, ignores a manual cap, and updates when the window changes', async t => {
  const { controller, video, host, area, frames, frame, devices } = await setup(t);
  const opts = { model: 'auto', aspect: 'auto', video, host, limit: 1080 };
  window.devicePixelRatio = 3;
  Object.assign(area, { width: 800, height: 600 });
  controller.update(opts, 0);
  await wait(() => frames.size);
  await frame();
  assert.deepEqual([host.style.width, host.style.height], ['800px', '450px']);
  assert.deepEqual([host.firstChild.width, host.firstChild.height], [2400, 1350]);
  controller.update({ ...opts, model: 'm' }, 0);
  await wait(() => frames.size);
  assert.equal(host.firstChild.height, 1080);
  Object.assign(area, { width: 320, height: 180 });
  controller.update(opts, 0);
  await wait(() => frames.size);
  assert.equal(host.firstChild.height, 720, 'small windows never trigger a 2× pass');
  assert.equal(devices.filter(d => !d.destroyed).length, 1);
});

test('a forced aspect ratio measures the visible video box rather than the whole window', async t => {
  const { controller, video, host, area, frames } = await setup(t);
  const opts = { model: 'auto', aspect: '4/3', video, host, limit: null };
  host.getBoundingClientRect = () => ({ width: 1440, height: 1080 });
  controller.update(opts, 0);
  await wait(() => frames.size);
  assert.equal(host.firstChild.height, 720);
  host.getBoundingClientRect = () => area;
  controller.update({ ...opts, aspect: '16/9' }, 0);
  await wait(() => frames.size);
  assert.equal(host.firstChild.height, 1080);
});

test('manual override runs a heavy mobile model without changing the safe profile or unlocking Auto', async t => {
  const config = { ua: 'Android', cost: 72 };
  const { controller, video, host, devices, frames, frame, store, upscaleStatus, area } = await setup(t, config);
  Object.assign(area, { width: 640, height: 360 });
  Object.assign(video, { videoWidth: 640, videoHeight: 360 });
  const opts = { model: 'high', aspect: 'auto', video, host, limit: null };
  controller.update(opts, 0);
  await wait(() => devices[0]?.destroyed);
  assert.equal(devices[0].draws, 0);
  const saved = store.get('anix:anime4k:profiles');
  controller.update({ ...opts, unlocked: true }, 0);
  await wait(() => frames.size || devices[1]?.destroyed);
  assert.equal(frames.size, 1);
  assert.deepEqual(devices[1].prepared, ['high']);
  for (let i = 0; i < 160; i++) await frame();
  assert.equal(upscaleStatus.active, 'high');
  assert.equal(upscaleStatus.models.high.status, 'unavailable', 'protected menu ratings survive an override');
  assert.equal(store.get('anix:anime4k:profiles'), saved);
  controller.update(opts, 0);
  await wait(() => devices[2]?.destroyed);
  assert.equal(frames.size, 0);
  config.cost = 6;
  controller.update({ ...opts, model: 'auto', unlocked: true }, 0);
  await wait(() => frames.size);
  await frame();
  assert.equal(upscaleStatus.active, 'm');
  assert.ok(!devices.at(-1).prepared.includes('high'));
});

test('manual override cannot request a graph that exceeds the mobile memory budget', async t => {
  const { video, host, area, acquire, devices } = await setup(t, { ua: 'Android' });
  const result = await acquire({ mode: 'high', unlocked: true, source: video, signal: new AbortController().signal,
    dims: { input: area, target: { width: 3840, height: 2160 } } });
  assert.equal(result, null);
  assert.deepEqual(devices[0].prepared, []);
  assert.equal(host.firstChild, null);
});

test('Auto recovers a tier only after sustained headroom and does not oscillate after a second overload', async t => {
  const config = {};
  const { update, frames, frame, devices, upscaleStatus } = await setup(t, config);
  update();
  await wait(() => frames.size);
  config.cost = 200;
  for (let i = 0; i < 3; i++) await frame();
  config.cost = 5;
  await wait(() => frames.size);
  for (let i = 0; i < 500; i++) await frame();
  assert.equal(upscaleStatus.active, 'm');
  assert.equal(devices.length, 2);
  for (let i = 0; i < 450 && frames.size; i++) await frame();
  assert.equal(frames.size, 0, 'one controlled trial after stable frames');
  await wait(() => frames.size);
  await frame();
  assert.equal(upscaleStatus.active, 'high');
  config.cost = 200;
  for (let i = 0; i < 3; i++) await frame();
  config.cost = 4;
  await wait(() => frames.size);
  for (let i = 0; i < 1550; i++) await frame();
  assert.equal(upscaleStatus.active, 'm');
  assert.equal(devices.length, 4);
});

test('Auto revisits a skipped High after recovering from S to M', async t => {
  const config = { costPerTier: { m: 25 } };
  const { update, frames, frame, devices, upscaleStatus } = await setup(t, config);
  update();
  await wait(() => frames.size);
  assert.deepEqual(devices[0].prepared, ['m', 's']);
  config.costPerTier.m = 5;
  for (const tier of ['s', 'm', 'high']) {
    await wait(() => frames.size);
    await frame();
    assert.equal(upscaleStatus.active, tier);
    if (tier === 'high') break;
    for (let i = 0; i < 900 && frames.size; i++) await frame();
    assert.equal(frames.size, 0, `one step up from ${tier}`);
  }
});

test('a recovery trial never transfers a verdict to a different GPU', async t => {
  const config = { cost: 14 };
  const { update, frames, frame, devices, upscaleStatus } = await setup(t, config);
  update();
  await wait(() => frames.size);
  assert.deepEqual(devices[0].prepared, ['m']);
  Object.assign(config, { cost: 5, fail: 'webgpu', software: 'webgl2' });
  for (let i = 0; i < 900 && frames.size; i++) await frame();
  assert.equal(frames.size, 0);
  await wait(() => frames.size || devices[1]?.destroyed);
  assert.deepEqual(devices[1].prepared, ['lite']);
  await frame();
  assert.equal(upscaleStatus.active, 'lite');
});

test('Auto does not promote a fast-looking graph that would miss the current playback deadline', async t => {
  const config = { cost: 14 };
  const { update, video, frames, frame, devices, upscaleStatus } = await setup(t, config);
  video.playbackRate = 3;
  update();
  await wait(() => frames.size);
  Object.assign(config, { cost: 3, costPerTier: { high: 16 } });
  for (let i = 0; i < 2500 && frames.size; i++) await frame();
  assert.equal(frames.size, 0);
  await wait(() => frames.size);
  assert.deepEqual(devices[1].prepared, ['high', 'm']);
  await frame();
  assert.equal(upscaleStatus.active, 'm');
});

test('a failed High shader keeps M, unsuccessful CNNs still permit native DoG without changing APIs', async t => {
  const config = { failModel: ['high'] };
  const { update, frames, frame, controller, order, devices, upscaleStatus, store } = await setup(t, config);
  update();
  await wait(() => frames.size);
  await frame();
  assert.deepEqual(order, ['webgpu']);
  assert.equal(upscaleStatus.active, 'm');
  assert.deepEqual(devices[0].prepared, ['m', 'high', 'm']);
  controller.detach();
  store.clear();
  config.failModel = ['s', 'm'];
  update();
  await wait(() => frames.size);
  await frame();
  assert.equal(upscaleStatus.active, 'lite');
  assert.deepEqual(devices[1].prepared, ['m', 's', 'lite']);
  assert.equal(upscaleStatus.models.m.status, 'unavailable');
});

test('quota exhaustion cannot resurrect the overloaded model on the next play', async t => {
  const config = {};
  const { update, controller, frames, frame, devices, upscaleStatus } = await setup(t, config);
  update();
  await wait(() => frames.size);
  localStorage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  config.cost = 200;
  await frame(); await frame(); await frame();
  config.cost = 4;
  await wait(() => frames.size);
  await frame();
  assert.equal(upscaleStatus.active, 'm');
  controller.stop();
  update();
  await wait(() => frames.size);
  assert.deepEqual(devices[2].prepared, ['m']);
});

test('Electron minimized window stops GPU even with backgroundThrottling off', async t => {
  const { update, frames, devices, controller } = await setup(t);
  update('lite');
  await wait(() => frames.size);
  document.documentElement = { hasAttribute: key => key === 'data-anix-player-hidden' };
  assert.equal(document.hidden, false);
  update('lite');
  assert.equal(controller.active, false);
  assert.equal(devices[0].destroyed, 1);
  assert.equal(frames.size, 0);
  document.documentElement = null;
  update('lite');
  await wait(() => frames.size);
  assert.equal(controller.active, true);
});

test('a source resize between callbacks restarts at the new size, not on another backend', async t => {
  const config = {};
  const { update, frames, frame, video, host, order } = await setup(t, config);
  update('lite');
  await wait(() => frames.size);
  config.invalidSize = true;
  video.videoWidth = 640;
  video.videoHeight = 360;
  await frame();
  await wait(() => frames.size);
  assert.equal(host.firstChild.width, 640);
  assert.deepEqual(order, ['webgpu', 'webgpu']);
});

test('cross-window rechecks pause rendering and ignore stale completion notifications', async t => {
  const { listenForRechecks, controller, update, frames, devices } = await setup(t);
  const stop = listenForRechecks(checking => {
    controller.setChecking(checking, 'remote');
    if (!checking) update('lite');
  });
  const send = newValue => window.dispatchEvent(Object.assign(new Event('storage'), { key: 'anix:anime4k:retest', newValue }));
  try {
    update('lite');
    await wait(() => frames.size);
    send('start:2|1280x720>1920x1080');
    assert.equal(frames.size, 0);
    send('end:1|1280x720>1920x1080');
    controller.detach(); // A new series must still respect the other window's recheck.
    update('lite');
    await delay(50);
    assert.equal(devices.length, 1);
    assert.equal(frames.size, 0);
    send('end:2|1280x720>1920x1080');
    await wait(() => frames.size);
  } finally {
    stop();
  }
});


test('paused player invalidates prior unavailable ratings after recheck in another window', async t => {
  const { update, video, listenForRechecks, controller, loadDeviceProfile, upscaleStatus, store, devices } = await setup(t);
  video.paused = true;
  update('off');
  await loadDeviceProfile();
  assert.equal(devices.length, 1);
  upscaleStatus.models.s.status = 'unavailable';
  const stop = listenForRechecks(checking => controller.setChecking(checking));
  for (const state of ['start', 'end']) {
    window.dispatchEvent(Object.assign(new Event('storage'), {
      key: 'anix:anime4k:retest', newValue: `${state}:42|1280x720>1920x1080`,
    }));
  }
  assert.equal(upscaleStatus.revision, 1);
  assert.equal(upscaleStatus.models.s.status, 'unknown');
  assert.equal(store.size, 0);
  await loadDeviceProfile();
  assert.equal(devices.length, 2);
  stop();
});
