/** TV/controller navigation handles arrows on document capture before this event. */
export function navigateTabs(event: KeyboardEvent & { currentTarget: HTMLElement }) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { currentTarget: list, target, key } = event;
  if (!(target instanceof HTMLButtonElement) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
  const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>(':scope > button[role="tab"]:enabled'));
  const index = tabs.indexOf(target);
  if (index < 0) return;
  const delta = (key === 'ArrowRight' ? 1 : -1) * (getComputedStyle(list).direction === 'rtl' ? -1 : 1);
  const next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : (index + delta + tabs.length) % tabs.length;
  event.preventDefault();
  tabs[next].focus({ preventScroll: true });
  if (index !== next) tabs[next].click();
}
