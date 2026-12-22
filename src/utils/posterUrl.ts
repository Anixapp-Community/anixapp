import { buildAnixAppProxyImageUrl, isAnixAppProxyImagesEnabled, shouldProxyImageHost } from '../services/anixapp-proxy';

const POSTER_BASE = 'https://s.anixmirai.com/posters';
const SCREENSHOT_BASE = 'https://s.anixmirai.com/screenshots';
const COLLECTION_BASE = 'https://s.anixmirai.com/collections';

const CDN_HOSTS = ['anixmirai.com', 'anixart.tv', 'anixsekai.com', 'static.anixart.tv'];

function isTvBuild(): boolean {
  const v = import.meta.env.VITE_TV_MODE;
  return v === '1' || v === 'true';
}

export function isAnixAppFilesUrl(url: string): boolean {
  const canonical = unwrapCdnUrl(url);
  if (!canonical?.trim()) return false;
  try {
    const parsed = new URL(canonical.trim());
    return /^api\.anixapp\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith('/api/anixapp/files/');
  } catch {
    return false;
  }
}

export function isAnixartCdnUrl(url: string): boolean {
  const canonical = unwrapCdnUrl(url);
  if (!canonical?.trim()) return false;
  try {
    const host = new URL(canonical.trim()).hostname.replace(/^www\./, '');
    return CDN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/** Снимает anix-cdn://, /__cdn/?u= и вложенные обёртки — возвращает исходный https URL или путь. */
export function unwrapCdnUrl(raw: string): string {
  let s = raw?.trim() ?? '';
  if (!s) return '';

  for (let i = 0; i < 6; i += 1) {
    if (s.startsWith('anix-cdn://')) {
      s = fromCdnProxyUrl(s).trim();
      continue;
    }
    if (s.startsWith('/__cdn/?') || s.startsWith('/__cdn?')) {
      try {
        const inner = new URL(s, 'http://localhost').searchParams.get('u');
        if (inner) {
          s = inner.trim();
          continue;
        }
      } catch {
        break;
      }
    }
    if (s.includes('/api/anixapp-proxy/image?')) {
      try {
        const inner = new URL(s, 'https://api.anixapp.com').searchParams.get('u');
        if (inner) {
          s = inner.trim();
          continue;
        }
      } catch {
        break;
      }
    }
    const embedded = s.match(/\/__cdn\/\?u=([^&]+)/);
    if (embedded) {
      try {
        s = decodeURIComponent(embedded[1]).trim();
        continue;
      } catch {
        break;
      }
    }
    break;
  }

  return s;
}

/** Мобильное приложение: зеркало mirror-s.* нередко зависает, а оригинал s.* отдаёт ту же картинку. */
function toDirectCdnUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (/^mirror-s\d*\./.test(parsed.hostname)) {
      parsed.hostname = parsed.hostname.replace(/^mirror-/, '');
      return parsed.toString();
    }
  } catch {
    /* ignore */
  }
  return url;
}

// Decode previously cached proxy URLs before assigning an image source.
// In Electron, route Anixart CDN images through local anix-cdn:// (direct fetch + local downscale).
export function toCdnProxyUrl(url: string): string {
  const direct = unwrapCdnUrl(url);
  if (!isAnixartCdnUrl(direct)) return direct;
  const directUrl = toDirectCdnUrl(direct);
  if (isAnixAppProxyImagesEnabled() && shouldProxyImageHost(directUrl)) {
    return buildAnixAppProxyImageUrl(directUrl);
  }
  if (typeof window !== 'undefined' && window.electron && !isTvBuild()) {
    return `anix-cdn://asset/?u=${encodeURIComponent(direct)}`;
  }
  return directUrl;
}

/**
 * Размерные подсказки `?w=&h=` для нативного CDN-бриджа Android TV: он режет
 * картинку под реальный размер карточки, как Electron-прокси на ПК.
 * Лишние query-параметры CDN игнорирует (проверено: размер ответа не меняется).
 */
function withSizeHint(url: string, width: number, height: number): string {
  if (!url || !/^https?:\/\//i.test(url)) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('w', String(Math.max(16, Math.min(1280, Math.round(width)))));
    parsed.searchParams.set('h', String(Math.max(16, Math.min(1280, Math.round(height)))));
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Electron CDN-прокси отдаёт уже физически уменьшенную картинку нужного размера. На TV/web — без ресайза. */
export function toCdnThumbnailUrl(url: string, width: number, height = width): string {
  const proxied = toCdnProxyUrl(url);
  if (!proxied || !proxied.startsWith('anix-cdn://')) return proxied;
  if (isTvBuild()) return proxied;

  try {
    const parsed = new URL(proxied);
    parsed.searchParams.delete('size');
    parsed.searchParams.set('w', String(Math.max(16, Math.min(640, Math.round(width)))));
    parsed.searchParams.set('h', String(Math.max(16, Math.min(960, Math.round(height)))));
    return parsed.toString();
  } catch {
    return proxied;
  }
}

/**
 * Картинка записи: data/blob как есть, CDN в Electron — через локальный anix-cdn:// с ресайзом.
 * Плитка — квадратное JPEG-превью, иначе вписываем в 640×960 без лишнего кропа.
 */
export function toFeedImageUrl(
  url: string | null | undefined,
  mode: 'full' | 'tile' = 'full',
  intrinsic?: { width?: number; height?: number } | null,
): string {
  const raw = (url ?? '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:') || raw.startsWith('blob:')) return raw;
  if (mode === 'tile') {
    return toCdnThumbnailUrl(raw, 640, 640) || toCdnProxyUrl(raw) || raw;
  }
  const w = Number(intrinsic?.width) || 0;
  const h = Number(intrinsic?.height) || 0;
  if (w >= 16 && h >= 16) {
    const scale = Math.min(640 / w, 960 / h, 1);
    const tw = Math.max(16, Math.min(640, Math.round(w * scale)));
    const th = Math.max(16, Math.min(960, Math.round(h * scale)));
    return toCdnThumbnailUrl(raw, tw, th) || toCdnProxyUrl(raw) || raw;
  }
  return toCdnProxyUrl(raw) || raw;
}

/** Пресеты под CSS-размер постера (до учёта DPR / запаса резкости). */
export const POSTER_THUMB_PRESETS = {
  /** Вертикальная карточка / карусель (~160–180 CSS px) */
  cardVertical: { w: 180, h: 270 },
  /** Горизонтальная карточка (~132 CSS px) / discuss (~104 CSS px) */
  cardHorizontal: { w: 160, h: 240 },
  /** Крупный постер на странице релиза */
  releaseHero: { w: 400, h: 600 },
  /** Горизонтальный ряд на TV (~10rem карточка) */
  tvRow: { w: 260, h: 390 },
  /** Крупный постер в TV spotlight на главной */
  tvSpotlight: { w: 420, h: 630 },
  /** Обложка коллекции (~карточка 16:10) */
  collectionCover: { w: 420, h: 262 },
  /** «Просмотрено недавно» в профиле (~34–44 CSS px) */
  profileRecent: { w: 96, h: 144 },
  /** Мелкие превью в сайдбаре / slash */
  pin: { w: 80, h: 120 },
} as const;

export type PosterThumbPreset = keyof typeof POSTER_THUMB_PRESETS;

function displayDpr(): number {
  if (typeof window === 'undefined') return 1;
  const dpr = window.devicePixelRatio || 1;
  // Подбираем размер близкий к реальным физическим пикселям — без перешарпа от сильного даунскейла
  return Math.min(2, Math.max(1, Math.round(dpr * 2) / 2));
}

/** URL постера, подогнанный под реальный размер области на экране. На TV — оригинал + подсказки размера. */
export function toPosterDisplayUrl(
  url: string | null | undefined,
  preset: PosterThumbPreset = 'cardVertical',
): string {
  const raw = (url ?? '').trim();
  if (!raw) return '';
  if (isAnixAppFilesUrl(raw)) return unwrapCdnUrl(raw);
  const { w, h } = POSTER_THUMB_PRESETS[preset];
  const dpr = displayDpr();
  if (isTvBuild()) {
    // TV: 1x логический размер под 1280×720 — нативный CdnBridge режет картинку в 4× меньше по пикселям,
    // что резко ускоряет декодирование и экономит GPU-память на Android TV.
    return withSizeHint(toCdnProxyUrl(raw), w, h);
  }
  return toCdnThumbnailUrl(raw, Math.round(w * dpr), Math.round(h * dpr));
}

/** Извлекает оригинальный HTTPS URL из anix-cdn:// или возвращает как есть */
export function fromCdnProxyUrl(url: string): string {
  if (!url.startsWith('anix-cdn://')) return url;
  try {
    const u = new URL(url).searchParams.get('u');
    return u ?? url;
  } catch {
    return url;
  }
}

/**
 * Публичный HTTPS URL для Discord Rich Presence (largeImageKey).
 * Discord не понимает anix-cdn:// и не шлёт Referer — используем mirror-хост CDN.
 */
export function toDiscordRpcImageUrl(raw: string | undefined | null): string | undefined {
  const proxied = resolveCdnAssetUrl(raw);
  if (!proxied) return undefined;

  let url = fromCdnProxyUrl(proxied);
  if (!url.startsWith('https://')) return undefined;

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!host.startsWith('mirror-') && !host.startsWith('mirror.')) {
      const parts = host.split('.');
      parsed.hostname = parts.length > 2
        ? `mirror-${parts[0]}.${parts.slice(1).join('.')}`
        : `mirror.${host}`;
      url = parsed.toString();
    }
  } catch {
    return undefined;
  }

  return url;
}

/** Любой CDN-ассет Anixart: полный URL, id постера, аватар, обложка, бейдж… */
export function resolveCdnAssetUrl(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s || s === 'null') return '';

  const canonical = unwrapCdnUrl(s);
  if (!canonical) return '';

  if (canonical.startsWith('anix-cdn://')) return canonical;
  if (canonical.startsWith('http://') || canonical.startsWith('https://')) {
    return toCdnProxyUrl(canonical);
  }
  return buildPosterUrl(canonical);
}

/** Собирает URL постера: id → anix-cdn://… или https://… */
export function buildPosterUrl(value: string | undefined): string {
  return buildCdnAssetUrl(POSTER_BASE, value);
}

/** Собирает URL скриншота: id → https://s.anixmirai.com/screenshots/{id}.jpg */
export function buildScreenshotUrl(value: string | undefined): string {
  return buildCdnAssetUrl(SCREENSHOT_BASE, value);
}

/** Собирает URL обложки коллекции: полный URL или hash → anix-cdn://… */
export function buildCollectionUrl(value: string | undefined): string {
  return buildCdnAssetUrl(COLLECTION_BASE, value);
}

function buildCdnAssetUrl(base: string, value: string | undefined): string {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  const canonical = unwrapCdnUrl(trimmed);
  if (!canonical) return '';

  if (canonical.startsWith('http://') || canonical.startsWith('https://')) {
    return toCdnProxyUrl(canonical);
  }
  const id = canonical.endsWith('.jpg') || canonical.endsWith('.jpeg') || canonical.endsWith('.png') || canonical.endsWith('.webp')
    ? canonical
    : `${canonical}.jpg`;
  return toCdnProxyUrl(`${base}/${id}`);
}

/** Fetch JSON from Anixart CDN (badges Lottie). Electron: IPC (fetch не умеет anix-cdn://). */
export async function fetchCdnJson(url: string): Promise<unknown | null> {
  const httpsUrl = unwrapCdnUrl(url.trim());
  if (!httpsUrl) return null;

  const electronFetch = typeof window !== 'undefined' ? window.electron?.fetchCdnJson : undefined;
  if (electronFetch) {
    try {
      return await electronFetch(httpsUrl);
    } catch {
      return null;
    }
  }

  const proxy = toCdnProxyUrl(httpsUrl);
  if (!proxy || proxy.startsWith('anix-cdn://')) return null;
  try {
    const res = await fetch(proxy, { cache: 'force-cache' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Зеркало CDN как в Android Common.g(): s.anixmirai.com → mirror-s.anixmirai.com */
export function buildCdnMirrorUrl(url: string): string {
  const source = fromCdnProxyUrl(url?.trim() ?? '');
  if (!source) return '';
  try {
    const parsed = new URL(source);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host.startsWith('mirror-') || host.startsWith('mirror.')) {
      return parsed.toString();
    }
    const parts = host.split('.');
    parsed.hostname = parts.length > 2
      ? `mirror-${parts[0]}.${parts.slice(1).join('.')}`
      : `mirror.${host}`;
    return parsed.toString();
  } catch {
    return '';
  }
}
