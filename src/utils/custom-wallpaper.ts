/**
 * Хранение пользовательской фоновой картинки в IndexedDB (без лимита 5 МБ localStorage)
 * и извлечение основного цвета через CIE Lab алгоритм из poster-colors.ts.
 */

import { extractPosterColors, type RgbColor } from './poster-colors';

const DB_NAME = 'anixapp-appearance';
const DB_VERSION = 1;
const STORE_NAME = 'wallpapers';
const BG_KEY = 'desktop-bg';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IDB'));
  });
}

function rgbToHex(c: RgbColor): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export async function saveCustomWallpaperBlob(blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, BG_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save wallpaper'));
  });
  db.close();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('anix:customWallpaperUpdated'));
  }
}

export async function loadCustomWallpaperBlob(): Promise<Blob | null> {
  try {
    const db = await openDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(BG_KEY);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => reject(req.error ?? new Error('Failed to load wallpaper'));
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

export async function clearCustomWallpaperBlob(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(BG_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear wallpaper'));
    });
    db.close();
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('anix:customWallpaperUpdated'));
  }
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

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Извлекает до `maxColors` различимых доминирующих цветов из Blob картинки (#rrggbb).
 * Первый цвет совпадает с основным цветом `extractPosterColors`.
 */
export async function extractWallpaperPaletteHexes(blob: Blob, maxColors = 6): Promise<string[]> {
  if (typeof URL === 'undefined' || typeof document === 'undefined') return [];
  const url = URL.createObjectURL(blob);
  try {
    const [primaryRes, img] = await Promise.all([
      extractPosterColors(url, 0.02),
      loadImg(url),
    ]);
    const out: string[] = [];
    if (primaryRes) {
      out.push(rgbToHex(primaryRes.rawPrimary));
      const secHex = rgbToHex(primaryRes.rawSecondary);
      if (secHex !== out[0]) out.push(secHex);
    }
    if (!img || !img.naturalWidth || !img.naturalHeight) return out.slice(0, maxColors);

    const w = 64;
    const h = Math.max(24, Math.round((img.naturalHeight / img.naturalWidth) * w));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return out.slice(0, maxColors);
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    const bins = 24;
    const weights = new Float64Array(bins);
    const sumR = new Float64Array(bins);
    const sumG = new Float64Array(bins);
    const sumB = new Float64Array(bins);

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const [hue, sat, val] = rgbToHsv(r, g, b);
      if (sat < 0.16 || val < 0.14) continue;
      const bin = Math.min(bins - 1, Math.floor((hue / 360) * bins));
      const weight = sat * (0.4 + 0.6 * val);
      weights[bin] += weight;
      sumR[bin] += r * weight;
      sumG[bin] += g * weight;
      sumB[bin] += b * weight;
    }

    const smooth = new Float64Array(bins);
    for (let i = 0; i < bins; i++) {
      smooth[i] = weights[i] + (weights[(i + bins - 1) % bins] + weights[(i + 1) % bins]) * 0.45;
    }

    const ranked = Array.from({ length: bins }, (_, i) => i)
      .filter((i) => weights[i] > 0)
      .sort((a, b) => smooth[b] - smooth[a]);

    const pickedBins: number[] = [];
    const binColorHex = (bin: number): string => {
      const neighbors = [(bin + bins - 1) % bins, bin, (bin + 1) % bins];
      let tw = 0;
      let tr = 0;
      let tg = 0;
      let tb = 0;
      for (const n of neighbors) {
        tw += weights[n];
        tr += sumR[n];
        tg += sumG[n];
        tb += sumB[n];
      }
      if (tw <= 0) return '';
      return rgbToHex({ r: tr / tw, g: tg / tw, b: tb / tw });
    };

    const hexToHueBin = (hex: string): number => {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      const [hue] = rgbToHsv(r, g, b);
      return Math.min(bins - 1, Math.floor((hue / 360) * bins));
    };

    for (const hHex of out) {
      pickedBins.push(hexToHueBin(hHex));
    }

    for (const bin of ranked) {
      if (out.length >= maxColors) break;
      const tooClose = pickedBins.some((p) => {
        const d = Math.abs(p - bin);
        return Math.min(d, bins - d) < 3;
      });
      if (tooClose) continue;
      const hex = binColorHex(bin);
      if (hex && !out.includes(hex)) {
        out.push(hex);
        pickedBins.push(bin);
      }
    }

    return out.slice(0, maxColors);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Извлекает основной доминирующий цвет из Blob картинки и возвращает его в виде #rrggbb.
 */
export async function extractWallpaperDominantHex(blob: Blob): Promise<string> {
  const palette = await extractWallpaperPaletteHexes(blob, 1);
  return palette[0] ?? '';
}
