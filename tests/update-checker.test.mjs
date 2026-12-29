import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Bundle just the renderer, with the same millisecond build clock as the installed app.
async function compile(env = {}) {
  const compiled = (await build({
    entryPoints: ['src/services/update-checker.ts'],
    bundle: true, write: false, format: 'esm', platform: 'browser',
    define: {
      'import.meta.env': JSON.stringify(env),
      __ANIXAPP_VERSION__: JSON.stringify('0.1.70'),
      __ANIXAPP_BUILD_TIME__: String(Date.parse('2026-12-29T15:00:00Z')),
    },
  })).outputFiles[0].text;
  return `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`;
}
const moduleUrl = await compile();
let instance = 0;
const phone = { Capacitor: {
  isNativePlatform: () => true,
  Plugins: { AnixUpdater: { info: async () => ({ versionName: '0.1.70' }) } },
} };
const tv = { AnixTvLan: {}, AnixDevice: { getAppVersion: () => '0.1.70' } };

async function client(t, { device = phone, userAgent = 'Android', response, url = moduleUrl } = {}) {
  const requests = [];
  const storage = new Map([['anix:updateChannel', 'beta']]);
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const window = Object.assign(new EventTarget(), { location: new URL('https://app.test/'), localStorage }, device);
  const fetch = async (url, init) => {
    requests.push({ url: new URL(url), init });
    if (!response) throw Error('unexpected network request');
    return response();
  };
  for (const [key, value] of Object.entries({ window, localStorage, navigator: { userAgent }, fetch })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  return { api: await import(`${url}#${instance++}`), requests };
}

const betaAsset = (platform, filename, id = 1) => ({
  platform, filename, download_url: `https://anixapp.com/api/beta/${id}/download`,
});
const mobile = betaAsset('android-mobile', 'AnixApp-Mobile-0.1.70.apk');
const television = betaAsset('android-tv', 'AnixApp-TV-0.1.70.apk', 2);
const beta = (id, version, published_at, assets = [mobile]) => ({ id, version, published_at, assets });
const flags = r => [r.isNewer, r.isCurrent, r.isOlder];
const github = 'https://github.com/Anixapp-Community/anixapp/releases/download';
const apk = name => ({ name, browser_download_url: `${github}/v0.1.71/${name}` });

test('the installed Android build takes precedence over TV interface detection', async t => {
  const url = await compile({ VITE_MOBILE_MODE: '1' });
  const { api } = await client(t, { userAgent: 'Android TV', url });
  assert.equal(api.detectClientPlatform(), 'android-mobile');
});

test('Electron applies the same stable filters, trusted download sources and current version rules', async t => {
  const row = {
    version: '0.1.71', tag: 'v0.1.71', name: 'AnixApp', publishedAt: null, channel: 'stable', source: 'github',
    prerelease: false, draft: false, hasAsset: true, isNewer: true, isCurrent: false, isOlder: false,
    url: 'https://github.com/Anixapp-Community/anixapp/releases', downloadUrl: `${github}/v0.1.71/AnixApp.exe`,
    platformLabel: 'Windows', assetLabel: '.exe',
  };
  const electron = { platform: 'win32', listAppReleases: async () => [
    { ...row, draft: true }, { ...row, prerelease: true }, { ...row, tag: 'v0.1.71-test2' },
    { ...row, version: '0.1.72(1234.122926)' }, { ...row, channel: 'beta' },
    { ...row, downloadUrl: null }, { ...row, downloadUrl: 'https://anixapp.com/test.exe' },
    { ...row, downloadUrl: `${github}/v0.1.71/AnixApp-TV.apk` }, row,
    { ...row, version: '0.1.70', tag: 'v0.1.70', isNewer: false, downloadUrl: `${github}/v0.1.70/AnixApp.exe` },
  ] };
  const { api, requests } = await client(t, { device: { electron } });
  const rows = await api.listChannelReleases('stable', '0.1.70(1538.122926)', { throwOnError: true });
  assert.deepEqual(rows.map(r => r.hasAsset), [false, false, false, true, true]);
  assert.deepEqual(rows.slice(0, 3).map(r => r.downloadUrl), [null, null, null]);
  assert.deepEqual(rows.filter(r => r.isNewer && r.hasAsset), [row]);
  assert.deepEqual(flags(rows.at(-1)), [false, true, false]);
  assert.deepEqual(requests, []);
});

test('Electron stable preserves IPC and force, rejects failed or malformed bridge responses only in strict mode', async t => {
  const calls = [];
  let response = () => [];
  const electron = { platform: 'win32', listAppReleases: async (...args) => { calls.push(args); return response(); } };
  const { api, requests } = await client(t, { device: { electron } });
  const list = throwOnError => api.listChannelReleases('stable', '0.1.70', { force: true, throwOnError });
  assert.deepEqual(await list(true), []);
  assert.deepEqual(calls, [['0.1.70', 'stable', true]]);
  for (response of [() => { throw Error('IPC error'); }, () => null, () => [{}]]) {
    await assert.rejects(list(true));
    assert.deepEqual(await list(), []);
  }
  delete electron.listAppReleases;
  await assert.rejects(list(true));
  assert.deepEqual(await list(), []);
  assert.deepEqual(requests, []);
});

test('GitHub distinguishes an empty catalog from HTTP, network and malformed response errors', async t => {
  let response = () => Response.json([]);
  const { api } = await client(t, { response: () => response() });
  const list = throwOnError => api.listChannelReleases('stable', '0.1.70', { throwOnError });
  assert.deepEqual(await list(true), []);
  for (response of [
    () => new Response(null, { status: 403 }),
    () => { throw Error('offline'); },
    () => new Response('invalid json'),
    () => Response.json({ releases: [] }),
    () => Response.json([{}]),
  ]) {
    await assert.rejects(list(true));
    assert.deepEqual(await list(), []);
  }
});

for (const [device, target, other] of [[phone, 'Mobile', 'TV'], [tv, 'TV', 'Mobile']]) {
  test(`GitHub ${target} only offers published stable builds with a matching first-party APK`, async t => {
    const good = apk(`AnixApp-${target}-0.1.71.apk`);
    const wrong = apk(`AnixApp-${other}-0.1.71.apk`);
    const bad = [wrong, apk(`Other-${target}.apk`), { ...good, browser_download_url: wrong.browser_download_url },
      ...[null, '', 'not-a-url', 'https://github.com/unrelated/project/releases/download/v1/app.apk',
        good.browser_download_url.replace('https:', 'http:'), good.browser_download_url.replace('.com/', '.com.invalid/'),
      ].map(browser_download_url => ({ ...good, browser_download_url }))];
    const { api, requests } = await client(t, { device, response: () => Response.json([
      { id: 1, tag_name: 'v0.1.76', prerelease: true, assets: [good] },
      { id: 2, tag_name: 'v0.1.75', draft: true, assets: [good] },
      { id: 3, tag_name: 'v0.1.74-rc.2', assets: [good] },
      { id: 4, tag_name: 'v0.1.73(1538.122926)', assets: [good] },
      { id: 5, tag_name: 'v0.1.72', assets: bad },
      { id: 6, tag_name: 'v0.1.71', assets: [...bad, good] },
      { id: 7, tag_name: 'v0.1.70', assets: [] },
    ]) });
    const rows = await api.listChannelReleases('stable', '0.1.70(1538.122926)', { force: true, throwOnError: true });
    assert.deepEqual(rows.map(r => r.version), ['0.1.72', '0.1.71', '0.1.70']);
    const [missing, release, current] = rows;
    assert.equal(missing.hasAsset, false);
    assert.equal(missing.downloadUrl, null);
    assert.deepEqual(flags(current), [false, true, false]);
    assert.deepEqual(flags(release), [true, false, false]);
    assert.equal(release.hasAsset, true);
    assert.equal(release.fileName, good.name);
    assert.equal(release.downloadUrl, good.browser_download_url);
    assert.equal(release.source, 'github');
    assert.equal(requests[0].url.origin, 'https://api.github.com');
    assert.equal(requests[0].init.cache, 'no-store');
  });
}

for (const [device, target, other] of [[phone, mobile, television], [tv, television, mobile]]) {
  test(`Beta ${target.platform} selects its own usable APK even without Android in the UA`, async t => {
    const relative = { ...target, download_url: '/api/beta/123/download' };
    const unusable = [
      other, { ...other, platform: target.platform }, { ...target, platform: other.platform },
      ...[null, '', 'http://anixapp.com/test', '//outside.test/file', 'https://anixapp.com@outside.test/file',
        'https://anixapp.com.invalid/file'].map(download_url => ({ ...target, download_url })),
    ];
    const { api } = await client(t, { device, userAgent: 'Linux', response: () => Response.json({ releases: [
      beta(1, '0.1.72', '2026-12-30T00:00:00Z', unusable),
      beta(2, '0.1.71', '2026-12-29T20:00:00Z', [...unusable, relative]),
    ] }) });
    const [missing, release] = await api.listChannelReleases('beta', '0.1.70', { throwOnError: true });
    assert.equal(missing.hasAsset, false);
    assert.equal(missing.downloadUrl, null);
    assert.equal(release.hasAsset, true);
    assert.equal(release.fileName, target.filename);
    assert.equal(release.downloadUrl, 'https://anixapp.com/api/beta/123/download');
    assert.equal(release.source, 'anixapp-beta');
  });
}

for (const [platform, installType, expected, arch] of [
  ['win32', null, 'AnixApp.exe'], ['darwin', null, 'AnixApp-arm64.dmg', 'arm64'],
  ['darwin', null, 'AnixApp-x64.dmg', 'x64'], ['darwin', null, 'AnixApp-universal.dmg'],
  ['linux', 'deb', 'AnixApp.deb'], ['linux', 'pacman', 'AnixApp.pkg.tar.zst'],
  ['linux', 'appimage', 'AnixApp.AppImage'],
]) {
  test(`Beta prefers Electron ${arch || installType || platform} over a misleading user agent and asset order`, async t => {
    const assets = [mobile, betaAsset('win', 'AnixApp.exe.blockmap'), betaAsset('win', 'AnixApp.exe'),
      betaAsset('mac-x64', 'AnixApp-x64.dmg'), betaAsset('mac-arm64', 'AnixApp-arm64.dmg'), betaAsset('mac', 'AnixApp-universal.dmg'),
      betaAsset('linux-appimage', 'AnixApp.AppImage'), betaAsset('linux-deb', 'AnixApp.deb'),
      betaAsset('linux-arch', 'AnixApp.pkg.tar.zst')];
    const { api } = await client(t, {
      device: { electron: { platform, arch, getLinuxInstallType: async () => installType } },
      response: () => Response.json({ releases: [beta(1, '0.1.71', null, assets)] }),
    });
    const [row] = await api.listChannelReleases('beta', '0.1.70', { throwOnError: true });
    assert.equal(row.fileName, expected);
  });
}

test('Beta failures and an empty catalog never switch the selected channel or check GitHub', async t => {
  let response = () => Response.json({ releases: [] });
  const { api, requests } = await client(t, { response: () => response() });
  const list = throwOnError => api.listChannelReleases('beta', '0.1.70', { force: true, throwOnError });
  assert.deepEqual(await list(true), []);
  assert.equal(await api.checkForBetaUpdate('0.1.70'), null);
  assert.equal(api.getUpdateChannel(), 'beta');
  for (response of [
    () => new Response(null, { status: 503 }),
    () => { throw Error('offline'); },
    () => new Response('invalid json'),
    () => Response.json({}),
    () => Response.json({ releases: [{}] }),
  ]) {
    await assert.rejects(list(true));
    assert.deepEqual(await list(), []);
    assert.equal(await api.checkForBetaUpdate('0.1.70'), null);
    assert.equal(api.getUpdateChannel(), 'beta');
  }
  assert.equal(requests[0].init.cache, 'no-store');
  assert.ok(requests.every(({ url }) => url.origin + url.pathname === 'https://anixapp.com/api/beta/releases'
    && url.searchParams.get('channel') === 'prerelease'));
});

test('A Beta catalog cannot relabel a stable release or offer a build without a comparable timestamp', async t => {
  const { api } = await client(t, { response: () => Response.json({ releases: [
    { ...beta(1, '0.1.71', null), channel: 'release', prerelease: false },
    beta(2, '0.1.70(1538.122926)', null),
  ] }) });
  const rows = await api.listChannelReleases('beta', '0.1.70', { throwOnError: true });
  assert.deepEqual(rows.map(r => r.version), ['0.1.70(1538.122926)']);
  assert.deepEqual(flags(rows[0]), [false, true, false]);
  assert.equal(await api.checkForBetaUpdate('0.1.70'), null);
  assert.equal(api.getUpdateChannel(), 'beta');
});

test('Android 0.1.70 uses build time for stamped Beta only, with a 20-minute same-build window', async t => {
  const { api } = await client(t, { response: () => Response.json({ releases: [
    beta(1, 'v0.1.70(1538.122926)', '2026-12-29T15:38:00Z'),
    beta(2, '0.1.70(1520.122926)', '2026-12-29T15:20:00Z'),
    beta(3, '0.1.70(1400.122926)', '2026-12-29T14:00:00Z'),
    beta(4, '0.1.70', '2026-12-29T17:00:00Z'),
  ] }) });
  const current = await api.getInstalledAppVersion();
  assert.equal(current, '0.1.70');
  const rows = await api.listChannelReleases('beta', current);
  assert.deepEqual(rows.filter(r => r.isNewer && r.hasAsset).map(r => r.version), ['0.1.70(1538.122926)']);
  assert.deepEqual(rows.filter(r => r.isCurrent).map(r => r.version), ['0.1.70', '0.1.70(1520.122926)']);
  assert.deepEqual(rows.filter(r => r.isOlder).map(r => r.version), ['0.1.70(1400.122926)']);
});

test('Beta stamps compare by date then time, regardless of republishing or missing dates', async t => {
  const { api } = await client(t, { device: tv, response: () => Response.json({ releases: [
    beta(1, '0.1.70(0001.010127)', null),
    beta(2, '0.1.70(1538.122926)', '2026-12-30T00:00:00Z'),
    beta(3, '0.1.70(1537.122926)', '2026-12-29T21:00:00Z'),
    beta(4, '0.1.71', null),
  ] }) });
  const rows = await api.listChannelReleases('beta', 'v0.1.70(1538.122926)');
  const states = Object.fromEntries(rows.map(r => [r.version, flags(r)]));
  assert.deepEqual(states, {
    '0.1.70(0001.010127)': [true, false, false],
    '0.1.70(1538.122926)': [false, true, false],
    '0.1.70(1537.122926)': [false, false, true],
    '0.1.71': [true, false, false],
  });
});
