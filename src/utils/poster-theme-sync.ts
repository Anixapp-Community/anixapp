/**
 * Плавная адаптация CSS-переменных темы всего приложения под один основной цвет
 * обложки открытой страницы релиза в разных оттенках:
 * — на тёмной теме строго около-тёмные оттенки,
 * — на светлой теме строго около-светлые оттенки,
 * — при уходе со страницы релиза цвета плавно возвращаются к теме пользователя.
 */

import { BUILT_IN_THEMES, getActiveThemeId, getThemeById, type ThemeVars } from '../services/themes';
import { getThemePaletteColor, setThemePaletteColor } from '../prefs';
import { isMobileMode } from '../platform/mobile';
import { isTvMode } from '../platform/tv';
import {
  labToRgb,
  parseCssColorToRgb,
  rgbToLab,
  type PosterThemeColors,
  type RgbColor,
} from './poster-colors';

const THEME_VAR_KEYS = [
  ['--color-bg', 'colorBg'],
  ['--color-surface', 'colorSurface'],
  ['--color-surface-hover', 'colorSurfaceHover'],
  ['--color-border', 'colorBorder'],
  ['--color-text', 'colorText'],
  ['--color-text-muted', 'colorTextMuted'],
  ['--color-accent', 'colorAccent'],
  ['--color-accent-hover', 'colorAccentHover'],
] as const;

type AnimatedVarName = (typeof THEME_VAR_KEYS)[number][0];
type AnimatedColorMap = Record<AnimatedVarName, RgbColor>;

let rafId: number | null = null;
let mode: 'idle' | 'dynamic' | 'restoring' = 'idle';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function rgbToCss(c: RgbColor): string {
  return `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;
}

function mixRgb(a: RgbColor, b: RgbColor, t: number): RgbColor {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function rgbToHex(c: RgbColor): string {
  const h = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

function getRawBaseThemeVars(): ThemeVars {
  const id = getActiveThemeId();
  let theme = getThemeById(id) ?? BUILT_IN_THEMES[0];
  if (theme.id === 'auto') {
    const prefersLight =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches;
    theme = BUILT_IN_THEMES.find((t) => t.id === (prefersLight ? 'light' : 'dark')) ?? BUILT_IN_THEMES[1];
  }
  return theme.vars;
}

/**
 * Строит монохромную ThemeVars из одного цвета (hex) под полярность базовой темы
 * (около-тёмные оттенки на тёмной/AMOLED теме, около-светлые на светлой).
 */
export function buildMonochromaticThemeVars(hexColor: string, baseVars: ThemeVars): ThemeVars {
  if (!hexColor) return baseVars;
  const rawRgb = parseCssColorToRgb(hexColor);
  const baseMap = varsToColorMap(baseVars);
  const adapted = buildAdaptiveColorMapFromRgb(rawRgb, baseMap);
  return {
    ...baseVars,
    colorBg: rgbToHex(adapted['--color-bg']),
    colorSurface: rgbToHex(adapted['--color-surface']),
    colorSurfaceHover: rgbToHex(adapted['--color-surface-hover']),
    colorBorder: rgbToHex(adapted['--color-border']),
    colorText: rgbToHex(adapted['--color-text']),
    colorTextMuted: rgbToHex(adapted['--color-text-muted']),
    colorAccent: rgbToHex(adapted['--color-accent']),
    colorAccentHover: rgbToHex(adapted['--color-accent-hover']),
  };
}

function isAmoledThemeActive(): boolean {
  return getActiveThemeId() === 'amoled';
}

function getEffectiveBaselineThemeVars(): ThemeVars {
  const raw = getRawBaseThemeVars();
  if (isAmoledThemeActive()) return raw;
  const palette = getThemePaletteColor();
  return palette ? buildMonochromaticThemeVars(palette, raw) : raw;
}

function varsToColorMap(vars: ThemeVars): AnimatedColorMap {
  return {
    '--color-bg': parseCssColorToRgb(vars.colorBg, { r: 13, g: 13, b: 13 }),
    '--color-surface': parseCssColorToRgb(vars.colorSurface, { r: 26, g: 26, b: 26 }),
    '--color-surface-hover': parseCssColorToRgb(vars.colorSurfaceHover, { r: 18, g: 18, b: 18 }),
    '--color-border': parseCssColorToRgb(vars.colorBorder, { r: 33, g: 33, b: 33 }),
    '--color-text': parseCssColorToRgb(vars.colorText, { r: 194, g: 194, b: 194 }),
    '--color-text-muted': parseCssColorToRgb(vars.colorTextMuted, { r: 143, g: 143, b: 143 }),
    '--color-accent': parseCssColorToRgb(vars.colorAccent, { r: 227, g: 84, b: 84 }),
    '--color-accent-hover': parseCssColorToRgb(vars.colorAccentHover, { r: 236, g: 126, b: 126 }),
  };
}

function readCurrentColorMap(fallback: AnimatedColorMap): AnimatedColorMap {
  if (typeof window === 'undefined') return fallback;
  const cs = getComputedStyle(document.documentElement);
  const out = { ...fallback };
  for (const [cssVar] of THEME_VAR_KEYS) {
    const raw = cs.getPropertyValue(cssVar);
    if (raw) out[cssVar] = parseCssColorToRgb(raw, fallback[cssVar]);
  }
  return out;
}

/**
 * Строит оттенок одного и того же основного цвета (hue) с заданной светлотой L и хромой C в CIE Lab.
 */
function shadeOfPrimary(hueUnitA: number, hueUnitB: number, targetL: number, targetChroma: number): RgbColor {
  return labToRgb(targetL, hueUnitA * targetChroma, hueUnitB * targetChroma);
}

/**
 * Единая монохромная палитра из одного основного цвета в разных оттенках:
 * — тёмная тема: только около-тёмные оттенки,
 * — светлая тема: только около-светлые оттенки.
 */
function buildAdaptiveColorMapFromRgb(rawPrimary: RgbColor, base: AnimatedColorMap): AnimatedColorMap {
  const [baseBgL] = rgbToLab(base['--color-bg'].r, base['--color-bg'].g, base['--color-bg'].b);
  const [baseSurfaceL] = rgbToLab(base['--color-surface'].r, base['--color-surface'].g, base['--color-surface'].b);
  const [baseHoverL] = rgbToLab(base['--color-surface-hover'].r, base['--color-surface-hover'].g, base['--color-surface-hover'].b);
  const [baseBorderL] = rgbToLab(base['--color-border'].r, base['--color-border'].g, base['--color-border'].b);
  const isDark = baseBgL < 50;

  // Извлекаем чистое направление оттенка (unit vector в плоскости a,b CIE Lab) из ОДНОГО основного цвета
  const [, rawA, rawB] = rgbToLab(rawPrimary.r, rawPrimary.g, rawPrimary.b);
  const rawChroma = Math.hypot(rawA, rawB);
  const hasHue = rawChroma >= 8;
  const unitA = hasHue ? rawA / rawChroma : 0;
  const unitB = hasHue ? rawB / rawChroma : 0;
  // Мягкий коэффициент для поверхностей, чтобы серые/тёмные элементы не казались мутными
  const surfaceSat = hasHue ? clamp(rawChroma / 42, 0.35, 1) : 0;
  // Акценты всегда остаются яркими и чистыми (а для ч/б/серых цветов сохраняем яркий акцент темы)
  const accentChroma = clamp(rawChroma * 1.15, 52, 68);
  const accentHoverChroma = clamp(rawChroma * 1.2, 56, 72);

  const [baseTextL] = rgbToLab(base['--color-text'].r, base['--color-text'].g, base['--color-text'].b);
  const [baseMutedL] = rgbToLab(base['--color-text-muted'].r, base['--color-text-muted'].g, base['--color-text-muted'].b);

  if (isDark) {
    const isAmoled = baseBgL < 2.5;
    const bgL = isAmoled ? clamp(baseBgL + 1.0, 0, 2.5) : clamp(baseBgL + 0.8, 3.5, 7.5);
    const surfaceL = isAmoled ? clamp(baseSurfaceL + 1.8, 3, 6.5) : clamp(baseSurfaceL + 1.0, 8, 13.5);
    const hoverL = isAmoled ? clamp(baseHoverL + 1.5, 4, 7.5) : clamp(baseHoverL + 0.8, 6, 10.5);
    const borderL = clamp(baseBorderL + 1.5, 12, 19);
    const textL = clamp(baseTextL, 80, isAmoled ? 96 : 90);
    const mutedL = clamp(baseMutedL, 58, 66);

    return {
      '--color-bg': hasHue ? shadeOfPrimary(unitA, unitB, bgL, (isAmoled ? 2.5 : 4.2) * surfaceSat) : base['--color-bg'],
      '--color-surface': hasHue ? shadeOfPrimary(unitA, unitB, surfaceL, (isAmoled ? 4.5 : 6.8) * surfaceSat) : base['--color-surface'],
      '--color-surface-hover': hasHue ? shadeOfPrimary(unitA, unitB, hoverL, (isAmoled ? 3.5 : 5.5) * surfaceSat) : base['--color-surface-hover'],
      '--color-border': hasHue ? shadeOfPrimary(unitA, unitB, borderL, 8.0 * surfaceSat) : base['--color-border'],
      '--color-text': hasHue ? shadeOfPrimary(unitA, unitB, textL, (isAmoled ? 4.5 : 6.0) * surfaceSat) : base['--color-text'],
      '--color-text-muted': hasHue ? shadeOfPrimary(unitA, unitB, mutedL, (isAmoled ? 7.0 : 9.0) * surfaceSat) : base['--color-text-muted'],
      '--color-accent': hasHue ? shadeOfPrimary(unitA, unitB, 61, accentChroma) : base['--color-accent'],
      '--color-accent-hover': hasHue ? shadeOfPrimary(unitA, unitB, 68, accentHoverChroma) : base['--color-accent-hover'],
    };
  }

  // Светлая тема: лёгкий чистый оттенок на поверхностях и тексте/иконках, акцент сочный и контрастный
  const bgL = clamp(baseBgL - 0.8, 95, 98.5);
  const surfaceL = clamp(baseSurfaceL - 1.0, 91, 96);
  const hoverL = clamp(baseHoverL - 0.8, 94, 99);
  const borderL = clamp(baseBorderL - 1.5, 82, 88);
  const textL = clamp(baseTextL, 20, 28);
  const mutedL = clamp(baseMutedL, 46, 55);

  return {
    '--color-bg': hasHue ? shadeOfPrimary(unitA, unitB, bgL, 3.0 * surfaceSat) : base['--color-bg'],
    '--color-surface': hasHue ? shadeOfPrimary(unitA, unitB, surfaceL, 5.0 * surfaceSat) : base['--color-surface'],
    '--color-surface-hover': hasHue ? shadeOfPrimary(unitA, unitB, hoverL, 3.8 * surfaceSat) : base['--color-surface-hover'],
    '--color-border': hasHue ? shadeOfPrimary(unitA, unitB, borderL, 6.8 * surfaceSat) : base['--color-border'],
    '--color-text': hasHue ? shadeOfPrimary(unitA, unitB, textL, 7.5 * surfaceSat) : base['--color-text'],
    '--color-text-muted': hasHue ? shadeOfPrimary(unitA, unitB, mutedL, 9.5 * surfaceSat) : base['--color-text-muted'],
    '--color-accent': hasHue ? shadeOfPrimary(unitA, unitB, 49, accentChroma) : base['--color-accent'],
    '--color-accent-hover': hasHue ? shadeOfPrimary(unitA, unitB, 43, accentHoverChroma) : base['--color-accent-hover'],
  };
}

function applyColorMapImmediate(map: AnimatedColorMap) {
  const root = document.documentElement;
  for (const [cssVar] of THEME_VAR_KEYS) {
    root.style.setProperty(cssVar, rgbToCss(map[cssVar]));
  }
}

function cancelAnimation() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function animateToColorMap(target: AnimatedColorMap, durationMs: number, onDone?: () => void) {
  cancelAnimation();
  if (typeof window === 'undefined') return;

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // На ТВ применяем цвета сразу за 1 кадр: 60fps-анимация 8 root CSS-переменных вызывает 36 полных перерасчётов стилей DOM.
  if (reduced || isTvMode() || durationMs <= 0) {
    applyColorMapImmediate(target);
    onDone?.();
    return;
  }

  const start = readCurrentColorMap(target);
  const startedAt = performance.now();

  const step = (now: number) => {
    const rawT = Math.min(1, (now - startedAt) / durationMs);
    // Плавный easeInOutCubic — мягкий старт и мягкая остановка в обе стороны
    const t = rawT < 0.5
      ? 4 * rawT * rawT * rawT
      : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
    const root = document.documentElement;
    for (const [cssVar] of THEME_VAR_KEYS) {
      const c = mixRgb(start[cssVar], target[cssVar], t);
      root.style.setProperty(cssVar, rgbToCss(c));
    }
    if (rawT < 1) {
      rafId = requestAnimationFrame(step);
    } else {
      rafId = null;
      onDone?.();
    }
  };

  rafId = requestAnimationFrame(step);
}

/**
 * Плавно перекрашивает весь дизайн в оттенки одного основного цвета открытого релиза.
 */
export function applyReleaseDynamicTheme(colors: PosterThemeColors): void {
  if (typeof window === 'undefined' || isMobileMode()) return;
  if (isAmoledThemeActive()) {
    clearReleaseDynamicTheme(true);
    return;
  }
  const baseline = varsToColorMap(getRawBaseThemeVars());
  const target = buildAdaptiveColorMapFromRgb(colors.rawPrimary, baseline);
  mode = 'dynamic';
  animateToColorMap(target, 600);
}

/**
 * Сохраняет выбранный пользователем цвет палитры и плавно применяет его к теме.
 */
export function applyUserPaletteColor(hexColor: string, immediate = false): string {
  if (isAmoledThemeActive()) {
    return getThemePaletteColor();
  }
  const saved = setThemePaletteColor(hexColor);
  if (typeof window === 'undefined' || isMobileMode()) return saved;
  const raw = getRawBaseThemeVars();
  const targetVars = saved ? buildMonochromaticThemeVars(saved, raw) : raw;
  const targetMap = varsToColorMap(targetVars);
  mode = 'idle';

  const commitExact = () => {
    const root = document.documentElement;
    for (const [cssVar, key] of THEME_VAR_KEYS) {
      root.style.setProperty(cssVar, targetVars[key]);
    }
  };

  if (immediate) {
    cancelAnimation();
    commitExact();
    return saved;
  }

  animateToColorMap(targetMap, 420, commitExact);
  return saved;
}

/**
 * Плавно возвращает цвета всего дизайна обратно к выбранной теме пользователя.
 */
export function clearReleaseDynamicTheme(immediate = false): void {
  if (typeof window === 'undefined' || isMobileMode()) return;
  if (mode === 'idle') return;
  if (!immediate && mode === 'restoring') return;

  const baselineVars = getEffectiveBaselineThemeVars();
  const baselineMap = varsToColorMap(baselineVars);

  const restoreExactBaseline = () => {
    mode = 'idle';
    const root = document.documentElement;
    for (const [cssVar, key] of THEME_VAR_KEYS) {
      root.style.setProperty(cssVar, baselineVars[key]);
    }
  };

  if (immediate) {
    cancelAnimation();
    restoreExactBaseline();
    return;
  }

  mode = 'restoring';
  animateToColorMap(baselineMap, 600, restoreExactBaseline);
}

/**
 * Отменяет активную анимацию, если пользователь вручную переключил тему в настройках.
 */
export function cancelReleaseDynamicThemeAnimation(): void {
  cancelAnimation();
  mode = 'idle';
}
