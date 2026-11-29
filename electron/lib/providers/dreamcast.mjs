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
  domainMediaUrl,
  emptyVideoResult,
  episodePosition,
  normalizeTitle,
  parseMasterM3u8Variants,
  pickBestQualityKey,
  shortTitleQuery,
  toHttpsUrl,
} from './provider-utils.mjs';

const DREAMCAST_ABC = 'ABCDEFGHIJKLMabcdefghijklmNOPQRSTUVWXYZnopqrstuvwxyz';
const DREAMCAST_SALT_ABC = `${DREAMCAST_ABC}0123456789+/=`;
const KEYS_CACHE_TTL_MS = 30 * 60_000;
const keysCache = new Map();

function dreamcastSugar(x) {
  let res = '';
  for (const item of String(x).split('=')) {
    const bin = [...item].map((c) => (c === 'x' ? '1' : '0')).join('');
    res += String.fromCharCode(bin ? parseInt(bin, 2) : 0);
  }
  return Number(res.slice(0, -1));
}

function dreamcastPepper(s, n) {
  let a = dreamcastSugar('xx???x=xx?x??=') * n;
  if (n < 0) a += DREAMCAST_ABC.length / 2;
  const shift = Math.trunc(a * 2);
  const shifted = DREAMCAST_ABC.slice(shift) + DREAMCAST_ABC.slice(0, shift);
  return String(s).replace(/[A-Za-z]/g, (c) => shifted[DREAMCAST_ABC.indexOf(c)]);
}

function dreamcastUd(e) {
  let t = '';
  let n = 0;
  while (n < e.length) {
    const r = e.charCodeAt(n);
    if (r < 128) {
      t += String.fromCharCode(r);
      n += 1;
    } else if (r > 191 && r < 224) {
      const c2 = e.charCodeAt(n + 1);
      t += String.fromCharCode(((r & 31) << 6) | (c2 & 63));
      n += 2;
    } else {
      const c2 = e.charCodeAt(n + 1);
      const c3 = e.charCodeAt(n + 2);
      t += String.fromCharCode(((r & 15) << 12) | ((c2 & 63) << 6) | (c3 & 63));
      n += 3;
    }
  }
  return t;
}

function dreamcastSaltDecode(e) {
  const clean = [...String(e)].filter((c) => DREAMCAST_SALT_ABC.includes(c)).join('');
  let t = '';
  let f = 0;
  while (f < clean.length) {
    const s = DREAMCAST_SALT_ABC.indexOf(clean[f++]);
    const o = DREAMCAST_SALT_ABC.indexOf(clean[f++]);
    const u = DREAMCAST_SALT_ABC.indexOf(clean[f++]);
    const a = DREAMCAST_SALT_ABC.indexOf(clean[f++]);
    t += String.fromCharCode((s << 2) | (o >> 4));
    if (u !== 64) t += String.fromCharCode(((o & 15) << 4) | (u >> 2));
    if (a !== 64) t += String.fromCharCode(((u & 3) << 6) | a);
  }
  return dreamcastUd(t);
}

export function decodeDreamcastKeys(playerJsText) {
  const idx = String(playerJsText ?? '').indexOf("return p}('");
  if (idx < 0) return null;
  const packed = playerJsText.slice(idx + 'return p}('.length, -1);
  const pM = /'(.*[^\\])',/.exec(packed);
  if (!pM) return null;
  const rest1 = packed.slice(pM.index + pM[1].length + 2);
  const aM = /(\d+),/.exec(rest1);
  if (!aM) return null;
  const rest2 = rest1.slice(aM.index + aM[1].length + 1);
  const cM = /(\d+),/.exec(rest2);
  if (!cM) return null;
  const rest3 = rest2.slice(cM.index + cM[1].length + 1);
  const kM = /'(.*)[^\\]'\.split/.exec(rest3);
  if (!kM) return null;
  const a = Number(aM[1]);
  const c0 = Number(cM[1]);
  const k = kM[1].split('|');
  const b36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  const encBase = (n) => (n < a ? '' : encBase(Math.floor(n / a)))
    + ((n % a) > 35 ? String.fromCharCode((n % a) + 29) : b36[n % a]);
  const dict = Object.create(null);
  for (let i = c0 - 1; i >= 0; i -= 1) dict[encBase(i)] = k[i] || encBase(i);
  const unpacked = pM[1].replace(/\b\w+\b/g, (w) => dict[w] ?? w);
  const uM = /u:\s*\\\s*['"](#\d[^'"\\]*[\\]+)\s*['"]/.exec(unpacked)
    || /u:\s*\\\s*['"]([^'"\\]+=*[\\]+)\s*['"]/.exec(unpacked);
  if (!uM) return null;
  const raw = uM[1].replace(/\\+$/, '');
  const decoded = raw.startsWith('#1')
    ? dreamcastSaltDecode(dreamcastPepper(raw.slice(2), -1))
    : raw.startsWith('#0')
      ? dreamcastSaltDecode(raw.slice(2))
      : raw;
  const keys = [];
  for (let i = 4; i >= 0; i -= 1) {
    const val = new RegExp(`"bk${i}":"([^"]*)"`).exec(decoded)?.[1];
    if (val && val !== 'undefined') keys.push(val);
  }
  return keys;
}

export function decodeDreamcastPlaylist(encoded, keys) {
  let str = String(encoded ?? '').slice(2);
  for (const val of keys ?? []) {
    const bytes = new TextEncoder().encode(encodeURIComponent(val));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const marker = `//${btoa(bin)}`;
    str = str.split(marker).join('');
  }
  const rawBin = atob(str);
  const outBytes = new Uint8Array(rawBin.length);
  for (let i = 0; i < rawBin.length; i += 1) outBytes[i] = rawBin.charCodeAt(i);
  const playlist = JSON.parse(decodeURIComponent(new TextDecoder().decode(outBytes)));
  if (typeof playlist?.file === 'string') {
    return [{ title: 'Серия 1', file: playlist.file }];
  }
  return Array.isArray(playlist?.file) ? playlist.file : [];
}

export function scoreDreamcastRelease(item, detail) {
  const targetOrig = normalizeTitle(detail?.titleOrig);
  const targetRu = normalizeTitle(detail?.titleRu);
  const names = [item?.russian, item?.original].map(normalizeTitle).filter(Boolean);
  let score = 0;
  for (const name of names) {
    if ((targetOrig && name === targetOrig) || (targetRu && name === targetRu)) {
      score = Math.max(score, 100);
    } else if (
      (targetOrig.length >= 4 && (name.includes(targetOrig) || targetOrig.includes(name)))
      || (targetRu.length >= 4 && (name.includes(targetRu) || targetRu.includes(name)))
    ) {
      score = Math.max(score, 60);
    }
  }
  if (score === 0) return 0;
  if (detail?.year && Number(item?.dateissue) === Number(detail.year)) score += 20;
  return score;
}

async function loadCachedKeys(jsUrl, fetcher, timeoutMs) {
  const hit = keysCache.get(jsUrl);
  if (hit && hit.expires > Date.now()) return hit.keys;
  const cfg = getSourceConfig('dreamcast');
  const headers = getSourceHeaders('dreamcast');
  const res = await fetcher(jsUrl, {
    headers: { ...headers, Referer: cfg?.baseUrl ? `${cfg.baseUrl}/` : headers.Referer },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  const keys = decodeDreamcastKeys(await res.text());
  if (keys) {
    if (keysCache.size >= 16) keysCache.delete(keysCache.keys().next().value);
    keysCache.set(jsUrl, { expires: Date.now() + KEYS_CACHE_TTL_MS, keys });
  }
  return keys;
}

export async function searchDreamCastTitles(
  query,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cleanQuery = String(query ?? '').trim();
  const cfg = getSourceConfig('dreamcast');
  if (!cleanQuery || !cfg?.enabled) return [];
  const headers = getSourceHeaders('dreamcast', {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
  });
  const endpoint = new URL(cfg.endpoints?.search || '/', cfg.baseUrl).href;
  try {
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers,
      body: new URLSearchParams({ search: cleanQuery, status: '', pageSize: '16', pageNumber: '1' }),
      redirect: 'error',
      signal: signal ?? AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      if (throwOnError && res.status >= 500) throw new Error(`DreamCast HTTP ${res.status}`);
      return [];
    }
    const payload = await res.json();
    return Array.isArray(payload?.releases) ? payload.releases : [];
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

function parseDreamCastPageMarkup(html, origin, keys) {
  const encoded = /new\s+Playerjs\s*\(\s*"(.*?)"\s*\)/.exec(html)?.[1];
  const jsPath = /<script[^>]+src="(\/js\/playerjs[^"]*)"/i.exec(html)?.[1];
  return {
    encoded,
    jsUrl: jsPath ? toHttpsUrl(jsPath, origin) : null,
    parseItems: (resolvedKeys) => {
      const k = resolvedKeys ?? keys;
      if (!encoded || !k) return [];
      const domainHost = new URL(origin).hostname;
      const items = decodeDreamcastPlaylist(encoded, k);
      const downloadHeaders = getSourceHeaders('dreamcast');
      return items.flatMap((row, index) => {
        const parts = String(row?.file ?? '').split(/\s+/).filter((u) => /^https?:\/\//i.test(u));
        const hls = parts.find((u) => /\.m3u8(?:$|[?#])/i.test(u));
        const dash = parts.find((u) => /\.mpd(?:$|[?#])/i.test(u));
        const rawUrl = hls ? domainMediaUrl(hls, domainHost)
          : dash ? (() => { const u = domainMediaUrl(dash, domainHost); return u ? `${u}#dash.mpd` : null; })()
          : null;
        if (rawUrl) registerDynamicMediaHost(rawUrl, 'dreamcast', downloadHeaders);
        return rawUrl ? [{ position: episodePosition(row.title, index), url: rawUrl, downloadHeaders }] : [];
      });
    },
  };
}

export async function fetchDreamCastEpisodes(
  detailOrPageUrl,
  { fetcher = globalThis.fetch, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, throwOnError = false } = {},
) {
  const cfg = getSourceConfig('dreamcast');
  if (!detailOrPageUrl || !cfg?.enabled) return [];
  const origin = getSourceOrigin('dreamcast');
  const headers = getSourceHeaders('dreamcast');

  try {
    let pageHref = null;
    if (typeof detailOrPageUrl === 'string') {
      const candidate = new URL(detailOrPageUrl, origin);
      if (candidate.hostname === new URL(origin).hostname) pageHref = candidate.href;
    } else {
      const queries = [
        shortTitleQuery(detailOrPageUrl.titleRu) || detailOrPageUrl.titleRu,
        shortTitleQuery(detailOrPageUrl.titleOrig) || detailOrPageUrl.titleOrig,
      ].filter((q, idx, arr) => q && arr.indexOf(q) === idx);
      let best = null;
      let bestScore = 0;
      for (const query of queries) {
        const releases = await searchDreamCastTitles(query, { fetcher, signal, timeoutMs, throwOnError: true });
        for (const item of releases) {
          const score = scoreDreamcastRelease(item, detailOrPageUrl);
          if (score > bestScore) {
            bestScore = score;
            best = item;
          }
        }
        if (bestScore >= 100) break;
      }
      if (best?.url) {
        const parsed = new URL(best.url, origin);
        if (parsed.hostname === new URL(origin).hostname) pageHref = parsed.href;
      }
    }

    if (!pageHref) return [];
    const pageRes = await fetcher(pageHref, {
      headers,
      redirect: 'follow',
      signal: signal ?? AbortSignal.timeout(timeoutMs),
    });
    if (!pageRes.ok) {
      if (throwOnError && pageRes.status >= 500) throw new Error(`DreamCast HTTP ${pageRes.status}`);
      return [];
    }
    const html = await pageRes.text();
    const { encoded, jsUrl, parseItems } = parseDreamCastPageMarkup(html, origin);
    if (!encoded || !jsUrl) return [];
    const jsParsed = new URL(jsUrl);
    if (jsParsed.hostname !== new URL(origin).hostname) return [];
    const keys = await loadCachedKeys(jsParsed.href, fetcher, timeoutMs);
    return parseItems(keys);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

export async function resolveDreamCastStream(
  inputUrl,
  { fetcher = globalThis.fetch, registerDynamicHost, signal, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, episodePosition: wantedEp } = {},
) {
  if (!isSourceEnabled('dreamcast')) {
    return emptyVideoResult({ error: 'SOURCE_DISABLED' });
  }
  const cfg = getSourceConfig('dreamcast');
  const normalizedUrl = toHttpsUrl(inputUrl, cfg.baseUrl);
  if (!normalizedUrl || !matchesSourceHost(normalizedUrl, 'dreamcast')) {
    return emptyVideoResult({ error: 'INVALID_DREAMCAST_URL' });
  }

  const downloadHeaders = getSourceHeaders('dreamcast');
  const cleanDirectUrl = normalizedUrl.replace(/#dash\.mpd$/i, '');
  let targetUrl = cleanDirectUrl;

  try {
    if (!/\.(?:m3u8|mpd)(?:[?#]|$)/i.test(cleanDirectUrl)) {
      const episodes = await fetchDreamCastEpisodes(cleanDirectUrl, { fetcher, signal, timeoutMs, throwOnError: true });
      const picked = wantedEp != null
        ? (episodes.find((ep) => Number(ep.position) === Number(wantedEp)) ?? episodes[0])
        : episodes[0];
      if (!picked?.url) {
        return emptyVideoResult({ error: 'DREAMCAST_STREAM_MISSING' });
      }
      targetUrl = picked.url.replace(/#dash\.mpd$/i, '');
    }

    registerDynamicMediaHost(targetUrl, 'dreamcast', downloadHeaders);
    try {
      registerDynamicHost?.(targetUrl, downloadHeaders);
    } catch { /* ignore */ }

    const qualityMap = {};
    if (/\.m3u8(?:[?#]|$)/i.test(targetUrl)) {
      try {
        const mRes = await fetcher(targetUrl, {
          headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
          redirect: 'follow',
          signal: signal ?? AbortSignal.timeout(Math.min(timeoutMs, 6000)),
        });
        if (mRes.ok) {
          const playlistText = await mRes.text();
          const { variants, hasSeparateAudio } = parseMasterM3u8Variants(playlistText, targetUrl);
          for (const variant of variants) {
            const key = String(variant.height);
            const resolvedUrl = hasSeparateAudio ? targetUrl : variant.url;
            if (!qualityMap[key]) {
              qualityMap[key] = resolvedUrl;
              registerDynamicMediaHost(resolvedUrl, 'dreamcast', downloadHeaders);
            }
          }
        }
      } catch {
        // Keep direct master URL if variant lookup fails.
      }
    }

    if (Object.keys(qualityMap).length === 0) {
      qualityMap['1080'] = targetUrl;
    }
    const quality = pickBestQualityKey(qualityMap);
    return {
      directUrl: targetUrl,
      quality,
      qualityMap,
      downloadHeaders,
      skip: null,
      error: null,
    };
  } catch (err) {
    return emptyVideoResult({ error: err?.message || 'DREAMCAST_RESOLVE_FAILED' });
  }
}

export function clearDreamCastKeysCache() {
  keysCache.clear();
}
