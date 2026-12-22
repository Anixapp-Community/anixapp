import type { Action } from 'svelte/action';

const ATTRS = ['data-seg-tl', 'data-seg-tr', 'data-seg-br', 'data-seg-bl'] as const;

export type SegmentedGridOptions =
  | boolean
  | {
      active?: boolean;
      centerFew?: boolean;
    };

function normalizeOptions(opt: SegmentedGridOptions | undefined): {
  active: boolean;
  centerFew: boolean;
} {
  if (typeof opt === 'boolean') return { active: opt, centerFew: true };
  if (opt && typeof opt === 'object') {
    return {
      active: opt.active ?? true,
      centerFew: opt.centerFew ?? true,
    };
  }
  return { active: true, centerFew: true };
}

function toggleAttr(el: HTMLElement, attr: string, on: boolean) {
  if (on) {
    if (!el.hasAttribute(attr)) el.setAttribute(attr, '');
  } else if (el.hasAttribute(attr)) {
    el.removeAttribute(attr);
  }
}

function isSegmentedCard(el: HTMLElement): boolean {
  return (
    el.classList.contains('uiv2-anime-card--vertical') ||
    el.classList.contains('uiv2-anime-card-skeleton--vertical') ||
    el.classList.contains('uiv2-collection') ||
    el.classList.contains('uiv2-collection-skeleton') ||
    el.classList.contains('uiv2-comment') ||
    el.classList.contains('fluo-room-slot') ||
    el.classList.contains('fluo-skel') ||
    el.classList.contains('dl-v2-card-tile')
  );
}

function getGridCards(node: HTMLElement): HTMLElement[] {
  const result: HTMLElement[] = [];
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (!(child instanceof HTMLElement)) continue;
    if (isSegmentedCard(child)) {
      result.push(child);
    } else if (child.classList.contains('uiv2-collection-skeleton-wrap')) {
      for (let j = 0; j < child.children.length; j++) {
        const grand = child.children[j];
        if (grand instanceof HTMLElement && isSegmentedCard(grand)) {
          result.push(grand);
        }
      }
    }
  }
  return result;
}

function clearCentered(node: HTMLElement) {
  if (node.hasAttribute('data-seg-centered')) node.removeAttribute('data-seg-centered');
  if (node.style.getPropertyValue('--seg-center-cols')) node.style.removeProperty('--seg-center-cols');
  if (node.style.getPropertyValue('--seg-center-track')) node.style.removeProperty('--seg-center-track');
}

function clearGridCorners(node: HTMLElement) {
  clearCentered(node);
  const cards = getGridCards(node);
  for (let i = 0; i < cards.length; i++) {
    const child = cards[i];
    for (const attr of ATTRS) {
      if (child.hasAttribute(attr)) child.removeAttribute(attr);
    }
  }
}

/**
 * Помечает крайние углы 2D-сетки вертикальных карточек атрибутами
 * `data-seg-tl` / `data-seg-tr` / `data-seg-br` / `data-seg-bl`,
 * чтобы только внешние углы блока имели крупное скругление (20px),
 * а все внутренние оставались компактно-квадратными (6px).
 * При малом числе карточек (меньше одной строки на ПК) центрирует ряд,
 * сохраняя нормальную ширину карточки.
 */
export const segmentedGrid: Action<HTMLElement, SegmentedGridOptions | undefined> = (
  node,
  initialOpt,
) => {
  let { active, centerFew } = normalizeOptions(initialOpt);
  let rafId = 0;
  let ro: ResizeObserver | null = null;
  let mo: MutationObserver | null = null;

  function apply() {
    rafId = 0;
    if (!active) return;
    const style = getComputedStyle(node);
    if (style.display !== 'grid') {
      clearGridCorners(node);
      return;
    }

    const cards = getGridCards(node);
    const n = cards.length;
    if (n === 0) {
      clearCentered(node);
      return;
    }

    const gap = parseFloat(style.columnGap) || 3;
    const fixedColsRaw = parseInt(style.getPropertyValue('--grid-cols'), 10);
    const minTrack = parseFloat(style.getPropertyValue('--grid-card-min')) || 172;
    const width = node.clientWidth;
    const fullCols = Number.isFinite(fixedColsRaw) && fixedColsRaw > 0
      ? fixedColsRaw
      : width > 0
        ? Math.max(1, Math.floor((width + gap) / (minTrack + gap)))
        : 1;

    const isDesktopGrid =
      !document.documentElement.classList.contains('mobile-mode')
      && !document.documentElement.classList.contains('tv-mode');
    const shouldCenter = centerFew && isDesktopGrid && width > 0 && n < fullCols;

    let cols = fullCols;
    if (shouldCenter) {
      const trackW = (width - (fullCols - 1) * gap) / fullCols;
      node.setAttribute('data-seg-centered', '');
      node.style.setProperty('--seg-center-cols', String(n));
      node.style.setProperty('--seg-center-track', `${trackW.toFixed(2)}px`);
      cols = n;
    } else {
      clearCentered(node);
      const tracks = style.gridTemplateColumns.trim();
      if (tracks && tracks !== 'none') {
        cols = Math.max(1, tracks.split(/\s+/).length);
      }
    }

    for (let i = 0; i < n; i++) {
      const col = i % cols;
      const hasTop = i >= cols;
      const hasBottom = i + cols < n;
      const hasLeft = col > 0;
      const hasRight = col < cols - 1 && i + 1 < n;

      const el = cards[i];
      toggleAttr(el, 'data-seg-tl', !hasTop && !hasLeft);
      toggleAttr(el, 'data-seg-tr', !hasTop && !hasRight);
      toggleAttr(el, 'data-seg-br', !hasBottom && !hasRight);
      toggleAttr(el, 'data-seg-bl', !hasBottom && !hasLeft);
    }
  }

  function schedule() {
    if (!active || rafId) return;
    rafId = requestAnimationFrame(apply);
  }

  function attach() {
    if (!ro && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(node);
    }
    if (!mo && typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(schedule);
      mo.observe(node, { childList: true });
    }
    // Batch TV grid measurements with other mutations before the first paint.
    if (import.meta.env.VITE_TV_MODE !== '1') apply();
    schedule();
  }

  function detach() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    ro?.disconnect();
    ro = null;
    mo?.disconnect();
    mo = null;
    clearGridCorners(node);
  }

  if (active) attach();

  return {
    update(nextOpt) {
      const next = normalizeOptions(nextOpt);
      centerFew = next.centerFew;
      if (next.active === active) {
        if (active) schedule();
        return;
      }
      active = next.active;
      if (active) attach();
      else detach();
    },
    destroy() {
      detach();
    },
  };
};
