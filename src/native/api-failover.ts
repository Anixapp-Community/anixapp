import { getAnixAppProxyHeaders, rotateAnixAppProxyNode } from '../services/anixapp-proxy';
import { API_ENDPOINT_OPTIONS, normalizeSelectableApiEndpoint } from '../constants/apiEndpoints';

export const DIRECT_HOSTS = API_ENDPOINT_OPTIONS.map(({ value }) => value);

let referrerPatched = false;

/**
 * Убирает `Referer: https://localhost/...` у запросов из мобильного WebView.
 *
 * Android-сборка живёт на `https://localhost`, и WebView по умолчанию шлёт этот Referer
 * в кросс-доменных запросах. Антибот API (nginx/DDoS-Guard) отвечает на `Referer`
 * с localhost голым **403 Forbidden** (nginx 548 байт) — из-за этого на телефоне
 * падали релиз, лента, история и профиль, хотя на ПК (Electron) тот же токен работал.
 * `referrerPolicy: 'no-referrer'` сервер принимает штатно (ответ 200).
 */

let lastAutoRotateAt = 0;

export function installNoReferrerFetch(): void {
  if (referrerPatched || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  referrerPatched = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const next: RequestInit = { ...(init ?? {}) };
    if (next.referrerPolicy == null) next.referrerPolicy = 'no-referrer';
    if (next.referrer == null) next.referrer = '';
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    const isAnixProxy = url.includes('/api/anixapp-proxy/') && !url.includes('/api/anixapp-proxy/rotate');
    if (url.includes('/api/anixapp-proxy/')) {
      const headers = new Headers(next.headers ?? (input instanceof Request ? input.headers : undefined));
      for (const [k, v] of Object.entries(getAnixAppProxyHeaders())) {
        if (!headers.has(k)) headers.set(k, v);
      }
      next.headers = headers;
    }

    const canAutoRetry = isAnixProxy && (!next.method || next.method.toUpperCase() === 'GET' || next.method.toUpperCase() === 'HEAD');
    try {
      const res = await original(input, next);
      if (canAutoRetry && (res.status === 403 || res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504)) {
        const now = Date.now();
        if (now - lastAutoRotateAt > 3000) {
          lastAutoRotateAt = now;
          await rotateAnixAppProxyNode(`http-${res.status}`, url);
        }
        return original(input, next);
      }
      return res;
    } catch (err) {
      if (canAutoRetry && !(err instanceof DOMException && err.name === 'AbortError')) {
        const now = Date.now();
        if (now - lastAutoRotateAt > 3000) {
          lastAutoRotateAt = now;
          await rotateAnixAppProxyNode('network-error', url);
        }
        return original(input, next);
      }
      throw err;
    }
  };
}

export function candidateBases(current: string): string[] {
  const first = normalizeSelectableApiEndpoint(current);
  return [first, ...DIRECT_HOSTS.filter((base) => base !== first)];
}

function shouldFailover(err: unknown): boolean {
  const status = Number((err as { status?: number } | null)?.status ?? 0);
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

type AnyClient = { call?: (request: any) => Promise<any>; baseUrl?: string };

/**
 * Оборачивает client.call: при сетевой ошибке / 429 / 5xx перебирает остальные базы и запоминает рабочую.
 * Запросы с явным customBaseUrl (проверка конкретного адреса) не переключаются.
 */
export function attachApiFailover<T extends AnyClient>(client: T, onSwitch: (base: string) => void): T {
  if (typeof client.call !== 'function') return client;
  const original = client.call.bind(client);
  let inFailover = false;
  client.call = async (request: any) => {
    const explicit = request?.customBaseUrl;
    if (explicit || inFailover) return original(request);
    try {
      return await original(request);
    } catch (err) {
      const current = String(client.baseUrl ?? '');
      if (!shouldFailover(err)) throw err;
      let lastErr = err;
      inFailover = true;
      try {
        for (const base of candidateBases(current).filter((b) => b !== current.replace(/\/$/, ''))) {
          try {
            const res = await original({ ...request, customBaseUrl: base });
            client.baseUrl = base;
            onSwitch(base);
            return res;
          } catch (e) {
            lastErr = e;
            if (!shouldFailover(e)) throw e;
          }
        }
      } finally {
        inFailover = false;
      }
      throw lastErr;
    }
  };
  return client;
}
