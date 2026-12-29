import type { Snippet } from 'svelte';

export type DialogProps = {
  open: boolean;
  title: string;
  class?: string;
  children: Snippet;
  actions?: Snippet;
  onClose: () => void;
};

/** За inert, Tab, Escape и возврат фокуса отвечает нативный top layer. */
export function showDialog(dialog: HTMLDialogElement) {
  dialog.showModal();
  const events = new AbortController();
  const { signal } = events;

  // WebView без closedby="any": не закрываем окно после перетаскивания текста за его край.
  if (!Reflect.has(dialog, 'closedBy')) {
    let pressedOutside: number | undefined;
    function outside(e: PointerEvent) {
      if (e.target !== dialog) return false;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
    }
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = e.isPrimary && e.button === 0 && outside(e) ? e.pointerId : undefined;
    }, { signal });
    dialog.addEventListener('pointerup', (e) => {
      if (e.pointerId === pressedOutside && outside(e)) dialog.close();
      pressedOutside = undefined;
    }, { signal });
    dialog.addEventListener('pointercancel', () => { pressedOutside = undefined; }, { signal });
  }
  return () => {
    events.abort();
    if (dialog.open) dialog.close();
  };
}

export function swipeToDismiss(edge: string, dx: number, dy: number): boolean {
  const threshold = 56;
  if (edge === 'down') return dy >= threshold && dy > Math.abs(dx);
  if (edge === 'left') return -dx >= threshold && -dx > Math.abs(dy);
  if (edge === 'right') return dx >= threshold && dx > Math.abs(dy);
  return false;
}

/** Жест работает только за заголовок; список и кнопки не теряют прокрутку и нажатие. */
export function swipeHeader(header: HTMLElement) {
  const events = new AbortController();
  const { signal } = events;
  let start: PointerEvent | undefined;
  header.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || e.pointerType === 'mouse') return;
    if (e.target instanceof Element && e.target.closest('button')) return;
    start = e;
    header.setPointerCapture(e.pointerId);
  }, { signal });
  header.addEventListener('pointerup', (e) => {
    if (!start || e.pointerId !== start.pointerId) return;
    const edge = getComputedStyle(header).getPropertyValue('--dismiss-edge').trim();
    if (swipeToDismiss(edge, e.clientX - start.clientX, e.clientY - start.clientY)) {
      header.closest('dialog')?.close();
    }
    start = undefined;
  }, { signal });
  header.addEventListener('lostpointercapture', () => { start = undefined; }, { signal });
  return { destroy: () => events.abort() };
}
