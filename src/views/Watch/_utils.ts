import { getWatchParams } from '../../router';
import { qualityChoices, currentRendition } from './core/quality';
import { episodeMarks } from '../../../electron/lib/episode-marks.mjs';
import { setEmbedMediaContext } from './core/hls-media-context';
import { normalizeSkipMarks, type SkipMarks } from './_skipMarks';
import { matchesSourceHost } from '../../../electron/lib/source-domains.mjs';
import { get } from 'svelte/store';
import { isAuthenticated } from '../../stores/auth';
import { isAllohaEmbed, isReadyMediaFile, providerMediaHeaders, resolveDownloadLink, resolvePlaybackLink } from '../../services/stream-resolve';
import { directMediaUrl, isDirectCorsMedia } from '../../../electron/lib/direct-media.mjs';
import { mediaTicketUrl, buildAnixAppProxyMediaUrl, isAnixAppProxySourcesEnabled, isPlaybackAccessError, isWatchAuthRequired } from '../../services/anixapp-proxy';

export { isAllohaEmbed };

export function isVideoEmbedPageUrl(url: string): boolean {
  if (isReadyMediaFile(url)) return false;
  return /kodikplayer\.com|kodik\.info|aniqit\.com|anixis\.com|aniqart\.com/i.test(url)
    && /\/(seria|serial|video|movie|anime)\/\d+\/[0-9a-f]+\//i.test(url);
}

export function isSocialEmbedUrl(url: string): boolean {
  if (isReadyMediaFile(url)) return false;
  return isAllohaEmbed(url) || (matchesSourceHost(url, 'aksor') && /\/video\//i.test(url))
    || /youtube\.com|youtu\.be|youtube-nocookie\.com/i.test(url)
    || /vk\.com\/video_ext|vkvideo\.ru\/video_ext/i.test(url)
    || /rutube\.ru\/play\/embed/i.test(url)
    || /ok\.ru\/videoembed/i.test(url)
    || /my\.mail\.ru\/video\/embed/i.test(url)
    || /myvi\.(tv|top)\/embed/i.test(url)
    || /(?:secvideo1|csst|sstrge)\.online\/embed/i.test(url)
    || (/studiomir\.club/i.test(url) && /tsmplayer|\/embed/i.test(url))
    || (matchesSourceHost(url, 'sovetromantica') && /\/embed/i.test(url))
    || (matchesSourceHost(url, 'aniboom') && /\/embed/i.test(url))
    || (matchesSourceHost(url, 'sameband') && /\/(?:pl\/a|v\/play)\//i.test(url))
    || (matchesSourceHost(url, 'shiza') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url))
    || (matchesSourceHost(url, 'animaunt') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url))
    || (matchesSourceHost(url, 'anistar') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url))
    || (matchesSourceHost(url, 'anidub') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url))
    || (matchesSourceHost(url, 'animejoy') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url))
    || (matchesSourceHost(url, 'telegram') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url) && !/cdn-telegram\.org\/file\//i.test(url));
}

export function isSibnetHtmlEmbed(url: string): boolean {
  return /sibnet\.ru/i.test(url) && /shell\.php/i.test(url) && /videoid=/i.test(url) && !/video_pid=/i.test(url);
}

/** HTML iframe AniLibria — нельзя ставить в <video> / качать как файл. */
export function isLibriaHtmlEmbed(url: string): boolean {
  if (!url) return false;
  if (!/aniliberty|anilibria|libria\.fun/i.test(url)) return false;
  if (/\.m3u8(\?|$)/i.test(url) || /cache\.libria\.fun/i.test(url)) return false;
  return /iframe\.php/i.test(url) || /\/public\/iframe/i.test(url);
}

/** Sibnet/Libria iframe бесполезен: мёртвый ролик или страница с 404.png. */
export function allowsIframeFallback(url: string): boolean {
  if (!url) return false;
  if (/alloha\.yani\.tv/i.test(url)) return isAllohaEmbed(url);
  const source = directMediaUrl(url);
  if (!source || url.startsWith('anix-stream:') || isReadyMediaFile(source)) return false;
  const parsed = new URL(source);
  if (parsed.protocol !== 'https:' || parsed.port || isDirectCorsMedia(source)) return false;
  const host = parsed.hostname;
  return /(?:^|\.)(?:vk\.(?:com|ru)|vkvideo\.ru|rutube\.ru|ok\.ru|odnoklassniki\.ru|my\.mail\.ru|myvi\.(?:tv|top)|youtube(?:-nocookie)?\.com|youtu\.be|kodik(?:player)?\.(?:com|info|cc|biz)|aniqit\.com|anixis\.com|aniqart\.com|player\.aksor\.tv|player\.cdnvideohub\.com|collaps\.(?:io|cc)|kinescope\.io)$/.test(host)
    || ['studiomir', 'sovetromantica', 'aniboom', 'dreamcast', 'sameband', 'shiza', 'animaunt', 'anistar', 'anidub', 'animejoy']
      .some(id => matchesSourceHost(host, id));
}


export function userPlaybackError(url: string, code?: string | null): string {
  if (code === 'libria-release-missing') {
    return 'Релиз удалён или недоступен на AniLibria — попробуйте другой источник (например Kodik)';
  }
  if (/sibnet\.ru/i.test(url)) return 'Видео на Sibnet недоступно';
  if (/kodikplayer|kodik\.info|solodcdn|kodikcdn/i.test(url)) {
    return 'CDN Kodik недоступен с вашей сети — попробуйте другую озвучку или VPN';
  }
  if (isLibriaHtmlEmbed(url) || /libria\.fun|anilibria/i.test(url)) {
    return 'Релиз удалён или недоступен на AniLibria — попробуйте другой источник (например Kodik)';
  }
  return 'Не удалось загрузить видео';
}

/** HTML-страница плеера — нельзя ставить в <video src>. */
export function isUnplayableVideoSrc(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/') || url.startsWith('anix-local:')) return false;
  return isVideoEmbedPageUrl(url)
    || isSocialEmbedUrl(url)
    || isSibnetHtmlEmbed(url)
    || isLibriaHtmlEmbed(url);
}

function inBrowserWithoutElectron(): boolean {
  return typeof window !== 'undefined' && !(window as any).electron;
}

function hostNeedsMediaProxy(host: string): boolean {
  return /okcdn|vkvd|vkuservideo|mycdn|userapi|sibnet|solodcdn|kodik|rutube|libria|anilib|collaps|studiomir|animedia|zerocdn|imgsmail|mail\.ru|myvi|secvideo1|csst\.online|sstrge|cdnlibs|imglib|tut-video/i.test(host);
}

function mediaFormat(url: string) {
  return isHlsUrl(url) ? 'm3u8' : undefined;
}

/** Only after an actual playback failure, never for a probe/preload or for guest/direct mode. */
export function canRetryViaProxy(url: string): boolean {
  return isAnixAppProxySourcesEnabled() && get(isAuthenticated) && isDirectCorsMedia(url) && !isDashUrl(url);
}

export async function backupMediaProxyUrl(url: string): Promise<string | null> {
  if (!canRetryViaProxy(url) || isUnplayableVideoSrc(url)) return null;
  return buildAnixAppProxyMediaUrl(url, 'https://aniliberty.top/', undefined, mediaFormat(url)).catch((error) => {
    if (isPlaybackAccessError(error)) throw error;
    return null;
  });
}

export async function toCorsSafePlayUrl(input: string, referer?: string, cookie?: string): Promise<string> {
  if (isWatchAuthRequired() && !get(isAuthenticated)) throw new Error('watch_auth_required');
  if (!input || input.startsWith('anix-local:')) return input;
  const enabled = isAnixAppProxySourcesEnabled();
  if (input.startsWith('anix-stream:') && !enabled) return input;
  const ticket = mediaTicketUrl(input);
  if (ticket) {
    if (!enabled) throw new Error('media_proxy_disabled');
    return ticket;
  }
  const url = directMediaUrl(input);
  if (!url) {
    if (/^\/(?![\\/])/.test(input) && !/\/(?:__anix|tv|api\/anixapp-proxy|_capacitor_http_interceptor_)(?:\/|\?)/i.test(input)) return input;
    throw new Error('invalid_media_url');
  }
  if (!enabled || isDashUrl(url) || isUnplayableVideoSrc(url) || isDirectCorsMedia(url)) return url;
  const parsed = new URL(url);
  if (parsed.hostname === 'api.anixapp.com') return url;
  // В браузере (не Electron) проксируем любые внешние медиа-CDN, чтобы CORS не блокировал не-Kodik источники.
  const explicitRef = directMediaUrl(referer);
  const ref = explicitRef && explicitRef !== url ? explicitRef : providerMediaHeaders(parsed.href).Referer;
  if (!inBrowserWithoutElectron() && !ref && !cookie && !hostNeedsMediaProxy(parsed.hostname)) return url;
  return buildAnixAppProxyMediaUrl(parsed.href, ref, cookie, mediaFormat(parsed.href));
}

function mediaCookie(cookie: string | undefined, source: string | undefined, target: string): string | undefined {
  if (!cookie || typeof cookie !== 'string' || /[\r\n]/.test(cookie)) return undefined;
  const from = directMediaUrl(source);
  const to = directMediaUrl(target);
  return from && to && new URL(from).origin === new URL(to).origin ? cookie : undefined;
}

export async function routeQualityMap(map: Record<string, string>, referer?: string, cookie?: string, selectedUrl?: string): Promise<Record<string, string>> {
  const routes = await Promise.allSettled(Object.entries(qualityChoices(map)).slice(0, 20).map(async ([label, url]) => {
    if (isUnplayableVideoSrc(url)) throw new Error('invalid_media_url');
    const scopedCookie = mediaCookie(cookie, selectedUrl ?? referer, url);
    return [label, await toCorsSafePlayUrl(url, referer, scopedCookie)] as const;
  }));
  const choices: Record<string, string> = {};
  for (const route of routes) {
    if (route.status === 'fulfilled') choices[route.value[0]] = route.value[1];
    else if (isPlaybackAccessError(route.reason)) throw route.reason;
    // One bad provider rendition should not make its siblings or the current stream unusable.
  }
  return choices;
}

export function isHlsUrl(url: string): boolean {
  const check = (raw: string): boolean => {
    if (/\.m3u8/i.test(raw) || raw.includes(':hls:manifest')) return true;
    // VK / OK CDN: master/media playlist без расширения .m3u8
    if (/okcdn\.ru/i.test(raw) && /\/video\/?(\?|$)/i.test(raw)) return true;
    return false;
  };
  if (check(url)) return true;
  try {
    const request = new URL(url, 'http://local.invalid');
    if (request.pathname.endsWith('/api/anixapp-proxy/media') && request.searchParams.get('fmt') === 'm3u8') return true;
    const target = request.searchParams.get('u');
    return !!target && check(target);
  } catch {
    return false;
  }
}

export function toResolvedMediaUrl(url: string): string {
  const absolute = url.startsWith('//') ? `https:${url}` : url;
  try {
    const parsed = new URL(absolute);
    if (/solodcdn|kodik-storage|zerocdn|animedia|kodik-cdn/i.test(parsed.hostname)
      && /\.mp4$/i.test(parsed.pathname)) {
      parsed.pathname += ':hls:manifest.m3u8';
      return parsed.href;
    }
  } catch { /* keep the original URL */ }
  return absolute;
}

export function isDashUrl(url: string): boolean {
  if (/\.mpd(?:[?#]|$)/i.test(url)) return true;
  try {
    const request = new URL(url, 'http://local.invalid');
    if (request.pathname.endsWith('/api/anixapp-proxy/media') && request.searchParams.get('fmt') === 'mpd') return true;
    const target = request.searchParams.get('u');
    return !!target && /\.mpd(?:[?#]|$)/i.test(target);
  } catch {
    return false;
  }
}

export function fmtTime(t: number): string {
  if (!isFinite(t) || isNaN(t) || t < 0) return '0:00';
  const totalSec = Math.floor(t);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function lobbyActionText(type: string): string {
  switch (type) {
    case 'play':          return 'продолжил просмотр';
    case 'pause':         return 'поставил на паузу';
    case 'seek':          return 'перемотал';
    case 'changeEpisode': return 'сменил серию/озвучку';
    case 'joined':        return 'присоединился к просмотру';
    case 'left':          return 'покинул комнату';
    case 'proposal':      return 'предложил другое аниме';
    default:              return type;
  }
}

/** В APK показываются все озвучки, включая SovetRomantica. */
export function isDubberBlacklisted(_name: string): boolean {
  return false;
}

export type EpisodeMediaHeaders = { Referer?: string; Cookie?: string };

export async function resolveEpisodeUrl(
  episodeUrl: string,
  iframe: boolean,
  mediaHeaders?: EpisodeMediaHeaders,
): Promise<{
  playUrl: string;
  useVideo: boolean;
  qualityMap: Record<string, string>;
  currentQuality: string;
  skip: SkipMarks | null;
  error?: string | null;
}> {
  // Веб-плеер: страница источника в iframe, без вытаскивания HLS.
  // Токены d/s/ip не срезаем — без них Kodik отдаёт soft-404 «страницы не существует».
  const forceSourceIframe = typeof window !== 'undefined' && getWatchParams().get('webplayer') === '1';
  if (isWatchAuthRequired() && !get(isAuthenticated)) throw new Error('watch_auth_required');
  const url = directMediaUrl(episodeUrl) || episodeUrl;
  if (mediaTicketUrl(url) || url.startsWith('anix-local:')) {
    return { playUrl: await toCorsSafePlayUrl(url), useVideo: true, qualityMap: {}, currentQuality: '', skip: null };
  }
  if (!directMediaUrl(url)) throw new Error('invalid_media_url');
  const nativeStream = episodeUrl.startsWith('anix-stream:');
  if (!nativeStream && ((forceSourceIframe && allowsIframeFallback(url)) || isAllohaEmbed(url))) {
    return { playUrl: url, useVideo: false, qualityMap: {}, currentQuality: '', skip: null };
  }
  const sourceHeaders = providerMediaHeaders(url);
  const episodeRef = directMediaUrl(mediaHeaders?.Referer);
  if (episodeRef && episodeRef !== url) sourceHeaders.Referer = episodeRef;
  else if (isDirectCorsMedia(url)) sourceHeaders.Referer = 'https://aniliberty.top/';
  const episodeCookie = mediaCookie(mediaHeaders?.Cookie, episodeUrl, url);
  setEmbedMediaContext(url, sourceHeaders);
  if (nativeStream || isReadyMediaFile(url)) {
    const playUrl = await toCorsSafePlayUrl(nativeStream ? episodeUrl : url, sourceHeaders.Referer, episodeCookie);
    return { playUrl, useVideo: true, qualityMap: {}, currentQuality: '', skip: null };
  }
  const host = new URL(url).hostname;
  const isLibria = isDirectCorsMedia(url);
  const isYoutube = /(?:^|\.)(?:youtube(?:-nocookie)?\.com|youtu\.be)$/i.test(host);
  const isEmbedPage = /(?:^|\.)(?:kodik(?:player)?\.(?:info|com|cc|biz)|aniqit\.com|anixis\.com|aniqart\.com)$/i.test(host);
  const knownPage = /(?:^|\.)(?:sibnet\.ru|vk\.(?:com|ru)|vkvideo\.ru|rutube\.ru|ok\.ru|odnoklassniki\.ru|studiomir\.club|my\.mail\.ru|myvi\.(?:tv|top))$/i.test(host);
  const needsDirectFetch = !isYoutube && (iframe || isEmbedPage || knownPage || isLibria || isSocialEmbedUrl(url)
    || matchesSourceHost(url, 'dreamcast') || matchesSourceHost(url, 'aniboom') || matchesSourceHost(url, 'sovetromantica'));

  let playUrl       = url;
  let useVideo      = !iframe && !isYoutube && !isSocialEmbedUrl(url) && !isSibnetHtmlEmbed(url);
  let qualityMap: Record<string, string> = {};
  let currentQuality = '';
  let embedReferer = sourceHeaders.Referer || url;
  let embedCookie = episodeCookie;
  let cookieSource = url;
  let skip: SkipMarks | null = null;
  let resolveError: string | null = null;

  if (needsDirectFetch) {
    try {
      const res = await resolvePlaybackLink(url);
      const remoteMap = qualityChoices(res?.qualityMap);
      const directUrl = res?.directUrl || remoteMap[currentRendition(remoteMap, '', res?.quality)];
      const dlHeaders = (res?.downloadHeaders as Record<string, string> | undefined) ?? {};
      skip = episodeMarks(res);
      if (typeof res?.error === 'string' && res.error) resolveError = res.error;
      if (dlHeaders.Referer) embedReferer = dlHeaders.Referer;
      setEmbedMediaContext(url, { Referer: embedReferer });
      if (directUrl && dlHeaders.Cookie) {
        embedCookie = dlHeaders.Cookie;
        cookieSource = directUrl;
      }

      if (directUrl && !isUnplayableVideoSrc(directUrl)) {
        const raw = directUrl.startsWith('//') ? `https:${directUrl}` : directUrl;

        if (Object.keys(remoteMap).length > 0) {
          for (const [k, v] of Object.entries(remoteMap)) {
            const rawEntry = typeof v === 'string' ? v : String(v ?? '');
            if (!rawEntry || isUnplayableVideoSrc(rawEntry)) continue;
            const abs = rawEntry.startsWith('//') ? `https:${rawEntry}` : rawEntry;
            qualityMap[k] = toResolvedMediaUrl(abs);
          }
          currentQuality = currentRendition(qualityMap, toResolvedMediaUrl(raw), res?.quality);
          playUrl = currentQuality ? qualityMap[currentQuality] : toResolvedMediaUrl(raw);
        } else {
          playUrl = toResolvedMediaUrl(raw);
        }
        useVideo = !isUnplayableVideoSrc(playUrl);
        resolveError = null;
      } else if (isLibria && (resolveError === 'libria-release-missing' || !directUrl)) {
        useVideo = false;
        if (!resolveError) resolveError = 'libria-release-missing';
      }
    } catch (error) {
      if (isPlaybackAccessError(error)) throw error;
      if (error instanceof Error && error.message === 'HTTP 404') resolveError = 'resolve_missing';
      else resolveError = error instanceof Error && /timeout|abort/i.test(`${error.name} ${error.message}`) ? 'resolve_timeout' : 'resolve_failed';
      useVideo = false;
    }
  }

  if (useVideo && isUnplayableVideoSrc(playUrl)) {
    useVideo = false;
    playUrl = url;
  }

  if ((isEmbedPage || isSocialEmbedUrl(url) || isSibnetHtmlEmbed(url) || isYoutube) && !useVideo) {
    playUrl = url;
    useVideo = false;
  }

  if (useVideo) {
    const selected = Object.keys(qualityMap).find(k => qualityMap[k] === playUrl);
    qualityMap = await routeQualityMap(qualityMap, embedReferer, embedCookie, cookieSource);
    if (selected) {
      currentQuality = currentRendition(qualityMap, '', selected);
      if (!currentQuality) throw new Error('media_ticket_failed');
      playUrl = qualityMap[currentQuality];
    } else playUrl = await toCorsSafePlayUrl(playUrl, embedReferer, mediaCookie(embedCookie, cookieSource, playUrl));
  } else {
    setEmbedMediaContext(url);
  }

  if (!useVideo && iframe) { playUrl = url; useVideo = false; }
  qualityMap = qualityChoices(qualityMap);
  currentQuality = currentRendition(qualityMap, playUrl, currentQuality);
  return { playUrl, useVideo, qualityMap, currentQuality, skip, error: resolveError };
}

/**
 * Calls resolveEpisodeUrl with automatic fast retry.
 * Retries immediately if the URL could not be resolved (useVideo=false or empty playUrl).
 */
export async function resolveEpisodeUrlWithRetry(
  episodeUrl: string,
  iframe: boolean,
  maxAttempts = 2,
  mediaHeaders?: EpisodeMediaHeaders,
): Promise<Awaited<ReturnType<typeof resolveEpisodeUrl>>> {
  if (isWatchAuthRequired() && !get(isAuthenticated)) throw new Error('watch_auth_required');
  const abs = episodeUrl.startsWith('//') ? `https:${episodeUrl}` : episodeUrl;
  const iframeOnly = isAllohaEmbed(abs) || /youtube\.com|youtu\.be/i.test(abs);
  const sourceWebPlayer = typeof window !== 'undefined' && getWatchParams().get('webplayer') === '1';
  const retryableSocial = /vk\.com|vkvideo|rutube\.ru|ok\.ru|studiomir|mail\.ru|myvi\.|secvideo1|csst\.online|sstrge|aniboom|dreamerscast|sameband|shiza-project|animaunt|anistar|anidub|animejoy|t\.me|telegram\.me|sovetromantica/i.test(abs);
  const attempts = iframeOnly || sourceWebPlayer ? 1 : Math.max(1, Math.min(2, maxAttempts));
  const started = Date.now();
  let lastResult: Awaited<ReturnType<typeof resolveEpisodeUrl>> = {
    playUrl: allowsIframeFallback(abs) ? abs : '',
    useVideo: false,
    qualityMap: {} as Record<string, string>,
    currentQuality: '',
    skip: null as SkipMarks | null,
    error: null as string | null,
  };
  for (let i = 0; i < attempts; i++) {
    try {
      const result = await resolveEpisodeUrl(episodeUrl, iframe, mediaHeaders);
      if (result.useVideo && result.playUrl) return result;
      lastResult = result;
      // Libria 404.png / deleted title — no point retrying the same embed.
      if (result.error === 'libria-release-missing' || result.error === 'resolve_timeout' || result.error === 'resolve_missing') return result;
      if (iframeOnly || (isSocialEmbedUrl(abs) && !retryableSocial)) return result;
    } catch (error) {
      if ((isWatchAuthRequired() && !get(isAuthenticated)) || isPlaybackAccessError(error)) throw error;
      lastResult.error = 'resolve_failed';
    }
    // Never stack another long resolver deadline after a slow provider or stalled bridge.
    if (Date.now() - started >= 8_000) break;
    if (i < attempts - 1) await new Promise<void>(r => setTimeout(r, 300));
  }
  return lastResult;
}

export function unwrapMediaProxyUrl(url: string): string {
  return directMediaUrl(url) || url;
}

/** Downloads never go through the playback resolver (tickets, CORS proxy, webplayer or iframe fallback). */
export async function resolveDownloadUrl(
  episodeUrl: string,
  iframe: boolean,
): Promise<{ url: string; headers: Record<string, string>; skip: SkipMarks | null } | null> {
  const result = await resolveDownloadLink(episodeUrl, iframe);
  return result?.directUrl && !isUnplayableVideoSrc(result.directUrl)
    ? { url: result.directUrl, headers: result.downloadHeaders, skip: normalizeSkipMarks(result.skip) }
    : null;
}
