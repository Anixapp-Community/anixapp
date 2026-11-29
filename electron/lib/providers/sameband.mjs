import {
  getSourceConfig,
  getSourceHeaders,
  isSourceEnabled,
  matchesSourceHost,
  registerDynamicMediaHost,
} from '../source-domains.mjs';
import {
  DEFAULT_PROVIDER_TIMEOUT_MS,
  emptyVideoResult,
  episodePosition,
  normalizeTitle,
  pickBestQualityKey,
  secureUrl,
  toHttpsUrl,
} from './provider-utils.mjs';

export function sameBandTitleKey(value) {
  const words = String(value ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.sort().join(' ');
}

function urlOnSameBandSite(value, base) {
  const cfg = getSourceConfig('sameband');
  if (!value || !cfg) return null;
  try {
    const resolved = new URL(value, base || cfg.baseUrl);
    return matchesSourceHost(resolved.href, 'sameband') ? secureUrl(resolved.href) : null;
  } catch {
    return null;
  }
}

export function parseSameBandSearchHtml(html, baseUrl) {
  if (!html || typeof html !== 'string') return [];
  const cfg = getSourceConfig('sameband');
  const origin = baseUrl || cfg?.baseUrl || '';
  const items = [];
  for (const card of html.split(/<div\b[^>]*class=["'][^"']*\bcol-auto\b[^"']*["']/i).slice(1)) {
    const title = /<[^>]*class=["'][^"']*\bposter\b[^"']*["'][^>]*\btitle=["']([^"']+)/i.exec(card)?.[1];
    const link = /<a\b[^>]*\bhref=["']([^"']*\/anime\/[^"']+\.html)["']/i.exec(card)?.[1];
    const url = link && urlOnSameBandSite(link, origin);
    if (url && title) items.push({ title, url });
  }
  return items;
}

export function parseSameBandPlaylistRows(rows, playlistUrl) {
  const cfg = getSourceConfig('sameband');
  const base = playlistUrl || cfg?.baseUrl || '';
  const downloadHeaders = getSourceHeaders('sameband');
  return (Array.isArray(rows) ? rows : []).map((row, index) => {
    const qualities = Object.fromEntries(String(row?.file ?? '').split(',').flatMap((item) => {
      const match = /^\[(\d+)p\](\/v\/[^,]+\.m3u8)$/i.exec(item.trim());
      const url = match && urlOnSameBandSite(match[2], base);
      if (url) registerDynamicMediaHost(url, 'sameband', downloadHeaders);
      return url ? [[match[1], url]] : [];
    }));
    return {
      position: episodePosition(String(row?.title ?? '').replace(/<[^>]*>/g, ''), index),
      qualities,
      downloadHeaders,
    };
  });
}

async function sameBandRequest(url, { fetcher = globalThis.fetch, form, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS } = {}) {
  const headers = getSourceHeaders('sameband');
  const res = await fetcher(url, {
    ...(form && { method: 'POST', body: new URLSearchParams(form) }),
    headers: form
      ? { ...headers, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }
      : headers,
    redirect: 'error',
    signal: signal ?? AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`SameBand HTTP ${res.status}`);
  return res;
}

export async function searchSameBandTitles(
  query,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cleanQuery = String(query ?? '').trim();
  const cfg = getSourceConfig('sameband');
  if (!cleanQuery || !cfg?.enabled) return [];
  const searchUrl = new URL(cfg.endpoints?.search || '/index.php?do=search', cfg.baseUrl).href;
  try {
    const res = await sameBandRequest(searchUrl, {
      fetcher,
      signal,
      timeoutMs,
      form: {
        do: 'search',
        subaction: 'search',
        search_start: '0',
        full_search: '0',
        result_from: '1',
        story: cleanQuery,
      },
    });
    const html = await res.text();
    return parseSameBandSearchHtml(html, cfg.baseUrl);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

function resolveConfirmedFrierenPage(detail) {
  const cfg = getSourceConfig('sameband');
  const sbMirror = (cfg?.mirrors ?? []).find((m) => m.includes('sb.')) || cfg?.baseUrl;
  const titleMatches = (value) => [detail?.titleRu, detail?.titleOrig]
    .some((title) => title && normalizeTitle(title) === normalizeTitle(value));
  const shikiId = detail?.shikiId;
  const firstSeason = shikiId === 52991 || (!shikiId && (!detail?.year || Number(detail.year) === 2023) && (
    titleMatches('Sousou no Frieren')
    || titleMatches('Провожающая в последний путь Фрирен')
    || titleMatches('Фрирен: провожающая в последний путь')
  ));
  if (!firstSeason || !sbMirror) return null;
  return new URL('/anime/37-friren-provozhajuschaja-v-poslednij-put.html', sbMirror).href;
}

export async function fetchSameBandEpisodes(
  detail,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cfg = getSourceConfig('sameband');
  if (!detail || !cfg?.enabled) return [];

  try {
    let page = resolveConfirmedFrierenPage(detail);
    if (!page && detail.titleRu) {
      const candidates = await searchSameBandTitles(detail.titleRu, { fetcher, signal, timeoutMs, throwOnError: true });
      const matchedLinks = new Set();
      for (const item of candidates) {
        if ([detail.titleRu, detail.titleOrig].some((name) =>
          name && sameBandTitleKey(name) === sameBandTitleKey(item.title))) {
          matchedLinks.add(item.url);
        }
      }
      if (matchedLinks.size !== 1) return [];
      page = urlOnSameBandSite([...matchedLinks][0], cfg.baseUrl);
    }
    if (!page) return [];

    const html = await (await sameBandRequest(page, { fetcher, signal, timeoutMs })).text();
    const player = urlOnSameBandSite(
      /<iframe\b[^>]*\bsrc=["']([^"']*\/(?:pl\/a|v\/play)\/[^"']+)["']/i.exec(html)?.[1],
      page,
    );
    if (!player) return [];
    const playerHtml = await (await sameBandRequest(player, { fetcher, signal, timeoutMs })).text();
    const playlist = urlOnSameBandSite(
      /\bfile\s*:\s*["']([^"']*\/v\/list\/[^"']+)["']/i.exec(playerHtml)?.[1],
      player,
    );
    if (!playlist) return [];
    const rows = await (await sameBandRequest(playlist, { fetcher, signal, timeoutMs })).json();
    return parseSameBandPlaylistRows(rows, playlist);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

export async function resolveSameBandStream(
  inputUrl,
  { fetcher = globalThis.fetch, registerDynamicHost, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, episodePosition: wantedEp } = {},
) {
  if (!isSourceEnabled('sameband')) {
    return emptyVideoResult({ error: 'SOURCE_DISABLED' });
  }
  const cfg = getSourceConfig('sameband');
  const normalizedUrl = toHttpsUrl(inputUrl, cfg.baseUrl);
  if (!normalizedUrl || !matchesSourceHost(normalizedUrl, 'sameband')) {
    return emptyVideoResult({ error: 'INVALID_SAMEBAND_URL' });
  }

  const downloadHeaders = getSourceHeaders('sameband');
  const registerUrl = (url) => {
    registerDynamicMediaHost(url, 'sameband', downloadHeaders);
    try {
      registerDynamicHost?.(url, downloadHeaders);
    } catch { /* ignore */ }
  };

  try {
    let qualityMap = {};
    if (/\.m3u8(?:[?#]|$)/i.test(normalizedUrl)) {
      const mRes = await fetcher(normalizedUrl, {
        headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
        redirect: 'follow',
        signal: signal ?? AbortSignal.timeout(Math.min(timeoutMs, 6000)),
      });
      if (!mRes.ok) {
        return emptyVideoResult({ error: `SAMEBAND_HTTP_${mRes.status}` });
      }
      qualityMap = { '720': normalizedUrl };
      registerUrl(normalizedUrl);
    } else {
      let playlistUrl = null;
      if (/\/v\/list\//i.test(normalizedUrl)) {
        playlistUrl = normalizedUrl;
      } else if (/\/(?:pl\/a|v\/play)\//i.test(normalizedUrl)) {
        const playerHtml = await (await sameBandRequest(normalizedUrl, { fetcher, signal, timeoutMs })).text();
        playlistUrl = urlOnSameBandSite(
          /\bfile\s*:\s*["']([^"']*\/v\/list\/[^"']+)["']/i.exec(playerHtml)?.[1],
          normalizedUrl,
        );
      } else {
        const pageHtml = await (await sameBandRequest(normalizedUrl, { fetcher, signal, timeoutMs })).text();
        const playerUrl = urlOnSameBandSite(
          /<iframe\b[^>]*\bsrc=["']([^"']*\/(?:pl\/a|v\/play)\/[^"']+)["']/i.exec(pageHtml)?.[1],
          normalizedUrl,
        );
        if (playerUrl) {
          const playerHtml = await (await sameBandRequest(playerUrl, { fetcher, signal, timeoutMs })).text();
          playlistUrl = urlOnSameBandSite(
            /\bfile\s*:\s*["']([^"']*\/v\/list\/[^"']+)["']/i.exec(playerHtml)?.[1],
            playerUrl,
          );
        }
      }
      if (!playlistUrl) return emptyVideoResult({ error: 'SAMEBAND_STREAM_MISSING' });
      const rows = await (await sameBandRequest(playlistUrl, { fetcher, signal, timeoutMs })).json();
      const parsedRows = parseSameBandPlaylistRows(rows, playlistUrl);
      const picked = wantedEp != null
        ? (parsedRows.find((r) => Number(r.position) === Number(wantedEp)) ?? parsedRows[0])
        : parsedRows[0];
      qualityMap = picked?.qualities ?? {};
      for (const qUrl of Object.values(qualityMap)) {
        if (qUrl) registerUrl(qUrl);
      }
    }

    const quality = pickBestQualityKey(qualityMap);
    const directUrl = (quality && qualityMap[quality]) || null;
    if (!directUrl) return emptyVideoResult({ error: 'SAMEBAND_STREAM_MISSING' });
    return {
      directUrl,
      quality,
      qualityMap,
      downloadHeaders,
      skip: null,
      error: null,
    };
  } catch (err) {
    return emptyVideoResult({ error: err?.message || 'SAMEBAND_RESOLVE_FAILED' });
  }
}
