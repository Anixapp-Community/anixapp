/** Read the effective setting when the transition starts, not when the view mounts. */
export function uiMotionEnabled(): boolean {
  if (typeof document === 'undefined') return false;
  const flag = document.documentElement.dataset.uiMotion;
  return flag === undefined ? !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches : flag === '1';
}

export function uiDuration(ms: number): number {
  return uiMotionEnabled() ? ms : 0;
}
