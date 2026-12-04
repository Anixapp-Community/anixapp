'use strict';

/**
 * Единый резолвер прямой ссылки на медиа (Electron IPC + Vite web-bridge).
 * Никогда не возвращает HTML-эмбеды (shell.php?videoid, youtube, kodik /seria/).
 */

const { RutubeParser, VKVideoParser, OKParser } = require('anixapi');
const { getDirectVideoLink: getKodikDirectVideoLink } = require('../kodik-direct');
const { skipFromLibriaEpisode } = require('./skip-marks');
const { rememberCookies } = require('./playback-cookies');
const {
  BROWSER_UA,
  matchesSourceHost,
} = require('./source-domains.mjs');
const { fetchPublicProviderUrl } = require('./net-guard');
const { resolveAniboomStream } = require('./providers/animego.mjs');
const { resolveDreamCastStream } = require('./providers/dreamcast.mjs');
const { resolveShizaStream } = require('./providers/shiza.mjs');
const { resolveAniMauntStream } = require('./providers/animaunt.mjs');
const { resolveAniStarStream } = require('./providers/anistar.mjs');
const { resolveAniDubStream } = require('./providers/anidub.mjs');
const { resolveAnimeJoyStream } = require('./providers/animejoy.mjs');
const { resolveTelegramStream } = require('./providers/telegram.mjs');

const EMPTY = Object.freeze({
  directUrl: null,
  quality: null,
  qualityMap: {},
  downloadHeaders: {},
  skip: null,
});

const PRIO = ['2160', '2160p', '1440', '1440p', '1080', '1080p', '720', '720p', '480', '480p', '360', '360p', '240', '240p'];

/** Публичный ключ Studio MIR из Anixart Android (StudioMirParser). */
const STUDIOMIR_API_KEY = '80b2d3e9c4ff27eb2e924c4d38f7daec';
const STUDIOMIR_API = 'https://api.studiomir.club/api';

const OK_QUALITY_NAME = {
  ultra: '2160',
  quad: '1440',
  full: '1080',
  hd: '720',
  sd: '480',
  low: '360',
  lowest: '240',
};

const SIBNET_PAGE_HEADERS = {
  'User-Agent': BROWSER_UA,
  Referer: 'https://sibnet.ru/',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8',
};

function empty(extra = {}) {
  return { directUrl: null, quality: null, qualityMap: {}, downloadHeaders: {}, skip: null, ...extra };
}

/** Libria iframe.php → 404 / картинка https://anixart.libria.fun/404/404.png (тайтл удалён). */
function isLibriaUnavailableHtml(html, status) {
  if (status === 404) return true;
  if (!html || typeof html !== 'string') return false;
  if (/\/404\/404\.png|libria\.fun\/404\//i.test(html)) return true;
  if (/"file"\s*:/.test(html)) return false;
  return /v-theme--dark[\s\S]*404\.png|title>\s*Not Found|<img[^>]+404\.png/i.test(html);
}

function toAbs(src) {
  if (!src) return null;
  if (src.startsWith('http')) return src;
  if (src.startsWith('//')) return `https:${src}`;
  return `https:${src}`;
}

function hostOf(url) {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isSibnetHtmlEmbed(url) {
  if (!url || !/sibnet\.ru/i.test(url)) return false;
  if (/video_pid=/i.test(url)) return false;
  return /shell\.php/i.test(url) && /videoid=/i.test(url);
}

/** HTML iframe AniLibria (anixart.libria.fun / *.libria.fun) — не прямой медиафайл. */
function isLibriaHtmlEmbed(url) {
  if (!url || typeof url !== 'string') return false;
  if (!/aniliberty|anilibria|libria\.fun/i.test(url)) return false;
  if (/\.m3u8(\?|$)/i.test(url) || /cache\.libria\.fun/i.test(url)) return false;
  return /iframe\.php/i.test(url) || /\/public\/iframe/i.test(url);
}

function isHtmlPlayerPage(url) {
  if (!url) return true;
  if (isSibnetHtmlEmbed(url)) return true;
  if (isLibriaHtmlEmbed(url)) return true;
  if (/\/(seria|serial|video|movie|anime)\/\d+\/[0-9a-f]+\//i.test(url)
    && /kodikplayer\.com|kodik\.info|aniqit\.com|anixis\.com|aniqart\.com/i.test(url)) {
    return true;
  }
  if (/youtube\.com|youtu\.be/i.test(url)) return true;
  if (/vk\.com\/video_ext|vkvideo\.ru\/video_ext/i.test(url)) return true;
  if (/rutube\.ru\/play\/embed/i.test(url)) return true;
  if (/ok\.ru\/videoembed/i.test(url)) return true;
  if (/my\.mail\.ru\/video\/embed/i.test(url)) return true;
  if (/myvi\.(tv|top)\/embed/i.test(url)) return true;
  if (/(?:secvideo1|csst|sstrge)\.online\/embed/i.test(url)) return true;
  if (/studiomir\.club/i.test(url) && /tsmplayer|\/embed/i.test(url)) return true;
  if (matchesSourceHost(url, 'sovetromantica') && /\/embed/i.test(url)) return true;
  if (matchesSourceHost(url, 'aniboom') && /\/embed/i.test(url)) return true;
  if (matchesSourceHost(url, 'sameband') && /\/(?:pl\/a|v\/play)\//i.test(url)) return true;
  if (matchesSourceHost(url, 'dreamcast') && /\/home\/release\//i.test(url)) return true;
  if (matchesSourceHost(url, 'shiza') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url)) return true;
  if (matchesSourceHost(url, 'animaunt') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url)) return true;
  if (matchesSourceHost(url, 'anistar') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url)) return true;
  if (matchesSourceHost(url, 'anidub') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url)) return true;
  if (matchesSourceHost(url, 'animejoy') && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url)) return true;
  if (
    matchesSourceHost(url, 'telegram')
    && !/\.(?:m3u8|mp4|mpd)(?:[?#]|$)/i.test(url)
    && !/cdn-telegram\.org\/file\//i.test(url)
  ) return true;
  return false;
}

function pickBest(qualityMap) {
  const best = PRIO.find((k) => qualityMap[k] || qualityMap[k.replace(/p$/, '')])
    || Object.keys(qualityMap)[0];
  return best || null;
}

function resultFromMap(qualityMap, headers, extra = {}) {
  const cleaned = {};
  for (const [k, v] of Object.entries(qualityMap || {})) {
    const abs = toAbs(typeof v === 'string' ? v : v?.src);
    if (!abs || isHtmlPlayerPage(abs)) continue;
    cleaned[String(k).replace(/p$/, '')] = abs;
  }
  const best = pickBest(cleaned);
  const directUrl = best ? cleaned[best] : null;
  if (!directUrl) return { ...empty(), skip: extra.skip || null, error: extra.error || null };
  return {
    directUrl,
    quality: best,
    qualityMap: cleaned,
    downloadHeaders: headers || {},
    skip: extra.skip || null,
    error: null,
  };
}

async function followSibnetLocation(videoUrl, embedUrl, signal, hops = 0) {
  if (!videoUrl || hops > 5) return null;
  let res;
  try {
    res = await fetch(videoUrl, {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        Referer: embedUrl,
        'User-Agent': BROWSER_UA,
        Accept: '*/*',
        Range: 'bytes=0-0',
      },
    });
  } catch {
    return null;
  }
  try { await res.body?.cancel(); } catch { /* ignore */ }

  const loc = res.headers.get('location');
  if (loc && [301, 302, 303, 307, 308].includes(res.status)) {
    const next = new URL(loc, videoUrl);
    if (!/^https?:$/.test(next.protocol) || next.href === videoUrl || isHtmlPlayerPage(next.href)) return null;
    return followSibnetLocation(next.href, embedUrl, signal, hops + 1);
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (res.ok && /video\/|octet-stream|mp4|mpegurl/i.test(ct)) return videoUrl;
  return null;
}

function isSibnetUnavailableHtml(html) {
  if (!html) return true;
  return /видео удалено|ролик удал[её]н|видео не найдено|видео не существует|удал[её]н пользователем|video (is )?deleted|video not found|access denied/i.test(html);
}

function extractSibnetSrcPath(html) {
  if (isSibnetUnavailableHtml(html)) return null;
  const patterns = [
    /player\.src\(\[\s*\{\s*src:\s*"(\/[^"]+)"/i,
    /src:\s*"(\/v\/[^"]+\.mp4[^"]*)"/i,
    /src:\s*"(\/shell\.php\?[^"]+)"/i,
    /src:\s*"(\/[^"]+)"/i,
    /src:\s*'(\/[^']+)'/i,
    /file\s*:\s*"(\/shell\.php[^"]+)"/i,
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m?.[1]) return m[1];
  }
  return null;
}

async function getSibnetDirectLink(embedUrl) {
  try {
    const signal = AbortSignal.timeout(12_000);
    const pageRes = await fetch(embedUrl, { headers: SIBNET_PAGE_HEADERS, redirect: 'follow', signal });
    if (!pageRes.ok) return null;
    const html = await pageRes.text();
    const srcPath = extractSibnetSrcPath(html);
    if (!srcPath) return null;
    const videoUrl = srcPath.startsWith('http') ? srcPath : `https://video.sibnet.ru${srcPath}`;
    return await followSibnetLocation(videoUrl, embedUrl, signal);
  } catch { /* ignore */ }

  return null;
}

function parseLibriaFileField(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/\\\//g, '/');
  const qualityMap = {};
  const qualRe = /\[(\d+)p\]([^,[]+)/g;
  let m;
  while ((m = qualRe.exec(cleaned)) !== null) {
    const src = m[2].trim();
    if (src) qualityMap[m[1]] = src.startsWith('http') ? src : `https:${src}`;
  }
  if (Object.keys(qualityMap).length) return qualityMap;

  if (cleaned && !/^\[/.test(cleaned)) {
    const single = cleaned.startsWith('http') ? cleaned : `https:${cleaned}`;
    if (/\.(mp4|mkv|webm|m3u8)(\?|$)/i.test(single)) {
      const key = /\.m3u8/i.test(single) ? '720' : '720';
      return { [key]: single };
    }
  }
  return null;
}

/**
 * @returns {Promise<{ map: Record<string, string>|null, unavailable: boolean }>}
 */
async function scrapeAnilibriaDirectFiles(embedUrl, epNum) {
  try {
    const res = await fetch(embedUrl, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        Referer: embedUrl.split('?')[0],
        'User-Agent': BROWSER_UA,
      },
      signal: AbortSignal.timeout(15_000),
    });
    const html = res.ok || res.status === 404 ? await res.text().catch(() => '') : '';
    if (isLibriaUnavailableHtml(html, res.status)) {
      return { map: null, unavailable: true };
    }
    if (!res.ok) return { map: null, unavailable: false };
    const blockRe = new RegExp(`"s${epNum}"[^]*?"file":"(.*?)"`, 's');
    const blockMatch = blockRe.exec(html);
    if (blockMatch?.[1]) {
      const parsed = parseLibriaFileField(blockMatch[1]);
      if (parsed) return { map: parsed, unavailable: false };
    }
    // Современный iframe: несколько "file" подряд по сериям — берём epNum-й
    const files = [...html.matchAll(/"file"\s*:\s*"((?:\\.|[^"\\])*)"/g)].map((x) => x[1]);
    if (files.length) {
      const pick = files[epNum - 1] || files[0];
      const parsed = parseLibriaFileField(pick);
      if (parsed) return { map: parsed, unavailable: false };
    }
  } catch { /* ignore */ }
  return { map: null, unavailable: false };
}

function libriaIframeCandidates(url, releaseId, epOrdinal) {
  const qs = `id=${encodeURIComponent(releaseId)}&ep=${encodeURIComponent(epOrdinal)}`;
  const hosts = [
    'https://anixart.libria.fun/public/iframe.php',
    'https://anilibria.top/public/iframe.php',
    'https://aniliberty.top/public/iframe.php',
  ];
  const out = [];
  const seen = new Set();
  const push = (u) => {
    if (!u || seen.has(u)) return;
    seen.add(u);
    out.push(u);
  };
  push(url);
  for (const base of hosts) push(`${base}?${qs}`);
  return out;
}

async function getLibriaDirectLink(url, host) {
  const parsed = new URL(url);
  const releaseId = parsed.searchParams.get('id');
  const epOrdinal = parsed.searchParams.get('ep');
  if (!releaseId || !epOrdinal) return empty();

  const headers = { Referer: 'https://anilibria.top/', 'User-Agent': BROWSER_UA };
  const epNum = parseInt(epOrdinal, 10);
  const apiBases = host.includes('aniliberty') || host.includes('libria.fun')
    ? ['https://aniliberty.top/api/v1/anime/releases', 'https://anilibria.top/api/v1/anime/releases']
    : ['https://anilibria.top/api/v1/anime/releases', 'https://aniliberty.top/api/v1/anime/releases'];

  const scrapePromise = (async () => {
    let unavailableHits = 0;
    let candidates = 0;
    for (const candidate of libriaIframeCandidates(url, releaseId, epOrdinal)) {
      candidates += 1;
      const scraped = await scrapeAnilibriaDirectFiles(candidate, epNum);
      if (scraped.unavailable) unavailableHits += 1;
      if (scraped.map && Object.keys(scraped.map).length) {
        return { map: scraped.map, unavailable: false };
      }
    }
    return {
      map: null,
      unavailable: candidates > 0 && unavailableHits === candidates,
    };
  })();

  const apiPromise = (async () => {
    let missing = 0;
    for (const base of apiBases) {
      try {
        const r = await fetch(`${base}/${releaseId}`, {
          headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(15_000),
        });
        if (r.status === 404) missing += 1;
        if (r.ok) return await r.json();
      } catch { /* next host */ }
    }
    return missing === apiBases.length ? { __missing: true } : null;
  })();

  const [scraped, apiBody] = await Promise.all([scrapePromise, apiPromise]);
  const directMap = scraped?.map || null;
  const ep = (apiBody?.episodes || []).find((e) => String(e.ordinal) === String(epNum));
  const skip = skipFromLibriaEpisode(ep);

  if (directMap && Object.keys(directMap).length) {
    return resultFromMap(directMap, headers, { skip });
  }

  const qualityMap = {};
  if (ep?.hls_1080) qualityMap['1080'] = toAbs(ep.hls_1080);
  if (ep?.hls_720) qualityMap['720'] = toAbs(ep.hls_720);
  if (ep?.hls_480) qualityMap['480'] = toAbs(ep.hls_480);
  if (Object.keys(qualityMap).length) {
    return resultFromMap(qualityMap, headers, { skip });
  }

  if (apiBody?.__missing || scraped?.unavailable || (Array.isArray(apiBody?.episodes) && !ep)) {
    return empty({ error: 'libria-release-missing', skip });
  }
  return empty({ skip });
}

function normalizeParserMap(links) {
  if (!links || typeof links !== 'object') return {};
  const qualityMap = {};
  for (const [key, val] of Object.entries(links)) {
    const src = typeof val === 'string' ? val : val?.src;
    const abs = toAbs(src);
    if (abs) qualityMap[String(key).replace(/p$/, '')] = abs;
  }
  return qualityMap;
}

async function getRutubeDirectLink(url) {
  const links = await RutubeParser.getDirectLinks(url);
  return resultFromMap(normalizeParserMap(links), {
    Referer: 'https://rutube.ru/',
    'User-Agent': BROWSER_UA,
  });
}

const VK_IOS_UA = 'com.vk.vkvideo.prod/822 (iPhone, iOS 16.7.7, iPhone10,4, Scale/2.0) SAK/1.119';
const VK_CLIENT_ID = '51552953';
const VK_CLIENT_SECRET = 'qgr0yWwXCrsxA1jnRtRX';
const VK_MP4_QUALITIES = ['2160', '1440', '1080', '720', '480', '360', '240', '144'];

let vkAnonCache = null; // { token, deviceId, expiresAt }

function parseVkVideoParams(rawUrl) {
  let str = String(rawUrl || '').trim();
  if (!str) return null;
  try {
    str = decodeURIComponent(str);
  } catch { /* keep raw */ }

  // 1) video_ext.php?oid=...&id=...(&hash=...)
  if (/video_ext\.php/i.test(str) || /[?&]oid=/.test(str)) {
    const oid = str.match(/[?&]oid=(-?\d+)/)?.[1] || null;
    const id = str.match(/[?&]id=(\d+)/)?.[1] || null;
    const hash = str.match(/[?&]hash=([a-zA-Z0-9]+)/)?.[1] || null;
    if (oid && id) return { oid, id, hash };
  }

  // 2) vk.com/video-OID_ID(_HASH), vkvideo.ru/video-OID_ID, vk.com/clip-OID_ID
  const directMatch = str.match(/(?:video|clip)(-?\d+)_(\d+)(?:_([a-zA-Z0-9]+))?/i);
  if (directMatch) {
    return { oid: directMatch[1], id: directMatch[2], hash: directMatch[3] || null };
  }

  // 3) ?z=video-OID_ID
  const zMatch = str.match(/[?&]z=(?:video|clip)(-?\d+)_(\d+)/i);
  if (zMatch) {
    return { oid: zMatch[1], id: zMatch[2], hash: null };
  }

  return null;
}

async function getVkAnonToken(force = false) {
  if (!force && vkAnonCache && vkAnonCache.expiresAt > Date.now()) {
    return vkAnonCache;
  }
  const crypto = require('crypto');
  const deviceId = crypto.randomUUID();
  const res = await fetch(
    `https://oauth.vk.com/oauth/get_anonym_token?client_id=${VK_CLIENT_ID}&client_secret=${VK_CLIENT_SECRET}&device_id=${encodeURIComponent(deviceId)}`,
    {
      headers: { 'User-Agent': VK_IOS_UA },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data?.token) return null;
  vkAnonCache = {
    token: String(data.token),
    deviceId,
    expiresAt: Date.now() + 15 * 60 * 1000,
  };
  return vkAnonCache;
}

async function getVkVideoMeta(url) {
  const params = parseVkVideoParams(url);
  if (!params) return null;

  const videoKey = params.hash
    ? `${params.oid}_${params.id}_${params.hash}`
    : `${params.oid}_${params.id}`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const auth = await getVkAnonToken(attempt > 0);
    if (!auth) return null;
    const body = new URLSearchParams({
      anonymous_token: auth.token,
      device_id: auth.deviceId,
      lang: 'ru',
      v: '5.244',
      videos: videoKey,
    }).toString();

    const res = await fetch('https://api.vk.com/method/video.get', {
      method: 'POST',
      headers: {
        'User-Agent': VK_IOS_UA,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (json?.error) {
      const code = Number(json.error.error_code ?? 0);
      if (attempt === 0 && (code === 5 || code === 1114 || code === 1116)) {
        vkAnonCache = null;
        continue;
      }
      return null;
    }
    const item = json?.response?.items?.[0];
    if (!item) return null;
    return item;
  }
  return null;
}

async function getVkDirectLink(url) {
  const headers = { Referer: 'https://vk.com/', 'User-Agent': BROWSER_UA };
  try {
    const item = await getVkVideoMeta(url);
    const files = item?.files && typeof item.files === 'object' ? item.files : null;
    if (files) {
      const qualityMap = {};
      for (const q of VK_MP4_QUALITIES) {
        const link = files[`mp4_${q}`];
        if (typeof link === 'string' && /^https?:\/\//i.test(link)) {
          qualityMap[q] = link;
        }
      }
      if (Object.keys(qualityMap).length > 0) {
        return resultFromMap(qualityMap, headers);
      }
      if (typeof files.hls === 'string' && /^https?:\/\//i.test(files.hls)) {
        return resultFromMap({ '720': files.hls }, headers);
      }
    }
  } catch { /* fallback to anixapi parser below */ }

  const links = await VKVideoParser.getDirectLinks(url);
  return resultFromMap(normalizeParserMap(links), headers);
}

const OK_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/96.0.4664.45 Safari/537.36';

function decodeOkHtml(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .replace(/\\u0026/gi, '&')
    .replace(/\\&/g, '&')
    .replace(/\\\//g, '/');
}

function extractOkNamedQualities(html) {
  const m = html.match(/data-options="([^"]*)"/);
  if (!m) return {};
  const json = decodeOkHtml(m[1]);
  if (!json.includes('"provider":"UPLOADED_ODKL"') || json.includes('"is_live":true')) return {};
  const qualityMap = {};
  const re = /"name":"(\w+)"\s*,\s*"url":"(.*?)"/g;
  let match;
  while ((match = re.exec(json))) {
    const key = OK_QUALITY_NAME[match[1]];
    if (!key) continue;
    const abs = toAbs(decodeOkHtml(match[2]));
    if (!abs || !/^https?:/i.test(abs) || /disallowed/i.test(abs)) continue;
    qualityMap[key] = abs;
  }
  if (Object.keys(qualityMap).length) return qualityMap;

  const loose = /"name":"(\w+)"[\s\S]{0,240}?"url":"(.*?)"/g;
  while ((match = loose.exec(json))) {
    const key = OK_QUALITY_NAME[match[1]];
    if (!key || qualityMap[key]) continue;
    const abs = toAbs(decodeOkHtml(match[2]));
    if (!abs || !/^https?:/i.test(abs) || /disallowed/i.test(abs)) continue;
    qualityMap[key] = abs;
  }
  return qualityMap;
}

function extractOkHlsManifestUrl(html) {
  const idx = html.indexOf('video.m3u8');
  if (idx < 0) return null;
  const start = html.lastIndexOf('https:', idx);
  const end = html.indexOf('\\&quot;', idx);
  if (start < 0 || end <= start) return null;
  const raw = html.slice(start, end).replace(/\\u0026/gi, '&').replace(/\\&/g, '&');
  try { return new URL(raw).href; } catch { return raw || null; }
}

function pickStudioMirEpisode(episodes, epNum) {
  const list = (episodes || []).filter((e) => Number(e?.episode) === Number(epNum));
  if (!list.length) return null;
  return list.find((e) => e.type === 'TV')
    || list.find((e) => e.type !== 'TR')
    || list[0];
}

async function getStudioMirDirectLink(url) {
  let ani;
  let ep;
  try {
    const parsed = new URL(url);
    ani = parsed.searchParams.get('ani');
    ep = parsed.searchParams.get('ep');
  } catch {
    ani = (url.match(/[?&]ani=(\d+)/i) || [])[1];
    ep = (url.match(/[?&]ep=(\d+)/i) || [])[1];
  }
  if (!ani || !ep) return empty();

  const headers = {
    Referer: url,
    'User-Agent': BROWSER_UA,
  };
  const apiUrl = `${STUDIOMIR_API}?ani=${encodeURIComponent(ani)}&apikey=${STUDIOMIR_API_KEY}`;
  const res = await fetch(apiUrl, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json', Referer: 'https://api.studiomir.club/' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) return empty();
  const body = await res.json();
  const tsm = body?.[0]?.players?.tsm;
  const episode = pickStudioMirEpisode(tsm, ep);
  if (!episode) return empty();

  const qualityMap = {};
  const hls = episode.hls || {};
  if (hls['2160p']) qualityMap['2160'] = toAbs(hls['2160p']);
  if (hls['1080p']) qualityMap['1080'] = toAbs(hls['1080p']);
  if (hls['720p']) qualityMap['720'] = toAbs(hls['720p']);
  if (!Object.keys(qualityMap).length && episode.url) {
    qualityMap['720'] = toAbs(episode.url);
  }
  return resultFromMap(qualityMap, headers);
}

function cookieFromResponse(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  if (list && list.length) {
    return list.map((c) => String(c).split(';')[0].trim()).filter(Boolean).join('; ');
  }
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(/,(?=[^;]+=)/).map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
}

function absFromEmbed(src, embedUrl) {
  if (!src) return null;
  const trimmed = String(src).trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http')) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  try { return new URL(trimmed, embedUrl).href; } catch { return toAbs(trimmed); }
}

async function fetchHtml(url, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ...extraHeaders,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function getMailRuDirectLink(url) {
  const id = (url.match(/embed\/(\d+)/i) || [])[1];
  if (!id) return empty();
  const metaUrl = `https://my.mail.ru/+/video/meta/${id}`;
  const res = await fetch(metaUrl, {
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'application/json,text/plain,*/*',
      Referer: url,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return empty();
  const cookie = cookieFromResponse(res);
  rememberCookies('https://my.mail.ru/', cookie);
  const body = await res.json().catch(() => null);
  const videos = Array.isArray(body?.videos) ? body.videos : [];
  const qualityMap = {};
  for (const video of videos) {
    const key = String(video?.key || '');
    const src = absFromEmbed(video?.url, url);
    if (!src) continue;
    if (/1080/i.test(key)) qualityMap['1080'] = src;
    else if (/720/i.test(key)) qualityMap['720'] = src;
    else if (/480/i.test(key)) qualityMap['480'] = src;
    else if (/360/i.test(key)) qualityMap['360'] = src;
  }
  const headers = {
    Referer: 'https://my.mail.ru/',
    'User-Agent': BROWSER_UA,
  };
  if (cookie) headers.Cookie = cookie;
  return resultFromMap(qualityMap, headers);
}

async function getMyviDirectLink(url) {
  const html = await fetchHtml(url, { Referer: 'https://www.myvi.top/' });
  const m = html.match(/CreatePlayer\("v=(.*?)(?:\\u0026|&)/i);
  if (!m?.[1]) return empty();
  let decoded = m[1];
  try {
    decoded = decodeURIComponent(decoded.replace(/\+/g, '%20'));
  } catch { /* keep */ }
  const direct = absFromEmbed(decoded, url);
  if (!direct || isHtmlPlayerPage(direct)) return empty();
  const key = /\.m3u8/i.test(direct) ? '720' : 'Default';
  return resultFromMap({ [key]: direct }, {
    Referer: url,
    'User-Agent': BROWSER_UA,
  });
}

async function getAllvideoDirectLink(url) {
  const html = await fetchHtml(url, { Referer: url });
  const file = html.match(/file:"(.*?)"/i)?.[1];
  if (!file) return empty();
  const qualityMap = {};
  const re = /\[(\d+p)](.*?)(?:,|$)/gi;
  let match;
  while ((match = re.exec(file))) {
    const q = String(match[1] || '').replace(/p$/i, '');
    const src = absFromEmbed(match[2], url);
    if (q && src) qualityMap[q] = src;
  }
  if (!Object.keys(qualityMap).length) {
    const src = absFromEmbed(file, url);
    if (src && !isHtmlPlayerPage(src)) qualityMap['720'] = src;
  }
  return resultFromMap(qualityMap, {
    Referer: url,
    'User-Agent': BROWSER_UA,
  });
}

function providerDirectLink(resolve) {
  return async (url) => {
    const result = await resolve(url, { fetcher: fetchPublicProviderUrl });
    if (!result?.directUrl) return empty(result?.error ? { error: result.error } : {});
    return resultFromMap(result.qualityMap, result.downloadHeaders);
  };
}

function getAniboomDirectLink(url) {
  return resolveAniboomStream(url, { fetcher: fetchPublicProviderUrl });
}

const getDreamCastDirectLink = providerDirectLink(resolveDreamCastStream);
const getShizaDirectLink = providerDirectLink(resolveShizaStream);
const getAniMauntDirectLink = providerDirectLink(resolveAniMauntStream);
const getAniStarDirectLink = providerDirectLink(resolveAniStarStream);
const getAniDubDirectLink = providerDirectLink(resolveAniDubStream);
const getAnimeJoyDirectLink = providerDirectLink(resolveAnimeJoyStream);
const getTelegramDirectLink = providerDirectLink(resolveTelegramStream);

async function getSovetRomanticaDirectLink(url) {
  const html = await fetchHtml(url, { Referer: 'https://sovetromantica.com/' });
  const file = html.match(/"file"\s*:\s*"(.*?)"/i)?.[1]?.replace(/\\"/g, '"');
  if (!file) return empty();
  const master = absFromEmbed(file, url);
  if (!master) return empty();
  const headers = {
    Referer: 'https://sovetromantica.com/',
    'User-Agent': BROWSER_UA,
  };
  let playlist = '';
  try {
    const res = await fetch(master, {
      headers: { ...headers, Accept: 'application/vnd.apple.mpegurl,*/*' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) playlist = await res.text();
  } catch { /* play master */ }

  const dirMatch = master.match(/(.+\/)[^/]*\.m3u8/i);
  const dir = dirMatch ? dirMatch[1] : master.replace(/[^/]+$/, '');
  const qualityMap = {};
  const re = /RESOLUTION=.*x(\d+)\s*\n(?!#)(.*)/gi;
  let match;
  while ((match = re.exec(playlist))) {
    const height = match[1];
    const src = absFromEmbed(String(match[2] || '').trim(), dir);
    if (!src) continue;
    if (height === '2160') qualityMap['2160'] = src;
    else if (height === '1440') qualityMap['1440'] = src;
    else if (height === '1080') qualityMap['1080'] = src;
    else if (height === '720') qualityMap['720'] = src;
    else if (height === '480') qualityMap['480'] = src;
    else if (height === '360') qualityMap['360'] = src;
  }
  if (!Object.keys(qualityMap).length) qualityMap['720'] = master;
  return resultFromMap(qualityMap, headers);
}

async function getOkDirectLink(url) {
  const headers = { Referer: url, 'User-Agent': OK_UA };
  try {
    const page = await fetch(url, {
      headers: { 'User-Agent': OK_UA, Referer: 'https://ok.ru/' },
      signal: AbortSignal.timeout(12_000),
    });
    const html = await page.text();
    const named = extractOkNamedQualities(html);
    if (Object.keys(named).length) return resultFromMap(named, headers);
    const hlsUrl = extractOkHlsManifestUrl(html);
    if (hlsUrl) return resultFromMap({ '1080': hlsUrl }, headers);
  } catch { /* fallback below */ }

  const links = await OKParser.getDirectLinks(url);
  return resultFromMap(normalizeParserMap(links), headers);
}

async function getDirectVideoLink(embedUrl) {
  if (!embedUrl || typeof embedUrl !== 'string') return empty();
  const url = /^https?:\/\//i.test(embedUrl) ? embedUrl : `https:${embedUrl}`;
  const host = hostOf(url);

  try {
    if (host.includes('kodik') || host.includes('aniqit') || host.includes('anixis') || host.includes('aniqart')) {
      return await getKodikDirectVideoLink(url);
    }

    if (host.includes('sibnet')) {
      const direct = await getSibnetDirectLink(url);
      if (!direct || isHtmlPlayerPage(direct)) return empty();
      return {
        directUrl: direct,
        quality: '720',
        qualityMap: { '720': direct },
        downloadHeaders: { Referer: url, 'User-Agent': BROWSER_UA },
        skip: null,
      };
    }

    if (host.includes('aniliberty') || host.includes('anilibria') || host.includes('libria')) {
      return await getLibriaDirectLink(url, host);
    }

    if (host.includes('rutube')) {
      return await getRutubeDirectLink(url);
    }

    if (host.includes('vk.com') || host.includes('vk.ru') || host.includes('vkvideo')) {
      return await getVkDirectLink(url);
    }

    if (host.includes('ok.ru') || host.includes('odnoklassniki')) {
      return await getOkDirectLink(url);
    }

    if (host.includes('studiomir')) {
      return await getStudioMirDirectLink(url);
    }

    if (host.includes('mail.ru')) {
      return await getMailRuDirectLink(url);
    }

    if (host.includes('myvi.top') || host.includes('myvi.tv')) {
      return await getMyviDirectLink(url);
    }

    if (/(?:^|\.)(?:secvideo1|csst|sstrge)\.online$/i.test(host)) {
      const result = await getAniStarDirectLink(url);
      if (result.directUrl) return result;
      return await getAllvideoDirectLink(url);
    }

    if (matchesSourceHost(host, 'aniboom') && /\/embed/i.test(url)) {
      return await getAniboomDirectLink(url);
    }

    if (matchesSourceHost(host, 'dreamcast')) {
      return await getDreamCastDirectLink(url);
    }

    if (matchesSourceHost(host, 'shiza')) {
      return await getShizaDirectLink(url);
    }

    if (matchesSourceHost(host, 'animaunt')) {
      return await getAniMauntDirectLink(url);
    }

    if (matchesSourceHost(host, 'anistar')) {
      return await getAniStarDirectLink(url);
    }

    if (matchesSourceHost(host, 'anidub')) {
      return await getAniDubDirectLink(url);
    }

    if (matchesSourceHost(host, 'animejoy')) {
      return await getAnimeJoyDirectLink(url);
    }

    if (matchesSourceHost(host, 'telegram')) {
      return await getTelegramDirectLink(url);
    }

    if (matchesSourceHost(host, 'sovetromantica')) {
      return await getSovetRomanticaDirectLink(url);
    }
  } catch (e) {
    console.error('getDirectVideoLink error:', e?.message || e);
  }

  return empty();
}

module.exports = {
  getDirectVideoLink,
  getVkVideoMeta,
  getSibnetDirectLink,
  getAniboomDirectLink,
  getDreamCastDirectLink,
  getShizaDirectLink,
  getAniMauntDirectLink,
  getAniStarDirectLink,
  getAniDubDirectLink,
  getAnimeJoyDirectLink,
  getTelegramDirectLink,
  getSovetRomanticaDirectLink,
  isHtmlPlayerPage,
  isSibnetHtmlEmbed,
  isLibriaHtmlEmbed,
  EMPTY,
};
