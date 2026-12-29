/**
 * Изображения и чтение старых настроек: пресеты AnixPlayer (тип × нагрузка S/M/L).
 * Для видео см. VIDEO_MODELS и videoPreset ниже.
 *
 * APK: Mode A/B/C/A+/B+/C+ × Quality FAST(S)/BALANCED(M)/HIGH(L).
 * PC: те же цепочки на anime4k-webgpu (M/VL/UL — ближайшие к S/M/L).
 */

import type { Model } from '../../../upscale/types';
import type { AppSettings } from '../../../types/electron';
import { manualOverride } from '../../../upscale/policy';
import {
  encodeAnixPlayerMode,
  decodeAnixPlayerMode,
  isAnixPlayerMode,
  type AnixPlayerType,
} from '../../../utils/anime4k-modes';

export type Anime4kType = 'off' | AnixPlayerType;
export type Anime4kIntensity = 'easy' | 'optimal' | 'max';
/** Целевая высота буфера апскейла; auto = под размер окна. */
export type Anime4kTargetRes = 'auto' | '1080' | '1440' | '2160';

export interface Anime4kPreset {
  type: Anime4kType;
  intensity: Anime4kIntensity;
}

export interface Anime4kTypeOption {
  id: Anime4kType;
  label: string;
  hint: string;
  recommended?: boolean;
}

export interface Anime4kIntensityOption {
  id: Anime4kIntensity;
  label: string;
}

export interface Anime4kTargetResOption {
  id: Anime4kTargetRes;
  label: string;
  /** Целевая высота в пикселях; null = авто под контейнер */
  height: number | null;
}

export const ANIME4K_TYPES: Anime4kTypeOption[] = [
  { id: 'off', label: 'Выкл', hint: 'Без фильтра' },
  { id: 'sharp', label: 'Чёткость', hint: 'Restore' },
  { id: 'balance', label: 'Баланс', hint: 'Restore Soft', recommended: true },
  { id: 'clean', label: 'Очистка', hint: 'Denoise' },
  { id: 'sharpPlus', label: 'Чёткость+', hint: 'Двойной Restore' },
  { id: 'balancePlus', label: 'Баланс+', hint: 'Двойной Soft' },
  { id: 'cleanPlus', label: 'Очистка+', hint: 'Denoise + Restore' },
];

export const ANIME4K_INTENSITIES: Anime4kIntensityOption[] = [
  { id: 'easy', label: 'Легко' },       // S ≈ M в webgpu
  { id: 'optimal', label: 'Оптимально' }, // M ≈ VL
  { id: 'max', label: 'Максимум' },     // L ≈ UL
];

export const ANIME4K_TARGET_RES: Anime4kTargetResOption[] = [
  { id: 'auto', label: 'Авто', height: null },
  { id: '1080', label: '1080p', height: 1080 },
  { id: '1440', label: '2K', height: 1440 },
  { id: '2160', label: '4K', height: 2160 },
];

/** Подпись пункта в меню. */
export function anime4kTargetResMenuLabel(id: Anime4kTargetRes): string {
  if (id === 'auto') return 'Авто · под окно';
  return ANIME4K_TARGET_RES.find((t) => t.id === id)?.label ?? '1080p';
}

export const DEFAULT_ANIME4K_PRESET: Anime4kPreset = {
  type: 'off',
  intensity: 'optimal',
};

export const DEFAULT_ANIME4K_TARGET_RES: Anime4kTargetRes = '1080';

/** Legacy ModeA–CA → базовый тип (без учёта S/M/L). */
const LEGACY_MODE_TYPE: Record<number, AnixPlayerType> = {
  14: 'sharp',
  15: 'balance',
  16: 'clean',
  17: 'sharpPlus',
  18: 'balancePlus',
  19: 'cleanPlus',
};

export function mapAnime4kPreset(preset: Anime4kPreset): { enabled: boolean; mode: number } {
  if (preset.type === 'off') return { enabled: false, mode: encodeAnixPlayerMode('balance', 'optimal') };
  return {
    enabled: true,
    mode: encodeAnixPlayerMode(preset.type, preset.intensity),
  };
}

export function presetFromLegacy(upscaleEnabled: boolean, upscaleMode: number): Anime4kPreset {
  if (!upscaleEnabled) return { ...DEFAULT_ANIME4K_PRESET };

  const decoded = decodeAnixPlayerMode(upscaleMode);
  if (decoded) return decoded;

  const type = LEGACY_MODE_TYPE[upscaleMode];
  if (type) {
    return { type, intensity: 'optimal' };
  }

  return { type: 'balance', intensity: 'optimal' };
}

export function isAnime4kType(value: unknown): value is Anime4kType {
  return ANIME4K_TYPES.some((t) => t.id === value);
}

export function isAnime4kIntensity(value: unknown): value is Anime4kIntensity {
  return ANIME4K_INTENSITIES.some((t) => t.id === value);
}

export function isAnime4kTargetRes(value: unknown): value is Anime4kTargetRes {
  return ANIME4K_TARGET_RES.some((t) => t.id === value);
}

export function normalizeAnime4kTargetRes(value: unknown): Anime4kTargetRes {
  // Старый «8K» (4320) реально упирался в 4K-буфер — мигрируем.
  if (value === '4320' || value === 4320) return '2160';
  return isAnime4kTargetRes(value) ? value : DEFAULT_ANIME4K_TARGET_RES;
}

export function anime4kTargetHeight(target: Anime4kTargetRes): number | null {
  return ANIME4K_TARGET_RES.find((t) => t.id === target)?.height ?? null;
}

export function normalizeAnime4kPreset(
  raw: { upscaleType?: unknown; upscaleIntensity?: unknown; upscaleEnabled?: boolean; upscaleMode?: number },
): Anime4kPreset {
  if (isAnime4kType(raw.upscaleType)) {
    return {
      type: raw.upscaleType,
      intensity: isAnime4kIntensity(raw.upscaleIntensity) ? raw.upscaleIntensity : 'optimal',
    };
  }
  return presetFromLegacy(raw.upscaleEnabled === true, typeof raw.upscaleMode === 'number' ? raw.upscaleMode : 15);
}

// ── Телефон и планшет: только лёгкие режимы, разрешение обработки всегда 1080p ──────────────
// «+»-режимы, «Максимум» и 2K/4K на мобильном GPU греют устройство и роняют кадры.
export const MOBILE_ANIME4K_TYPES: Anime4kTypeOption[] = ANIME4K_TYPES.filter((t) =>
  t.id === 'off' || t.id === 'sharp' || t.id === 'balance' || t.id === 'clean',
);
export const MOBILE_ANIME4K_INTENSITIES: Anime4kIntensityOption[] = ANIME4K_INTENSITIES.filter((i) => i.id !== 'max');
export const MOBILE_ANIME4K_TARGET_RES: Anime4kTargetRes = '1080';

const MOBILE_TYPE_FALLBACK: Partial<Record<Anime4kType, Anime4kType>> = {
  sharpPlus: 'sharp',
  balancePlus: 'balance',
  cleanPlus: 'clean',
};

/** Сохранённый (например, с ПК) пресет → ближайший из доступных на телефоне. */
export function clampAnime4kPresetForMobile(preset: Anime4kPreset): Anime4kPreset {
  return {
    type: MOBILE_TYPE_FALLBACK[preset.type] ?? preset.type,
    intensity: preset.intensity === 'max' ? 'optimal' : preset.intensity,
  };
}

export { isAnixPlayerMode, decodeAnixPlayerMode };

// Видео хранит одну модель. Старые типы, матрица и значения по умолчанию выше
// остаются для изображений; код 0 занят старым фильтром DoG, а не «Выкл».
export const VIDEO_MODELS: readonly { id: Model; mode: number; label: string; hint: string }[] = [
  { id: 'off', mode: -1, label: 'Выкл', hint: 'Исходное видео' },
  { id: 'auto', mode: 200, label: 'Авто', hint: 'Под размер окна и нагрузку' },
  { id: 'lite', mode: 201, label: 'Лёгкий', hint: 'Чётче линии без увеличения' },
  { id: 's', mode: 202, label: 'Быстрый', hint: 'Меньше нагрузка на устройство' },
  { id: 'm', mode: 203, label: 'Стабильный', hint: 'Больше деталей' },
  { id: 'high', mode: 204, label: 'Высокий', hint: 'Максимальная детализация' },
];

const LEGACY_QUALITY: Record<Anime4kIntensity, Model> = { easy: 's', optimal: 'm', max: 'high' };

export function videoMode(model: Model): number {
  return VIDEO_MODELS.find((option) => option.id === model)?.mode ?? 200;
}

function legacyVideoModel(mode: number): Model | undefined {
  if (!Number.isInteger(mode)) return;
  const preset = decodeAnixPlayerMode(mode);
  if (preset) return LEGACY_QUALITY[preset.intensity];
  // До матрицы: одиночные фильтры (0–13), Mode A/B/C (14–16) и двойные (17–19).
  if (mode === 0 || mode === 1) return 'lite';
  if (mode === 2 || mode === 3 || mode === 8 || (mode >= 14 && mode <= 16)) return 'm';
  if (mode >= 4 && mode <= 19) return 'high';
}

export function modelForMode(mode: number): Model {
  return VIDEO_MODELS.find((option) => option.mode === mode)?.id ?? legacyVideoModel(mode) ?? 'auto';
}

export function videoPreset(raw: {
  upscaleEnabled?: boolean;
  upscaleType?: unknown;
  upscaleMode?: number;
  upscaleIntensity?: unknown;
}): Model {
  if (raw.upscaleEnabled === false) return 'off';
  const model = VIDEO_MODELS.find((option) => option.id === raw.upscaleType);
  if (model) return model.id;
  // В новом формате 'optimal' передаётся только для обратной совместимости.
  const mode = VIDEO_MODELS.find((option) => option.mode === raw.upscaleMode);
  if (mode) return mode.id;
  const legacy = raw.upscaleMode !== undefined ? legacyVideoModel(raw.upscaleMode) : undefined;
  if (isAnime4kIntensity(raw.upscaleIntensity) && (isAnime4kType(raw.upscaleType) || legacy || raw.upscaleEnabled)) {
    return LEGACY_QUALITY[raw.upscaleIntensity];
  }
  if (legacy) return legacy;
  if (isAnime4kType(raw.upscaleType)) return raw.upscaleType.endsWith('Plus') ? 'high' : 'm';
  // Не запускаем GPU на первом старте без явного выбора пользователя.
  return raw.upscaleEnabled === true ? 'auto' : 'off';
}

/** Новое видео по умолчанию подстраивается под окно; не меняем 1080p в лайтбоксе. */
export function normalizeVideoTargetRes(value: unknown): Anime4kTargetRes {
  const id = typeof value === 'number' ? String(value) : value;
  if (id === '4320') return '2160';
  return isAnime4kTargetRes(id) ? id : 'auto';
}

export interface VideoEnhancement {
  model: Model;
  target: Anime4kTargetRes;
  unlocked: boolean;
}

export function readEnhancement(raw: Partial<AppSettings> = {}): VideoEnhancement {
  const model = videoPreset(raw);
  return {
    model,
    target: normalizeVideoTargetRes(raw.upscaleTargetRes),
    unlocked: manualOverride(model, raw.upscaleUnlocked),
  };
}

export function enhancementSettings({ model, target, unlocked }: VideoEnhancement) {
  return {
    upscaleEnabled: model !== 'off',
    upscaleMode: videoMode(model),
    upscaleType: model,
    upscaleIntensity: 'optimal',
    upscaleTargetRes: target,
    upscaleUnlocked: manualOverride(model, unlocked),
  };
}
