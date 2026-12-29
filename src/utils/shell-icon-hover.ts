/**
 * Плавный возврат цикличных CSS-анимаций иконок ПК-оболочки при уходе курсора.
 *
 * Вместо CSS :hover (который мгновенно обрывает keyframe-анимацию при mouseleave),
 * вешаем класс `.si-hover` при входе курсора в кнопку и при выходе плавно доводим
 * каждый анимированный SVG-узел из его текущего transform/opacity обратно в покой.
 */

const TARGET_SELECTOR = [
  '.ui-sidenav__tab',
  '.ui-popup-menu__item',
  '.ui-popup-menu__trailing',
  '.titlebar__nav-btn',
  '.titlebar__search-btn',
  '.titlebar__release-btn',
  '.titlebar__release-more button',
  '.titlebar__menu-item',
  '.sidebar__link',
  '.ui-comment-composer__tool-btn',
].join(', ');

const SETTLE_MS = 260;
const SETTLE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function initShellIconHover(): () => void {
  const active = new Set<HTMLElement>();
  const settleAnims = new WeakMap<HTMLElement, Animation[]>();

  function cancelSettle(el: HTMLElement) {
    const list = settleAnims.get(el);
    if (!list) return;
    for (const a of list) a.cancel();
    settleAnims.delete(el);
  }

  function enter(el: HTMLElement) {
    if (active.has(el) || document.documentElement.dataset.uiMotion !== '1') return;
    cancelSettle(el);
    active.add(el);
    el.classList.add('si-hover');
  }

  function leave(el: HTMLElement) {
    if (!active.has(el)) return;
    active.delete(el);
    if (document.documentElement.dataset.uiMotion !== '1') {
      el.classList.remove('si-hover');
      return;
    }

    // Снимаем текущий вычисленный кадр со всех анимируемых SVG-элементов до снятия класса
    const running = el.getAnimations({ subtree: true });
    const snapshots = new Map<Element, { transform: string; opacity: string }>();
    for (const anim of running) {
      const target = anim.effect instanceof KeyframeEffect ? anim.effect.target : null;
      if (!target || snapshots.has(target)) continue;
      if (!(target instanceof SVGElement)) continue;
      const cs = getComputedStyle(target);
      snapshots.set(target, {
        transform: cs.transform === 'none' ? 'none' : cs.transform,
        opacity: cs.opacity || '1',
      });
    }

    el.classList.remove('si-hover');

    if (snapshots.size === 0) return;

    const created: Animation[] = [];
    for (const [target, snap] of snapshots) {
      if (snap.transform === 'none' && snap.opacity === '1') continue;
      const a = target.animate(
        [
          { transform: snap.transform, opacity: Number(snap.opacity) },
          { transform: 'none', opacity: 1 },
        ],
        { duration: SETTLE_MS, easing: SETTLE_EASING },
      );
      created.push(a);
    }

    if (created.length > 0) {
      settleAnims.set(el, created);
      Promise.allSettled(created.map((a) => a.finished)).then(() => {
        if (settleAnims.get(el) === created) settleAnims.delete(el);
      });
    }
  }

  function onPointerOver(e: PointerEvent) {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>(TARGET_SELECTOR) : null;
    if (!target) return;
    // Если курсор зашёл внутрь пина внутри строки поповера — строка остаётся активной, пин тоже
    enter(target);
    const parentRow = target.parentElement?.closest<HTMLElement>(TARGET_SELECTOR);
    if (parentRow) enter(parentRow);
  }

  function onPointerOut(e: PointerEvent) {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>(TARGET_SELECTOR) : null;
    if (!target) return;
    const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (!next || !target.contains(next)) {
      leave(target);
    }
    const parentRow = target.parentElement?.closest<HTMLElement>(TARGET_SELECTOR);
    if (parentRow && (!next || !parentRow.contains(next))) {
      leave(parentRow);
    }
  }

  function onWindowBlur() {
    for (const el of [...active]) leave(el);
  }

  document.addEventListener('pointerover', onPointerOver, true);
  document.addEventListener('pointerout', onPointerOut, true);
  window.addEventListener('blur', onWindowBlur);

  return () => {
    document.removeEventListener('pointerover', onPointerOver, true);
    document.removeEventListener('pointerout', onPointerOut, true);
    window.removeEventListener('blur', onWindowBlur);
    for (const el of [...active]) {
      cancelSettle(el);
      el.classList.remove('si-hover');
    }
    active.clear();
  };
}
