/**
 * TV-режим AnixApp (Android TV, Smart TV браузеры, electron:dev-tv и ТВ-окно в `npm run dev:all`).
 *
 * Логическое разрешение TV-интерфейса зафиксировано на 1280×720 (16:9):
 * на любом экране (720p, 1080p, 4K, маленькое окно в dev:all) UI масштабируется
 * пропорционально и выглядит одинаково.
 */
import { toCdnProxyUrl } from '../utils/posterUrl';

export const TV_DESIGN_WIDTH = 1280;
export const TV_DESIGN_HEIGHT = 720;

const TV_UA_RE = /Android.*TV|BRAVIA|AFT[A-Z0-9]|SmartTV|Tizen|Web0S|GoogleTV|MIBOX|SHIELD|AppleTV|NetCast/i;

function detectTvEnvironment(): boolean {
  if (import.meta.env?.VITE_TV_MODE === '1') return true;
  if (typeof window === 'undefined') return false;
  const el = window.electron;
  if (el?.isTv === true || el?.devWindow === 'tv') return true;
  if (window.location.hostname === 'tv.anixapp.com') return true;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '1' || params.get('mode') === 'tv') return true;
  } catch {
    /* ignore */
  }
  if (typeof (window as unknown as { AnixTvLan?: unknown }).AnixTvLan !== 'undefined') return true;
  if (typeof navigator !== 'undefined' && TV_UA_RE.test(navigator.userAgent || '')) return true;
  return false;
}

let cachedTvBuild: boolean | null = null;

export function isTvBuild(): boolean {
  if (cachedTvBuild === null) {
    cachedTvBuild = detectTvEnvironment();
  }
  return cachedTvBuild;
}

export function isBigPictureMode(): boolean {
  return isTvBuild();
}

export function isTvMode(): boolean {
  return isTvBuild();
}

// Explicit 'smooth' overrides the CSS scroll-behavior on the element.
export function uiScrollBehavior(): ScrollBehavior {
  const reduced = typeof document !== 'undefined' && document.documentElement.dataset.uiMotion === '0';
  return isTvMode() || reduced ? 'auto' : 'smooth';
}

let currentWebTvZoom = 1;

export function getTvUiScale(): number {
  if (!isTvMode() || typeof window === 'undefined') return 1;
  if (window.electron?.isTv && typeof window.electron.getZoomFactor === 'function') {
    const z = window.electron.getZoomFactor();
    return Number.isFinite(z) && z > 0 ? z : 1;
  }
  return currentWebTvZoom;
}

/**
 * Текущий CSS `zoom` на `<html>` (используется на веб-TV и Android TV WebView; в Electron = 1).
 * Нужен для перевода координат `getBoundingClientRect()` / `window.innerWidth` в CSS-пиксели `style.width` / `position: fixed`.
 */
export function getCssZoom(): number {
  if (typeof document === 'undefined') return 1;
  const z = parseFloat(document.documentElement.style.zoom || '');
  return Number.isFinite(z) && z > 0 ? z : 1;
}

/**
 * Инициализирует класс `tv-mode` на `<html>` и авто-масштабирование под 1280×720.
 * В Electron масштабом управляет `webContents.setZoomFactor` в main-window.js;
 * в Android TV WebView / браузере применяется CSS `zoom` на `documentElement`.
 */
export function initTvViewportScaling(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const tv = isTvMode();
  const root = document.documentElement;
  root.classList.toggle('tv-app', tv);
  if (!tv) {
    root.style.removeProperty('--tv-scale');
    return () => {};
  }

  const isElectronTv = window.electron?.isTv === true;

  const syncScale = () => {
    if (isElectronTv) {
      const z = window.electron?.getZoomFactor?.() ?? 1;
      root.style.setProperty('--tv-scale', String(Number(z.toFixed(4))));
      return;
    }
    // В WebView / браузере window.innerWidth / innerHeight — всегда реальный размер viewport без CSS zoom.
    const baseW = window.innerWidth > 0 ? window.innerWidth : (window.visualViewport?.width ?? TV_DESIGN_WIDTH);
    const baseH = window.innerHeight > 0 ? window.innerHeight : (window.visualViewport?.height ?? TV_DESIGN_HEIGHT);
    const scale = Math.max(0.35, Math.min(4, Math.min(baseW / TV_DESIGN_WIDTH, baseH / TV_DESIGN_HEIGHT)));
    currentWebTvZoom = Number(scale.toFixed(4));
    root.style.zoom = String(currentWebTvZoom);
    root.style.setProperty('--tv-scale', String(currentWebTvZoom));
  };

  syncScale();
  let rafId = 0;
  const onResize = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      syncScale();
    });
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onResize);
    if (!isElectronTv) {
      root.style.zoom = '';
    }
  };
}

export function tvPosterThumbUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return toCdnProxyUrl(url) || undefined;
}
