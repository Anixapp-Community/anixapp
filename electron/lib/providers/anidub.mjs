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
  isTimeoutError,
  normalizeTitle,
  parseAttrMap,
  parseMasterM3u8Variants,
  pickBestQualityKey,
  shortTitleQuery,
  stripTags,
  toHttpsUrl,
} from './provider-utils.mjs';

function isUtilityPath(pathname) {
  return /^\/(?:index\.php|page\/\d+|category\/|genre\/|year\/|xfsearch\/|user\/|tags\/)?$/i.test(pathname);
}

export function detectAniDubPlayerType(url) {
  const raw = String(url ?? '');
  if (!raw) return 'anidub';
  if (/kodikplayer\.com|kodik\.info|aniqit\.com|anixis\.com|aniqart\.com/i.test(raw)) return 'kodik';
  if (/sibnet\.ru/i.test(raw)) return 'sibnet';
  if (matchesSourceHost(raw, 'anidub') || /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(raw)) return 'anidub';
  return 'external';
}

function extractCardFields(chunk, baseOrigin) {
  const hrefMatch = /\bhref=["']([^"']*(?:\/\d+-[^"'?#]+\.html|\/(?:anime|anime_ova|anime_movie|dorama|releases?)\/[^"'?#]+\.html|\/(?:anime|releases?)\/[^"'?#]+))["']/i.exec(chunk);
  if (!hrefMatch?.[1]) return null;
  const url = toHttpsUrl(decodeHtmlEntities(hrefMatch[1]), baseOrigin);
  if (!url) return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (isUtilityPath(parsed.pathname)) return null;

  const slug = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').pop()?.replace(/\.html$/i, '') || '';
  if (!slug) return null;
  const idMatch = /^(\d+)-/.exec(slug);

  const heading = /<(?:h[1-6]|div|span|a|p)\b[^>]*class=["'][^"']*(?:title|name|newstitle|searchitem)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[1-6]|div|span|a|p)>/i.exec(chunk)?.[1]
    || /<(?:h[1-6])\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(chunk)?.[1]
    || '';
  const anchorAttrs = parseAttrMap(/<a\b[^>]*>/i.exec(chunk)?.[0] || '');
  const imgAttrs = parseAttrMap(/<img\b[^>]*>/i.exec(chunk)?.[0] || '');
  const titleRu = (
    stripTags(heading)
    || decodeHtmlEntities(anchorAttrs.title || anchorAttrs['data-title'] || imgAttrs.alt || '')
    || stripTags(/<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(chunk)?.[1] || '')
  ).trim();
  if (!titleRu) return null;

  const origRaw = /class=["'][^"']*(?:orig|subtitle|eng)[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i.exec(chunk)?.[1]
    || anchorAttrs['data-orig']
    || '';
  const titleOrig = stripTags(origRaw).trim();
  const poster = toHttpsUrl(imgAttrs['data-src'] || imgAttrs.src || '', baseOrigin);
  const yearMatch = /\b((?:19|20)\d{2})\b/.exec(chunk);

  return {
    id: idMatch ? Number(idMatch[1]) : slug,
    slug,
    url: parsed.href,
    titleRu,
    titleOrig,
    poster,
    year: yearMatch ? Number(yearMatch[1]) : null,
  };
}

export function parseAniDubSearchHtml(html, baseOrigin = getSourceOrigin('anidub')) {
  if (!html || typeof html !== 'string') return [];
  const dleIdx = html.indexOf('id="dle-content"');
  const region = dleIdx >= 0 ? html.slice(dleIdx) : html;
  const results = [];
  const seen = new Set();

  const cardBlocks = region.split(/(?=<article\b|<div\b[^>]*class=["'][^"']*(?:searchitem|news|shortstory|short-item|poster|release[-_]?card|anime[-_]?card)\b)/i);
  if (cardBlocks.length > 1) {
    for (const block of cardBlocks.slice(1)) {
      const card = extractCardFields(block.slice(0, 3200), baseOrigin);
      if (card && !seen.has(card.url)) {
        seen.add(card.url);
        results.push(card);
      }
    }
  }

  if (results.length === 0) {
    const anchors = region.matchAll(/<a\b[^>]*\bhref=["'][^"']*(?:\/\d+-[^"'?#]+\.html|\/(?:anime|anime_ova|anime_movie|releases?)\/[^"'?#]+)["'][^>]*>[\s\S]*?<\/a>/gi);
    for (const m of anchors) {
      const card = extractCardFields(m[0], baseOrigin);
      if (card && !seen.has(card.url)) {
        seen.add(card.url);
        results.push(card);
      }
    }
  }

  return results;
}

export async function searchAniDubTitles(
  query,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cleanQuery = String(query ?? '').trim();
  const cfg = getSourceConfig('anidub');
  if (!cleanQuery || !cfg?.enabled) return [];

  const searchPath = cfg.endpoints?.search || '/index.php?do=search';
  const requestSignal = signal ?? AbortSignal.timeout(timeoutMs);

  try {
    const res = await fetchWithMirrors(
      searchPath,
      {
        fetcher,
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: new URLSearchParams({
          do: 'search',
          subaction: 'search',
          search_start: '0',
          full_search: '0',
          result_from: '1',
          story: cleanQuery,
        }),
        signal: requestSignal,
        timeoutMs,
      },
      'anidub',
    );
    if (!res.ok) {
      if (throwOnError && res.status >= 500) {
        throw new Error(`AniDUB HTTP ${res.status}`);
      }
      return [];
    }
    const html = await res.text();
    return parseAniDubSearchHtml(html, res.origin || cfg.baseUrl);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

export function scoreAniDubMatch(cardOrDetail, targetDetail) {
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

function parseQualityMapValue(rawFile, baseOrigin) {
  const qualityMap = {};
  if (!rawFile || typeof rawFile !== 'string') return qualityMap;

  const decoded = decodeHtmlEntities(rawFile.replace(/\\\//g, '/')).trim();
  const parts = decoded.split(/\s*,\s*(?=\[\d+p?\]|https?:\/\/|\/\/|\/)/);
  for (const part of parts) {
    const qMatch = /^\[(\d+)p?\](.+)$/i.exec(part.trim());
    const height = qMatch ? qMatch[1] : null;
    const candidate = toHttpsUrl((qMatch ? qMatch[2] : part).trim(), baseOrigin);
    if (!candidate) continue;
    if (height) {
      qualityMap[height] = candidate;
    } else if (/\.(?:m3u8|mp4)(?:[?#]|$)/i.test(candidate)) {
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

export function extractAniDubPlayerStreams(html, playerUrl = getSourceOrigin('anidub')) {
  const empty = { qualityMap: {}, masterUrl: null, iframeUrl: null, playerType: 'anidub' };
  if (!html || typeof html !== 'string') return empty;
  const base = toHttpsUrl(playerUrl, getSourceOrigin('anidub')) || getSourceOrigin('anidub');
  const qualityMap = {};
  let masterUrl = null;
  let iframeUrl = null;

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
    if (abs && /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(abs)) {
      masterUrl = abs;
      break;
    }
  }

  for (const m of html.matchAll(/\{\s*(?:"(?:src|file|url)"|(?:src|file|url))\s*:\s*["']([^"']+)["'][^}]{0,220}?(?:"(?:label|quality|res)"|(?:label|quality|res))\s*:\s*["']?(\d{3,4})p?["']?/gi)) {
    const src = toHttpsUrl(decodeHtmlEntities(m[1].replace(/\\\//g, '/')), base);
    if (src) qualityMap[m[2]] ??= src;
  }

  if (!masterUrl && Object.keys(qualityMap).length === 0) {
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

  if (!masterUrl && Object.keys(qualityMap).length === 0) {
    for (const m of html.matchAll(/<iframe\b[^>]*>/gi)) {
      const attrs = parseAttrMap(m[0]);
      const abs = toHttpsUrl(attrs['data-src'] || attrs.src || '', base);
      if (abs) {
        iframeUrl = abs;
        break;
      }
    }
  }

  if (!masterUrl) {
    const best = pickBestQualityKey(qualityMap);
    masterUrl = best ? qualityMap[best] : null;
  }

  const playerType = iframeUrl ? detectAniDubPlayerType(iframeUrl) : 'anidub';
  return { qualityMap, masterUrl, iframeUrl, playerType };
}

function playerPriority(playerType) {
  if (playerType === 'anidub') return 0;
  if (playerType === 'kodik') return 1;
  if (playerType === 'sibnet') return 2;
  return 3;
}

export function parseAniDubReleaseHtml(html, pageUrl = getSourceOrigin('anidub')) {
  const origin = getSourceOrigin('anidub');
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
    || decodeHtmlEntities(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1] || ''),
  ).trim();
  const titleOrig = stripTags(
    /class=["'][^"']*(?:original[-_]?title|orig|subtitle)[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i.exec(html)?.[1]
    || '',
  ).trim();
  const posterRaw = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1]
    || /<img\b[^>]*class=["'][^"']*poster[^"']*["'][^>]*src=["']([^"']+)["']/i.exec(html)?.[1]
    || '';
  const poster = toHttpsUrl(decodeHtmlEntities(posterRaw), pageUrl || origin);
  const yearMatch = /(?:Год|Year)[\s\S]{0,60}?\b((?:19|20)\d{2})\b/i.exec(html)
    || /\b((?:19|20)\d{2})\b/.exec(html.slice(0, 6000));
  const year = yearMatch ? Number(yearMatch[1]) : null;

  const episodesMap = new Map();
  const baseUrl = toHttpsUrl(pageUrl, origin) || origin;
  const downloadHeaders = getSourceHeaders('anidub');

  const upsertEpisodeCandidate = (position, candidate) => {
    if (!Number.isSafeInteger(position) || position < 0) return;
    const existing = episodesMap.get(position);
    if (!existing) {
      episodesMap.set(position, {
        ...candidate,
        players: [{ playerType: candidate.playerType, embedUrl: candidate.embedUrl, iframe: candidate.iframe }],
      });
      return;
    }
    if (!existing.players.some((p) => p.embedUrl === candidate.embedUrl)) {
      existing.players.push({ playerType: candidate.playerType, embedUrl: candidate.embedUrl, iframe: candidate.iframe });
    }
    if (playerPriority(candidate.playerType) < playerPriority(existing.playerType)) {
      episodesMap.set(position, {
        ...candidate,
        players: existing.players,
      });
    }
  };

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
          const rawTarget = String(row?.embed ?? row?.player ?? row?.url ?? row?.src ?? row?.file ?? '').trim();
          const qMap = /\[\d+p?\]/i.test(rawTarget) ? parseQualityMapValue(rawTarget, baseUrl) : {};
          const bestKey = pickBestQualityKey(qMap);
          const embedUrl = (bestKey && qMap[bestKey]) || toHttpsUrl(rawTarget, baseUrl);
          if (!embedUrl) return;
          const playerType = detectAniDubPlayerType(embedUrl);
          const isDirectMedia = /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(embedUrl);
          upsertEpisodeCandidate(position, {
            position,
            name: `Серия ${position}`,
            embedUrl,
            playerType,
            ...(Object.keys(qMap).length ? { qualities: qMap } : {}),
            iframe: playerType === 'kodik' || playerType === 'sibnet' || (!isDirectMedia && !matchesSourceHost(embedUrl, 'anidub')),
            downloadHeaders,
          });
        });
      }
    } catch {
      // Fallback to DOM selectors.
    }
  }

  if (episodesMap.size === 0) {
    const controlTags = [...html.matchAll(/<(a|button|li|option|div|span)\b([^>]*\b(?:data-(?:src|url|player|file|iframe|video)|value)=["'][^"']+["'][^>]*)>([\s\S]*?)<\/\1>/gi)];
    let idx = 0;
    for (const m of controlTags) {
      const attrs = parseAttrMap(m[0]);
      const rawUrl = attrs['data-src'] || attrs['data-player'] || attrs['data-file'] || attrs['data-video'] || attrs['data-url'] || attrs['data-iframe'] || attrs.value;
      if (!rawUrl || !/https?:\/\/|\/\/|\/player|\/embed|kodik|sibnet|\.m3u8|\.mp4/i.test(rawUrl)) continue;
      const embedUrl = toHttpsUrl(decodeHtmlEntities(rawUrl), baseUrl);
      if (!embedUrl) continue;
      const labelText = stripTags(m[3]).trim();
      const rawPos = attrs['data-episode'] || attrs['data-ep'] || attrs['data-num'] || attrs['data-series'] || labelText;
      const position = episodePosition(rawPos, idx);
      idx += 1;
      const playerType = detectAniDubPlayerType(embedUrl);
      const isDirectMedia = /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(embedUrl);
      upsertEpisodeCandidate(position, {
        position,
        name: `Серия ${position}`,
        embedUrl,
        playerType,
        iframe: playerType === 'kodik' || playerType === 'sibnet' || (!isDirectMedia && !matchesSourceHost(embedUrl, 'anidub')),
        downloadHeaders,
      });
    }
  }

  if (episodesMap.size === 0) {
    const inlineStreams = extractAniDubPlayerStreams(html, baseUrl);
    if (Object.keys(inlineStreams.qualityMap).length > 0 || inlineStreams.masterUrl) {
      const best = pickBestQualityKey(inlineStreams.qualityMap);
      const url = (best && inlineStreams.qualityMap[best]) || inlineStreams.masterUrl;
      if (url) {
        upsertEpisodeCandidate(1, {
          position: 1,
          name: 'Серия 1',
          embedUrl: url,
          playerType: 'anidub',
          ...(Object.keys(inlineStreams.qualityMap).length ? { qualities: inlineStreams.qualityMap } : {}),
          iframe: false,
          downloadHeaders,
        });
      }
    } else {
      for (const m of html.matchAll(/<iframe\b[^>]*>/gi)) {
        const attrs = parseAttrMap(m[0]);
        const iframeUrl = toHttpsUrl(attrs['data-src'] || attrs.src || '', baseUrl);
        if (!iframeUrl) continue;
        const playerType = detectAniDubPlayerType(iframeUrl);
        upsertEpisodeCandidate(1, {
          position: 1,
          name: 'Серия 1',
          embedUrl: iframeUrl,
          playerType,
          iframe: playerType === 'kodik' || playerType === 'sibnet' || !matchesSourceHost(iframeUrl, 'anidub'),
          downloadHeaders,
        });
      }
    }
  }

  return {
    url: baseUrl,
    titleRu,
    titleOrig,
    altNames: [],
    poster,
    year,
    episodes: [...episodesMap.values()].sort((a, b) => a.position - b.position),
  };
}

export async function fetchAniDubTitle(
  pageUrl,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cfg = getSourceConfig('anidub');
  if (!pageUrl || !cfg?.enabled) return null;
  const requestSignal = signal ?? AbortSignal.timeout(timeoutMs);
  try {
    const parsed = new URL(pageUrl, cfg.baseUrl);
    const res = await fetchWithMirrors(
      `${parsed.pathname}${parsed.search}`,
      { fetcher, signal: requestSignal, timeoutMs },
      'anidub',
    );
    if (!res.ok) {
      if (throwOnError && res.status >= 500) {
        throw new Error(`AniDUB HTTP ${res.status}`);
      }
      return null;
    }
    const html = await res.text();
    const absUrl = new URL(`${parsed.pathname}${parsed.search}`, res.origin || cfg.baseUrl).href;
    return parseAniDubReleaseHtml(html, absUrl);
  } catch (err) {
    if (throwOnError) throw err;
    return null;
  }
}

export async function findAniDubForRelease(
  detail,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  if (!detail || !isSourceEnabled('anidub')) return null;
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
      const items = await searchAniDubTitles(query, { fetcher, signal, timeoutMs, throwOnError: true });
      anySucceeded = true;
      for (const item of items) {
        if (!candidates.has(item.url)) candidates.set(item.url, item);
      }
      if (items.some((item) => scoreAniDubMatch(item, detail) >= 120)) break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!anySucceeded && lastError) {
    if (throwOnError) throw lastError;
    return null;
  }

  const ranked = [...candidates.values()]
    .map((card) => ({ card, prelimScore: scoreAniDubMatch(card, detail) }))
    .filter((entry) => entry.prelimScore > 0)
    .sort((a, b) => b.prelimScore - a.prelimScore)
    .slice(0, 3);

  let bestMatch = null;
  let bestScore = 0;

  for (const { card } of ranked) {
    const pageDetail = await fetchAniDubTitle(card.url, { fetcher, signal, timeoutMs, throwOnError });
    if (!pageDetail || pageDetail.episodes.length === 0) continue;
    const verifiedScore = scoreAniDubMatch({ ...pageDetail, year: pageDetail.year ?? card.year }, detail);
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

export async function fetchAniDubEpisodes(detailOrPageUrl, options = {}) {
  if (!detailOrPageUrl || !isSourceEnabled('anidub')) return [];
  if (typeof detailOrPageUrl === 'string') {
    const title = await fetchAniDubTitle(detailOrPageUrl, options);
    return title?.episodes ?? [];
  }
  const match = await findAniDubForRelease(detailOrPageUrl, options);
  return match?.episodes ?? [];
}

export async function resolveAniDubStream(
  inputUrl,
  {
    fetcher = globalThis.fetch,
    registerDynamicHost,
    resolveExternalEmbed,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
    episodePosition: wantedEp,
    _depth = 0,
  } = {},
) {
  if (_depth > 3) {
    return emptyVideoResult({ error: 'ANIDUB_REDIRECT_LIMIT' });
  }
  const cfg = getSourceConfig('anidub');
  if (!cfg?.enabled || !isSourceEnabled('anidub')) {
    return emptyVideoResult({ error: 'SOURCE_DISABLED' });
  }
  const normalizedUrl = toHttpsUrl(inputUrl, cfg.baseUrl);
  if (!normalizedUrl) {
    return emptyVideoResult({ error: 'INVALID_ANIDUB_URL' });
  }

  const inputType = detectAniDubPlayerType(normalizedUrl);
  const downloadHeaders = getSourceHeaders('anidub');

  if (inputType === 'kodik' || inputType === 'sibnet') {
    if (typeof resolveExternalEmbed === 'function') {
      try {
        const delegated = await resolveExternalEmbed(normalizedUrl);
        if (delegated?.directUrl) return delegated;
        return emptyVideoResult({ error: delegated?.error || `ANIDUB_${inputType.toUpperCase()}_FAILED` });
      } catch (err) {
        return emptyVideoResult({ error: isTimeoutError(err) ? 'TIMEOUT' : (err?.message || 'ANIDUB_DELEGATE_FAILED') });
      }
    }
    return emptyVideoResult({
      error: `ANIDUB_DELEGATE_${inputType.toUpperCase()}`,
      downloadHeaders,
    });
  }

  if (!matchesSourceHost(normalizedUrl, 'anidub')) {
    return emptyVideoResult({ error: 'INVALID_ANIDUB_URL' });
  }

  const registerUrl = (url) => {
    if (!url) return;
    registerDynamicMediaHost(url, 'anidub', downloadHeaders);
    try {
      registerDynamicHost?.(url, downloadHeaders);
    } catch { /* ignore */ }
  };

  try {
    const qualityMap = {};
    let masterUrl = null;
    const isDirectMedia = /\.(?:m3u8|mp4)(?:[?#]|$)/i.test(normalizedUrl);

    if (isDirectMedia) {
      masterUrl = normalizedUrl;
      registerUrl(masterUrl);
      if (/\.m3u8(?:[?#]|$)/i.test(masterUrl)) {
        const mRes = await fetcher(masterUrl, {
          headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
          redirect: 'follow',
          signal: signal ?? AbortSignal.timeout(timeoutMs),
        });
        if (!mRes.ok) {
          return emptyVideoResult({ error: `ANIDUB_HTTP_${mRes.status}` });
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
        return emptyVideoResult({ error: `ANIDUB_HTTP_${pageRes.status}` });
      }
      const html = await pageRes.text();
      const extracted = extractAniDubPlayerStreams(html, normalizedUrl);
      Object.assign(qualityMap, extracted.qualityMap);
      masterUrl = extracted.masterUrl;

      if (!masterUrl && Object.keys(qualityMap).length === 0) {
        const parsedRelease = parseAniDubReleaseHtml(html, normalizedUrl);
        const picked = wantedEp != null
          ? (parsedRelease.episodes.find((ep) => Number(ep.position) === Number(wantedEp)) ?? parsedRelease.episodes[0])
          : parsedRelease.episodes[0];
        if (picked?.qualities && Object.keys(picked.qualities).length > 0) {
          Object.assign(qualityMap, picked.qualities);
        } else if (picked?.embedUrl && picked.embedUrl !== normalizedUrl) {
          return await resolveAniDubStream(picked.embedUrl, {
            fetcher,
            registerDynamicHost,
            resolveExternalEmbed,
            signal,
            timeoutMs,
            episodePosition: wantedEp,
            _depth: _depth + 1,
          });
        } else if (extracted.iframeUrl && extracted.iframeUrl !== normalizedUrl) {
          return await resolveAniDubStream(extracted.iframeUrl, {
            fetcher,
            registerDynamicHost,
            resolveExternalEmbed,
            signal,
            timeoutMs,
            episodePosition: wantedEp,
            _depth: _depth + 1,
          });
        }
      }

      if (masterUrl && /\.m3u8(?:[?#]|$)/i.test(masterUrl) && Object.keys(qualityMap).length === 0) {
        registerUrl(masterUrl);
        try {
          const mRes = await fetcher(masterUrl, {
            headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
            redirect: 'follow',
            signal: signal ?? AbortSignal.timeout(Math.min(timeoutMs, 6000)),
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
          // Keep masterUrl fallback.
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
      return emptyVideoResult({ error: 'ANIDUB_STREAM_MISSING' });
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
    return emptyVideoResult({ error: err?.message || 'ANIDUB_RESOLVE_FAILED' });
  }
}

export function createAniDubClient({ fetcher = globalThis.fetch, registerDynamicHost, resolveExternalEmbed } = {}) {
  return {
    search: (query, opts) => searchAniDubTitles(query, { fetcher, ...opts }),
    getTitle: (pageUrl, opts) => fetchAniDubTitle(pageUrl, { fetcher, ...opts }),
    findForRelease: (detail, opts) => findAniDubForRelease(detail, { fetcher, ...opts }),
    fetchEpisodes: (detailOrUrl, opts) => fetchAniDubEpisodes(detailOrUrl, { fetcher, ...opts }),
    resolveStream: (inputUrl, opts) => resolveAniDubStream(inputUrl, { fetcher, registerDynamicHost, resolveExternalEmbed, ...opts }),
  };
}
