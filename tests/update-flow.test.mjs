import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { build } from 'esbuild';

// The real stores, bridge wrappers and release filters run against synthetic devices and local clocks.
const compiled = (await build({
  stdin: { contents: `
    export * from './src/stores/app-updates';
    export { setUpdateChannel } from './src/services/update-checker';
    export { get } from 'svelte/store';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'import.meta.env': '{}', __ANIXAPP_VERSION__: '"0.1.70"' },
})).outputFiles[0].text;
let instance = 0;
const minute = 60_000;
const betaRow = (version = '0.1.71') => ({
  id: 1, version, published_at: '2026-12-29T15:15:00Z',
  assets: [{ platform: 'android-mobile', filename: 'AnixApp-mobile.apk', download_url: 'https://anixapp.com/api/beta/1/download' }],
});
const desktopRow = (version = '0.1.71') => ({
  version, tag: `v${version}`, channel: 'stable', hasAsset: true, isNewer: true,
  downloadUrl: `https://github.com/Anixapp-Community/anixapp/releases/download/v${version}/AnixApp.exe`,
});

async function fixture(t, { device = 'phone', hidden = false } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-29T15:00:00Z') });
  const requests = [], downloads = [], installs = [];
  const storage = new Map([['anix:updateChannel', device === 'desktop' ? 'stable' : 'beta']]);
  const localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, v) => storage.set(key, v) };
  const window = Object.assign(new EventTarget(), { location: new URL('https://app.test/'), localStorage });
  const document = Object.assign(new EventTarget(), { hidden });
  const bridge = {
    info: async () => ({ versionName: '0.1.70' }),
    addListener: async (_name, cb) => { bridge.progress = cb; return { remove() { bridge.progress = null; } }; },
    download: async opts => { downloads.push(opts); return { path: 'download.apk' }; },
    install: async opts => { installs.push(opts); return { needsPermission: installs.length === 1 }; },
    platform: 'win32', getVersions: async () => ({ app: '0.1.70' }),
    listAppReleases: async (...args) => { requests.push(args); return [desktopRow()]; },
    startUpdateDownload: async opts => { downloads.push(opts); },
    installUpdate: async () => { installs.push('desktop'); },
  };
  if (device === 'desktop') window.electron = bridge;
  if (device === 'phone') window.Capacitor = { isNativePlatform: () => true, Plugins: { AnixUpdater: bridge } };
  const network = { respond: () => Response.json({ releases: [betaRow()] }) };
  const fetch = async (input, init) => { requests.push(new URL(input)); return network.respond(input, init); };
  let stop;
  t.after(() => stop?.());
  for (const [k, value] of Object.entries({ window, document, localStorage, navigator: { userAgent: 'Android' }, fetch })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, k, old) : delete globalThis[k]);
  }
  const api = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}#${++instance}`);
  stop = api.startAppUpdates();
  await tick();
  return { ...api, stop, requests, downloads, installs, bridge, network,
    advance: async ms => { t.mock.timers.tick(ms); await tick(); },
    catalog: () => api.get(api.updateCatalog), offered: () => api.get(api.availableUpdate), transfer: () => api.get(api.updateTransfer),
  };
}

test('one automatic check on boot and every 15 visible minutes, never a download or a hidden poll', async t => {
  const app = await fixture(t);
  assert.equal(app.offered().version, '0.1.71');
  assert.equal(app.requests.length, 1);
  window.dispatchEvent(new Event('focus'));
  window.dispatchEvent(new Event('pageshow'));
  await app.checkAppUpdates();
  await app.advance(15 * minute - 1);
  assert.equal(app.requests.length, 1);
  app.network.respond = () => Response.json({ releases: [betaRow('0.1.72')] });
  await app.advance(1);
  assert.equal(app.offered().version, '0.1.72');
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await app.advance(45 * minute);
  assert.equal(app.requests.length, 2);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  document.dispatchEvent(new Event('resume'));
  window.dispatchEvent(new Event('focus'));
  await tick();
  assert.equal(app.requests.length, 3);
  assert.equal(app.downloads.length, 0);
  assert.equal(app.installs.length, 0);
  app.stop();
  window.dispatchEvent(new Event('online'));
  await app.advance(20 * minute);
  assert.equal(app.requests.length, 3);
});

test('an initially hidden app starts on resume; a regular browser never checks for installers', async t => {
  const app = await fixture(t, { hidden: true });
  assert.equal(app.requests.length, 0);
  document.hidden = false;
  window.dispatchEvent(new Event('pageshow'));
  await tick();
  assert.equal(app.requests.length, 1);
  app.stop();
  delete window.Capacitor;
  const stop = app.startAppUpdates();
  await app.checkAppUpdates(true);
  await app.advance(30 * minute);
  assert.equal(app.requests.length, 1);
  stop();
});

test('network failure retains the offer, retries after a minute or on reconnect and respects an empty response', async t => {
  const app = await fixture(t);
  app.network.respond = () => new Response(null, { status: 503 });
  await app.checkAppUpdates(true);
  assert.equal(app.catalog().failed, true);
  assert.equal(app.catalog().channel, 'beta');
  assert.equal(app.offered().version, '0.1.71');
  await app.advance(minute);
  assert.equal(app.requests.length, 3);
  app.network.respond = () => Response.json({ releases: [] });
  window.dispatchEvent(new Event('online'));
  await tick();
  assert.equal(app.catalog().failed, false);
  assert.equal(app.offered(), null);
  assert.equal(app.requests.length, 4);
});

test('a republished older release never wins over the highest compatible version', async t => {
  const app = await fixture(t);
  app.network.respond = () => Response.json({ releases: [
    { ...betaRow('0.1.72'), published_at: '2026-12-30T00:00:00Z' },
    { ...betaRow('0.1.73(1420.122926)'), id: 2 },
    { ...betaRow('0.1.73(1440.122926)'), id: 3, published_at: '2026-12-29T14:00:00Z' },
    { ...betaRow('0.1.75'), id: 4, assets: [] },
  ] });
  await app.checkAppUpdates(true);
  assert.equal(app.offered().version, '0.1.73(1440.122926)');
});

test('manual and automated checks share a request, and a late Beta response cannot replace GitHub', async t => {
  const app = await fixture(t);
  const pending = Promise.withResolvers();
  app.network.respond = () => pending.promise;
  const old = app.checkAppUpdates(true);
  assert.equal(app.checkAppUpdates(true), old);
  await tick();
  const obsolete = app.offered();
  app.network.respond = () => Response.json([{ id: 3, tag_name: 'v0.1.72', assets: [{ name: 'AnixApp.apk',
    browser_download_url: 'https://github.com/Anixapp-Community/anixapp/releases/download/v0.1.72/AnixApp.apk' }] }]);
  app.setUpdateChannel('stable');
  assert.equal(app.offered(), null);
  await app.checkAppUpdates();
  pending.resolve(Response.json({ releases: [betaRow('0.1.99')] }));
  await old;
  assert.equal(app.requests.length, 3);
  assert.equal(app.requests.at(-1).hostname, 'api.github.com');
  assert.equal(app.offered().version, '0.1.72');
  await app.downloadUpdate(obsolete, true);
  assert.equal(app.downloads.length, 0);
});

test('a clicked APK remains pinned across later checks, permission retry and channel change', async t => {
  const app = await fixture(t);
  const pending = Promise.withResolvers();
  app.bridge.download = opts => { app.downloads.push(opts); return pending.promise; };
  const action = app.downloadUpdate(app.offered(), true);
  await app.downloadUpdate(app.offered(), true);
  assert.equal(app.downloads.length, 1);
  app.bridge.progress({ received: 7, total: 10 });
  assert.equal(app.updatePercent(app.transfer().progress), 70);
  app.network.respond = () => Response.json({ releases: [betaRow('0.1.73')] });
  await app.advance(15 * minute);
  assert.equal(app.offered().version, '0.1.73');
  assert.equal(app.transfer().release.version, '0.1.71');
  pending.resolve({ path: 'clicked.apk' });
  await action;
  assert.equal(app.bridge.progress, null);
  assert.equal(app.transfer().progress.state, 'ready');
  await app.installUpdate();
  assert.deepEqual(app.installs, [{ path: 'clicked.apk' }, { path: 'clicked.apk' }]);
  app.network.respond = () => Response.json([]);
  app.setUpdateChannel('stable');
  await app.checkAppUpdates();
  await app.installUpdate();
  assert.equal(app.transfer(), null);
  assert.equal(app.installs.length, 2);
});

test('a failed download is retryable even after the next catalog replaces its release objects', async t => {
  const app = await fixture(t);
  const download = app.bridge.download;
  app.bridge.download = async () => { throw Error('offline'); };
  await app.downloadUpdate(app.offered());
  assert.equal(app.transfer().progress.state, 'error');
  app.bridge.download = download;
  await app.advance(15 * minute);
  assert.equal(app.transfer(), null);
  await app.downloadUpdate(app.offered());
  assert.equal(app.transfer().progress.state, 'ready');
  assert.equal(app.installs.length, 0, 'Settings requires explicit install');
});

test('an APK evicted from Android cache is downloaded again instead of retrying the missing file', async t => {
  const app = await fixture(t);
  app.bridge.install = async () => { throw Error('File not found'); };
  await app.downloadUpdate(app.offered(), true);
  assert.equal(app.transfer().progress.state, 'error');
  assert.equal(app.transfer().apkPath, undefined);
  await app.downloadUpdate(app.offered());
  assert.equal(app.downloads.length, 2);
  assert.equal(app.transfer().progress.state, 'ready');
});

test('a late download failure can retry the same file after a concurrent catalog refresh', async t => {
  const app = await fixture(t);
  const pending = Promise.withResolvers();
  const download = app.bridge.download;
  app.bridge.download = () => pending.promise;
  const first = app.downloadUpdate(app.offered());
  await app.advance(15 * minute);
  pending.reject(Error('offline'));
  await first;
  assert.equal(app.transfer().progress.state, 'error');
  app.bridge.download = download;
  await app.downloadUpdate(app.transfer().release);
  assert.equal(app.transfer().progress.state, 'ready');
});

test('a busy Electron downloader after reload is retryable and never installs another target', async t => {
  const app = await fixture(t, { device: 'desktop' });
  app.bridge.startUpdateDownload = async () => { throw Error('UPDATE_BUSY'); };
  await app.downloadUpdate(app.offered());
  window.dispatchEvent(new CustomEvent('app-update-progress', { detail: { state: 'downloading' } }));
  window.dispatchEvent(new CustomEvent('app-update-progress', { detail: { state: 'ready', targetVersion: '0.1.69' } }));
  assert.equal(app.transfer().progress.state, 'error');
  await app.installUpdate();
  assert.equal(app.installs.length, 0);
});

test('desktop uses GitHub IPC, filters unrelated progress and retries installation without re-downloading', async t => {
  const app = await fixture(t, { device: 'desktop' });
  assert.deepEqual(app.requests, [['0.1.70', 'stable', false]]);
  const emit = detail => window.dispatchEvent(new CustomEvent('app-update-progress', { detail }));
  await app.downloadUpdate(app.offered());
  assert.equal(app.downloads[0].downloadUrl, desktopRow().downloadUrl);
  emit({ state: 'ready', targetVersion: '0.1.69' });
  assert.equal(app.transfer().progress.state, 'downloading');
  emit({ state: 'ready', targetVersion: '0.1.71' });
  assert.equal(app.transfer().progress.state, 'ready');
  app.bridge.installUpdate = async () => { emit({ state: 'install-error' }); };
  await app.installUpdate();
  assert.equal(app.transfer().progress.state, 'install-error');
  app.bridge.installUpdate = async () => { app.installs.push('retry'); };
  await app.installUpdate();
  assert.equal(app.downloads.length, 1);
  assert.deepEqual(app.installs, ['retry']);
});
