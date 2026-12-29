import { writable, get } from 'svelte/store';
import { getAnixbackDirectOrigin, getAnixbackOrigin } from './anixback-endpoint';
import { AppSessionRejected, authedFetch, sessionGeneration } from './app-session';
import { directMediaUrl } from '../../electron/lib/direct-media.mjs';

export type AnixAppProxyPlatform = 'web' | 'desktop' | 'mobile';

export interface AnixAppProxySettings {
  enabled: boolean;
  proxySources: boolean;
  proxyImages?: boolean;
}

export interface AnixAppProxyRemoteStatus {
  ok: boolean;
  authenticated?: boolean;
  enabled: boolean;
  blocked?: boolean;
  allowSources: boolean;
  allowImages: boolean;
  allowAnixartApi?: boolean;
  mode: string;
  poolReady: boolean;
  poolSize: number;
  healthyNodes: number;
  assignedNode: {
    backend?: 'relay' | 'vless';
    nodeRef?: string;
    country: string | null;
    latencyMs: number | null;
  } | null;
}

const SETTINGS_KEY = 'anixapp.proxy.settings.v1';
const CLIENT_ID_KEY = 'anixapp.proxy.clientId.v1';
const PREV_API_URL_KEY = 'anixapp.proxy.prevApiBaseUrl.v1';

export function detectProxyPlatform(): AnixAppProxyPlatform {
  if (typeof window === 'undefined') return 'web';
  if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
    return 'mobile';
  }
  if ((window as { electron?: unknown }).electron) {
    return 'desktop';
  }
  return 'web';
}

export function isWebPlatform(): boolean {
  return detectProxyPlatform() === 'web';
}

let volatileDeviceId: string | undefined;
export function getAnixAppProxyClientId(): string {
  if (typeof window === 'undefined') return 'web-ssr';
  const plat = detectProxyPlatform();
  const prefix = plat === 'desktop' ? 'pc' : plat === 'mobile' ? 'mob' : 'web';
  let existing: string | undefined;
  try { existing = localStorage.getItem(CLIENT_ID_KEY)?.trim(); } catch { /* private window */ }
  const stored = existing?.match(/^(?:web|pc|mob)-([\w.-]{5,60})$/)?.[1];
  volatileDeviceId = stored ?? volatileDeviceId ?? (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12) : Math.random().toString(36).slice(2, 14));
  const id = `${prefix}-${volatileDeviceId}`;
  if (id !== existing) {
    try { localStorage.setItem(CLIENT_ID_KEY, id); } catch { /* retain this window's identity */ }
  }
  return id;
}

export function getAnixAppProxyHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-AnixApp-Client-Id': getAnixAppProxyClientId(),
    'X-AnixApp-Platform': detectProxyPlatform(),
  };
  return headers;
}

function defaultSettings(): AnixAppProxySettings {
  const web = isWebPlatform();
  return {
    enabled: web,
    proxySources: true,
    proxyImages: web,
  };
}

function loadSettings(): AnixAppProxySettings {
  const def = defaultSettings();
  if (typeof window === 'undefined') return def;
  // В веб-версии AnixApp Proxy всегда включён для источников видео и фолбэка обложек.
  // API Anixart всегда идёт напрямую ради безопасности токенов.
  if (isWebPlatform()) {
    return { enabled: true, proxySources: true, proxyImages: true };
  }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<AnixAppProxySettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : def.enabled,
      proxySources: typeof parsed.proxySources === 'boolean' ? parsed.proxySources : def.proxySources,
      proxyImages: typeof parsed.proxyImages === 'boolean' ? parsed.proxyImages : def.proxyImages,
    };
  } catch {
    return def;
  }
}

export const anixappProxySettings = writable<AnixAppProxySettings>(loadSettings());

export function getAnixAppProxySettings(): AnixAppProxySettings {
  return get(anixappProxySettings);
}

export function isAnixAppProxySourcesEnabled(): boolean {
  const s = getAnixAppProxySettings();
  // Authorization is enforced by the player gate and the server-side app session, not a local uid.
  return isWebPlatform() || (s.enabled && s.proxySources);
}

/**
 * Требуется ли авторизация для просмотра аниме / открытия плеера:
 * - В веб-версии — всегда (в том числе для прямых CDN).
 * - На ПК и Android — только если в настройках включён AnixApp Proxy для источников;
 *   если прокси выключен, просмотр идёт напрямую через интернет пользователя и доступен без входа.
 */
export function isWatchAuthRequired(): boolean {
  if (isWebPlatform()) return true;
  const s = getAnixAppProxySettings();
  return Boolean(s.enabled && s.proxySources);
}

export function isAnixAppProxyImagesEnabled(): boolean {
  const s = getAnixAppProxySettings();
  return s.enabled && (s.proxyImages ?? isWebPlatform());
}

export function buildAnixAppProxyImageUrl(targetUrl: string): string {
  const q = new URLSearchParams({
    u: targetUrl,
    cid: getAnixAppProxyClientId(),
    plat: detectProxyPlatform(),
  });
  return `${getAnixbackOrigin()}/api/anixapp-proxy/image?${q.toString()}`;
}

function isMediaTicketPath(value: string) {
  return /^\/api\/anixapp-proxy\/media\?t=[\w-]+(?:&fmt=m3u8)?$/.test(value);
}

export function mediaTicketUrl(value: string): string | null {
  const origin = getAnixbackDirectOrigin();
  const path = value.startsWith(origin) ? value.slice(origin.length) : value;
  return isMediaTicketPath(path) ? `${origin}${path}` : null;
}

function discardResponse(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

export async function authedSourceFetch(
  path: '/stream/resolve' | '/anixapp-proxy/fetch' | '/anixapp-proxy/media-ticket',
  init: RequestInit & { signal: AbortSignal },
): Promise<Response> {
  if (!isAnixAppProxySourcesEnabled()) throw new Error('media_proxy_disabled');
  const response = await authedFetch(path, { ...init, credentials: 'omit', redirect: 'error' });
  if (path !== '/anixapp-proxy/fetch' && (response.status === 401 || response.status === 403)) {
    discardResponse(response);
    throw new Error(`HTTP ${response.status}`);
  }
  return response;
}

export function isPlaybackAccessError(error: unknown): boolean {
  return error instanceof Error && /^(?:HTTP (?:401|403)\b|session_|no_bridge|watch_auth_required|invalid_media_ticket|media_proxy_disabled)/.test(error.message);
}

/** Native video and hls.js can follow a scoped URL. No app token, cookie or target in src. */
export async function buildAnixAppProxyMediaUrl(
  targetUrl: string, referer?: string, cookie?: string, fmt?: 'm3u8' | 'mpd',
): Promise<string> {
  const u = directMediaUrl(targetUrl);
  if (!u || !isAnixAppProxySourcesEnabled()) throw new Error('media_proxy_disabled');
  // The backend rewrites HLS children only. Discovering an MPD must not issue a ticket.
  if (fmt === 'mpd' || /\.mpd(?:[?#]|$)/i.test(u)) return u;
  // Manifest children are root-relative; the Vite API prefix must not become the media origin.
  const base = getAnixbackDirectOrigin();
  const version = sessionGeneration();
  const res = await authedSourceFetch('/anixapp-proxy/media-ticket', {
    method: 'POST',
    headers: { ...getAnixAppProxyHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ u, ref: referer ? directMediaUrl(referer) || undefined : undefined, ck: cookie || undefined, fmt }),
    signal: AbortSignal.timeout(8_000),
    redirect: 'error',
  });
  if (!res.ok) {
    discardResponse(res);
    throw new Error('media_ticket_failed');
  }
  const data = await res.json() as { ok?: boolean; url?: string };
  if (version !== sessionGeneration()) throw new Error('session_changed');
  if (!data.ok || !data.url || !isMediaTicketPath(data.url) || !isAnixAppProxySourcesEnabled()
    || base !== getAnixbackDirectOrigin()) throw new Error('invalid_media_ticket');
  return `${base}${data.url}`;
}

/** Сбрасывает старый сохранённый baseUrl прокси API Anixart обратно на прямой хост (безопасность). */
export async function resetLegacyAnixartProxyEndpoint(): Promise<void> {
  if (typeof window === 'undefined' || !window.anixApi?.client) return;
  try {
    const current = await window.anixApi.client.getBaseUrl?.();
    if (current && current.includes('/api/anixapp-proxy/anixart')) {
      const prev = localStorage.getItem(PREV_API_URL_KEY) || 'https://api-s.anixsekai.com';
      const safePrev = prev.includes('/api/anixapp-proxy/') ? 'https://api-s.anixsekai.com' : prev;
      await window.anixApi.client.setBaseUrl?.(safePrev);
      window.dispatchEvent(new CustomEvent('anix:offline'));
    }
  } catch {
    /* ignore */
  }
}

export async function updateAnixAppProxySettings(
  patch: Partial<AnixAppProxySettings>,
): Promise<AnixAppProxySettings> {
  const prev = getAnixAppProxySettings();
  const next: AnixAppProxySettings = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
    proxySources: typeof patch.proxySources === 'boolean' ? patch.proxySources : prev.proxySources,
    proxyImages: typeof patch.proxyImages === 'boolean' ? patch.proxyImages : prev.proxyImages,
  };
  anixappProxySettings.set(next);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  await resetLegacyAnixartProxyEndpoint();
  return next;
}

const IMAGE_FALLBACK_ATTR = 'data-anix-img-fallback';
const FAILED_DIRECT_IMG_HOSTS = new Set<string>();
const IMAGE_PROXY_MODE_EVENT = 'anix:imageProxyMode';
let imageProxyModeActive = false;
let imageFallbackInstalled = false;

export function isImageProxyModeActive(): boolean {
  return (isWebPlatform() || imageProxyModeActive) && isAnixAppProxyImagesEnabled();
}

export function markDirectImageHostFailed(rawUrl: string): void {
  if (!isAnixAppProxyImagesEnabled() || !rawUrl || !/^https?:\/\//i.test(rawUrl)) return;
  if (rawUrl.includes('/api/anixapp-proxy/image?')) return;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    const first = !imageProxyModeActive;
    FAILED_DIRECT_IMG_HOSTS.add(host);
    imageProxyModeActive = true;
    if (first && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(IMAGE_PROXY_MODE_EVENT));
    }
  } catch {
    /* ignore */
  }
}

export function onImageProxyModeChange(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb();
  window.addEventListener(IMAGE_PROXY_MODE_EVENT, handler);
  return () => window.removeEventListener(IMAGE_PROXY_MODE_EVENT, handler);
}

/**
 * Глобальный фолбэк для картинок/обложек с Anixart CDN:
 * если прямой запрос к CDN падает (например, блокировка/CORS в браузере),
 * переводим `src` на AnixApp Proxy (`/api/anixapp-proxy/image?u=...`).
 */
export function installAnixAppImageProxyFallback(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || imageFallbackInstalled) return;
  imageFallbackInstalled = true;

  const isAnixCdnHost = (urlStr: string): boolean => {
    try {
      const host = new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
      return (
        host === 'anixmirai.com' || host.endsWith('.anixmirai.com')
        || host === 'anixart.tv' || host.endsWith('.anixart.tv')
        || host === 'anixsekai.com' || host.endsWith('.anixsekai.com')
      );
    } catch {
      return false;
    }
  };

  const unwrapAnixCdn = (urlStr: string): string => {
    if (!urlStr.startsWith('anix-cdn://')) return urlStr;
    try {
      const inner = new URL(urlStr).searchParams.get('u');
      return inner ? inner.trim() : urlStr;
    } catch {
      return urlStr;
    }
  };

  const tryProxyImage = (img: HTMLImageElement, rawUrl: string): boolean => {
    const targetUrl = unwrapAnixCdn(rawUrl);
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return false;
    if (targetUrl.includes('/api/anixapp-proxy/image?')) return false;
    if (!isAnixAppProxyImagesEnabled()) return false;
    if (!isAnixCdnHost(targetUrl)) return false;
    if (img.dataset.anixImgFallback === 'proxy' || img.dataset.anixImgFallback === 'managed') return false;
    markDirectImageHostFailed(targetUrl);
    img.setAttribute(IMAGE_FALLBACK_ATTR, 'proxy');
    img.src = buildAnixAppProxyImageUrl(targetUrl);
    return true;
  };

  document.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      const src = target.currentSrc || target.getAttribute('src') || '';
      if (!src) return;
      // Only handle Anixart CDN image errors on web/when image proxy is enabled.
      tryProxyImage(target, src);
    },
    true,
  );
}

export function shouldProxyImageHost(rawUrl: string): boolean {
  if (!isAnixAppProxyImagesEnabled() || !rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
  if (isWebPlatform() || imageProxyModeActive) return true;
  try {
    return FAILED_DIRECT_IMG_HOSTS.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export async function fetchAnixAppProxyStatus(): Promise<AnixAppProxyRemoteStatus | null> {
  try {
    const version = sessionGeneration();
    const res = await authedFetch('/anixapp-proxy/status', {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      method: 'GET',
      headers: getAnixAppProxyHeaders(),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      discardResponse(res);
      if (res.status === 401) throw new AppSessionRejected();
      return null;
    }
    const data = await res.json() as AnixAppProxyRemoteStatus;
    return version === sessionGeneration() ? data : null;
  } catch (error) {
    if (error instanceof AppSessionRejected) throw error;
    return null;
  }
}

type AnixAppProxyNode = NonNullable<AnixAppProxyRemoteStatus['assignedNode']>;

function isAssignedNode(node: unknown): node is AnixAppProxyNode {
  if (!node || typeof node !== 'object') return false;
  const { country, latencyMs } = node as Partial<AnixAppProxyNode>;
  return (country === null || typeof country === 'string') && (latencyMs === null || Number.isFinite(latencyMs));
}

export function hasAnixAppProxyRoute(
  status: AnixAppProxyRemoteStatus | null,
): status is AnixAppProxyRemoteStatus & { assignedNode: AnixAppProxyNode } {
  return status?.ok === true && status.enabled === true && status.allowSources !== false
    && !status.blocked && status.authenticated !== false && status.poolReady === true && isAssignedNode(status.assignedNode);
}

interface AnixAppProxyRotation {
  ok: true;
  result?: 'changed' | 'renewed' | 'assigned';
  assignedNode: AnixAppProxyNode;
}

export async function requestAnixAppProxyRotation(reason: string): Promise<AnixAppProxyRotation | null> {
  try {
    const version = sessionGeneration();
    const res = await authedFetch('/anixapp-proxy/rotate', {
      credentials: 'omit',
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAnixAppProxyHeaders(),
      },
      body: JSON.stringify({ reason }),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      discardResponse(res);
      return null;
    }
    const data = await res.json();
    if (version !== sessionGeneration() || data?.ok !== true || !isAssignedNode(data.assignedNode)) return null;
    if (data.result !== undefined && !['changed', 'renewed', 'assigned'].includes(data.result)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function rotateAnixAppProxyNode(reason = 'auto-failover'): Promise<boolean> {
  return (await requestAnixAppProxyRotation(reason)) !== null;
}
