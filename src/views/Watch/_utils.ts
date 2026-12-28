import { qualityChoices, currentRendition } from './core/quality';
import { episodeMarks } from '../../../electron/lib/episode-marks.mjs';
import { setEmbedMediaContext, getEmbedCookie } from './core/hls-media-context';
import { normalizeSkipMarks, type SkipMarks } from './_skipMarks';
import { matchesSourceHost, getSourceHeaders } from '../../../electron/lib/source-domains.mjs';
import { buildAnixAppProxyMediaUrl, isAnixAppProxySourcesEnabled } from '../../services/anixapp-proxy';

function remoteMediaProxyUrl(url: string, referer?: string, cookie?: string): string {
  return buildAnixAppProxyMediaUrl(url, referer, cookie);
}

export function isVideoEmbedPageUrl(url: string): boolean {
  return /kodikplayer\.com|kodik\.info|aniqit\.com|anixis\.com|aniqart\.com/i.test(url)
    && /\/(seria|serial|video|movie|anime)\/\d+\/[0-9a-f]+\//i.test(url);
}

export function isSocialEmbedUrl(url: string): boolean {
  return /youtube\.com|youtu\.be|youtube-nocookie\.com/i.test(url)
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
  if (url.startsWith('anix-stream:')) return false;
  if (/sibnet\.ru/i.test(url)) return false;
  if (isLibriaHtmlEmbed(url) || /libria\.fun|anilibria|aniliberty/i.test(url)) return false;
  return true;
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

function isCapacitorNative(): boolean {
  return typeof window !== 'undefined'
    && !!(window as any).Capacitor?.isNativePlatform?.();
}

function canUseViteMediaProxy(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (!import.meta.env.DEV) return false;
    const { hostname, port } = window.location;
    if (port !== '5173') return false;
    if (hostname === '127.0.0.1' || hostname === 'localhost') return true;
    return /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(hostname);
  } catch {
    return false;
  }
}

function hostNeedsMediaProxy(host: string): boolean {
  const h = host.replace(/^www\./, '').toLowerCase();
  if (
    matchesSourceHost(h, 'aniboom')
    || matchesSourceHost(h, 'animego')
    || matchesSourceHost(h, 'dreamcast')
    || matchesSourceHost(h, 'sameband')
    || matchesSourceHost(h, 'shiza')
    || matchesSourceHost(h, 'animaunt')
    || matchesSourceHost(h, 'anistar')
    || matchesSourceHost(h, 'anidub')
    || matchesSourceHost(h, 'animejoy')
    || matchesSourceHost(h, 'telegram')
    || matchesSourceHost(h, 'sovetromantica')
  ) return true;
  return /okcdn|vkvd|vkuservideo|mycdn|userapi|sibnet|solodcdn|kodik|rutube|libria|anilib|collaps|studiomir|animedia|zerocdn|imgsmail|mail\.ru|myvi|secvideo1|csst\.online|sstrge|cdnlibs|imglib|tut-video/i.test(h);
}

/** CDN/HLS через серверный медиа-прокси (fallback для браузера). */
export function backupMediaProxyUrl(url: string, referer?: string): string | null {
  if (!url || isUnplayableVideoSrc(url)) return null;
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol) || !hostNeedsMediaProxy(parsed.hostname)
      || parsed.pathname === '/tv/media' || parsed.pathname === '/__anix/media') return null;
    return remoteMediaProxyUrl(parsed.href, referer);
  } catch {
    return null;
  }
}

/**
 * Хосты, которые сами отдают `Access-Control-Allow-Origin` для app.anixapp.com
 * и при этом блокируют зарубежные прокси (EU Relay / VLESS) с HTTP 403.
 * Их всегда играем напрямую с интернета пользователя (быстрее, без 403 и без расхода прокси-трафика).
 * Если у конкретного провайдера они недоступны, сработает `backupMediaProxyUrl`.
 */
function isDirectCorsFriendlyMediaHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return /(?:^|\.)(libria\.fun|aniliberty\.top|anilibria\.(?:tv|top|wtf))$/i.test(h);
}

export function toCorsSafePlayUrl(url: string, referer?: string): string {
  const anixProxyOn = isAnixAppProxySourcesEnabled();
  // The Android media element cannot supply AnimeLib's required Referer.
  if (isCapacitorNative() && !anixProxyOn) {
    if (/^https:\/\/(?:[\w-]+\.)*(?:cdnlibs\.org|imglib\.info)\//i.test(url)) return remoteMediaProxyUrl(url);
    return url;
  }
  const useProxy = anixProxyOn || inBrowserWithoutElectron() || canUseViteMediaProxy();
  if (!url || !useProxy) return url;
  if (
    url.startsWith('/')
    || url.startsWith('anix-local:')
    || url.includes('/__anix/media')
    || url.includes('/tv/media')
    || url.includes('/api/anixapp-proxy/media')
  ) return url;
  if (isUnplayableVideoSrc(url)) return url;
  try {
    const parsed = new URL(url.startsWith('//') ? `https:${url}` : url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
    if (/^api\.anixapp\.com$/i.test(parsed.hostname)) return url;
    if (isDirectCorsFriendlyMediaHost(parsed.hostname)) return parsed.href;
    // В браузере (не Electron) проксируем любые внешние медиа-CDN, чтобы CORS не блокировал не-Kodik источники.
    if (!inBrowserWithoutElectron() && !hostNeedsMediaProxy(parsed.hostname)) return url;
    const directSourceId = [
      'aniboom', 'dreamcast', 'sameband', 'shiza',
      'animaunt', 'anistar', 'anidub', 'animejoy', 'telegram', 'sovetromantica',
    ].find((id) => matchesSourceHost(parsed.href, id));
    const inferredRef = directSourceId
      ? (/(?:secvideo1|csst|sstrge)\.online/i.test(parsed.hostname)
          ? `https://${parsed.hostname.replace(/^www\./, '')}/`
          : getSourceHeaders(directSourceId)?.Referer)
      : /sibnet\.ru$/i.test(parsed.hostname)
        ? 'https://video.sibnet.ru/'
        : /(?:libria\.fun|aniliberty\.top|anilibria\.(?:tv|top|wtf))$/i.test(parsed.hostname)
          ? 'https://aniliberty.top/'
          : undefined;
    const ref = /(^|\.)okcdn\.ru$/i.test(parsed.hostname) && referer === url
      ? undefined
      : (referer?.trim() || inferredRef);
    const cookie = getEmbedCookie();
    if (!canUseViteMediaProxy()) {
      return remoteMediaProxyUrl(parsed.href, ref, cookie);
    }
    let out = `/__anix/media?u=${encodeURIComponent(parsed.href)}`;
    if (ref) out += `&ref=${encodeURIComponent(ref)}`;
    if (cookie) out += `&ck=${encodeURIComponent(cookie)}`;
    return out;
  } catch {
    return url;
  }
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
    const target = new URL(url, 'http://local.invalid').searchParams.get('u');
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
    const target = new URL(url, 'http://local.invalid').searchParams.get('u');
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

export async function resolveEpisodeUrl(
  episodeUrl: string,
  iframe: boolean,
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
  const forceSourceIframe = typeof window !== 'undefined' && /[?&]webplayer=1/.test(window.location.search);
  if (episodeUrl.startsWith('anix-stream:')) {
    return { playUrl: episodeUrl, useVideo: true, qualityMap: {}, currentQuality: '', skip: null };
  }
  const sourceUrl = episodeUrl.startsWith('//') ? `https:${episodeUrl}` : episodeUrl;
  if (forceSourceIframe) {
    return {
      playUrl: sourceUrl,
      useVideo: false,
      qualityMap: {},
      currentQuality: '',
      skip: null,
    };
  }
  const url = sourceUrl;
  const host = (url.match(/https?:\/\/([^/]+)/) || [])[1] || '';
  const isAniqit   = /aniqit\.com|anixis\.com|aniqart\.com/i.test(host);
  const isKodik    = /kodikplayer\.com|kodik\.info/i.test(host);
  const isSibnet   = /sibnet\.ru/i.test(host);
  const isLibria   = /aniliberty\.top|anilibria\.(tv|top)|libria\.fun/i.test(host);
  const isVk       = /vk\.com|vk\.ru|vkvideo/i.test(host);
  const isRutube   = /rutube\.ru/i.test(host);
  const isOk       = /ok\.ru|odnoklassniki/i.test(host);
  const isStudioMir = /studiomir\.club/i.test(host);
  const isMailRu   = /my\.mail\.ru/i.test(host);
  const isMyvi     = /myvi\.(tv|top)/i.test(host);
  const isAllvideo = /(?:secvideo1|csst|sstrge)\.online/i.test(host);
  const isAniboom  = matchesSourceHost(host, 'aniboom');
  const isDreamCast = matchesSourceHost(host, 'dreamcast') && !/\.m3u8(?:[?#]|$)/i.test(url) && !/\.mpd(?:[?#]|$)/i.test(url);
  const isSameBand  = matchesSourceHost(host, 'sameband') && !/\.m3u8(?:[?#]|$)/i.test(url);
  const isShiza     = matchesSourceHost(host, 'shiza') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url);
  const isAniMaunt  = matchesSourceHost(host, 'animaunt') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url);
  const isAniStar   = matchesSourceHost(host, 'anistar') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url);
  const isAniDub    = matchesSourceHost(host, 'anidub') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url);
  const isAnimeJoy  = matchesSourceHost(host, 'animejoy') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url);
  const isTelegram  = matchesSourceHost(host, 'telegram') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url) && !/cdn-telegram\.org\/file\//i.test(url);
  const isSovetRomantica = matchesSourceHost(host, 'sovetromantica');
  const isYoutube  = /youtube\.com|youtu\.be/i.test(host);
  const isEmbedPage = isAniqit || isKodik;
  const needsDirectFetch = isSibnet || isLibria || isKodik || isAniqit || isVk || isRutube || isOk || isStudioMir
    || isMailRu || isMyvi || isAllvideo || isAniboom || isDreamCast || isSameBand || isShiza
    || isAniMaunt || isAniStar || isAniDub || isAnimeJoy || isTelegram || isSovetRomantica;

  let playUrl       = url;
  let useVideo      = !iframe && !isYoutube && !isSocialEmbedUrl(url) && !isSibnetHtmlEmbed(url);
  let qualityMap: Record<string, string> = {};
  let currentQuality = '';
  let embedReferer = url;
  let skip: SkipMarks | null = null;
  let resolveError: string | null = null;

  const directSourceId = [
    'aniboom', 'dreamcast', 'sameband', 'shiza',
    'animaunt', 'anistar', 'anidub', 'animejoy', 'telegram', 'sovetromantica',
  ].find((id) => matchesSourceHost(url, id));
  const directSourceHeaders = directSourceId ? getSourceHeaders(directSourceId) : undefined;
  if (directSourceHeaders?.Referer) {
    embedReferer = /(?:secvideo1|csst|sstrge)\.online/i.test(host)
      ? `https://${host.replace(/^www\./, '')}/`
      : directSourceHeaders.Referer;
    setEmbedMediaContext(url, { ...directSourceHeaders, Referer: embedReferer });
  } else {
    setEmbedMediaContext(url);
  }

  if (needsDirectFetch && (window as any).anixApi?.release?.getDirectVideoLink) {
    try {
      const res = await (window as any).anixApi.release.getDirectVideoLink(url);
      const remoteMap = qualityChoices(res?.qualityMap, res?.qualities);
      const directUrl = res?.directUrl || remoteMap[currentRendition(remoteMap, '', res?.quality)];
      const dlHeaders = (res?.downloadHeaders as Record<string, string> | undefined) ?? {};
      skip = episodeMarks(res);
      if (typeof res?.error === 'string' && res.error) resolveError = res.error;
      setEmbedMediaContext(url, dlHeaders);
      if (dlHeaders.Referer) embedReferer = dlHeaders.Referer;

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
    } catch {}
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
    playUrl = toCorsSafePlayUrl(playUrl, embedReferer);
    for (const k of Object.keys(qualityMap)) {
      qualityMap[k] = toCorsSafePlayUrl(qualityMap[k], embedReferer);
    }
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
  maxAttempts = 4,
): Promise<Awaited<ReturnType<typeof resolveEpisodeUrl>>> {
  const abs = episodeUrl.startsWith('//') ? `https:${episodeUrl}` : episodeUrl;
  const iframeOnly = /youtube\.com|youtu\.be/i.test(abs);
  const sourceWebPlayer = typeof window !== 'undefined' && /[?&]webplayer=1/.test(window.location.search);
  const retryableSocial = /vk\.com|vkvideo|rutube\.ru|ok\.ru|studiomir|mail\.ru|myvi\.|secvideo1|csst\.online|sstrge|aniboom|dreamerscast|sameband|shiza-project|animaunt|anistar|anidub|animejoy|t\.me|telegram\.me|sovetromantica/i.test(abs);
  const attempts = iframeOnly || sourceWebPlayer ? 1 : maxAttempts;
  let lastResult = {
    playUrl: abs,
    useVideo: false,
    qualityMap: {} as Record<string, string>,
    currentQuality: '',
    skip: null as SkipMarks | null,
    error: null as string | null,
  };
  for (let i = 0; i < attempts; i++) {
    try {
      const result = await resolveEpisodeUrl(episodeUrl, iframe);
      if (result.useVideo && result.playUrl) return result;
      lastResult = result;
      // Libria 404.png / deleted title — no point retrying the same embed.
      if (result.error === 'libria-release-missing') return result;
      if (iframeOnly || (isSocialEmbedUrl(abs) && !retryableSocial)) {
        return result.playUrl ? result : lastResult;
      }
    } catch {
      // swallow, retry
    }
    if (i < attempts - 1) await new Promise<void>(r => setTimeout(r, 300));
  }
  return lastResult;
}

export function unwrapMediaProxyUrl(url: string): string {
  try {
    const u = url.startsWith('/') ? new URL(url, 'http://local.invalid') : new URL(url);
    if (u.pathname === '/__anix/media' || u.pathname.endsWith('/__anix/media')
      || u.pathname === '/tv/media' || u.pathname.endsWith('/tv/media')
      || u.pathname === '/api/anixapp-proxy/media' || u.pathname.endsWith('/api/anixapp-proxy/media')) {
      const target = u.searchParams.get('u');
      if (target) return target;
    }
  } catch { /* keep */ }
  return url;
}

/** URL и заголовки для скачивания (как у плеера + прямой MP4 если есть) */
export async function resolveDownloadUrl(
  episodeUrl: string,
  iframe: boolean,
): Promise<{ url: string; headers: Record<string, string>; skip: SkipMarks | null } | null> {
  const embedUrl = episodeUrl.startsWith('//') ? `https:${episodeUrl}` : episodeUrl;
  const isLibriaEmbed = isLibriaHtmlEmbed(embedUrl)
    || /aniliberty|anilibria|libria\.fun/i.test(embedUrl);

  let url = '';
  let headers: Record<string, string> = {};
  let skip: SkipMarks | null = null;

  try {
    const direct = await window.anixApi?.release?.getDirectVideoLink(embedUrl);
    if (direct?.directUrl && !isUnplayableVideoSrc(direct.directUrl)) {
      const stripped = direct.directUrl
        .replace(/:hls:manifest\.m3u8$/, '')
        .replace(/:hls:hls\.m3u8$/, '');
      url = stripped.startsWith('//') ? `https:${stripped}` : stripped;
      headers = (direct.downloadHeaders as Record<string, string>) ?? {};
      skip = normalizeSkipMarks(direct?.skip);
    }
  } catch {}

  // AniLibria: никогда не качаем iframe.php — только HLS с cache.libria.fun
  if (!url && isLibriaEmbed) return null;

  if (!url) {
    const resolved = await resolveEpisodeUrlWithRetry(embedUrl, iframe);
    url = unwrapMediaProxyUrl(resolved.playUrl);
    skip = resolved.skip ?? skip;
    if (!url || isUnplayableVideoSrc(url)) return null;
  }

  url = unwrapMediaProxyUrl(url);
  if (isUnplayableVideoSrc(url) || url.includes('/__anix/media') || url.includes('/tv/media')) return null;

  url = url
    .replace(/:hls:manifest\.m3u8$/, '')
    .replace(/:hls:hls\.m3u8$/, '');

  return { url, headers, skip };
}
