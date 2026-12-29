/** Как на YouTube: один клик — пауза, два — полный экран, без двойного play/pause. */
const DEFAULT_DELAY_MS = 260;

type PlayerClick = MouseEvent & {
  pointerType?: string;
  sourceCapabilities?: { firesTouchEvents: boolean } | null;
};

export type ClickOrDblclickHandlers = {
  onSingle: () => void;
  onDouble: () => void;
  delayMs?: number;
};

export function createClickOrDblclick(handlers: ClickOrDblclickHandlers) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let current = handlers;

  function dispose() {
    if (timer == null) return;
    clearTimeout(timer);
    timer = null;
  }

  return {
    set(next: ClickOrDblclickHandlers) {
      current = next;
    },
    handle(event?: PlayerClick) {
      // Touch is handled by the player gestures. Ignore compatibility clicks from WebViews.
      if (event && (event.button !== 0 || event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents)) return;
      if (timer != null) {
        dispose();
        current.onDouble();
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        current.onSingle();
      }, current.delayMs ?? DEFAULT_DELAY_MS);
    },
    dispose,
  };
}
