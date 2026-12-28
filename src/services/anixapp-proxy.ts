import { writable, get } from 'svelte/store';
import { getAnixbackOrigin } from './anixback-endpoint';
import { isMobileMode } from '../platform/mobile';

export type AnixAppProxyPlatform = 'web' | 'desktop' | 'mobile';

export interface AnixAppProxySettings {
  enabled: boolean;
  proxySources: boolean;
  proxyImages?: boolean;
}

export interface AnixAppProxyRemoteStatus {
  ok: boolean;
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
    label: string;
    country: string | null;
    exitIp: string | null;
    latencyMs: number | null;
  } | null;
}

const SETTINGS_KEY = 'anixapp.proxy.settings.v1';
const CLIENT_ID_KEY = 'anixapp.proxy.clientId.v1';
const PREV_API_URL_KEY = 'anixapp.proxy.prevApiBaseUrl.v1';

export function detectProxyPlatform(): AnixAppProxyPlatform {
  if (typeof window === 'undefined') return 'web';
  if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() || isMobileMode()) {
    return 'mobile';
  }
  if ((window as { electron?: unknown }).electron || /Electron\//i.test(navigator.userAgent || '')) {
    return 'desktop';
  }
  return 'web';
}

export function isWebPlatform(): boolean {
  return detectProxyPlatform() === 'web';
}

export function getAnixAppProxyClientId(): string {
  if (typeof window === 'undefined') return 'web-ssr';
  try {
    const plat = detectProxyPlatform();
    const prefix = plat === 'desktop' ? 'pc' : plat === 'mobile' ? 'mob' : 'web';
    const existing = localStorage.getItem(CLIENT_ID_KEY)?.trim();
    if (existing && existing.startsWith(`${prefix}-`)) return existing;
    const rand =
      existing && existing.includes('-')
        ? existing.split('-').slice(1).join('-')
        : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
          : Math.random().toString(36).slice(2, 14);
    const id = `${prefix}-${rand}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
    return id;
  } catch {
    return 'web-anon';
  }
}

function readUserMeta(): { userId: number | null; login: string | null } {
  if (typeof window === 'undefined') return { userId: null, login: null };
  try {
    const nativeRaw = localStorage.getItem('anixapp.native.config');
    if (nativeRaw) {
      const cfg = JSON.parse(nativeRaw) as { profileId?: number; profileLogin?: string };
      if (cfg.profileId || cfg.profileLogin) {
        return {
          userId: typeof cfg.profileId === 'number' && cfg.profileId > 0 ? cfg.profileId : null,
          login: typeof cfg.profileLogin === 'string' && cfg.profileLogin.trim() ? cfg.profileLogin.trim() : null,
        };
      }
    }
    const authRaw = localStorage.getItem('anixapp.profile') || localStorage.getItem('anix_profile');
    if (authRaw) {
      const p = JSON.parse(authRaw) as { id?: number; login?: string };
      return {
        userId: typeof p.id === 'number' && p.id > 0 ? p.id : null,
        login: typeof p.login === 'string' && p.login.trim() ? p.login.trim() : null,
      };
    }
  } catch {
    /* ignore */
  }
  return { userId: null, login: null };
}

export function getAnixAppProxyHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-AnixApp-Client-Id': getAnixAppProxyClientId(),
    'X-AnixApp-Platform': detectProxyPlatform(),
  };
  const { userId, login } = readUserMeta();
  if (userId) headers['X-AnixApp-User-Id'] = String(userId);
  if (login) headers['X-AnixApp-User-Login'] = login;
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
  if (!s.enabled || !s.proxySources) return false;
  // Прокси для видео/источников доступен только авторизованным пользователям
  const { userId } = readUserMeta();
  return userId != null && userId > 0;
}

/**
 * Требуется ли авторизация для просмотра аниме / открытия плеера:
 * - В веб-версии — всегда (видео идёт через AnixApp Proxy).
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
  const { userId, login } = readUserMeta();
  if (userId) q.set('uid', String(userId));
  if (login) q.set('ulogin', login);
  return `${getAnixbackOrigin()}/api/anixapp-proxy/image?${q.toString()}`;
}

export function buildAnixAppProxyMediaUrl(targetUrl: string, referer?: string, cookie?: string): string {
  const q = new URLSearchParams({
    u: targetUrl,
    cid: getAnixAppProxyClientId(),
    plat: detectProxyPlatform(),
  });
  const { userId, login } = readUserMeta();
  if (userId) q.set('uid', String(userId));
  if (login) q.set('ulogin', login);
  if (referer) q.set('ref', referer);
  if (cookie) q.set('ck', cookie);
  return `${getAnixbackOrigin()}/api/anixapp-proxy/media?${q.toString()}`;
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
    const res = await fetch(`${getAnixbackOrigin()}/api/anixapp-proxy/status`, {
      method: 'GET',
      headers: getAnixAppProxyHeaders(),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as AnixAppProxyRemoteStatus;
  } catch {
    return null;
  }
}

export async function rotateAnixAppProxyNode(reason = 'auto-failover', url = ''): Promise<boolean> {
  try {
    const res = await fetch(`${getAnixbackOrigin()}/api/anixapp-proxy/rotate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAnixAppProxyHeaders(),
      },
      body: JSON.stringify({ reason, url }),
      signal: AbortSignal.timeout(6_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
