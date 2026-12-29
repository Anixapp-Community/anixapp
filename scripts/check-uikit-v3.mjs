/**
 * Run from anixapp: node scripts/check-uikit-v3.mjs
 * Optional: CHROMIUM=/path/to/chrome UKV3_SCREENSHOTS=../screenshots-ukv3
 * Uses the actual Vite app, a fresh guest profile, and no external Anixart services.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, loadConfigFromFile } from 'vite';
import { launch } from '../test-fixtures/uikit-v3/chromium.mjs';

// Reuse this build's transforms, not the dev bridge backed by the local user's account.
const { config } = await loadConfigFromFile({ command: 'serve', mode: 'development' });
const temp = await mkdtemp(join(tmpdir(), 'anix-ui-check-'));
const server = await createServer({
  ...config,
  configFile: false,
  envFile: false,
  plugins: config.plugins.filter(plugin => plugin.name !== 'anix-web-bridge'),
  cacheDir: join(temp, 'vite'),
  logLevel: 'error',
  server: {
    host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null,
    headers: {
      'Content-Security-Policy': "connect-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'none'",
    },
  },
});

let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await launch(join(temp, 'profile'));
  const { call, evaluate, key, screenshot } = browser;

  function guest() {
    const getStatus = async () => ({ hasToken: false });
    window.anixApi = {
      auth: { getStatus, listAccounts: async () => ({ accounts: [] }) },
      client: { getAuthStatus: getStatus, checkConnection: async () => true },
    };
    navigator.clipboard.writeText = async text => { window.copiedIcon = text; };
  }
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${guest})()` });
  await call('Emulation.setHardwareConcurrencyOverride', { hardwareConcurrency: 8 });
  const media = (scheme, motion = 'no-preference') => call('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: scheme },
      { name: 'prefers-reduced-motion', value: motion },
    ],
  });

  async function waitFor(condition) {
    const start = Date.now();
    while (!await evaluate(condition)) {
      if (browser.errors.length) throw new Error(browser.errors[0]);
      if (Date.now() - start > 30000) {
        throw new Error(`Not ready: ${condition}\n${await evaluate(() => document.body?.innerText.slice(0, 320))}`);
      }
      await evaluate(() => new Promise(requestAnimationFrame));
    }
  }

  async function open(path, width, height, mobile = false) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await call('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await call('Page.navigate', { url: origin + path });
    await waitFor(() => [...document.querySelectorAll('button')].some(b => /^(Продолжить без входа|Пропустить)$/.test(b.innerText.trim())));
    await evaluate(() => [...document.querySelectorAll('button')].find(b => /^(Продолжить без входа|Пропустить)$/.test(b.innerText.trim())).click());
    await waitFor(() => !!document.querySelector('.layout'));
  }

  async function click(selector, text = '') {
    const { x, y, touch } = await evaluate(async (selector, text) => {
      const match = [...document.querySelectorAll(selector)].filter(el => el.textContent.trim().startsWith(text));
      if (match.length !== 1) throw new Error(`Expected one ${selector} ${text}, got ${match.length}`);
      const el = match[0];
      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
      let last;
      for (let frame = 0; frame < 120; frame++) {
        await new Promise(requestAnimationFrame);
        const rect = el.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        if (last?.x === x && last.y === y && el.contains(document.elementFromPoint(x, y))) {
          return { x, y, touch: matchMedia('(pointer: coarse)').matches };
        }
        last = { x, y };
      }
      throw new Error(`Occluded: ${selector} ${text}`);
    }, selector, text);
    if (touch) {
      await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return;
    }
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  }

  async function settings(tab) {
    await evaluate(() => window.dispatchEvent(new CustomEvent('app:openSettings')));
    await waitFor(() => !!document.querySelector('[data-settings-tab="developer"]'));
    await evaluate(async () => {
      const drawer = document.querySelector('[aria-label="Настройки"] .schedule-panel-shell');
      if (drawer) await Promise.allSettled(drawer.getAnimations().map(anim => anim.finished));
    });
    await click(`[data-settings-tab="${tab}"]`);
    await waitFor(() => !!document.querySelector('.settings-panel__page'));
  }

  async function landing() {
    await waitFor(() => document.querySelector('.ui-showcase h1')?.textContent.trim() === 'AnixApp UIKit v3');
    await evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
    });
  }

  const appearance = () => evaluate(() => {
    const root = document.documentElement;
    const css = getComputedStyle(root);
    return {
      motion: root.dataset.uiMotion,
      opacity: css.getPropertyValue('--ui-surface-opacity').trim(),
      blur: css.getPropertyValue('--ui-blur').trim(),
      radius: css.getPropertyValue('--ui-radius-scale').trim(),
    };
  });

  const inspector = () => evaluate(() => document.documentElement.dataset.ukv3Debug === '1');
  const headerRect = () => evaluate(() => document.querySelector('.ui-showcase h1').getBoundingClientRect().toJSON());

  async function checkIndicator() {
    const gap = await evaluate(async () => {
      const nav = document.querySelector('[aria-label="Разделы UIKit v3"]');
      await new Promise(requestAnimationFrame);
      const indicator = nav.querySelector('.ui-island-tabs__indicator');
      await Promise.allSettled(indicator.getAnimations().map(anim => anim.finished));
      const marker = indicator.getBoundingClientRect();
      const selected = nav.querySelector('[aria-selected="true"]').getBoundingClientRect();
      return Math.max(Math.abs(marker.width - selected.width), Math.abs(marker.left - selected.left));
    });
    assert.ok(gap <= 1, `Selected tab and indicator differ by ${gap}px`);
  }

  async function checkLayout(name, mobile = false) {
    const dimensions = await evaluate(() => {
      const page = document.querySelector('.ui-showcase');
      const nav = page.querySelector('[aria-label="Разделы UIKit v3"]');
      const tabs = [...nav.querySelectorAll('[role="tab"]')];
      const rect = page.getBoundingClientRect();
      const heading = page.querySelector('h1');
      const h = heading.getBoundingClientRect();
      return {
        fits: rect.left >= -1 && rect.right <= innerWidth + 1 && page.scrollWidth <= page.clientWidth + 1,
        headingVisible: heading.contains(document.elementFromPoint(h.left + h.width / 2, h.top + h.height / 2)),
        tabs: tabs.length,
        minHeight: Math.min(...tabs.map(tab => tab.getBoundingClientRect().height)),
        overlap: tabs.slice(1).some((tab, i) => tab.getBoundingClientRect().left < tabs[i].getBoundingClientRect().right - 1),
        width: [page.scrollWidth, page.clientWidth, innerWidth],
      };
    });
    console.log(name, dimensions);
    await screenshot(name);
    assert.ok(dimensions.fits && dimensions.headingVisible && !dimensions.overlap, `Layout: ${name}`);
    assert.equal(dimensions.tabs, 8);
    if (mobile) assert.ok(dimensions.minHeight >= 44, `Touch target too small: ${name}`);
    if (name === 'tv') assert.ok(dimensions.minHeight >= 52, 'TV controls must be at least 52px');
    await checkIndicator();
  }

  async function checkDialog(mode) {
    await click('#kit-forms button', 'Предпросмотр');
    await waitFor(() => !!document.querySelector('dialog[open][data-ukv3="UiModal"]'));
    const bounds = await evaluate(async () => {
      const dialog = document.querySelector('dialog[open]');
      await Promise.allSettled(dialog.getAnimations().map(anim => anim.finished));
      const rect = dialog.getBoundingClientRect();
      return {
        fits: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
        focus: dialog.contains(document.activeElement),
        sheet: innerHeight - rect.bottom <= 20,
      };
    });
    assert.deepEqual(bounds, { fits: true, focus: true, sheet: mode === 'mobile' });
    await key(mode === 'tv' ? 'BrowserBack' : 'Escape');
    await waitFor(() => !document.querySelector('dialog[open]'));
    await waitFor(() => document.activeElement?.textContent.trim() === 'Предпросмотр');
  }

  async function checkDrawer() {
    await click('button[aria-label="Меню профиля"]');
    await waitFor(() => !!document.querySelector('dialog[open][data-ukv3="UiDrawer"]'));
    const { x, y } = await evaluate(async () => {
      const drawer = document.querySelector('dialog[open]');
      await Promise.allSettled(drawer.getAnimations().map(anim => anim.finished));
      const box = drawer.querySelector('header').getBoundingClientRect();
      return { x: box.x + box.width / 3, y: box.y + box.height / 2 };
    });
    await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 96, y }] });
    await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await waitFor(() => document.querySelector('button[aria-label="Меню профиля"]')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await evaluate(() => document.activeElement.getAttribute('aria-label')), 'Меню профиля');
  }

  async function checkSelectBack() {
    await settings('appearance');
    const trigger = '.settings-panel__page button[aria-label^="Тема оформления,"]';
    await click(trigger);
    await waitFor(() => document.querySelector('.ui-select__panel')?.getBoundingClientRect().height > 0);
    await key('BrowserBack');
    const state = await evaluate(selector => {
      const el = document.querySelector(selector);
      return { expanded: el?.getAttribute('aria-expanded'), focused: el === document.activeElement };
    }, trigger);
    assert.deepEqual(state, { expanded: 'false', focused: true }, 'Back must dismiss the list, not settings');
    await waitFor(() => !document.querySelector('.ui-select__panel'));
    await key('Escape');
    await waitFor(() => !document.querySelector('.settings-panel__page'));
  }

  async function checkTvToggle() {
    const checked = () => evaluate(() => document.querySelector('#kit-buttons [data-ukv3="UiToggle"] input').checked);
    const initial = await checked();
    const scrollTop = await evaluate(() => {
      const start = document.querySelector('#kit-buttons [data-ukv3="UiCheckbox"] input');
      start.scrollIntoView({ block: 'center', behavior: 'instant' });
      start.focus({ preventScroll: true });
      return document.querySelector('.kit-icon-viewport').scrollTop;
    });
    await key('ArrowRight');
    assert.ok(await evaluate(() => document.activeElement.matches('#kit-buttons [data-ukv3="UiToggle"] input[data-tv-focus="true"]')),
      'D-pad must reach the notifications switch');
    assert.equal(await evaluate(() => document.querySelector('.kit-icon-viewport').scrollTop), scrollTop,
      'Clipped buttons in another scroll area must not intercept D-pad input');
    assert.equal(await checked(), initial, 'Focus alone must not change the setting');
    await key('Enter');
    assert.equal(await checked(), !initial, 'OK must toggle notifications exactly once');
  }

  async function checkTvSettings() {
    await settings('developer');
    await waitFor(() => !!document.querySelector('.developer-settings [role="switch"]'));
    await evaluate(() => document.querySelector('.developer-settings [role="switch"]').focus());
    await key('Enter');
    assert.ok(await inspector(), 'TV Enter must enable the inspector exactly once');
    assert.ok(await evaluate(() => document.activeElement.matches('.developer-settings [role="switch"]')));
    await evaluate(() => window.__anixTvKey('Select'));
    assert.ok(!await inspector(), 'Android TV OK must turn the same setting off');
  }

  async function checkPreviewMenu(mobile) {
    await click(mobile ? '#kit-forms button[aria-label="Меню коллекции"]' : '#kit-forms button[aria-label="Доступ к коллекции"]');
    await waitFor(() => !!document.querySelector('.ui-select__overlay .ui-select__panel, .ui-menu-sheet__panel'));
    const result = await evaluate(async () => {
      const panel = document.querySelector('.ui-select__overlay .ui-select__panel, .ui-menu-sheet__panel');
      await Promise.allSettled(panel.getAnimations().map(anim => anim.finished));
      const root = getComputedStyle(document.querySelector('.ui-showcase'));
      const { left, top, width, height } = panel.getBoundingClientRect();
      const scrim = document.querySelector('.ui-menu-sheet__scrim');
      return {
        themed: ['--ui-text', '--ui-target'].every(name => getComputedStyle(panel).getPropertyValue(name) === root.getPropertyValue(name)),
        reachable: panel.contains(document.elementFromPoint(left + width / 2, top + height / 2)),
        blur: scrim ? getComputedStyle(scrim).backdropFilter : null,
      };
    });
    assert.deepEqual(result, { themed: true, reachable: true, blur: mobile ? 'none' : null }, 'Preview overlay tokens and position');
    await key('Escape');
    await waitFor(() => !document.querySelector('.ui-select__panel, .ui-menu-sheet__panel'));
  }

  async function checkPrimaryContrast() {
    const contrast = () => evaluate(async () => {
      const button = document.querySelector('#kit-forms .ui-btn--primary');
      const context = document.createElement('canvas').getContext('2d');
      function luminance(color) {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, n => n / 255)
          .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        return r * 0.2126 + g * 0.7152 + b * 0.0722;
      }
      const style = getComputedStyle(button);
      await Promise.allSettled(button.getAnimations().map(anim => anim.finished));
      const a = luminance(style.backgroundColor), b = luminance(style.color);
      return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), hover: button.matches(':hover') };
    });
    const accents = await evaluate(() => [...document.querySelectorAll('.kit-color')].map(el => el.getAttribute('aria-label')));
    assert.ok(accents.length > 1);
    for (const name of accents) {
      await click(`.kit-color[aria-label="${name}"]`);
      const point = await evaluate(() => {
        const button = document.querySelector('#kit-forms .ui-btn--primary');
        button.scrollIntoView({ block: 'center', behavior: 'instant' });
        const { x, y, width, height } = button.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      });
      for (const hover of [false, true]) {
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...(hover ? point : { x: 1, y: 1 }) });
        const result = await contrast();
        assert.equal(result.hover, hover);
        assert.ok(result.ratio >= 4.5, `${name}, hover=${hover}: ${result.ratio.toFixed(2)}:1`);
      }
    }
    await click(`.kit-color[aria-label="${accents[0]}"]`);
  }

  await media('dark');
  await open('/search?tab=profiles', 1440, 900);
  await settings('developer');
  const button = 'Открыть UIKit v3';
  const entries = await evaluate(() => [...document.querySelectorAll('.settings-panel__page button')]
    .map(el => el.textContent.trim()).filter(text => /^Открыть UI/i.test(text)));
  assert.deepEqual(entries, [button], 'Expected a single UIKit v3 entry in developer settings');
  const developerSwitch = 'Инспектор UKV3 (Ctrl + Shift + ;)';
  await click('.settings-panel__page [role="switch"]', developerSwitch);
  assert.ok(await inspector());
  await click('.settings-panel__page [role="switch"]', developerSwitch);
  assert.ok(!await inspector());
  await screenshot('developer');
  await click('.settings-panel__page button', button);
  await landing();
  assert.equal(await evaluate(() => location.pathname), '/uikit-v3');
  await waitFor(() => !document.querySelector('.settings-panel__page'));
  await checkLayout('landing');

  const original = await headerRect();
  const ctrlShift = 2 | 8;
  await key(';', 'KeyA', ctrlShift);
  assert.ok(!await inspector(), 'Logical character alone must not trigger the inspector');
  await key('Ж', 'Semicolon', ctrlShift);
  assert.ok(await inspector(), 'RU: Ctrl+Shift+Ж');
  await waitFor(() => [...document.querySelectorAll('.ukv3-inspector span')].some(label => label.textContent === 'UKV3'));
  const highlight = await evaluate(() => {
    const el = document.querySelector('.ui-showcase [data-ukv3="UiIslandBar"]');
    const { outline, outlineOffset } = getComputedStyle(el);
    return { outline, outlineOffset, indicator: document.body.innerText.includes('UKV3 Inspector') };
  });
  assert.deepEqual(highlight, { outline: 'rgb(250, 204, 21) solid 2px', outlineOffset: '-1px', indicator: true });
  assert.deepEqual(await headerRect(), original, 'Inspector must not move content');
  await screenshot('inspector');
  await key(':', 'Semicolon', ctrlShift);
  assert.ok(!await inspector(), 'EN: Ctrl+Shift+;');
  assert.ok(!await evaluate(() => !!document.querySelector('.ukv3-inspector')));

  const preview = '.ui-showcase [aria-label="Профиль предпросмотра"] button';
  for (const [label, expected] of [['Мобилка', 'mobile'], ['Телик', 'tv'], ['ПК', 'desktop']]) {
    await click(preview, label);
    assert.equal(await evaluate(() => document.querySelector('.ui-showcase').dataset.uiProfile), expected);
  }
  const theme = '.ui-showcase [aria-label="Тема предпросмотра"] button';
  const canvas = () => evaluate(() => getComputedStyle(document.querySelector('.ui-showcase')).backgroundColor);
  await click(theme, 'Тёмная');
  const dark = await canvas();
  await click(theme, 'Светлая');
  assert.notEqual(await canvas(), dark, 'Preview must recompute surface tokens');
  await screenshot('light-preview');
  await checkPreviewMenu(false);
  await click(theme, 'Моя тема');
  await checkPrimaryContrast();

  const defaults = await appearance();
  assert.equal(defaults.motion, '1');
  await settings('appearance');
  await click('.settings-panel__page [role="switch"]', 'Тактильный отклик и анимации');
  assert.equal((await appearance()).motion, '0');
  const opacity = '.settings-panel__page input[type="range"][aria-label="Прозрачность поверхностей"]';
  await click(opacity);
  const percent = await evaluate(selector => document.querySelector(selector).value, opacity);
  const blurSlider = '.settings-panel__page input[type="range"][aria-label="Размытие поверхностей"]';
  await evaluate(sel => {
    const el = document.querySelector(sel);
    el.value = '16';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, blurSlider);
  const radiusSlider = '.settings-panel__page input[type="range"][aria-label="Скругление углов"]';
  await evaluate(sel => {
    const el = document.querySelector(sel);
    el.value = '150';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, radiusSlider);
  const changed = await appearance();
  assert.notEqual(changed.opacity, defaults.opacity);
  assert.equal(changed.opacity, `${percent}%`);
  assert.equal(changed.radius, '1.5');
  assert.equal(changed.blur, '16px');
  await screenshot('appearance');
  await open('/uikit-v3', 1024, 768);
  await landing();
  assert.deepEqual(await appearance(), changed, 'Appearance must survive reloading the application');
  await checkLayout('web');
  await evaluate(() => document.querySelector('[aria-label="Разделы UIKit v3"] [role="tab"]').focus());
  for (const [command, label] of [['ArrowRight', 'Иконки'], ['ArrowLeft', 'Палитра'], ['End', 'ТВ-фокус'], ['Home', 'Палитра']]) {
    await key(command);
    await checkIndicator();
    const tab = await evaluate(() => [document.activeElement.textContent.trim(), document.activeElement.getAttribute('aria-selected')]);
    assert.deepEqual(tab, [label, 'true'], `Keyboard activation: ${command}`);
  }
  await settings('appearance');
  await click('.settings-panel__page button', 'Сбросить к стандарту');
  assert.deepEqual(await appearance(), defaults);
  await media('dark', 'reduce');
  await waitFor(() => document.documentElement.dataset.uiMotion === '0');
  await media('dark');
  await waitFor(() => document.documentElement.dataset.uiMotion === '1');
  await key('Escape');
  await waitFor(() => !document.querySelector('.settings-panel__page'));
  await click('#kit-icons input[aria-label="Поиск иконок"]');
  await call('Input.insertText', { text: 'settings' });
  await waitFor(() => !document.querySelector('#kit-icons button[aria-label="play"]'));
  const gear = '#kit-icons button[aria-label="settings"]';
  const iconAnimation = () => evaluate(selector => getComputedStyle(document.querySelector(`${selector} svg`)).animationName, gear);
  await click(gear);
  assert.equal(await evaluate(() => window.copiedIcon), 'settings');
  assert.equal(await iconAnimation(), 'none');
  await checkDialog('desktop');

  for (const [width, height] of [[390, 844], [844, 390]]) {
    await open('/uikit-v3', width, height, true);
    await landing();
    await checkLayout(width < height ? 'portrait' : 'landscape', true);
    await checkDialog('mobile');
    await checkPreviewMenu(true);
    await checkSelectBack();
    await checkDrawer();
  }
  await open('/uikit-v3?tv=1', 1280, 720);
  await landing();
  await checkLayout('tv');
  assert.equal((await appearance()).blur, '0px');
  assert.equal(await evaluate(() => [...document.querySelectorAll('.ui-showcase [data-ukv3]')]
    .some(el => getComputedStyle(el).backdropFilter !== 'none')), false, 'No TV backdrop filters');
  await evaluate(() => document.querySelector('[aria-label="Разделы UIKit v3"] [role="tab"]').focus());
  await key('ArrowRight');
  await waitFor(() => document.activeElement?.textContent.trim() === 'Иконки');
  assert.equal(await evaluate(() => document.activeElement.dataset.tvFocus), 'true');
  await key('Enter');
  await waitFor(() => document.activeElement?.getAttribute('aria-selected') === 'true');
  await checkIndicator();
  await waitFor(() => {
    const active = document.activeElement;
    const box = active.getBoundingClientRect();
    return active.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
  await screenshot('tv-focus');
  const tvFocus = await evaluate(() => {
    const el = document.activeElement;
    return [el.dataset.tvFocus, getComputedStyle(el).outlineStyle, getComputedStyle(el).outlineWidth];
  });
  assert.deepEqual(tvFocus, ['true', 'solid', '3px'], 'TV focus ring after OK');
  await key('ArrowLeft');
  await waitFor(() => document.activeElement?.textContent.trim() === 'Палитра');
  await checkDialog('tv');
  await checkTvToggle();
  await checkTvSettings();

  assert.deepEqual(browser.errors, []);
  console.log('UIKit v3: developer settings, inspector, appearance, responsive layouts and D-pad passed');
} catch (error) {
  if (browser?.errors.length) console.error(browser.errors.slice(0, 3));
  throw error;
} finally {
  await browser?.close();
  await server.close();
  // Only this test's newly minted disposable profile and optimizer cache.
  if (temp.startsWith(join(tmpdir(), 'anix-ui-check-'))) await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
