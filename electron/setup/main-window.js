'use strict';

const path = require('path');
const { BrowserWindow, shell, webFrameMain } = require('electron');
const state = require('../lib/app-state');
const logger = require('../logger');
const { attachRecapFullscreenInjector } = require('../lib/recap-fullscreen-css');
const { flushPendingDeepLink } = require('../lib/deep-link');
const { getDevServerOrigin } = require('../lib/dev-server');
const { macTitleBarOptions, setupMacWindow } = require('../lib/mac-window');
const { devWindowOptions, isDevHandheldWindow, enableDevTouchEmulation } = require('../lib/dev-window-layout');

function createMainWindow(deps) {
  const { isDev, getIconPath, applyUiZoom, config, electronDir } = deps;
  const isTv = process.env.ANIXAPP_TV === '1' || process.env.ANIXAPP_DEV_WINDOW === 'tv';

  const TV_REF_WIDTH = 1280;
  const TV_REF_HEIGHT = 720;
  function applyTvAutoScale(win) {
    if (!isTv || !win || win.isDestroyed()) return;
    const wc = win.webContents;
    if (!wc || wc.isDestroyed()) return;
    const [w, h] = win.getContentSize();
    if (!(w > 0 && h > 0)) return;
    const scale = Math.max(0.25, Math.min(4, Math.min(w / TV_REF_WIDTH, h / TV_REF_HEIGHT)));
    try {
      if (Math.abs((wc.getZoomFactor() || 1) - scale) > 0.004) {
        wc.setZoomFactor(scale);
      }
    } catch { /* ignore */ }
  }

  const iconPath = getIconPath();
  const winOpts = {
    width: isTv ? 1920 : 1280,
    height: isTv ? 1080 : 800,
    minWidth: isTv ? 1280 : 460,
    minHeight: isTv ? 720 : 780,
    frame: false,
    titleBarStyle: 'hidden',
    ...macTitleBarOptions(56, 70),
    backgroundColor: '#0d0d0d',
    webPreferences: {
      preload: path.join(electronDir, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: true,
    },
    title: isTv ? 'AnixApp TV' : 'AnixApp',
    show: false,
    ...devWindowOptions(),
  };
  if (iconPath) winOpts.icon = iconPath;
  state.mainWindow = new BrowserWindow(winOpts);
  setupMacWindow(state.mainWindow, 56, 70);
  logger.info('main', 'window created');

  const isHandheld = isDevHandheldWindow();
  if (isHandheld) {
    enableDevTouchEmulation(state.mainWindow.webContents).catch((e) => {
      logger.warn('main', `touch emulation failed: ${e.message}`);
    });
  }

  if (isDev) {
    state.mainWindow.loadURL(getDevServerOrigin());
    if (process.env.ELECTRON_DEVTOOLS === '1') {
      state.mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    state.mainWindow.loadFile(path.join(electronDir, '../dist/index.html'));
  }

  // Главное окно с привилегированным preload не должно уходить на чужие страницы:
  // window.open → внешний браузер (только http/https), навигация основного фрейма — только внутри приложения.
  // Политику доверия решает рендерер (`requestOpenExternal`): доверенные хосты открываются сразу,
  // остальные — через модалку подтверждения. Здесь лишь не даём окну уехать на чужой origin.
  const wc = state.mainWindow.webContents;
  attachRecapFullscreenInjector(wc, webFrameMain);

  function openExternalUrl(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      shell.openExternal(u.href).catch(() => {});
    } catch { /* ignore */ }
  }

  wc.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    try {
      const target = new URL(url);
      const current = new URL(wc.getURL() || 'about:blank');
      const sameApp = target.protocol === 'file:'
        ? current.protocol === 'file:' && target.pathname === current.pathname // только сама страница приложения, не любой file://
        : target.origin === current.origin;
      if (sameApp) return;
    } catch { /* блокируем */ }
    e.preventDefault();
    openExternalUrl(url);
  });

  // Перехватываем Ctrl/⌘ + / − / 0 до стандартного меню Electron, чтобы зум всегда шёл
  // через наш uiZoom (единый масштаб + синхронизация с ползунком настроек).
  const { stepUiZoomLevel } = require('../lib/ui-zoom');
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt) return;
    const mod = process.platform === 'darwin' ? input.meta : input.control;
    if (!mod) return;
    if (isTv || isHandheld) return;

    let next = null;
    if (input.code === 'Equal' || input.code === 'NumpadAdd' || input.key === '+' || input.key === '=') {
      next = stepUiZoomLevel(config.getUiZoom(), 1);
    } else if (input.code === 'Minus' || input.code === 'NumpadSubtract' || input.key === '-') {
      next = stepUiZoomLevel(config.getUiZoom(), -1);
    } else if (input.code === 'Digit0' || input.code === 'Numpad0' || input.key === '0') {
      next = 100;
    }
    if (next == null) return;

    event.preventDefault();
    if (next === config.getUiZoom()) return;
    config.saveConfig({ uiZoom: next });
    applyUiZoom(next);
    if (!wc.isDestroyed()) {
      wc.send('app:uiZoomChanged', next);
    }
  });

  state.mainWindow.once('ready-to-show', () => {
    logger.info('main', 'window ready-to-show');
    // Телефону и планшету в dev:all масштаб ПК-версии исказил бы ширину экрана.
    // На ТВ масштаб рассчитывается автоматически от размера окна, чтобы интерфейс был одинаковым на всех экранах.
    if (isTv) {
      applyTvAutoScale(state.mainWindow);
    } else {
      applyUiZoom(isHandheld ? 100 : config.getUiZoom(), { immediate: true });
    }
    state.mainWindow.show();
    flushPendingDeepLink();
  });
  state.mainWindow.webContents.once('did-finish-load', () => {
    if (isTv) applyTvAutoScale(state.mainWindow);
    flushPendingDeepLink();
  });
  if (isTv) {
    const syncTvScale = () => applyTvAutoScale(state.mainWindow);
    state.mainWindow.on('resize', syncTvScale);
    state.mainWindow.on('maximize', syncTvScale);
    state.mainWindow.on('unmaximize', syncTvScale);
    state.mainWindow.on('enter-full-screen', syncTvScale);
    state.mainWindow.on('leave-full-screen', syncTvScale);
  }
  state.mainWindow.on('close', (e) => {
    if (!state.isQuitting) {
      // dev:all завершается, когда закрыты все окна, поэтому в трей они не прячутся.
      if (config.getMinimizeToTray() && !process.env.ANIXAPP_DEV_WINDOW) {
        e.preventDefault();
        state.mainWindow.hide();
      }
    }
  });
  state.mainWindow.on('maximize', () => {
    if (!state.mainWindow?.isDestroyed()) {
      state.mainWindow.webContents.send('window:maximizedChanged', true);
    }
  });
  state.mainWindow.on('unmaximize', () => {
    if (!state.mainWindow?.isDestroyed()) {
      state.mainWindow.webContents.send('window:maximizedChanged', false);
    }
  });
  state.mainWindow.on('closed', () => { state.mainWindow = null; });
}

/**
 * Показывает главное окно и отправляет ему сообщение (меню приложения, трей).
 * Окно может быть закрыто при живом приложении — тогда создаём заново и отправляем после загрузки.
 */
function showMainWindowAndSend(deps, channel, payload) {
  if (!state.mainWindow) {
    createMainWindow(deps);
    const win = state.mainWindow;
    win?.webContents.once('did-finish-load', () => {
      if (!win.isDestroyed()) win.webContents.send(channel, payload);
    });
    return;
  }
  state.mainWindow.show();
  state.mainWindow.focus();
  state.mainWindow.webContents.send(channel, payload);
}

module.exports = { createMainWindow, showMainWindowAndSend };
