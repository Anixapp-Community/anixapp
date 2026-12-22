/**
 * Извлечение доминирующего и вторичного цвета обложки тайтла и перцептивное
 * тонирование в CIE Lab — порт алгоритма PosterColors + PosterBackdropDrawable
 * из официального приложения Anixart 11.
 */
import { isAnixartCdnUrl, unwrapCdnUrl } from './posterUrl';
import { buildAnixAppProxyImageUrl } from '../services/anixapp-proxy';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface PosterThemeColors {
  /** Исходный доминирующий цвет обложки */
  rawPrimary: RgbColor;
  /** Исходный вторичный цвет обложки */
  rawSecondary: RgbColor;
  /** Тонированный в CIE Lab цвет основного свечения (strength = 1.0) */
  primary: RgbColor;
  /** Тонированный в CIE Lab цвет вторичного свечения (strength = 0.7) */
  secondary: RgbColor;
  /** CSS background-image с двумя эллиптическими smoothstep-градиентами */
  backdropGradient: string;
}

const MAX_CACHE_ENTRIES = 256;
const colorCache = new Map<string, PosterThemeColors | null>();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rf) h = ((gf - bf) / d) % 6;
    else if (max === gf) h = (bf - rf) / d + 2;
    else h = (rf - gf) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

// sRGB -> CIE Lab (D65), совпадает с androidx.core.graphics.ColorUtils.colorToLAB
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const sr = lin(r);
  const sg = lin(g);
  const sb = lin(b);

  const x = (sr * 0.4124 + sg * 0.3576 + sb * 0.1805) / 0.95047;
  const y = (sr * 0.2126 + sg * 0.7152 + sb * 0.0722) / 1.0;
  const z = (sr * 0.0193 + sg * 0.1192 + sb * 0.9505) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

// CIE Lab (D65) -> sRGB, совпадает с androidx.core.graphics.ColorUtils.LABToColor
export function labToRgb(L: number, a: number, b: number): RgbColor {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const inv = (t: number) => {
    const t3 = t * t * t;
    return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
  };
  const x = inv(fx) * 0.95047;
  const y = inv(fy) * 1.0;
  const z = inv(fz) * 1.08883;

  const rLin = x * 3.2406 + y * -1.5372 + z * -0.4986;
  const gLin = x * -0.9689 + y * 1.8758 + z * 0.0415;
  const bLin = x * 0.0557 + y * -0.2040 + z * 1.0570;

  const gamma = (v: number) => {
    const c = clamp(v, 0, 1);
    return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255);
  };

  return {
    r: clamp(gamma(rLin), 0, 255),
    g: clamp(gamma(gLin), 0, 255),
    b: clamp(gamma(bLin), 0, 255),
  };
}

/**
 * Тонирует извлечённый цвет под базовый фон темы (формула PosterColors.l11l1lIl):
 * на тёмной теме — строго около-тёмные оттенки, на светлой — строго около-светлые.
 */
export function toneColorForBackdrop(color: RgbColor, strength: number, baseBg: RgbColor): RgbColor {
  const [baseL] = rgbToLab(baseBg.r, baseBg.g, baseBg.b);
  const isDark = baseL < 50;
  const targetL = isDark
    ? clamp(baseL + strength * 11.5, 4.0, 22.0)
    : clamp(baseL - strength * 6.0, 84.0, 97.0);
  const maxChroma = (isDark ? 22.0 : 14.0) * strength;

  let [, a, b] = rgbToLab(color.r, color.g, color.b);
  const chroma = Math.hypot(a, b);
  if (chroma > maxChroma && chroma > 0) {
    const scale = maxChroma / chroma;
    a *= scale;
    b *= scale;
  }
  return labToRgb(targetL, a, b);
}

/**
 * Строит 9-ступенчатый smoothstep radial-gradient (как в PosterBackdropDrawable).
 */
function smoothstepStops(c: RgbColor, maxAlpha = 1): string {
  const stops: string[] = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const falloff = 1 - t * t * (3 - 2 * t);
    const alpha = (falloff * maxAlpha).toFixed(3);
    const pct = (t * 100).toFixed(1);
    stops.push(`rgba(${c.r}, ${c.g}, ${c.b}, ${alpha}) ${pct}%`);
  }
  return stops.join(', ');
}

export function buildPosterBackdropGradient(primary: RgbColor, secondary: RgbColor): string {
  const primaryLayer = `radial-gradient(100% 100% at 0% 0%, ${smoothstepStops(primary, 0.96)})`;
  const secondaryLayer = `radial-gradient(80% 100% at 100% 0%, ${smoothstepStops(secondary, 0.88)})`;
  return `${primaryLayer}, ${secondaryLayer}`;
}

export function parseCssColorToRgb(cssColor: string, fallback: RgbColor = { r: 14, g: 14, b: 14 }): RgbColor {
  const s = cssColor.trim();
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }
  const rgb = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  }
  return fallback;
}

export function getThemeBaseBgRgb(): RgbColor {
  if (typeof window === 'undefined') return { r: 14, g: 14, b: 14 };
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--color-bg');
  return parseCssColorToRgb(raw, { r: 14, g: 14, b: 14 });
}

function averageNeighborhood(
  weights: Float32Array,
  sumR: Float32Array,
  sumG: Float32Array,
  sumB: Float32Array,
  idx: number,
): RgbColor {
  const bins = [(idx + 23) % 24, idx, (idx + 1) % 24];
  let w = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (const bin of bins) {
    w += weights[bin];
    r += sumR[bin];
    g += sumG[bin];
    b += sumB[bin];
  }
  if (w <= 0) return { r: 128, g: 128, b: 128 };
  return {
    r: clamp(Math.floor(r / w), 0, 255),
    g: clamp(Math.floor(g / w), 0, 255),
    b: clamp(Math.floor(b / w), 0, 255),
  };
}

function extractFromImageData(
  data: Uint8ClampedArray,
  minColorFraction: number,
  baseBg: RgbColor,
): PosterThemeColors | null {
  const weights = new Float32Array(24);
  const sumR = new Float32Array(24);
  const sumG = new Float32Array(24);
  const sumB = new Float32Array(24);

  let validPixels = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;
    validPixels++;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const [h, s, v] = rgbToHsv(r, g, b);
    if (s >= 0.18 && v >= 0.16) {
      const w = s * v;
      const bin = clamp(Math.floor((h / 360) * 24), 0, 23);
      weights[bin] += w;
      sumR[bin] += r * w;
      sumG[bin] += g * w;
      sumB[bin] += b * w;
    }
  }

  if (validPixels === 0) return null;

  let totalWeight = 0;
  for (let i = 0; i < 24; i++) totalWeight += weights[i];
  if (totalWeight < validPixels * minColorFraction) return null;

  const smooth = new Float32Array(24);
  for (let i = 0; i < 24; i++) {
    smooth[i] = weights[i] + (weights[(i + 23) % 24] + weights[(i + 1) % 24]) / 2;
  }

  let primaryBin = 0;
  for (let i = 1; i < 24; i++) {
    if (smooth[i] > smooth[primaryBin]) primaryBin = i;
  }

  let secondaryBin = -1;
  for (let i = 0; i < 24; i++) {
    const dist = Math.abs(i - primaryBin);
    if (Math.min(dist, 24 - dist) >= 4) {
      if (smooth[i] >= smooth[primaryBin] * 0.25 && (secondaryBin === -1 || smooth[i] > smooth[secondaryBin])) {
        secondaryBin = i;
      }
    }
  }

  const rawPrimary = averageNeighborhood(weights, sumR, sumG, sumB, primaryBin);
  const rawSecondary = secondaryBin !== -1
    ? averageNeighborhood(weights, sumR, sumG, sumB, secondaryBin)
    : rawPrimary;

  // Два цвета (основной + вторичный) используются только в верхнем свечении фона страницы тайтла;
  // вся остальная палитра интерфейса в poster-theme-sync строится строго из одного rawPrimary.
  const primary = toneColorForBackdrop(rawPrimary, 1.0, baseBg);
  const secondary = toneColorForBackdrop(rawSecondary, 0.7, baseBg);

  return {
    rawPrimary,
    rawSecondary,
    primary,
    secondary,
    backdropGradient: buildPosterBackdropGradient(primary, secondary),
  };
}

function tryLoadCorsImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadImageForCanvas(url: string): Promise<HTMLImageElement | null> {
  let targetUrl = url;
  if (typeof window !== 'undefined') {
    const isPlainBrowser = !(window as { electron?: unknown }).electron
      && !(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    if (isPlainBrowser && !targetUrl.includes('/api/anixapp-proxy/image?')) {
      const canonical = unwrapCdnUrl(targetUrl);
      if (canonical && /^https?:\/\//i.test(canonical) && isAnixartCdnUrl(canonical)) {
        targetUrl = buildAnixAppProxyImageUrl(canonical);
      }
    }
  }
  const first = await tryLoadCorsImage(targetUrl);
  if (first && first.naturalWidth > 0) return first;
  // Однократный повтор при кратковременном сбое прокси-узла на веб-версии
  if (targetUrl.includes('/api/anixapp-proxy/image?')) {
    await new Promise((r) => setTimeout(r, 600));
    const sep = targetUrl.includes('?') ? '&' : '?';
    return tryLoadCorsImage(`${targetUrl}${sep}_cb=${Date.now()}`);
  }
  return null;
}

function cacheSet(key: string, value: PosterThemeColors | null) {
  if (colorCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = colorCache.keys().next().value;
    if (firstKey !== undefined) colorCache.delete(firstKey);
  }
  colorCache.set(key, value);
}

/**
 * Извлекает цвета обложки и возвращает готовые CIE Lab цвета + CSS-градиент.
 */
export async function extractPosterColors(
  imageUrl: string,
  minColorFraction = 0.05,
): Promise<PosterThemeColors | null> {
  if (!imageUrl || typeof document === 'undefined') return null;

  const baseBg = getThemeBaseBgRgb();
  const cacheKey = `${imageUrl}|${baseBg.r},${baseBg.g},${baseBg.b}|${minColorFraction}`;
  if (colorCache.has(cacheKey)) {
    return colorCache.get(cacheKey) ?? null;
  }

  const img = await loadImageForCanvas(imageUrl);
  if (!img || !img.naturalWidth || !img.naturalHeight) {
    return null;
  }

  try {
    const targetW = 48;
    const targetH = Math.max(16, Math.round((img.naturalHeight / img.naturalWidth) * targetW));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const pixels = ctx.getImageData(0, 0, targetW, targetH).data;
    const result = extractFromImageData(pixels, minColorFraction, baseBg);
    cacheSet(cacheKey, result);
    return result;
  } catch {
    // Например, если внешний URL без CORS
    return null;
  }
}
