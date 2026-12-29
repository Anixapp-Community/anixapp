'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createGunzip } = require('node:zlib');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { app, shell, dialog } = require('electron');

const exec = promisify(execFile);
const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const downloadPage = 'https://ffmpeg.org/download.html';
const toolsDir = () => path.join(app.getPath('userData'), 'tools', 'ffmpeg');
const preference = () => path.join(app.getPath('userData'), 'ffmpeg-path.json');

function customPath() {
  try {
    const value = JSON.parse(fs.readFileSync(preference(), 'utf8'));
    if (typeof value === 'string' && path.isAbsolute(value)) return value;
  } catch { /* No user override yet. */ }
  return null;
}

function bundledPath() {
  // Spawn needs an actual file outside app.asar. Ignore arbitrary FFMPEG_BIN overrides.
  try {
    const dir = path.dirname(require.resolve('ffmpeg-static'));
    return path.join(dir.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'), exe);
  } catch { return null; }
}

function* candidates(custom) {
  if (custom) yield [custom, 'custom'];
  const user = app.getPath('userData');
  const tools = toolsDir();
  for (const dir of [tools, path.join(tools, 'bin'), path.join(user, 'tools'), path.join(user, 'ffmpeg'), user]) {
    yield [path.join(dir, exe), 'portable'];
  }
  // Prior versions extracted a Windows essentials ZIP into a versioned directory.
  try {
    for (const item of fs.readdirSync(tools, { withFileTypes: true }).slice(0, 100)) {
      if (item.isDirectory() && /^ffmpeg[-.]/i.test(item.name)) yield [path.join(tools, item.name, 'bin', exe), 'portable'];
    }
  } catch { /* First run. */ }
  yield [bundledPath(), 'bundled'];
  const home = os.homedir();
  const dirs = (process.env.PATH || '').split(path.delimiter).map(s => s.trim().replace(/^"|"$/g, ''));
  if (process.platform === 'win32') {
    dirs.push('C:\\ffmpeg\\bin', path.join(home, 'scoop', 'shims'));
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
      if (base) dirs.push(path.join(base, 'ffmpeg', 'bin'), path.join(base, 'Programs', 'ffmpeg', 'bin'));
    }
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'));
    if (process.env.ProgramData) dirs.push(path.join(process.env.ProgramData, 'chocolatey', 'bin'));
  } else {
    dirs.push('/usr/local/bin', '/usr/bin', '/bin', '/opt/homebrew/bin', '/opt/local/bin', '/snap/bin', path.join(home, '.local', 'bin'));
  }
  for (const dir of dirs) if (path.isAbsolute(dir)) yield [path.join(dir, exe), 'system'];
}

function fingerprint(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || !st.size) return null;
    fs.accessSync(file, fs.constants.X_OK);
    return `${st.dev}-${st.ino}-${st.size}-${st.mtimeMs}-${st.ctimeMs}`;
  } catch { return null; }
}

async function probe(file) {
  if (!file || !path.isAbsolute(file) || !fingerprint(file)) return null;
  try {
    const { stdout } = await exec(file, ['-version'], {
      timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 128 * 1024, windowsHide: true,
    });
    return /^ffmpeg version ([a-z0-9][a-z0-9@+:_.~/-]{0,119})(?=\s|$)/i.exec(stdout)?.[1] || null;
  } catch { return null; }
}

async function getFfmpegStatus(cache = {}, force = false) {
  const custom = customPath();
  const common = { customPath: custom, installDir: toolsDir(), downloadPage };
  const generation = cache.generation = (cache.generation || 0) + 1;
  const seen = new Set();
  for (const [file, source] of candidates(custom)) {
    if (!file || seen.has(file)) continue;
    seen.add(file);
    const signature = fingerprint(file);
    if (!signature) continue;
    const cached = !force && cache.value === file && cache.signature === signature && Date.now() - cache.checked < 60_000;
    const version = cached ? cache.version : await probe(file);
    if (!version) continue;
    if (cache.generation === generation && !cached) {
      Object.assign(cache, { value: file, version, signature, checked: Date.now() });
    }
    return { ...common, available: true, source, path: file, version };
  }
  // Never cache a negative result: a newly installed executable should work immediately.
  if (cache.generation === generation) cache.value = undefined;
  return { ...common, available: false, source: 'missing', path: null };
}

async function chooseFfmpegPath(cache, reset, parent) {
  if (typeof reset !== 'boolean') throw new TypeError('Ожидался флаг сброса пути.');
  const current = async flags => ({ ...await getFfmpegStatus(cache), ...flags });
  let file = null;
  if (!reset) {
    const result = await dialog.showOpenDialog(...(parent ? [parent] : []), {
      title: 'Выберите исполняемый файл FFmpeg', properties: ['openFile'],
      ...(process.platform === 'win32' ? { filters: [{ name: 'FFmpeg', extensions: ['exe'] }] } : {}),
    });
    file = result.filePaths?.[0];
    if (result.canceled || !file) return current({ cancelled: true });
    if (!/^ffmpeg(?:[-_.][a-z0-9._-]+)?$/i.test(path.basename(file))
      || (process.platform === 'win32' && !/\.exe$/i.test(file)) || !await probe(file)) {
      return current({ error: `Не удалось запустить ${exe} и определить версию. Проверьте файл и права на запуск.` });
    }
  }
  const tmp = `${preference()}.${randomUUID()}.tmp`;
  try {
    await fs.promises.writeFile(tmp, JSON.stringify(file), { flag: 'wx', mode: 0o600 });
    await fs.promises.rename(tmp, preference());
  } catch {
    await fs.promises.unlink(tmp).catch(() => {});
    return current({ error: 'Не удалось сохранить путь к FFmpeg.' });
  }
  return getFfmpegStatus(cache, true);
}

const releaseHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com']);
async function openRelease(url, signal, hops = 0) {
  if (hops > 5 || url.protocol !== 'https:' || !releaseHosts.has(url.hostname) || url.port || url.username || url.password) {
    throw new Error('Недопустимый адрес загрузки FFmpeg.');
  }
  const response = await new Promise((resolve, reject) => {
    const req = https.get(url, { signal, headers: { 'User-Agent': 'AnixApp/ffmpeg-static', 'Accept-Encoding': 'identity' } }, resolve);
    req.once('error', reject);
    req.setTimeout(30_000, () => req.destroy(new Error('Таймаут загрузки FFmpeg.')));
  });
  if (response.statusCode !== 200) {
    response.destroy();
    if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
      return openRelease(new URL(response.headers.location, url), signal, hops + 1);
    }
    throw new Error(`Не удалось скачать FFmpeg (HTTP ${response.statusCode}).`);
  }
  return { stream: response, total: Number(response.headers['content-length']) || 0, compressed: true };
}

async function installSource(signal) {
  const bundled = bundledPath();
  if (await probe(bundled)) return { stream: fs.createReadStream(bundled), total: fs.statSync(bundled).size, compressed: false };
  // Same release as the application's ffmpeg-static dependency. One gzip stream, no
  // archive-controlled output names or shell-based unpacker on any platform.
  const target = `${process.platform}-${process.arch}`;
  if (!/^(?:linux-(?:x64|arm64|arm|ia32)|darwin-(?:x64|arm64)|win32-(?:x64|ia32))$/.test(target)) {
    throw new Error('Нет подходящей сборки. Выберите установленный FFmpeg вручную.');
  }
  return openRelease(new URL(`https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-${target}.gz`), signal);
}

function limitBytes(maximum, progress) {
  let size = 0;
  return new Transform({ transform(chunk, _encoding, done) {
    size += chunk.length;
    if (size > maximum) return done(new Error('Превышен размер файла FFmpeg.'));
    progress?.(size);
    done(null, chunk);
  } });
}

async function installFfmpeg(cache, onProgress, receive = installSource) {
  const dir = toolsDir();
  const staging = path.join(dir, `.install-${randomUUID()}${process.platform === 'win32' ? '.exe' : ''}`);
  const dest = path.join(dir, exe);
  const signal = AbortSignal.timeout(10 * 60_000);
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    onProgress?.(0, 0, 'download');
    const { stream, total, compressed } = await receive(signal);
    let received = 0;
    let last = 0;
    const count = limitBytes(compressed ? 150 * 1024 ** 2 : 400 * 1024 ** 2, size => {
      received = size;
      if (Date.now() - last >= 100 || size === total) {
        last = Date.now();
        onProgress?.(size, total, 'download');
      }
    });
    await pipeline(stream, count, ...(compressed ? [createGunzip(), limitBytes(400 * 1024 ** 2)] : []),
      fs.createWriteStream(staging, { flags: 'wx', mode: 0o600 }), { signal });
    if (!received || (total && received !== total)) throw new Error('Загрузка FFmpeg прервана.');
    onProgress?.(received, total, 'verify');
    const handle = await fs.promises.open(staging, 'r');
    const magic = Buffer.alloc(4);
    try { await handle.read(magic, 0, magic.length, 0); } finally { await handle.close(); }
    const signature = magic.toString('hex');
    const native = process.platform === 'win32' ? signature.startsWith('4d5a')
      : process.platform === 'darwin' ? /^(cffaedfe|feedfacf|cafebabe|cafebabf)$/.test(signature) : signature === '7f454c46';
    if (!native) throw new Error('Некорректный формат файла FFmpeg.');
    await fs.promises.chmod(staging, 0o700);
    const version = await probe(staging);
    if (!version) throw new Error('Не удалось проверить версию FFmpeg.');
    onProgress?.(received, total, 'install');
    await fs.promises.rename(staging, dest);
    if (cache) cache.value = undefined;
    return { ok: true, path: dest, version, source: 'portable' };
  } catch (error) {
    const message = signal.aborted ? 'Время установки FFmpeg истекло.' : error?.code === 'ENOSPC'
      ? 'Недостаточно места для FFmpeg.' : /^[А-ЯЁ]/.test(error?.message || '') ? error.message : 'Не удалось установить FFmpeg. Проверьте подключение и права на запись.';
    return { ok: false, error: message };
  } finally {
    await fs.promises.unlink(staging).catch(() => {});
  }
}

module.exports = {
  getFfmpegStatus, chooseFfmpegPath, installFfmpeg, toolsDir,
  openFfmpegDownloadPage: () => shell.openExternal(downloadPage),
};
