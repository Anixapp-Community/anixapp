/**
 * Resolve embed → direct playable URL via AnixBack.
 * Used by web/TV bridges; falls back to local kodik-direct when offline.
 */
import { episodeMarks } from '../../electron/lib/episode-marks.mjs';
import { directDownloadUrl, directMediaUrl, downloadHeaders, isDirectCorsMedia } from '../../electron/lib/direct-media.mjs';
import { getSourceHeaders, matchesSourceHost } from '../../electron/lib/source-domains.mjs';
import { currentRendition, qualityChoices, qualityKey } from '../views/Watch/core/quality';
import { getAnixbackOrigin } from './anixback-endpoint';
import { sessionGeneration } from './app-session';
import { authedSourceFetch, detectProxyPlatform, getAnixAppProxyHeaders, isAnixAppProxySourcesEnabled } from './anixapp-proxy';

const RESOLVE_TIMEOUT_MS = 28_000;

export type DirectVideoResult = {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip?: unknown;
  error?: string | null;
};

/** Decide from the URL path, never a nested signed query parameter. */
export function isReadyMediaFile(value: string): boolean {
  try {
    const url = new URL(value);
    return /\.(?:m3u8|mp4|mpd|mkv|webm|mov|m4v)$/i.test(url.pathname) || url.hash === '#dash.mpd'
      || (/(?:^|\.)sibnet\.ru$/i.test(url.hostname) && url.pathname === '/shell.php' && !!url.searchParams.get('video_pid'));
  } catch { return false; }
}

export function isAllohaEmbed(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === 'https://alloha.yani.tv' && !url.username && !url.password && !isReadyMediaFile(value);
  } catch { return false; }
}

const sourceIds = ['aksor', 'alloha', 'animevost', 'aniboom', 'animego', 'dreamcast', 'sameband', 'shiza',
  'animaunt', 'anistar', 'anidub', 'animejoy', 'telegram', 'sovetromantica', 'kodik', 'studiomir', 'yummy', 'cvh', 'animelib'];

export function isSourceHost(host: string) {
  if (/(?:^|\.)ya-[a-z0-9-]+\.site$/i.test(host)) return /(?:^|\.)ya-(?:low1|ligh123)\.site$/i.test(host);
  return sourceIds.some(id => matchesSourceHost(host, id)) || ['api.animetop.info', 'api.cdnlibs.org', 'api.imglib.info', 'shikimori.io'].includes(host);
}

/** A raw signed media URL is not the player Referer. Keep media defaults compatible
 * with AnixBack even when the episode had no extra headers (custom providers). */
export function providerMediaHeaders(value: string): Record<string, string> {
  const url = directMediaUrl(value);
  if (!url) return {};
  const host = new URL(url).hostname;
  const ref = /(?:^|\.)(?:secvideo1|csst|sstrge)\.online$/i.test(host) ? `https://${host}/`
    : /(?:^|\.)(?:cdnlibs\.org|imglib\.info|animelib\.org|anilib\.me)$/i.test(host) ? 'https://anilib.me/'
    : /(?:^|\.)userplay\.live$/i.test(host) ? 'https://alloha.yani.tv/'
    : /(?:^|\.)sibnet\.ru$/i.test(host) ? 'https://video.sibnet.ru/'
    : /(?:^|\.)okcdn\.ru$/i.test(host) ? 'https://player.cdnvideohub.com/' : '';
  if (ref) return { Referer: ref, Origin: new URL(ref).origin };
  const source = sourceIds.find(id => matchesSourceHost(host, id));
  return source ? downloadHeaders(getSourceHeaders(source)) : {};
}

type RawLink = Partial<DirectVideoResult> & { qualities?: unknown };

function boundedLink(task: Promise<RawLink | null | undefined>): Promise<RawLink | null | undefined> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([task, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('resolve_timeout')), RESOLVE_TIMEOUT_MS);
  })]).finally(() => clearTimeout(timer));
}

function normalizeLink(data: RawLink, download: boolean): DirectVideoResult | null {
  function mediaUrl(raw: unknown) {
    const url = download ? directDownloadUrl(raw) : directMediaUrl(raw);
    if (!url) return '';
    const parsed = new URL(url);
    if (!isReadyMediaFile(url) && (isAllohaEmbed(url) || /(?:\.(?:html?|php)|\/embed(?:\/|$)|\/video_ext|\/videoembed)/i.test(parsed.pathname)
      || /(?:^|\.)(?:kodikplayer\.com|kodik\.info|aniqit\.com|anixis\.com|aniqart\.com|player\.aksor\.tv|youtube\.com|youtu\.be)$/i.test(parsed.hostname))) return '';
    return !download && typeof raw === 'string' && raw.startsWith('anix-stream:') ? raw : url;
  }
  const map: Record<string, string> = {};
  for (const source of [data.qualityMap, data.qualities]) {
    for (const [label, raw] of Object.entries(qualityChoices(source)).slice(0, 40)) {
      const url = mediaUrl(raw);
      if (url) map[label] ??= url;
    }
  }
  const qualityMap = qualityChoices(map);
  const selected = mediaUrl(data.directUrl);
  const quality = currentRendition(qualityMap, selected, data.quality) || qualityKey(data.quality) || null;
  const directUrl = selected || (quality && qualityMap[quality]) || null;
  if (!directUrl && !data.error) return null;
  const headers = downloadHeaders(data.downloadHeaders);
  const cookie = data.downloadHeaders?.Cookie || data.downloadHeaders?.cookie;
  if (!download && directUrl && cookie && !/[\r\n]/.test(cookie) && /(?:^|\.)(?:mail|imgsmail)\.ru$/i.test(new URL(directUrl).hostname)) {
    headers.Cookie = cookie;
  }
  return { directUrl, quality, qualityMap, downloadHeaders: headers, skip: episodeMarks(data), error: data.error ?? null };
}

/** Resolve metadata only; never issue playback tickets, even when playback uses a proxy. */
export async function resolveDownloadLink(episodeUrl: string, iframe = false): Promise<DirectVideoResult | null> {
  const url = directMediaUrl(episodeUrl);
  if (!url || isAllohaEmbed(url)) return null;
  if (isReadyMediaFile(url)) return normalizeLink({ directUrl: url, downloadHeaders: providerMediaHeaders(url) }, true);
  try {
    const resolve = window.anixApi?.release?.getDirectVideoLink;
    const raw = await boundedLink(Promise.resolve(detectProxyPlatform() === 'mobile' ? resolve?.(url, 'download') : resolve?.(url)));
    const result = raw && normalizeLink(raw, true);
    if (result?.directUrl) return result;
    if (raw?.error) return null;
  } catch { /* a sibling source may still work */ }
  if (iframe || isDirectCorsMedia(url)) return null;
  // Extensionless links are common for CVH. Only accept a known media endpoint after a failed parser.
  const target = new URL(url);
  if (!/(?:^|\.)(?:okcdn\.ru|cdn-telegram\.org|userplay\.live|tut-video\.net|cdnlibs\.org|imglib\.info)$/i.test(target.hostname)
    || target.hostname.startsWith('api.')) return null;
  return normalizeLink({ directUrl: url, downloadHeaders: providerMediaHeaders(url) }, true);
}

/** Main-process IPC also serves direct downloads and has no renderer session. For
 * proxied Electron playback, resolve the embed with the identity used to mint tickets. */
export async function resolvePlaybackLink(url: string) {
  if (window.electron && isAnixAppProxySourcesEnabled()) {
    try { return await resolveViaAnixback(url); }
    catch (error) {
      // A provider not recognised by this server may still have a local desktop parser.
      if (!(error instanceof Error) || error.message !== 'HTTP 400') throw error;
    }
  }
  const data = await boundedLink(Promise.resolve(window.anixApi?.release?.getDirectVideoLink?.(url)));
  return data ? normalizeLink(data, false) : null;
}

export async function resolveViaAnixback(embedUrl: string, intent?: 'download'): Promise<DirectVideoResult | null> {
  const url = String(embedUrl || '').trim();
  if (!url) return null;
  const downloadMetadata = intent === 'download' && detectProxyPlatform() === 'mobile';

  const origin = getAnixbackOrigin();
  const endpoint = `${origin}/api/stream/resolve`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), RESOLVE_TIMEOUT_MS);

  try {
    const request: RequestInit & { signal: AbortSignal } = {
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getAnixAppProxyHeaders(),
      },
      body: JSON.stringify({ embedUrl: url }),
      signal: ctrl.signal,
      credentials: 'omit',
    };
    const proxied = !downloadMetadata && isAnixAppProxySourcesEnabled();
    const version = sessionGeneration();
    const res = proxied ? await authedSourceFetch('/stream/resolve', request) : await fetch(endpoint, request);
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      code?: string;
      directUrl?: string | null;
      quality?: string | null;
      qualityMap?: Record<string, string>;
      downloadHeaders?: Record<string, string>;
      skip?: unknown;
    } | null;

    if (proxied && version !== sessionGeneration()) throw new Error('session_changed');
    if (!res.ok || !json || json.ok === false) {
      const code = json?.code || '';
      if (code === 'libria-release-missing' || /удал[её]н|недоступен на AniLibria/i.test(String(json?.error || ''))) {
        return {
          directUrl: null,
          quality: null,
          qualityMap: {},
          downloadHeaders: {},
          skip: null,
          error: 'libria-release-missing',
        };
      }
      throw new Error(`HTTP ${res.status}`);
    }
    return normalizeLink(json, downloadMetadata);
  } finally {
    clearTimeout(timer);
  }
}
