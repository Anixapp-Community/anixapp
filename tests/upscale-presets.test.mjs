import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundled = await build({
  stdin: { contents: `
    export * from './src/views/Watch/core/anime4k-presets.ts';
    export * from './src/utils/app-settings.ts';`, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const {
  videoPreset, videoMode, modelForMode, normalizeVideoTargetRes, readEnhancement, enhancementSettings,
  normalizeAnime4kPreset, mapAnime4kPreset, normalizeAnime4kTargetRes,
  hasAppSettingsStore, loadAppSettings, saveAppSettings,
} = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));

test('video models round-trip by name or number, including the compatibility intensity', () => {
  for (const [model, mode] of Object.entries({ off: -1, auto: 200, lite: 201, s: 202, m: 203, high: 204 })) {
    assert.equal(videoMode(model), mode);
    assert.equal(modelForMode(mode), model);
    assert.equal(videoPreset({ upscaleMode: mode, upscaleIntensity: 'optimal' }), model);
    assert.equal(videoPreset({ upscaleType: model, upscaleMode: 15, upscaleIntensity: 'optimal' }), model);
    assert.equal(videoPreset({ upscaleType: model, upscaleMode: mode, upscaleEnabled: false }), 'off');
  }
});

test('no startup GPU without opt-in; explicitly enabled unknown models use auto', () => {
  assert.equal(videoPreset({}), 'off');
  assert.equal(videoPreset({ upscaleEnabled: undefined, upscaleType: 'invalid' }), 'off');
  assert.equal(videoPreset({ upscaleIntensity: 'optimal' }), 'off');
  assert.equal(videoPreset({ upscaleEnabled: true }), 'auto');
  assert.equal(videoPreset({ upscaleEnabled: true, upscaleType: 'off', upscaleMode: 201 }), 'off');
  assert.equal(videoPreset({ upscaleEnabled: false, upscaleType: 'balancePlus', upscaleMode: 152 }), 'off');
  for (const mode of [NaN, Infinity, 15.5, 103, 163, 205, '201', null]) {
    assert.equal(videoPreset({ upscaleMode: mode }), 'off');
    assert.equal(videoPreset({ upscaleEnabled: true, upscaleMode: mode }), 'auto');
  }
});

test('all 18 legacy image presets still round-trip, while video migrates by workload', () => {
  const types = ['sharp', 'balance', 'clean', 'sharpPlus', 'balancePlus', 'cleanPlus'];
  const levels = ['easy', 'optimal', 'max'];
  for (const [i, type] of types.entries()) {
    for (const [j, intensity] of levels.entries()) {
      const mode = 110 + i * 10 + j;
      const model = ['s', 'm', 'high'][j];
      assert.deepEqual(mapAnime4kPreset({ type, intensity }), { enabled: true, mode });
      assert.deepEqual(normalizeAnime4kPreset({ upscaleEnabled: true, upscaleMode: mode }), { type, intensity });
      assert.equal(videoPreset({ upscaleMode: mode }), model);
      assert.equal(videoPreset({ upscaleType: type, upscaleIntensity: intensity }), model);
    }
    assert.equal(videoPreset({ upscaleMode: 14 + i }), i < 3 ? 'm' : 'high');
  }
  assert.equal(videoPreset({ upscaleEnabled: true, upscaleMode: 0 }), 'lite');
  assert.equal(videoPreset({ upscaleType: 'sharp', upscaleIntensity: 'easy', upscaleMode: 121 }), 's');
  assert.deepEqual(normalizeAnime4kPreset({}), { type: 'off', intensity: 'optimal' });
  assert.deepEqual(normalizeAnime4kPreset({ upscaleType: 'lite', upscaleEnabled: true, upscaleMode: 201 }),
    { type: 'balance', intensity: 'optimal' });
});

test('video keeps saved targets and migrates 8K without changing the lightbox default', () => {
  for (const height of [1080, 1440, 2160, 4320]) {
    const expected = String(Math.min(height, 2160));
    assert.equal(normalizeVideoTargetRes(height), expected);
    assert.equal(normalizeVideoTargetRes(String(height)), expected);
  }
  for (const input of ['auto', undefined, null, 720, 'bad']) assert.equal(normalizeVideoTargetRes(input), 'auto');
  assert.equal(normalizeAnime4kTargetRes(undefined), '1080');
});

test('Web and Android WebView: local settings merge, persist the video choice and keep explicit off', async (t) => {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  for (const [key, value] of Object.entries({ window: { localStorage: storage }, localStorage: storage })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  assert.equal(hasAppSettingsStore(), true);
  assert.equal(videoPreset(await loadAppSettings()), 'off');
  data.set('anix:appSettings', JSON.stringify({ upscaleMode: 120, upscaleTargetRes: '1440', playerDebugOverlay: true }));
  assert.equal(videoPreset(await loadAppSettings()), 's');
  await saveAppSettings({ upscaleEnabled: true, upscaleType: 'lite', upscaleMode: 201, upscaleIntensity: 'optimal' });
  const saved = await loadAppSettings();
  assert.equal(videoPreset(saved), 'lite');
  assert.equal(normalizeVideoTargetRes(saved.upscaleTargetRes), '1440');
  assert.equal(saved.playerDebugOverlay, true);
  await saveAppSettings({ upscaleEnabled: false });
  assert.equal(videoPreset(await loadAppSettings()), 'off');
});

test('enhancement keeps a manual limit and unlock flag on active modes, clearing unlock only when off', () => {
  const prefs = { model: 'high', target: '1440', unlocked: true };
  assert.deepEqual(readEnhancement(enhancementSettings(prefs)), prefs);
  assert.deepEqual(readEnhancement(enhancementSettings({ ...prefs, model: 'auto' })), { ...prefs, model: 'auto', unlocked: true });
  assert.deepEqual(readEnhancement(enhancementSettings({ ...prefs, model: 'off' })), { ...prefs, model: 'off', unlocked: false });
  for (const upscaleUnlocked of [undefined, 'true', 1, false]) {
    assert.equal(readEnhancement({ upscaleMode: 204, upscaleUnlocked }).unlocked, false);
  }
});
