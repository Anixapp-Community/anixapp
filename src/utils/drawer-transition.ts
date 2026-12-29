import { fly, scale, type TransitionConfig } from 'svelte/transition';
import { cubicOut } from 'svelte/easing';
import { isMobileViewport } from '../platform/mobile';
import { uiMotionEnabled } from './ui-motion';

/**
 * Единая анимация выдвижных панелей справа на ПК (как Профиль / Уведомления / Комментарии).
 * На мобильной версии оставляет привычный scale/sheet-переход.
 */
export function rightDrawerOrScale(node: Element): TransitionConfig {
  if (!uiMotionEnabled()) return { duration: 0 };
  if (isMobileViewport()) {
    return scale(node, { duration: 200, start: 0.95, opacity: 0, easing: cubicOut });
  }
  return fly(node, { x: '100%', duration: 260, easing: cubicOut, opacity: 1 });
}

export function rightDrawerOrSheet(node: Element): TransitionConfig {
  if (!uiMotionEnabled()) return { duration: 0 };
  if (isMobileViewport()) {
    return fly(node, { y: '100%', duration: 280, easing: cubicOut, opacity: 1 });
  }
  return fly(node, { x: '100%', duration: 260, easing: cubicOut, opacity: 1 });
}
