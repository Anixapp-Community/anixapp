import {
  getSourceConfig,
  getSourceHeaders,
  isSourceEnabled,
  matchesSourceHost,
  registerDynamicMediaHost,
} from '../source-domains.mjs';
import {
  DEFAULT_PROVIDER_TIMEOUT_MS,
  decodeHtmlEntities,
  emptyVideoResult,
  isTimeoutError,
  normalizeTitle,
  parseAttrMap,
  shortTitleQuery,
  stripTags,
  toHttpUrl,
} from './provider-utils.mjs';

const VIDEO_EXT_RE = /\.(?:mkv|mp4|avi|webm|mov|m4v|ts)$/i;
const DEFAULT_TRACKER_DEFS = [
  { id: 'rutracker', name: 'RuTracker', baseUrl: 'https://rutracker.org', buildPath: (q) => `/forum/tracker.php?nm=${encodeURIComponent(q)}` },
  { id: 'nnmclub', name: 'NNM-Club', baseUrl: 'https://nnmclub.to', buildPath: (q) => `/forum/tracker.php?nm=${encodeURIComponent(q)}` },
  { id: 'kinozal', name: 'Kinozal', baseUrl: 'https://kinozal.tv', buildPath: (q) => `/browse.php?s=${encodeURIComponent(q)}` },
  { id: 'anidub', name: 'AniDUB Tracker', baseUrl: 'https://tr.anidub.com', buildPath: (q) => `/index.php?do=search&subaction=search&story=${encodeURIComponent(q)}` },
];

export function getTorrServerBaseUrl(overrideUrl) {
  const envUrl = typeof process !== 'undefined' && process?.env?.TORRSERVER_URL
    ? String(process.env.TORRSERVER_URL).trim()
    : '';
  const cfg = getSourceConfig('torrserver');
  const raw = overrideUrl || envUrl || cfg?.baseUrl || 'http://127.0.0.1:8090';
  return String(raw).trim().replace(/\/+$/, '');
}

function buildTorrServerHeaders(baseUrl) {
  const cfgHeaders = getSourceHeaders('torrserver');
  const cleanBase = getTorrServerBaseUrl(baseUrl);
  return {
    ...cfgHeaders,
    Referer: `${cleanBase}/`,
    Origin: cleanBase,
  };
}

export function extractHashFromMagnet(magnet) {
  const match = /xt=urn:btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i.exec(String(magnet ?? ''));
  return match ? match[1].toLowerCase() : null;
}

export function buildTorrServerStreamUrl(baseUrl, hashOrLink, fileId, fileName = 'video.mkv') {
  const cleanBase = getTorrServerBaseUrl(baseUrl);
  const safeName = encodeURIComponent(String(fileName || 'video.mkv').split(/[/\\]/).pop() || 'video.mkv');
  return `${cleanBase}/stream/${safeName}?link=${encodeURIComponent(String(hashOrLink))}&index=${encodeURIComponent(String(fileId))}&play`;
}

function guessQualityFromName(text) {
  const raw = String(text ?? '');
  if (/2160p?|4k|uhd/i.test(raw)) return '2160';
  if (/1440p?/i.test(raw)) return '1440';
  if (/1080p?|bdrip|bdremux|fhd/i.test(raw)) return '1080';
  if (/720p?|hdrip/i.test(raw)) return '720';
  if (/480p?|dvdrip/i.test(raw)) return '480';
  if (/360p?/i.test(raw)) return '360';
  return '1080';
}

function parseEpisodeFromTorrentPath(filePath, fallbackIndex) {
  const fileName = String(filePath ?? '').split(/[/\\]/).pop() || '';
  const clean = fileName.replace(/\.[^.]+$/, '');
  const patterns = [
    /(\d+)\s*(?:серия|эпизод|выпуск)/i,
    /(?:s\d+)?e(\d{1,4})/i,
    /(?:ep\.?|episode)\s*[-_#№.\s]*(\d{1,4})/i,
    /(?:^|[\s._\-[(\]])(\d{1,3})(?=[\s._\-)\]]|v\d|$)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(clean);
    if (m?.[1]) {
      const num = Number(m[1]);
      if (Number.isSafeInteger(num) && num > 0 && num < 1900) return num;
    }
  }
  return fallbackIndex + 1;
}

export function parseTorrentVideoFiles(fileStats, hashOrLink, baseUrl, downloadHeaders = buildTorrServerHeaders(baseUrl)) {
  if (!Array.isArray(fileStats) || !hashOrLink) return [];
  const files = [];
  const seenPos = new Set();

  fileStats.forEach((entry, idx) => {
    const filePath = String(entry?.path ?? entry?.name ?? entry?.Path ?? '').trim();
    if (!filePath || !VIDEO_EXT_RE.test(filePath)) return;
    if (/\bsample\b/i.test(filePath)) return;

    const fileId = entry?.id ?? entry?.Id ?? (idx + 1);
    const fileName = filePath.split(/[/\\]/).pop() || `episode_${fileId}.mkv`;
    const position = parseEpisodeFromTorrentPath(filePath, files.length);
    const uniquePos = seenPos.has(position) ? files.length + 1 : position;
    seenPos.add(uniquePos);

    const streamUrl = entry?.streamUrl
      ? toHttpUrl(entry.streamUrl, baseUrl)
      : buildTorrServerStreamUrl(baseUrl, hashOrLink, fileId, fileName);
    if (!streamUrl) return;

    const quality = guessQualityFromName(filePath);
    files.push({
      id: fileId,
      path: filePath,
      fileName,
      length: Number(entry?.length ?? entry?.Length ?? 0) || 0,
      position: uniquePos,
      name: `Серия ${uniquePos}`,
      streamUrl,
      embedUrl: streamUrl,
      iframe: false,
      quality,
      qualities: { [quality]: streamUrl },
      downloadHeaders,
    });
  });

  return files.sort((a, b) => a.position - b.position);
}

export async function checkTorrServerStatus({
  baseUrl,
  fetcher = globalThis.fetch,
  signal,
  timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
} = {}) {
  const cfg = getSourceConfig('torrserver');
  const base = getTorrServerBaseUrl(baseUrl);
  if (!cfg?.enabled) {
    return { ok: false, version: null, baseUrl: base, error: 'SOURCE_DISABLED' };
  }
  const effectiveTimeout = Math.min(timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS, 2500);
  try {
    const res = await fetcher(`${base}/echo`, {
      method: 'GET',
      headers: buildTorrServerHeaders(base),
      signal: signal ?? AbortSignal.timeout(effectiveTimeout),
    });
    if (!res.ok) {
      return { ok: false, version: null, baseUrl: base, error: `TORRSERVER_HTTP_${res.status}` };
    }
    const text = (await res.text()).trim();
    return { ok: true, version: text || 'ok', baseUrl: base, error: null };
  } catch (err) {
    return {
      ok: false,
      version: null,
      baseUrl: base,
      error: isTimeoutError(err) ? 'TIMEOUT' : (err?.message || 'TORRSERVER_UNAVAILABLE'),
    };
  }
}

export async function uploadTorrentToTorrServer({
  link,
  title = '',
  poster = '',
  save_to_db = true,
  baseUrl,
  fetcher = globalThis.fetch,
  signal,
  timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
  throwOnError = false,
} = {}) {
  const cfg = getSourceConfig('torrserver');
  const base = getTorrServerBaseUrl(baseUrl);
  if (!cfg?.enabled || !link) return null;

  const headers = buildTorrServerHeaders(base);
  const requestSignal = signal ?? AbortSignal.timeout(timeoutMs);

  try {
    const res = await fetcher(`${base}/torrent/upload`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        link: String(link),
        title: String(title || ''),
        poster: String(poster || ''),
        save_to_db: Boolean(save_to_db),
      }),
      signal: requestSignal,
    });
    if (!res.ok) {
      if (throwOnError) throw new Error(`TORRSERVER_HTTP_${res.status}`);
      return null;
    }

    const payload = await res.json();
    let hash = String(payload?.hash ?? payload?.Hash ?? extractHashFromMagnet(link) ?? '').trim();
    let fileStats = payload?.file_stats ?? payload?.FileStats ?? payload?.files ?? payload?.data?.file_stats;

    if ((!Array.isArray(fileStats) || fileStats.length === 0) && hash) {
      try {
        const listRes = await fetcher(`${base}/torrents`, {
          method: 'POST',
          headers: {
            ...headers,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ action: 'get', hash }),
          signal: requestSignal,
        });
        if (listRes.ok) {
          const info = await listRes.json();
          fileStats = info?.file_stats ?? info?.FileStats ?? info?.files ?? fileStats;
          if (!hash && (info?.hash || info?.Hash)) {
            hash = String(info.hash || info.Hash);
          }
        }
      } catch { /* ignore fallback error */ }
    }

    const files = parseTorrentVideoFiles(fileStats, hash || link, base, headers);
    return {
      hash: hash || null,
      title: String(payload?.title ?? title ?? ''),
      baseUrl: base,
      files,
    };
  } catch (err) {
    if (throwOnError) throw err;
    return null;
  }
}

export function parseTrackerSearchResults(payloadText, trackerId, baseOrigin) {
  if (!payloadText || typeof payloadText !== 'string') return [];
  const trimmed = payloadText.trimStart();

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed);
      const rows = Array.isArray(json)
        ? json
        : (json?.results ?? json?.data ?? json?.items ?? json?.torrents ?? []);
      return (Array.isArray(rows) ? rows : []).flatMap((item) => {
        const title = String(item?.title ?? item?.name ?? '').trim();
        const magnet = String(item?.magnet ?? item?.magnetUrl ?? item?.link ?? '').trim();
        const torrentUrl = toHttpUrl(item?.torrentUrl ?? item?.download ?? item?.url ?? '', baseOrigin);
        if (!title || (!magnet && !torrentUrl)) return [];
        const hash = String(item?.hash ?? extractHashFromMagnet(magnet) ?? '').toLowerCase() || null;
        return [{
          title,
          magnet: magnet.startsWith('magnet:') ? magnet : null,
          torrentUrl,
          hash,
          seeds: Number(item?.seeds ?? item?.seeders ?? item?.se ?? 0) || 0,
          peers: Number(item?.peers ?? item?.leechers ?? item?.le ?? 0) || 0,
          size: String(item?.size ?? ''),
          tracker: trackerId,
          quality: guessQualityFromName(title),
        }];
      });
    } catch {
      // Fallback to HTML parsing below.
    }
  }

  const results = [];
  const seen = new Set();
  const rowBlocks = payloadText.split(/(?=<tr\b|<article\b|<div\b[^>]*class=["'][^"']*(?:torrent|search[-_]?item|story)[^"']*["'])/i);

  for (const block of rowBlocks.slice(1)) {
    const chunk = block.slice(0, 6000);
    const magnetMatch = /\bhref=["'](magnet:\?xt=urn:btih:[^"']+)["']/i.exec(chunk)
      || /(magnet:\?xt=urn:btih:[a-zA-Z0-9]+[^\s"'<>]*)/i.exec(chunk);
    const magnet = magnetMatch?.[1] ? decodeHtmlEntities(magnetMatch[1]) : null;
    if (!magnet) continue;

    const titleRaw = /<a\b[^>]*class=["'][^"']*(?:tLink|torTopic|title|genmed|topictitle)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(chunk)?.[1]
      || /<(?:h[1-6]|div|span)\b[^>]*class=["'][^"']*(?:title|name)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[1-6]|div|span)>/i.exec(chunk)?.[1]
      || /<a\b[^>]*\bhref=["'][^"']*(?:viewtopic|details|torrent|\d+\.html)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(chunk)?.[1]
      || '';
    const attrs = parseAttrMap(/<a\b[^>]*>/i.exec(chunk)?.[0] || '');
    const title = (stripTags(titleRaw) || attrs.title || '').trim();
    if (!title) continue;

    const hash = extractHashFromMagnet(magnet);
    const key = hash || magnet;
    if (seen.has(key)) continue;
    seen.add(key);

    const seedsMatch = /class=["'][^"']*(?:seedmed|seed|seeds|green)[^"']*["'][^>]*>\s*(?:<[^>]+>\s*)*(\d+)/i.exec(chunk)
      || /(?:Сиды|Seeds?)\s*[:=]\s*(\d+)/i.exec(chunk);
    const peersMatch = /class=["'][^"']*(?:leechmed|leech|peers)[^"']*["'][^>]*>\s*(?:<[^>]+>\s*)*(\d+)/i.exec(chunk)
      || /(?:Личи|Пиры|Peers?|Leech)\s*[:=]\s*(\d+)/i.exec(chunk);

    results.push({
      title,
      magnet,
      torrentUrl: null,
      hash,
      seeds: seedsMatch ? Number(seedsMatch[1]) : 0,
      peers: peersMatch ? Number(peersMatch[1]) : 0,
      size: '',
      tracker: trackerId,
      quality: guessQualityFromName(title),
    });
  }

  return results;
}

function scoreTorrentMatch(item, detail) {
  if (!item?.title) return 0;
  if (!detail || typeof detail === 'string') return 50 + Math.min(item.seeds || 0, 500);
  const normItem = normalizeTitle(item.title);
  const targets = [detail.titleRu, detail.titleOrig, detail.title].map(normalizeTitle).filter(Boolean);
  let score = 0;
  for (const target of targets) {
    if (!target) continue;
    if (normItem.includes(target)) {
      score = Math.max(score, 100);
    } else {
      const tokens = target.match(/[\p{L}\p{N}]{4,}/gu) ?? [];
      if (tokens.some((tok) => normItem.includes(tok))) {
        score = Math.max(score, 60);
      }
    }
  }
  if (score === 0) return 0;
  if (detail.year && String(item.title).includes(String(detail.year))) score += 15;
  if (/1080p|bdrip/i.test(item.title)) score += 10;
  score += Math.min(item.seeds || 0, 100) / 10;
  return score;
}

export async function searchTorrentsForRelease(
  detailOrQuery,
  {
    trackers = DEFAULT_TRACKER_DEFS,
    fetcher = globalThis.fetch,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
    throwOnError = false,
  } = {},
) {
  const isString = typeof detailOrQuery === 'string';
  const query = isString
    ? detailOrQuery.trim()
    : (shortTitleQuery(detailOrQuery?.titleRu) || detailOrQuery?.titleRu || shortTitleQuery(detailOrQuery?.titleOrig) || detailOrQuery?.titleOrig || '').trim();
  if (!query) return [];

  const requestSignal = signal ?? AbortSignal.timeout(timeoutMs);
  const allResults = [];
  let anySucceeded = false;
  let lastError = null;

  await Promise.allSettled(
    trackers.map(async (tracker) => {
      try {
        const targetUrl = new URL(tracker.buildPath(query), tracker.baseUrl).href;
        const res = await fetcher(targetUrl, {
          headers: {
            ...getSourceHeaders('torrserver'),
            Referer: `${tracker.baseUrl}/`,
            Origin: tracker.baseUrl,
          },
          redirect: 'follow',
          signal: requestSignal,
        });
        if (!res.ok) {
          if (res.status >= 500) {
            throw new Error(`${tracker.name} HTTP ${res.status}`);
          }
          anySucceeded = true;
          return;
        }
        anySucceeded = true;
        const text = await res.text();
        const parsed = parseTrackerSearchResults(text, tracker.id, tracker.baseUrl);
        allResults.push(...parsed);
      } catch (err) {
        lastError = err;
      }
    }),
  );

  if (!anySucceeded && lastError) {
    if (throwOnError) throw lastError;
    return [];
  }

  return allResults
    .map((item) => ({ item, score: scoreTorrentMatch(item, isString ? null : detailOrQuery) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || (b.item.seeds || 0) - (a.item.seeds || 0))
    .map((entry) => entry.item);
}

export async function fetchTorrServerEpisodes(
  detailOrMagnet,
  {
    baseUrl,
    trackers,
    fetcher = globalThis.fetch,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
    throwOnError = false,
  } = {},
) {
  if (!detailOrMagnet || !isSourceEnabled('torrserver')) return [];
  const base = getTorrServerBaseUrl(baseUrl);

  const status = await checkTorrServerStatus({ baseUrl: base, fetcher, signal, timeoutMs });
  if (!status.ok) {
    if (throwOnError) throw new Error(status.error || 'TorrServer unavailable');
    return [];
  }

  try {
    let link = null;
    let title = '';
    let poster = '';
    let trackerMeta = null;

    if (typeof detailOrMagnet === 'string' && /^magnet:/i.test(detailOrMagnet.trim())) {
      link = detailOrMagnet.trim();
    } else if (typeof detailOrMagnet === 'object' && (detailOrMagnet.magnet || detailOrMagnet.link)) {
      link = String(detailOrMagnet.magnet || detailOrMagnet.link).trim();
      title = String(detailOrMagnet.titleRu || detailOrMagnet.titleOrig || detailOrMagnet.title || '');
      poster = String(detailOrMagnet.poster || '');
    } else {
      const releases = await searchTorrentsForRelease(detailOrMagnet, {
        trackers,
        fetcher,
        signal,
        timeoutMs,
        throwOnError: false,
      });
      const best = releases.find((r) => r.magnet || r.torrentUrl);
      if (!best) return [];
      link = best.magnet || best.torrentUrl;
      title = String(detailOrMagnet?.titleRu || detailOrMagnet?.titleOrig || best.title || '');
      poster = String(detailOrMagnet?.poster || '');
      trackerMeta = { tracker: best.tracker, seeds: best.seeds };
    }

    if (!link) return [];
    const uploaded = await uploadTorrentToTorrServer({
      link,
      title,
      poster,
      save_to_db: true,
      baseUrl: base,
      fetcher,
      signal,
      timeoutMs,
      throwOnError,
    });
    if (!uploaded?.files?.length) return [];

    return uploaded.files.map((f) => ({
      ...f,
      hash: uploaded.hash,
      ...(trackerMeta ? trackerMeta : {}),
    }));
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

export async function resolveTorrServerStream(
  inputUrl,
  {
    baseUrl,
    title = '',
    poster = '',
    fetcher = globalThis.fetch,
    registerDynamicHost,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
    episodePosition: wantedEp,
  } = {},
) {
  const cfg = getSourceConfig('torrserver');
  if (!cfg?.enabled || !isSourceEnabled('torrserver')) {
    return emptyVideoResult({ error: 'SOURCE_DISABLED' });
  }

  const base = getTorrServerBaseUrl(baseUrl);
  const downloadHeaders = buildTorrServerHeaders(base);
  const raw = String(inputUrl ?? '').trim();
  if (!raw) {
    return emptyVideoResult({ error: 'INVALID_TORRSERVER_URL' });
  }

  const registerUrl = (url) => {
    if (!url) return;
    registerDynamicMediaHost(url, 'torrserver', downloadHeaders);
    try {
      registerDynamicHost?.(url, downloadHeaders);
    } catch { /* ignore */ }
  };

  try {
    if (/^magnet:/i.test(raw)) {
      const uploaded = await uploadTorrentToTorrServer({
        link: raw,
        title,
        poster,
        save_to_db: true,
        baseUrl: base,
        fetcher,
        signal,
        timeoutMs,
        throwOnError: true,
      });
      const picked = wantedEp != null
        ? (uploaded?.files?.find((f) => Number(f.position) === Number(wantedEp)) ?? uploaded?.files?.[0])
        : uploaded?.files?.[0];
      if (!picked?.streamUrl) {
        return emptyVideoResult({ error: 'TORRSERVER_STREAM_MISSING' });
      }
      registerUrl(picked.streamUrl);
      const quality = picked.quality || '1080';
      return {
        directUrl: picked.streamUrl,
        quality,
        qualityMap: { [quality]: picked.streamUrl },
        downloadHeaders,
        skip: null,
        error: null,
      };
    }

    const normalizedUrl = toHttpUrl(raw, base);
    if (!normalizedUrl || (!matchesSourceHost(normalizedUrl, 'torrserver') && !normalizedUrl.startsWith(base))) {
      return emptyVideoResult({ error: 'INVALID_TORRSERVER_URL' });
    }

    let resolvedBase = base;
    try {
      resolvedBase = new URL(normalizedUrl).origin;
    } catch { /* keep default base */ }

    const echoRes = await fetcher(`${resolvedBase}/echo`, {
      method: 'GET',
      headers: downloadHeaders,
      signal: signal ?? AbortSignal.timeout(timeoutMs),
    });
    if (!echoRes.ok) {
      if (echoRes.status >= 500) {
        return emptyVideoResult({ error: `TORRSERVER_HTTP_${echoRes.status}` });
      }
      const headRes = await fetcher(normalizedUrl, {
        method: 'HEAD',
        headers: downloadHeaders,
        signal: signal ?? AbortSignal.timeout(timeoutMs),
      });
      if (!headRes.ok) {
        return emptyVideoResult({ error: `TORRSERVER_HTTP_${headRes.status}` });
      }
    }

    registerUrl(normalizedUrl);
    const quality = guessQualityFromName(normalizedUrl);
    return {
      directUrl: normalizedUrl,
      quality,
      qualityMap: { [quality]: normalizedUrl },
      downloadHeaders: buildTorrServerHeaders(resolvedBase),
      skip: null,
      error: null,
    };
  } catch (err) {
    if (isTimeoutError(err)) {
      return emptyVideoResult({ error: 'TIMEOUT' });
    }
    return emptyVideoResult({ error: err?.message || 'TORRSERVER_RESOLVE_FAILED' });
  }
}

export function createTorrServerClient({ baseUrl, trackers, fetcher = globalThis.fetch, registerDynamicHost } = {}) {
  return {
    checkStatus: (opts) => checkTorrServerStatus({ baseUrl, fetcher, ...opts }),
    uploadTorrent: (opts) => uploadTorrentToTorrServer({ baseUrl, fetcher, ...opts }),
    searchTorrents: (detailOrQuery, opts) => searchTorrentsForRelease(detailOrQuery, { trackers, fetcher, ...opts }),
    fetchEpisodes: (detailOrMagnet, opts) => fetchTorrServerEpisodes(detailOrMagnet, { baseUrl, trackers, fetcher, ...opts }),
    resolveStream: (inputUrl, opts) => resolveTorrServerStream(inputUrl, { baseUrl, fetcher, registerDynamicHost, ...opts }),
  };
}
