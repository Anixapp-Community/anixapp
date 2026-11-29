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
  fetchWithMirrors,
  normalizeTitle,
  parseAttrMap,
  parseMasterM3u8Variants,
  pickBestQualityKey,
  shortTitleQuery,
  stripTags,
  toHttpsUrl,
} from './provider-utils.mjs';

export { decodeHtmlEntities, normalizeTitle, parseMasterM3u8Variants };

const DEFAULT_TIMEOUT_MS = DEFAULT_PROVIDER_TIMEOUT_MS;

export function parseAnimeGoSearchHtml(html, baseOrigin = getSourceOrigin('animego')) {
  if (!html || typeof html !== 'string') return [];
  const chunks = html.split(/<div\b[^>]*class="[^"]*\bani-grid__item\b(?![_-])[^"]*"/i);
  const seen = new Set();
  const results = [];

  for (let i = 1; i < chunks.length; i += 1) {
    const chunk = chunks[i].slice(0, 2600);
    const linkMatch = /href=["'](?:https?:\/\/[^"']+)?(\/anime\/([^"'/?#]+)-(\d+))["']/i.exec(chunk);
    if (!linkMatch) continue;
    const id = Number(linkMatch[3]);
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);

    const titleBlock = /class="[^"]*\bani-grid__item-title\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk)?.[1] || '';
    const titleAttr = /\btitle=["']([^"']+)["']/i.exec(titleBlock)?.[1];
    const titleRu = stripTags(titleAttr || titleBlock);
    const origMatch = /class="[^"]*\bfw-lighter\s+small\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk)?.[1];
    const titleOrig = stripTags(origMatch);

    const metaTokens = [...chunk.matchAll(/class="[^"]*\bani-grid__item-genres__link\b[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)]
      .map((m) => stripTags(m[1]))
      .filter(Boolean);
    const yearToken = metaTokens.find((t) => /^(?:19|20)\d{2}$/.test(t));
    const kindToken = metaTokens.find((t) => t !== yearToken) || null;
    const url = toHttpsUrl(linkMatch[1], baseOrigin);

    if (!titleRu && !titleOrig) continue;
    results.push({
      id,
      slug: linkMatch[2],
      url,
      titleRu: titleRu || titleOrig,
      titleOrig: titleOrig || '',
      kind: kindToken,
      year: yearToken ? Number(yearToken) : null,
    });
  }
  return results;
}

export async function searchAnimeGoTitles(query, { fetcher = globalThis.fetch, signal, throwOnError = false } = {}) {
  const cleanQuery = String(query ?? '').trim();
  const cfg = getSourceConfig('animego');
  if (!cleanQuery || !cfg?.enabled) return [];
  const searchPath = cfg.endpoints?.search || '/search/anime';
  try {
    const res = await fetchWithMirrors(
      `${searchPath}?q=${encodeURIComponent(cleanQuery)}`,
      { fetcher, signal },
      'animego',
    );
    if (!res.ok) return [];
    const html = await res.text();
    return parseAnimeGoSearchHtml(html, res.origin || cfg.baseUrl);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

export function scoreAnimeGoMatch(card, detail) {
  if (!card || !detail) return 0;
  const targetOrig = normalizeTitle(detail.titleOrig);
  const targetRu = normalizeTitle(detail.titleRu);
  const targetMain = normalizeTitle(detail.title);
  const targets = [targetRu, targetOrig, targetMain].filter(Boolean);
  const candidates = [normalizeTitle(card.titleRu), normalizeTitle(card.titleOrig)].filter(Boolean);
  if (!targets.length || !candidates.length) return 0;

  let score = 0;
  let exact = false;
  for (const cand of candidates) {
    for (const target of targets) {
      if (cand === target) {
        score = Math.max(score, 120);
        exact = true;
      } else if (target.length >= 4 && (cand.includes(target) || target.includes(cand))) {
        const diff = Math.abs(cand.length - target.length);
        score = Math.max(score, 75 - Math.min(35, diff));
      }
    }
  }
  if (score === 0) return 0;

  const spinoffRe = /(?:mini\s*anime|мини[- ]?аниме|\bova\b|\bona\b|special|спешл|recap|рекап|\bфильм\b|movie)/i;
  const targetStr = `${detail.titleRu ?? ''} ${detail.titleOrig ?? ''} ${detail.title ?? ''}`;
  const cardStr = `${card.titleRu ?? ''} ${card.titleOrig ?? ''} ${card.kind ?? ''}`;
  if (!spinoffRe.test(targetStr) && spinoffRe.test(cardStr)) {
    score -= 40;
  }

  if (detail.year && card.year) {
    const yearDiff = Math.abs(Number(card.year) - Number(detail.year));
    if (yearDiff === 0) score += 25;
    else if (yearDiff >= 2) score -= exact ? 15 : 35;
  }
  return score;
}

export function buildAniboomEpisodeUrl(embedBaseUrl, episodePosition) {
  const aniboomOrigin = getSourceOrigin('aniboom');
  const abs = toHttpsUrl(embedBaseUrl, aniboomOrigin);
  if (!abs) return null;
  try {
    const parsed = new URL(abs);
    if (episodePosition != null && Number.isFinite(Number(episodePosition))) {
      parsed.searchParams.set('episode', String(Number(episodePosition)));
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function parseAnimeGoPlayerHtml(html) {
  if (!html || typeof html !== 'string') {
    return { episodes: [], translations: [] };
  }
  const aniboomOrigin = getSourceOrigin('aniboom');

  const epMap = new Map();
  const epTags = [...html.matchAll(/<div\b[^>]*\bdata-episode-number=["'][^"']+["'][^>]*>/gi)];
  for (const m of epTags) {
    const attrs = parseAttrMap(m[0]);
    const position = Number(attrs['data-episode-number']);
    if (!Number.isSafeInteger(position) || position < 0) continue;
    if (!epMap.has(position)) {
      epMap.set(position, {
        position,
        episodeId: attrs['data-episode'] || null,
        name: `Серия ${position}`,
      });
    }
  }

  const totalMatch = /data-anime-player-episodes-total-value=["'](\d+)["']/i.exec(html);
  const totalCount = totalMatch ? Number(totalMatch[1]) : 0;
  if (totalCount > epMap.size && totalCount <= 2000) {
    const hasOne = epMap.size === 0 || epMap.has(1);
    if (hasOne) {
      for (let pos = 1; pos <= totalCount; pos += 1) {
        if (!epMap.has(pos)) {
          epMap.set(pos, { position: pos, episodeId: null, name: `Серия ${pos}` });
        }
      }
    }
  }
  const episodes = [...epMap.values()].sort((a, b) => a.position - b.position);

  const translations = [];
  const seenTranslations = new Set();
  const btnMatches = [...html.matchAll(/<button\b[^>]*\bdata-player=["'][^"']+["'][^>]*>/gi)];
  for (const m of btnMatches) {
    const attrs = parseAttrMap(m[0]);
    const providerSlug = String(attrs['data-provider-slug'] || '').toLowerCase();
    const rawPlayer = attrs['data-player'];
    const embedUrl = toHttpsUrl(rawPlayer, aniboomOrigin);
    if (!embedUrl) continue;
    const isAniboom = providerSlug === 'aniboom' || matchesSourceHost(embedUrl, 'aniboom');
    if (!isAniboom) continue;

    const translationId = String(attrs['data-translation-id'] || attrs['data-ptranslation'] || '');
    const title = String(attrs['data-translation-title'] || '').trim() || `Озвучка ${translationId || translations.length + 1}`;
    const dedupeKey = `${translationId}:${title.toLowerCase()}:${embedUrl}`;
    if (seenTranslations.has(dedupeKey)) continue;
    seenTranslations.add(dedupeKey);

    translations.push({
      providerSlug: 'aniboom',
      translationId,
      name: title,
      embedBaseUrl: embedUrl,
      episodes: episodes.map((ep) => ({
        position: ep.position,
        name: ep.name,
        embedUrl: buildAniboomEpisodeUrl(embedUrl, ep.position) || embedUrl,
      })),
    });
  }

  return { episodes, translations };
}

export async function fetchAnimeGoPlayerData(animeId, { fetcher = globalThis.fetch, signal, throwOnError = false } = {}) {
  const id = Number(animeId);
  const cfg = getSourceConfig('animego');
  if (!Number.isSafeInteger(id) || id <= 0 || !cfg?.enabled) {
    return { episodes: [], translations: [] };
  }
  const template = cfg.endpoints?.player || '/player/{id}';
  const playerPath = `${template.replace('{id}', String(id))}?_allow=true`;
  try {
    const res = await fetchWithMirrors(
      playerPath,
      { fetcher, headers: cfg.ajaxHeaders, signal },
      'animego',
    );
    if (!res.ok) return { episodes: [], translations: [] };
    const payload = await res.json();
    const content = String(payload?.data?.content ?? '');
    return parseAnimeGoPlayerHtml(content);
  } catch (err) {
    if (throwOnError) throw err;
    return { episodes: [], translations: [] };
  }
}

function parseAniboomParameters(html) {
  if (!html || typeof html !== 'string') return null;
  const dpMatch = /data-parameters=["']([^"']+)["']/i.exec(html);
  if (dpMatch?.[1]) {
    try {
      return JSON.parse(decodeHtmlEntities(dpMatch[1]));
    } catch { /* fallback below */ }
  }
  const hlsField = /"hls"\s*:\s*("(?:\{[^"]+\}|[^"]*master\.m3u8[^"]*)"|\{[^}]+\})/i.exec(html);
  if (hlsField?.[1]) {
    try {
      const raw = hlsField[1].startsWith('"') ? JSON.parse(hlsField[1]) : hlsField[1];
      return { hls: raw };
    } catch { /* ignore */ }
  }
  return null;
}

export async function resolveAniboomStream(
  embedUrl,
  { fetcher = globalThis.fetch, registerDynamicHost, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) {
  const aniboomCfg = getSourceConfig('aniboom');
  if (!aniboomCfg?.enabled) {
    return emptyVideoResult({ error: 'SOURCE_DISABLED' });
  }
  const animegoCfg = getSourceConfig('animego');
  const normalizedUrl = toHttpsUrl(embedUrl, aniboomCfg.baseUrl);
  if (!normalizedUrl || !matchesSourceHost(normalizedUrl, 'aniboom')) {
    return emptyVideoResult({ error: 'INVALID_ANIBOOM_URL' });
  }

  try {
    const embedHeaders = {
      ...getSourceHeaders('aniboom'),
      Referer: animegoCfg?.headers?.Referer || `${getSourceOrigin('animego')}/`,
      Origin: getSourceOrigin('animego') || getSourceOrigin('aniboom'),
    };
    const res = await fetcher(normalizedUrl, {
      headers: embedHeaders,
      redirect: 'follow',
      signal: signal ?? AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return emptyVideoResult({ error: `ANIBOOM_HTTP_${res.status}` });
    }
    const html = await res.text();
    const params = parseAniboomParameters(html);
    if (!params) {
      return emptyVideoResult({ error: 'ANIBOOM_PARAMS_MISSING' });
    }

    const parseMediaObj = (val) => {
      if (!val) return null;
      if (typeof val === 'string') {
        try { return JSON.parse(val); } catch { return { src: val }; }
      }
      return typeof val === 'object' ? val : null;
    };

    const hlsObj = parseMediaObj(params.hls) || parseMediaObj(params.fallbackHls);
    const dashObj = parseMediaObj(params.dash) || parseMediaObj(params.fallbackDash);
    const masterUrl = toHttpsUrl(hlsObj?.src, aniboomCfg.baseUrl)
      || toHttpsUrl(dashObj?.src, aniboomCfg.baseUrl);
    if (!masterUrl) {
      return emptyVideoResult({ error: 'ANIBOOM_STREAM_MISSING' });
    }

    const downloadHeaders = getSourceHeaders('aniboom');
    registerDynamicMediaHost(masterUrl, 'aniboom', downloadHeaders);
    try {
      registerDynamicHost?.(masterUrl, downloadHeaders);
    } catch { /* ignore */ }

    const qualityMap = {};
    const isHls = /\.m3u8(?:[?#]|$)/i.test(masterUrl);
    if (isHls) {
      try {
        const mRes = await fetcher(masterUrl, {
          headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
          redirect: 'follow',
          signal: AbortSignal.timeout(Math.min(timeoutMs, 5500)),
        });
        if (mRes.ok) {
          const playlistText = await mRes.text();
          const { variants, hasSeparateAudio } = parseMasterM3u8Variants(playlistText, masterUrl);
          for (const variant of variants) {
            const key = String(variant.height);
            if (!qualityMap[key]) {
              // Demuxed HLS variants (separate audio track) need the master playlist URL to retain audio.
              qualityMap[key] = hasSeparateAudio ? masterUrl : variant.url;
            }
          }
        }
      } catch {
        // Keep master playlist URL if variant metadata fetch times out.
      }
    }

    if (Object.keys(qualityMap).length === 0) {
      const hintHeight = /^\d{3,4}/.exec(String(params.qualityVideo || params.quality || ''))?.[0];
      qualityMap[hintHeight || '1080'] = masterUrl;
    }

    const quality = pickBestQualityKey(qualityMap);
    return {
      directUrl: masterUrl,
      quality,
      qualityMap,
      downloadHeaders,
      skip: null,
      error: null,
    };
  } catch (err) {
    return emptyVideoResult({ error: err?.message || 'ANIBOOM_RESOLVE_FAILED' });
  }
}

export async function findAnimeGoForRelease(detail, { fetcher = globalThis.fetch, throwOnError = false } = {}) {
  if (!detail || !isSourceEnabled('animego')) return null;
  const queries = [
    shortTitleQuery(detail.titleRu) || detail.titleRu,
    shortTitleQuery(detail.titleOrig) || detail.titleOrig,
    detail.titleRu,
    detail.titleOrig,
  ].filter((q, idx, arr) => q && arr.indexOf(q) === idx);

  const candidates = new Map();
  let anySucceeded = false;
  let lastError = null;
  for (const query of queries) {
    try {
      const items = await searchAnimeGoTitles(query, { fetcher, throwOnError: true });
      anySucceeded = true;
      for (const item of items) {
        if (!candidates.has(item.id)) candidates.set(item.id, item);
      }
      if (items.some((item) => scoreAnimeGoMatch(item, detail) >= 120)) break;
    } catch (err) {
      lastError = err;
    }
  }
  if (!anySucceeded && lastError) {
    if (throwOnError) throw lastError;
    return null;
  }

  let best = null;
  let bestScore = 0;
  for (const card of candidates.values()) {
    const score = scoreAnimeGoMatch(card, detail);
    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }
  if (!best || bestScore < 50) return null;

  const player = await fetchAnimeGoPlayerData(best.id, { fetcher, throwOnError });
  return {
    anime: best,
    episodes: player.episodes,
    translations: player.translations,
  };
}

export function createAnimeGoClient({ fetcher = globalThis.fetch, registerDynamicHost } = {}) {
  return {
    search: (query, opts) => searchAnimeGoTitles(query, { fetcher, ...opts }),
    getPlayerData: (animeId, opts) => fetchAnimeGoPlayerData(animeId, { fetcher, ...opts }),
    resolveStream: (embedUrl, opts) => resolveAniboomStream(embedUrl, { fetcher, registerDynamicHost, ...opts }),
    findForRelease: (detail, opts) => findAnimeGoForRelease(detail, { fetcher, ...opts }),
  };
}
