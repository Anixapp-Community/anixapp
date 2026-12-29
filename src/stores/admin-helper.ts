import { writable, get } from 'svelte/store';
import { isMac as nativeIsMac } from '../utils/platform';
import type { UpdateInfo } from '../services/update-checker';
import type { AppUpdateProgress } from '../types/electron';

export type PlatformPreviewMode = 'auto' | 'win' | 'mac';

export type TestUpdatePhase = 'off' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';

export interface TestUpdateState {
  phase: TestUpdatePhase;
  version: string;
  percent: number;
  notes: string;
}

const DEFAULT_TEST_VERSION = '9.9.9-test';
const DEFAULT_TEST_NOTES = 'Тестовое обновление из панели админа (Ctrl+/) для проверки интерфейса загрузки и установки.';

const initialTestUpdate: TestUpdateState = {
  phase: 'off',
  version: DEFAULT_TEST_VERSION,
  percent: 0,
  notes: DEFAULT_TEST_NOTES,
};

export const platformPreview = writable<PlatformPreviewMode>('auto');
export const fullscreenPreview = writable<boolean>(false);
export const testUpdateState = writable<TestUpdateState>(initialTestUpdate);

let downloadTimer: number | null = null;

function stopDownloadTimer() {
  if (downloadTimer !== null) {
    window.clearInterval(downloadTimer);
    downloadTimer = null;
  }
}

/** Применяет предпросмотр ОС (Windows / macOS) и fullscreen к DOM. */
export function applyPlatformPreviewDom(
  mode: PlatformPreviewMode = get(platformPreview),
  fullscreen: boolean = get(fullscreenPreview),
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;

  const effectiveMac = mode === 'mac' || (mode === 'auto' && nativeIsMac);
  const simulatedMac = mode === 'mac' && !nativeIsMac;
  const simulatedWin = mode === 'win' && nativeIsMac;

  root.classList.toggle('platform-darwin', effectiveMac);
  root.classList.toggle('platform-preview-mac', simulatedMac);
  root.classList.toggle('platform-preview-win', simulatedWin);
  body?.classList.toggle('platform-mac', effectiveMac);
  body?.classList.toggle('platform-darwin', effectiveMac);

  if (effectiveMac) {
    if (!root.style.getPropertyValue('--traffic-lights-inset')) {
      root.style.setProperty('--traffic-lights-inset', '98px');
    }
  } else if (mode === 'win') {
    root.style.removeProperty('--traffic-lights-inset');
  }

  // Только при активном превью управляем window-fullscreen, чтобы не перетереть реальный fullscreen Electron
  if (mode !== 'auto' || fullscreen) {
    root.classList.toggle('window-fullscreen', fullscreen);
    body?.classList.toggle('window-fullscreen', fullscreen);
  } else {
    root.classList.remove('window-fullscreen');
    body?.classList.remove('window-fullscreen');
  }
}

export function setPlatformPreview(mode: PlatformPreviewMode) {
  platformPreview.set(mode);
  if (mode === 'auto') {
    fullscreenPreview.set(false);
    applyPlatformPreviewDom('auto', false);
  } else {
    applyPlatformPreviewDom(mode, get(fullscreenPreview));
  }
}

export function setFullscreenPreview(on: boolean) {
  fullscreenPreview.set(on);
  applyPlatformPreviewDom(get(platformPreview), on);
}

export function resetPlatformPreview() {
  platformPreview.set('auto');
  fullscreenPreview.set(false);
  applyPlatformPreviewDom('auto', false);
}

/** Возвращает UpdateInfo для тестового обновления, если оно включено. */
export function toTestUpdateInfo(state: TestUpdateState): UpdateInfo | null {
  if (state.phase === 'off') return null;
  return {
    version: state.version,
    url: 'https://example.com/anixapp-test-update',
    body: state.notes,
  };
}

function dispatchUpdateProgress(detail: AppUpdateProgress) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AppUpdateProgress>('app-update-progress', { detail }));
}

export function showTestUpdate(version: string = DEFAULT_TEST_VERSION) {
  stopDownloadTimer();
  const next: TestUpdateState = {
    phase: 'available',
    version: version.trim() || DEFAULT_TEST_VERSION,
    percent: 0,
    notes: DEFAULT_TEST_NOTES,
  };
  testUpdateState.set(next);
}

export function setTestUpdatePhase(phase: TestUpdatePhase, percent?: number) {
  stopDownloadTimer();
  if (phase === 'off') {
    testUpdateState.set({ ...initialTestUpdate });
    return;
  }
  const prev = get(testUpdateState);
  const pct = percent ?? (phase === 'ready' || phase === 'installing' ? 100 : phase === 'downloading' ? 42 : 0);
  const next: TestUpdateState = {
    ...prev,
    phase,
    version: prev.version || DEFAULT_TEST_VERSION,
    percent: pct,
  };
  testUpdateState.set(next);

  const total = 68_400_000;
  const received = Math.round((total * pct) / 100);
  if (phase === 'downloading') {
    dispatchUpdateProgress({ state: 'downloading', received, total, percent: pct, targetVersion: next.version });
  } else if (phase === 'ready') {
    dispatchUpdateProgress({ state: 'ready', received: total, total, percent: 100, targetVersion: next.version });
  } else if (phase === 'installing') {
    dispatchUpdateProgress({ state: 'installing', received: total, total, percent: 100, targetVersion: next.version });
  } else if (phase === 'error') {
    dispatchUpdateProgress({
      state: 'error',
      received,
      total,
      percent: pct,
      errorMessage: 'Тестовая ошибка загрузки',
      targetVersion: next.version,
    });
  }
}

export function simulateTestUpdateDownload() {
  stopDownloadTimer();
  const prev = get(testUpdateState);
  const version = prev.version || DEFAULT_TEST_VERSION;
  let pct = 0;
  const total = 68_400_000;

  testUpdateState.set({
    phase: 'downloading',
    version,
    percent: 0,
    notes: DEFAULT_TEST_NOTES,
  });
  dispatchUpdateProgress({ state: 'downloading', received: 0, total, percent: 0 });

  downloadTimer = window.setInterval(() => {
    pct = Math.min(100, pct + Math.floor(6 + Math.random() * 11));
    const received = Math.round((total * pct) / 100);
    if (pct >= 100) {
      stopDownloadTimer();
      testUpdateState.set({
        phase: 'ready',
        version,
        percent: 100,
        notes: DEFAULT_TEST_NOTES,
      });
      dispatchUpdateProgress({ state: 'ready', received: total, total, percent: 100 });
    } else {
      testUpdateState.set({
        phase: 'downloading',
        version,
        percent: pct,
        notes: DEFAULT_TEST_NOTES,
      });
      dispatchUpdateProgress({ state: 'downloading', received, total, percent: pct });
    }
  }, 180);
}

export function clearTestUpdate() {
  stopDownloadTimer();
  testUpdateState.set({ ...initialTestUpdate });
}
