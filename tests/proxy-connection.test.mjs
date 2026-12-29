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
