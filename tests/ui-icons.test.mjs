import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { compile } from 'svelte/compiler';

async function load(options) {
  const { outputFiles } = await build({ write: false, bundle: true, format: 'esm', ...options });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
const icons = await load({ entryPoints: ['src/components/uikit-v3/icons/index.ts'], platform: 'browser' });

test('every icon has a safe, inspectable 24 × 24 SVG in both states', () => {
  assert.ok(icons.iconNames.includes('shell-fluo'));
  assert.equal(new Set(icons.iconNames).size, icons.iconNames.length);
  for (const name of icons.iconNames) {
    assert.match(name, /^[a-z][a-z0-9-]*$/);
    for (const active of [true, false]) {
      const svg = icons.renderIcon(name, 19, active);
      assert.match(svg, /^<svg [^>]+><(?:path|g|circle|rect|line|polygon|polyline)\b.+<\/svg>$/);
      assert.match(svg, /data-ukv3="UiIcon"/);
      assert.match(svg, /aria-hidden="true"/);
      assert.match(svg, /width="19" height="19"/);
      assert.match(svg, /viewBox="0 0 24 24"/);
      assert.match(svg, /stroke-width="1\.75" stroke-linecap="round" stroke-linejoin="round"/);
      assert.doesNotMatch(svg, /undefined|<script|(?:href|on\w+)=/);
    }
  }
});

test('state changes select the same glyph in static and dynamic controls', () => {
  for (const [from, to] of [['play', 'pause'], ['volume', 'volume-x'], ['search', 'x'],
    ['fullscreen', 'minimize'], ['chevron-down', 'chevron-up']]) {
    assert.notEqual(icons.renderIcon(from), icons.renderIcon(to));
    assert.equal(icons.renderIcon(from, 20, true), icons.renderIcon(to));
  }
  for (const name of ['heart', 'bookmark', 'star', 'shell-home']) {
    assert.match(icons.renderIcon(name), /fill="none"/);
    assert.match(icons.renderIcon(name, 20, true), /fill="currentColor"/);
  }
});

test('UiIcon renders only the selected glyph when animation is disabled locally', async () => {
  const filename = resolve('src/components/uikit-v3/UiIcon.svelte');
  const { js } = compile(await readFile(filename, 'utf8'), { filename, generate: 'server' });
  const { render, default: UiIcon } = await load({
    platform: 'node',
    stdin: { contents: `${js.code}\nexport {render} from 'svelte/server';`, resolveDir: dirname(filename) },
  });
  const draw = (animated) => render(UiIcon, { props: { name: 'play', active: true, animated } }).body;
  const still = draw(false);
  assert.match(still, /data-ukv3="UiIcon" data-icon="pause"/);
  assert.match(still, /data-icon-static="true"/);
  assert.match(still, /<rect /);
  assert.doesNotMatch(still, /<path /);
  const animated = draw(true);
  assert.match(animated, /<g [^>]+opacity="0">.*?<path /);
  assert.match(animated, /<g [^>]+opacity="1">.*?<rect /);
});

test('existing inline menu and navigation factories share the catalog and retain defaults', () => {
  assert.equal(icons.iconFlag(18, true), icons.renderIcon('bookmark', 18, true));
  assert.equal(icons.iconStar(), icons.renderIcon('star', 18, true));
  assert.equal(icons.iconCheck(), icons.renderIcon('check', 18));
  assert.equal(icons.shellNavIcon('feed', true), icons.renderIcon('shell-feed', 22, true));
  assert.equal(icons.shellIconPin(true), icons.renderIcon('shell-pin', 16, true));
  assert.match(icons.shellIconStatus('on_hold', 17, '#ff3428'), /color="#ff3428"/);
  assert.match(icons.shellIconStatus('unknown'), /data-icon="shell-status-none"/);
});

test('string factories do not interpolate unchecked names, sizes or colors into markup', () => {
  const invalid = '"><foreignObject/>';
  assert.doesNotMatch(icons.renderIcon(invalid, 20), /foreignObject/);
  assert.doesNotMatch(icons.iconStar(invalid), /foreignObject/);
  assert.doesNotMatch(icons.shellIconStatus('planned', 17, invalid), /foreignObject/);
});
