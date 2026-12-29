/**
 * Загрузки на телефоне: тонкая обёртка над нативным плагином AnixPlayer (Media3 DownloadManager).
 * Метаданные тайтла лежат прямо в загрузке (БД Media3), поэтому список «Загрузки» работает без сети.
 */

import { directMediaUrl, downloadHeaders } from '../../electron/lib/direct-media.mjs';
import { hasAndroidDownloads } from '../platform/downloads';
import { downloadFormat, type DownloadFormat } from '../utils/download-quality';
import { buildQueueItem, resolveDownloadWithSiblingFallback, type QueueDownloadItem } from '../utils/download-queue-client';

export interface DownloadMeta {
  releaseId: number;
  releaseTitle: string;
  /** Исходный URL постера (для сохранения в файл). */
  poster?: string;
  /** Локальный файл постера (после savePoster). */
  posterPath?: string;
  sourceId: number;
  sourceName: string;
  dubberId: number;
  dubberName: string;
  episodePosition: number;
  episodeName?: string;
  /** Сколько серий в озвучке (для «12 из 14»). */
  episodesTotal?: number;
  quality?: string;
}

export type DownloadState =
  | 'queued' | 'downloading' | 'completed' | 'failed' | 'stopped' | 'removing' | 'restarting' | 'unknown';

export interface DownloadItem {
  /** `releaseId:sourceId:dubberId:ep|quality` */
  id: string;
  state: DownloadState;
  percent: number;
  bytes: number;
  totalBytes: number;
  title: string;
  meta?: DownloadMeta;
}

export interface StorageInfo {
  freeBytes: number;
  totalBytes: number;
  cacheBytes: number;
}

interface Plugin {
  download?: (o: Record<string, unknown>) => Promise<{ downloadId?: string; skipped?: boolean; quality?: string }>;
  downloads?: () => Promise<{ downloads: Array<Record<string, unknown>> }>;
  probeDownloadQualities?: (o: { url: string; format: DownloadFormat; downloadHeaders: Record<string, string> }) => Promise<{ qualities: number[] }>;
  setDownloadPaused?: (o: { downloadId: string; paused: boolean }) => Promise<void>;
  retryDownload?: (o: { downloadId: string }) => Promise<void>;
  removeDownload?: (o: { downloadId: string }) => Promise<void>;
  pauseDownloads?: () => Promise<void>;
  resumeDownloads?: () => Promise<void>;
  storage?: () => Promise<StorageInfo>;
  savePoster?: (o: { key: string; url: string }) => Promise<{ path: string }>;
  playOffline?: (o: Record<string, unknown>) => Promise<unknown>;
  networkState?: () => Promise<{ online?: boolean; connected?: boolean; metered?: boolean }>;
  addListener?: (name: string, cb: (e: Record<string, unknown>) => void) => Promise<{ remove: () => void }> | { remove: () => void };
}

type CapWindow = {
  Capacitor?: {
    Plugins?: { AnixPlayer?: Plugin };
    convertFileSrc?: (p: string) => string;
    isNativePlatform?: () => boolean;
  };
};

function plugin(): Plugin | undefined {
  return hasAndroidDownloads() ? (window as unknown as CapWindow).Capacitor?.Plugins?.AnixPlayer : undefined;
}

export const downloadsAvailable = hasAndroidDownloads;

export function episodeKey(releaseId: number, sourceId: number, dubberId: number, ep: number): string {
  return `${releaseId}:${sourceId}:${dubberId}:${ep}`;
}

export function groupKey(releaseId: number, sourceId: number, dubberId: number): string {
  return `${releaseId}:${sourceId}:${dubberId}`;
}

/** Файл постера → URL, который можно показать в WebView. */
export function posterSrc(meta: Pick<DownloadMeta, 'posterPath' | 'poster'> | undefined): string {
  if (!meta) return '';
  const cap = (window as unknown as CapWindow).Capacitor;
  if (meta.posterPath && cap?.convertFileSrc) return cap.convertFileSrc(meta.posterPath);
  return meta.poster ?? '';
}

function toItem(raw: Record<string, unknown>): DownloadItem {
  return {
    id: String(raw.id ?? ''),
    state: (raw.state as DownloadState) ?? 'unknown',
    percent: raw.state === 'completed' ? 100 : Math.min(100, Math.max(0, Number(raw.percent) || 0)),
    bytes: Math.max(0, Number(raw.bytes) || 0),
    totalBytes: Math.max(0, Number(raw.totalBytes) || 0),
    title: String(raw.title ?? ''),
    meta: raw.meta && typeof raw.meta === 'object' ? (raw.meta as DownloadMeta) : undefined,
  };
}

export async function listDownloads(): Promise<DownloadItem[]> {
  const res = await plugin()?.downloads?.();
  return (res?.downloads ?? []).map(toItem);
}

export async function probeNativeQualities(input: { url: string; headers: Record<string, string> }) {
  const url = directMediaUrl(input.url);
  const p = plugin();
  if (!url || !p?.probeDownloadQualities) return { qualities: [] };
  return p.probeDownloadQualities({ url, format: downloadFormat(url), downloadHeaders: downloadHeaders(input.headers) });
}

/** Never include signed URLs, alternate renditions or provider headers in display metadata. */
export function queueNativeItem(item: QueueDownloadItem, episodeName?: string, episodesTotal?: number, retryId?: string) {
  const { releaseId, releaseTitle, sourceId, sourceName, dubberId, dubberName, episodePosition } = item;
  const selected = Object.entries(item.qualityMap).find(([key, url]) => key !== 'auto' && url === item.url)?.[0];
  return queueEpisode({ releaseId, releaseTitle, sourceId, sourceName, dubberId, dubberName,
    episodePosition, episodeName, episodesTotal }, item.url, item.qualityKey, item.headers, item.format, selected, retryId);
}

export async function queueEpisode(meta: DownloadMeta, embedUrl: string, quality?: string, headers?: Record<string, string>,
  format?: DownloadFormat, selectedQuality?: string, retryId?: string): Promise<{ skipped: boolean }> {
  const p = plugin();
  if (!p?.download) throw new Error('Загрузки доступны только в приложении');
  const direct = directMediaUrl(embedUrl);
  if (!direct) throw new Error('Для загрузки нужна прямая ссылка');
  const res = await p.download({
    id: episodeKey(meta.releaseId, meta.sourceId, meta.dubberId, meta.episodePosition),
    embedUrl: direct,
    downloadHeaders: downloadHeaders(headers),
    quality: quality || 'auto',
    selectedQuality, retryId,
    format: format ?? downloadFormat(direct),
    resolved: !!format,
    title: meta.episodeName || `${meta.episodePosition} серия`,
    meta,
  });
  return { skipped: !!res?.skipped };
}

export async function setDownloadPaused(downloadId: string, paused: boolean): Promise<void> {
  const p = plugin();
  if (!p?.setDownloadPaused) throw new Error('Обновите приложение для управления загрузками');
  await p.setDownloadPaused({ downloadId, paused });
}

/** Try a fresh link for expired CDN signatures. Old downloads can still retry their saved request. */
export async function retryDownload(item: DownloadItem): Promise<void> {
  const meta = item.meta;
  if (meta?.releaseId != null && meta.sourceId != null && meta.episodePosition != null) {
    const resolved = await resolveDownloadWithSiblingFallback({ ...meta, position: meta.episodePosition, allowSibling: false }).catch(() => null);
    const fresh = resolved && buildQueueItem(meta, meta.episodePosition, resolved, meta.quality || 'auto');
    if (fresh) {
      await queueNativeItem(fresh, meta.episodeName, meta.episodesTotal, item.id);
      return;
    }
  }
  const p = plugin();
  if (!p?.retryDownload) throw new Error('Не удалось обновить ссылку');
  await p.retryDownload({ downloadId: item.id });
}

export async function removeDownload(downloadId: string): Promise<void> {
  const p = plugin();
  if (!p?.removeDownload) throw new Error('Загрузки недоступны');
  await p.removeDownload({ downloadId });
}

export async function pauseAll(): Promise<void> { await plugin()?.pauseDownloads?.(); }
export async function resumeAll(): Promise<void> { await plugin()?.resumeDownloads?.(); }

export async function storageInfo(): Promise<StorageInfo | null> {
  try { return (await plugin()?.storage?.()) ?? null; } catch { return null; }
}

/** Скачивает постер в файл приложения; на ошибке возвращает undefined (покажем онлайн-URL). */
export async function savePoster(releaseId: number, url: string): Promise<string | undefined> {
  try {
    const res = await plugin()?.savePoster?.({ key: `r${releaseId}`, url });
    return res?.path;
  } catch { return undefined; }
}

export interface OfflineEpisode {
  downloadId: string;
  id: string;
  name: string;
}

/** Нативный плеер по скачанным сериям (без сети). */
export async function playOffline(title: string, items: OfflineEpisode[], startDownloadId?: string, startPositionMs = 0): Promise<void> {
  const p = plugin();
  if (!p?.playOffline) throw new Error('Офлайн-плеер доступен только в приложении');
  await p.playOffline({ title, items, startDownloadId, startPositionMs });
}

export async function onDownloadEvent(cb: () => void): Promise<() => void> {
  const p = plugin();
  if (!p?.addListener) return () => {};
  try {
    const h = await p.addListener('downloadState', cb);
    return () => { try { h.remove(); } catch { /* ignore */ } };
  } catch { return () => {}; }
}
