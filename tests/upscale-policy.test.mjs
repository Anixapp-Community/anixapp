import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from './src/upscale/policy';
    export * from './src/upscale/profile';
    export * from './src/upscale/frames';
    export * from './src/upscale/graph';
    export * from './src/views/Watch/core/buffer-limits';` },
  loader: { '.glsl': 'text' }, bundle: true, write: false, format: 'esm', platform: 'browser',
});
const {
  newProfile, targetFor, stepDownTarget, buildGraph, fitsMemory, rating, median, calibrate, demote, tiers,
  restore, save, lastDimensions, renderFrames, Watchdog, bufferLimits,
} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const size = (width, height) => ({ width, height });
const hd = size(1280, 720), full = size(1920, 1080), uhd = size(3840, 2160);
const pc = { cores: 8, memory: 8, mobile: false, platform: 'PC' };
const mobile = { ...pc, mobile: true, platform: 'Android' };
const gpu = { backend: 'webgpu', maxTextureSize: 8192, float16: true, software: false, gpu: 'Test' };
const dims = { input: hd, target: full };
const fresh = (renderer = gpu, hw = pc, pair = dims) => newProfile(renderer, hw, pair);

test('native, HiDPI, 1.2 cutoff, portrait, user cap and 4K intermediate limit', () => {
  assert.deepEqual(targetFor(hd, size(1536, 864), 1, null), hd);
  assert.deepEqual(targetFor(hd, size(1920, 864), 1, null), hd);
  assert.deepEqual(targetFor(hd, size(960, 540), 2, null), full);
  assert.deepEqual(targetFor(hd, uhd, 3, 1080), full);
  assert.deepEqual(targetFor(full, size(2560, 1440), 1, 2160), uhd);
  assert.deepEqual(targetFor(full, size(1920, 1080), 1, 1440), size(2560, 1440));
  assert.deepEqual(targetFor(full, size(2560, 1440), 1, 1080), full);
  assert.deepEqual(targetFor(full, uhd, 2, null), uhd);
  assert.deepEqual(targetFor(size(2560, 1440), uhd, 1, null), size(2560, 1440));
  assert.deepEqual(targetFor(size(540, 960), size(1080, 1920), 2, null), size(1080, 1920));
  assert.deepEqual(targetFor(size(640, 360), uhd, 4, null), hd);
  assert.equal(fitsMemory(buildGraph('high', { input: full, target: uhd }), mobile), false);
  assert.equal(fitsMemory(buildGraph('high', { input: full, target: uhd }), pc), true);
  assert.equal(fitsMemory(buildGraph('lite', dims), mobile), true);
  // Quantized height buckets keep small window resizes on the same GPU pipeline.
  assert.deepEqual(targetFor(hd, size(1600, 900), 1, null), targetFor(hd, size(1650, 928), 1, null));
  assert.deepEqual(targetFor(hd, size(1600, 900), 1, null), full);
  assert.deepEqual(stepDownTarget({ input: full, target: uhd }), { input: full, target: size(2560, 1440) });
  assert.deepEqual(stepDownTarget({ input: hd, target: size(2560, 1440) }), { input: hd, target: full });
  assert.deepEqual(stepDownTarget({ input: hd, target: full }), { input: hd, target: hd });
  assert.equal(stepDownTarget({ input: hd, target: hd }), null);
});

test('software renderers, missing fp16, limits, and low memory restrict CNN before calibration', async () => {
  const profiles = ['SwiftShader', 'Mesa llvmpipe 17', 'Microsoft Basic Render Driver', 'lavapipe'].map(name => fresh({ ...gpu, gpu: name }));
  profiles.push(fresh({ ...gpu, software: true }), fresh({ ...gpu, float16: false }),
    fresh({ ...gpu, maxTextureSize: 2048 }), fresh(gpu, { ...pc, memory: 2 }));
  for (const profile of profiles) {
    assert.equal(await calibrate(profile, 'auto', async tier => { assert.equal(tier, 'lite'); return 7; }, true), 'lite');
    for (const name of ['s', 'm', 'high']) assert.equal(profile.ratings[name].status, 'unavailable');
  }
  assert.equal(fresh(gpu, mobile).ratings.high.status, 'unavailable');
  assert.equal(await calibrate(fresh(gpu, pc, { input: size(7680, 4320), target: uhd }), 'auto', assert.fail), null);
});

test('median and grading boundaries match measured frame budgets', () => {
  assert.equal(median([100, 4, 5]), 5);
  assert.equal(median([55, 53]), 54);
  assert.deepEqual([17, 17.1, 28, 28.1, 50, 50.1, Infinity, NaN].map(t => rating(t).status),
    ['excellent', 'medium', 'medium', 'heavy', 'heavy', 'unavailable', 'unavailable', 'unavailable']);
});

test('calibrate sequentially, gate high, skip S above 50ms and avoid cached runs', async () => {
  for (const [mode, times, expected, chosen] of [
    ['auto', { m: 7, high: 12 }, ['m', 'high'], 'high'],
    ['auto', { m: 7, high: 18 }, ['m', 'high'], 'm'],
    ['auto', { m: 14 }, ['m'], 'm'],
    ['auto', { m: 22, s: 14 }, ['m', 's'], 's'],
    ['auto', { m: 35, s: 24, lite: 21 }, ['m', 's', 'lite'], 's'],
    ['auto', { m: 51, lite: 9 }, ['m', 'lite'], 'lite'],
    ['auto', { m: 60, lite: 36 }, ['m', 'lite'], null],
    ['high', { m: 13 }, ['m'], null],
    ['lite', { lite: 18 }, ['lite'], 'lite'],
    ['off', {}, [], null],
  ]) {
    const calls = [];
    const profile = fresh();
    const run = name => { calls.push(name); return times[name]; };
    assert.equal(await calibrate(profile, mode, run), chosen);
    assert.deepEqual(calls, expected);
    assert.equal(await calibrate(profile, mode, assert.fail), chosen);
  }
});

test('a budget skip is not a failed S benchmark and High never starts on Android', async () => {
  const profile = fresh();
  const measured = [];
  await calibrate(profile, 'auto', async name => {
    measured.push(name);
    return name === 'm' ? 65 : 7;
  });
  assert.deepEqual(measured, ['m', 'lite']);
  assert.equal(profile.ratings.s.status, 'unknown');
  assert.equal(await calibrate(profile, 's', async () => 13), 's');
  assert.equal(await calibrate(fresh(gpu, mobile), 'high', assert.fail), null);
});

test('watchdog ceiling persists per adapter, shader version, platform and resolution only', async t => {
  const values = new Map();
  globalThis.localStorage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  t.after(() => { delete globalThis.localStorage; });
  let profile = fresh();
  await calibrate(profile, 'auto', async () => 6, true);
  for (const [i, name] of tiers.entries()) {
    const next = tiers[i + 1] ?? null;
    assert.equal(demote(profile, name), next);
    save(profile);
    profile = restore(fresh());
    assert.equal(profile.ceiling, next);
    assert.equal(await calibrate(profile, 'auto', assert.fail), next);
    assert.equal(await calibrate(profile, name, assert.fail), null);
  }
  assert.deepEqual(lastDimensions(), dims);
  for (const other of [fresh({ ...gpu, backend: 'webgl2' }), fresh({ ...gpu, gpu: 'Other' }), fresh(gpu, mobile),
    fresh(gpu, pc, { input: hd, target: hd }), { ...fresh(), key: 'next-version' }]) {
    assert.equal(restore(other).ceiling, undefined);
  }
  values.set('anix:anime4k:profiles', '{bad');
  assert.doesNotThrow(() => restore(fresh()));
});

test('five consecutive slow or dropped windows are required, one good window resets', () => {
  let n = 0, drops = 0;
  const video = { playbackRate: 1, getVideoPlaybackQuality: () => ({ droppedVideoFrames: drops, totalVideoFrames: n }) };
  const watch = new Watchdog(video);
  const window = (ms, dropping = false) => {
    let result;
    for (let i = 0; i < 30; i++) {
      n++;
      if (dropping && i % 4 === 0) drops++;
      watch.frame(n / 24, n, false);
      result = watch.complete(ms);
    }
    return result;
  };
  for (let i = 0; i < 4; i++) assert.equal(window(51), false);
  assert.equal(window(9), false);
  for (let i = 0; i < 4; i++) assert.equal(window(6, true), false);
  assert.equal(window(50), true);
});

test('a badly blocked GPU is cut off early; normal 24fps and double speed differ', () => {
  const overload = (ms, playbackRate, n) => {
    const watch = new Watchdog({ playbackRate });
    for (let i = 1; i <= n; i++) {
      watch.frame(i / 24, i, false);
      if (watch.complete(ms)) return true;
    }
    return false;
  };
  assert.equal(overload(200, 1, 3), true);
  assert.equal(overload(30, 1, 150), false);
  assert.equal(overload(30, 2, 150), true);
});

test('frame clock deduplicates, enforces one in flight and ignores late completion after abort', async t => {
  globalThis.document = { hidden: false };
  t.after(() => { delete globalThis.document; });
  const job = new AbortController();
  let callback, resolve, submitted = 0, presented = 0;
  const video = {
    readyState: 4, playbackRate: 1,
    requestVideoFrameCallback(fn) { assert.equal(callback, undefined); callback = fn; return 0; },
    cancelVideoFrameCallback(id) { assert.equal(id, 0); callback = undefined; },
  };
  const frame = i => { const fn = callback; callback = undefined; fn(i * 42, { mediaTime: i / 24, presentedFrames: i }); };
  renderFrames(video, job.signal, {
    draw: () => { submitted++; return new Promise(r => { resolve = r; }); },
    complete: () => presented++, failed: assert.fail, overload: assert.fail,
  });
  frame(1); frame(1); frame(2); resolve(); await Promise.resolve();
  frame(2); frame(3);
  assert.equal(submitted, 2);
  job.abort(); resolve(); await Promise.resolve();
  assert.equal(presented, 1);
  assert.equal(callback, undefined);
});

test('old WebView fallback does not run shaders at monitor frequency or while hidden', async t => {
  let next, submits = 0;
  globalThis.document = { hidden: false };
  globalThis.requestAnimationFrame = fn => { next = fn; return 1; };
  globalThis.cancelAnimationFrame = () => { next = undefined; };
  t.after(() => { delete globalThis.document; delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame; });
  const video = { currentTime: 0, readyState: 3, playbackRate: 1 };
  renderFrames(video, new AbortController().signal, {
    draw: async () => { submits++; }, complete() {}, failed: assert.fail, overload: assert.fail,
  });
  for (let i = 0; i < 144; i++) {
    video.currentTime = i / 144;
    next(i * 1000 / 144);
    await Promise.resolve();
  }
  assert.ok(submits <= 30 && submits > 20);
  document.hidden = true;
  const frame = next;
  next = undefined;
  frame(1001);
  assert.equal(next, undefined);
});

test('buffer limits decrease on mobile and memory-constrained devices, TV stays bounded', () => {
  const device = { userAgent: 'Linux', hardwareConcurrency: 8, deviceMemory: 8 };
  const pc = bufferLimits(false, false, device), small = bufferLimits(false, true, device);
  assert.deepEqual(bufferLimits(false, false, { ...device, deviceMemory: 2 }), small);
  assert.deepEqual(bufferLimits(false, false, { ...device, userAgent: 'Android' }), small);
  assert.ok(small.max < pc.max && small.keep < pc.keep && small.megabytes < pc.megabytes);
  assert.ok(pc.ahead <= pc.max && pc.max <= 60);
  assert.equal(bufferLimits(true, true, device).max, 20);
});

test('Linux cold start honors hardware preferences and Chromium VSync, avoids forced Vulkan on X11', () => {
  const script = readFileSync(new URL('../electron/setup/gpu-flags.js', import.meta.url), 'utf8');
  for (const session of ['x11', 'wayland']) for (const enabled of [true, false]) {
    const flags = new Map(), mod = { exports: {} };
    let disabled = false;
    const app = { commandLine: { appendSwitch: (name, value) => flags.set(name, value) }, disableHardwareAcceleration: () => { disabled = true; } };
    runInNewContext(script, { module: mod, process: { platform: 'linux', env: { XDG_SESSION_TYPE: session } },
      require: name => name === 'electron' ? { app } : { getAdaptiveAcceleration: () => enabled } });
    mod.exports.applyGpuFlags();
    assert.equal(disabled, !enabled);
    for (const name of ['disable-gpu-vsync', 'enable-zero-copy', 'ignore-gpu-blocklist', 'enable-unsafe-webgpu']) assert.equal(flags.has(name), false);
    assert.doesNotMatch(flags.get('enable-features') || '', /Vulkan/);
    if (session === 'wayland') assert.match(flags.get('disable-features'), /Vulkan/);
  }
});
