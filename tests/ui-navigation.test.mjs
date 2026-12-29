import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/platform/mobile.ts'], bundle: true, write: false,
  format: 'esm', platform: 'browser', define: { 'import.meta.env': '{}' },
});
const url = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`;

async function viewport(t, search = '') {
  globalThis.window = {
    location: new URL(`https://app.test/${search}`),
    innerWidth: 390, innerHeight: 844,
    matchMedia: query => ({ matches: query === '(pointer: coarse)' }),
  };
  globalThis.document = { documentElement: { classList: { contains: () => false }, style: {} } };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  return import(`${url}#${t.name}`);
}

test('phone rotation keeps compact navigation without changing the page layout', async t => {
  const { isMobileViewport, isMobileMode } = await viewport(t);
  assert.equal(isMobileViewport(), true);
  assert.equal(isMobileMode(), false);
  Object.assign(window, { innerWidth: 844, innerHeight: 390 });
  assert.equal(isMobileViewport(), true);
  assert.equal(isMobileMode(), false);
  window.innerHeight = 768;
  assert.equal(isMobileViewport(), false);
});

test('short desktop windows keep sidebar controls above the narrow layout breakpoint', async t => {
  const { isMobileViewport, mobileUiZoom } = await viewport(t);
  window.matchMedia = () => ({ matches: false });
  Object.assign(window, { innerWidth: 641, innerHeight: 400 });
  assert.equal(isMobileViewport(), false);
  window.innerWidth = 640;
  assert.equal(isMobileViewport(), true);
  document.documentElement.style.zoom = '1.25';
  assert.equal(mobileUiZoom(), 1.25);
  document.documentElement.style.zoom = '0';
  assert.equal(mobileUiZoom(), 1);
});

test('TV preview uses the D-pad sidebar even in a small touch viewport', async t => {
  const { isMobileViewport, isMobileMode } = await viewport(t, '?tv=1');
  assert.equal(isMobileViewport(), false);
  assert.equal(isMobileMode(), false);
});
