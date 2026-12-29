import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Register the actual main-process IPC handlers without Electron, the network or a real installer.
const source = readFileSync(new URL('../electron/services/updater.js', import.meta.url), 'utf8');
function updater(kind) {
  const state = { updateDownloadState: { state: 'idle' } };
  const handlers = new Map();
  const assets = names => names.map(name => ({ name,
    browser_download_url: `https://github.com/Anixapp-Community/anixapp/releases/download/v1.1/${name}` }));
  const data = [
    { tag_name: 'v1.2', assets: assets(['AnixApp.AppImage']) },
    { tag_name: 'v1.1', assets: assets(['AnixApp.AppImage', 'AnixApp.deb', 'AnixApp.pacman', 'AnixApp.flatpak']) },
  ];
  const modules = {
    path: {}, fs: {}, '../lib/app-state': state, '../logger': { info() {}, warn() {} },
    electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn) } },
    child_process: { execSync(cmd) {
      if (cmd !== `which ${kind === 'deb' ? 'dpkg' : kind}`) throw Error('not installed');
    } },
    https: { get(url, opts, cb) {
      assert.equal(new URL(url).hostname, 'api.github.com');
      const res = Object.assign(new EventEmitter(), { headers: {}, statusCode: 200, setEncoding() {} });
      cb(res);
      res.emit('data', JSON.stringify(data));
      res.emit('end');
      return new EventEmitter();
    } },
  };
  const env = kind === 'flatpak' ? { FLATPAK_ID: 'test' } : kind === 'appimage' ? { APPIMAGE: 'test' } : {};
  const module = {};
  runInNewContext(source, { module, process: { platform: 'linux', env }, require: id => modules[id] });
  module.exports.register();
  return { state, list: handlers.get('app:listAppReleases'), download: handlers.get('app:startUpdateDownload') };
}

for (const kind of ['deb', 'pacman', 'flatpak', 'appimage']) {
  test(`Electron stable only offers packages the ${kind} installation can consume`, async () => {
    const { list } = updater(kind);
    const [onlyImage, supported] = await list(null, '1.0', 'stable');
    assert.equal(onlyImage.hasAsset, kind === 'appimage');
    assert.equal(supported.hasAsset, true);
    assert.ok(supported.downloadUrl.toLowerCase().endsWith(`.${kind}`));
  });
}

test('a reloaded renderer gets a definite response when a previous transfer is still running', async () => {
  const { state, download } = updater('deb');
  state.updateDownloadState = { state: 'downloading', targetVersion: '1.1' };
  await assert.rejects(download(null, { version: '1.2' }), /UPDATE_BUSY/);
  assert.equal(state.updateDownloadState.targetVersion, '1.1');
});
