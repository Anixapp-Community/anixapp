import { isTvMode } from './tv';

/** A browser can have the Capacitor JS shim, but only mobile Android has this native plugin. */
export function hasAndroidDownloads(): boolean {
  if (typeof window === 'undefined' || isTvMode()) return false;
  const cap = (window as { Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: { AnixPlayer?: { download?: unknown } };
  } }).Capacitor;
  return cap?.isNativePlatform?.() === true && (!cap.getPlatform || cap.getPlatform() === 'android')
    && typeof cap.Plugins?.AnixPlayer?.download === 'function';
}

/** Check capabilities, not viewport width. TV builds must never expose the PC queue. */
export function canDownloadTitles(): boolean {
  if (typeof window === 'undefined' || isTvMode()) return false;
  return typeof window.electron?.queueEpisodeDownloads === 'function' || hasAndroidDownloads();
}
