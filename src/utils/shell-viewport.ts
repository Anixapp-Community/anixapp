import { getCssZoom } from '../platform/tv';

/** Fixed menus use CSS pixels, while client rectangles include the TV viewport zoom. */
export function shellViewport() {
  const z = getCssZoom();
  const style = getComputedStyle(document.documentElement);
  const update = parseFloat(style.getPropertyValue('--update-bar-h')) || 0;
  const controller = parseFloat(style.getPropertyValue('--controller-bar-h')) || 0;
  const fullHeight = window.innerHeight / z;
  return { z, width: window.innerWidth / z, height: fullHeight - update - controller, fullHeight };
}

export function scaledRect(el: HTMLElement, z: number) {
  const r = el.getBoundingClientRect();
  if (z === 1) return r;
  return new DOMRect(r.left / z, r.top / z, r.width / z, r.height / z);
}
