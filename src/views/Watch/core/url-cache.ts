import { getWatchParams } from '../../../router';
import { get } from 'svelte/store';
import { getAnixbackDirectOrigin } from '../../../services/anixback-endpoint';
import { sessionGeneration } from '../../../services/app-session';
import { isAuthenticated } from '../../../stores/auth';
import { isWatchAuthRequired, isAnixAppProxySourcesEnabled } from '../../../services/anixapp-proxy';
import { resolveEpisodeUrlWithRetry } from '../_utils';

export type ResolvedEpisodeMedia = Awaited<ReturnType<typeof resolveEpisodeUrlWithRetry>>;

const TTL_MS = 4 * 60 * 1000;
const TTL_SIGNED_MS = 90 * 1000;
const cache = new Map<string, { result: ResolvedEpisodeMedia; expires: number }>();
const inflight = new Map<string, Promise<ResolvedEpisodeMedia>>();

function cacheKey(embedUrl: string, iframe: boolean, sourceWebPlayer: boolean): string {
  const raw = embedUrl.startsWith('//') ? `https:${embedUrl}` : embedUrl;
  return `${getAnixbackDirectOrigin()}|${sessionGeneration()}|${raw}|proxy:${Number(isAnixAppProxySourcesEnabled())}|iframe:${iframe ? 1 : 0}|sourceWeb:${sourceWebPlayer ? 1 : 0}`;
}

function isSourceWebPlayer(): boolean {
  return typeof window !== 'undefined' && getWatchParams().get('webplayer') === '1';
}

function ttlForKey(key: string): number {
  if (/vk\.com|vkvideo|ok\.ru|odnoklassniki/i.test(key)) return TTL_SIGNED_MS;
  return TTL_MS;
}

function isUsable(result: ResolvedEpisodeMedia): boolean {
  if (!result.playUrl) return false;
  if (isSourceWebPlayer()) return !result.useVideo;
  return !!result.useVideo;
}

export function peekQualityMap(embedUrl: string): Record<string, string> | null {
  if (isWatchAuthRequired() && !get(isAuthenticated)) return null;
  const hit = cache.get(cacheKey(embedUrl, false, isSourceWebPlayer()));
  if (!hit || hit.expires <= Date.now()) return null;
  return hit.result.qualityMap;
}

export async function resolveEpisodeUrlCached(
  embedUrl: string,
  iframe: boolean,
  maxAttempts = 4,
  mediaHeaders?: { Referer?: string; Cookie?: string },
): Promise<ResolvedEpisodeMedia> {
  if (isWatchAuthRequired() && !get(isAuthenticated)) throw new Error('watch_auth_required');
  // Signed tickets bind the header context; do not keep private headers in keys
  // or reuse a generic prefetch for an episode with a provider-supplied Referer.
  if (mediaHeaders?.Referer || mediaHeaders?.Cookie) {
    return resolveEpisodeUrlWithRetry(embedUrl, iframe, maxAttempts, mediaHeaders);
  }
  const sourceWebPlayer = isSourceWebPlayer();
  const key = cacheKey(embedUrl, iframe, sourceWebPlayer);
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now() && isUsable(hit.result)) return hit.result;

  const pending = inflight.get(key);
  if (pending) return pending;

  const task = resolveEpisodeUrlWithRetry(embedUrl, iframe, maxAttempts)
    .then((result) => {
      if (inflight.get(key) === task && isUsable(result)) {
        cache.set(key, { result, expires: Date.now() + ttlForKey(key) });
      }
      return result;
    })
    .finally(() => {
      if (inflight.get(key) === task) inflight.delete(key);
    });

  inflight.set(key, task);
  return task;
}

/** Фоновый прогрев кэша — ошибки глотаем. */
export function prefetchEpisodeUrl(embedUrl: string, iframe: boolean): void {
  if (!embedUrl) return;
  void resolveEpisodeUrlCached(embedUrl, iframe).catch(() => {});
}

export function invalidateEpisodeUrlCache(embedUrl?: string): void {
  if (!embedUrl) {
    cache.clear();
    inflight.clear();
    return;
  }
  for (const iframe of [true, false]) {
    const key = cacheKey(embedUrl, iframe, isSourceWebPlayer());
    cache.delete(key);
    inflight.delete(key);
  }
}

/** Удалить просроченные записи (и ограничить размер кеша при долгом просмотре на ТВ). */
export function pruneEpisodeUrlCache(maxEntries = 16): void {
  const now = Date.now();
  for (const [k, v] of cache) {
    if (v.expires <= now) cache.delete(k);
  }
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
