'use strict';

const path = require('path');
const { BrowserWindow, ipcMain } = require('electron');
const state = require('../lib/app-state');
const { getDevServerOrigin } = require('../lib/dev-server');
const { macTitleBarOptions, setupMacWindow } = require('../lib/mac-window');

function register(deps) {
  const { isDev, applyUiZoom, electronDir, getIconPath, config } = deps;

function composerWindowTitle(payload) {
  if (payload?.isSuggestion) return 'AnixApp — Предложение записи';
  if (payload?.editArticle?.id) return 'AnixApp — Редактирование';
  if (payload?.repostArticle?.id) return 'AnixApp — Репост';
  return 'AnixApp — Новая запись';
}

function createComposerWindow(payload) {
  state.composerPayload = payload ?? null;
  if (state.composerWindow && !state.composerWindow.isDestroyed()) {
    try {
      state.composerWindow.setTitle(composerWindowTitle(state.composerPayload));
    } catch {
      /* ignore */
    }
    state.composerWindow.webContents.send('composer:setPayload', state.composerPayload);
    state.composerWindow.focus();
    return;
  }
  const iconPath = getIconPath();
  state.composerAllowClose = false;
  state.composerWindow = new BrowserWindow({
    width: 920,
    height: 760,
    minWidth: 720,
    minHeight: 560,
    frame: false,
    titleBarStyle: 'hidden',
    ...macTitleBarOptions(),
    title: composerWindowTitle(state.composerPayload),
    backgroundColor: '#121212',
    show: false,
    resizable: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(electronDir, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    ...(iconPath && { icon: iconPath }),
  });
  setupMacWindow(state.composerWindow);
  state.composerWindow.on('closed', () => {
    state.composerWindow = null;
    state.composerPayload = null;
    state.composerAllowClose = false;
    if (state.mainWindow && !state.mainWindow.isDestroyed()) {
      state.mainWindow.webContents.send('composer:closed');
    }
  });
  state.composerWindow.on('close', (e) => {
    if (state.composerAllowClose) return;
    e.preventDefault();
    if (state.composerWindow && !state.composerWindow.isDestroyed()) {
      state.composerWindow.webContents.send('composer:requestClose');
    }
  });
  state.composerWindow.once('ready-to-show', () => {
    applyUiZoom(config.getUiZoom());
    state.composerWindow.show();
  });

  if (isDev) {
    state.composerWindow.loadURL(`${getDevServerOrigin()}/#/feed/composer?standalone=1`);
  } else {
    state.composerWindow.loadFile(path.join(electronDir, '../dist/index.html'), {
      hash: '/feed/composer?standalone=1',
    });
  }
}

ipcMain.handle('composer:open', (_, payload) => {
  createComposerWindow(payload ?? {});
});

ipcMain.handle('composer:getPayload', () => state.composerPayload);

ipcMain.handle('composer:isStandaloneWindow', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return !!(state.composerWindow && win && win.id === state.composerWindow.id);
});

ipcMain.on('composer:readyToClose', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  state.composerAllowClose = true;
  if (win && !win.isDestroyed()) win.close();
});

ipcMain.on('composer:published', (_, data) => {
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    state.mainWindow.webContents.send('composer:published', data ?? null);
  }
});

ipcMain.on('composer:draftsChanged', () => {
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    state.mainWindow.webContents.send('composer:draftsChanged');
  }
});

ipcMain.handle('tool:minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.minimize();
});
ipcMain.handle('tool:toggleMaximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
}

module.exports = { register };
