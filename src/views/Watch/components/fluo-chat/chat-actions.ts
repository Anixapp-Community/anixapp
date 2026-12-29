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

/** Keep dialog focus inside the current player (including its fullscreen subtree). */
export function focusPanel(node: HTMLElement) {
  const previous = document.activeElement;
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
  node.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true });
  return {
    destroy() {
      node.removeEventListener('keydown', onTab);
      if (previous instanceof HTMLElement && node.contains(document.activeElement)) previous.focus({ preventScroll: true });
    },
  };
}
