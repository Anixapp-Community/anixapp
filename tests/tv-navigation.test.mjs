import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/utils/spatial-nav.ts'], bundle: true, write: false,
  format: 'esm', platform: 'browser', define: { 'import.meta.env': '{"VITE_TV_MODE":"1"}' },
});
const navUrl = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`;
const { focusElement } = await import(navUrl);

// WebView reports zoomed client rectangles but unscaled scroll offsets.
function viewport(t, cssZoom, rectScale = cssZoom) {
  class Rect {
    constructor(left, top, width, height) {
      Object.assign(this, { left, top, width, height, right: left + width, bottom: top + height });
    }
  }
  class Element {
    isConnected = true;
    dataset = {};
    tagName = 'BUTTON';
    getAttribute() { return null; }
    hasAttribute() { return false; }
    setAttribute() {}
    removeAttribute() {}
    matches() { return false; }
    closest() { return null; }
    querySelector() { return null; }
    focus() { document.activeElement = this; }
  }
  const globals = {
    HTMLElement: Element, HTMLInputElement: class extends Element {}, DOMRect: Rect,
    HTMLDialogElement: class extends Element {},
    KeyboardEvent: class extends Event {
      constructor(type, init) { super(type, init); this.key = init.key; }
    },
    window: { getComputedStyle: el => el.style ?? { opacity: '1' } },
    document: { documentElement: { style: { zoom: String(cssZoom) }, dataset: {} }, querySelectorAll: () => [] },
    requestAnimationFrame: () => 0,
  };
  const original = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  });
  const rect = (left, top, width, height) => new Rect(
    left * rectScale, top * rectScale, width * rectScale, height * rectScale,
  );
  const page = {
    style: { overflowY: 'auto' }, scrollTop: 100, clientHeight: 600, scrollHeight: 4000, offsetWidth: 1000,
    getBoundingClientRect: () => rect(50, 20, 1000, 600),
  };
  const row = {
    parentElement: page, style: { overflowX: 'auto' }, scrollLeft: 200, clientWidth: 1000, scrollWidth: 3000, offsetWidth: 1000,
    getBoundingClientRect: () => rect(50, 20 + 500 - page.scrollTop, 1000, 200),
  };
  const card = Object.assign(new Element(), {
    parentElement: row,
    getBoundingClientRect: () => rect(50 + 1100 - row.scrollLeft, 20 + 500 - page.scrollTop, 200, 200),
  });
  return { card, page, row };
}

for (const zoom of [1, 1.5, 3]) {
  test(`TV at ${zoom}× centres the row and reveals the card without overshooting on repeated focus`, t => {
    const { card, page, row } = viewport(t, zoom);
    for (let i = 0; i < 2; i++) {
      assert.equal(focusElement(card), true);
      assert.equal(document.activeElement, card);
      assert.equal(page.scrollTop, 300);
      assert.equal(row.scrollLeft, 336);
    }
  });
}

test('TV keeps the top and left margins when moving back into a clipped row', t => {
  const { card, page, row } = viewport(t, 3);
  page.scrollTop = 570;
  row.scrollLeft = 1200;
  focusElement(card, { block: 'nearest' });
  assert.equal(page.scrollTop, 500 - 32);
  assert.equal(row.scrollLeft, 1100 - 36);
});

test('TV does not rescale client rectangles already reported in layout pixels', t => {
  const { card, page, row } = viewport(t, 3, 1);
  focusElement(card);
  assert.equal(page.scrollTop, 300);
  assert.equal(row.scrollLeft, 336);
});

test('TV Back leaves text editing first, then bubbles Escape from the episode picker', async t => {
  const { handleBackAction } = await import(`${navUrl}#watch`);
  const { page } = viewport(t, 1.5);
  const events = [];
  const picker = Object.assign(new HTMLElement(), {
    getBoundingClientRect: page.getBoundingClientRect,
    closest(selector) { return selector === '.watch-modal' ? this : null; },
    dispatchEvent(event) { events.push([event.key, event.bubbles, event.cancelable]); },
  });
  document.querySelector = () => null;
  document.querySelectorAll = () => [picker];
  const field = document.activeElement = Object.assign(new HTMLInputElement(), {
    tagName: 'INPUT', type: 'search', dataset: { tvEditing: 'true' },
    matches(selector) { return selector.includes('.watch-modal__episodes-search-input') && this.dataset.tvBrowse === 'true'; },
  });
  assert.equal(handleBackAction(), true);
  assert.equal(field.readOnly, true);
  assert.deepEqual(events, []);
  assert.equal(handleBackAction(), true);
  assert.deepEqual(events, [['Escape', true, true]]);
});
