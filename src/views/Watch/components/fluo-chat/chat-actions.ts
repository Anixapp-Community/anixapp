/** The software keyboard can shrink the visual viewport without resizing the
 * fullscreen watch modal. Limit the entire video/chat grid, not just the input. */
export function fitChatViewport(node: HTMLElement) {
  const page = node.closest<HTMLElement>('.watch-page');
  const view = window.visualViewport;
  if (!view || !page) return;
  function measure() {
    if (!view || !page) return;
    if (view.scale !== 1) return;
    const top = page.getBoundingClientRect().top;
    const height = Math.max(0, Math.round(view.offsetTop + view.height - top));
    page.style.setProperty('--fc-visible-height', `${height}px`);
  }
  measure();
  view.addEventListener('resize', measure);
  view.addEventListener('scroll', measure);
  window.addEventListener('resize', measure);
  document.addEventListener('fullscreenchange', measure);
  return {
    destroy() {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      document.removeEventListener('fullscreenchange', measure);
      page.style.removeProperty('--fc-visible-height');
    },
  };
}

/** Only the active chat layer should respond to the remote/controller Back action. */
export function chatBack(node: HTMLElement, back: () => void) {
  function handle() {
    if (node.contains(document.activeElement)) back();
  }
  window.addEventListener('fluo:chatBack', handle);
  return { destroy: () => window.removeEventListener('fluo:chatBack', handle) };
}

/** Keep dialog focus inside the current player (including its fullscreen subtree). */
export function focusPanel(node: HTMLElement, _page?: string | null) {
  const previous = document.activeElement;
  const player = node.closest('.watch-page');
  const focusFirst = () => {
    const first = node.querySelector<HTMLElement>('[data-initial-focus]') ?? node.querySelector<HTMLElement>('button:enabled');
    first?.focus({ preventScroll: true });
  };
  const focusables = () => Array.from(node.querySelectorAll<HTMLElement>('button:enabled, input:enabled, a[href], [tabindex="0"]'));
  function onTab(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;
    const list = focusables();
    const first = list[0];
    const last = list.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  node.addEventListener('keydown', onTab);
  focusFirst();
  return {
    update: focusFirst,
    destroy() {
      node.removeEventListener('keydown', onTab);
      // Svelte may detach the focused element before destroying the action. Wait for
      // the underlying view to lose inert, without stealing focus from a new panel.
      queueMicrotask(() => {
        if (document.activeElement !== document.body && !node.contains(document.activeElement)) return;
        // Opening the journal or room settings replaces the panel containing its trigger.
        const target = previous instanceof HTMLElement && previous !== document.body && previous.isConnected
          ? previous : player?.querySelector<HTMLElement>('.fc-header__settings');
        target?.focus({ preventScroll: true });
      });
    },
  };
}
