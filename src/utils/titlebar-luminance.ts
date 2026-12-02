import { parseCssColorToRgb, type RgbColor } from './poster-colors';

export interface TitlebarZoneColors {
  left: string;
  center: string;
  right: string;
}

interface CachedSample {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  natW: number;
  natH: number;
  failed: boolean;
}

const SAMPLE_W = 64;
const SAMPLE_H = 36;
const imageCache = new Map<string, CachedSample>();
const pendingLoads = new Set<string>();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function perceptualLuma(c: RgbColor): number {
  // Perceived sRGB brightness in [0, 1]
  return clamp((0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255, 0, 1);
}

function blendRgb(bottom: RgbColor, top: RgbColor, alpha: number): RgbColor {
  const a = clamp(alpha, 0, 1);
  return {
    r: bottom.r + (top.r - bottom.r) * a,
    g: bottom.g + (top.g - bottom.g) * a,
    b: bottom.b + (top.b - bottom.b) * a,
  };
}

function extractCssUrl(bgImage: string): string | null {
  if (!bgImage || bgImage === 'none') return null;
  const m = bgImage.match(/url\((['"]?)(.*?)\1\)/);
  return m?.[2] || null;
}

function drawToCache(key: string, img: HTMLImageElement): CachedSample | null {
  if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_W;
  canvas.height = SAMPLE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(img, 0, 0, SAMPLE_W, SAMPLE_H);
    // Probe pixel access to catch CORS-tainted canvas early
    ctx.getImageData(0, 0, 1, 1);
    const entry: CachedSample = {
      canvas,
      ctx,
      w: SAMPLE_W,
      h: SAMPLE_H,
      natW: img.naturalWidth,
      natH: img.naturalHeight,
      failed: false,
    };
    imageCache.set(key, entry);
    if (imageCache.size > 16) {
      const firstKey = imageCache.keys().next().value;
      if (firstKey) imageCache.delete(firstKey);
    }
    return entry;
  } catch {
    const entry: CachedSample = {
      canvas,
      ctx,
      w: SAMPLE_W,
      h: SAMPLE_H,
      natW: img.naturalWidth,
      natH: img.naturalHeight,
      failed: true,
    };
    imageCache.set(key, entry);
    return entry;
  }
}

function ensureUrlCached(url: string, onReady: () => void): CachedSample | null {
  const existing = imageCache.get(url);
  if (existing) return existing.failed ? null : existing;
  if (pendingLoads.has(url)) return null;
  pendingLoads.add(url);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = () => {
    pendingLoads.delete(url);
    drawToCache(url, img);
    onReady();
  };
  img.onerror = () => {
    pendingLoads.delete(url);
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      imageCache.set(url, { canvas, ctx, w: 1, h: 1, natW: 1, natH: 1, failed: true });
    }
  };
  img.src = url;
  return null;
}

/**
 * Sample average RGB from a cached image mapped with `object-fit: cover` / `background-size: cover`
 * over `elemRect`, within viewport rectangle `zoneRect`.
 */
function sampleCoverImageRegion(
  sample: CachedSample,
  elemRect: DOMRect,
  zoneRect: DOMRect,
  posXFrac: number,
  posYFrac: number
): RgbColor | null {
  if (sample.failed || elemRect.width <= 0 || elemRect.height <= 0) return null;
  const ix0 = Math.max(elemRect.left, zoneRect.left);
  const iy0 = Math.max(elemRect.top, zoneRect.top);
  const ix1 = Math.min(elemRect.right, zoneRect.right);
  const iy1 = Math.min(elemRect.bottom, zoneRect.bottom);
  if (ix1 <= ix0 || iy1 <= iy0) return null;

  const elemAspect = elemRect.width / elemRect.height;
  const imgAspect = sample.natW / sample.natH;
  let drawW = elemRect.width;
  let drawH = elemRect.height;
  if (imgAspect > elemAspect) {
    drawH = elemRect.height;
    drawW = drawH * imgAspect;
  } else {
    drawW = elemRect.width;
    drawH = drawW / imgAspect;
  }
  const offsetX = elemRect.left + (elemRect.width - drawW) * posXFrac;
  const offsetY = elemRect.top + (elemRect.height - drawH) * posYFrac;

  const u0 = clamp((ix0 - offsetX) / drawW, 0, 1);
  const v0 = clamp((iy0 - offsetY) / drawH, 0, 1);
  const u1 = clamp((ix1 - offsetX) / drawW, 0, 1);
  const v1 = clamp((iy1 - offsetY) / drawH, 0, 1);

  const px0 = clamp(Math.floor(u0 * sample.w), 0, sample.w - 1);
  const py0 = clamp(Math.floor(v0 * sample.h), 0, sample.h - 1);
  const px1 = clamp(Math.ceil(u1 * sample.w), px0 + 1, sample.w);
  const py1 = clamp(Math.ceil(v1 * sample.h), py0 + 1, sample.h);

  try {
    const data = sample.ctx.getImageData(px0, py0, px1 - px0, py1 - py0).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    const count = data.length / 4;
    if (count <= 0) return null;
    for (let i = 0; i < data.length; i += 4) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
    }
    return { r: rSum / count, g: gSum / count, b: bSum / count };
  } catch {
    return null;
  }
}

interface ThemePalette {
  bg: RgbColor;
  surface: RgbColor;
  elevated: RgbColor;
  text: RgbColor;
  isLight: boolean;
}

function getThemePalette(): ThemePalette {
  const rootStyle = getComputedStyle(document.documentElement);
  const bgRaw = rootStyle.getPropertyValue('--color-bg').trim() || getComputedStyle(document.body).backgroundColor;
  const surfaceRaw = rootStyle.getPropertyValue('--color-surface').trim();
  const hoverRaw = rootStyle.getPropertyValue('--color-surface-hover').trim();
  const textRaw = rootStyle.getPropertyValue('--color-text').trim();

  const bg = parseCssColorToRgb(bgRaw) ?? { r: 15, g: 15, b: 18 };
  const isLight = perceptualLuma(bg) > 0.5;
  const surface = parseCssColorToRgb(surfaceRaw) ?? bg;
  const elevated = parseCssColorToRgb(hoverRaw) ?? surface;
  const text = parseCssColorToRgb(textRaw) ?? (isLight ? { r: 40, g: 40, b: 40 } : { r: 235, g: 235, b: 235 });

  return { bg, surface, elevated, text, isLight };
}

function scaleRgb(c: RgbColor, factor: number): RgbColor {
  return {
    r: clamp(c.r * factor, 0, 255),
    g: clamp(c.g * factor, 0, 255),
    b: clamp(c.b * factor, 0, 255),
  };
}

function liftColorToLuma(base: RgbColor, text: RgbColor, targetLuma: number): RgbColor {
  let color = base;
  const baseLuma = perceptualLuma(color);
  if (baseLuma >= targetLuma) return color;

  // First scale proportionally to preserve the theme's exact hue & warmth/coolness
  if (baseLuma > 0.03) {
    const scaleFactor = Math.min(2.1, targetLuma / baseLuma);
    color = scaleRgb(color, scaleFactor);
  }

  // If still below target (e.g. near-black AMOLED), softly blend toward theme's --color-text
  const curLuma = perceptualLuma(color);
  if (curLuma < targetLuma) {
    const textLuma = perceptualLuma(text);
    const denom = Math.max(0.05, textLuma - curLuma);
    const k = clamp((targetLuma - curLuma) / denom, 0, 0.45);
    color = blendRgb(color, text, k);
  }
  return color;
}

function shadeColorToLuma(base: RgbColor, text: RgbColor, targetLuma: number): RgbColor {
  const baseLuma = perceptualLuma(base);
  if (baseLuma <= targetLuma) return base;
  const textLuma = perceptualLuma(text);
  const denom = Math.max(0.05, baseLuma - textLuma);
  const k = clamp((baseLuma - targetLuma) / denom, 0, 0.45);
  return blendRgb(base, text, k);
}

function getReleaseFallbackRgb(): RgbColor | null {
  const wrap = document.querySelector<HTMLElement>('.release-view-wrap');
  if (!wrap) return null;
  const cs = getComputedStyle(wrap);
  const raw = cs.getPropertyValue('--release-raw-rgb').trim() || cs.getPropertyValue('--release-primary-rgb').trim();
  if (!raw) return null;
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length >= 3 && parts.every((n) => Number.isFinite(n))) {
    return { r: parts[0], g: parts[1], b: parts[2] };
  }
  return null;
}

function parsePercent(val: string, fallback: number): number {
  const n = parseFloat(val);
  return Number.isFinite(n) ? clamp(n / 100, 0, 1) : fallback;
}

/**
 * Sample the effective RGB color behind a given viewport rectangle in the TitleBar.
 */
function sampleZoneRgb(zoneRect: DOMRect, baseBg: RgbColor, onAsyncImageReady: () => void): RgbColor {
  let color: RgbColor = { ...baseBg };

  // 1. Custom wallpaper layer (when visible and intersecting the titlebar zone)
  const customBgEl = document.querySelector<HTMLElement>('.layout__custom-bg--visible');
  if (customBgEl) {
    const imgEl = customBgEl.querySelector<HTMLImageElement>('.layout__custom-bg-img');
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      const containerOpacity = parseFloat(getComputedStyle(customBgEl).opacity);
      const imgStyle = getComputedStyle(imgEl);
      const imgOpacity = parseFloat(imgStyle.opacity);
      const effectiveAlpha = (Number.isFinite(containerOpacity) ? containerOpacity : 1)
        * (Number.isFinite(imgOpacity) ? imgOpacity : 1);

      if (effectiveAlpha > 0.02) {
        const key = imgEl.currentSrc || imgEl.src;
        let sample = imageCache.get(key) ?? null;
        if (!sample && key) {
          sample = drawToCache(key, imgEl);
        }
        if (sample && !sample.failed) {
          const rect = imgEl.getBoundingClientRect();
          const posYVar = getComputedStyle(customBgEl).getPropertyValue('--custom-bg-pos-y').trim();
          const posY = parsePercent(posYVar, 0.25);
          const sampled = sampleCoverImageRegion(sample, rect, zoneRect, 0.5, posY);
          if (sampled) {
            color = blendRgb(color, sampled, effectiveAlpha);
          }
        }
      }
    }
  }

  // 2. Release page hero backdrop (takes over from custom wallpaper on release pages)
  const releaseBackdrop = document.querySelector<HTMLElement>('.release-poster-backdrop--ready');
  if (releaseBackdrop) {
    const layer = releaseBackdrop.querySelector<HTMLElement>('.release-poster-backdrop__shot')
      ?? releaseBackdrop.querySelector<HTMLElement>('.release-poster-backdrop__img');
    if (layer) {
      const backdropOpacity = parseFloat(getComputedStyle(releaseBackdrop).opacity);
      const layerStyle = getComputedStyle(layer);
      const layerOpacity = parseFloat(layerStyle.opacity);
      const effectiveAlpha = (Number.isFinite(backdropOpacity) ? backdropOpacity : 1)
        * (Number.isFinite(layerOpacity) ? layerOpacity : 1);

      if (effectiveAlpha > 0.02) {
        const rect = layer.getBoundingClientRect();
        if (rect.bottom > zoneRect.top && rect.top < zoneRect.bottom) {
          const url = extractCssUrl(layerStyle.backgroundImage);
          const sample = url ? ensureUrlCached(url, onAsyncImageReady) : null;
          if (sample) {
            const sampled = sampleCoverImageRegion(sample, rect, zoneRect, 0.5, 0.22);
            if (sampled) {
              color = blendRgb(color, sampled, effectiveAlpha);
            }
          } else {
            const fallbackRgb = getReleaseFallbackRgb();
            if (fallbackRgb) {
              color = blendRgb(color, fallbackRgb, effectiveAlpha * 0.65);
            }
          }
        }
      }
    }
  }

  // 3. Top scroll scrim overlay (when page is scrolled)
  const layoutEl = document.querySelector<HTMLElement>('.layout');
  if (layoutEl?.classList.contains('layout--scrolled')) {
    // At y = 10..46px, .titlebar__scrim blends ~78% of --color-bg on top of underlying layers
    color = blendRgb(color, baseBg, 0.78);
  }

  return color;
}

/**
 * Map sampled background luminance under a TitleBar capsule to a contrasting pill background
 * derived directly from the active theme's palette (--color-bg, --color-surface, --color-surface-hover, --color-text):
 * - Dark theme + very dark bg  -> lifted frosted surface in the theme's exact hue
 * - Dark theme + bright bg     -> deep shaded surface in the theme's exact hue
 * - Light theme + bright bg    -> softly shaded surface in the theme's exact hue
 * - Light theme + dark bg      -> bright frosted surface in the theme's exact hue
 */
function lumaToPillBg(luma: number, palette: ThemePalette): string {
  const bgLuma = perceptualLuma(palette.bg);

  if (palette.isLight) {
    const lightest = perceptualLuma(palette.elevated) >= bgLuma ? palette.elevated : palette.bg;
    const brightPole = blendRgb(lightest, { r: 255, g: 255, b: 255 }, 0.35);

    const baseShade = perceptualLuma(palette.surface) <= bgLuma ? palette.surface : palette.bg;
    const targetShadeLuma = clamp(bgLuma - 0.14, 0.72, 0.84);
    const shadedPole = shadeColorToLuma(baseShade, palette.text, targetShadeLuma);

    // t = 0 (dark wallpaper under light-theme pill) -> brightPole
    // t = 1 (bright light-theme bg / bright wallpaper) -> shadedPole
    const t = clamp((luma - 0.16) / 0.68, 0, 1);
    const c = blendRgb(brightPole, shadedPole, t);
    const a = lerp(0.86, 0.78, t).toFixed(3);
    return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;
  }

  // Dark / AMOLED / custom tinted dark themes:
  const baseElevated =
    perceptualLuma(palette.elevated) >= perceptualLuma(palette.surface)
      ? palette.elevated
      : palette.surface;
  const targetLiftedLuma = clamp(Math.max(bgLuma + 0.125, 0.185), 0.185, 0.30);
  const liftedPole = liftColorToLuma(baseElevated, palette.text, targetLiftedLuma);

  const deepPole: RgbColor =
    bgLuma < 0.015
      ? { r: 6, g: 6, b: 6 }
      : scaleRgb(palette.bg, bgLuma > 0.05 ? clamp(0.045 / bgLuma, 0.48, 0.82) : 0.85);

  // t = 0 (very dark bg: AMOLED, dark bg, dark scrim, night scene) -> liftedPole (theme-tinted)
  // t = 1 (bright bg: vivid art / anime sky) -> deepPole (theme-tinted)
  const t = clamp((luma - 0.03) / 0.44, 0, 1);
  const c = blendRgb(liftedPole, deepPole, t);
  const a = lerp(0.80, 0.85, t).toFixed(3);
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;
}

function transparentPillBg(palette: ThemePalette): string {
  const c = palette.isLight ? palette.surface : palette.elevated;
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, 0)`;
}

export function computeTitlebarZoneColors(
  titlebarEl: HTMLElement,
  leftEl: HTMLElement | null,
  centerEl: HTMLElement | null,
  rightEl: HTMLElement | null,
  onAsyncImageReady: () => void
): TitlebarZoneColors {
  const tbRect = titlebarEl.getBoundingClientRect();
  const palette = getThemePalette();
  const baseBg = palette.bg;

  const layoutEl = document.querySelector<HTMLElement>('.layout');
  const hasBgImage = Boolean(
    layoutEl?.classList.contains('layout--custom-bg-active') ||
    layoutEl?.classList.contains('layout--release-immersive')
  );
  const isScrolled = Boolean(layoutEl?.classList.contains('layout--scrolled'));

  if (!hasBgImage && !isScrolled) {
    // Без фоновой картинки и без скролла верхняя панель сливается с фоном темы, как и левая панель
    const idle = transparentPillBg(palette);
    return { left: idle, center: idle, right: idle };
  }

  const fallbackLeft = new DOMRect(tbRect.left + 14, tbRect.top + 10, Math.min(180, tbRect.width * 0.22), 36);
  const fallbackCenter = new DOMRect(tbRect.left + tbRect.width * 0.25, tbRect.top + 10, tbRect.width * 0.5, 36);
  const fallbackRight = new DOMRect(tbRect.right - 120, tbRect.top + 10, 106, 36);

  const lRect = leftEl && leftEl.offsetWidth > 0 ? leftEl.getBoundingClientRect() : fallbackLeft;
  const cRect = centerEl && centerEl.offsetWidth > 0 ? centerEl.getBoundingClientRect() : fallbackCenter;
  const rRect = rightEl && rightEl.offsetWidth > 0 ? rightEl.getBoundingClientRect() : fallbackRight;

  const lLuma = perceptualLuma(sampleZoneRgb(lRect, baseBg, onAsyncImageReady));
  const cLuma = perceptualLuma(sampleZoneRgb(cRect, baseBg, onAsyncImageReady));
  const rLuma = perceptualLuma(sampleZoneRgb(rRect, baseBg, onAsyncImageReady));

  return {
    left: lumaToPillBg(lLuma, palette),
    center: lumaToPillBg(cLuma, palette),
    right: lumaToPillBg(rLuma, palette),
  };
}
