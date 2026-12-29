import { derived, get, writable } from 'svelte/store';
import { downloadApk, hasNativeUpdater, installApk } from '../native/anix-updater';
import {
  getInstalledAppVersion, getUpdateChannel, listChannelReleases, newestUpdate,
  type AppReleaseInfo, type UpdateChannel,
} from '../services/update-checker';
import type { AppUpdateProgress } from '../types/electron';
import { showToast } from './toast';

const CHECK_INTERVAL = 15 * 60_000;
const RESUME_INTERVAL = 60_000;

interface Catalog {
  channel: UpdateChannel;
  currentVersion: string;
  releases: AppReleaseInfo[];
  checking: boolean;
  failed: boolean;
}

interface Transfer {
  release: AppReleaseInfo;
  progress: AppUpdateProgress;
  apkPath?: string;
}

function emptyCatalog(channel: UpdateChannel): Catalog {
  return { channel, currentVersion: '', releases: [], checking: false, failed: false };
}

export const updateCatalog = writable(emptyCatalog(getUpdateChannel()));
export const updateTransfer = writable<Transfer | null>(null);
export const availableUpdate = derived(updateCatalog, ({ releases }) => newestUpdate(releases));

export function canUpdateApp(): boolean {
  return typeof window !== 'undefined' && (!!window.electron?.listAppReleases || hasNativeUpdater());
}

let inFlight: Promise<void> | null = null;
let lastCheck: number | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;

function scheduleCheck() {
  clearTimeout(timer);
  if (!running || document.hidden) return;
  const interval = get(updateCatalog).failed ? RESUME_INTERVAL : CHECK_INTERVAL;
  timer = setTimeout(() => void checkAppUpdates(), interval);
}

/** One catalog per app window. Do not lose a confirmed update on a transient network failure. */
export function checkAppUpdates(force = false): Promise<void> {
  if (!canUpdateApp()) return Promise.resolve();
  if (inFlight) return inFlight;
  if (!force && (document.hidden || (lastCheck !== null && Date.now() - lastCheck < RESUME_INTERVAL))) {
    if (!timer) scheduleCheck();
    return Promise.resolve();
  }
  const { channel } = get(updateCatalog);
  updateCatalog.update(c => ({ ...c, checking: true }));
  const request = getInstalledAppVersion().then(async currentVersion => {
    if (inFlight !== request) return;
    if (!currentVersion) throw new Error('Missing installed version');
    const releases = await listChannelReleases(channel, currentVersion, { force, throwOnError: true });
    if (inFlight !== request) return;
    if (get(updateTransfer)?.progress.state === 'error') resetUpdateTransfer();
    updateCatalog.set({ channel, currentVersion, releases, checking: false, failed: false });
  }).catch(() => {
    if (inFlight === request) updateCatalog.update(c => ({ ...c, checking: false, failed: true }));
  }).finally(() => {
    if (inFlight !== request) return;
    inFlight = null;
    lastCheck = Date.now();
    scheduleCheck();
  });
  inFlight = request;
  return request;
}

function isBusy() {
  const state = get(updateTransfer)?.progress.state;
  return state === 'downloading' || state === 'installing';
}

export function resetUpdateTransfer() {
  if (!isBusy()) updateTransfer.set(null);
}

function onChannelChanged() {
  const channel = getUpdateChannel();
  if (channel === get(updateCatalog).channel) return;
  inFlight = null;
  lastCheck = null;
  updateTransfer.set(null);
  updateCatalog.set(emptyCatalog(channel));
  void checkAppUpdates();
}

function onDesktopProgress(event: Event) {
  const progress = (event as CustomEvent<AppUpdateProgress>).detail;
  const transfer = get(updateTransfer);
  if (!transfer || !progress || transfer.progress.state === 'error') return;
  if (progress.targetVersion && progress.targetVersion !== transfer.release.version) return;
  updateTransfer.set({ ...transfer, progress });
}

export function startAppUpdates(): () => void {
  if (running || !canUpdateApp()) return () => {};
  running = true;
  const resume = () => {
    if (document.hidden) {
      clearTimeout(timer);
      timer = undefined;
      return;
    }
    void checkAppUpdates();
  };
  const online = () => {
    if (get(updateCatalog).failed) lastCheck = null;
    resume();
  };
  window.addEventListener('anix:updateChannelChanged', onChannelChanged);
  window.addEventListener('focus', resume);
  window.addEventListener('pageshow', resume);
  window.addEventListener('online', online);
  document.addEventListener('visibilitychange', resume);
  document.addEventListener('resume', resume);
  if (window.electron) window.addEventListener('app-update-progress', onDesktopProgress);
  onChannelChanged();
  resume();
  return () => {
    running = false;
    inFlight = null;
    lastCheck = null;
    clearTimeout(timer);
    timer = undefined;
    window.removeEventListener('anix:updateChannelChanged', onChannelChanged);
    window.removeEventListener('focus', resume);
    window.removeEventListener('pageshow', resume);
    window.removeEventListener('online', online);
    document.removeEventListener('visibilitychange', resume);
    document.removeEventListener('resume', resume);
    window.removeEventListener('app-update-progress', onDesktopProgress);
  };
}

export function updatePercent(progress: AppUpdateProgress): number {
  const pct = progress.total > 0 ? 100 * progress.received / progress.total : progress.percent;
  return Math.max(0, Math.min(100, Math.round(pct || 0)));
}

/** Pin the chosen artifact until completion, including across route changes and later checks. */
export async function downloadUpdate(release: AppReleaseInfo, launchApk = false): Promise<void> {
  const { releases } = get(updateCatalog);
  if (isBusy() || !release.hasAsset || !release.downloadUrl || release.isCurrent) return;
  // An automatic refresh can replace the catalog while a transfer is in progress.
  // Only retry the same artifact if it is still offered in the active channel.
  const listed = releases.some(r => r.channel === release.channel && r.version === release.version
    && r.downloadUrl === release.downloadUrl && r.fileName === release.fileName && !r.isCurrent);
  if (!listed) {
    if (get(updateTransfer)?.release === release) resetUpdateTransfer();
    return;
  }
  const { version, downloadUrl, fileName } = release;
  const initial: AppUpdateProgress = { state: 'downloading', targetVersion: version, received: 0, total: 0, percent: 0 };
  updateTransfer.set({ release, progress: initial });
  try {
    if (window.electron?.startUpdateDownload) {
      await window.electron.startUpdateDownload({ version, downloadUrl, fileName });
      return; // Electron sends progress and completion asynchronously via preload.
    }
    const apkPath = await downloadApk(downloadUrl, fileName || `AnixApp-${version}.apk`, p => {
      if (get(updateTransfer)?.release === release) updateTransfer.set({ release, progress: { ...initial, ...p } });
    });
    if (get(updateTransfer)?.release !== release) return;
    if (!apkPath) throw new Error('Missing APK');
    updateTransfer.set({ release, apkPath, progress: { ...initial, state: 'ready', percent: 100 } });
    if (launchApk) await installUpdate();
  } catch (error) {
    if (get(updateTransfer)?.release !== release) return;
    const errorMessage = String(error).includes('UPDATE_BUSY')
      ? 'Предыдущая загрузка ещё идёт. Повторите попытку позже.'
      : 'Не удалось скачать обновление';
    updateTransfer.set({ release, progress: { ...initial, state: 'error', errorMessage } });
    showToast(errorMessage, 'err');
  }
}

export async function installUpdate(): Promise<void> {
  const transfer = get(updateTransfer);
  if (!transfer || (transfer.progress.state !== 'ready' && transfer.progress.state !== 'install-error')) return;
  const installing: Transfer = { ...transfer, progress: { ...transfer.progress, state: 'installing' } };
  updateTransfer.set(installing);
  try {
    if (transfer.apkPath) {
      const result = await installApk(transfer.apkPath);
      if (result?.needsPermission) showToast('Разрешите установку для AnixApp и снова нажмите «Установить»', 'info');
    } else if (window.electron?.installUpdate) {
      await window.electron.installUpdate();
    }
  } catch {
    if (get(updateTransfer) !== installing) return;
    if (transfer.apkPath) {
      // Both plugins reject when Android has evicted the cached file. A permission
      // request, on the other hand, resolves normally and must keep the APK.
      const errorMessage = 'Не удалось открыть APK. Скачайте сборку ещё раз.';
      updateTransfer.set({ release: transfer.release, progress: { ...transfer.progress, state: 'error', errorMessage } });
      showToast(errorMessage, 'err');
      return;
    }
    showToast('Не удалось запустить установщик обновления', 'err');
  }
  if (get(updateTransfer) === installing) updateTransfer.set({ ...transfer, progress: { ...transfer.progress, state: 'ready' } });
}
