import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { build } from 'esbuild';

// Exercise the web bridge, boot auth and real resolver. Only HTTP and browser state are synthetic.
const { outputFiles } = await build({
  stdin: { contents: `
    export { initWebAnixApi } from './src/services/anix-api-web';
    export * from './src/stores/auth';
    export * from './src/stores/proxy-status';
    export { setConnectionProblem } from './src/stores/connection';
    export { get } from 'svelte/store';
    export * from './src/services/anixapp-proxy';
    export { fetchProviderData } from './src/native/custom-sources';
    export { resolvePlaybackLink } from './src/services/stream-resolve';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'browser', format: 'esm',
  define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_ANIXBACK_ORIGIN: 'http://localhost:8787' }) },
});
const assignedNode = { backend: 'relay', nodeRef: 'A1B2C3D4', country: null, latencyMs: null };
const status = { ok: true, enabled: true, authenticated: true, poolReady: true, assignedNode };
let instance = 0;
async function browser(t) {
  const requests = [];
  const config = { token: 'fixture', profileId: 7, profileLogin: 'not-for-proxy' };
  const preferences = new Map();
  const localStorage = {
    getItem: key => key === 'anixapp.native.config' ? JSON.stringify(config) : preferences.get(key) ?? null,
    setItem: (key, value) => preferences.set(key, value),
  };
  const location = new URL('https://app.test/');
  const window = Object.assign(new EventTarget(), { location, localStorage });
  const document = Object.assign(new EventTarget(), { hidden: false });
  const fetch = async (target, init) => {
    const path = new URL(target).pathname;
    requests.push({ path, init });
    if (path === '/api/app/session') return Response.json({ ok: true, session: 'server-confirmed' });
    if (path === '/api/anixapp-proxy/media-ticket') return Response.json({ ok: true, url: '/api/anixapp-proxy/media?t=fixture' });
    if (path === '/api/stream/resolve') return Response.json({ ok: true, directUrl: 'https://cdn.test/video.mp4' });
    return Response.json(status);
  };
  let stop;
  t.after(() => stop?.());
  for (const [key, value] of Object.entries({ window, document, location, localStorage, fetch })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}#${++instance}`);
  assert.equal(await api.initWebAnixApi(), true);
  function start(endpoint = Promise.resolve()) {
    stop = api.startWebProxyAssignment(endpoint);
    return stop;
  }
  return { api, requests, config, start };
}

test('guests and native startup never request a proxy session; a login still requires server confirmation', async t => {
  const { api, requests, config, start } = await browser(t);
  config.token = null;
  const stop = start();
  await api.resolveAuth();
  window.dispatchEvent(new Event('anix:navigate'));
  await api.refreshProxyStatus();
  await tick();
  assert.equal(requests.length, 0);

  const denied = t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: false }, { status: 401 }));
  config.token = 'new-fixture';
  await api.applyAccountSessionChange();
  await tick();
  assert.deepEqual(denied.mock.calls.map(call => new URL(call.arguments[0]).pathname), ['/api/app/session']);
  assert.equal(api.get(api.proxyStatus).status, null);
  assert.equal(api.get(api.proxyStatus).rejected, true);
  const marker = localStorage.getItem('anixapp.account-change.v1');
  assert.ok(marker && !marker.includes(config.token));
  stop();
  for (const native of [{ electron: {} }, { Capacitor: { isNativePlatform: () => true } }]) {
    Object.assign(window, native);
    const dispose = start();
    api.notifyAuthChanged();
    window.dispatchEvent(new Event('focus'));
    await tick();
    dispose();
    delete window.electron;
  }
  assert.equal(denied.mock.callCount(), 1);
});

test('visible activity is throttled; opening settings refreshes, and hidden or idle tabs never poll', async t => {
  const { api, requests, start } = await browser(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const count = () => requests.filter(r => r.path.endsWith('/status')).length;
  const activity = () => {
    for (const name of ['focus', 'pageshow', 'anix:navigate']) window.dispatchEvent(new Event(name));
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const endpoint = Promise.withResolvers();
  const stop = start(endpoint.promise);
  await api.resolveAuth();
  api.notifyAuthChanged();
  activity();
  await tick();
  assert.equal(requests.length, 0);
  endpoint.resolve();
  await tick();
  assert.equal(count(), 1);
  now += 239_999;
  activity();
  await tick();
  assert.equal(count(), 1);
  now += 1;
  document.hidden = true;
  activity();
  await tick();
  assert.equal(count(), 1);
  document.hidden = false;
  activity();
  await tick();
  assert.equal(count(), 2);
  await Promise.all([api.refreshProxyStatus(), api.refreshProxyStatus()]);
  assert.equal(count(), 3);
  now += 240_000;
  window.dispatchEvent(new Event('anix:navigate'));
  await tick();
  assert.equal(count(), 4);
  api.setConnectionProblem();
  for (let i = 0; i < 3; i++) api.notifyAuthChanged();
  await tick();
  assert.equal(count(), 4);
  stop();
  now += 240_000;
  activity();
  await tick();
  assert.equal(count(), 4);
});

test('retry an unavailable assignment on the next real activity without hammering the server', async t => {
  const { api, start } = await browser(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const fetch = globalThis.fetch;
  let checks = 0;
  t.mock.method(globalThis, 'fetch', (target, init) => {
    if (target.endsWith('/status') && ++checks === 1) return Promise.reject(new Error('timeout'));
    return fetch(target, init);
  });
  start();
  await api.resolveAuth();
  api.notifyAuthChanged();
  await tick();
  assert.equal(api.get(api.proxyStatus).status, null);
  now += 1_000;
  window.dispatchEvent(new Event('focus'));
  await tick();
  assert.equal(checks, 1);
  now += 29_000;
  window.dispatchEvent(new Event('anix:navigate'));
  await tick();
  assert.equal(checks, 2);
  assert.deepEqual(api.get(api.proxyStatus).status, status);
});

test('logout and replacement in another web tab invalidate the old assignment before reuse', async t => {
  const { api, config, start } = await browser(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const auth = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/app/session')) return Response.json({ ok: true, session: `fixture-${config.profileId}` });
    auth.push(init.headers.get('Authorization'));
    return Response.json(status);
  });
  start();
  await api.resolveAuth();
  api.notifyAuthChanged();
  await tick();
  assert.deepEqual(auth, ['Bearer fixture-7']);
  document.hidden = true;
  config.token = 'other-fixture';
  config.profileId = 8;
  const key = 'anixapp.account-change.v1';
  localStorage.setItem(key, 'revision-2');
  window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  await tick();
  assert.equal(api.get(api.proxyStatus).status, null);
  assert.equal(auth.length, 1);
  document.hidden = false;
  now += 241_000;
  window.dispatchEvent(new Event('focus'));
  await tick();
  assert.deepEqual(auth, ['Bearer fixture-7', 'Bearer fixture-8']);
  // BFCache may miss the storage event entirely.
  config.token = null;
  localStorage.setItem(key, 'revision-3');
  now += 241_000;
  window.dispatchEvent(new Event('pageshow'));
  window.dispatchEvent(new Event('focus'));
  await tick();
  assert.equal(auth.length, 2);
  assert.equal(api.get(api.proxyStatus).status, null);
  assert.equal(api.get(api.isAuthenticated), false);
});

test('a delayed response cannot overwrite a replacement login or leave a node after logout', async t => {
  const { api, config, start } = await browser(t);
  const old = Promise.withResolvers();
  const first = Promise.withResolvers();
  const fetch = globalThis.fetch;
  let delayed = true;
  t.mock.method(globalThis, 'fetch', (target, init) => {
    if (delayed && target.endsWith('/status')) {
      delayed = false;
      first.resolve();
      return old.promise;
    }
    return fetch(target, init);
  });
  start();
  await api.resolveAuth();
  api.notifyAuthChanged();
  await first.promise;
  const settings = api.refreshProxyStatus();
  config.profileId = 8;
  config.token = 'second-fixture';
  await api.applyAccountSessionChange();
  await tick();
  assert.deepEqual(api.get(api.proxyStatus), { status, loading: false });
  old.resolve(Response.json({ ...status, assignedNode: { ...assignedNode, nodeRef: 'ABCD1234' } }));
  await settings;
  assert.deepEqual(api.get(api.proxyStatus), { status, loading: false });
  config.token = null;
  await api.applyAccountSessionChange();
  assert.deepEqual(api.get(api.proxyStatus), { status: null, loading: false });
});

test('restored web sign-in requests an assignment before settings or playback, with the player device', async t => {
  const { api, requests, start } = await browser(t);
  start();
  const auth = await api.resolveAuth();
  assert.equal(auth.hasToken, true);
  api.notifyAuthChanged();
  await tick();
  assert.deepEqual(requests.map(r => r.path), ['/api/app/session', '/api/anixapp-proxy/status']);

  await api.resolvePlaybackLink('https://player.aksor.tv/video/abcd');
  await api.fetchProviderData('https://api.animetop.info/fixture');
  await api.buildAnixAppProxyMediaUrl('https://cdn.test/video.mp4');
  await api.requestAnixAppProxyRotation('manual-switch');
  assert.deepEqual(requests.slice(2).map(r => r.path), [
    '/api/stream/resolve', '/api/anixapp-proxy/fetch', '/api/anixapp-proxy/media-ticket', '/api/anixapp-proxy/rotate',
  ]);
  const image = new URL(api.buildAnixAppProxyImageUrl('https://cdn.test/cover.jpg'));
  assert.deepEqual([...image.searchParams.keys()], ['u', 'cid', 'plat']);
  const id = image.searchParams.get('cid');
  assert.match(id, /^web-/);
  for (const { init } of requests.slice(1)) {
    assert.equal(init.headers.get('Authorization'), 'Bearer server-confirmed');
    assert.equal(init.headers.get('X-AnixApp-Client-Id'), id);
    assert.equal(init.headers.get('X-AnixApp-Platform'), 'web');
    assert.equal(init.headers.has('X-Anixart-User-Id'), false);
    assert.equal(init.headers.has('X-Anixart-Token'), false);
    assert.doesNotMatch(JSON.stringify([...init.headers]), /not-for-proxy/);
  }
});
