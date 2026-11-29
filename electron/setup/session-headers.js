'use strict';

const { session } = require('electron');
const {
  ANIXART_CDN_HOSTS,
  ANIXART_SITE_ORIGIN,
  ANIXART_SITE_REFERER,
  BROWSER_UA,
} = require('../cdn-proxy');
const { ANIXART_UA, VIDEO_HOSTS, EMBED_MEDIA_HOSTS } = require('../lib/constants');
const {
  getDynamicMediaHeaders,
  getSourceHeaders,
  hasDynamicMediaHost,
  matchesSourceHost,
} = require('../lib/source-domains.mjs');

function hostMatchesList(host, list) {
  return list.some((h) => host === h || host.endsWith('.' + h));
}

function isTorrServerRequest(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (!matchesSourceHost(parsed.href, 'torrserver')) return false;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost') {
      const configuredBase = (process.env.TORRSERVER_URL || 'http://127.0.0.1:8090').trim().replace(/\/+$/, '');
      if (parsed.origin === configuredBase) return true;
      return /^\/(?:stream|play|torrent|torrents|echo)(?:\/|\?|$)/i.test(parsed.pathname);
    }
    return true;
  } catch {
    return false;
  }
}

function isEmbedMediaReferer(ref) {
  if (!ref || typeof ref !== 'string') return false;
  return /video_ext|videoembed|vkvideo\.ru|ok\.ru\/video|kodikplayer|shell\.php|studiomir|rutube\.ru\/play\/embed|anilib|myvi\.|secvideo1|csst\.online|sstrge|mail\.ru|sovetromantica|aniboom|animego|dreamerscast|sameband|shiza-project|animaunt|anistar|anidub|animejoy|t\.me|telegram\.me/i.test(ref);
}

function upsertHeader(headers, name, value) {
  const lower = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower) { headers[k] = value; return; }
  }
  headers[name] = value;
}

function applyAnixartSiteHeaders(requestHeaders) {
  upsertHeader(requestHeaders, 'Referer', ANIXART_SITE_REFERER);
  upsertHeader(requestHeaders, 'Origin', ANIXART_SITE_ORIGIN);
  upsertHeader(requestHeaders, 'User-Agent', BROWSER_UA);
  upsertHeader(requestHeaders, 'Accept', 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8');
  upsertHeader(requestHeaders, 'Accept-Language', 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7');
  upsertHeader(requestHeaders, 'sec-ch-ua', '"Chromium";v="122", "Not(A:Brand";v="24", "Google Chrome";v="122"');
  upsertHeader(requestHeaders, 'sec-ch-ua-mobile', '?0');
  upsertHeader(requestHeaders, 'sec-ch-ua-platform', '"Windows"');
}

function hostUrlPatterns(hosts) {
  return hosts.flatMap((h) => [`*://*.${h}/*`, `*://${h}/*`]);
}

/** Chromium net::ERR_CERT_DATE_INVALID — просроченный/ещё не начавшийся сертификат. */
const CERT_DATE_INVALID = -201;

function allowExpiredAnixartCdnCerts(ses) {
  ses.setCertificateVerifyProc((request, callback) => {
    const host = String(request?.hostname || '').replace(/^www\./, '').toLowerCase();
    const dateInvalid = Number(request?.errorCode) === CERT_DATE_INVALID
      || /CERT_DATE_INVALID/i.test(String(request?.verificationResult || ''));
    if (dateInvalid && hostMatchesList(host, ANIXART_CDN_HOSTS)) {
      callback(0);
      return;
    }
    callback(-3);
  });
}

function setupSessionRequestHeaders() {
  const { loadExtraVideoHostsFromConfig } = require('../lib/extra-video-hosts');
  loadExtraVideoHostsFromConfig();

  const ses = session.defaultSession;
  allowExpiredAnixartCdnCerts(ses);
  const cdnPatterns = hostUrlPatterns(ANIXART_CDN_HOSTS);
  const videoPatterns = hostUrlPatterns(VIDEO_HOSTS);

  ses.webRequest.onBeforeSendHeaders({ urls: cdnPatterns }, (details, callback) => {
    const requestHeaders = { ...details.requestHeaders };
    applyAnixartSiteHeaders(requestHeaders);
    callback({ requestHeaders });
  });

  ses.webRequest.onBeforeSendHeaders({ urls: videoPatterns }, (details, callback) => {
    let host;
    try { host = new URL(details.url).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { callback({ requestHeaders: details.requestHeaders }); return; }
    // Не трогаем локальный Vite dev-сервер и встроенные локальные страницы, кроме эндпоинтов TorrServer.
    if ((host === '127.0.0.1' || host === 'localhost') && !isTorrServerRequest(details.url)) {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }
    const requestHeaders = { ...details.requestHeaders };
    let preservedReferer = '';
    for (const k of Object.keys(requestHeaders)) {
      if (k.toLowerCase() === 'referer') {
        preservedReferer = requestHeaders[k];
        delete requestHeaders[k];
        break;
      }
    }
    if (preservedReferer && isEmbedMediaReferer(preservedReferer)) {
      upsertHeader(requestHeaders, 'Referer', preservedReferer);
    } else if (host === 'video.sibnet.ru' || host.endsWith('.sibnet.ru')) {
      upsertHeader(requestHeaders, 'Referer', 'https://video.sibnet.ru/');
    } else if (/^vkvd/i.test(host) || host.includes('vkuservideo')) {
      upsertHeader(requestHeaders, 'Referer', 'https://vk.com/');
    } else if (host.includes('okcdn') || host.includes('mycdn')) {
      upsertHeader(requestHeaders, 'Referer', 'https://ok.ru/');
    } else if (host.includes('studiomir')) {
      upsertHeader(requestHeaders, 'Referer', 'https://api.studiomir.club/');
    } else if (host.includes('rutube')) {
      upsertHeader(requestHeaders, 'Referer', 'https://rutube.ru/');
    } else if (
      host === 'kodikplayer.com'
      || host === 'kodik.info'
      || host === 'aniqit.com'
      || host === 'anixis.com'
      || host === 'aniqart.com'
      || host.endsWith('.kodikplayer.com')
      || host.endsWith('.aniqit.com')
    ) {
      // Embed из player.html (127.0.0.1) без Referer → Kodik 500; как на anixart.tv.
      upsertHeader(requestHeaders, 'Referer', ANIXART_SITE_REFERER);
      upsertHeader(requestHeaders, 'User-Agent', BROWSER_UA);
    } else if (host.endsWith('kodik-cdn.com') || host.includes('kodik-storage') || host.includes('solodcdn') || host.includes('zerocdn') || host.includes('animedia')) {
      upsertHeader(requestHeaders, 'Referer', 'https://kodikplayer.com/');
      // Progressive /s/m/ edges на solodcdn стабильнее с браузерным UA (как SwiftPlayer).
      upsertHeader(requestHeaders, 'User-Agent', BROWSER_UA);
    } else if (host.includes('mail.ru') || host.includes('imgsmail')) {
      upsertHeader(requestHeaders, 'Referer', 'https://my.mail.ru/');
    } else if (host.includes('myvi')) {
      upsertHeader(requestHeaders, 'Referer', preservedReferer || 'https://www.myvi.top/');
    } else if (/secvideo1|csst\.online|sstrge/.test(host)) {
      upsertHeader(requestHeaders, 'Referer', preservedReferer || 'https://secvideo1.online/');
    } else if (matchesSourceHost(host, 'sovetromantica')) {
      upsertHeader(requestHeaders, 'Referer', preservedReferer || getSourceHeaders('sovetromantica').Referer);
    } else if (matchesSourceHost(host, 'animego')) {
      const animegoHeaders = getSourceHeaders('animego');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || animegoHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', animegoHeaders.Origin);
    } else if (matchesSourceHost(host, 'aniboom')) {
      const aniboomHeaders = getSourceHeaders('aniboom');
      const animegoHeaders = getSourceHeaders('animego');
      const isEmbedPage = /\/embed\//i.test(details.url);
      upsertHeader(requestHeaders, 'Referer', isEmbedPage ? (preservedReferer || animegoHeaders.Referer) : aniboomHeaders.Referer);
      if (!isEmbedPage) upsertHeader(requestHeaders, 'Origin', aniboomHeaders.Origin);
    } else if (matchesSourceHost(host, 'dreamcast')) {
      const dreamcastHeaders = getSourceHeaders('dreamcast');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || dreamcastHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', dreamcastHeaders.Origin);
    } else if (matchesSourceHost(host, 'sameband')) {
      const samebandHeaders = getSourceHeaders('sameband');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || samebandHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', samebandHeaders.Origin);
    } else if (matchesSourceHost(host, 'shiza')) {
      const shizaHeaders = getSourceHeaders('shiza');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || shizaHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', shizaHeaders.Origin);
    } else if (matchesSourceHost(host, 'animaunt')) {
      const animauntHeaders = getSourceHeaders('animaunt');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || animauntHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', animauntHeaders.Origin);
    } else if (matchesSourceHost(host, 'anistar')) {
      const anistarHeaders = getSourceHeaders('anistar');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || anistarHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', anistarHeaders.Origin);
    } else if (matchesSourceHost(host, 'anidub')) {
      const anidubHeaders = getSourceHeaders('anidub');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || anidubHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', anidubHeaders.Origin);
    } else if (matchesSourceHost(host, 'animejoy')) {
      const animejoyHeaders = getSourceHeaders('animejoy');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || animejoyHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', animejoyHeaders.Origin);
    } else if (matchesSourceHost(host, 'telegram')) {
      const telegramHeaders = getSourceHeaders('telegram');
      upsertHeader(requestHeaders, 'Referer', preservedReferer || telegramHeaders.Referer);
      upsertHeader(requestHeaders, 'Origin', telegramHeaders.Origin);
    } else if (isTorrServerRequest(details.url)) {
      const torrHeaders = getSourceHeaders('torrserver');
      if (torrHeaders.Referer) upsertHeader(requestHeaders, 'Referer', preservedReferer || torrHeaders.Referer);
      if (torrHeaders.Origin) upsertHeader(requestHeaders, 'Origin', torrHeaders.Origin);
    } else if (host.includes('libria') || host.includes('anilib')) {
      upsertHeader(requestHeaders, 'Referer', preservedReferer || details.referrer || 'https://anilibria.top/');
    } else if (host === 'cdnlibs.org' || host.endsWith('.cdnlibs.org') || host === 'imglib.info' || host.endsWith('.imglib.info')) {
      upsertHeader(requestHeaders, 'Site-Id', '5');
      upsertHeader(requestHeaders, 'Origin', 'animelib.org');
      upsertHeader(requestHeaders, 'Referer', 'animelib.org');
      upsertHeader(requestHeaders, 'X-Requested-With', 'XMLHttpRequest');
      upsertHeader(requestHeaders, 'Accept-Encoding', 'identity');
      upsertHeader(requestHeaders, 'User-Agent', 'LibAppC/2.0.2 (Android 13; 2201116PG; POCO veux; ru) Complete/3066669');
    } else if (preservedReferer) {
      upsertHeader(requestHeaders, 'Referer', preservedReferer);
    }
    const useBrowserUa =
      host === 'kodikplayer.com'
      || host.includes('sibnet')
      || host.includes('solodcdn')
      || host.includes('kodik-storage')
      || host.endsWith('kodik-cdn.com')
      || host.includes('zerocdn')
      || host.includes('animedia')
      || host.includes('rutube')
      || host.includes('okcdn')
      || host.includes('vkuservideo')
      || host.includes('userapi')
      || host.includes('mycdn')
      || host.includes('studiomir')
      || host.includes('mail.ru')
      || host.includes('imgsmail')
      || host.includes('myvi')
      || /secvideo1|csst\.online|sstrge/.test(host)
      || matchesSourceHost(host, 'sovetromantica')
      || matchesSourceHost(host, 'aniboom')
      || matchesSourceHost(host, 'animego')
      || matchesSourceHost(host, 'dreamcast')
      || matchesSourceHost(host, 'sameband')
      || matchesSourceHost(host, 'shiza')
      || matchesSourceHost(host, 'animaunt')
      || matchesSourceHost(host, 'anistar')
      || matchesSourceHost(host, 'anidub')
      || matchesSourceHost(host, 'animejoy')
      || matchesSourceHost(host, 'telegram')
      || isTorrServerRequest(details.url);
    if (useBrowserUa) {
      upsertHeader(requestHeaders, 'User-Agent', BROWSER_UA);
    } else if (host === 'cdnlibs.org' || host.endsWith('.cdnlibs.org') || host === 'imglib.info' || host.endsWith('.imglib.info')) {
      upsertHeader(requestHeaders, 'User-Agent', 'LibAppC/2.0.2 (Android 13; 2201116PG; POCO veux; ru) Complete/3066669');
    } else {
      upsertHeader(requestHeaders, 'User-Agent', ANIXART_UA);
      upsertHeader(requestHeaders, 'sec-ch-ua', '"AnixartApp"');
      upsertHeader(requestHeaders, 'sec-ch-ua-mobile', '?1');
      upsertHeader(requestHeaders, 'sec-ch-ua-platform', 'Android');
    }
    callback({ requestHeaders });
  });

  ses.webRequest.onHeadersReceived({ urls: videoPatterns }, (details, callback) => {
    let host;
    let hostname;
    try {
      const u = new URL(details.url);
      host = u.host.replace(/^www\./, '');
      hostname = u.hostname.replace(/^www\./, '').toLowerCase();
    } catch (_) { callback({ responseHeaders: details.responseHeaders }); return; }
    if ((hostname === '127.0.0.1' || hostname === 'localhost') && !isTorrServerRequest(details.url)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    if (hostMatchesList(host, EMBED_MEDIA_HOSTS)) {
      const rutubeCdn = host.endsWith('.rutube.ru') && host !== 'rutube.ru' && host !== 'www.rutube.ru';
      if (!rutubeCdn) {
        callback({ responseHeaders: details.responseHeaders });
        return;
      }
    }
    // Sibnet iframe ходит на cvt*.sibnet.ru/sbcount с credentials — wildcard CORS ломает запрос.
    if (/^cvt\d*\.sibnet\.ru$/i.test(host) || /\/sbcount(?:\?|$)/i.test(details.url)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const responseHeaders = { ...details.responseHeaders };
    upsertHeader(responseHeaders, 'Access-Control-Allow-Origin', '*');
    upsertHeader(responseHeaders, 'Access-Control-Allow-Headers', '*');
    callback({ responseHeaders });
  });

  // FetchAApp / выученные CDN: Referer страницы + CORS, иначе HLS падает.
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const { getExternalPlayContext } = require('../lib/external-play');
    const { hostIsExtraVideoHost } = require('../lib/extra-video-hosts');
    const ctx = getExternalPlayContext();
    let host;
    try { host = new URL(details.url).hostname.replace(/^www\./, '').toLowerCase(); } catch {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }
    if (host === 'alloha.yani.tv' && details.resourceType === 'subFrame') {
      const requestHeaders = { ...details.requestHeaders };
      upsertHeader(requestHeaders, 'Referer', 'https://yani.tv/');
      callback({ requestHeaders });
      return;
    }
    const current = !!(ctx?.host && (
      host === ctx.host || host.endsWith('.' + ctx.host) || ctx.host.endsWith('.' + host)
    ));
    const dynHeaders = getDynamicMediaHeaders(host);
    const extra = hostIsExtraVideoHost(host);
    if ((!ctx?.referer && !dynHeaders) || (!current && !extra && !dynHeaders)) {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }
    const requestHeaders = { ...details.requestHeaders };
    if (dynHeaders?.Referer) upsertHeader(requestHeaders, 'Referer', dynHeaders.Referer);
    else if (ctx?.referer) upsertHeader(requestHeaders, 'Referer', ctx.referer);
    if (dynHeaders?.Origin) upsertHeader(requestHeaders, 'Origin', dynHeaders.Origin);
    if (dynHeaders?.['User-Agent']) upsertHeader(requestHeaders, 'User-Agent', dynHeaders['User-Agent']);
    callback({ requestHeaders });
  });

  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    let host;
    try { host = new URL(details.url).host.replace(/^www\./, '').toLowerCase(); } catch {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    if (hostMatchesList(host, EMBED_MEDIA_HOSTS)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const { getExternalPlayContext } = require('../lib/external-play');
    const { hostIsExtraVideoHost } = require('../lib/extra-video-hosts');
    const ctx = getExternalPlayContext();
    const current = !!(ctx?.host && (
      host === ctx.host || host.endsWith('.' + ctx.host) || ctx.host.endsWith('.' + host)
    ));
    if (
      !current
      && !hostIsExtraVideoHost(host)
      && !hasDynamicMediaHost(host)
      && !matchesSourceHost(host, 'aniboom')
      && !matchesSourceHost(host, 'dreamcast')
      && !matchesSourceHost(host, 'sameband')
      && !matchesSourceHost(host, 'shiza')
      && !matchesSourceHost(host, 'animaunt')
      && !matchesSourceHost(host, 'anistar')
      && !matchesSourceHost(host, 'anidub')
      && !matchesSourceHost(host, 'animejoy')
      && !matchesSourceHost(host, 'telegram')
      && !isTorrServerRequest(details.url)
    ) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const responseHeaders = { ...details.responseHeaders };
    upsertHeader(responseHeaders, 'Access-Control-Allow-Origin', '*');
    upsertHeader(responseHeaders, 'Access-Control-Allow-Headers', '*');
    callback({ responseHeaders });
  });
}

module.exports = { setupSessionRequestHeaders };
