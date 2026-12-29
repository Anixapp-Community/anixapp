'use strict';

const { UI_ZOOM_LEVELS } = require('./constants');
const { BrowserWindow } = require('electron');
const state = require('./app-state');
const { syncTrafficLights } = require('./mac-window');

const ZOOM_ANIM_MS = 160;
const ZOOM_FRAME_MS = 16;
const activeAnimTimers = new WeakMap();

function stopZoomAnim(wc) {
  const prev = activeAnimTimers.get(wc);
  if (prev) {
    clearInterval(prev);
    activeAnimTimers.delete(wc);
  }
}

function setFactorNow(wc, factor) {
  if (!wc || wc.isDestroyed()) return;
  try {
    wc.setZoomFactor(factor);
  } catch (_) {}
  syncTrafficLights(BrowserWindow.fromWebContents(wc), factor);
}

function applyUiZoomToWebContents(wc, percent, opts = {}) {
  if (!wc || wc.isDestroyed()) return;
  stopZoomAnim(wc);

  const target = percent / 100;
  let from = target;
  try {
    from = wc.getZoomFactor() || 1;
  } catch (_) {}

  if (opts.immediate || Math.abs(target - from) < 0.002) {
    setFactorNow(wc, target);
    return;
  }

  const startedAt = Date.now();
  const timer = setInterval(() => {
    if (!wc || wc.isDestroyed()) {
      stopZoomAnim(wc);
      return;
    }
    const t = Math.min(1, (Date.now() - startedAt) / ZOOM_ANIM_MS);
    const eased = 1 - Math.pow(1 - t, 3);
    const next = t < 1 ? from + (target - from) * eased : target;
    setFactorNow(wc, next);
    if (t >= 1) stopZoomAnim(wc);
  }, ZOOM_FRAME_MS);

  activeAnimTimers.set(wc, timer);
}

function applyUiZoom(percent, opts = {}) {
  const p = UI_ZOOM_LEVELS.includes(percent) ? percent : 100;
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    applyUiZoomToWebContents(state.mainWindow.webContents, p, opts);
  }
  if (state.playerWindowRef && !state.playerWindowRef.isDestroyed()) {
    applyUiZoomToWebContents(state.playerWindowRef.webContents, p, opts);
  }
  if (state.upscaleToolWindow && !state.upscaleToolWindow.isDestroyed()) {
    applyUiZoomToWebContents(state.upscaleToolWindow.webContents, p, opts);
  }
}

function stepUiZoomLevel(current, direction) {
  const nearest = UI_ZOOM_LEVELS.reduce((best, lvl) =>
    Math.abs(lvl - current) < Math.abs(best - current) ? lvl : best,
  UI_ZOOM_LEVELS[0]);
  const idx = UI_ZOOM_LEVELS.indexOf(nearest);
  const nextIdx = Math.max(0, Math.min(UI_ZOOM_LEVELS.length - 1, idx + direction));
  return UI_ZOOM_LEVELS[nextIdx];
}

module.exports = { applyUiZoomToWebContents, applyUiZoom, stepUiZoomLevel };
