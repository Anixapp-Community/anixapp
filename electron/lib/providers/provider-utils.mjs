import { getSourceConfig, getSourceHeaders, getSourceOrigin } from '../source-domains.mjs';

export const DEFAULT_PROVIDER_TIMEOUT_MS = 8000;
export const QUALITY_ORDER = ['2160', '1440', '1080', '720', '480', '360', '240'];

export function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&amp;/g, '&');
}

export function stripTags(html) {
  return decodeHtmlEntities(String(html ?? '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTitle(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function shortTitleQuery(value) {
  const clean = String(value ?? '').trim();
  if (!clean) return '';
  const beforeSep = clean.split(/[:|(]/)[0].trim();
  if (beforeSep.length >= 4 && beforeSep.length < clean.length) return beforeSep;
  const words = clean.split(/\s+/);
  return words.length > 5 ? words.slice(0, 4).join(' ') : '';
}

export function toHttpsUrl(raw, fallbackOrigin = '') {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = decodeHtmlEntities(raw).trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith('//')) return new URL(`https:${trimmed}`).href;
    if (/^https?:\/\//i.test(trimmed)) return new URL(trimmed).href;
    if (fallbackOrigin) return new URL(trimmed, fallbackOrigin).href;
    return null;
  } catch {
    return null;
  }
}

export function toHttpUrl(raw, fallbackOrigin = '') {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = decodeHtmlEntities(raw).trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith('//')) return new URL(`https:${trimmed}`).href;
    if (/^https?:\/\//i.test(trimmed)) return new URL(trimmed).href;
    if (fallbackOrigin) return new URL(trimmed, fallbackOrigin).href;
    return null;
  } catch {
    return null;
  }
}

export function isTimeoutError(err) {
  const name = String(err?.name ?? '');
  const message = String(err?.message ?? '');
  return name === 'TimeoutError'
    || name === 'AbortError'
    || /timed?\s*out|timeout|aborted/i.test(message);
}

export function emptyVideoResult(extra = {}) {
  return {
    directUrl: null,
    quality: null,
    qualityMap: {},
    downloadHeaders: {},
    skip: null,
    error: null,
    ...extra,
  };
}

export function parseAttrMap(tagHtml) {
  const attrs = {};
  const re = /([a-z0-9_-]+)=["']([^"']*)["']/gi;
  let m;
  while ((m = re.exec(tagHtml))) {
    attrs[m[1].toLowerCase()] = decodeHtmlEntities(m[2]);
  }
  return attrs;
}

export { parseMasterM3u8Variants } from '../hls-variants.mjs';

export function pickBestQualityKey(qualityMap) {
  for (const key of QUALITY_ORDER) {
    if (qualityMap[key]) return key;
  }
  return Object.keys(qualityMap)[0] || null;
}

export async function fetchWithMirrors(
  pathWithQuery,
  { fetcher = globalThis.fetch, headers, method = 'GET', body, timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS, signal } = {},
  sourceId,
) {
  const cfg = getSourceConfig(sourceId);
  if (!cfg?.enabled) {
    return { ok: false, status: 503, disabled: true, origin: '', text: async () => '', json: async () => null };
  }
  const baseOrigins = [cfg.baseUrl, ...(cfg.mirrors ?? [])]
    .filter(Boolean)
    .filter((origin, idx, arr) => arr.indexOf(origin) === idx);
  let lastError = null;
  for (const baseOrigin of baseOrigins) {
    try {
      const targetUrl = new URL(pathWithQuery, baseOrigin).href;
      const originClean = baseOrigin.replace(/\/+$/, '');
      const mergedHeaders = {
        ...getSourceHeaders(sourceId),
        Referer: `${originClean}/`,
        Origin: originClean,
        ...(headers || {}),
      };
      const res = await fetcher(targetUrl, {
        method,
        ...(body !== undefined ? { body } : {}),
        headers: mergedHeaders,
        redirect: 'follow',
        signal: signal ?? AbortSignal.timeout(timeoutMs),
      });
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 403 && res.status !== 429)) {
        return { ok: res.ok, status: res.status, origin: baseOrigin || getSourceOrigin(sourceId), response: res, text: () => res.text(), json: () => res.json() };
      }
      lastError = new Error(`${cfg.name} HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError ?? new Error(`${cfg?.name || sourceId} unavailable`);
}

export function episodePosition(name, index) {
  const match = /(?:^|\s)(\d+)\s*(?:серия|episode|$)/i.exec(String(name ?? '').trim());
  return match ? Number(match[1]) : index + 1;
}

export function secureUrl(value, hostname) {
  try {
    const url = new URL(String(value).replace(/^\/\//, 'https://'));
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (!hostname || url.hostname === hostname) ? url.href : null;
  } catch {
    return null;
  }
}

export function domainMediaUrl(value, domain) {
  const url = secureUrl(value);
  if (!url) return null;
  const host = new URL(url).hostname;
  return host === domain || host.endsWith('.' + domain) ? url : null;
}
