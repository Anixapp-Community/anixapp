import type { AnixApi } from '../types/api';
import { createCustomSources, isCustomSourceId, supportsSourceWebPlayer } from '../../electron/lib/custom-sources.mjs';
import { getAnixbackOrigin } from '../services/anixback-endpoint';
import { directMediaUrl, isDirectCorsMedia } from '../../electron/lib/direct-media.mjs';
import { isAllohaEmbed, isSourceHost, providerMediaHeaders } from '../services/stream-resolve';
import { authedSourceFetch, buildAnixAppProxyMediaUrl, detectProxyPlatform, getAnixAppProxyHeaders, isAnixAppProxySourcesEnabled } from '../services/anixapp-proxy';

// A Request object must follow exactly the same policy as fetch(url, init). Never copy
// the ambient browser credentials, Anixart token or app session to a provider.
async function providerData(input: RequestInfo | URL, init: RequestInit | undefined, proxy: boolean) {
  const request = input instanceof Request ? input : undefined;
  const target = request?.url ?? String(input);
  const url = new URL(target);
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  if (url.protocol !== 'https:' || url.port || directMediaUrl(target) !== url.href || !isSourceHost(url.hostname)
    || !['GET', 'HEAD', 'POST'].includes(method)) {
    throw new Error('invalid_provider_request');
  }
  const deadline = AbortSignal.timeout(10_000);
  const cancel = init?.signal ?? request?.signal;
  const signal = cancel && typeof AbortSignal.any === 'function' ? AbortSignal.any([cancel, deadline]) : cancel ?? deadline;
  const headers: Record<string, string> = {};
  const original = new Headers(init?.headers ?? request?.headers);
  for (const key of ['Accept', 'Accept-Language', 'Site-Id', 'Origin', 'Referer', 'User-Agent', 'X-Requested-With', 'Content-Type']) {
    const value = original.get(key);
    if (value) headers[key] = value;
  }
  const rawBody = init?.body ?? (request?.body && method === 'POST' ? await request.clone().text() : undefined);
  if (rawBody instanceof URLSearchParams) headers['Content-Type'] ??= 'application/x-www-form-urlencoded';
  if (rawBody != null && typeof rawBody !== 'string' && !(rawBody instanceof URLSearchParams)) throw new Error('invalid_provider_body');
  const body = method === 'POST' ? rawBody?.toString() : undefined;
  if (!proxy) {
    return fetch(url.href, { method, headers, body, signal, redirect: init?.redirect ?? request?.redirect ?? 'error', credentials: 'omit' });
  }
  // Use the viewer's selected route from the first metadata request. Direct first can
  // bind a signed stream to an IP other than the one the player will actually use.
  return authedSourceFetch('/anixapp-proxy/fetch', {
    redirect: 'error', method: 'POST', credentials: 'omit', signal,
    headers: { ...getAnixAppProxyHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url.href, method, headers, body }),
  });
}

export const fetchProviderData: typeof fetch = (input, init) => providerData(input, init, isAnixAppProxySourcesEnabled());

/** CustomSources only uses this hook for a manifest or short Range availability check.
 * It is never the download transport. Do not lose Vost HD just because a browser requires CORS. */
async function probeMedia(input: RequestInfo | URL, init: RequestInit | undefined, proxy: boolean) {
  const url = directMediaUrl(input instanceof Request ? input.url : String(input));
  if (!url) throw new Error('invalid_media_url');
  const target = !proxy || isDirectCorsMedia(url) || /\.mpd(?:[?#]|$)/i.test(url)
    ? url : await buildAnixAppProxyMediaUrl(url, providerMediaHeaders(url).Referer);
  const range = new Headers(init?.headers).get('Range');
  return fetch(target, { headers: range ? { Range: range } : {}, credentials: 'omit', redirect: 'error', signal: init?.signal });
}

// Keep direct discovery and probes physically separate from the playback cache: signed
// URLs may be IP-bound and a concurrent viewer must not change the download transport.
const directFetch: typeof fetch = (input, init) => providerData(input, init, false);
const downloadCatalog = createCustomSources({
  fetcher: directFetch, fetchProvider: directFetch, fetchMedia: (input, init) => probeMedia(input, init, false),
});
type EpisodeResponse = Awaited<ReturnType<AnixApi['release']['getEpisode']>>;

/** Android downloads can reuse public catalog metadata but not the playback bridge's
 * provider fallback. Official release calls are independent of the media proxy. */
export async function getDownloadEpisode(releaseId: number, sourceId: number, position: number): Promise<EpisodeResponse> {
  if (detectProxyPlatform() !== 'mobile') return {};
  const release = window.anixApi?.release;
  if (!release || ![releaseId, sourceId, position].every(Number.isSafeInteger) || releaseId < 1 || sourceId < 1 || position < 0) return {};
  if (!isCustomSourceId(sourceId)) return release.getEpisode(releaseId, sourceId, position);
  const base = getAnixbackOrigin();
  try {
    const response = await fetch(`${base}/api/releases/${releaseId}/sources/${sourceId}/episode/${position}?preferEmbed=0`, {
      headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401 || response.status === 403) return {};
    if (response.ok) {
      const data = await response.json() as EpisodeResponse & { code?: number };
      if (base !== getAnixbackOrigin()) return {};
      if (data.code === 0 && directMediaUrl(data.episode?.url)) return data;
    }
  } catch { /* Missing metadata: direct-only lookup on this device. */ }
  const item = await downloadCatalog.getEpisode({
    info: (id, extended) => release.info(id, extended),
    getDubbers: id => release.getDubbers(id, true),
    getDubberSources: (id, dub) => release.getDubberSources(id, dub, true),
    getEpisodes: (...args) => release.getEpisodes(...args),
    getEpisode: (...args) => release.getEpisode(...args),
  }, releaseId, sourceId, position) as EpisodeResponse;
  return directMediaUrl(item?.episode?.url) ? item : {};
}

const catalog = createCustomSources({
  fetcher: fetchProviderData, fetchProvider: fetchProviderData,
  fetchMedia: (input, init) => probeMedia(input, init, isAnixAppProxySourcesEnabled()),
});
export const customSources: typeof catalog = {
  ...catalog,
  async getEpisode(release, id, source, position, preferEmbed) {
    const result = await catalog.getEpisode(release, id, source, position, preferEmbed) as { episode?: { url?: string } };
    if (result?.episode || preferEmbed || !isCustomSourceId(source) || !supportsSourceWebPlayer(source)) return result;
    // Alloha requires the original JS player on Web/TV. Electron has its own native resolver.
    const fallback = await catalog.getEpisode(release, id, source, position, true) as { episode?: { url?: string } };
    return fallback?.episode?.url && isAllohaEmbed(fallback.episode.url) ? fallback : result;
  },
};
