import { getCssZoom, isTvMode } from './tv';

/** Узкое окно или телефон в альбомной ориентации. Не меняет компоновку страниц. */
export function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || isTvMode()) return false;
  const { innerWidth, innerHeight } = window;
  if (innerWidth <= 0) return false;
  if (innerWidth <= 640) return true;
  return innerHeight > 0 && innerHeight <= 540 &&
    (import.meta.env?.VITE_MOBILE_MODE === '1' || window.matchMedia('(pointer: coarse)').matches);
}

/** Только для хоста с отдельной компоновкой. В адаптивной оболочке даже на
 * Android поиском, фильтрами и вкладками управляет один общий TitleBar. */
export function isMobileMode(): boolean {
  return typeof document !== 'undefined' && !isTvMode() && document.documentElement.classList.contains('mobile-mode');
}

export function mobileUiZoom(): number {
  return getCssZoom();
}
