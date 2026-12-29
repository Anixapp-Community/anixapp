import { get, writable } from 'svelte/store';
import { showInspector } from '../utils/ukv3-inspector';

export type UiAppearance = {
  motion: boolean;
  opacity: number;
  blur: number;
  radius: number;
};

const storageKey = 'anixapp.ui.appearance';
export const defaultAppearance = (lightweight: boolean): UiAppearance => ({
  motion: !lightweight, opacity: 100, blur: lightweight ? 0 : 8, radius: 1,
});

function clampRadius(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 2) return fallback;
  return Math.max(0.55, Math.round(value * 100) / 100);
}

export function readAppearance(raw: string | null, defaults: UiAppearance): UiAppearance {
  if (!raw) return defaults;
  try {
    const { motion, opacity, blur, liquid, radius } = JSON.parse(raw);
    const nextBlur = Number.isInteger(blur) && blur >= 0 && blur <= 24
      ? blur
      : [0, 1, 2, 3].includes(liquid)
        ? liquid * 8
        : defaults.blur;
    return {
      motion: typeof motion === 'boolean' ? motion : defaults.motion,
      opacity: Number.isInteger(opacity) && opacity >= 60 && opacity <= 100 ? opacity : defaults.opacity,
      blur: nextBlur,
      radius: clampRadius(radius, defaults.radius),
    };
  } catch {
    return defaults;
  }
}

export function effectiveAppearance(value: UiAppearance, profile: { tv: boolean; weak: boolean; reduced: boolean }): UiAppearance {
  return {
    ...value,
    motion: value.motion && !profile.tv && !profile.reduced && !profile.weak,
    blur: profile.tv ? 0 : value.blur,
  };
}

export function isInspectorShortcut(event: KeyboardEvent): boolean {
  return event.code === 'Semicolon' && event.ctrlKey && event.shiftKey &&
    !event.altKey && !event.metaKey && !event.repeat;
}

let defaults = defaultAppearance(false);
export const uiAppearance = writable(defaults);
export const ukv3Inspector = writable(false);
export const motionRestricted = writable(false);

export function resetAppearance() {
  uiAppearance.set({ ...defaults });
}

/** Install once per renderer, including the detached player and notification window. */
export function installUiAppearance(tv: boolean) {
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const weak = (memory ?? Infinity) <= 2 || (navigator.hardwareConcurrency || Infinity) <= 2;
  defaults = defaultAppearance(tv || weak);
  let saved: string | null = null;
  try { saved = localStorage.getItem(storageKey); } catch { /* Storage may be disabled in WebViews. */ }
  uiAppearance.set(readAppearance(saved, defaults));

  function apply(value: UiAppearance) {
    const effective = effectiveAppearance(value, { tv, weak, reduced: reduced.matches });
    motionRestricted.set(tv || weak || reduced.matches);
    root.dataset.uiMotion = effective.motion ? '1' : '0';
    root.dataset.uiBlur = effective.blur > 0 ? '1' : '0';
    root.dataset.uiOpaque = effective.opacity === 100 ? '1' : '0';
    root.style.setProperty('--ui-radius-scale', String(effective.radius));
    root.style.setProperty('--ui-blur', `${effective.blur}px`);
    root.style.setProperty('--ui-surface-opacity', `${effective.opacity}%`);
  }

  const onMotionChange = () => apply(get(uiAppearance));
  let local = false;
  const unsubscribe = uiAppearance.subscribe(value => {
    apply(value);
    if (!local) return;
    try { localStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* Keep live settings in memory. */ }
  });
  local = true;
  function sync(event: StorageEvent) {
    if (event.key !== storageKey && event.key !== null) return;
    local = false;
    uiAppearance.set(readAppearance(event.newValue, defaults));
    local = true;
  }

  const viewport = window.visualViewport;
  function resize() {
    if (tv) return;
    root.style.setProperty('--ui-viewport-height', `${viewport?.height ?? window.innerHeight}px`);
    root.style.setProperty('--ui-viewport-top', `${viewport?.offsetTop ?? 0}px`);
  }
  resize();
  function onKey(event: KeyboardEvent) {
    if (!isInspectorShortcut(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    ukv3Inspector.update(on => !on);
  }
  function onTouch(event: PointerEvent) {
    if (event.pointerType !== 'touch' || !event.isPrimary || root.dataset.uiMotion !== '1') return;
    if (!(event.target instanceof Element) || !/Android/i.test(navigator.userAgent)) return;
    const trigger = event.target.closest('button, [role="switch"], [role="tab"], [data-ukv3="UiCheckbox"]');
    if (trigger && !trigger.matches(':disabled,[aria-disabled="true"],.ui-checkbox--disabled')) navigator.vibrate?.(8);
  }
  let hide: (() => void) | undefined;
  const stopDebug = ukv3Inspector.subscribe(enabled => {
    hide?.();
    hide = enabled ? showInspector() : undefined;
  });
  reduced.addEventListener('change', onMotionChange);
  window.addEventListener('storage', sync);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerup', onTouch, { capture: true, passive: true });
  window.addEventListener('resize', resize);
  viewport?.addEventListener('resize', resize);
  viewport?.addEventListener('scroll', resize);
  return () => {
    unsubscribe();
    stopDebug();
    hide?.();
    reduced.removeEventListener('change', onMotionChange);
    window.removeEventListener('storage', sync);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerup', onTouch, true);
    window.removeEventListener('resize', resize);
    viewport?.removeEventListener('resize', resize);
    viewport?.removeEventListener('scroll', resize);
  };
}
