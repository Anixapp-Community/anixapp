import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/stores/ui-appearance.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm',
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

test('UKV3 follows the physical semicolon key, never the translated character', () => {
  const shortcut = { ctrlKey: true, shiftKey: true, code: 'Semicolon' };
  for (const key of ['Ж', 'ж', ';', ':']) {
    assert.equal(ui.isInspectorShortcut({ ...shortcut, key }), true);
  }
  for (const change of [{ code: 'KeyJ', key: ';' }, { ctrlKey: false }, { shiftKey: false }, { repeat: true }, { altKey: true }, { metaKey: true }]) {
    assert.equal(ui.isInspectorShortcut({ ...shortcut, ...change }), false);
  }
});

test('stored appearance is constrained, including broken and partial preferences', () => {
  const defaults = ui.defaultAppearance(false);
  assert.equal(defaults.opacity, 100);
  assert.equal(defaults.radius, 1);
  assert.equal(ui.defaultAppearance(true).blur, 0);
  assert.equal(ui.defaultAppearance(false).blur, 8);
  for (const raw of [null, '{}', 'null', '[]', 'broken', '{"opacity":"60","radius":-5,"motion":"no","blur":99}']) {
    assert.deepEqual(ui.readAppearance(raw, defaults), defaults);
  }
  const values = { motion: false, opacity: 76, radius: 1.45, blur: 16 };
  assert.deepEqual(ui.readAppearance(JSON.stringify(values), defaults), values);
  assert.deepEqual(ui.readAppearance('{"radius":0}', defaults), { ...defaults, radius: 0.55 });
  assert.deepEqual(ui.readAppearance('{"radius":0.55}', defaults), { ...defaults, radius: 0.55 });
  assert.deepEqual(ui.readAppearance('{"radius":2}', defaults), { ...defaults, radius: 2 });
  assert.deepEqual(ui.readAppearance('{"radius":0.75}', defaults), { ...defaults, radius: 0.75 });
  assert.deepEqual(ui.readAppearance('{"liquid":3}', defaults), { ...defaults, blur: 24 });
  assert.deepEqual(ui.readAppearance('{"liquid":0}', defaults), { ...defaults, blur: 0 });
});

test('effective settings leave user preferences intact under TV and reduced motion', () => {
  const values = { motion: true, opacity: 82, radius: 0.75, blur: 18 };
  const profile = { tv: false, reduced: false, weak: false };
  assert.deepEqual(ui.effectiveAppearance(values, profile), values);
  assert.deepEqual(ui.effectiveAppearance(values, { ...profile, reduced: true }), { ...values, motion: false });
  assert.deepEqual(ui.effectiveAppearance(values, { ...profile, tv: true }), { ...values, motion: false, blur: 0 });
  assert.equal(ui.effectiveAppearance(values, { ...profile, weak: true }).motion, false);
  assert.equal(ui.effectiveAppearance({ ...values, motion: false }, profile).motion, false);
});
