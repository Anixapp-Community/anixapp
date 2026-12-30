/**
 * Движок пространственной навигации (D-pad / пульт ТВ / геймпад) для ТВ и ПК версий AnixApp.
 *
 * Особенности:
 * - Точный 2D-поиск ближайшего видимого элемента с приоритетом выравнивания по оси.
 * - Чистый переход от карточки к карточке с плавным центрированием в области просмотра.
 * - Автоматический захват фокуса в модалках/дроверах/попапах и возврат при закрытии.
 * - Регулировка ползунков (`input[type="range"]`) Влево/Вправо.
 * - Переключение вкладок TitleBar и страниц по L1/R1 (LB/RB) и PgUp/PgDn.
 * - Автооткрытие поля поиска при переходе на поиск.
 * - Обновление контекста фокуса (`focusContext`) для нижней полосы управления.
 */
import { get } from 'svelte/store';
import { getCssZoom, isTvMode, uiScrollBehavior } from '../platform/tv';
import { scaledRect } from './shell-viewport';
import {
  activeOverlayInfo,
  focusContext,
  focusedEntityLabel,
  inputMode,
  navActive,
  pageCapabilities,
  setControllerKeyPressed,
  setInputMode,
  syncInputModeDom,
  type ActiveOverlayInfo,
  type ControllerKeyId,
  type FocusContext,
  type PageCapabilities,
} from '../stores/input-mode';
import { goBack, navigate } from '../stores/navigation';
import { openSearch } from '../search-controller';
import { titlebarPageDock } from '../stores/titlebar-page-dock';

export type NavDirection = 'up' | 'down' | 'left' | 'right';

export type ControllerActionName =
  | 'playPause'
  | 'seekBack'
  | 'seekForward'
  | 'seekBackBig'
  | 'seekForwardBig'
  | 'prevEp'
  | 'nextEp'
  | 'fullscreen'
  | 'episodes'
  | 'volumeUp'
  | 'volumeDown'
  | 'back'
  | 'menu'
  | 'search'
  | 'confirm'
  | 'showControls'
  | 'keepControls';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="switch"]:not([aria-disabled="true"])',
  '[role="radio"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  '[role="menuitem"]:not([aria-disabled="true"])',
  '[role="option"]:not([aria-disabled="true"])',
  '[data-focusable="true"]',
  '.ui-comment[data-nav-comment="true"]',
].join(', ');

/** Селекторы верхних слоёв (шторки, попапы, модалки, дроверы) в порядке приоритета. */
const OVERLAY_SELECTORS = [
  '.ui-select__panel',
  '.ui-menu-sheet__panel',
  '.ui-title-info-panel',
  '.ui-popup-menu',
  '.watch-popover',
  '.ui-media-lightbox',
  'dialog[open]',
  '[role="alertdialog"]',
  '[role="dialog"]',
  '.watch-modal__dialog',
  '.confirm-dialog',
  '.modal-dialog',
  '.schedule-panel-wrap--open .schedule-panel-shell',
  '.watch-page',
  '.auth-page',
];

let lastContentFocused: HTMLElement | null = null;
let beforeUpdateBar: HTMLElement | null = null;
let lastFocusedEl: HTMLElement | null = null;
let lastOverlayEl: HTMLElement | null = null;
const lastFocusedInOverlay = new WeakMap<HTMLElement, HTMLElement>();
let lastCardTitleForSheet = '';
let sheetFocusHistory: string[] = [];
let lastSheetHeaderTitle = '';
let lastSheetInSubmenu = false;
let pendingContentFocus = false;

interface SmoothScrollState {
  target: number;
  rafId: number;
  lastTs: number;
  lastApplied: number;
}

const smoothScrollY = new WeakMap<HTMLElement, SmoothScrollState>();
const smoothScrollX = new WeakMap<HTMLElement, SmoothScrollState>();

function animateScrollAxis(
  container: HTMLElement,
  axis: 'y' | 'x',
  rawTarget: number,
): void {
  const max = axis === 'y'
    ? Math.max(0, container.scrollHeight - container.clientHeight)
    : Math.max(0, container.scrollWidth - container.clientWidth);
  const target = Math.max(0, Math.min(max, rawTarget));
  if (uiScrollBehavior() === 'auto') {
    if (axis === 'y') container.scrollTop = target;
    else container.scrollLeft = target;
    return;
  }
  const map = axis === 'y' ? smoothScrollY : smoothScrollX;
  const existing = map.get(container);
  if (existing) {
    existing.target = target;
    return;
  }

  const current = axis === 'y' ? container.scrollTop : container.scrollLeft;
  if (Math.abs(target - current) <= 1) return;

  const state: SmoothScrollState = {
    target,
    rafId: 0,
    lastTs: performance.now(),
    lastApplied: current,
  };
  map.set(container, state);

  const step = (ts: number) => {
    const curPos = axis === 'y' ? container.scrollTop : container.scrollLeft;
    // Если пользователь вручную крутнул колёсиком в другую сторону — уступаем управление
    if (Math.abs(curPos - state.lastApplied) > 40) {
      map.delete(container);
      return;
    }
    const dt = Math.min(48, Math.max(4, ts - state.lastTs));
    state.lastTs = ts;
    const diff = state.target - curPos;
    if (Math.abs(diff) <= 0.75) {
      if (axis === 'y') container.scrollTop = state.target;
      else container.scrollLeft = state.target;
      map.delete(container);
      return;
    }
    // Плавная интерполяция без сброса инерции при удержании стика/крестовины
    const alpha = 1 - Math.exp(-dt / 72);
    const nextPos = curPos + diff * alpha;
    if (axis === 'y') container.scrollTop = nextPos;
    else container.scrollLeft = nextPos;
    state.lastApplied = axis === 'y' ? container.scrollTop : container.scrollLeft;
    state.rafId = requestAnimationFrame(step);
  };

  state.rafId = requestAnimationFrame(step);
}

const scrollableOverflow = new Set(['auto', 'scroll', 'overlay']);

function findScrollParents(el: HTMLElement) {
  let scrollY: HTMLElement | null = null;
  let scrollX: HTMLElement | null = null;
  let cur = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement && (!scrollY || !scrollX)) {
    const { overflowY, overflowX } = window.getComputedStyle(cur);
    if (!scrollY && scrollableOverflow.has(overflowY) && cur.scrollHeight > cur.clientHeight + 2) {
      scrollY = cur;
    }
    if (!scrollX && scrollableOverflow.has(overflowX) && cur.scrollWidth > cur.clientWidth + 2) {
      scrollX = cur;
    }
    cur = cur.parentElement;
  }
  return { scrollY, scrollX };
}

function smoothScrollIntoView(el: HTMLElement, block: ScrollLogicalPosition): void {
  const { scrollY, scrollX } = findScrollParents(el);
  const viewport = scrollY ?? scrollX;
  if (!viewport) {
    try {
      el.scrollIntoView({ behavior: uiScrollBehavior(), block, inline: 'nearest' });
    } catch {
      el.scrollIntoView();
    }
    return;
  }

  // Scroll offsets use layout pixels. Some TV engines already report unzoomed
  // rectangles; compare the viewport, not the card with its focus transform.
  let zoom = isTvMode() ? getCssZoom() : 1;
  if (zoom !== 1 && Math.abs(viewport.getBoundingClientRect().width - viewport.offsetWidth) < 1) zoom = 1;
  const elRect = scaledRect(el, zoom);
  const xRect = scrollX && scaledRect(scrollX, zoom);
  if (scrollY) {
    const pRect = scaledRect(scrollY, zoom);
    const elTop = scrollY.scrollTop + (elRect.top - pRect.top);
    let targetY: number | null = null;
    if (block === 'center') {
      targetY = elTop - (scrollY.clientHeight - elRect.height) / 2;
    } else if (block === 'start') {
      targetY = elTop - 24;
    } else if (block === 'end') {
      targetY = elTop - scrollY.clientHeight + elRect.height + 24;
    } else {
      const margin = 32;
      if (elRect.top < pRect.top + margin) {
        targetY = elTop - margin;
      } else if (elRect.bottom > pRect.bottom - margin) {
        targetY = elTop - scrollY.clientHeight + elRect.height + margin;
      }
    }
    if (targetY !== null) {
      animateScrollAxis(scrollY, 'y', targetY);
    }
  }

  if (scrollX && xRect) {
    const elLeft = scrollX.scrollLeft + (elRect.left - xRect.left);
    const margin = 36;
    if (elRect.left < xRect.left + margin) {
      animateScrollAxis(scrollX, 'x', elLeft - margin);
    } else if (elRect.right > xRect.right - margin) {
      animateScrollAxis(scrollX, 'x', elLeft - scrollX.clientWidth + elRect.width + margin);
    }
  }
}

function isTypingElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range'].includes(type);
  }
  return tag === 'TEXTAREA' || el.isContentEditable;
}

function isRangeInput(el: Element | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.type === 'range';
}

function isElementVisible(el: HTMLElement, measured?: DOMRect): boolean {
  if (!el.isConnected) return false;
  // Keep the TV progress button navigable while its click handler ignores repeated OK presses.
  if (el.hasAttribute('disabled') || (el.getAttribute('aria-disabled') === 'true' && !el.matches('.home-update'))) return false;
  if (el.closest('[inert], [aria-hidden="true"], .schedule-panel-backdrop')) return false;
  const rect = measured ?? el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
  if (style.pointerEvents === 'none') return false;
  return true;
}

// An item clipped by a nested scroller still has a rectangle over adjacent rows.
// Enter on a visible item, but allow scrolling to the next item once inside.
function clippedOnEntry(current: HTMLElement, candidate: HTMLElement, rect: DOMRect): boolean {
  const viewport = candidate.closest('.ui-scroll-area__viewport');
  if (!viewport || viewport.contains(current)) return false;
  const bounds = viewport.getBoundingClientRect();
  return rect.top >= bounds.bottom || rect.bottom <= bounds.top ||
    rect.left >= bounds.right || rect.right <= bounds.left;
}

function isInViewport(el: HTMLElement, margin = 120): boolean {
  const r = el.getBoundingClientRect();
  return r.bottom >= -margin && r.top <= window.innerHeight + margin && r.right >= -margin && r.left <= window.innerWidth + margin;
}

function isInSidebar(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest('.tv-sidebar, .sidebar'));
}

function isInTitlebar(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest('.titlebar'));
}

function isCardElement(el: Element | null): boolean {
  if (!el) return false;
  return el.matches('.ui-anime-card, .ui-collection, .release-card, .collection-card');
}

function isPlayerActive(): boolean {
  const watchEl = document.querySelector('.watch-page');
  return Boolean(watchEl && isElementVisible(watchEl as HTMLElement));
}

function isPlayerOverlayVisible(): boolean {
  const watchEl = document.querySelector('.watch-page');
  if (!watchEl) return false;
  if (document.querySelector('.ui-popup-menu, .ui-menu-sheet, .watch-popover, [role="dialog"]')) return true;
  if (document.activeElement?.closest('.watch-lobby-sidebar, .watch-lobby-log, .fc-overlay')) return true;
  return !watchEl.classList.contains('watch-page--chrome-hidden');
}

/** Находит верхний активный оверлей (модалку / дровер / меню), если открыт. */
const overlaySelector = OVERLAY_SELECTORS.join(', ');
let overlayNodes: NodeListOf<HTMLElement> | null = null;

function getActiveOverlayScope(): HTMLElement | null {
  if (isTvMode()) {
    // One traversal instead of one per overlay type. Keep priority and reverse DOM order.
    // Cache membership, never geometry or visibility. The observer below
    // invalidates this snapshot when the DOM or a matching attribute changes.
    const nodes = overlayNodes ??= document.querySelectorAll<HTMLElement>(overlaySelector);
    if (!nodes.length) return null;
    if (nodes.length === 1) return isElementVisible(nodes[0]) ? nodes[0] : null;
    for (const selector of OVERLAY_SELECTORS) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (nodes[i].matches(selector) && isElementVisible(nodes[i])) return nodes[i];
      }
    }
    return null;
  }
  for (const sel of OVERLAY_SELECTORS) {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(sel));
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (isElementVisible(nodes[i])) return nodes[i];
    }
  }
  return null;
}

// Login is treated as an overlay by spatial navigation, but the update button
// belongs to that screen too. Real dialogs must still keep focus inside.
function inFocusScope(overlay: HTMLElement, el: HTMLElement): boolean {
  return overlay.contains(el) || (overlay.matches('.auth-page') && el.matches('.update-bottom-bar'));
}

function shouldSkipCandidate(el: HTMLElement): boolean {
  if (el.classList.contains('schedule-panel-backdrop')) return true;
  if (el.classList.contains('ui-menu-sheet__scrim')) return true;
  if (el.classList.contains('sidebar-resize-handle') || el.classList.contains('sidebar-panel-resize-handle')) return true;
  if (el.dataset.navSkip === 'true') return true;
  if (isTvMode() && el.closest('.titlebar__controls, .titlebar__nav, .titlebar__search-btn')) return true;

  // Пропускаем вложенные микрокнопки (студия, автор, жанры, «⋯») внутри кликабельной карточки
  const parentCard = el.parentElement?.closest<HTMLElement>(
    '.ui-anime-card[role="button"], .ui-collection[role="button"], .collection-card[role="button"]',
  );
  if (parentCard && parentCard !== el && !el.closest('.ui-popup-menu')) {
    return true;
  }

  // На ТВ пропускаем микрокнопку «⋮» внутри карточки видео на странице релиза
  if (isTvMode() && el.classList.contains('release-page__video-more-btn') && el.closest('.release-page__video-thumb')) {
    return true;
  }

  // Пропускаем вложенные микрокнопки внутри комментария — взаимодействуем через опции (A / X),
  // но оставляем вложенные ответы (.ui-comment__replies) и композер ответа
  const parentComment = el.parentElement?.closest<HTMLElement>('.ui-comment[data-nav-comment="true"]');
  if (
    parentComment
    && parentComment !== el
    && !el.closest('.ui-popup-menu, .ui-comment-composer, .ui-comment__replies')
  ) {
    return true;
  }

  return false;
}

function firstCandidate(scope: ParentNode): HTMLElement | null {
  for (const el of scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)) {
    if (!shouldSkipCandidate(el) && isElementVisible(el)) return el;
  }
  return null;
}

function collectCandidates(scope: ParentNode = document): HTMLElement[] {
  const raw = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const out: HTMLElement[] = [];
  for (const el of raw) {
    if (shouldSkipCandidate(el)) continue;
    if (!isElementVisible(el)) continue;
    out.push(el);
  }
  return out;
}

function extractElementLabel(el: HTMLElement | null): string {
  if (!el) return '';
  if (el.matches('.ui-comment[data-nav-comment="true"]')) {
    const author = el.querySelector<HTMLElement>('.ui-comment__author')?.textContent?.replace(/\s+/g, ' ').trim();
    return author ? `Комментарий · ${author}` : 'Комментарий';
  }
  if (isCardElement(el)) {
    const titleEl = el.querySelector<HTMLElement>(
      '.ui-anime-card__title, .ui-collection__title, .collection-card__title, h3, h4',
    );
    return titleEl?.textContent?.trim() || el.getAttribute('aria-label')?.trim() || '';
  }
  const label = el.getAttribute('aria-label')?.trim()
    || el.querySelector<HTMLElement>('.tv-sidebar__label, .ui-popup-menu__label')?.textContent?.trim()
    || el.textContent?.trim()
    || '';
  return label.replace(/\s+/g, ' ').slice(0, 48);
}

function getActivePageTabLabel(scope: ParentNode = document): string {
  const activeTab = scope.querySelector<HTMLElement>(
    '.ui-island-tabs__item--active, [role="tab"][aria-selected="true"]',
  );
  if (!activeTab) return '';
  // Берём только текст вкладки без счётчика-бейджа
  const clone = activeTab.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.ui-island-tabs__badge, .badge, [aria-hidden="true"]').forEach((n) => n.remove());
  return (clone.textContent || '').replace(/\s+/g, ' ').trim();
}

function inspectOverlayInfo(overlay: HTMLElement | null): ActiveOverlayInfo | null {
  if (!overlay) return null;
  if (overlay.classList.contains('watch-page')) {
    return { title: 'Плеер', hasTabs: false, isSheet: false, inSubmenu: false };
  }
  const isSheet = overlay.classList.contains('ui-menu-sheet__panel') || overlay.classList.contains('ui-popup-menu');
  const inSubmenu = isSheet && Boolean(overlay.querySelector('.ui-menu-sheet__back'));
  const titleEl = overlay.querySelector<HTMLElement>('.ui-menu-sheet__title, .ui-popup-menu__header-title');
  const wrapAria = overlay.closest<HTMLElement>('.schedule-panel-wrap')?.getAttribute('aria-label');
  const rawTitle = (titleEl?.textContent?.trim() || overlay.getAttribute('aria-label') || wrapAria || '').trim();
  const title = isSheet
    ? (inSubmenu && rawTitle ? `Опции · ${rawTitle}` : (rawTitle && rawTitle !== 'Меню' ? rawTitle : (lastCardTitleForSheet ? `Опции · ${lastCardTitleForSheet}` : 'Опции')))
    : (rawTitle || 'Панель');
  const hasTabs = !isSheet && hasVisibleTabList(overlay);
  const subtitle = hasTabs ? getActivePageTabLabel(overlay) : undefined;
  return { title, subtitle, hasTabs, isSheet, inSubmenu };
}

const tabListSelector = '.ui-island-tabs__track, [role="tablist"]:not(.overview-spotlight__rail), .tabs, .bookmarks-tabs, .ui-tabs';
let pageTabLists: NodeListOf<HTMLElement> | null = null;

function hasVisibleTabList(scope: ParentNode): boolean {
  const lists = isTvMode() && scope === document
    ? (pageTabLists ??= document.querySelectorAll<HTMLElement>(tabListSelector))
    : scope.querySelectorAll<HTMLElement>(tabListSelector);
  for (const list of lists) {
    if (!isElementVisible(list)) continue;
    let visible = 0;
    for (const tab of list.querySelectorAll<HTMLElement>('[role="tab"], button:not([disabled]), a[href]')) {
      if (!isElementVisible(tab)) continue;
      visible++;
      if (visible === 2) return true;
    }
  }
  return false;
}

function hasSwitchableTabs(overlay: HTMLElement | null): boolean {
  if (overlay) {
    const isSheet = overlay.classList.contains('ui-menu-sheet__panel') || overlay.classList.contains('ui-popup-menu');
    if (isSheet) return false;
    return hasVisibleTabList(overlay);
  }
  const dock = get(titlebarPageDock);
  if (dock?.tabs && dock.tabs.length >= 2 && dock.onSelectTab) {
    return true;
  }
  return hasVisibleTabList(document);
}

function getScrollableContainer(overlay: HTMLElement | null): HTMLElement | null {
  const candidates: (HTMLElement | null)[] = overlay
    ? [
        overlay.querySelector<HTMLElement>(
          '.profile-panel__slide:not([inert]) .profile-panel__inner-slide--active .ui-scroll-area__viewport',
        ),
        overlay.querySelector<HTMLElement>(
          '.profile-panel__slide:not([inert]) .profile-panel__inner-slide--active [data-page-scroll]',
        ),
        overlay.querySelector<HTMLElement>('.ui-scroll-area__viewport, [data-page-scroll], .schedule-panel-shell__body, .modal-body'),
        overlay,
      ]
    : [
        document.getElementById('content'),
        document.querySelector<HTMLElement>('[data-page-scroll]'),
        document.querySelector<HTMLElement>('.content-panel__body'),
      ];

  for (const el of candidates) {
    if (!el || !isElementVisible(el)) continue;
    if (el.scrollHeight > el.clientHeight + 24) {
      return el;
    }
  }
  return null;
}

type ResolvedOptionsAction =
  | { kind: 'card'; label: string; card: HTMLElement }
  | { kind: 'page-menu'; label: string; button: HTMLElement }
  | { kind: 'overlay-action'; label: string; button: HTMLElement }
  | { kind: 'dock'; label: string }
  | { kind: 'titlebar-action'; label: string; button: HTMLElement };

function resolveOptionsAction(
  current: HTMLElement | null,
  overlay: HTMLElement | null,
): ResolvedOptionsAction | null {
  if (overlay) {
    const isSheet = overlay.classList.contains('ui-menu-sheet__panel') || overlay.classList.contains('ui-popup-menu');
    if (isSheet) return null;
    if (current) {
      const comment = current.closest<HTMLElement>('.ui-comment[data-nav-comment="true"]');
      if (comment && overlay.contains(comment)) {
        return { kind: 'card', label: 'Опции', card: comment };
      }
      const card = current.closest<HTMLElement>(
        '.ui-anime-card, .ui-collection, .collection-card, .collections-spotlight__card',
      );
      if (card && overlay.contains(card)) {
        return { kind: 'card', label: 'Опции', card };
      }
    }
    const headerBtn = overlay.querySelector<HTMLElement>(
      '.notifications-drawer__actions button, .schedule-panel__header button, header button[aria-haspopup="menu"]',
    );
    if (headerBtn && isElementVisible(headerBtn)) {
      return { kind: 'overlay-action', label: 'Действия', button: headerBtn };
    }
    return null;
  }

  if (current) {
    const comment = current.closest<HTMLElement>('.ui-comment[data-nav-comment="true"]');
    if (comment) {
      return { kind: 'card', label: 'Опции', card: comment };
    }
    const card = current.closest<HTMLElement>(
      '.ui-anime-card, .ui-collection, .collection-card, .collections-spotlight__card',
    );
    if (card) {
      return { kind: 'card', label: 'Опции', card };
    }
  }

  // Страничное меню опций (в верхнем островке коллекции/тайтла или в шапке контента)
  const titlebarMenuBtn = document.querySelector<HTMLElement>(
    '.titlebar__collection-dock button[aria-haspopup="menu"], .titlebar__release-dock button[aria-haspopup="menu"]',
  );
  if (titlebarMenuBtn && isElementVisible(titlebarMenuBtn)) {
    return { kind: 'page-menu', label: 'Опции', button: titlebarMenuBtn };
  }
  const main = document.querySelector<HTMLElement>('#content, .content-panel, main');
  if (main) {
    const pageMenuBtn = main.querySelector<HTMLElement>(
      '.collection-head__tools button[aria-haspopup="menu"], .release-head__actions button[aria-haspopup="menu"], .overview-spotlight__actions button[aria-haspopup="menu"], header button[aria-haspopup="menu"]',
    );
    if (pageMenuBtn && isElementVisible(pageMenuBtn)) {
      return { kind: 'page-menu', label: 'Опции', button: pageMenuBtn };
    }
  }

  // Фильтры / параметры / категории раздела в доке страницы
  const dock = get(titlebarPageDock);
  if (dock) {
    const actions = dock.actions ?? [];
    if (actions.length > 0) {
      const hasFilterWord = actions.some((a) => /фильтр|сортир/i.test(a.label || ''));
      return { kind: 'dock', label: hasFilterWord ? 'Фильтры' : 'Параметры' };
    }
    if (dock.tabs && dock.tabs.length > 1) {
      return { kind: 'dock', label: 'Категории' };
    }
  }

  const bar = document.querySelector<HTMLElement>('.titlebar');
  if (bar && isElementVisible(bar)) {
    const btn = bar.querySelector<HTMLElement>('.titlebar__page-action, .titlebar-island__filter-btn');
    if (btn && isElementVisible(btn)) {
      return { kind: 'titlebar-action', label: 'Фильтры', button: btn };
    }
  }

  return null;
}

function refreshPageCapabilities(focusedEl: HTMLElement | null = getCurrentFocused(), overlay = getActiveOverlayScope()): void {
  const opt = resolveOptionsAction(focusedEl, overlay);
  const next: PageCapabilities = {
    optionsLabel: opt?.label ?? '',
    hasTabs: hasSwitchableTabs(overlay),
    canScroll: Boolean(getScrollableContainer(overlay)),
  };
  const prev = get(pageCapabilities);
  if (
    prev.optionsLabel !== next.optionsLabel
    || prev.hasTabs !== next.hasTabs
    || prev.canScroll !== next.canScroll
  ) {
    pageCapabilities.set(next);
  }
}

function resolveFocusContext(el: HTMLElement | null, overlay = getActiveOverlayScope()): FocusContext {
  if (!el) return overlay ? (overlay.classList.contains('ui-menu-sheet__panel') ? 'sheet' : 'drawer') : 'content';
  if (isRangeInput(el)) return 'slider';
  if (isTypingElement(el)) return 'input';
  if (overlay?.contains(el)) {
    return overlay.classList.contains('ui-menu-sheet__panel') || overlay.classList.contains('ui-popup-menu')
      ? 'sheet'
      : 'drawer';
  }
  if (isInSidebar(el)) return 'sidebar';
  if (isInTitlebar(el)) return 'titlebar';
  if (isCardElement(el)) return 'card';
  return 'content';
}

let hintsFrame = 0;

// The remote must move focus immediately. Coalesce controller hint measurements
// until the next paint instead of forcing a second layout for each key repeat.
function updateFocusHints(el: HTMLElement, overlay: HTMLElement | null) {
  activeOverlayInfo.set(inspectOverlayInfo(overlay));
  refreshPageCapabilities(el, overlay);
}

function clearFocusMark(el: HTMLElement) {
  el.removeAttribute('data-nav-focused');
  el.removeAttribute('data-tv-focus');
}

function markFocused(el: HTMLElement): void {
  if (lastFocusedEl && lastFocusedEl !== el) {
    clearFocusMark(lastFocusedEl);
  }
  lastFocusedEl = el;
  el.setAttribute('data-nav-focused', 'true');
  if (isTvMode()) el.dataset.tvFocus = 'true';
  const overlay = getActiveOverlayScope();
  focusContext.set(resolveFocusContext(el, overlay));
  const label = extractElementLabel(el);
  focusedEntityLabel.set(label);
  if (isCardElement(el) && label) {
    lastCardTitleForSheet = label;
  }
  if (overlay && overlay.contains(el)) {
    lastFocusedInOverlay.set(overlay, el);
  }
  if (!isInSidebar(el) && !isInTitlebar(el) && !overlay && !el.matches('.update-bottom-bar')) {
    lastContentFocused = el;
  }
  if (isTvMode()) {
    if (hintsFrame) cancelAnimationFrame(hintsFrame);
    hintsFrame = requestAnimationFrame(() => {
      hintsFrame = 0;
      if (el.isConnected && lastFocusedEl === el && (!overlay || overlay.isConnected)) updateFocusHints(el, overlay);
    });
  } else {
    updateFocusHints(el, overlay);
  }
}

export function focusElement(
  el: HTMLElement | null,
  opts: { scroll?: boolean; block?: ScrollLogicalPosition } = {},
): boolean {
  if (!el || !isElementVisible(el)) return false;
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
    el.setAttribute('tabindex', '0');
  }
  // При уходе фокуса с поля ввода на ТВ закрываем режим редактирования и прячем клавиатуру
  const prevActive = document.activeElement;
  if (isTvMode() && prevActive !== el) finishTvEditing(prevActive);
  // На ТВ не открываем клавиатуру при простом наведении на поле ввода — только после нажатия OK
  if (isTvMode() && isTypingElement(el) && el.dataset.tvEditing !== 'true') {
    (el as HTMLInputElement | HTMLTextAreaElement).readOnly = true;
    el.dataset.tvBrowse = 'true';
  }
  // focusin runs synchronously. Keep the fallback for an already focused element.
  const alreadyFocused = document.activeElement === el;
  el.focus({ preventScroll: true });
  if (alreadyFocused || lastFocusedEl !== el) markFocused(el);
  if (opts.scroll !== false) {
    const block: ScrollLogicalPosition = opts.block ?? (isInSidebar(el) || isInTitlebar(el) ? 'nearest' : 'center');
    smoothScrollIntoView(el, block);
  }
  return true;
}

function showTvKeyboard(): void {
  try {
    (window as unknown as { AnixDevice?: { showKeyboard?: () => void } }).AnixDevice?.showKeyboard?.();
  } catch { /* ignore */ }
}

function finishTvEditing(el: Element | null): boolean {
  if (!(el instanceof HTMLElement) || el.dataset.tvEditing !== 'true') return false;
  (el as HTMLInputElement | HTMLTextAreaElement).readOnly = true;
  delete el.dataset.tvEditing;
  el.dataset.tvBrowse = 'true';
  try {
    (window as unknown as { AnixDevice?: { hideKeyboard?: () => void } }).AnixDevice?.hideKeyboard?.();
  } catch { /* ignore */ }
  return true;
}

function getCurrentFocused(): HTMLElement | null {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement
    && active !== document.body
    && active !== document.documentElement
    && isElementVisible(active)
  ) {
    return active;
  }
  if (lastFocusedEl && isElementVisible(lastFocusedEl)) {
    return lastFocusedEl;
  }
  return null;
}

/**
 * 2D-метрика расстояния для пространственной навигации.
 * Сильный приоритет отдаётся элементам, пересекающимся по перпендикулярной оси
 * (та же колонка при движении вверх/вниз, та же строка при движении влево/вправо).
 */
function scoreCandidate(
  from: DOMRect,
  to: DOMRect,
  dir: NavDirection,
  requireOverlap = false,
): number | null {
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;
  const tx = to.left + to.width / 2;
  const ty = to.top + to.height / 2;

  let primary = 0;
  let secondary = 0;
  let overlap = 0;

  if (dir === 'right') {
    if (tx <= fx + 4) return null;
    const edge = Math.max(0, to.left - from.right);
    primary = edge + (tx - fx) * 0.15;
    overlap = Math.max(0, Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top));
    secondary = Math.abs(ty - fy);
  } else if (dir === 'left') {
    if (tx >= fx - 4) return null;
    const edge = Math.max(0, from.left - to.right);
    primary = edge + (fx - tx) * 0.15;
    overlap = Math.max(0, Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top));
    secondary = Math.abs(ty - fy);
  } else if (dir === 'down') {
    if (ty <= fy + 4) return null;
    const edge = Math.max(0, to.top - from.bottom);
    primary = edge + (ty - fy) * 0.15;
    overlap = Math.max(0, Math.min(from.right, to.right) - Math.max(from.left, to.left));
    secondary = Math.abs(tx - fx);
  } else {
    if (ty >= fy - 4) return null;
    const edge = Math.max(0, from.top - to.bottom);
    primary = edge + (fy - ty) * 0.15;
    overlap = Math.max(0, Math.min(from.right, to.right) - Math.max(from.left, to.left));
    secondary = Math.abs(tx - fx);
  }

  if (requireOverlap && overlap <= 0) return null;

  const orthoWeight = overlap > 0 ? 0.25 : 3.2;
  return primary + secondary * orthoWeight;
}

function isInSidebarPrimary(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest('.tv-sidebar__primary'));
}

function isInSidebarSub(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest('.tv-sidebar__sub'));
}

export function focusSidebar(preferSub = false): boolean {
  const sidebar = document.querySelector<HTMLElement>('.tv-sidebar, .sidebar');
  if (!sidebar || !isElementVisible(sidebar)) return false;

  if (preferSub) {
    const sub = sidebar.querySelector<HTMLElement>('.tv-sidebar__sub');
    if (sub && isElementVisible(sub)) {
      const activeSub = sub.querySelector<HTMLElement>('.tv-sidebar__sub-item--active');
      if (activeSub && isElementVisible(activeSub)) {
        return focusElement(activeSub, { block: 'nearest' });
      }
      const firstSub = firstCandidate(sub);
      if (firstSub) return focusElement(firstSub, { block: 'nearest' });
    }
  }

  const primaryScope = sidebar.querySelector<HTMLElement>('.tv-sidebar__primary') ?? sidebar;
  const activeItem = primaryScope.querySelector<HTMLElement>(
    '.tv-sidebar__item--active, .ui-sidenav__tab--active, [aria-current="page"]',
  );
  if (activeItem && isElementVisible(activeItem)) {
    return focusElement(activeItem, { block: 'nearest' });
  }
  const first = firstCandidate(primaryScope);
  return focusElement(first, { block: 'nearest' });
}

export function focusTitlebar(): boolean {
  const bar = document.querySelector<HTMLElement>('.titlebar');
  if (!bar || !isElementVisible(bar)) return false;
  const activeTab = bar.querySelector<HTMLElement>('.titlebar__page-tabs .ui-island-tabs__item--active');
  if (activeTab && isElementVisible(activeTab)) {
    return focusElement(activeTab, { block: 'nearest' });
  }
  const first = firstCandidate(bar);
  return focusElement(first, { block: 'nearest' });
}

export function focusTitlebarOptions(): boolean {
  // На ТВ параметры и категории раздела живут во второй колонке левого меню
  if (isTvMode()) {
    const dock = get(titlebarPageDock);
    if (dock && ((dock.tabs && dock.tabs.length > 0) || (dock.actions && dock.actions.length > 0))) {
      // Сначала раскрываем меню (фокус в primary), затем переводим во вторую колонку
      focusSidebar(false);
      window.setTimeout(() => focusSidebar(true), 40);
      return true;
    }
  }
  const bar = document.querySelector<HTMLElement>('.titlebar');
  if (!bar || !isElementVisible(bar)) return false;
  const preferred = bar.querySelector<HTMLElement>(
    '.titlebar__page-action, .titlebar-island__filter-btn, .titlebar__page-tabs .ui-island-tabs__item--active',
  );
  if (preferred && isElementVisible(preferred)) {
    return focusElement(preferred, { block: 'nearest' });
  }
  return focusTitlebar();
}

export function toggleSidebarFocus(): boolean {
  const current = getCurrentFocused();
  if (current && isInSidebar(current)) {
    return focusMainContent();
  }
  return focusSidebar();
}

/**
 * Открывает контекстные опции (меню «⋯» карточки или страницы, фильтры/параметры раздела или действия панели).
 * Использует ту же логику `resolveOptionsAction`, что и нижняя полоса подсказок.
 */
export function openFocusedOptions(): boolean {
  const overlay = getActiveOverlayScope();
  const current = getCurrentFocused();
  const resolved = resolveOptionsAction(current, overlay);
  if (!resolved) return false;

  if (resolved.kind === 'card') {
    const { card } = resolved;
    lastCardTitleForSheet = extractElementLabel(card);
    const moreBtn = card.querySelector<HTMLElement>(
      '.ui-comment__more, .ui-anime-card__more[aria-haspopup="menu"], .ui-collection__more[aria-haspopup="menu"], .ui-anime-card__more, .ui-collection__more, button[aria-haspopup="menu"]',
    );
    if (moreBtn && isElementVisible(moreBtn)) {
      moreBtn.click();
      return true;
    }
    const rect = card.getBoundingClientRect();
    card.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + rect.width * 0.5,
      clientY: rect.top + rect.height * 0.5,
    }));
    return true;
  }

  if (resolved.kind === 'page-menu') {
    lastCardTitleForSheet = '';
    resolved.button.click();
    return true;
  }

  if (resolved.kind === 'overlay-action') {
    return focusElement(resolved.button, { block: 'nearest' });
  }

  if (resolved.kind === 'titlebar-action') {
    resolved.button.click();
    return true;
  }

  return focusTitlebarOptions();
}

function pickInitialOverlayTarget(overlay: HTMLElement): HTMLElement | null {
  if (isTvMode() && (overlay.classList.contains('profile-panel') || overlay.querySelector('.profile-panel'))) {
    const preferred = overlay.querySelector<HTMLElement>(
      '.profile-panel__slide:not([inert]) .profile-panel__inner-slide--active .profile-panel__cta-primary button:not([disabled]), .profile-panel__slide:not([inert]) .profile-panel__inner-slide--active .profile-panel__friends-pill',
    );
    if (preferred && isElementVisible(preferred)) return preferred;
  }
  return firstCandidate(overlay);
}

export function focusMainContent(): boolean {
  const overlay = getActiveOverlayScope();
  if (overlay) {
    pendingContentFocus = false;
    const first = pickInitialOverlayTarget(overlay);
    return focusElement(first, { block: 'nearest' });
  }
  // A new release may have appeared after the first Home card received focus.
  if (isTvMode() && isInSidebar(document.activeElement)) {
    const update = document.querySelector<HTMLElement>('.view-home .home-update');
    if (update && isElementVisible(update) && isInViewport(update, 0)) {
      pendingContentFocus = false;
      return focusElement(update, { block: 'nearest' });
    }
  }
  if (
    lastContentFocused
    && isElementVisible(lastContentFocused)
    && isInViewport(lastContentFocused, 80)
    && !isInSidebar(lastContentFocused)
    && !isInTitlebar(lastContentFocused)
  ) {
    pendingContentFocus = false;
    return focusElement(lastContentFocused);
  }
  const main = document.querySelector<HTMLElement>('#content, .content-panel, main');
  if (main) {
    // На ТВ при заходе на страницу релиза сразу фокусируемся на кнопке «Воспроизвести / Продолжить»
    if (isTvMode()) {
      const priorityBtn = main.querySelector<HTMLElement>('[data-tv-focus-priority="play"]:not([disabled])');
      if (priorityBtn && isElementVisible(priorityBtn)) {
        pendingContentFocus = false;
        return focusElement(priorityBtn, { block: 'nearest' });
      }
    }
    const candidates = isTvMode() ? main.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) : collectCandidates(main);
    const topThreshold = isTvMode() && !document.querySelector('.layout--tv-topbar') ? 0 : 44;
    // Предпочитаем первый элемент, который реально виден в области просмотра (начиная с самого верхнего ряда)
    let chosen: HTMLElement | null = null;
    for (const el of candidates) {
      if (isTvMode() && shouldSkipCandidate(el)) continue;
      const r = el.getBoundingClientRect();
      if (isTvMode() && !isElementVisible(el, r)) continue;
      chosen ??= el;
      if (r.top >= topThreshold - 4 && r.top < window.innerHeight - 20) {
        chosen = el;
        break;
      }
    }
    if (chosen) {
      pendingContentFocus = false;
      const atTop = main.scrollTop <= 24;
      return focusElement(chosen, { block: atTop ? 'nearest' : 'center' });
    }
  }
  // Страница ещё грузится (показывает скелетоны) — НЕ прыгаем на «Поиск» в сайдбаре,
  // а ждём появления первых карточек/кнопок в контенте через MutationObserver.
  pendingContentFocus = true;
  if (lastFocusedEl && isInSidebar(lastFocusedEl)) {
    clearFocusMark(lastFocusedEl);
    lastFocusedEl = null;
  }
  if (document.activeElement instanceof HTMLElement && isInSidebar(document.activeElement)) {
    document.activeElement.blur();
  }
  return false;
}

export function ensureFocus(): boolean {
  const overlay = getActiveOverlayScope();
  const current = getCurrentFocused();
  if (overlay) {
    if (current && inFocusScope(overlay, current)) return true;
    const first = pickInitialOverlayTarget(overlay);
    return focusElement(first, { block: 'nearest' });
  }
  if (current) return true;
  return focusMainContent();
}

function stepRangeInput(el: HTMLInputElement, dir: 'left' | 'right'): boolean {
  const prev = el.value;
  if (dir === 'right') el.stepUp();
  else el.stepDown();
  if (el.value !== prev) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return true;
}

const TAB_CONTAINER_SELECTOR = '.ui-island-tabs__track, [role="tablist"], .tabs, .bookmarks-tabs, .ui-tabs';
const ACTIVE_TAB_SELECTOR = '.ui-island-tabs__item--active, .pp-sections__chip--on, [role="tab"][aria-selected="true"], .tab--active, .active, .is-active';

function getSheetItemKey(el: HTMLElement): string {
  const rowId = el.closest<HTMLElement>('[data-menu-id]')?.getAttribute('data-menu-id')?.trim();
  if (rowId) return `id:${rowId}`;
  const lbl = el.querySelector<HTMLElement>('.ui-popup-menu__label')?.textContent?.trim() || el.textContent?.trim() || '';
  return lbl ? `lbl:${lbl}` : '';
}

function findSheetItemByKey(overlay: HTMLElement, key: string): HTMLElement | null {
  if (!key) return null;
  const items = collectCandidates(overlay).filter((el) => el.classList.contains('ui-popup-menu__item'));
  return items.find((el) => getSheetItemKey(el) === key) ?? null;
}

function redirectToActiveTabIfEnteringTablist(current: HTMLElement, target: HTMLElement): HTMLElement {
  const targetTablist = target.closest<HTMLElement>(TAB_CONTAINER_SELECTOR);
  if (!targetTablist) return target;
  if (targetTablist.contains(current)) return target;
  const activeTab = targetTablist.querySelector<HTMLElement>(ACTIVE_TAB_SELECTOR);
  if (activeTab && isElementVisible(activeTab)) return activeTab;
  return target;
}

const ROW_CONTAINER_SELECTOR = '.ui-carousel__viewport, .ui-carousel__track, .ui-carousel, .release-cards-grid, .ui-anime-grid, .collections-grid, .ui-collections-grid';

function redirectToStartIfEnteringRow(
  current: HTMLElement,
  target: HTMLElement,
  dir: NavDirection,
): HTMLElement {
  if (dir !== 'down') return target;
  const container = target.closest<HTMLElement>(ROW_CONTAINER_SELECTOR);
  if (!container || container.contains(current)) return target;

  const first = firstCandidate(container);
  if (!first) return target;
  if (container.scrollLeft > 0) animateScrollAxis(container, 'x', 0);
  return first;
}

// Only skip spatial search for a visible, aligned neighbour. Boundaries, mixed
// carousel items and incomplete rows still use normal spatial scoring.
function cardNeighbour(current: HTMLElement, dir: NavDirection): HTMLElement | null {
  const card = '.ui-anime-card[role="button"], .ui-collection[role="button"]';
  const parent = current.parentElement;
  if (!parent || !current.matches(card)) return null;
  const vertical = dir === 'down' || dir === 'up';
  const forward = dir === 'down' || dir === 'right';
  const carousel = !vertical && parent.matches('.ui-carousel__scroll > .ui-carousel__item') && parent.childElementCount === 1;
  if (!carousel && !parent.matches('.release-cards-grid-root, .collections-hub__grid, .ui-anime-grid, .ui-collections-grid')) return null;
  const from = current.getBoundingClientRect();
  let el: Element | null = carousel ? parent : current;
  for (let i = 0; i < (vertical ? 24 : 1); i++) {
    el = forward ? el.nextElementSibling : el.previousElementSibling;
    if (carousel) {
      if (!el?.matches('.ui-carousel__item') || el.childElementCount !== 1) break;
      el = el.firstElementChild;
    }
    if (!(el instanceof HTMLElement) || !el.matches(card)) break;
    // Layout offsets ignore the transform applied to the focused card.
    if (vertical && Math.abs(el.offsetLeft - current.offsetLeft) > 2) continue;
    if (!vertical && !carousel && Math.abs(el.offsetTop - current.offsetTop) > 2) break;
    const rect = el.getBoundingClientRect();
    if (scoreCandidate(from, rect, dir, true) == null || shouldSkipCandidate(el) || !isElementVisible(el, rect)) break;
    return el;
  }
  return null;
}

export function moveFocus(dir: NavDirection): boolean {
  const overlay = getActiveOverlayScope();
  const current = getCurrentFocused();

  if (!current || (overlay && !inFocusScope(overlay, current))) {
    return ensureFocus();
  }

  if (current.matches('.update-bottom-bar')) {
    if (overlay) {
      return dir === 'up' ? focusElement(lastFocusedInOverlay.get(overlay) ?? firstCandidate(overlay)) : true;
    }
    if (dir === 'left') return focusSidebar(false);
    if (dir === 'up' && beforeUpdateBar && isElementVisible(beforeUpdateBar)) {
      return focusElement(beforeUpdateBar, { block: 'nearest' });
    }
    return dir === 'up' || dir === 'right' ? focusMainContent() : true;
  }

  // Ползунки (громкость, прозрачность, размытие) регулируются Влево/Вправо
  if (isRangeInput(current) && (dir === 'left' || dir === 'right')) {
    return stepRangeInput(current, dir);
  }

  // Влево/Вправо в двухколоночном ТВ-сайдбаре:
  // Колонка 1 (Разделы) ↔ Колонка 2 (Категории и параметры) ↔ Контент
  if (!overlay && isInSidebar(current)) {
    if (isInSidebarPrimary(current)) {
      if (dir === 'right') {
        const sub = document.querySelector<HTMLElement>('.tv-sidebar__sub');
        if (sub && isElementVisible(sub)) {
          return focusSidebar(true);
        }
        return focusMainContent();
      }
      if (dir === 'left') return false;
    } else if (isInSidebarSub(current)) {
      if (dir === 'right') return focusMainContent();
      if (dir === 'left') return focusSidebar(false);
    } else {
      if (dir === 'right') return focusMainContent();
      if (dir === 'left') return false;
    }
  }

  // Вниз/Вверх из TitleBar: если контент сверху не содержит видимых кнопок (длинное описание/статистика),
  // сначала плавно прокручиваем страницу вниз, чтобы можно было её прочитать, а затем переводим фокус на карточки
  if (!overlay && isInTitlebar(current)) {
    if (dir === 'up') {
      const scroller = getScrollableContainer(null);
      if (scroller && scroller.scrollTop > 4) {
        return scrollActiveContainer(-320);
      }
      return false;
    }
    if (dir === 'down') {
      const main = document.querySelector<HTMLElement>('#content, .content-panel, main');
      if (main) {
        const candidates = collectCandidates(main);
        const topThreshold = isTvMode() && !document.querySelector('.layout--tv-topbar') ? 0 : 44;
        const firstVisible = candidates.find((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= topThreshold - 4 && r.top < window.innerHeight - 40;
        });
        if (firstVisible) {
          return focusElement(firstVisible, { block: main.scrollTop <= 24 ? 'nearest' : 'center' });
        }
        // Нет видимых интерактивных элементов в текущей области экрана — плавно листаем страницу вниз
        if (scrollActiveContainer(320)) {
          return true;
        }
      }
      return focusMainContent();
    }
  }

  // На странице коллекции: удобный переход Кнопки шапки ↔ Автор коллекции ↔ Статистика
  if (!overlay) {
    if (dir === 'down' && current.closest('.collection-head__tools')) {
      const authorBtn = document.querySelector<HTMLElement>('.collection-head__author');
      if (authorBtn && isElementVisible(authorBtn)) {
        return focusElement(authorBtn, { block: 'nearest' });
      }
    }
    if (dir === 'up' && current.closest('.collection-stats')) {
      const authorBtn = document.querySelector<HTMLElement>('.collection-head__author');
      if (authorBtn && isElementVisible(authorBtn)) {
        return focusElement(authorBtn, { block: 'nearest' });
      }
    }
    if (dir === 'up' && current.classList.contains('collection-head__author')) {
      const firstTool = document.querySelector<HTMLElement>('.collection-head__tools button');
      if (firstTool && isElementVisible(firstTool)) {
        return focusElement(firstTool, { block: 'nearest' });
      }
    }
  }

  const scope: ParentNode = overlay ?? document;
  // Внутри каждой колонки сайдбара Вверх/Вниз двигаемся строго по её пунктам;
  // внутри TitleBar Влево/Вправо двигаемся строго по кнопкам/вкладкам шапки.
  let effectiveScope: ParentNode = scope;
  if (!overlay && isInSidebar(current) && (dir === 'up' || dir === 'down')) {
    effectiveScope =
      current.closest('.tv-sidebar__sub')
      ?? current.closest('.tv-sidebar__primary')
      ?? current.closest('.tv-sidebar, .sidebar')
      ?? scope;
  } else if (!overlay && isInTitlebar(current) && (dir === 'left' || dir === 'right')) {
    effectiveScope = current.closest('.titlebar') ?? scope;
  } else if (!overlay && !isInSidebar(current) && !isInTitlebar(current)) {
    effectiveScope = document.querySelector<HTMLElement>('#content, .content-panel, main') ?? scope;
  }

  // Возвращаясь Влево из подменю ТВ-сайдбара, возвращаем фокус на ту категорию, чьё подменю открыто
  if (!overlay && dir === 'left') {
    const subEl = current.closest<HTMLElement>('.tv-sidebar__sub');
    if (subEl) {
      const sectionId = subEl.dataset.tvDisplayedSection;
      const sidebar = subEl.closest<HTMLElement>('.tv-sidebar');
      if (sectionId && sidebar) {
        const target = sidebar.querySelector<HTMLElement>(
          `.tv-sidebar__primary [data-tv-section="${CSS.escape(sectionId)}"]`,
        );
        if (target) {
          return focusElement(target, { block: 'nearest' });
        }
      }
    }
  }

  // Delay expensive visibility checks until a target can actually win.
  const tv = isTvMode();
  if (tv && dir === 'down' && current.matches('.watch-modal__episodes-search-input')) {
    const result = overlay?.querySelector<HTMLElement>('.watch-modal__pager-pill--active, .watch-modal__episode-main:enabled');
    if (result) return focusElement(result);
  }
  const neighbour = tv && !overlay ? cardNeighbour(current, dir) : null;
  const candidates = neighbour ? [neighbour] : tv ? effectiveScope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    : collectCandidates(effectiveScope);

  // В одноколоночных списках меню/шторок двигаемся строго последовательно по пунктам без перепрыгивания
  const isSheetMenu = Boolean(
    overlay && (overlay.classList.contains('ui-menu-sheet__panel') || overlay.classList.contains('ui-popup-menu')),
  );
  if (isSheetMenu && (dir === 'down' || dir === 'up')) {
    const idx = Array.prototype.indexOf.call(candidates, current);
    if (idx >= 0 && (!tv || !shouldSkipCandidate(current))) {
      const step = dir === 'down' ? 1 : -1;
      for (let i = idx + step; i >= 0 && i < candidates.length; i += step) {
        const next = candidates[i];
        if (tv && (shouldSkipCandidate(next) || !isElementVisible(next))) continue;
        return focusElement(next, { block: 'nearest' });
      }
      return false;
    }
  }

  const fromRect = current.getBoundingClientRect();

  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  const inProfilePanel = Boolean(
    overlay && (overlay.classList.contains('profile-panel') || overlay.closest('.profile-panel') || current.closest('.profile-panel')),
  );
  const inWatchPage = Boolean(overlay && overlay.classList.contains('watch-page'));
  const inAuthPage = Boolean(overlay && overlay.classList.contains('auth-page'));
  // При движении Влево/Вправо в контенте, в панели профиля и в плеере требуем вертикальное пересечение (та же строка),
  // чтобы с крайнего элемента не перепрыгивало по диагонали на другой ряд.
  const requireRowOverlap = (!overlay || inProfilePanel || inWatchPage) && !isInTitlebar(current) && (dir === 'left' || dir === 'right');

  // На странице релиза, в панели профиля, видеоплеере и на экране входа для Вверх/Вниз используем порядово-слоевую навигацию (band-first):
  const inReleasePage = !overlay && Boolean(current.closest('.view-release'));
  if ((inReleasePage || (inProfilePanel && !isSheetMenu) || inWatchPage || inAuthPage) && (dir === 'down' || dir === 'up')) {
    const fx = fromRect.left + fromRect.width / 2;
    const fromInHeadTop = Boolean(current.closest('.release-page__head-top'));
    let nearestGap = Infinity;
    const bandCandidates: Array<{ el: HTMLElement; rect: DOMRect; edgeGap: number }> = [];

    for (const el of candidates) {
      if (el === current || isInSidebar(el) || isInTitlebar(el)) continue;
      if (tv && el.closest('[inert]')) continue;
      // При вертикальной навигации внутри левой колонки шапки (теги, мета, описание, «Смотреть»)
      // не даём высокому постеру справа перехватывать фокус и перепрыгивать через строки метаданных.
      if (fromInHeadTop && el.closest('.release-page__head-aside-play')) continue;
      const r = el.getBoundingClientRect();
      const gap = dir === 'down' ? r.top - fromRect.bottom : fromRect.top - r.bottom;
      if (gap < -4 || gap > nearestGap + 14) continue;
      if (tv && (shouldSkipCandidate(el) || !isElementVisible(el, r))) continue;
      if (clippedOnEntry(current, el, r)) continue;
      nearestGap = Math.min(nearestGap, Math.max(0, gap));
      bandCandidates.push({ el, rect: r, edgeGap: Math.max(0, gap) });
    }

    if (bandCandidates.length > 0) {
      bandCandidates.sort((a, b) => a.edgeGap - b.edgeGap);
      const minGap = bandCandidates[0].edgeGap;
      const anchor = bandCandidates[0].rect;
      const rowBand = bandCandidates.filter(({ rect, edgeGap }) => {
        if (edgeGap - minGap > 14) return false;
        const vOverlap = Math.min(anchor.bottom, rect.bottom) - Math.max(anchor.top, rect.top);
        return vOverlap > 2;
      });
      // Если в ближайшем ряду несколько элементов — берём самый близкий по горизонтали к текущему
      let bestDist = Infinity;
      for (const { el, rect } of rowBand) {
        const tx = rect.left + rect.width / 2;
        const hOverlap = Math.max(0, Math.min(fromRect.right, rect.right) - Math.max(fromRect.left, rect.left));
        const dist = hOverlap > 0 ? Math.abs(tx - fx) * 0.2 : Math.abs(tx - fx);
        if (dist < bestDist) {
          bestDist = dist;
          best = el;
        }
      }
    }
  } else {
    const excludeSidebar = !overlay && !isInSidebar(current) && (dir === 'up' || dir === 'down');
    // Episode tools sit above the card's centre. Reach them horizontally, not on every Up.
    const episodeColumn = tv && (dir === 'up' || dir === 'down') && current.matches('.watch-modal__episode-main');
    for (const el of candidates) {
      if (el === current) continue;
      if (episodeColumn && el.closest('.watch-modal__episode-tools')) continue;
      // Avoid forcing layout of nested buttons in content-visibility:auto cards.
      if (tv && el.parentElement?.closest('.ui-anime-card[role="button"], .ui-collection[role="button"], .collection-card[role="button"]')
        && !el.closest('.ui-popup-menu')) continue;
      const rect = el.getBoundingClientRect();
      const score = scoreCandidate(fromRect, rect, dir, requireRowOverlap);
      if (score !== null && score < bestScore) {
        if (excludeSidebar && isInSidebar(el)) continue;
        if (tv && (shouldSkipCandidate(el) || !isElementVisible(el, rect))) continue;
        if (clippedOnEntry(current, el, rect)) continue;
        bestScore = score;
        best = el;
      }
    }
  }

  if (best) {
    // Если между текущим элементом и следующим большой неинтерактивный пробел (текст, описание, статистика, обложка)
    // или следующий элемент за пределами экрана — сначала плавно листаем контейнер, чтобы пользователь мог всё прочитать
    const isSheetOverlay = Boolean(
      overlay && (overlay.classList.contains('ui-menu-sheet__panel') || overlay.classList.contains('ui-popup-menu')),
    );
    if (!isSheetOverlay && !isInSidebar(current) && !isInTitlebar(current) && (dir === 'down' || dir === 'up')) {
      const br = best.getBoundingClientRect();
      const gap = dir === 'down' ? br.top - fromRect.bottom : fromRect.top - br.bottom;
      if (dir === 'down' && (br.top > window.innerHeight - 60 || (gap > 240 && br.bottom > window.innerHeight - 20))) {
        if (scrollActiveContainer(280)) return true;
      } else if (dir === 'up' && (br.bottom < 60 || (gap > 240 && br.top < 40))) {
        if (scrollActiveContainer(-280)) return true;
      }
    }
    best = redirectToActiveTabIfEnteringTablist(current, best);
    best = redirectToStartIfEnteringRow(current, best, dir);
    return focusElement(best);
  }

  // Если дошли до самого верха контента — переходим в TitleBar (вкладки/фильтры)
  if (!overlay && dir === 'up' && !isInSidebar(current) && !isInTitlebar(current)) {
    const contentEl = document.getElementById('content');
    if (!contentEl || contentEl.scrollTop <= 24) {
      return focusTitlebar();
    }
    return scrollActiveContainer(-300);
  }

  // Если в контенте или TitleBar нажали Влево и слева ничего нет — открываем боковое меню
  // (если у раздела есть категории, сначала раскрываем меню и сразу ставим фокус на активную категорию)
  if (!overlay && dir === 'left' && !isInSidebar(current)) {
    const dock = get(titlebarPageDock);
    const hasSub = isTvMode() && Boolean(dock && ((dock.tabs && dock.tabs.length > 0) || (dock.actions && dock.actions.length > 0)));
    focusSidebar(false);
    if (hasSub) {
      requestAnimationFrame(() => {
        if (document.activeElement?.closest('.tv-sidebar__primary')) focusSidebar(true);
      });
    }
    return true;
  }

  // The update button is outside both the content grid and the sidebar. Only leave
  // those scopes at their lower edge, never while a modal is trapping focus.
  if ((!overlay || inAuthPage) && dir === 'down') {
    const update = document.querySelector<HTMLElement>('.update-bottom-bar');
    if (update && isElementVisible(update)) {
      if (!isInSidebar(current) && scrollActiveContainer(300)) return true;
      beforeUpdateBar = overlay ? null : current;
      return focusElement(update, { scroll: false });
    }
  }

  // Внутри левого меню у верхней/нижней границы не листаем страницу на фоне
  if (isInSidebar(current) && (dir === 'down' || dir === 'up')) {
    return true;
  }

  // Плавная докрутка у края списка
  if (dir === 'down' || dir === 'up') {
    return scrollActiveContainer(dir === 'down' ? 300 : -300);
  }

  return false;
}

export function activateFocused(): boolean {
  const current = getCurrentFocused();
  if (!current) {
    return ensureFocus();
  }
  if (isTypingElement(current)) {
    if (isTvMode()) {
      (current as HTMLInputElement | HTMLTextAreaElement).readOnly = false;
      delete current.dataset.tvBrowse;
      current.dataset.tvEditing = 'true';
      // Chromium WebView на Android TV не уведомляет IME, если focus() вызван на уже сфокусированном input
      current.blur();
      current.focus();
      current.click();
      showTvKeyboard();
      return true;
    }
    current.focus();
    return true;
  }
  if (current.matches('.ui-comment[data-nav-comment="true"]')) {
    return openFocusedOptions();
  }
  // Если в шторке опций заходим в подменю — запоминаем пункт, чтобы при возврате фокус вернулся на него
  if (current.classList.contains('ui-popup-menu__item') && current.querySelector('.ui-popup-menu__chevron')) {
    const key = getSheetItemKey(current);
    if (key) sheetFocusHistory.push(key);
  }
  current.click();
  return true;
}

export function switchActiveTabs(delta: -1 | 1): boolean {
  const overlay = getActiveOverlayScope();
  // Когда не открыт оверлей и на странице есть вкладки в $titlebarPageDock —
  // переключаем их напрямую (работает даже когда верхний TitleBar скрыт на ТВ!)
  if (!overlay) {
    const dock = get(titlebarPageDock);
    if (dock?.tabs && dock.tabs.length >= 2 && dock.onSelectTab) {
      let activeIdx = dock.tabs.findIndex((t) => t.id === dock.activeTabId);
      if (activeIdx < 0) activeIdx = 0;
      const nextTab = dock.tabs[(activeIdx + delta + dock.tabs.length) % dock.tabs.length];
      if (nextTab) {
        dock.onSelectTab(nextTab.id);
        if (get(navActive)) {
          lastContentFocused = null;
          pendingContentFocus = true;
          if (isTvMode()) requestAnimationFrame(() => focusMainContent());
          else window.setTimeout(() => focusMainContent(), 90);
        }
        return true;
      }
    }
  }

  const scope: ParentNode = overlay ?? document;
  // Сначала ищем настоящие вкладки страниц/панелей (TitleBar / IslandTabs), и только потом общие tablist,
  // исключая боковые карусели баннеров (.overview-spotlight__rail).
  const primaryLists = Array.from(scope.querySelectorAll<HTMLElement>(
    '.ui-island-tabs__track',
  )).filter(el => isElementVisible(el));
  const fallbackLists = Array.from(scope.querySelectorAll<HTMLElement>(
    '[role="tablist"]:not(.overview-spotlight__rail), .tabs, .bookmarks-tabs, .ui-tabs',
  )).filter(el => isElementVisible(el));
  const tabLists = [...primaryLists, ...fallbackLists];

  for (const list of tabLists) {
    const tabs = Array.from(list.querySelectorAll<HTMLElement>(
      '[role="tab"], button:not([disabled]), a[href]',
    )).filter(t => isElementVisible(t));
    if (tabs.length < 2) continue;

    let activeIdx = tabs.findIndex(
      (t) =>
        t.getAttribute('aria-selected') === 'true'
        || t.getAttribute('aria-current') === 'page'
        || t.classList.contains('ui-island-tabs__item--active')
        || t.classList.contains('pp-sections__chip--on')
        || t.classList.contains('active')
        || t.classList.contains('tab--active')
        || t.classList.contains('is-active'),
    );
    if (activeIdx < 0) activeIdx = 0;
    const nextIdx = (activeIdx + delta + tabs.length) % tabs.length;
    const target = tabs[nextIdx];
    if (target) {
      const cur = getCurrentFocused();
      const wasInTabs = cur ? list.contains(cur) : false;
      target.click();
      if (wasInTabs && get(navActive)) {
        focusElement(target, { block: 'nearest' });
      } else if (!overlay && get(navActive)) {
        lastContentFocused = null;
        if (isTvMode()) requestAnimationFrame(() => focusMainContent());
        else window.setTimeout(() => focusMainContent(), 90);
      }
      return true;
    }
  }
  return false;
}

export function scrollActiveContainer(deltaY: number): boolean {
  const overlay = getActiveOverlayScope();
  const el = getScrollableContainer(overlay);
  if (!el) return false;
  const max = Math.max(0, el.scrollHeight - el.clientHeight);
  const existing = smoothScrollY.get(el);
  const base = existing ? existing.target : el.scrollTop;
  if (deltaY > 0 && base >= max - 2) return false;
  if (deltaY < 0 && base <= 2) return false;
  window.dispatchEvent(new CustomEvent('anix:dismissTooltips'));
  animateScrollAxis(el, 'y', base + deltaY);
  return true;
}

export function dispatchControllerAction(
  action: ControllerActionName,
  source: 'gamepad' | 'remote' = 'remote',
): boolean {
  const ev = new CustomEvent<{ action: ControllerActionName; source: 'gamepad' | 'remote' }>(
    'anix:controllerAction',
    { detail: { action, source }, cancelable: true },
  );
  window.dispatchEvent(ev);
  return ev.defaultPrevented;
}

export function handleBackAction(source: 'gamepad' | 'remote' = 'remote'): boolean {
  const active = document.activeElement;
  if (finishTvEditing(active)) return true;
  if (active?.closest('.watch-lobby-sidebar, .watch-lobby-log, .fc-overlay') && !document.querySelector('.ui-popup-menu, .ui-menu-sheet')) {
    window.dispatchEvent(new CustomEvent('fluo:chatBack'));
    return true;
  }
  // Дать меню закрыть поиск или один вложенный уровень, а диалогу — свой список.
  // Иначе плеер перехватит Back и закроет все уровни или саму страницу.
  if (isPlayerActive() && !document.querySelector('[data-media-menu], .lobby-create-portal')) {
    if (dispatchControllerAction('back', source)) return true;
  }

  if (active instanceof HTMLElement && isTypingElement(active) && !active.matches('.watch-modal__episodes-search-input[data-tv-browse="true"]')) {
    active.blur();
    focusMainContent();
    return true;
  }

  const overlay = getActiveOverlayScope();
  // Capacitor Back and the TV remote both close just the open list.
  if (overlay?.matches('.ui-select__panel')) {
    const trigger = document.getElementById(overlay.getAttribute('aria-labelledby') || '');
    if (trigger instanceof HTMLButtonElement && trigger.getAttribute('aria-expanded') === 'true') {
      trigger.click();
      trigger.focus({ preventScroll: true });
      return true;
    }
  }
  if (overlay instanceof HTMLDialogElement && overlay.open) {
    overlay.close();
    return true;
  }
  if (overlay) {
    // Let the episode picker handle Back before the outer drawer closes on window.
    const target = overlay.closest('.watch-modal') ? overlay : window;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    return true;
  }

  const current = getCurrentFocused();
  if (current && isInSidebar(current)) {
    return focusMainContent();
  }

  const hashPath = (window.location.hash || '').replace(/^#/, '') || '/';
  const pathname = window.location.pathname || '/';
  const isRoot = hashPath === '/' && (pathname === '/' || pathname.endsWith('index.html'));
  if (isRoot && isTvMode()) {
    return focusSidebar();
  }

  goBack();
  return true;
}

// Lazy posters replace their placeholder on every newly visible row. Neither
// those leaf nodes nor the controller hints can contain a focusable overlay.
function isPassiveTvMutation(record: MutationRecord): boolean {
  if (record.target instanceof Element && record.target.closest('.controller-bar')) return true;
  if (record.type === 'attributes') return record.target instanceof HTMLImageElement;
  for (const nodes of [record.addedNodes, record.removedNodes]) {
    for (const node of nodes) {
      if (!(node instanceof Element) || node.childElementCount || !node.matches(
        'img[data-anix-img-fallback="managed"], .poster-image__preloader, .poster-image__fallback',
      )) return false;
    }
  }
  return true;
}

/**
 * Инициализирует глобальную пространственную навигацию и обработку пульта.
 */
export function initSpatialNavigation(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  syncInputModeDom();

  function mapKeyToVisual(e: KeyboardEvent): ControllerKeyId | null {
    if (e.key === 'Enter' || e.key === 'Select' || e.code === 'NumpadEnter') return 'confirm';
    if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || e.key === 'BrowserBack') return 'back';
    if (e.key === 'ArrowUp' || e.key === 'DPadUp') return 'up';
    if (e.key === 'ArrowDown' || e.key === 'DPadDown') return 'down';
    if (e.key === 'ArrowLeft' || e.key === 'DPadLeft') return 'left';
    if (e.key === 'ArrowRight' || e.key === 'DPadRight') return 'right';
    if (e.key === 'PageUp' || e.key === 'ChannelUp') return 'lb';
    if (e.key === 'PageDown' || e.key === 'ChannelDown') return 'rb';
    if (e.key === 'ContextMenu' || e.key === 'Menu') return 'options';
    if (e.key === 'Search' || e.key === 'BrowserSearch') return 'search';
    return null;
  }

  const onKeyUp = (e: KeyboardEvent) => {
    const vk = mapKeyToVisual(e);
    if (vk) setControllerKeyPressed(vk, false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const vk = mapKeyToVisual(e);
    if (vk && (isTvMode() || get(navActive))) {
      setControllerKeyPressed(vk, true);
    }

    const key = e.key;
    const code = e.code;
    const keyCode = e.keyCode;
    const targetEl = e.target instanceof HTMLElement ? e.target : null;
    const typing = isTypingElement(targetEl) && !(isTvMode() && targetEl?.dataset.tvEditing !== 'true');

    const isRemoteBack =
      key === 'GoBack'
      || key === 'BrowserBack'
      || key === 'XF86Back'
      || keyCode === 4
      || keyCode === 461
      || keyCode === 10009;
    const isRemoteMenu = key === 'ContextMenu' || key === 'Menu';
    const isRemoteSearch = key === 'Search' || key === 'BrowserSearch';
    const isRemoteHome = key === 'BrowserHome';
    const isChannelUp = key === 'ChannelUp' || key === 'PageUp';
    const isChannelDown = key === 'ChannelDown' || key === 'PageDown';

    const playerActive = isPlayerActive();
    if (playerActive) {
      if (key === 'MediaPlayPause' || key === 'MediaPlay' || key === 'MediaPause') {
        e.preventDefault();
        setInputMode('remote');
        dispatchControllerAction('playPause', 'remote');
        return;
      }
      if (key === 'MediaFastForward') {
        e.preventDefault();
        setInputMode('remote');
        dispatchControllerAction('seekForward', 'remote');
        return;
      }
      if (key === 'MediaRewind') {
        e.preventDefault();
        setInputMode('remote');
        dispatchControllerAction('seekBack', 'remote');
        return;
      }
      if (key === 'MediaTrackNext') {
        e.preventDefault();
        setInputMode('remote');
        dispatchControllerAction('nextEp', 'remote');
        return;
      }
      if (key === 'MediaTrackPrevious') {
        e.preventDefault();
        setInputMode('remote');
        dispatchControllerAction('prevEp', 'remote');
        return;
      }
    }

    if (isRemoteBack) {
      e.preventDefault();
      setInputMode('remote');
      handleBackAction('remote');
      return;
    }

    if (isRemoteMenu && !typing) {
      e.preventDefault();
      setInputMode('remote');
      focusSidebar();
      return;
    }

    if (isRemoteSearch && !typing) {
      e.preventDefault();
      setInputMode('remote');
      (window as unknown as { __anixOpenSearchDock?: boolean }).__anixOpenSearchDock = true;
      navigate('/search');
      if (!isTvMode()) window.setTimeout(() => openSearch(), 60);
      return;
    }

    if (isRemoteHome && !typing) {
      e.preventDefault();
      setInputMode('remote');
      navigate('/');
      return;
    }

    if ((isChannelUp || isChannelDown) && !typing && (isTvMode() || get(navActive))) {
      if (switchActiveTabs(isChannelUp ? -1 : 1)) {
        e.preventDefault();
        setInputMode('remote');
        return;
      }
    }

    if (key === 'Backspace' && !typing && (isTvMode() || get(navActive))) {
      e.preventDefault();
      handleBackAction('remote');
      return;
    }

    let dir: NavDirection | null = null;
    if (key === 'ArrowUp' || key === 'DPadUp' || keyCode === 19) dir = 'up';
    else if (key === 'ArrowDown' || key === 'DPadDown' || keyCode === 20) dir = 'down';
    else if (key === 'ArrowLeft' || key === 'DPadLeft' || keyCode === 21) dir = 'left';
    else if (key === 'ArrowRight' || key === 'DPadRight' || keyCode === 22) dir = 'right';

    if (dir) {
      // A keyboard tablist changes selection and focus together. A D-pad moves
      // focus independently and only activates a tab on OK.
      if (!isTvMode() && (key === 'ArrowLeft' || key === 'ArrowRight') &&
          targetEl?.matches(':is(.ui-island-tabs__item, .ui-tabs__tab, .pp-sections__chip)[role="tab"]')) return;
      if (!isTvMode() && (key === 'ArrowUp' || key === 'ArrowDown') &&
          targetEl?.matches('.mobile-arc-sheet__grip')) return;
      if (typing) {
        if (targetEl?.tagName === 'INPUT' && dir === 'down' && (isTvMode() || get(navActive))) {
          e.preventDefault();
          if (isTvMode()) {
            finishTvEditing(targetEl);
            moveFocus('down');
          } else {
            targetEl.blur();
            focusMainContent();
          }
        }
        return;
      }

      if (playerActive) {
        // На ПК (не ТВ) не трогаем стрелки клавиатуры в плеере — там работают собственные горячие клавиши (перемотка/громкость).
        if (!isTvMode()) return;
        if (!isPlayerOverlayVisible()) {
          if (dir === 'up' || dir === 'down') {
            e.preventDefault();
            setInputMode('remote');
            dispatchControllerAction('showControls', 'remote');
          }
          return;
        }
        const curEl = getCurrentFocused();
        if (curEl?.classList.contains('watch-page__progress-wrap') && (dir === 'left' || dir === 'right')) {
          e.preventDefault();
          setInputMode('remote');
          dispatchControllerAction(dir === 'left' ? 'seekBack' : 'seekForward', 'remote');
          return;
        }
        dispatchControllerAction('keepControls', 'remote');
      }

      const active = document.activeElement;
      const onInteractive = active instanceof HTMLElement && active !== document.body && active !== document.documentElement;
      if (!isTvMode() && !get(navActive) && !onInteractive) {
        return;
      }

      e.preventDefault();
      setInputMode('remote');
      moveFocus(dir);
      return;
    }

    if ((key === 'Select' || key === 'DPadCenter' || keyCode === 23 || code === 'NumpadEnter' || (key === 'Enter' && isTvMode())) && !typing) {
      setInputMode('remote');
      if (playerActive && !isPlayerOverlayVisible()) {
        e.preventDefault();
        dispatchControllerAction('playPause', 'remote');
        return;
      }
      const current = getCurrentFocused();
      if (current && (key === 'DPadCenter' || keyCode === 23 || (current.tagName !== 'A' && current.tagName !== 'BUTTON'))) {
        e.preventDefault();
        activateFocused();
      }
    }
  };

  let lastMouseX = -1;
  let lastMouseY = -1;
  const onPointerMove = (e: PointerEvent) => {
    if (isTvMode()) return;
    if (e.pointerType !== 'mouse') return;
    if (lastMouseX < 0) {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      return;
    }
    const dist = Math.hypot(e.clientX - lastMouseX, e.clientY - lastMouseY);
    if (dist > 16) {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (get(inputMode) !== 'pointer') {
        setInputMode('pointer');
        if (lastFocusedEl) {
          clearFocusMark(lastFocusedEl);
        }
      }
    }
  };

  const onNavigate = (e: Event) => {
    if (!isTvMode() && !get(navActive)) return;
    beforeUpdateBar = null;
    const detail = String((e as CustomEvent).detail ?? '');
    if (detail.startsWith('/search')) {
      pendingContentFocus = false;
      if (isTvMode()) requestAnimationFrame(() => openSearch());
      else window.setTimeout(() => openSearch(), 70);
      return;
    }
    // Если переход вызван из открытого ТВ-меню — не забираем фокус у меню
    // (TvSidebar сам переведёт фокус на категории/фильтры или закроет меню в контент).
    if (isTvMode() && document.querySelector('.tv-sidebar--expanded')) {
      lastContentFocused = null;
      return;
    }
    if (lastFocusedEl) {
      clearFocusMark(lastFocusedEl);
      lastFocusedEl = null;
    }
    if (document.activeElement instanceof HTMLElement && isInSidebar(document.activeElement)) {
      document.activeElement.blur();
    }
    lastContentFocused = null;
    pendingContentFocus = true;
    if (isTvMode()) {
      if (!overlayCheckRaf) overlayCheckRaf = requestAnimationFrame(syncOverlayFocus);
    } else {
      window.setTimeout(() => {
        if (!getActiveOverlayScope()) focusMainContent();
      }, 90);
    }
  };

  const onFocusIn = (e: FocusEvent) => {
    if (e.target instanceof HTMLElement && (isTvMode() || get(navActive))) {
      markFocused(e.target);
    }
  };

  let overlayCheckRaf = 0;
  const syncOverlayFocus = () => {
    overlayCheckRaf = 0;
    if (!isTvMode() && !get(navActive)) return;
    const overlay = getActiveOverlayScope();
    if (overlay !== lastOverlayEl) {
      const info = inspectOverlayInfo(overlay);
      activeOverlayInfo.set(info);
      refreshPageCapabilities(getCurrentFocused(), overlay);
      const prev = lastOverlayEl;
      lastOverlayEl = overlay;
      if (!overlay || !info?.isSheet) {
        sheetFocusHistory = [];
        lastSheetHeaderTitle = '';
        lastSheetInSubmenu = false;
      }
      if (overlay) {
        const cur = getCurrentFocused();
        if (!cur || !overlay.contains(cur)) {
          const saved = lastFocusedInOverlay.get(overlay) ?? null;
          if (saved && overlay.contains(saved) && isElementVisible(saved) && !shouldSkipCandidate(saved)) {
            focusElement(saved, { block: 'nearest' });
          } else {
            const watchPlay = overlay.classList.contains('watch-page')
              ? (overlay.querySelector<HTMLElement>('.watch-page__center-play-btn')
                ?? overlay.querySelector<HTMLElement>('.watch-page__play-btn'))
              : null;
            if (watchPlay && isElementVisible(watchPlay)) {
              focusElement(watchPlay, { block: 'nearest' });
            } else {
              const candidates = collectCandidates(overlay);
              const firstItem = candidates.find((el) => el.classList.contains('ui-popup-menu__item')) ?? candidates[0] ?? null;
              if (firstItem) focusElement(firstItem, { block: 'nearest' });
            }
          }
        }
      } else if (prev) {
        // The native dialog and the select restore their own trigger. Don't replace it
        // with the first page item when controller navigation is active.
        const restored = document.activeElement;
        if (prev instanceof HTMLDialogElement && restored instanceof HTMLElement && restored !== document.body && isElementVisible(restored)) return;
        if (prev.matches('.ui-select__panel') && restored?.matches('.ui-select__trigger')) return;
        focusMainContent();
      }
      return;
    }

    // Если страница догрузилась после перехода (скелетоны сменились реальными карточками) — ставим фокус на контент
    if (!overlay && pendingContentFocus) {
      focusMainContent();
      return;
    }

    if (!overlay) return;

    const info = inspectOverlayInfo(overlay);
    // Если внутри шторки сменился уровень (вошли в подменю или вернулись назад)
    if (info?.isSheet) {
      const titleNow = overlay.querySelector<HTMLElement>('.ui-menu-sheet__title')?.textContent?.trim() || '';
      const inSubNow = info.inSubmenu;
      const levelChanged = inSubNow !== lastSheetInSubmenu || titleNow !== lastSheetHeaderTitle;
      const wentBack = (lastSheetInSubmenu && !inSubNow) || (levelChanged && lastSheetInSubmenu && sheetFocusHistory.length > 0 && titleNow === '');
      lastSheetInSubmenu = inSubNow;
      lastSheetHeaderTitle = titleNow;

      const cur = document.activeElement as HTMLElement | null;
      if (levelChanged || !cur || !overlay.contains(cur) || !isElementVisible(cur)) {
        let target: HTMLElement | null = null;
        if (wentBack && sheetFocusHistory.length > 0) {
          const savedKey = sheetFocusHistory.pop() ?? '';
          target = findSheetItemByKey(overlay, savedKey);
        }
        if (!target) {
          const candidates = collectCandidates(overlay);
          target = candidates.find((el) => el.classList.contains('ui-popup-menu__item')) ?? candidates[0] ?? null;
        }
        if (target) focusElement(target, { block: 'nearest' });
      }
    } else if (overlay) {
      const cur = document.activeElement as HTMLElement | null;
      if (!cur || !inFocusScope(overlay, cur) || !isElementVisible(cur)) {
        const first = firstCandidate(overlay);
        if (first) focusElement(first, { block: 'nearest' });
      }
    }
  };

  let overlaySettleTimer: number | null = null;
  const observer = new MutationObserver(records => {
    if (!isTvMode() && !get(navActive)) return;
    if (isTvMode() && records.every(isPassiveTvMutation)) return;
    overlayNodes = null;
    pageTabLists = null;
    // Hidden player controls change as media progresses. They never need focus.
    if (isTvMode() && lastOverlayEl?.matches('.watch-page--chrome-hidden') &&
      records.every(record => record.target instanceof Element &&
        record.target.closest('.watch-page__gui-overlay') && record.type === 'attributes'
        && record.target.getAttribute('role') !== 'dialog')) return;
    if (!overlayCheckRaf) {
      overlayCheckRaf = requestAnimationFrame(syncOverlayFocus);
    }
    if (isTvMode()) return;
    if (overlaySettleTimer !== null) window.clearTimeout(overlaySettleTimer);
    overlaySettleTimer = window.setTimeout(() => {
      overlaySettleTimer = null;
      syncOverlayFocus();
    }, 120);
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-hidden', 'role', 'inert', 'open'] });

  const unsubDock = titlebarPageDock.subscribe(() => {
    if (!isTvMode() && !get(navActive)) return;
    refreshPageCapabilities();
  });

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('anix:navigate', onNavigate);
  document.addEventListener('focusin', onFocusIn, true);

  // Прямой мост от Android TV MainActivity.dispatchKeyEvent — обходим проглатывание D-pad в WebView
  const nativeTvKeyHandler = (key: string) => {
    setInputMode('remote');
    if (key === 'GoBack') {
      handleBackAction('remote');
      return;
    }
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const typing = isTypingElement(active) && !(isTvMode() && active?.dataset.tvEditing !== 'true');
    if (key === 'Select') {
      if (typing) return;
      if (isPlayerActive() && !isPlayerOverlayVisible()) {
        dispatchControllerAction('playPause', 'remote');
        return;
      }
      activateFocused();
      return;
    }
    const dir: NavDirection | null =
      key === 'ArrowUp' ? 'up'
        : key === 'ArrowDown' ? 'down'
          : key === 'ArrowLeft' ? 'left'
            : key === 'ArrowRight' ? 'right'
              : null;
    if (!dir) return;
    if (typing) {
      if (active?.tagName === 'INPUT' && dir === 'down') {
        finishTvEditing(active);
        moveFocus('down');
      }
      return;
    }
    if (isPlayerActive()) {
      if (!isPlayerOverlayVisible()) {
        if (dir === 'up' || dir === 'down') dispatchControllerAction('showControls', 'remote');
        else if (dir === 'left' || dir === 'right') dispatchControllerAction(dir === 'left' ? 'seekBack' : 'seekForward', 'remote');
        return;
      }
      const curEl = getCurrentFocused();
      if (curEl?.classList.contains('watch-page__progress-wrap') && (dir === 'left' || dir === 'right')) {
        dispatchControllerAction(dir === 'left' ? 'seekBack' : 'seekForward', 'remote');
        return;
      }
      dispatchControllerAction('keepControls', 'remote');
    }
    moveFocus(dir);
  };
  (window as unknown as { __anixTvKey?: (key: string) => void }).__anixTvKey = nativeTvKeyHandler;

  let initFocusTimer: number | null = null;
  if (isTvMode()) {
    initFocusTimer = window.setTimeout(() => {
      ensureFocus();
      refreshPageCapabilities();
    }, 260);
  }

  return () => {
    unsubDock();
    if (hintsFrame) cancelAnimationFrame(hintsFrame);
    hintsFrame = 0;
    if (initFocusTimer !== null) window.clearTimeout(initFocusTimer);
    if (overlaySettleTimer !== null) window.clearTimeout(overlaySettleTimer);
    if (overlayCheckRaf) cancelAnimationFrame(overlayCheckRaf);
    observer.disconnect();
    overlayNodes = null;
    pageTabLists = null;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('anix:navigate', onNavigate);
    document.removeEventListener('focusin', onFocusIn, true);
    const w = window as unknown as { __anixTvKey?: (key: string) => void };
    if (w.__anixTvKey === nativeTvKeyHandler) delete w.__anixTvKey;
  };
}
