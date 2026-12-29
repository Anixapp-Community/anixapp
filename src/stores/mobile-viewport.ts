import { readable } from 'svelte/store';
import { isMobileViewport } from '../platform/mobile';

/** Use the same breakpoint as the shell. One resize listener for all mounted tabs. */
export const mobileViewport = readable(isMobileViewport(), set => {
  if (typeof window === 'undefined') return;
  const update = () => set(isMobileViewport());
  update();
  window.addEventListener('resize', update);
  return () => window.removeEventListener('resize', update);
});
