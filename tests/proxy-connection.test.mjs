import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { compile } from 'svelte/compiler';

// A known guest has no bridge session: the page must not report a proxy outage or offer rotation.
const { outputFiles } = await build({
  stdin: { contents: `
    export { render } from 'svelte/server';
    export { default as Connection } from './src/views/Settings/pages/ConnectionPage.svelte';
    export { authReady, isAuthenticated } from './src/stores/auth';
    export { refreshProxyStatus } from './src/stores/proxy-status';
    export { anixappProxySettings } from './src/services/anixapp-proxy';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'node',
  define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'connection-page', setup(builder) {
    builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const source = path.endsWith('UiV2EndpointSelect.svelte') ? '' : await readFile(path, 'utf8');
      return { contents: compile(source, { filename: path, generate: 'server' }).js.code };
    });
  } }],
});
const view = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('pending sign-in does not show an outage or allow switching before auth is ready', () => {
  view.authReady.set(false);
  view.isAuthenticated.set(false);
  view.anixappProxySettings.set({ enabled: true, proxySources: true });
  const html = view.render(view.Connection).body;
  assert.doesNotMatch(html, /Войдите в аккаунт|Активен|временно недоступен/);
  assert.match(html, /<button[^>]*disabled[^>]*>.*?Сменить сервер.*?<\/button>/s);
});

test('connection settings distinguish a known guest from an outage and disable rotation', () => {
  view.authReady.set(true);
  view.isAuthenticated.set(false);
  view.anixappProxySettings.set({ enabled: true, proxySources: true });
  const html = view.render(view.Connection).body;
  assert.match(html, /Войдите в аккаунт/);
  assert.doesNotMatch(html, /Активен|Сервер прокси временно недоступен/);
  assert.match(html, /<button[^>]*disabled[^>]*>.*?Сменить сервер.*?<\/button>/s);
});

test('native cover-only mode hides video routing even for guests; web still uses the source proxy', t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = { electron: {}, anixApi: {} };
  t.after(() => old ? Object.defineProperty(globalThis, 'window', old) : delete globalThis.window);
  view.authReady.set(true);
  view.anixappProxySettings.set({ enabled: true, proxySources: false, proxyImages: true });
  for (const signedIn of [true, false]) {
    view.isAuthenticated.set(signedIn);
    const html = view.render(view.Connection).body;
    assert.match(html, /Только обложки/);
    assert.doesNotMatch(html, /Текущий узел|Сменить сервер|Активен|Войдите в аккаунт|временно недоступен/);
  }
  delete window.electron;
  const web = view.render(view.Connection).body;
  assert.match(web, /Сменить сервер/);
  assert.doesNotMatch(web, /Только обложки/);
});

test('a rejected app session is not a proxy outage; an unavailable verifier is not a rejected login', async t => {
  let status = 401;
  const old = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = { anixApi: { client: { appSession: async () => ({ ok: false, status }) } } };
  t.after(() => old ? Object.defineProperty(globalThis, 'window', old) : delete globalThis.window);
  view.authReady.set(true);
  view.isAuthenticated.set(true);
  view.anixappProxySettings.set({ enabled: true, proxySources: true });
  await view.refreshProxyStatus();
  const rejected = view.render(view.Connection).body;
  assert.match(rejected, /Не удалось подтвердить вход/);
  assert.doesNotMatch(rejected, /временно недоступен|Пул узлов/);
  assert.match(rejected, /<button[^>]*disabled[^>]*>.*?Сменить сервер.*?<\/button>/s);
  status = 503;
  await view.refreshProxyStatus();
  const outage = view.render(view.Connection).body;
  assert.match(outage, /временно недоступен/);
  assert.doesNotMatch(outage, /Не удалось подтвердить вход/);
});

test('settings separate the assigned relay or VLESS node from pool health on new and old servers', async t => {
  const window = { anixApi: { client: { appSession: async () => ({ ok: true, session: 'fixture' }) } } };
  const localStorage = { getItem: () => null, setItem() {} };
  for (const [key, value] of Object.entries({ window, localStorage })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  let response;
  t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  view.authReady.set(true);
  view.isAuthenticated.set(true);
  view.anixappProxySettings.set({ enabled: true, proxySources: true });
  async function render(assignedNode, overrides) {
    response = { ok: true, enabled: true, poolReady: true, poolSize: 711, healthyNodes: 697, assignedNode, ...overrides };
    await view.refreshProxyStatus();
    return view.render(view.Connection).body;
  }
  const legacy = { country: null, latencyMs: null };
  const relay = { ...legacy, backend: 'relay', nodeRef: 'A1B2C3D4' };
  const html = await render(relay, { authenticated: true });
  assert.match(html, /Текущий узел.*?Relay #A1B2C3D4.*?Пул узлов.*?697 из 711/s);
  assert.doesNotMatch(html, /Активен · 697/);
  assert.match(await render({ backend: 'vless', nodeRef: 'C0FFEE00', country: 'NL', latencyMs: 42 }),
    /VLESS #C0FFEE00 · NL · 42 мс/);
  assert.match(await render(legacy), /Узел назначен.*?Пул узлов.*?697 из 711/s);
  assert.match(await render(null), /Узел не назначен.*?Пул узлов.*?697 из 711/s);
  assert.doesNotMatch(await render(relay, { authenticated: false }), /Relay|A1B2C3D4|Пул узлов/);
  assert.doesNotMatch(await render({ ...legacy, backend: 'internal.example', nodeRef: 'vless://internal.example' }),
    /internal|vless:|Активен/);
});
