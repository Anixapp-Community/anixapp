import { directMediaUrl, downloadHeaders } from '../../electron/lib/direct-media.mjs';
import { normalizeSkipMarks } from '../../electron/lib/episode-marks.mjs';
import { resolveDownloadLink } from '../services/stream-resolve';
import { canDownloadTitles, hasAndroidDownloads } from '../platform/downloads';
import { selectDownloadMedia, type DownloadMedia, type DownloadSource } from './download-quality';

export interface QueueDownloadItem extends DownloadMedia {
  filename: string;
  folder: string;
  releaseId: number;
  sourceId: number;
  dubberId: number;
  episodePosition: number;
  releaseTitle: string;
  dubberName: string;
  sourceName: string;
  skip?: {
    opening?: { start: number; end: number } | null;
    ending?: { start: number; end: number } | null;
  } | null;
}

export interface DownloadEpisode extends DownloadSource {
  position: number;
  name: string;
  url: string;
  iframe: boolean;
}

export interface DownloadContext {
  releaseId: number;
  sourceId: number;
  dubberId: number;
  releaseTitle: string;
  dubberName: string;
  sourceName: string;
}

export const QUALITY_KEY = 'anix:desktopDlQuality';
export function preferredDownloadQuality(): string {
  try { return localStorage.getItem(QUALITY_KEY) || 'auto'; } catch { return 'auto'; }
}

function safeFilePart(value: string): string {
  return value.replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '') || 'episode';
}

/** Папка: `Тайтл/Озвучка/Источник` (относительно AnixApp). */
export function buildDownloadFolder(releaseTitle: string, dubberName: string, sourceName: string): string {
  return [safeFilePart(releaseTitle), safeFilePart(dubberName || 'Озвучка'), safeFilePart(sourceName || 'Источник')].join('/');
}

export function buildEpisodeFilename(releaseTitle: string, _dubName: string, position: number, _playerName = ''): string {
  return `${safeFilePart(releaseTitle)} ${String(Math.max(0, position | 0)).padStart(2, '0')}.mp4`;
}

export const buildFlatEpisodeFilename = buildEpisodeFilename;

function sourceFallbackRank(name: string): number {
  if (/не\s*работает/i.test(name)) return 100;
  if (/kodik/i.test(name)) return 0;
  if (/sibnet/i.test(name)) return 2;
  if (/libria|анилиб/i.test(name)) return 5;
  return 3;
}

/** Fetch full episode metadata if the listing is sparse. Never use a player URL as a file fallback. */
async function resolveSource(releaseId: number, sourceId: number, position: number, signal: AbortSignal, ep?: DownloadEpisode): Promise<DownloadSource | null> {
  let item = ep;
  if (!item?.url && !item?.directUrl && !selectDownloadMedia(item ?? {})) {
    const readEpisode = hasAndroidDownloads()
      ? (await import('../native/custom-sources')).getDownloadEpisode
      : window.anixApi?.release?.getEpisode;
    const result = await readEpisode?.(releaseId, sourceId, position).catch(() => null);
    if (result?.episode) item = { ...ep, ...result.episode };
  }
  if (!item || signal.aborted) return null;
  const input = directMediaUrl(item.url);
  const link = input ? await resolveDownloadLink(input, item.iframe).catch(() => null) : null;
  const source: DownloadSource = {
    directUrl: link?.directUrl || item.directUrl,
    quality: link?.quality ?? item.quality,
    currentQuality: item.currentQuality,
    qualityMap: link?.qualityMap && Object.keys(link.qualityMap).length ? link.qualityMap : selectDownloadMedia(item)?.qualityMap,
    downloadHeaders: { ...downloadHeaders(link?.downloadHeaders), ...downloadHeaders(item.downloadHeaders) },
    skip: normalizeSkipMarks(link?.skip, item.skip),
  };
  return selectDownloadMedia(source) ? source : null;
}

interface ResolveOptions {
  releaseId: number; sourceId: number; dubberId: number; position: number; episode?: DownloadEpisode;
  allowSibling?: boolean; signal?: AbortSignal;
}
export interface ResolvedSource { source: DownloadSource; sourceId: number; sourceName?: string }

/** A hung legacy bridge must not hold up the rest of the user's selection. */
export async function resolveDownloadWithSiblingFallback(opts: ResolveOptions): Promise<ResolvedSource | null> {
  if (!canDownloadTitles() || opts.signal?.aborted) return null;
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  const timer = setTimeout(abort, 45_000);
  opts.signal?.addEventListener('abort', abort, { once: true });
  try {
    return await Promise.race([
      resolveCandidate(opts, ctrl.signal),
      new Promise<null>(resolve => ctrl.signal.addEventListener('abort', () => resolve(null), { once: true })),
    ]);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', abort);
  }
}

/** A sibling may have a completely different set of heights and provider headers. */
async function resolveCandidate(opts: ResolveOptions, signal: AbortSignal): Promise<ResolvedSource | null> {
  const { releaseId, sourceId, dubberId, position } = opts;
  const primary = await resolveSource(releaseId, sourceId, position, signal, opts.episode);
  if (signal.aborted) return null;
  if (primary) return { source: primary, sourceId };
  if (opts.allowSibling === false || !Number.isFinite(dubberId)) return null;
  // Native playback's broad source lookup may fetch metadata through the viewer's proxy.
  const res = await window.anixApi?.release?.getDubberSources?.(releaseId, dubberId, hasAndroidDownloads() || undefined);
  const sources = [...(res?.sources ?? [])].sort((a, b) => sourceFallbackRank(a.name) - sourceFallbackRank(b.name));
  for (const candidate of sources) {
    if (signal.aborted) return null;
    const id = Number(candidate.id);
    if (!Number.isFinite(id) || id === sourceId || sourceFallbackRank(candidate.name) >= 100) continue;
    const source = await resolveSource(releaseId, id, position, signal).catch(() => null);
    if (source) return { source, sourceId: id, sourceName: candidate.name || 'Источник' };
  }
  return null;
}

export function buildQueueItem(context: DownloadContext, position: number, resolved: ResolvedSource, quality: string): QueueDownloadItem | null {
  const media = selectDownloadMedia(resolved.source, quality);
  if (!media) return null;
  const sourceName = resolved.sourceName || context.sourceName;
  return {
    ...context, ...media,
    filename: buildEpisodeFilename(context.releaseTitle, context.dubberName, position, sourceName),
    folder: buildDownloadFolder(context.releaseTitle, context.dubberName, sourceName),
    sourceId: resolved.sourceId, sourceName, episodePosition: position,
    skip: normalizeSkipMarks(resolved.source.skip),
  };
}

export async function resolveQueueItem(context: DownloadContext, episode: DownloadEpisode, quality = 'auto'): Promise<QueueDownloadItem | null> {
  const resolved = await resolveDownloadWithSiblingFallback({ ...context, episode, position: episode.position });
  return resolved ? buildQueueItem(context, episode.position, resolved, quality) : null;
}

export async function queueDesktopItems(items: QueueDownloadItem[]): Promise<number> {
  if (!items.length || !canDownloadTitles() || !window.electron?.queueEpisodeDownloads) return 0;
  const result = await window.electron.queueEpisodeDownloads({ items });
  if (!result?.ok || !Array.isArray(result.items)) throw new Error('Не удалось создать очередь');
  return result.items.length;
}

export async function queueMissingEpisodes(opts: DownloadContext & { existingPositions: number[]; qualityKey?: string }): Promise<number> {
  if (!canDownloadTitles() || !window.electron?.queueEpisodeDownloads) return 0;
  const { existingPositions, qualityKey = preferredDownloadQuality(), ...context } = opts;
  const res = await window.anixApi?.release?.getEpisodes?.(opts.releaseId, opts.dubberId, opts.sourceId);
  const have = new Set(existingPositions);
  const items: QueueDownloadItem[] = [];
  for (const ep of res?.episodes ?? []) {
    if (have.has(ep.position)) continue;
    const item = await resolveQueueItem(context, ep, qualityKey).catch(() => null);
    if (item) items.push(item);
  }
  return queueDesktopItems(items);
}
