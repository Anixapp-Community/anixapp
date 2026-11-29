'use strict';

const { Readable } = require('stream');
const { VIDEO_HOSTS } = require('./constants');
const { cookieForUrl } = require('./playback-cookies');
const {
  getDynamicMediaHeaders,
  getDynamicMediaOrigin,
  getSourceHeaders,
  getSourceHosts,
  matchesSourceHost,
} = require('./source-domains.mjs');

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const EXTRA_MEDIA_HOSTS = [
  'vkuservideo.net',
  'okcdn.ru',
  'userapi.com',
  'mycdn.me',
  'rutubelist.ru',
  'rutube.ru',
  'kinescope.io',
  'collaps.cc',
  'studiomir.club',
  'animedia.tv',
  'zerocdn.com',
  'imgsmail.ru',
  'mail.ru',
  'myvi.top',
  'myvi.tv',
  'secvideo1.online',
  'csst.online',
  'sstrge.online',
  ...getSourceHosts('sovetromantica'),
  ...getSourceHosts('aniboom'),
  ...getSourceHosts('animego'),
  ...getSourceHosts('dreamcast'),
  ...getSourceHosts('sameband'),
  ...getSourceHosts('shiza'),
  ...getSourceHosts('animaunt'),
  ...getSourceHosts('anistar'),
  ...getSourceHosts('anidub'),
  ...getSourceHosts('animejoy'),
  ...getSourceHosts('telegram'),
  ...getSourceHosts('torrserver'),
];

const ALLOW_HOSTS = [...VIDEO_HOSTS, ...EXTRA_MEDIA_HOSTS];
/** Per-attempt timeout — fail over to another Kodik edge quickly. */
const FETCH_TIMEOUT_ATTEMPT_MS = 14_000;
const FETCH_TIMEOUT_EDGE_MS = 8_000;
/** Max Kodik pN mirrors to try for one client request. */
const SOLOD_MAX_TRIES = 4;
/** Known-good solodcdn progressive edges (same path, different POP). */
const SOLOD_KNOWN_HOSTS = [
  'p12.solodcdn.com',
  'p13.solodcdn.com',
  'p14.solodcdn.com',
];

/** Sticky last-good pN host for this process (avoids flapping). */
let stickySolodHost = null;

function hostAllowed(host) {
  const h = String(host || '').replace(/^www\./, '').toLowerCase();
  if (!h) return false;
  if (ALLOW_HOSTS.some((allowed) => h === allowed || h.endsWith('.' + allowed))) return true;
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
    || matchesSourceHost(h, 'torrserver')
    || getDynamicMediaOrigin(h)
  ) return true;
  try {
    const { hostIsExtraVideoHost } = require('./extra-video-hosts');
    if (hostIsExtraVideoHost(h)) return true;
  } catch { /* ignore */ }
  return false;
}

function isAllowedMediaUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  return hostAllowed(parsed.host);
}

function refererFor(url, overrideRef) {
  if (overrideRef && typeof overrideRef === 'string' && overrideRef.startsWith('http')) {
    return overrideRef;
  }
  const host = (() => {
    try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; }
  })();
  if (host.includes('sibnet')) return url.includes('shell.php') ? url : 'https://video.sibnet.ru/';
  if (host.includes('kodik') || host.includes('solodcdn') || host.includes('kodik-storage') || host.includes('zerocdn')) {
    return 'https://kodikplayer.com/';
  }
  if (host.includes('animedia')) return 'https://kodikplayer.com/';
  if (host.includes('libria') || host.includes('anilib')) return 'https://anilibria.top/';
  if (/^vkvd/i.test(host) || host.includes('vkuservideo')) return 'https://vk.com/';
  if (host.includes('okcdn') || host.includes('mycdn')) return 'https://ok.ru/';
  if (host.includes('studiomir')) return 'https://api.studiomir.club/';
  if (host.includes('rutube')) return 'https://rutube.ru/';
  if (host.includes('mail.ru') || host.includes('imgsmail')) return 'https://my.mail.ru/';
  if (host.includes('myvi')) return 'https://www.myvi.top/';
  if (/secvideo1|csst\.online|sstrge/.test(host)) return 'https://secvideo1.online/';
  const dynHeaders = getDynamicMediaHeaders(host);
  if (dynHeaders?.Referer) return dynHeaders.Referer;
  if (matchesSourceHost(host, 'aniboom')) return getSourceHeaders('aniboom').Referer;
  if (matchesSourceHost(host, 'animego')) return getSourceHeaders('animego').Referer;
  if (matchesSourceHost(host, 'dreamcast')) return getSourceHeaders('dreamcast').Referer;
  if (matchesSourceHost(host, 'sameband')) return getSourceHeaders('sameband').Referer;
  if (matchesSourceHost(host, 'shiza')) return getSourceHeaders('shiza').Referer;
  if (matchesSourceHost(host, 'animaunt')) return getSourceHeaders('animaunt').Referer;
  if (matchesSourceHost(host, 'anistar')) return getSourceHeaders('anistar').Referer;
  if (matchesSourceHost(host, 'anidub')) return getSourceHeaders('anidub').Referer;
  if (matchesSourceHost(host, 'animejoy')) return getSourceHeaders('animejoy').Referer;
  if (matchesSourceHost(host, 'telegram')) return getSourceHeaders('telegram').Referer;
  if (matchesSourceHost(url, 'torrserver')) return getSourceHeaders('torrserver').Referer;
  if (matchesSourceHost(host, 'sovetromantica')) return getSourceHeaders('sovetromantica').Referer;
  if (host.includes('tut-video')) return 'https://player.aksor.tv/';
  return 'https://anixart.tv/';
}

function isKodikCdn(url) {
  try {
    return /solodcdn|kodik-storage|zerocdn|animedia|kodik-cdn/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function toKodikHlsUrl(url) {
  if (!url || /:hls:/i.test(url)) return url;
  try {
    const parsed = new URL(url);
    if (isKodikCdn(url) && /\.mp4$/i.test(parsed.pathname)) {
      parsed.pathname += ':hls:manifest.m3u8';
      return parsed.href;
    }
  } catch { /* keep */ }
  return url;
}

function isKodikEdgeHost(host) {
  const h = String(host || '').replace(/^www\./, '').toLowerCase();
  return /^(bingo|shadow)\.cloud\.solodcdn\.com$/i.test(h);
}

function isShadowHost(url) {
  try {
    return isKodikEdgeHost(new URL(url).hostname) || /^shadow\./i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function isSolodProgressiveHost(host) {
  return /^p\d+\.solodcdn\.com$/i.test(String(host || ''));
}

function withHost(url, host) {
  const u = new URL(url);
  u.hostname = host;
  return u.href;
}

/** Build alternate Kodik progressive CDN URLs (p12/p13/p14…). */
function solodMirrorCandidates(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return [url];
  }
  const host = parsed.hostname.toLowerCase();
  if (!isSolodProgressiveHost(host)) return [url];

  const out = [];
  const addHost = (h) => {
    const hh = String(h || '').toLowerCase();
    if (!isSolodProgressiveHost(hh)) return;
    if (out.some((u) => {
      try { return new URL(u).hostname.toLowerCase() === hh; } catch { return false; }
    })) return;
    out.push(withHost(url, hh));
  };

  if (stickySolodHost) addHost(stickySolodHost);
  addHost(host);
  for (const h of SOLOD_KNOWN_HOSTS) addHost(h);

  const m = host.match(/^p(\d+)\.solodcdn\.com$/i);
  if (m) {
    const n = Number(m[1]);
    for (const d of [1, -1, 2, -2, 3, -3]) {
      const nn = n + d;
      if (nn >= 1 && nn <= 40) addHost(`p${nn}.solodcdn.com`);
    }
  }

  return out.slice(0, SOLOD_MAX_TRIES);
}

function shouldFailoverStatus(status) {
  if (!status) return true;
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function rememberSolodHost(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (isSolodProgressiveHost(h)) stickySolodHost = h;
  } catch { /* ignore */ }
}

/** Rewrite absolute pN.solodcdn.com → sticky host so HLS keeps hitting the good edge. */
function pinSolodHostsInPlaylist(text, stickyHost) {
  if (!stickyHost || !text) return text;
  return String(text).replace(/https?:\/\/p\d+\.solodcdn\.com/gi, `https://${stickyHost}`);
}

function proxyPath(targetUrl, ref, cookie) {
  const prefix = process.env.ANIX_MEDIA_PROXY_PREFIX || '/__anix/media';
  let p = `${prefix}?u=${encodeURIComponent(targetUrl)}`;
  if (ref && typeof ref === 'string' && ref.startsWith('http')) {
    p += `&ref=${encodeURIComponent(ref)}`;
  }
  if (cookie) p += `&ck=${encodeURIComponent(cookie)}`;
  return p;
}

function rewriteM3u8(text, baseUrl, ref, cookie) {
  const resolve = (raw) => {
    try {
      return new URL(raw, baseUrl).href;
    } catch {
      return raw;
    }
  };
  const rewriteUriAttr = (line) => line.replace(/URI="([^"]+)"/gi, (_, u) => {
    const abs = resolve(u);
    return `URI="${isAllowedMediaUrl(abs) ? proxyPath(abs, ref, cookie) : abs}"`;
  });

  return text.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('#')) return rewriteUriAttr(line);
    const abs = resolve(trimmed);
    return isAllowedMediaUrl(abs) ? proxyPath(abs, ref, cookie) : trimmed;
  }).join('\n');
}

function isPlaylistUrl(url, contentType) {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('mpegurl') || ct.includes('x-mpegurl')) return true;
  if (/\.m3u8(\?|$)/i.test(url) || /:hls:(manifest|hls)\.m3u8/i.test(url)) return true;
  if (/okcdn\.ru/i.test(url) && /\/video\/?(\?|$)/i.test(url)) return true;
  return false;
}

function isDashManifestUrl(url, contentType) {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('dash+xml')) return true;
  return /\.mpd(?:[?#]|$)/i.test(url);
}

function rewriteMpd(text, baseUrl, ref, cookie) {
  const toProxy = (raw) => {
    try {
      const abs = new URL(raw, baseUrl).href;
      if (!isAllowedMediaUrl(abs)) return raw;
      return proxyPath(abs, ref, cookie).replace(/%24([A-Za-z0-9_%-]+)%24/g, '$$$1$$');
    } catch {
      return raw;
    }
  };
  return String(text)
    .replace(/(initialization|media)="([^"]+)"/gi, (_, attr, val) => `${attr}="${toProxy(val)}"`)
    .replace(/<BaseURL>([^<]+)<\/BaseURL>/gi, (_, val) => `<BaseURL>${toProxy(val.trim())}</BaseURL>`);
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
  };
}

async function drain(res) {
  try { await res.arrayBuffer(); } catch { /* ignore */ }
}

async function fetchOnce(url, method, headers, clientSignal) {
  let timeoutMs = FETCH_TIMEOUT_ATTEMPT_MS;
  try {
    if (isKodikEdgeHost(new URL(url).hostname)) timeoutMs = FETCH_TIMEOUT_EDGE_MS;
  } catch { /* keep default */ }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('TimeoutError', 'TimeoutError')), timeoutMs);
  const onClientAbort = () => controller.abort(clientSignal?.reason);
  if (clientSignal) {
    if (clientSignal.aborted) {
      clearTimeout(timer);
      controller.abort(clientSignal.reason);
    } else {
      clientSignal.addEventListener('abort', onClientAbort, { once: true });
    }
  }
  try {
    const res = await fetch(url, {
      method,
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function fetchMedia(url, method, headers, hops = 0, clientSignal = null) {
  if (hops > 6) throw new Error('Too many redirects');
  const res = await fetchOnce(url, method, headers, clientSignal);
  if (![301, 302, 303, 307, 308].includes(res.status)) return { res, finalUrl: url };

  const loc = res.headers.get('location');
  await drain(res);
  if (!loc) return { res, finalUrl: url };

  let next;
  try { next = new URL(loc, url).href; } catch { next = loc; }
  if (!isAllowedMediaUrl(next)) throw new Error('Redirect host not allowed');

  // edge (bingo/shadow) с части сетей недоступен — пусть вызывающий код сменит pN-зеркало
  if (isKodikEdgeHost(new URL(next).hostname) && isKodikCdn(url)) {
    throw new Error('Kodik CDN edge unreachable');
  }

  // shadow.* — пробуем HLS на origin (legacy)
  if (isShadowHost(next) && isKodikCdn(url)) {
    const hls = toKodikHlsUrl(url);
    if (hls && hls !== url) return fetchMedia(hls, method, headers, hops + 1, clientSignal);
  }

  return fetchMedia(next, method, headers, hops + 1, clientSignal);
}

/**
 * Try URL (+ Kodik pN mirrors). Returns first 200/206, or null.
 * Network / 5xx / edge-unreachable → next mirror (client never sees mid-hop 502).
 */
async function fetchMediaResilient(url, method, headers, clientSignal = null) {
  const candidates = solodMirrorCandidates(url);
  let lastErr = null;
  let lastStatus = 0;

  for (const cand of candidates) {
    try {
      const { res, finalUrl } = await fetchMedia(cand, method, headers, 0, clientSignal);
      if (res.ok || res.status === 206) {
        rememberSolodHost(cand);
        rememberSolodHost(finalUrl);
        return { res, finalUrl: finalUrl || cand, usedUrl: cand };
      }
      lastStatus = res.status;
      if (!shouldFailoverStatus(res.status)) {
        // Hard 4xx (404 etc.) — no point cycling mirrors.
        return { res, finalUrl: finalUrl || cand, usedUrl: cand };
      }
      await drain(res);
    } catch (err) {
      lastErr = err;
      if (clientSignal?.aborted) break;
      // try next mirror
    }
  }

  if (lastErr) throw lastErr;
  if (lastStatus) {
    // All mirrors returned retryable statuses — synthesize failure for caller.
    throw new Error(`Upstream status ${lastStatus}`);
  }
  throw new Error('Upstream fetch failed');
}

const ANIME_LIB_UA =
  'LibAppC/2.0.2 (Android 13; 2201116PG; POCO veux; ru) Complete/3066669';

function isAnimeLibMediaHost(host) {
  const h = String(host || '').replace(/^www\./, '').toLowerCase();
  return h === 'cdnlibs.org' || h.endsWith('.cdnlibs.org') || h === 'imglib.info' || h.endsWith('.imglib.info');
}

function originFor(url) {
  let host;
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
  const dynHeaders = getDynamicMediaHeaders(host);
  if (dynHeaders?.Origin) return dynHeaders.Origin;
  for (const id of ['aniboom', 'animego', 'dreamcast', 'sameband', 'shiza', 'animaunt', 'anistar', 'anidub', 'animejoy', 'telegram', 'torrserver']) {
    if (matchesSourceHost(url, id)) return getSourceHeaders(id).Origin || '';
  }
  return '';
}

function mediaRequestHeaders(url, refOverride) {
  let host = '';
  try { host = new URL(url).host; } catch { /* ignore */ }
  if (isAnimeLibMediaHost(host)) {
    return {
      Accept: '*/*;q=0.8',
      'Site-Id': '5',
      Origin: 'animelib.org',
      Referer: 'animelib.org',
      'User-Agent': ANIME_LIB_UA,
      'X-Requested-With': 'XMLHttpRequest',
      'Accept-Encoding': 'identity',
    };
  }
  const origin = originFor(url);
  return {
    'User-Agent': BROWSER_UA,
    Referer: refererFor(url, refOverride),
    ...(origin ? { Origin: origin } : {}),
    Accept: '*/*',
  };
}

async function proxyMediaRequest(req, res, targetUrl, refOverride, cookieOverride) {
  if (!isAllowedMediaUrl(targetUrl)) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders() });
    res.end(JSON.stringify({ ok: false, error: 'Host not allowed' }));
    return;
  }

  const preferred = toKodikHlsUrl(targetUrl);
  const cookie = cookieForUrl(preferred, cookieOverride);
  const headers = mediaRequestHeaders(preferred, refOverride);
  if (cookie) headers.Cookie = cookie;
  if (req.headers.range) headers.Range = req.headers.range;

  const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
  const clientAbort = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) clientAbort.abort();
  });
  let upstream;
  let finalUrl;
  try {
    let got = await fetchMediaResilient(preferred, method, headers, clientAbort.signal);
    // If HLS rewrite failed with hard 4xx, try original non-HLS URL once.
    if ((!got.res.ok && got.res.status !== 206) && preferred !== targetUrl) {
      await drain(got.res);
      got = await fetchMediaResilient(targetUrl, method, headers, clientAbort.signal);
    }
    upstream = got.res;
    finalUrl = got.finalUrl || preferred;
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    res.writeHead(timedOut ? 504 : 502, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders() });
    res.end(JSON.stringify({ ok: false, error: timedOut ? 'Upstream timeout' : String(err?.message || err) }));
    return;
  }

  const ct = upstream.headers.get('content-type') || '';

  if (upstream.ok && isPlaylistUrl(finalUrl, ct) && req.method !== 'HEAD') {
    let text = await upstream.text();
    if (stickySolodHost) {
      text = pinSolodHostsInPlaylist(text, stickySolodHost);
      try {
        const base = new URL(finalUrl);
        if (isSolodProgressiveHost(base.hostname)) {
          base.hostname = stickySolodHost;
          finalUrl = base.href;
        }
      } catch { /* keep */ }
    }
    const rewritten = rewriteM3u8(text, finalUrl, refOverride, cookie);
    res.writeHead(200, {
      ...corsHeaders(),
      'Content-Type': 'application/vnd.apple.mpegurl',
      'Cache-Control': 'no-store',
    });
    res.end(rewritten);
    return;
  }

  if (upstream.ok && isDashManifestUrl(finalUrl, ct) && req.method !== 'HEAD') {
    const text = await upstream.text();
    const rewritten = rewriteMpd(text, finalUrl, refOverride, cookie);
    res.writeHead(200, {
      ...corsHeaders(),
      'Content-Type': 'application/dash+xml',
      'Cache-Control': 'no-store',
    });
    res.end(rewritten);
    return;
  }

  // Non-OK after resilient fetch (hard 4xx) — forward status.
  if (!upstream.ok && upstream.status !== 206) {
    const body = Buffer.from(await upstream.arrayBuffer().catch(() => new ArrayBuffer(0)));
    res.writeHead(upstream.status, {
      ...corsHeaders(),
      'Content-Type': ct || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(body);
    return;
  }

  const out = { ...corsHeaders() };
  if (ct) out['Content-Type'] = ct;
  const cr = upstream.headers.get('content-range');
  if (cr) out['Content-Range'] = cr;
  const cl = upstream.headers.get('content-length');
  // Progressive video (<video src>) requires Content-Length to advertise seekable byte bounds;
  // omit it on generic HLS/stream piping so mid-body abort retries cleanly.
  if (cl && (upstream.status === 206 || cr || req.method === 'HEAD' || /^video\/(mp4|webm|quicktime|x-matroska)/i.test(ct))) {
    out['Content-Length'] = cl;
  }
  const ar = upstream.headers.get('accept-ranges');
  out['Accept-Ranges'] = /\bbytes\b/i.test(ar || '') ? 'bytes' : (ar || 'bytes');
  const cd = upstream.headers.get('content-disposition');
  if (cd) out['Content-Disposition'] = cd;

  res.writeHead(upstream.status, out);
  if (req.method === 'HEAD' || !upstream.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(upstream.body);
  nodeStream.on('error', () => {
    try { res.destroy(); } catch { /* ignore */ }
  });
  res.on('close', () => {
    try { nodeStream.destroy(); } catch { /* ignore */ }
  });
  nodeStream.pipe(res);
}

function fetchMediaProbe(url, options) {
  if (!isAllowedMediaUrl(url)) throw new Error('Media probe host not allowed');
  return fetch(url, {
    ...options,
    headers: { ...mediaRequestHeaders(url), ...options.headers },
  });
}

module.exports = {
  hostAllowed,
  isAllowedMediaUrl,
  proxyPath,
  rewriteM3u8,
  proxyMediaRequest,
  fetchMediaProbe,
  corsHeaders,
  EXTRA_MEDIA_HOSTS,
  solodMirrorCandidates,
  toKodikHlsUrl,
};
