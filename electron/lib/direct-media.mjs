/** Renderer, main process and download queue must agree on what is a CDN URL. */
const wrapper = /\/(?:api\/anixapp-proxy\/media|__anix\/media|tv\/media|_capacitor_http_interceptor_)\/?$/i;

export function directMediaUrl(value) {
  let raw = typeof value === 'string' ? value.trim() : '';
  try {
    // Legacy player URLs can be nested (e.g. Capacitor → TV → CDN).
    for (let depth = 0; raw && depth <= 5; depth++) {
      raw = raw.replace(/^anix-stream:\/\//i, 'https://').replace(/^\/\//, 'https://');
      const relative = raw.startsWith('/');
      const url = relative ? new URL(raw, 'https://local.invalid') : new URL(raw);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password) return '';
      if (wrapper.test(url.pathname)) {
        // A ticket without an original target is playback-only. Never fetch it as a download.
        raw = url.searchParams.get('u')?.trim() || '';
        continue;
      }
      if (relative || /\/api\/anixapp-proxy\//i.test(url.pathname)) return '';
      const host = url.hostname.replace(/\.$/, '');
      if (/(^|\.)(?:localhost|local|internal)$/i.test(host) || /^(?:0|127|10|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(host)
        || /^\[(?:::|f[cd]|fe[89ab])/i.test(host)) return '';
      return url.href;
    }
  } catch { /* malformed, relative or non-HTTP target */ }
  return '';
}

export function directDownloadUrl(value) {
  return directMediaUrl(value).replace(/:hls:(?:manifest|hls)\.m3u8(?=[?#]|$)/i, '');
}

export function downloadHeaders(input) {
  const result = {};
  for (const [name, value] of Object.entries(input ?? {})) {
    if (typeof value !== 'string' || /[\r\n]/.test(value)) continue;
    // App auth, proxy keys and session cookies must not reach a CDN, player or queue sidecar.
    const key = ['Referer', 'Origin', 'User-Agent', 'Accept', 'Accept-Language'].find(k => k.toLowerCase() === name.toLowerCase());
    if (!key) continue;
    if (key === 'Referer' || key === 'Origin') {
      if (!directMediaUrl(value) || !/^https?:\/\//i.test(value) || wrapper.test(new URL(value).pathname)) continue;
    }
    result[key] = value;
  }
  return result;
}

/** Chromium may otherwise attach unrelated browser cookies and follow a redirect to a playback ticket. */
export async function fetchDirectDownload(session, target, headers, signal) {
  let url = directMediaUrl(target);
  for (let hop = 0; hop <= 5 && url; hop++) {
    const response = await session.fetch(url, { headers: downloadHeaders(headers), credentials: 'omit', redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const next = response.headers.get('Location');
    url = next && directMediaUrl(new URL(next, url).href);
  }
  throw new Error('invalid-url');
}

export function isDirectCorsMedia(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) && !parsed.username && !parsed.password
      && /(?:^|\.)(?:libria\.fun|aniliberty\.top|anilibria\.(?:tv|top|wtf))$/i.test(parsed.hostname);
  } catch { return false; }
}
