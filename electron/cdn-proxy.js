'use strict';

const { protocol, nativeImage } = require('electron');

const ANIXART_SITE_ORIGIN = 'https://anixart.tv';
const ANIXART_SITE_REFERER = `${ANIXART_SITE_ORIGIN}/`;
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const ANIXART_CDN_HOSTS = ['anixmirai.com', 'anixart.tv', 'anixsekai.com'];

const CACHE_MAX = 192;
const CACHE_MAX_BYTES = 48 * 1024 * 1024;
const CACHE_MAX_ENTRY_BYTES = 4 * 1024 * 1024;
const THUMB_CACHE_MAX = 256;
const THUMB_CACHE_MAX_BYTES = 24 * 1024 * 1024;
const CACHE_TTL_MS = 60 * 60 * 1000;
/** Сколько раз пробовать зеркало / origin / relay при полном провале. */
const CDN_FETCH_ATTEMPTS = 3;
const CDN_FETCH_BASE_MS = 280;
/** После сбоя прямого CDN — не долбить заблокированный хост (zapret/DPI). */
const CDN_ROUTE_TTL_MS = 15 * 60 * 1000;
/** Пустышка hotlink-защиты / оборванный ответ — как в Android CdnBridge. */
const CDN_DUMMY_MIN_BYTES = 400;
const CDN_MIRROR_TIMEOUT_MS = 8_000;
const CDN_ORIGIN_TIMEOUT_MS = 5_000;
/** @type {Map<string, { buffer: Buffer, mimeType: string, ts: number }>} */
const cache = new Map();
let cacheBytes = 0;
/** @type {Map<string, { buffer: Buffer, mimeType: string, ts: number }>} */
const thumbnailCache = new Map();
let thumbnailCacheBytes = 0;

/** Ограничение параллельных загрузок CDN: сотни обложек разом рвут сокеты и дают 502. */
const CDN_MAX_CONCURRENCY = Math.max(1, Number(process.env.ANIX_CDN_CONCURRENCY) || 8);
let cdnActive = 0;
/** @type {Array<() => void>} */
const cdnWaiters = [];
/** @type {Map<string, Promise<any>>} */
const cdnInflight = new Map();
/** @type {Map<string, { error: Error, until: number }>} */
const cdnFailures = new Map();
const CDN_FAILURE_TTL_MS = 20_000;

function acquireCdnSlot() {
  if (cdnActive < CDN_MAX_CONCURRENCY) {
    cdnActive += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => cdnWaiters.push(resolve));
}

function releaseCdnSlot() {
  const next = cdnWaiters.shift();
  if (next) next();
  else cdnActive = Math.max(0, cdnActive - 1);
}
/** @type {'auto' | 'mirror' | 'direct' | 'relay'} */
let cdnRoute = 'auto';
let cdnRouteUntil = 0;
/** @type {{ info?: Function, warn?: Function, error?: Function } | null} */
let cdnLogger = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHttpFetcher() {
  try {
    const { session } = require('electron');
    if (typeof session?.defaultSession?.fetch === 'function') {
      return session.defaultSession.fetch.bind(session.defaultSession);
    }
  } catch {
    /* renderer-less / tests */
  }
  return fetch;
}

/**
 * Chromium session.fetch падает на просроченном LE (CERT_DATE / ERR_FAILED).
 * Node https с допуском только просроченного сертификата (цепочка и хост проверяются).
 */
let cdnHttpsAgent = null;
function getCdnHttpsAgent() {
  if (!cdnHttpsAgent) {
    const { ExpiredCertTolerantAgent } = require('./lib/tls-expired-tolerant');
    cdnHttpsAgent = new ExpiredCertTolerantAgent({ keepAlive: true });
  }
  return cdnHttpsAgent;
}

function nodeCdnGet(url, headers, timeoutMs, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (err) {
      reject(err);
      return;
    }
    const lib = parsed.protocol === 'http:' ? require('http') : require('https');
    const req = lib.get(url, {
      headers,
      timeout: timeoutMs,
      agent: parsed.protocol === 'http:' ? undefined : getCdnHttpsAgent(),
    }, (res) => {
      const loc = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && loc && redirectsLeft > 0) {
        res.resume();
        const next = new URL(loc, url).toString();
        nodeCdnGet(next, headers, timeoutMs, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`CDN HTTP ${res.statusCode} for ${url}`));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          mimeType: String(res.headers['content-type'] || '').split(';')[0].trim() || guessMime(url),
          buffer: Buffer.concat(chunks),
        });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => {
      req.destroy();
      const err = new Error(`timeout after ${timeoutMs}ms`);
      err.name = 'TimeoutError';
      reject(err);
    });
    req.on('error', reject);
  });
}

function hostMatchesList(host, list) {
  return list.some((h) => host === h || host.endsWith('.' + h));
}

function isAnixartCdnUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return hostMatchesList(host, ANIXART_CDN_HOSTS);
  } catch {
    return false;
  }
}

function buildMirrorUrl(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host.startsWith('mirror-') || host.startsWith('mirror.')) return parsed.toString();
    const parts = host.split('.');
    parsed.hostname = parts.length > 2
      ? `mirror-${parts[0]}.${parts.slice(1).join('.')}`
      : `mirror.${host}`;
    return parsed.toString();
  } catch {
    return url;
  }
}

function guessMime(url) {
  const lower = url.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/jpeg';
}

function trimCache() {
  const now = Date.now();
  for (const [k, v] of cache) {
    if (now - v.ts >= CACHE_TTL_MS) {
      cacheBytes -= v.buffer?.length || 0;
      cache.delete(k);
    }
  }
  while (cache.size > CACHE_MAX || cacheBytes > CACHE_MAX_BYTES) {
    const first = cache.keys().next().value;
    if (first == null) break;
    const removed = cache.get(first);
    cacheBytes -= removed?.buffer?.length || 0;
    cache.delete(first);
  }
  if (cacheBytes < 0) cacheBytes = 0;
}

function trimThumbnailCache() {
  const now = Date.now();
  for (const [k, v] of thumbnailCache) {
    if (now - v.ts >= CACHE_TTL_MS) {
      thumbnailCacheBytes -= v.buffer?.length || 0;
      thumbnailCache.delete(k);
    }
  }
  while (thumbnailCache.size > THUMB_CACHE_MAX || thumbnailCacheBytes > THUMB_CACHE_MAX_BYTES) {
    const first = thumbnailCache.keys().next().value;
    if (first == null) break;
    const removed = thumbnailCache.get(first);
    thumbnailCacheBytes -= removed?.buffer?.length || 0;
    thumbnailCache.delete(first);
  }
  if (thumbnailCacheBytes < 0) thumbnailCacheBytes = 0;
}

function createThumbnail(buffer, width, height) {
  const image = nativeImage.createFromBuffer(buffer);
  if (image.isEmpty()) throw new Error('CDN image decode failed');

  const dimensions = image.getSize();
  const sourceRatio = dimensions.width / dimensions.height;
  const targetRatio = width / height;
  const cropWidth = sourceRatio > targetRatio
    ? Math.round(dimensions.height * targetRatio)
    : dimensions.width;
  const cropHeight = sourceRatio > targetRatio
    ? dimensions.height
    : Math.round(dimensions.width / targetRatio);
  const cropped = image.crop({
    x: Math.floor((dimensions.width - cropWidth) / 2),
    y: Math.floor((dimensions.height - cropHeight) / 2),
    width: cropWidth,
    height: cropHeight,
  });
  // Не апскейлим маленькие исходники — только аккуратно уменьшаем крупные
  if (cropWidth <= width && cropHeight <= height) {
    return cropped.toJPEG(88);
  }
  // JPEG: меньше PNG при постерах, качество достаточно для превью
  return cropped.resize({ width, height, quality: 'better' }).toJPEG(88);
}

function getThumbnail(url, sourceBuffer, width, height) {
  const key = `${url}|${width}x${height}|jpg88`;
  const cached = thumbnailCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached;

  const entry = {
    buffer: createThumbnail(sourceBuffer, width, height),
    mimeType: 'image/jpeg',
    ts: Date.now(),
  };
  const prev = thumbnailCache.get(key);
  if (prev) thumbnailCacheBytes -= prev.buffer?.length || 0;
  thumbnailCache.set(key, entry);
  thumbnailCacheBytes += entry.buffer?.length || 0;
  trimThumbnailCache();
  return entry;
}

function cacheEntry(url, buffer, mimeType) {
  const entry = { buffer, mimeType, ts: Date.now() };
  const size = buffer?.length || 0;
  const lowerMime = String(mimeType || '').toLowerCase();
  // Не держим в RAM видео-баннеры (.mp4/.webm) и файлы больше 4 МБ
  if (lowerMime.startsWith('video/') || /\.(mp4|webm|m4v)(\?|$)/i.test(url) || size > CACHE_MAX_ENTRY_BYTES) {
    return entry;
  }
  const prev = cache.get(url);
  if (prev) cacheBytes -= prev.buffer?.length || 0;
  cache.set(url, entry);
  cacheBytes += size;
  trimCache();
  return entry;
}

function isDummyCdnBody(buffer) {
  return !buffer || buffer.length < CDN_DUMMY_MIN_BYTES;
}

function isTimeoutErr(err) {
  const name = err && typeof err === 'object' ? String(err.name || '') : '';
  const msg = String(err?.message || err || '');
  return name === 'TimeoutError' || name === 'AbortError' || /timeout|aborted|abort/i.test(msg);
}

function readPersistedCdnRoute() {
  try {
    const { getRawConfig } = require('./lib/config-store');
    const r = getRawConfig()?.cdnRoute;
    // relay больше не sticky: бэкап часто висит, а прямой CDN у нас живой.
    if (r === 'mirror' || r === 'direct') return r;
  } catch {
    /* app not ready */
  }
  return 'auto';
}

function persistCdnRoute(route) {
  if (route === 'relay') {
    cdnRoute = 'auto';
    cdnRouteUntil = 0;
    return;
  }
  if (route !== 'mirror' && route !== 'direct') return;
  const changed = cdnRoute !== route;
  cdnRoute = route;
  cdnRouteUntil = Date.now() + CDN_ROUTE_TTL_MS;
  if (!changed) return;
  try {
    const { saveConfig } = require('./lib/config-store');
    saveConfig({ cdnRoute: route });
  } catch {
    /* ignore */
  }
  cdnLogger?.info?.('cdn', `using ${route} route`);
}

function currentCdnRoute() {
  if ((cdnRoute === 'mirror' || cdnRoute === 'direct' || cdnRoute === 'relay')
    && Date.now() < cdnRouteUntil) {
    return cdnRoute;
  }
  const persisted = readPersistedCdnRoute();
  cdnRoute = persisted;
  if (persisted !== 'auto') cdnRouteUntil = Date.now() + CDN_ROUTE_TTL_MS;
  return persisted;
}

let originBlockedUntil = 0;
let mirrorBlockedUntil = 0;

async function fetchCdnAssetDirect(url, _httpFetch, headers, timeoutMs) {
  const response = await nodeCdnGet(url, headers, timeoutMs);
  if (isDummyCdnBody(response.buffer)) {
    throw new Error(`CDN dummy/empty body (${response.buffer.length}b) for ${url}`);
  }
  return cacheEntry(url, response.buffer, response.mimeType || guessMime(url));
}

async function fetchCdnAssetInner(url) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached;
  }

  const headers = {
    Referer: ANIXART_SITE_REFERER,
    Origin: ANIXART_SITE_ORIGIN,
    'User-Agent': BROWSER_UA,
    Accept: 'application/json,text/json,image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
  };

  const httpFetch = getHttpFetcher();
  const mirror = buildMirrorUrl(url);
  const hasMirror = Boolean(mirror && mirror !== url);
  let lastError = null;

  const loadDirect = (target, timeoutMs) => fetchCdnAssetDirect(target, httpFetch, headers, timeoutMs);

  for (let attempt = 0; attempt < CDN_FETCH_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await sleep(Math.min(4_000, CDN_FETCH_BASE_MS * 2 ** (attempt - 1)));
    }

    const route = currentCdnRoute();
    /** @type {Promise<{ via: 'mirror' | 'direct', value: { buffer: Buffer, mimeType: string, ts: number } }>[]} */
    const raced = [];

    const originBlocked = Date.now() < originBlockedUntil;
    const mirrorBlocked = Date.now() < mirrorBlockedUntil;

    const pushMirror = () => {
      if (!hasMirror || mirrorBlocked) return;
      raced.push(
        loadDirect(mirror, CDN_MIRROR_TIMEOUT_MS)
          .then((value) => {
            mirrorBlockedUntil = 0;
            return { via: 'mirror', value };
          })
          .catch((err) => {
            if (isTimeoutErr(err)) mirrorBlockedUntil = Date.now() + CDN_ROUTE_TTL_MS;
            throw err;
          }),
      );
    };
    const pushOrigin = () => {
      if (originBlocked) return;
      raced.push(
        loadDirect(url, CDN_ORIGIN_TIMEOUT_MS)
          .then((value) => {
            originBlockedUntil = 0;
            return { via: 'direct', value };
          })
          .catch((err) => {
            // Любой провал origin (502/DPI/dummy) — дальше предпочитаем зеркало.
            originBlockedUntil = Date.now() + (isTimeoutErr(err) ? CDN_ROUTE_TTL_MS : 45_000);
            throw err;
          }),
      );
    };

    // auto: сначала origin (быстро). После сбоя — зеркало, иначе все 6 попыток
    // долбят мёртвый s.anixmirai.com и отдают 502 в renderer.
    if (route === 'mirror' && !mirrorBlocked) {
      pushMirror();
      pushOrigin();
    } else if (route === 'direct' && !originBlocked) {
      pushOrigin();
      if (attempt > 0) {
        pushMirror();
      }
    } else {
      pushOrigin();
      if (attempt > 0 || originBlocked) {
        pushMirror();
      }
    }

    if (!raced.length) {
      originBlockedUntil = 0;
      mirrorBlockedUntil = 0;
      pushOrigin();
      pushMirror();
    }

    try {
      const winner = await Promise.any(raced);
      persistCdnRoute(winner.via);
      return winner.value;
    } catch (err) {
      const nested = err && typeof err === 'object' && Array.isArray(err.errors) ? err.errors : null;
      lastError = nested?.[0] instanceof Error
        ? nested[0]
        : err instanceof Error
          ? err
          : new Error(String(err));
    }

    if (route !== 'auto') {
      cdnRoute = 'auto';
      cdnRouteUntil = 0;
    }
  }

  throw lastError || new Error(`CDN fetch failed for ${url}`);
}

/** JSON с CDN (Lottie-бейджи) — для IPC, без renderer fetch(anix-cdn://). */
/** Обёртка: кэш, дедупликация одинаковых обложек, лимит параллельности, негативный кэш. */
async function fetchCdnAsset(url) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached;

  const failed = cdnFailures.get(url);
  if (failed && Date.now() < failed.until) throw failed.error;

  const pending = cdnInflight.get(url);
  if (pending) return pending;

  const task = (async () => {
    await acquireCdnSlot();
    try {
      return await fetchCdnAssetInner(url);
    } finally {
      releaseCdnSlot();
    }
  })();

  cdnInflight.set(url, task);
  try {
    return await task;
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    cdnFailures.set(url, { error: e, until: Date.now() + CDN_FAILURE_TTL_MS });
    throw e;
  } finally {
    cdnInflight.delete(url);
  }
}

async function fetchCdnJson(url) {
  if (!isAnixartCdnUrl(url)) {
    throw new Error('Forbidden CDN host');
  }
  const asset = await fetchCdnAsset(url);
  return JSON.parse(asset.buffer.toString('utf8'));
}

const REMOTE_IMAGE_MAX_BYTES = 48 * 1024 * 1024;

/**
 * Любой http(s) image для renderer (Anime4K и т.п.) — без CORS, из main process.
 * @returns {{ mimeType: string, data: Uint8Array }}
 */
async function fetchRemoteImage(url) {
  const target = typeof url === 'string' ? url.trim() : '';
  if (!target || !/^https?:\/\//i.test(target)) {
    throw new Error('Invalid image URL');
  }

  let buffer;
  let mimeType;

  if (isAnixartCdnUrl(target)) {
    const asset = await fetchCdnAsset(target);
    buffer = asset.buffer;
    mimeType = asset.mimeType;
  } else {
    let origin = ANIXART_SITE_ORIGIN;
    try {
      origin = new URL(target).origin;
    } catch {
      /* keep default */
    }
    const headers = {
      'User-Agent': BROWSER_UA,
      Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
      Referer: `${origin}/`,
    };
    const { session } = require('electron');
    const fetcher = typeof session?.defaultSession?.fetch === 'function'
      ? session.defaultSession.fetch.bind(session.defaultSession)
      : fetch;
    // SSRF: не ходим на loopback/LAN/metadata-адреса, каждый редирект проверяем отдельно
    const { assertPublicHttpUrl } = require('./lib/net-guard');
    let current = await assertPublicHttpUrl(target);
    let response = await fetcher(current, { headers, redirect: 'manual' });
    for (let hop = 0; response.status >= 300 && response.status < 400 && hop < 5; hop += 1) {
      const loc = response.headers.get('location');
      if (!loc) break;
      current = await assertPublicHttpUrl(new URL(loc, current).href);
      response = await fetcher(current, { headers, redirect: 'manual' });
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    buffer = Buffer.from(await response.arrayBuffer());
    mimeType = response.headers.get('content-type')?.split(';')[0]?.trim() || guessMime(target);
  }

  if (!buffer?.length) throw new Error('Empty image');
  if (buffer.length > REMOTE_IMAGE_MAX_BYTES) throw new Error('Image too large');

  return {
    mimeType: mimeType || 'image/jpeg',
    data: new Uint8Array(buffer),
  };
}

const VIDEO_THUMB_CACHE = new Map();
const VIDEO_THUMB_TTL_OK_MS = 30 * 60 * 1000;
const VIDEO_THUMB_TTL_MISS_MS = 5 * 60 * 1000;
const VIDEO_THUMB_CACHE_MAX = 300;

function decodeHtmlUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.trim()
    .replace(/\\u0026/gi, '&')
    .replace(/\\&/g, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"');
  if (s.startsWith('//')) s = `https:${s}`;
  else if (s.startsWith('http://')) s = `https://${s.slice(7)}`;
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : '';
}

function extractThumbFromHtml(html) {
  if (!html || typeof html !== 'string') return '';
  const patterns = [
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
    /"first_frame_800"\s*:\s*"([^"]+)"/i,
    /"first_frame_640"\s*:\s*"([^"]+)"/i,
    /"first_frame_320"\s*:\s*"([^"]+)"/i,
    /"jpg"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /"poster"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /(https?:\\?\/\\?\/i\.mycdn\.me\\?\/getVideoPreview[^"'\\\s<>]+)/i,
    /(https?:\\?\/\\?\/sun\d+-\d+\.userapi\.com\\?\/[^"'\\\s<>]+\.(?:jpg|jpeg|webp)[^"'\\\s<>]*)/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) {
      const url = decodeHtmlUrl(m[1]);
      if (url && !/blank\.gif|pixel\.gif|placeholder/i.test(url)) return url;
    }
  }
  return '';
}

async function fetchHtmlForThumb(targetUrl, referer) {
  const { session } = require('electron');
  const { assertPublicHttpUrl } = require('./lib/net-guard');
  const fetcher = typeof session?.defaultSession?.fetch === 'function'
    ? session.defaultSession.fetch.bind(session.defaultSession)
    : fetch;
  const headers = {
    'User-Agent': BROWSER_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
    ...(referer ? { Referer: referer } : {}),
  };
  let current = await assertPublicHttpUrl(targetUrl);
  let res = await fetcher(current, { headers, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  for (let hop = 0; res.status >= 300 && res.status < 400 && hop < 4; hop += 1) {
    const loc = res.headers.get('location');
    if (!loc) break;
    current = await assertPublicHttpUrl(new URL(loc, current).href);
    res = await fetcher(current, { headers, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  }
  if (!res.ok) return '';
  return await res.text();
}

/**
 * Разрешает свежее превью видео (когда сохранённый в БД Anixart URL вроде i.mycdn.me протух и отдаёт 400/401).
 * @param {string} videoUrl
 * @returns {Promise<string | null>}
 */
async function resolveVideoThumbnail(videoUrl) {
  const raw = typeof videoUrl === 'string' ? videoUrl.trim() : '';
  if (!raw || !/^https?:\/\//i.test(raw)) return null;

  const now = Date.now();
  const cached = VIDEO_THUMB_CACHE.get(raw);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const remember = (value) => {
    if (VIDEO_THUMB_CACHE.size >= VIDEO_THUMB_CACHE_MAX) {
      const firstKey = VIDEO_THUMB_CACHE.keys().next().value;
      if (firstKey !== undefined) VIDEO_THUMB_CACHE.delete(firstKey);
    }
    VIDEO_THUMB_CACHE.set(raw, {
      value,
      expiresAt: Date.now() + (value ? VIDEO_THUMB_TTL_OK_MS : VIDEO_THUMB_TTL_MISS_MS),
    });
    return value;
  };

  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();

    // YouTube — мгновенно без сети
    if (host.includes('youtube.com') || host === 'youtu.be') {
      let id = '';
      if (host === 'youtu.be') id = u.pathname.replace(/^\//, '').split('/')[0];
      else if (u.pathname.startsWith('/embed/')) id = u.pathname.split('/')[2] || '';
      else id = u.searchParams.get('v') || '';
      if (id && /^[\w-]{6,20}$/.test(id)) {
        return remember(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
      }
    }

    // Rutube — официальное JSON API
    if (host.includes('rutube.ru')) {
      const m = u.pathname.match(/\/(?:video|play\/embed)\/([a-f0-9]+)/i);
      if (m && m[1]) {
        const { assertPublicHttpUrl } = require('./lib/net-guard');
        const apiUrl = await assertPublicHttpUrl(`https://rutube.ru/api/video/${m[1]}/?format=json`);
        const res = await fetch(apiUrl, {
          headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const json = await res.json();
          const thumb = decodeHtmlUrl(json?.thumbnail_url || '');
          if (thumb) return remember(thumb);
        }
      }
    }

    // VK / VK Video / OK.ru — пробуем embed и страницу видео
    const candidates = [raw];
    let referer = `${u.origin}/`;

    if (host.includes('vk.com') || host.includes('vk.ru') || host.includes('vkvideo.ru')) {
      try {
        const { getVkVideoMeta } = require('./lib/direct-video-link');
        const item = await getVkVideoMeta(raw);
        const imgs = Array.isArray(item?.image) ? item.image : [];
        if (imgs.length > 0) {
          const best = [...imgs]
            .filter((x) => typeof x?.url === 'string' && /^https?:\/\//i.test(x.url))
            .sort((a, b) => Number(b.width ?? 0) - Number(a.width ?? 0))[0];
          const fresh = decodeHtmlUrl(best?.url || '');
          if (fresh) return remember(fresh);
        }
      } catch {
        /* fall back to HTML scraping below */
      }
      referer = 'https://vk.com/';
      const m = raw.match(/video(-?\d+)_(\d+)/i);
      if (m) {
        const extUrl = `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}`;
        if (!candidates.includes(extUrl)) candidates.unshift(extUrl);
      }
    } else if (host.includes('ok.ru') || host.includes('odnoklassniki.ru')) {
      referer = 'https://ok.ru/';
      const m = u.pathname.match(/\/video(?:embed)?\/(\d+)/i);
      if (m) {
        const embUrl = `https://ok.ru/videoembed/${m[1]}`;
        if (!candidates.includes(embUrl)) candidates.unshift(embUrl);
      }
    }

    for (const candidate of candidates) {
      try {
        const html = await fetchHtmlForThumb(candidate, referer);
        const thumb = extractThumbFromHtml(html);
        if (thumb) return remember(thumb);
      } catch {
        /* try next candidate */
      }
    }
  } catch {
    /* ignore */
  }

  return remember(null);
}

function registerCdnScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'anix-cdn',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        bypassCSP: true,
      },
    },
  ]);
}

function setupCdnProtocol(logger) {
  cdnLogger = logger || null;
  cdnRoute = readPersistedCdnRoute();
  if (cdnRoute !== 'auto') cdnRouteUntil = Date.now() + CDN_ROUTE_TTL_MS;
  protocol.handle('anix-cdn', async (request) => {
    try {
      const reqUrl = new URL(request.url);
      const target = reqUrl.searchParams.get('u');
      if (!target || !isAnixartCdnUrl(target)) {
        return new Response('Forbidden', { status: 403 });
      }
      const asset = await fetchCdnAsset(target);
      const requestedSize = Number.parseInt(reqUrl.searchParams.get('size') || '', 10);
      const requestedWidth = Number.parseInt(reqUrl.searchParams.get('w') || '', 10);
      const requestedHeight = Number.parseInt(reqUrl.searchParams.get('h') || '', 10);
      const width = requestedWidth || requestedSize;
      const height = requestedHeight || requestedSize;
      const hasValidDimensions = Number.isFinite(width) && Number.isFinite(height)
        && width >= 16 && width <= 640
        && height >= 16 && height <= 960;
      const mime = String(asset.mimeType || '').toLowerCase();
      const canThumb = hasValidDimensions
        && !mime.includes('webp')
        && !mime.includes('gif')
        && !mime.includes('svg')
        && !mime.includes('video')
        && !mime.includes('avif')
        && !/\.(webp|gif|svg|mp4|webm|avif)(\?|$)/i.test(target);

      let output = asset;
      if (canThumb) {
        try {
          output = getThumbnail(target, asset.buffer, width, height);
        } catch (thumbErr) {
          // nativeImage часто не декодирует webp/avif — отдаём оригинал вместо 502
          if (logger) {
            logger.warn?.('cdn', `thumb skipped: ${thumbErr?.message ?? thumbErr}`);
          }
          output = asset;
        }
      }
      return new Response(output.buffer, {
        status: 200,
        headers: {
          'Content-Type': output.mimeType,
          'Cache-Control': 'private, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch (err) {
      if (logger) {
        logger.error('cdn', `proxy failed: ${err?.message ?? err}`);
      }
      return new Response('Bad Gateway', { status: 502 });
    }
  });
}

module.exports = {
  registerCdnScheme,
  setupCdnProtocol,
  fetchCdnJson,
  fetchRemoteImage,
  resolveVideoThumbnail,
  isAnixartCdnUrl,
  ANIXART_CDN_HOSTS,
  ANIXART_SITE_ORIGIN,
  ANIXART_SITE_REFERER,
  BROWSER_UA,
};
