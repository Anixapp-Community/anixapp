'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { BrowserWindow, ClipboardItem, clipboard, dialog, ipcMain, nativeImage } = require('electron');
const { createWatchStatsStore } = require('../lib/watch-stats-store');
const { checkBackupSize, decodeWatchStatsBackup, encodeWatchStatsBackup, WatchStatsError } = require('../lib/watch-stats-model.mjs');

async function readBackup(file) {
  const stat = await fs.stat(file);
  if (!stat.isFile()) throw new WatchStatsError('invalid', 'Выберите файл JSON-бэкапа');
  checkBackupSize(stat.size);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of createReadStream(file)) {
    bytes += chunk.length;
    checkBackupSize(bytes);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

async function writeSelectedFile(file, data) {
  const temporary = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, data, { flag: 'wx', mode: 0o600, flush: true });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

function parseCard(request) {
  const { pngBase64, year } = request;
  if (!Number.isInteger(year) || year < 1 || year > 9999 || typeof pngBase64 !== 'string' ||
      pngBase64.length > Math.ceil(8 * 1024 * 1024 / 3) * 4) {
    throw new WatchStatsError('invalid', 'Не удалось открыть PNG-карточку');
  }
  const bytes = Buffer.from(pngBase64, 'base64');
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!bytes.subarray(0, 8).equals(pngSignature) || bytes.length < 24 ||
      bytes.readUInt32BE(16) !== 1080 || bytes.readUInt32BE(20) !== 1350) {
    throw new WatchStatsError('invalid', 'Карточка должна быть PNG 1080 × 1350');
  }
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) throw new WatchStatsError('invalid', 'Не удалось открыть PNG-карточку');
  return { image, bytes };
}

function register({ app, config, state, logger }) {
  const store = createWatchStatsStore(path.join(app.getPath('userData'), 'watch-stats'), () => {
    const { token, profileId } = config.loadConfig();
    return token ? Number(profileId) || null : null;
  });
  const backupFilters = [{ name: 'JSON', extensions: ['json'] }];
  let accountGeneration = 0;

  function checkAccount(generation) {
    if (accountGeneration !== generation) throw new WatchStatsError('profile', 'Текущий профиль изменился');
  }

  async function importBackup(profileId, parent) {
    const generation = accountGeneration;
    const choice = await dialog.showOpenDialog(parent, {
      title: 'Импорт статистики просмотра', filters: backupFilters, properties: ['openFile'],
    });
    if (choice.canceled || !choice.filePaths[0]) return 'cancelled';
    checkAccount(generation);
    const backup = decodeWatchStatsBackup(await readBackup(choice.filePaths[0]), profileId);
    await store.merge(profileId, backup, () => checkAccount(generation));
    return 'done';
  }

  async function exportBackup(profileId, parent) {
    const generation = accountGeneration;
    encodeWatchStatsBackup(await store.read(profileId));
    const choice = await dialog.showSaveDialog(parent, {
      title: 'Экспорт статистики просмотра', defaultPath: 'anixapp-watch-stats.json', filters: backupFilters,
    });
    if (choice.canceled || !choice.filePath) return 'cancelled';
    const backup = encodeWatchStatsBackup(await store.read(profileId));
    checkAccount(generation);
    await writeSelectedFile(choice.filePath, backup);
    return 'done';
  }

  async function transferCard(request, parent) {
    const { op, profileId, year } = request;
    const generation = accountGeneration;
    await store.read(profileId);
    checkAccount(generation);
    const { image, bytes } = parseCard(request);
    if (op === 'pngCopy') {
      if (typeof clipboard.write === 'function' && typeof ClipboardItem === 'function') {
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
      } else if (typeof clipboard.writeImage === 'function') {
        clipboard.writeImage(image);
      } else {
        throw new WatchStatsError('unavailable', 'Копирование изображений недоступно');
      }
      return 'done';
    }
    const choice = await dialog.showSaveDialog(parent, {
      title: 'Сохранить итоги года', defaultPath: `anixapp-wrapped-${year}.png`,
      filters: [{ name: 'PNG', extensions: ['png'] }],
    });
    if (choice.canceled || !choice.filePath) return 'cancelled';
    await store.read(profileId);
    checkAccount(generation);
    await writeSelectedFile(choice.filePath, bytes);
    return 'done';
  }

  ipcMain.handle('watchStats:request', async (event, request) => {
    const contents = event.sender;
    const trustedWindow = [state.mainWindow, state.playerWindowRef]
      .some((win) => win && !win.isDestroyed() && win.webContents === contents);
    if (!trustedWindow || !event.senderFrame || event.senderFrame !== contents.mainFrame) {
      return { ok: false, code: 'unavailable', error: 'Статистика просмотра недоступна в этом окне' };
    }

    const { op, profileId } = request ?? {};
    const sender = contents.id;
    try {
      let value;
      switch (op) {
        case 'read': value = await store.read(profileId); break;
        case 'begin': value = await store.begin(profileId, request.session, sender); break;
        case 'save':
        case 'finish': value = await store.save(profileId, request.handle, request.days, sender, op === 'finish'); break;
        case 'metadata': await store.metadata(profileId, request.release); break;
        case 'backupImport':
          await store.read(profileId);
          value = await importBackup(profileId, BrowserWindow.fromWebContents(contents));
          break;
        case 'backupExport':
          value = await exportBackup(profileId, BrowserWindow.fromWebContents(contents));
          break;
        case 'pngSave':
        case 'pngCopy':
          value = await transferCard(request, BrowserWindow.fromWebContents(contents));
          break;
        default: throw new WatchStatsError('invalid', 'Неизвестная операция статистики');
      }
      return { ok: true, value };
    } catch (error) {
      if (error instanceof WatchStatsError) return { ok: false, code: error.code, error: error.message };
      logger.warn('watch-stats', 'Файловая операция не выполнена', { code: error?.code });
      return { ok: false, code: 'io', error: 'Не удалось открыть или сохранить статистику просмотра' };
    }
  });

  return () => {
    accountGeneration++;
    store.clearOwner();
  };
}

module.exports = { register };
