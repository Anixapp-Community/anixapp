import { fly, scale, type TransitionConfig } from 'svelte/transition';
import { cubicOut } from 'svelte/easing';
import { isMobileMode } from '../platform/mobile';

/**
 * Единая анимация выдвижных панелей справа на ПК (как Профиль / Уведомления / Комментарии).
 * На мобильной версии оставляет привычный scale/sheet-переход.
 */
export function rightDrawerOrScale(node: Element): TransitionConfig {
  const isTv = typeof document !== 'undefined' && document.documentElement.classList.contains('tv-mode');
  if (isMobileMode() || isTv) {
    return scale(node, { duration: 200, start: 0.95, opacity: 0, easing: cubicOut });
  }
  return fly(node, { x: '100%', duration: 260, easing: cubicOut, opacity: 1 });
}

export function rightDrawerOrSheet(node: Element): TransitionConfig {
  const isTv = typeof document !== 'undefined' && document.documentElement.classList.contains('tv-mode');
  if (isMobileMode()) {
    return fly(node, { y: '100%', duration: 280, easing: cubicOut, opacity: 1 });
  }
  if (isTv) {
    return fly(node, { y: 16, duration: 200, easing: cubicOut });
  }
  return fly(node, { x: '100%', duration: 260, easing: cubicOut, opacity: 1 });
}
