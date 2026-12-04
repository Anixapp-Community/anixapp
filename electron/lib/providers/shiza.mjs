import {
  getSourceConfig,
  getSourceHeaders,
  getSourceOrigin,
  isSourceEnabled,
  matchesSourceHost,
  registerDynamicMediaHost,
} from '../source-domains.mjs';
import {
  DEFAULT_PROVIDER_TIMEOUT_MS,
  decodeHtmlEntities,
  emptyVideoResult,
  episodePosition,
  fetchWithMirrors,
  normalizeTitle,
  parseAttrMap,
  parseMasterM3u8Variants,
  pickBestQualityKey,
  shortTitleQuery,
  stripTags,
  toHttpsUrl,
} from './provider-utils.mjs';

function isTimeoutError(err) {
  const name = String(err?.name ?? '');
  const message = String(err?.message ?? '');
  return name === 'TimeoutError'
    || name === 'AbortError'
    || /timed?\s*out|timeout|aborted/i.test(message);
}

function isUtilityReleasePath(pathname) {
  return /^\/releases\/?(?:search|page\/\d+|category\/|genre\/|year\/|ongoing|completed)?\/?$/i.test(pathname);
}

function extractReleaseCardFields(chunk, baseOrigin) {
  const hrefMatch = /\bhref=["']([^"']*\/(?:releases|anime)\/[^"'?#]+(?:\?[^"'#]*)?)["']/i.exec(chunk);
  if (!hrefMatch?.[1]) return null;
  const url = toHttpsUrl(decodeHtmlEntities(hrefMatch[1]), baseOrigin);
  if (!url) return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (isUtilityReleasePath(parsed.pathname)) return null;

  const slug = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').pop() || '';
  if (!slug || /^(?:search|page|category|genre|year)$/i.test(slug)) return null;

  const heading = /<(?:h[1-6]|div|span|p)\b[^>]*class=["'][^"']*(?:title|name)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[1-6]|div|span|p)>/i.exec(chunk)?.[1]
    || /<(?:h[1-6])\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(chunk)?.[1]
    || '';
  const anchorAttrs = parseAttrMap(/<a\b[^>]*>/i.exec(chunk)?.[0] || '');
  const imgAttrs = parseAttrMap(/<img\b[^>]*>/i.exec(chunk)?.[0] || '');
  const rawTitle = stripTags(heading)
    || decodeHtmlEntities(anchorAttrs.title || anchorAttrs['data-title'] || imgAttrs.alt || '')
    || stripTags(/<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(chunk)?.[1] || '');
  const titleRu = rawTitle.trim();
  if (!titleRu) return null;

  const origRaw = /class=["'][^"']*(?:orig|subtitle|eng)[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i.exec(chunk)?.[1]
    || anchorAttrs['data-orig']
    || '';
  const titleOrig = stripTags(origRaw).trim();
  const poster = toHttpsUrl(imgAttrs['data-src'] || imgAttrs.src || '', baseOrigin);
  const yearMatch = /\b((?:19|20)\d{2})\b/.exec(chunk);

  return {
    id: slug,
    slug,
    url: parsed.href,
    titleRu,
    titleOrig,
    poster,
    year: yearMatch ? Number(yearMatch[1]) : null,
  };
}

/**
 * Парсит HTML выдачи поиска / каталога SHIZA Project.
 */
export function parseShizaSearchHtml(html, baseOrigin = getSourceOrigin('shiza')) {
  if (!html || typeof html !== 'string') return [];
  const results = [];
  const seen = new Set();

  const cardBlocks = html.split(/(?=<article\b|<div\b[^>]*class=["'][^"']*(?:release[-_]?card|anime[-_]?card|release[-_]?item|catalog[-_]?item|card)\b)/i);
  if (cardBlocks.length > 1) {
    for (const block of cardBlocks.slice(1)) {
      const card = extractReleaseCardFields(block.slice(0, 3200), baseOrigin);
      if (card && !seen.has(card.url)) {
        seen.add(card.url);
        results.push(card);
      }
    }
  }

  if (results.length === 0) {
    const anchors = html.matchAll(/<a\b[^>]*\bhref=["'][^"']*\/(?:releases|anime)\/[^"'?#]+["'][^>]*>[\s\S]*?<\/a>/gi);
    for (const m of anchors) {
      const card = extractReleaseCardFields(m[0], baseOrigin);
      if (card && !seen.has(card.url)) {
        seen.add(card.url);
        results.push(card);
      }
    }
  }

  return results;
}

/**
 * Поиск релизов на SHIZA Project. Никогда не выбрасывает исключение при throwOnError=false.
 */
export async function searchShizaTitles(
  query,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cleanQuery = String(query ?? '').trim();
  const cfg = getSourceConfig('shiza');
  if (!cleanQuery || !cfg?.enabled) return [];

  const searchPath = cfg.endpoints?.search || '/releases/search';
  const separator = searchPath.includes('?') ? '&' : '?';
  const requestSignal = signal ?? AbortSignal.timeout(timeoutMs);

  try {
    const res = await fetchWithMirrors(
      `${searchPath}${separator}q=${encodeURIComponent(cleanQuery)}`,
      { fetcher, signal: requestSignal },
      'shiza',
    );
    if (!res.ok) {
      if (throwOnError && res.status >= 500) {
        throw new Error(`SHIZA HTTP ${res.status}`);
      }
      return [];
    }
    const text = await res.text();
    const trimmed = text.trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const json = JSON.parse(trimmed);
        const rows = Array.isArray(json)
          ? json
          : (json?.data ?? json?.items ?? json?.releases ?? json?.results ?? []);
        return (Array.isArray(rows) ? rows : []).flatMap((item) => {
          const slug = String(item?.slug || item?.id || '').trim();
          const rawUrl = item?.url || (slug ? `/releases/${slug}` : '');
          const url = toHttpsUrl(rawUrl, res.origin || cfg.baseUrl);
          const titleRu = String(item?.titleRu ?? item?.title_ru ?? item?.title ?? item?.name ?? '').trim();
          const titleOrig = String(item?.titleOrig ?? item?.title_original ?? item?.original_title ?? '').trim();
          if (!url || (!titleRu && !titleOrig)) return [];
          return [{
            id: slug || url,
            slug: slug || url.split('/').pop() || '',
            url,
            titleRu: titleRu || titleOrig,
            titleOrig,
            poster: toHttpsUrl(item?.poster || item?.image || '', res.origin || cfg.baseUrl),
            year: item?.year ? Number(item.year) : null,
          }];
        });
      } catch {
        // Fallback to HTML parsing when JSON is partial.
      }
    }
    return parseShizaSearchHtml(text, res.origin || cfg.baseUrl);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

/**
 * Оценивает совпадение карточки/страницы SHIZA с искомым релизом Anixart.
 */
export function scoreShizaMatch(cardOrDetail, targetDetail) {
  if (!cardOrDetail || !targetDetail) return 0;
  const targetOrig = normalizeTitle(targetDetail.titleOrig);
  const targetRu = normalizeTitle(targetDetail.titleRu || targetDetail.title);

  const rawNames = [
    cardOrDetail.titleRu,
    cardOrDetail.titleOrig,
    ...(Array.isArray(cardOrDetail.altNames) ? cardOrDetail.altNames : []),
  ].filter(Boolean);

  let score = 0;
  for (const raw of rawNames) {
    const candidate = normalizeTitle(raw);
    if (!candidate) continue;
    if ((targetOrig && candidate === targetOrig) || (targetRu && candidate === targetRu)) {
      score = Math.max(score, 100);
    } else if (
      (targetOrig.length >= 4 && (candidate.includes(targetOrig) || targetOrig.includes(candidate)))
      || (targetRu.length >= 4 && (candidate.includes(targetRu) || targetRu.includes(candidate)))
    ) {
      score = Math.max(score, 60);
    }
  }
  if (score === 0) return 0;

  const spinoffRe = /(?:mini\s*anime|мини[- ]?аниме|\bova\b|\bona\b|special|спешл|recap|рекап)/i;
  const targetIsSpinoff = spinoffRe.test(`${targetDetail.titleOrig ?? ''} ${targetDetail.titleRu ?? ''}`);
  if (!targetIsSpinoff && spinoffRe.test(rawNames.join(' '))) {
    score -= 50;
  }

  if (targetDetail.year && cardOrDetail.year && Number(targetDetail.year) === Number(cardOrDetail.year)) {
    score += 20;
  }
  return score;
}

function parseQualityMapValue(rawFile, baseOrigin, registerFn) {
  const qualityMap = {};
  if (!rawFile || typeof rawFile !== 'string') return qualityMap;

  const decoded = decodeHtmlEntities(rawFile.replace(/\\\//g, '/')).trim();
  const parts = decoded.split(/\s*,\s*(?=\[\d+p\]|https?:\/\/|\/)/);
  for (const part of parts) {
    const qMatch = /^\[(\d+)p?\](.+)$/i.exec(part.trim());
    const height = qMatch ? qMatch[1] : null;
    const candidate = toHttpsUrl((qMatch ? qMatch[2] : part).trim(), baseOrigin);
    if (!candidate) continue;
    registerFn?.(candidate);
    if (height) {
      qualityMap[height] = candidate;
    } else if (/\.m3u8(?:[?#]|$)|\.mp4(?:[?#]|$)/i.test(candidate)) {
      const guessed = /2160|4k/i.test(candidate) ? '2160'
        : /1440/i.test(candidate) ? '1440'
        : /1080/i.test(candidate) ? '1080'
        : /720/i.test(candidate) ? '720'
        : /480/i.test(candidate) ? '480'
        : /360/i.test(candidate) ? '360'
        : '720';
      qualityMap[guessed] ??= candidate;
    }
  }
  return qualityMap;
}

/**
 * Извлекает qualityMap и/или master .m3u8 из HTML/JS-кода плеера SHIZA Project.
 */
export function extractShizaPlayerStreams(html, playerUrl) {
  const empty = { qualityMap: {}, masterUrl: null };
  if (!html || typeof html !== 'string') return empty;
  const base = toHttpsUrl(playerUrl, getSourceOrigin('shiza')) || getSourceOrigin('shiza');
  const qualityMap = {};
  let masterUrl = null;

  const playerFilePatterns = [
    /new\s+Playerjs\s*\(\s*\{[\s\S]{0,1200}?\bfile\s*:\s*["']([^"']+)["']/i,
    /\bfile\s*:\s*["']([^"']+)["']/i,
    /"file"\s*:\s*"([^"]+)"/i,
  ];
  for (const re of playerFilePatterns) {
    const match = re.exec(html);
    if (!match?.[1]) continue;
    const rawVal = decodeHtmlEntities(match[1].replace(/\\\//g, '/'));
    if (/\[\d+p?\]/i.test(rawVal)) {
      Object.assign(qualityMap, parseQualityMapValue(rawVal, base));
      break;
    }
    const abs = toHttpsUrl(rawVal, base);
    if (abs && /\.m3u8(?:[?#]|$)|\.mp4(?:[?#]|$)/i.test(abs)) {
      masterUrl = abs;
      break;
    }
  }

  for (const m of html.matchAll(/\{\s*(?:"(?:src|file|url)"|(?:src|file|url))\s*:\s*["']([^"']+)["'][^}]{0,220}?(?:"(?:label|quality|res)"|(?:label|quality|res))\s*:\s*["']?(\d{3,4})p?["']?/gi)) {
    const src = toHttpsUrl(decodeHtmlEntities(m[1].replace(/\\\//g, '/')), base);
    if (src) qualityMap[m[2]] ??= src;
  }

  if (!masterUrl) {
    const genericPatterns = [
      /<source\b[^>]*\bsrc=["']([^"']+)["']/i,
      /<video\b[^>]*\bsrc=["']([^"']+)["']/i,
      /loadSource\(\s*["']([^"']+)["']\s*\)/i,
      /(https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4)[^\s"'<>]*)/i,
    ];
    for (const re of genericPatterns) {
      const m = re.exec(html);
      if (!m?.[1]) continue;
      const abs = toHttpsUrl(decodeHtmlEntities(m[1].replace(/\\\//g, '/')), base);
      if (abs) {
        masterUrl = abs;
        break;
      }
    }
  }

  if (!masterUrl) {
    const best = pickBestQualityKey(qualityMap);
    masterUrl = best ? qualityMap[best] : null;
  }

  return { qualityMap, masterUrl };
}

/**
 * Извлекает URL плеера/iframe со страницы релиза SHIZA Project (если он единственный).
 */
export function extractShizaPlayerUrl(html, pageUrl = getSourceOrigin('shiza')) {
  if (!html || typeof html !== 'string') return null;
  const base = toHttpsUrl(pageUrl, getSourceOrigin('shiza')) || getSourceOrigin('shiza');
  const iframeMatches = [...html.matchAll(/<iframe\b[^>]*>/gi)];
  for (const m of iframeMatches) {
    const attrs = parseAttrMap(m[0]);
    const raw = attrs['data-src'] || attrs.src;
    const abs = toHttpsUrl(decodeHtmlEntities(raw || ''), base);
    if (abs) return abs;
  }
  const attrMatch = /data-(?:player|src|iframe)=["']([^"']+)["']/i.exec(html);
  if (attrMatch?.[1]) {
    return toHttpsUrl(decodeHtmlEntities(attrMatch[1]), base);
  }
  return null;
}

/**
 * Парсит страницу релиза SHIZA Project и возвращает метаданные и список серий.
 */
export function parseShizaReleaseHtml(html, pageUrl = getSourceOrigin('shiza')) {
  const origin = getSourceOrigin('shiza');
  if (!html || typeof html !== 'string') {
    return {
      url: pageUrl,
      titleRu: '',
      titleOrig: '',
      altNames: [],
      poster: null,
      year: null,
      episodes: [],
    };
  }

  const titleRu = stripTags(
    /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]
    || /class=["'][^"']*release[-_]?title[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i.exec(html)?.[1]
    || decodeHtmlEntities(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1] || ''),
  ).trim();
  const titleOrig = stripTags(
    /class=["'][^"']*(?:original[-_]?title|release[-_]?orig|subtitle)[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i.exec(html)?.[1]
    || '',
  ).trim();
  const altRaw = stripTags(
    /class=["'][^"']*alt[-_]?names[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i.exec(html)?.[1] || '',
  );
  const altNames = altRaw ? altRaw.split(/[,;|/]/).map((s) => s.trim()).filter(Boolean) : [];
  const posterRaw = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1]
    || /<img\b[^>]*class=["'][^"']*poster[^"']*["'][^>]*src=["']([^"']+)["']/i.exec(html)?.[1]
    || '';
  const poster = toHttpsUrl(decodeHtmlEntities(posterRaw), pageUrl || origin);
  const yearMatch = /(?:Год|Year)[\s\S]{0,60}?\b((?:19|20)\d{2})\b/i.exec(html)
    || /\b((?:19|20)\d{2})\b/.exec(html.slice(0, 6000));
  const year = yearMatch ? Number(yearMatch[1]) : null;

  const episodesMap = new Map();
  const baseUrl = toHttpsUrl(pageUrl, origin) || origin;

  // 1. Встроенный JSON-плейлист вида episodes / playlist / Playerjs file: [...]
  const jsonArrayMatch = /(?:episodes|playlist|file)\s*[:=]\s*(\[[\s\S]{10,20000}?\])/i.exec(html);
  if (jsonArrayMatch?.[1]) {
    try {
      let parsedList;
      try {
        parsedList = JSON.parse(jsonArrayMatch[1]);
      } catch {
        const normalizedJson = jsonArrayMatch[1]
          .replace(/,\s*([}\]])/g, '$1')
          .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":')
          .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"');
        parsedList = JSON.parse(normalizedJson);
      }
      if (Array.isArray(parsedList)) {
        parsedList.forEach((row, idx) => {
          const position = episodePosition(row?.title ?? row?.name ?? row?.episode ?? row?.num, idx);
          if (!Number.isSafeInteger(position) || position < 0 || episodesMap.has(position)) return;
          const rawTarget = String(row?.embed ?? row?.player ?? row?.url ?? row?.src ?? row?.file ?? '').trim();
          const qMap = /\[\d+p?\]/i.test(rawTarget) ? parseQualityMapValue(rawTarget, baseUrl) : {};
          const bestKey = pickBestQualityKey(qMap);
          const embedUrl = (bestKey && qMap[bestKey]) || toHttpsUrl(rawTarget, baseUrl);
          if (!embedUrl) return;
          const isDirectMedia = /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(embedUrl);
          episodesMap.set(position, {
            position,
            name: `Серия ${position}`,
            embedUrl,
            ...(Object.keys(qMap).length ? { qualities: qMap } : {}),
            iframe: !isDirectMedia && !matchesSourceHost(embedUrl, 'shiza'),
          });
        });
      }
    } catch {
      // Fallback to DOM episode selectors below.
    }
  }

  // 2. HTML-кнопки / элементы выбора серий (data-src / data-player / data-file / option)
  if (episodesMap.size === 0) {
    const controlTags = [...html.matchAll(/<(a|button|li|option|div)\b([^>]*\b(?:data-(?:src|url|player|file|iframe)|value)=["'][^"']+["'][^>]*)>([\s\S]*?)<\/\1>/gi)];
    let idx = 0;
    for (const m of controlTags) {
      const attrs = parseAttrMap(m[0]);
      const rawUrl = attrs['data-src'] || attrs['data-player'] || attrs['data-file'] || attrs['data-url'] || attrs['data-iframe'] || attrs.value;
      if (!rawUrl || !/https?:\/\/|\/player|\/embed|\.m3u8|\.mp4/i.test(rawUrl)) continue;
      const embedUrl = toHttpsUrl(decodeHtmlEntities(rawUrl), baseUrl);
      if (!embedUrl) continue;
      const labelText = stripTags(m[3]).trim();
      const rawPos = attrs['data-episode'] || attrs['data-ep'] || attrs['data-num'] || attrs['data-series'] || labelText;
      const position = episodePosition(rawPos, idx);
      idx += 1;
      if (!Number.isSafeInteger(position) || position < 0 || episodesMap.has(position)) continue;
      const isDirectMedia = /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(embedUrl);
      episodesMap.set(position, {
        position,
        name: `Серия ${position}`,
        embedUrl,
        iframe: !isDirectMedia && !matchesSourceHost(embedUrl, 'shiza'),
      });
    }
  }

  // 3. Единичный плеер на странице релиза (<iframe> или встроенный Playerjs)
  if (episodesMap.size === 0) {
    const inlineStreams = extractShizaPlayerStreams(html, baseUrl);
    if (Object.keys(inlineStreams.qualityMap).length > 0 || inlineStreams.masterUrl) {
      const best = pickBestQualityKey(inlineStreams.qualityMap);
      const url = (best && inlineStreams.qualityMap[best]) || inlineStreams.masterUrl;
      if (url) {
        episodesMap.set(1, {
          position: 1,
          name: 'Серия 1',
          embedUrl: url,
          ...(Object.keys(inlineStreams.qualityMap).length ? { qualities: inlineStreams.qualityMap } : {}),
          iframe: false,
        });
      }
    } else {
      const playerUrl = extractShizaPlayerUrl(html, baseUrl);
      if (playerUrl) {
        episodesMap.set(1, {
          position: 1,
          name: 'Серия 1',
          embedUrl: playerUrl,
          iframe: !matchesSourceHost(playerUrl, 'shiza'),
        });
      }
    }
  }

  const episodes = [...episodesMap.values()].sort((a, b) => a.position - b.position);
  return {
    url: baseUrl,
    titleRu,
    titleOrig,
    altNames,
    poster,
    year,
    episodes,
  };
}

/**
 * Загружает и парсит страницу релиза SHIZA Project. При сбое/таймауте возвращает null.
 */
export async function fetchShizaTitle(
  pageUrl,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cfg = getSourceConfig('shiza');
  if (!pageUrl || !cfg?.enabled) return null;
  const requestSignal = signal ?? AbortSignal.timeout(timeoutMs);
  try {
    const parsed = new URL(pageUrl, cfg.baseUrl);
    const res = await fetchWithMirrors(
      `${parsed.pathname}${parsed.search}`,
      { fetcher, signal: requestSignal },
      'shiza',
    );
    if (!res.ok) {
      if (throwOnError && res.status >= 500) {
        throw new Error(`SHIZA HTTP ${res.status}`);
      }
      return null;
    }
    const html = await res.text();
    const absUrl = new URL(`${parsed.pathname}${parsed.search}`, res.origin || cfg.baseUrl).href;
    return parseShizaReleaseHtml(html, absUrl);
  } catch (err) {
    if (throwOnError) throw err;
    return null;
  }
}

/**
 * Находит релиз SHIZA Project по данным релиза Anixart и возвращает список серий.
 */
export async function findShizaForRelease(
  detail,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  if (!detail || !isSourceEnabled('shiza')) return null;
  const queries = [
    shortTitleQuery(detail.titleRu) || detail.titleRu,
    detail.titleRu,
    shortTitleQuery(detail.titleOrig) || detail.titleOrig,
    detail.titleOrig,
  ].filter((q, idx, arr) => q && arr.indexOf(q) === idx);

  const candidates = new Map();
  let anySucceeded = false;
  let lastError = null;

  for (const query of queries) {
    try {
      const items = await searchShizaTitles(query, { fetcher, signal, timeoutMs, throwOnError: true });
      anySucceeded = true;
      for (const item of items) {
        if (!candidates.has(item.url)) candidates.set(item.url, item);
      }
      if (items.some((item) => scoreShizaMatch(item, detail) >= 120)) break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!anySucceeded && lastError) {
    if (throwOnError) throw lastError;
    return null;
  }

  const ranked = [...candidates.values()]
    .map((card) => ({ card, prelimScore: scoreShizaMatch(card, detail) }))
    .filter((entry) => entry.prelimScore > 0)
    .sort((a, b) => b.prelimScore - a.prelimScore)
    .slice(0, 3);

  let bestMatch = null;
  let bestScore = 0;

  for (const { card } of ranked) {
    const pageDetail = await fetchShizaTitle(card.url, { fetcher, signal, timeoutMs, throwOnError });
    if (!pageDetail || pageDetail.episodes.length === 0) continue;
    const verifiedScore = scoreShizaMatch({ ...pageDetail, year: pageDetail.year ?? card.year }, detail);
    if (verifiedScore > bestScore) {
      bestScore = verifiedScore;
      bestMatch = {
        anime: {
          ...card,
          titleOrig: pageDetail.titleOrig || card.titleOrig || '',
          year: pageDetail.year ?? card.year ?? null,
        },
        episodes: pageDetail.episodes,
      };
    }
    if (bestScore >= 120) break;
  }

  if (!bestMatch || bestScore < 60) return null;
  return bestMatch;
}

/**
 * Упрощённый метод для получения списка серий SHIZA Project по релизу Anixart.
 */
export async function fetchShizaEpisodes(detail, options = {}) {
  const match = await findShizaForRelease(detail, options);
  return match?.episodes ?? [];
}

/**
 * Извлекает прямой поток видео (HLS/MP4) для ссылки SHIZA Project (страница релиза, плеер или .m3u8).
 */
export async function resolveShizaStream(
  inputUrl,
  {
    fetcher = globalThis.fetch,
    registerDynamicHost,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
    episodePosition: wantedEp,
  } = {},
) {
  const cfg = getSourceConfig('shiza');
  if (!cfg?.enabled || !isSourceEnabled('shiza')) {
    return emptyVideoResult({ error: 'SOURCE_DISABLED' });
  }
  const normalizedUrl = toHttpsUrl(inputUrl, cfg.baseUrl);
  if (!normalizedUrl || !matchesSourceHost(normalizedUrl, 'shiza')) {
    return emptyVideoResult({ error: 'INVALID_SHIZA_URL' });
  }

  const downloadHeaders = getSourceHeaders('shiza');
  const registerUrl = (url) => {
    if (!url) return;
    registerDynamicMediaHost(url, 'shiza', downloadHeaders);
    try {
      registerDynamicHost?.(url, downloadHeaders);
    } catch { /* ignore */ }
  };

  try {
    const qualityMap = {};
    let masterUrl = null;
    const isDirectMediaUrl = /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(normalizedUrl);

    if (isDirectMediaUrl) {
      masterUrl = normalizedUrl;
      registerUrl(masterUrl);
      if (/\.m3u8(?:[?#]|$)/i.test(masterUrl)) {
        const mRes = await fetcher(masterUrl, {
          headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
          redirect: 'follow',
          signal: signal ?? AbortSignal.timeout(timeoutMs),
        });
        if (!mRes.ok) {
          return emptyVideoResult({ error: `SHIZA_HTTP_${mRes.status}` });
        }
        const playlistText = await mRes.text();
        const { variants, hasSeparateAudio } = parseMasterM3u8Variants(playlistText, masterUrl);
        for (const variant of variants) {
          const key = String(variant.height);
          const resolvedUrl = hasSeparateAudio ? masterUrl : variant.url;
          if (!qualityMap[key]) {
            qualityMap[key] = resolvedUrl;
            registerUrl(resolvedUrl);
          }
        }
      }
      if (Object.keys(qualityMap).length === 0) {
        qualityMap['720'] = masterUrl;
      }
    } else {
      const pageRes = await fetcher(normalizedUrl, {
        headers: downloadHeaders,
        redirect: 'follow',
        signal: signal ?? AbortSignal.timeout(timeoutMs),
      });
      if (!pageRes.ok) {
        return emptyVideoResult({ error: `SHIZA_HTTP_${pageRes.status}` });
      }
      const html = await pageRes.text();
      const extracted = extractShizaPlayerStreams(html, normalizedUrl);
      Object.assign(qualityMap, extracted.qualityMap);
      masterUrl = extracted.masterUrl;

      // Если передана страница релиза без встроенного потока — берём серию и дорезолвиваем плеер.
      if (!masterUrl && Object.keys(qualityMap).length === 0) {
        const parsedRelease = parseShizaReleaseHtml(html, normalizedUrl);
        const picked = wantedEp != null
          ? (parsedRelease.episodes.find((ep) => Number(ep.position) === Number(wantedEp)) ?? parsedRelease.episodes[0])
          : parsedRelease.episodes[0];
        if (picked?.qualities && Object.keys(picked.qualities).length > 0) {
          Object.assign(qualityMap, picked.qualities);
        } else if (picked?.embedUrl && picked.embedUrl !== normalizedUrl && matchesSourceHost(picked.embedUrl, 'shiza')) {
          return await resolveShizaStream(picked.embedUrl, {
            fetcher,
            registerDynamicHost,
            signal,
            timeoutMs,
            episodePosition: wantedEp,
          });
        }
      }

      if (masterUrl && /\.m3u8(?:[?#]|$)/i.test(masterUrl) && Object.keys(qualityMap).length === 0) {
        registerUrl(masterUrl);
        try {
          const mRes = await fetcher(masterUrl, {
            headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
            redirect: 'follow',
            signal: AbortSignal.timeout(Math.min(timeoutMs, 6000)),
          });
          if (mRes.ok) {
            const playlistText = await mRes.text();
            const { variants, hasSeparateAudio } = parseMasterM3u8Variants(playlistText, masterUrl);
            for (const variant of variants) {
              const key = String(variant.height);
              const resolvedUrl = hasSeparateAudio ? masterUrl : variant.url;
              if (!qualityMap[key]) {
                qualityMap[key] = resolvedUrl;
                registerUrl(resolvedUrl);
              }
            }
          }
        } catch {
          // Оставляем masterUrl как fallback-качество.
        }
      }

      for (const qUrl of Object.values(qualityMap)) {
        registerUrl(qUrl);
      }
      if (masterUrl) registerUrl(masterUrl);
      if (Object.keys(qualityMap).length === 0 && masterUrl) {
        qualityMap['720'] = masterUrl;
      }
    }

    const quality = pickBestQualityKey(qualityMap);
    const directUrl = (quality && qualityMap[quality]) || masterUrl || null;
    if (!directUrl) {
      return emptyVideoResult({ error: 'SHIZA_STREAM_MISSING' });
    }
    return {
      directUrl,
      quality,
      qualityMap,
      downloadHeaders,
      skip: null,
      error: null,
    };
  } catch (err) {
    if (isTimeoutError(err)) {
      return emptyVideoResult({ error: 'TIMEOUT' });
    }
    return emptyVideoResult({ error: err?.message || 'SHIZA_RESOLVE_FAILED' });
  }
}

export function createShizaClient({ fetcher = globalThis.fetch, registerDynamicHost } = {}) {
  return {
    search: (query, opts) => searchShizaTitles(query, { fetcher, ...opts }),
    getTitle: (pageUrl, opts) => fetchShizaTitle(pageUrl, { fetcher, ...opts }),
    findForRelease: (detail, opts) => findShizaForRelease(detail, { fetcher, ...opts }),
    resolveStream: (inputUrl, opts) => resolveShizaStream(inputUrl, { fetcher, registerDynamicHost, ...opts }),
  };
}
