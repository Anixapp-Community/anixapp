/** Общее поведение шторок (.uiv2-menu-sheet): высота по текущему уровню и закрытие потягиванием вниз. */

const DRAG_CLOSE_PX = 90;

/** Отмечает на target, есть ли содержимое выше и ниже видимой части viewport. */
function markEdges(viewport: HTMLElement, target: HTMLElement) {
  target.toggleAttribute('data-more-above', viewport.scrollTop > 0);
  target.toggleAttribute('data-more-below', viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1);
}

/** Для обычного прокручиваемого списка: те же отметки на нём самом (стили решают, что показать у края). */
export function scrollEdges(node: HTMLElement) {
  const update = () => markEdges(node, node);
  update();
  const ro = new ResizeObserver(update);
  ro.observe(node);
  for (const child of node.children) ro.observe(child);
  node.addEventListener('scroll', update, { passive: true });
  return {
    destroy() {
      ro.disconnect();
      node.removeEventListener('scroll', update);
    },
  };
}

/**
 * На viewport уровня: сообщает высоту содержимого, показывает выбранный пункт и отмечает на теле шторки,
 * есть ли что-то выше и ниже видимой части (там появляются разделители). Первый ребёнок node — содержимое.
 */
export function sheetPage(node: HTMLElement, onHeight: (height: number) => void) {
  const inner = node.firstElementChild as HTMLElement;
  const body = node.closest<HTMLElement>('.uiv2-menu-sheet__body');
  const updateEdges = () => {
    if (body) markEdges(node, body);
  };
  const measure = () => {
    onHeight(inner.offsetHeight);
    updateEdges();
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(inner);
  // Сам viewport меняется вместе с высотой шторки: только края, иначе уходящий уровень вернул бы свою высоту
  const edges = new ResizeObserver(updateEdges);
  edges.observe(node);
  node.addEventListener('scroll', updateEdges, { passive: true });
  const frame = requestAnimationFrame(() => {
    const checked = node.querySelector<HTMLElement>('.uiv2-popup-menu__item--checked');
    if (checked) {
      node.scrollTop += checked.getBoundingClientRect().top - node.getBoundingClientRect().top - node.clientHeight / 2;
    }
  });
  return {
    destroy() {
      ro.disconnect();
      edges.disconnect();
      cancelAnimationFrame(frame);
      node.removeEventListener('scroll', updateEdges);
    },
  };
}

interface SheetDragParams {
  panel: () => HTMLElement | null;
  onClose: () => void;
}

/** Вешается на шторку (.uiv2-menu-sheet__panel): тянется вниз за шапку или за любые пункты/кнопки (когда список наверху). */
export function sheetDrag(node: HTMLElement, params: SheetDragParams) {
  let current = params;
  let pointerId: number | null = null;
  let touchActive = false;
  let startX = 0;
  let startY = 0;
  let lastY = 0;
  let lastTs = 0;
  let vy = 0;
  let dragging = false;
  let suppressClickUntil = 0;

  function isScrollableAtTop(target: Element | null): boolean {
    const vp = target?.closest<HTMLElement>('.uiv2-menu-sheet__viewport');
    return !vp || vp.scrollTop <= 1;
  }

  function isIgnoredTarget(target: Element | null): boolean {
    return !!target?.closest('input, textarea, select, [type="range"], [data-no-sheet-drag]');
  }

  function beginDrag(clientY: number, panel: HTMLElement) {
    dragging = true;
    startY = clientY;
    lastY = clientY;
    lastTs = performance.now();
    vy = 0;
    panel.style.transition = 'none';
  }

  function updateDrag(clientY: number, panel: HTMLElement) {
    const now = performance.now();
    const dt = Math.max(1, now - lastTs);
    vy = vy * 0.6 + ((clientY - lastY) / dt) * 0.4;
    lastY = clientY;
    lastTs = now;
    panel.style.transform = `translateY(${Math.max(0, clientY - startY)}px)`;
  }

  function finishDrag(clientY: number) {
    dragging = false;
    suppressClickUntil = performance.now() + 280;
    const panel = current.panel();
    if (!panel) return;
    const distance = Math.max(0, clientY - startY);
    panel.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
    if (distance > DRAG_CLOSE_PX || (distance > 32 && vy > 0.45)) {
      current.onClose();
    } else {
      panel.style.transform = '';
    }
  }

  // Touch-обработчики для Android WebView (не перехватываются нативным pan-y / pointercancel на кнопках)
  function onTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1) return;
    const target = e.target as Element | null;
    if (isIgnoredTarget(target)) return;
    const t = e.touches[0];
    touchActive = true;
    dragging = false;
    startX = t.clientX;
    startY = t.clientY;
    lastY = t.clientY;
    lastTs = performance.now();
    vy = 0;
  }

  function onTouchMove(e: TouchEvent) {
    if (!touchActive || e.touches.length !== 1) return;
    const panel = current.panel();
    if (!panel) return;
    const t = e.touches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;

    if (!dragging) {
      if (Math.hypot(dx, dy) < 7) return;
      if (dy <= 0 || dy < Math.abs(dx) || !isScrollableAtTop(e.target as Element | null)) {
        touchActive = false;
        return;
      }
      beginDrag(t.clientY, panel);
    }

    e.preventDefault();
    updateDrag(t.clientY, panel);
  }

  function onTouchEnd(e: TouchEvent) {
    if (!touchActive) return;
    touchActive = false;
    if (!dragging) return;
    const t = e.changedTouches[0];
    finishDrag(t ? t.clientY : lastY);
  }

  // Pointer-обработчики для мыши на ПК/планшете
  function onDown(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    const target = e.target as Element | null;
    if (isIgnoredTarget(target)) return;
    if (!current.panel()) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    lastY = e.clientY;
    lastTs = performance.now();
    vy = 0;
    dragging = false;
  }

  function onMove(e: PointerEvent) {
    if (pointerId == null || e.pointerId !== pointerId) return;
    const panel = current.panel();
    if (!panel) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!dragging) {
      if (Math.hypot(dx, dy) < 8) return;
      if (dy <= 0 || dy < Math.abs(dx) || !isScrollableAtTop(e.target as Element | null)) {
        pointerId = null;
        return;
      }
      beginDrag(e.clientY, panel);
      try {
        node.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }

    updateDrag(e.clientY, panel);
  }

  function onUp(e: PointerEvent) {
    if (pointerId == null || e.pointerId !== pointerId) return;
    pointerId = null;
    if (!dragging) return;
    try {
      node.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    finishDrag(e.clientY);
  }

  function onClickCapture(e: MouseEvent) {
    if (performance.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  node.addEventListener('touchstart', onTouchStart, { passive: true });
  node.addEventListener('touchmove', onTouchMove, { passive: false });
  node.addEventListener('touchend', onTouchEnd, { passive: true });
  node.addEventListener('touchcancel', onTouchEnd, { passive: true });
  node.addEventListener('pointerdown', onDown);
  node.addEventListener('pointermove', onMove);
  node.addEventListener('pointerup', onUp);
  node.addEventListener('pointercancel', onUp);
  node.addEventListener('click', onClickCapture, true);
  return {
    update(next: SheetDragParams) {
      current = next;
    },
    destroy() {
      node.removeEventListener('touchstart', onTouchStart);
      node.removeEventListener('touchmove', onTouchMove);
      node.removeEventListener('touchend', onTouchEnd);
      node.removeEventListener('touchcancel', onTouchEnd);
      node.removeEventListener('pointerdown', onDown);
      node.removeEventListener('pointermove', onMove);
      node.removeEventListener('pointerup', onUp);
      node.removeEventListener('pointercancel', onUp);
      node.removeEventListener('click', onClickCapture, true);
    },
  };
}
