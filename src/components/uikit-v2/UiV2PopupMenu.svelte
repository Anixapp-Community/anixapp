<script lang="ts">
  import type { Snippet } from 'svelte';
  import { scale, fly, fade } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { portal } from '../../actions/portal';
  import { sheetDrag, sheetPage } from '../../actions/sheet';
  import { uiv2CustomScroll } from '../../actions/uiv2CustomScroll';
  import { tick } from 'svelte';
  import { iconArrowLeft, iconCheck, iconChevronRight, iconSearch, iconX } from '../icons';
  import { isMobileMode } from '../../platform/mobile';
  import { isTvMode } from '../../platform/tv';
  import { scaledRect, shellViewport } from '../../utils/shell-viewport';
  import { inputMode, navActive } from '../../stores/input-mode';
  import UiV2Tooltip from './UiV2Tooltip.svelte';
  import UiV2Skeleton from './UiV2Skeleton.svelte';

  export type UiV2PopupMenuItemType = 'action' | 'toggle' | 'radio' | 'slider' | 'label';

  export type UiV2PopupMenuItem = {
    id: string;
    label: string;
    /** HTML иконки (например из icons.ts) */
    icon?: string;
    thumbnail?: string;
    blurThumbnail?: boolean;
    subtitle?: string;
    danger?: boolean;
    disabled?: boolean;
    /** Разделитель перед пунктом */
    dividerBefore?: boolean;
    /** Вложенное меню (hover → панель рядом) */
    children?: UiV2PopupMenuItem[];
    /** Широкая панель подменю (длинные названия и т.п.) */
    submenuWide?: boolean;
    /** Кастомное подменю через snippet submenuContent */
    customSubmenu?: boolean;
    /** @deprecated используйте children / customSubmenu */
    hasSubmenu?: boolean;
    type?: UiV2PopupMenuItemType;
    /** Состояние toggle / radio */
    checked?: boolean;
    /** Не закрывать меню после клика */
    keepOpen?: boolean;
    /** Текущее значение для type: slider */
    value?: number;
    min?: number;
    max?: number;
    step?: number;
    /** Подпись значения: у слайдера «1.00×», у обычного пункта — текущий выбор справа («Любой год») */
    valueText?: string;
    badgeText?: string;
    badgeTone?: 'accent';
    minLabel?: string;
    maxLabel?: string;
    /** Порог «быстрого» режима / предупреждения */
    warnAt?: number;
    warnText?: string;
    showReset?: boolean;
    resetValue?: number;
    resetLabel?: string;
    /** Кнопка справа от пункта (вне основного button — валидный HTML) */
    trailingIcon?: string;
    trailingLabel?: string;
    trailingActive?: boolean;
  };

  type Props = {
    open: boolean;
    /** clientX якоря */
    x: number;
    /** clientY якоря */
    y: number;
    items: UiV2PopupMenuItem[];
    /** 'point' — у курсора; 'anchor' — рядом с кнопкой (x/y = центр кнопки) */
    placement?: 'point' | 'anchor';
    /** Как выпадающий список: под кнопкой anchor (или над ней), вровень с её краем. x/y не используются. */
    dropdown?: boolean;
    onClose?: () => void;
    onSelect?: (id: string, item: UiV2PopupMenuItem) => void;
    /** Изменение toggle / radio */
    onCheckedChange?: (id: string, checked: boolean, item: UiV2PopupMenuItem) => void;
    /** Изменение slider */
    onValueChange?: (id: string, value: number, item: UiV2PopupMenuItem) => void;
    /** Кастомное содержимое подменю (для item.customSubmenu) */
    submenuContent?: Snippet<[UiV2PopupMenuItem]>;
    /** Произвольная шапка сверху панели (например карточка профиля с обложкой) */
    header?: Snippet;
    rootContent?: Snippet;
    /** Заголовок панели (как «10 серий») */
    title?: string;
    /** Кнопка лупы и поле фильтра по label */
    searchable?: boolean;
    searchPlaceholder?: string;
    searchInputMode?: 'text' | 'search' | 'numeric' | 'decimal';
    emptyLabel?: string;
    /** Шире обычного меню (длинные названия, слайдер на корне) */
    wide?: boolean;
    mediaMenu?: 'episodes' | 'dubbing' | 'sources' | 'settings' | 'chat';
    /** Триггер: клик по нему не считается click-outside */
    anchor?: HTMLElement | null;
    /** Клик по trailingIcon */
    onTrailingClick?: (id: string, item: UiV2PopupMenuItem) => void;
    /** Шторкой снизу и на ПК (на телефоне и планшете меню всегда шторка) */
    sheet?: boolean;
    /** На ПК шторка остаётся внутри ближайшего позиционированного окна (панель профиля), а не на всё окно приложения */
    sheetInPlace?: boolean;
    /** Строки под заголовком (мета объекта: «автор • дата», релиз…) — с чертой до пунктов */
    description?: string[];
    /** Скелетон вместо пунктов списка */
    loading?: boolean;
    /** Число строк скелетона */
    loadingRows?: number;
    /** Разрешить перетаскивание пунктов корневого списка для смены порядка */
    reorderable?: boolean;
    /** Вызывается при изменении порядка пунктов перетаскиванием */
    onReorder?: (orderedIds: string[]) => void;
  };

  let {
    open = false,
    x = 0,
    y = 0,
    items = [],
    placement = 'point',
    dropdown = false,
    onClose,
    onSelect,
    onCheckedChange,
    onValueChange,
    submenuContent,
    header,
    rootContent,
    title = '',
    searchable = false,
    searchPlaceholder = 'Поиск…',
    searchInputMode = 'text',
    emptyLabel = 'Нет результатов',
    wide = false,
    mediaMenu,
    anchor = null,
    onTrailingClick,
    sheet = false,
    sheetInPlace = false,
    description = [],
    loading = false,
    loadingRows = 7,
    reorderable = false,
    onReorder,
  }: Props = $props();

  let panelEl = $state<HTMLDivElement | null>(null);
  let subPanelEl = $state<HTMLDivElement | null>(null);
  let nestedPanelEl = $state<HTMLDivElement | null>(null);
  let left = $state(0);
  let top = $state(0);
  let originX = $state('50%');
  let originY = $state('0%');
  let openDown = $state(true);
  let openRight = $state(true);

  let openSubId = $state<string | null>(null);
  let subLeft = $state(0);
  let subTop = $state(0);
  let subOpenRight = $state(true);
  let openNestedSubId = $state<string | null>(null);
  let nestedLeft = $state(0);
  let nestedTop = $state(0);
  let nestedOpenRight = $state(true);
  let leavePopupTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSubHeight = 0;
  let lastSubPlaceId = '';
  let lastNestedHeight = 0;
  let lastNestedPlaceId = '';
  /** Курсор уже побывал на панели — после этого уход за пределы закрывает меню. */
  let pointerEnteredPopup = false;
  /** Не закрывать, пока тянут слайдер за пределы панели. */
  let pointerDownInside = false;

  const SUBMENU_GAP = 8;
  const LONG_SUBMENU_SEARCH_THRESHOLD = 12;
  const POPUP_HIT_PAD = 8;
  const POPUP_LEAVE_MS = 190;
  const CASCADE_CLOSE_MS = 115;
  const ANCHOR_BRIDGE_EXTRA = 18;
  const labelId = `uiv2-popup-menu-${Math.random().toString(36).slice(2, 9)}`;

  let searchOpen = $state(false);
  let searchQuery = $state('');
  let searchInputEl = $state<HTMLInputElement | null>(null);
  let subSearchQuery = $state('');
  let subSearchHidden = $state(false);
  let subSearchFocused = $state(false);
  let lastSubScrollTop = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;

  let dragId = $state<string | null>(null);
  let dragOffsetY = $state(0);
  let suppressNextClick = false;
  let cleanupDragListeners: (() => void) | null = null;

  const panelWide = $derived(wide || items.some((it) => it.type === 'slider'));
  const visibleItems = $derived(loading ? [] : filterMenuItems(items, searchQuery));
  const skeletonCount = $derived(Math.max(3, Math.min(12, Math.round(loadingRows) || 7)));
  const skeletonWidths = ['72%', '58%', '84%', '64%', '76%', '52%', '68%', '80%', '60%', '70%', '55%', '78%'];

  const activeSubItem = $derived(
    openSubId ? items.find((it) => it.id === openSubId) ?? null : null,
  );
  const subItems = $derived(activeSubItem?.children ?? []);
  const subHasSlider = $derived(subItems.some((it) => it.type === 'slider'));
  const subWide = $derived(!!activeSubItem?.submenuWide || subHasSlider || !!activeSubItem?.customSubmenu);
  const subCustom = $derived(!!activeSubItem?.customSubmenu && !!submenuContent);
  const subVisible = $derived(!!activeSubItem && (subItems.length > 0 || subCustom));
  const subSearchable = $derived(!subCustom && !subHasSlider && subItems.length > LONG_SUBMENU_SEARCH_THRESHOLD);
  const visibleSubItems = $derived(
    subSearchable && subSearchQuery.trim() ? filterMenuItems(subItems, subSearchQuery) : subItems,
  );

  $effect(() => {
    void openSubId;
    void open;
    subSearchQuery = '';
    subSearchHidden = false;
    subSearchFocused = false;
    lastSubScrollTop = 0;
  });

  function handleSubListScroll(e: Event) {
    if (!subSearchable || mediaMenu) return;
    const el = e.currentTarget as HTMLElement;
    const top = el.scrollTop;
    const delta = top - lastSubScrollTop;
    lastSubScrollTop = top;
    if (top <= 10 || subSearchFocused || subSearchQuery.trim().length > 0) {
      if (subSearchHidden) subSearchHidden = false;
      return;
    }
    if (delta > 6 && top > 28) {
      if (!subSearchHidden) subSearchHidden = true;
    } else if (delta < -6) {
      if (subSearchHidden) subSearchHidden = false;
    }
  }

  const activeNestedItem = $derived(
    openNestedSubId ? subItems.find((it) => it.id === openNestedSubId) ?? null : null,
  );
  const nestedItems = $derived(activeNestedItem?.children ?? []);
  const nestedCustom = $derived(!!activeNestedItem?.customSubmenu && !!submenuContent);
  const nestedWide = $derived(
    !!activeNestedItem?.submenuWide || nestedItems.some((it) => it.type === 'slider') || nestedCustom,
  );
  const nestedVisible = $derived(!!activeNestedItem && (nestedItems.length > 0 || nestedCustom));

  function itemHasSubmenu(item: UiV2PopupMenuItem): boolean {
    return !!(item.children?.length || item.customSubmenu || item.hasSubmenu);
  }

  function filterMenuItems(list: UiV2PopupMenuItem[], query: string): UiV2PopupMenuItem[] {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    const out: UiV2PopupMenuItem[] = [];
    let pendingLabel: UiV2PopupMenuItem | null = null;
    for (const item of list) {
      if (item.type === 'label') {
        pendingLabel = item;
        continue;
      }
      // В плеере id содержит внутреннюю позицию (часто с нуля), а не номер на экране.
      const hay = mediaMenu ? item.label : `${item.label} ${item.id}`;
      if (hay.toLowerCase().includes(q)) {
        if (pendingLabel) {
          out.push(pendingLabel);
          pendingLabel = null;
        }
        out.push(item);
      }
    }
    return out;
  }

  function resetSearch() {
    searchOpen = false;
    searchQuery = '';
  }

  // ── Телефон и планшет: то же меню шторкой снизу, подменю открываются внутри неё ──────────────
  function checkCompactViewport(): boolean {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth <= 900) return true;
    // При закреплённом чате кнопка может оказаться почти по центру.
    // Три панели: настройки (320), звук (224), эквалайзер (264) и три зазора.
    if (mediaMenu === 'settings' && open && anchor) {
      const { z, width } = shellViewport();
      const rect = scaledRect(anchor, z);
      if (Math.max(rect.right, width - rect.left) < 832) return true;
    }
    try {
      return window.matchMedia('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  }
  let compactViewport = $state(checkCompactViewport());
  $effect(() => {
    const sync = () => { compactViewport = checkCompactViewport(); };
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  });

  const controllerSheet = $derived(isTvMode() || $inputMode.startsWith('gamepad-'));
  const sheetMode = $derived(sheet || isMobileMode() || compactViewport || controllerSheet);
  const sheetStaysInPlace = $derived(sheetInPlace && !isMobileMode() && !compactViewport && !controllerSheet);

  function sheetHost(node: HTMLElement) {
    return sheetStaysInPlace ? undefined : portal(node);
  }

  function popupScroll(node: HTMLElement) {
    // В настройках плеера внешнее колесо перекрывало соседнее подменю.
    if (mediaMenu !== 'settings') return uiv2CustomScroll(node, { axis: 'y', viewportSelector: '.uiv2-popup-menu__list' });
  }
  let sheetEl = $state<HTMLDivElement | null>(null);
  let sheetBodyHeight = $state<number | null>(null);
  /** Куда листается уровень: 1 — вглубь, -1 — назад. */
  let sheetDir = $state<1 | -1>(1);

  const sheetLevel = $derived(openNestedSubId ?? openSubId ?? '');
  const sheetLevelItem = $derived(activeNestedItem ?? activeSubItem);

  function pushSheetLevel(item: UiV2PopupMenuItem) {
    sheetDir = 1;
    if (openSubId) openNestedSubId = item.id;
    else openSubId = item.id;
  }

  function popSheetLevel() {
    sheetDir = -1;
    if (openNestedSubId) openNestedSubId = null;
    else openSubId = null;
  }

  function onSheetBack() {
    const previous = sheetLevel;
    if (!previous) return onClose?.();
    popSheetLevel();
    if (mediaMenu && !$navActive && returnToTrigger) void focusLevel(previous);
  }

  async function toggleSearch() {
    searchOpen = !searchOpen;
    if (!searchOpen) {
      searchQuery = '';
      return;
    }
    await tick();
    searchInputEl?.focus({ preventScroll: !!mediaMenu });
    searchInputEl?.select();
  }

  function clearLeavePopupTimer() {
    if (leavePopupTimer != null) {
      clearTimeout(leavePopupTimer);
      leavePopupTimer = null;
    }
  }

  function closeNestedSubmenu() {
    openNestedSubId = null;
    lastNestedHeight = 0;
    lastNestedPlaceId = '';
  }

  function closeSubmenu() {
    closeNestedSubmenu();
    openSubId = null;
    lastSubHeight = 0;
    lastSubPlaceId = '';
  }

  type HitRect = { left: number; top: number; right: number; bottom: number };

  function inflateRect(r: DOMRect, pad: number): HitRect {
    return {
      left: r.left - pad,
      top: r.top - pad,
      right: r.right + pad,
      bottom: r.bottom + pad,
    };
  }

  function pointInRect(x: number, y: number, r: HitRect): boolean {
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  function corridorBetween(a: DOMRect, b: DOMRect): HitRect | null {
    const extra = 20;
    const top = Math.min(a.top, b.top) - extra;
    const bottom = Math.max(a.bottom, b.bottom) + extra;
    if (b.left >= a.right - 1) {
      return { left: a.right, right: b.left, top, bottom };
    }
    if (a.left >= b.right - 1) {
      return { left: b.right, right: a.left, top, bottom };
    }
    return null;
  }

  /** Вертикальный мост между триггером и панелью (зазор 6px при placement=anchor). */
  function verticalCorridor(a: DOMRect, b: DOMRect): HitRect | null {
    const extra = ANCHOR_BRIDGE_EXTRA;
    const left = Math.min(a.left, b.left) - extra;
    const right = Math.max(a.right, b.right) + extra;
    if (b.top >= a.bottom - 2) {
      return { left, right, top: a.bottom, bottom: b.top };
    }
    if (a.top >= b.bottom - 2) {
      return { left, right, top: b.bottom, bottom: a.top };
    }
    return null;
  }

  function panelHitRect(el: HTMLElement | null, pad: number): HitRect | null {
    if (!el) return null;
    const rect = inflateRect(el.getBoundingClientRect(), pad);
    const outRight = el.querySelector(':scope > .uiv2-scroll-area__v-track--popup-outside.uiv2-scroll-area__v-track--visible');
    const outLeft = el.querySelector(':scope > .uiv2-scroll-area__v-track--popup-outside-left.uiv2-scroll-area__v-track--visible');
    if (outRight) rect.right += 52;
    if (outLeft) rect.left -= 52;
    return rect;
  }

  /** Панель + подменю + вложенное подменю + якорь + зазоры + внешний скроллбар — переход не считается уходом. */
  function popupContainsPoint(x: number, y: number): boolean {
    if (typeof document !== 'undefined' && document.body.classList.contains('uiv2-scroll-dragging')) {
      return true;
    }
    const pad = POPUP_HIT_PAD;
    const panelRect = panelEl?.getBoundingClientRect();
    const subRect = openSubId && subPanelEl ? subPanelEl.getBoundingClientRect() : null;
    const nestedRect = openNestedSubId && nestedPanelEl ? nestedPanelEl.getBoundingClientRect() : null;
    const anchorRect = anchor?.getBoundingClientRect() ?? null;

    const panelHit = panelHitRect(panelEl, pad);
    const subHit = openSubId ? panelHitRect(subPanelEl, pad) : null;
    const nestedHit = openNestedSubId ? panelHitRect(nestedPanelEl, pad) : null;

    if (panelHit && pointInRect(x, y, panelHit)) return true;
    if (subHit && pointInRect(x, y, subHit)) return true;
    if (nestedHit && pointInRect(x, y, nestedHit)) return true;
    if (anchorRect && pointInRect(x, y, inflateRect(anchorRect, pad))) return true;

    if (panelRect && anchorRect) {
      const bridge = verticalCorridor(panelRect, anchorRect)
        || corridorBetween(panelRect, anchorRect);
      if (bridge && pointInRect(x, y, bridge)) return true;
    }

    if (panelRect && subRect) {
      const corridor = corridorBetween(panelRect, subRect)
        || verticalCorridor(panelRect, subRect);
      if (corridor && pointInRect(x, y, corridor)) return true;
    } else if (panelRect && openSubId) {
      const sidePad = SUBMENU_GAP + 16;
      const extended = inflateRect(panelRect, pad);
      if (subOpenRight) extended.right += sidePad;
      else extended.left -= sidePad;
      if (pointInRect(x, y, extended)) return true;
    }

    if (subRect && nestedRect) {
      const corridor = corridorBetween(subRect, nestedRect)
        || verticalCorridor(subRect, nestedRect);
      if (corridor && pointInRect(x, y, corridor)) return true;
    } else if (subRect && openNestedSubId) {
      const sidePad = SUBMENU_GAP + 16;
      const extended = inflateRect(subRect, pad);
      if (nestedOpenRight) extended.right += sidePad;
      else extended.left -= sidePad;
      if (pointInRect(x, y, extended)) return true;
    }
    return false;
  }

  function resetHoverTracking() {
    pointerEnteredPopup = false;
    pointerDownInside = false;
    clearLeavePopupTimer();
  }

  function scheduleClosePopup() {
    if (pointerDownInside || leavePopupTimer != null) return;
    leavePopupTimer = setTimeout(() => {
      leavePopupTimer = null;
      if (pointerDownInside) return;
      // Курсор мог успеть вернуться на кнопку / в зазор
      if (popupContainsPoint(lastPointerX, lastPointerY)) return;

      // Последовательное плавное закрытие: сначала вложенное подменю, затем родительское
      if (openNestedSubId) {
        closeNestedSubmenu();
        leavePopupTimer = setTimeout(() => {
          leavePopupTimer = null;
          if (pointerDownInside || popupContainsPoint(lastPointerX, lastPointerY)) return;
          if (openSubId) {
            closeSubmenu();
            leavePopupTimer = setTimeout(() => {
              leavePopupTimer = null;
              if (pointerDownInside || popupContainsPoint(lastPointerX, lastPointerY)) return;
              onClose?.();
            }, CASCADE_CLOSE_MS);
          } else {
            onClose?.();
          }
        }, CASCADE_CLOSE_MS);
        return;
      }

      if (openSubId) {
        closeSubmenu();
        leavePopupTimer = setTimeout(() => {
          leavePopupTimer = null;
          if (pointerDownInside || popupContainsPoint(lastPointerX, lastPointerY)) return;
          onClose?.();
        }, CASCADE_CLOSE_MS);
        return;
      }

      onClose?.();
    }, POPUP_LEAVE_MS);
  }

  async function place() {
    await tick();
    // В WebView клавиатура может сдвинуть и уменьшить видимую область без window.resize.
    const view = window.visualViewport;
    if (mediaMenu && sheetEl && !sheetStaysInPlace && view && view.scale === 1) {
      const { z } = shellViewport();
      sheetEl.style.setProperty('--menu-view-top', `${view.offsetTop / z}px`);
      sheetEl.style.setProperty('--menu-view-bottom', `${(window.innerHeight - view.height - view.offsetTop) / z}px`);
      return;
    }
    const el = panelEl;
    if (!el) return;
    const { z, width: vw, height: vh } = shellViewport();
    const pad = 8;
    const gap = 8;
    const r = (dropdown || placement === 'anchor') && anchor ? scaledRect(anchor, z) : null;
    if (mediaMenu && r) {
      const room = Math.max(vh - r.bottom, r.top) - gap - pad;
      el.style.setProperty('--menu-room', `${room}px`);
    }
    const w = el.offsetWidth || el.getBoundingClientRect().width / z;
    const h = el.offsetHeight || el.getBoundingClientRect().height / z;

    if (r) {
      openDown = vh - pad - r.bottom >= h + gap || vh - r.bottom >= r.top;
      openRight = vw - pad - r.left >= w;
      left = Math.max(pad, Math.min(openRight ? r.left : r.right - w, vw - pad - w));
      top = Math.max(pad, Math.min(openDown ? r.bottom + gap : r.top - gap - h, vh - pad - h));
      originX = `${Math.max(0, Math.min(100, ((r.left + r.width / 2 - left) / Math.max(1, w)) * 100))}%`;
      originY = openDown ? '0%' : '100%';
      return;
    }

    const px = x / z;
    const py = y / z;
    const spaceBelow = vh - pad - py;
    const spaceAbove = py - pad;
    const spaceRight = vw - pad - px;
    const spaceLeft = px - pad;

    const fitsBelow = spaceBelow >= h + gap;
    const fitsAbove = spaceAbove >= h + gap;
    let down: boolean;
    if (fitsBelow && fitsAbove) down = spaceBelow >= spaceAbove;
    else if (fitsBelow) down = true;
    else if (fitsAbove) down = false;
    else down = spaceBelow >= spaceAbove;

    const fitsRight = spaceRight >= w;
    const fitsLeft = spaceLeft >= w;
    let right: boolean;
    if (fitsRight && fitsLeft) right = spaceRight >= spaceLeft;
    else if (fitsRight) right = true;
    else if (fitsLeft) right = false;
    else right = spaceRight >= spaceLeft;

    openDown = down;
    openRight = right;

    let nextTop = down ? py + gap : py - gap - h;
    let nextLeft = right ? px : px - w;

    if (placement === 'anchor' && !down) {
      nextTop = py - gap - h;
    }

    nextLeft = Math.max(pad, Math.min(nextLeft, vw - pad - w));
    nextTop = Math.max(pad, Math.min(nextTop, vh - pad - h));

    left = nextLeft;
    top = nextTop;

    const ox = ((px - nextLeft) / Math.max(1, w)) * 100;
    const oy = ((py - nextTop) / Math.max(1, h)) * 100;
    originX = `${Math.max(0, Math.min(100, ox))}%`;
    originY = `${Math.max(0, Math.min(100, oy))}%`;
  }

  async function placeSubmenu(anchorEl: HTMLElement, itemId?: string) {
    await tick();
    const sub = subPanelEl;
    if (!sub) return;
    const { z, width: vw, height: vh } = shellViewport();
    const pad = 8;
    const gap = SUBMENU_GAP;
    const ar = scaledRect(anchorEl, z);
    const panelRect = panelEl ? scaledRect(panelEl, z) : undefined;
    const w = sub.offsetWidth || sub.getBoundingClientRect().width / z || 200;
    const h = sub.offsetHeight || sub.getBoundingClientRect().height / z || 120;

    const edgeLeft = panelRect?.left ?? ar.left;
    const edgeRight = panelRect?.right ?? ar.right;
    const spaceRight = vw - pad - edgeRight;
    const spaceLeft = edgeLeft - pad;
    const preferRight = spaceRight >= w + gap && spaceRight >= spaceLeft;
    subOpenRight = preferRight;

    let nextLeft = preferRight ? edgeRight + gap : edgeLeft - gap - w;

    const rowTop = (
      panelRect && (ar.top < panelRect.top - 24 || ar.top > panelRect.bottom + 24)
    ) ? panelRect.top : ar.top;
    let nextTop = rowTop - 4;

    const sameItem = !!itemId && lastSubPlaceId === itemId;
    if (sameItem && lastSubHeight > 0 && h <= lastSubHeight && subTop > 0) {
      nextTop = subTop;
    }

    nextLeft = Math.max(pad, Math.min(nextLeft, vw - pad - w));
    nextTop = Math.max(pad, Math.min(nextTop, vh - pad - h));

    subLeft = nextLeft;
    subTop = nextTop;
    lastSubHeight = h;
    if (itemId) lastSubPlaceId = itemId;
  }

  function openSubmenu(item: UiV2PopupMenuItem, rowEl: HTMLElement) {
    if (!itemHasSubmenu(item)) {
      closeSubmenu();
      return;
    }
    closeNestedSubmenu();
    openSubId = item.id;
    void placeSubmenu(rowEl, item.id);
    window.setTimeout(() => {
      if (openSubId === item.id) void placeSubmenu(rowEl, item.id);
    }, 200);
  }

  async function placeNestedSubmenu(anchorEl: HTMLElement, itemId?: string) {
    await tick();
    const nest = nestedPanelEl;
    const parent = subPanelEl;
    if (!nest || !parent) return;
    const { z, width: vw, height: vh } = shellViewport();
    const pad = 8;
    const gap = SUBMENU_GAP;
    const ar = scaledRect(anchorEl, z);
    const parentRect = scaledRect(parent, z);
    const mainRect = panelEl ? scaledRect(panelEl, z) : undefined;

    const edgeLeft = parentRect.left;
    const edgeRight = parentRect.right;
    const spaceRight = vw - pad - edgeRight;
    const spaceLeft = edgeLeft - pad;

    // Уводим третье меню в сторону от корневой панели (обычно влево у плеера).
    const mainCenter = mainRect ? (mainRect.left + mainRect.right) / 2 : Infinity;
    const parentCenter = (edgeLeft + edgeRight) / 2;
    const awayFromMainIsLeft = parentCenter <= mainCenter;
    if (mediaMenu) {
      const room = (awayFromMainIsLeft ? spaceLeft : spaceRight) - gap;
      nest.style.setProperty('--menu-side-room', `${room}px`);
    }
    const w = nest.offsetWidth || nest.getBoundingClientRect().width / z || 280;
    const h = nest.offsetHeight || nest.getBoundingClientRect().height / z || 200;
    let preferRight = awayFromMainIsLeft
      ? spaceRight >= w + gap && spaceLeft < w + gap
      : spaceRight >= w + gap && spaceRight >= spaceLeft;
    if (awayFromMainIsLeft && spaceLeft >= w + gap) preferRight = false;
    nestedOpenRight = preferRight;

    let nextLeft = preferRight ? edgeRight + gap : edgeLeft - gap - w;
    // Держим панель рядом со строкой-триггером (не «залипаем» на старый top после clamp).
    let nextTop = ar.top - 4;
    if (nextTop + h > vh - pad) {
      nextTop = Math.max(pad, vh - pad - h);
    }
    if (nextTop < pad) nextTop = pad;
    // Если clamp увёл панель вверх — хотя бы оставить триггер в зоне панели.
    if (ar.bottom < nextTop + 8) {
      nextTop = Math.max(pad, Math.min(ar.top - 4, vh - pad - h));
    }

    nextLeft = Math.max(pad, Math.min(nextLeft, vw - pad - w));
    nextTop = Math.max(pad, Math.min(nextTop, vh - pad - h));

    nestedLeft = nextLeft;
    nestedTop = nextTop;
    lastNestedHeight = h;
    if (itemId) lastNestedPlaceId = itemId;
  }

  function openNestedSubmenu(item: UiV2PopupMenuItem, rowEl: HTMLElement) {
    if (!itemHasSubmenu(item)) {
      closeNestedSubmenu();
      return;
    }
    openNestedSubId = item.id;
    void placeNestedSubmenu(rowEl, item.id);
    window.setTimeout(() => {
      if (openNestedSubId === item.id) void placeNestedSubmenu(rowEl, item.id);
    }, 200);
  }

  $effect(() => {
    if (!open) {
      closeSubmenu();
      resetSearch();
      resetHoverTracking();
      return;
    }

    left = x;
    top = y;
    if (mediaMenu) window.dispatchEvent(new CustomEvent('anix:dismissTooltips'));
    void place();

    let raf = 0;
    const schedule = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        void place();
      });
    };

    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    window.addEventListener('anix:uiZoomChanged', schedule);

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(schedule)
      : null;
    ro?.observe(document.documentElement);
    if (panelEl) ro?.observe(panelEl);

    void tick().then(() => {
      panelEl
        ?.querySelector<HTMLElement>('.uiv2-popup-menu__item--checked')
        ?.scrollIntoView({ block: 'nearest' });
    });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('anix:uiZoomChanged', schedule);
      ro?.disconnect();
    };
  });

  $effect(() => {
    if (!open) return;
    const count = visibleItems.length;
    const q = searchQuery;
    void count;
    void q;
    void place();
  });

  $effect(() => {
    if (!open || !openSubId || !subVisible) return;
    void left;
    void top;
    void tick().then(() => {
      const id = openSubId;
      if (!id) return;
      const row = panelEl?.querySelector<HTMLElement>(`[data-menu-id="${CSS.escape(id)}"]`);
      if (row) void placeSubmenu(row, id);
    });
  });

  $effect(() => {
    if (!open || !openSubId || !subPanelEl) return;
    const id = openSubId;
    const row = () => panelEl?.querySelector<HTMLElement>(`[data-menu-id="${CSS.escape(id)}"]`);
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          const el = row();
          if (el) void placeSubmenu(el, id);
        })
      : null;
    ro?.observe(subPanelEl);
    return () => ro?.disconnect();
  });

  $effect(() => {
    if (!open || !openNestedSubId || !nestedVisible) return;
    void subLeft;
    void subTop;
    void tick().then(() => {
      const id = openNestedSubId;
      if (!id) return;
      const row = subPanelEl?.querySelector<HTMLElement>(`[data-menu-id="${CSS.escape(id)}"]`);
      if (row) void placeNestedSubmenu(row, id);
    });
  });

  $effect(() => {
    if (!open || !openNestedSubId || !nestedPanelEl) return;
    const id = openNestedSubId;
    const row = () => subPanelEl?.querySelector<HTMLElement>(`[data-menu-id="${CSS.escape(id)}"]`);
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          const el = row();
          if (el) void placeNestedSubmenu(el, id);
        })
      : null;
    ro?.observe(nestedPanelEl);
    return () => ro?.disconnect();
  });

  const trigger = $derived(anchor?.matches('button') ? anchor : anchor?.querySelector('button'));

  function currentLevel() {
    if (sheetMode) return sheetEl?.querySelector<HTMLElement>('.uiv2-menu-sheet__page:not([inert])');
    if (openNestedSubId) return nestedPanelEl;
    return openSubId ? subPanelEl : panelEl;
  }

  async function focusLevel(previous?: string) {
    await tick();
    const level = currentLevel();
    if (!open || !level) return;
    const row = previous && level.querySelector<HTMLElement>(`[data-menu-id="${CSS.escape(previous)}"]`);
    const target = row || level.querySelector<HTMLElement>('[aria-checked="true"]:enabled, input[type="radio"]:checked:enabled')
      || level.querySelector<HTMLElement>('[data-menu-id]:enabled, input[type="range"]:enabled, input[role="switch"]:enabled')
      || level.querySelector<HTMLElement>('button:enabled');
    target?.focus();
  }

  let returnToTrigger = false;
  $effect(() => {
    if (!open || !mediaMenu || loading || !trigger) return;
    const opener = trigger;
    returnToTrigger = $navActive || opener.matches(':focus-visible');
    if (returnToTrigger) void focusLevel();
    return () => {
      if (returnToTrigger && (document.activeElement === document.body || document.activeElement?.closest('[data-media-menu]'))) {
        opener.focus({ preventScroll: true });
      }
    };
  });

  function moveInMenu(e: KeyboardEvent) {
    const target = e.target;
    const search = target instanceof HTMLInputElement && target.type === 'search';
    if (!(target instanceof HTMLButtonElement) && !search) return;
    const level = currentLevel();
    // У шторки строка поиска и «Назад» живут в общей шапке, вне страницы уровня.
    if (!level || (target !== trigger && !(sheetMode ? sheetEl : level)?.contains(target))) return;
    if (e.key === 'ArrowRight' && target.hasAttribute('aria-haspopup')) {
      const item = (openSubId ? subItems : items).find(it => it.id === target.dataset.menuId);
      if (!item) return;
      e.preventDefault();
      // В отличие от Enter, стрелка раскрывает эквалайзер без переключения звука.
      enterSubmenu(item, target);
      void focusLevel();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const rows = [...level.querySelectorAll<HTMLElement>('[data-menu-id]:enabled')];
    if (!rows.length) return;
    e.preventDefault();
    const index = rows.indexOf(target);
    if (e.key === 'Home') rows[0].focus();
    else if (e.key === 'End') rows[rows.length - 1].focus();
    else if (e.key === 'ArrowDown') rows[(index + 1) % rows.length].focus();
    else rows[index <= 0 ? rows.length - 1 : index - 1].focus();
  }

  function onSearchKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && subSearchQuery) {
      e.preventDefault();
      subSearchQuery = '';
    } else if (mediaMenu && !e.isComposing && ['Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      return;
    }
    e.stopPropagation();
  }

  function onWindowKeydown(e: KeyboardEvent) {
    if (!open) return;
    const keyboard = mediaMenu && !$navActive;
    if (keyboard && !e.isComposing) returnToTrigger = true;
    const back = keyboard && e.key === 'ArrowLeft' && openSubId && !(e.target instanceof HTMLInputElement);
    if (e.key === 'Escape' || back) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (searchOpen) {
        if (keyboard) (sheetEl ?? panelEl)?.querySelector<HTMLButtonElement>('.uiv2-popup-menu__header-btn')?.focus();
        resetSearch();
        return;
      }
      if (sheetMode) {
        onSheetBack();
        return;
      }
      const previous = sheetLevel;
      if (openNestedSubId) closeNestedSubmenu();
      else if (openSubId) closeSubmenu();
      else onClose?.();
      if (keyboard && previous) void focusLevel(previous);
    } else if (keyboard) moveInMenu(e);
  }

  function onWindowPointerDown(e: PointerEvent) {
    returnToTrigger = false;
    if (!open || sheetMode) return;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    const t = e.target;
    if (t instanceof Node) {
      if (panelEl?.contains(t) || subPanelEl?.contains(t) || nestedPanelEl?.contains(t)) {
        pointerDownInside = true;
        pointerEnteredPopup = true;
        clearLeavePopupTimer();
        return;
      }
      if (anchor?.contains(t)) {
        pointerEnteredPopup = true;
        clearLeavePopupTimer();
        return;
      }
    }
    onClose?.();
  }

  function onWindowPointerMove(e: PointerEvent) {
    if (!open || sheetMode) return;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    if (popupContainsPoint(e.clientX, e.clientY)) {
      pointerEnteredPopup = true;
      clearLeavePopupTimer();
      return;
    }
    if (!pointerEnteredPopup || pointerDownInside) return;
    scheduleClosePopup();
  }

  function onWindowPointerUp(e: PointerEvent) {
    pointerDownInside = false;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    if (!open || sheetMode || !pointerEnteredPopup) return;
    if (popupContainsPoint(e.clientX, e.clientY)) {
      clearLeavePopupTimer();
      return;
    }
    scheduleClosePopup();
  }

  function shouldKeepOpen(item: UiV2PopupMenuItem): boolean {
    if (item.keepOpen != null) return item.keepOpen;
    return item.type === 'toggle' || item.type === 'radio' || item.type === 'slider';
  }

  function enterSubmenu(item: UiV2PopupMenuItem, row: HTMLElement) {
    if (sheetMode) pushSheetLevel(item);
    else if (subPanelEl?.contains(row)) openNestedSubmenu(item, row);
    else openSubmenu(item, row);
  }

  function handleItemClick(item: UiV2PopupMenuItem, e: MouseEvent) {
    if (suppressNextClick) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (item.disabled || item.type === 'label') return;
    const row = e.currentTarget as HTMLElement;
    if (itemHasSubmenu(item)) {
      enterSubmenu(item, row);
      if (mediaMenu && e.detail === 0 && !$navActive) void focusLevel();
      if (item.type === 'radio') {
        onCheckedChange?.(item.id, true, item);
        onSelect?.(item.id, item);
        if (!shouldKeepOpen(item)) onClose?.();
      } else if (item.type === 'toggle') {
        const next = !item.checked;
        onCheckedChange?.(item.id, next, item);
        onSelect?.(item.id, item);
        if (!shouldKeepOpen(item)) onClose?.();
      }
      return;
    }

    if (item.type === 'toggle') {
      const next = !item.checked;
      onCheckedChange?.(item.id, next, item);
      onSelect?.(item.id, item);
      if (!shouldKeepOpen(item)) onClose?.();
      return;
    }

    if (item.type === 'radio') {
      onCheckedChange?.(item.id, true, item);
      onSelect?.(item.id, item);
      if (!shouldKeepOpen(item)) onClose?.();
      // В шторке нет соседней панели с выбором: после ответа возвращаемся на уровень выше
      else if (sheetMode && openSubId && item.keepOpen == null) onSheetBack();
      return;
    }

    if (item.type === 'slider') return;

    onSelect?.(item.id, item);
    if (!shouldKeepOpen(item)) onClose?.();
  }

  function showChevron(item: UiV2PopupMenuItem): boolean {
    return itemHasSubmenu(item);
  }

  function sliderMin(item: UiV2PopupMenuItem): number {
    return item.min ?? 0;
  }

  function sliderMax(item: UiV2PopupMenuItem): number {
    return item.max ?? 1;
  }

  function sliderStep(item: UiV2PopupMenuItem): number {
    return item.step ?? 0.05;
  }

  function sliderValue(item: UiV2PopupMenuItem): number {
    const min = sliderMin(item);
    const max = sliderMax(item);
    const raw = item.value ?? item.resetValue ?? min;
    return Math.min(max, Math.max(min, raw));
  }

  function sliderFillPercent(item: UiV2PopupMenuItem): number {
    const min = sliderMin(item);
    const max = sliderMax(item);
    const span = max - min;
    if (span <= 0) return 0;
    return ((sliderValue(item) - min) / span) * 100;
  }

  function sliderWarnPercent(item: UiV2PopupMenuItem): number | null {
    if (item.warnAt == null) return null;
    const min = sliderMin(item);
    const max = sliderMax(item);
    const span = max - min;
    if (span <= 0) return null;
    return ((item.warnAt - min) / span) * 100;
  }

  function sliderIsFast(item: UiV2PopupMenuItem): boolean {
    return item.warnAt != null && sliderValue(item) > item.warnAt;
  }

  function sliderCanReset(item: UiV2PopupMenuItem): boolean {
    if (!item.showReset) return false;
    const reset = item.resetValue ?? 1;
    return Math.abs(sliderValue(item) - reset) > 1e-6;
  }

  function emitSliderValue(item: UiV2PopupMenuItem, next: number) {
    if (item.disabled) return;
    const min = sliderMin(item);
    const max = sliderMax(item);
    const step = sliderStep(item);
    const stepped = Math.round(next / step) * step;
    const clamped = Math.min(max, Math.max(min, Number(stepped.toFixed(4))));
    onValueChange?.(item.id, clamped, item);
    onSelect?.(item.id, item);
  }

  function onSliderInput(item: UiV2PopupMenuItem, e: Event) {
    e.stopPropagation();
    emitSliderValue(item, Number((e.target as HTMLInputElement).value));
  }

  function stepSlider(item: UiV2PopupMenuItem, dir: -1 | 1) {
    emitSliderValue(item, sliderValue(item) + dir * sliderStep(item));
  }

  function resetSlider(item: UiV2PopupMenuItem) {
    emitSliderValue(item, item.resetValue ?? 1);
  }

  function onTrailing(item: UiV2PopupMenuItem, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (item.disabled) return;
    onTrailingClick?.(item.id, item);
  }

  function startReorderDrag(item: UiV2PopupMenuItem, e: PointerEvent) {
    if (!reorderable || !onReorder || searchQuery.trim() || item.disabled || e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('.uiv2-popup-menu__trailing, .uiv2-popup-menu__trailing-tip')) return;

    const rowEl = (e.currentTarget as HTMLElement | null)?.closest('li');
    const stepH = Math.max(28, rowEl?.getBoundingClientRect().height ?? 38);
    let anchorY = e.clientY;
    let started = false;

    cleanupDragListeners?.();

    const onMove = (ev: PointerEvent) => {
      const rawDy = ev.clientY - anchorY;
      if (!started) {
        if (Math.abs(rawDy) < 5) return;
        started = true;
        dragId = item.id;
        pointerDownInside = true;
        suppressNextClick = true;
        clearLeavePopupTimer();
      }

      ev.preventDefault();
      let dy = ev.clientY - anchorY;
      const curList = visibleItems.map((it) => it.id);
      let idx = curList.indexOf(item.id);
      if (idx === -1) return;

      let moved = false;
      while (dy > stepH * 0.5 && idx < curList.length - 1) {
        [curList[idx], curList[idx + 1]] = [curList[idx + 1], curList[idx]];
        idx += 1;
        anchorY += stepH;
        dy = ev.clientY - anchorY;
        moved = true;
      }
      while (dy < -stepH * 0.5 && idx > 0) {
        [curList[idx], curList[idx - 1]] = [curList[idx - 1], curList[idx]];
        idx -= 1;
        anchorY -= stepH;
        dy = ev.clientY - anchorY;
        moved = true;
      }
      if (moved) {
        onReorder(curList);
      }
      dragOffsetY = dy;
    };

    const finish = () => {
      cleanupDragListeners?.();
      cleanupDragListeners = null;
      if (started) {
        dragId = null;
        dragOffsetY = 0;
        pointerDownInside = false;
        window.setTimeout(() => {
          suppressNextClick = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', finish, { once: true });
    window.addEventListener('pointercancel', finish, { once: true });
    cleanupDragListeners = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }

  $effect(() => {
    if (!open) {
      cleanupDragListeners?.();
      cleanupDragListeners = null;
      dragId = null;
      dragOffsetY = 0;
      suppressNextClick = false;
    }
  });
</script>

{#snippet menuRow(item: UiV2PopupMenuItem, opts?: { root?: boolean })}
  {#if item.dividerBefore}
    <li class="uiv2-popup-menu__divider" role="separator"></li>
  {/if}

  {#if item.type === 'label'}
    <li class="uiv2-popup-menu__section" role="presentation">
      <span class="uiv2-popup-menu__section-label">{item.label}</span>
    </li>
  {:else if item.type === 'slider'}
    {@const val = sliderValue(item)}
    {@const fill = sliderFillPercent(item)}
    {@const warnPct = sliderWarnPercent(item)}
    {@const fast = sliderIsFast(item)}
    <li role="none">
      <div
        class="uiv2-popup-menu__slider"
        class:uiv2-popup-menu__slider--fast={fast}
        class:uiv2-popup-menu__slider--disabled={item.disabled}
        role="group"
        aria-label={item.label}
      >
        <div class="uiv2-popup-menu__slider-head">
          <span class="uiv2-popup-menu__slider-title">{item.label}</span>
          {#if item.showReset}
            <button
              type="button"
              class="uiv2-popup-menu__slider-reset"
              disabled={item.disabled || !sliderCanReset(item)}
              onclick={(e) => {
                e.stopPropagation();
                resetSlider(item);
              }}
            >{item.resetLabel ?? 'Сброс'}</button>
          {/if}
        </div>

        <div class="uiv2-popup-menu__slider-value">
          {item.valueText ?? String(val)}
        </div>

        <div class="uiv2-popup-menu__slider-row">
          <button
            type="button"
            class="uiv2-popup-menu__slider-step"
            aria-label="Уменьшить"
            disabled={item.disabled || val <= sliderMin(item)}
            onclick={(e) => {
              e.stopPropagation();
              stepSlider(item, -1);
            }}
          >−</button>
          <div
            class="uiv2-popup-menu__slider-track"
          >
            <span class="uiv2-popup-menu__slider-rail" aria-hidden="true">
              {#if fast && warnPct != null}
                <span
                  class="uiv2-popup-menu__slider-fill"
                  style={`width:${warnPct}%`}
                ></span>
                <span
                  class="uiv2-popup-menu__slider-fill uiv2-popup-menu__slider-fill--warn"
                  style={`left:${warnPct}%;width:${Math.max(0, fill - warnPct)}%`}
                ></span>
              {:else}
                <span
                  class="uiv2-popup-menu__slider-fill"
                  style={`width:${fill}%`}
                ></span>
              {/if}
            </span>
            <input
              type="range"
              class="uiv2-popup-menu__slider-input"
              min={sliderMin(item)}
              max={sliderMax(item)}
              step={sliderStep(item)}
              value={val}
              disabled={item.disabled}
              aria-label={item.label}
              aria-valuemin={sliderMin(item)}
              aria-valuemax={sliderMax(item)}
              aria-valuenow={val}
              aria-valuetext={item.valueText ?? String(val)}
              oninput={(e) => onSliderInput(item, e)}
              onclick={(e) => e.stopPropagation()}
              onpointerdown={(e) => e.stopPropagation()}
            />
          </div>
          <button
            type="button"
            class="uiv2-popup-menu__slider-step"
            aria-label="Увеличить"
            disabled={item.disabled || val >= sliderMax(item)}
            onclick={(e) => {
              e.stopPropagation();
              stepSlider(item, 1);
            }}
          >+</button>
        </div>

        <div class="uiv2-popup-menu__slider-ends" aria-hidden="true">
          <span>{item.minLabel ?? `${sliderMin(item)}`}</span>
          <span>{item.maxLabel ?? `${sliderMax(item)}`}</span>
        </div>

        {#if fast && item.warnText}
          <p class="uiv2-popup-menu__slider-warn" role="status">{item.warnText}</p>
        {/if}
      </div>
    </li>
  {:else}
    {@const isReorderable = !!opts?.root && reorderable && !!onReorder && !searchQuery.trim() && !item.disabled}
    {@const isDragging = isReorderable && dragId === item.id}
    <li
      role="none"
      class="uiv2-popup-menu__row"
      class:uiv2-popup-menu__row--reorderable={isReorderable}
      class:uiv2-popup-menu__row--dragging={isDragging}
      style:transform={isDragging ? `translate3d(0, ${dragOffsetY}px, 0)` : undefined}
      onpointerdown={isReorderable ? (e) => startReorderDrag(item, e) : undefined}
    >
      <button
        type="button"
        class="uiv2-popup-menu__item"
        class:uiv2-popup-menu__item--danger={item.danger}
        class:uiv2-popup-menu__item--active={
          (opts?.root && openSubId === item.id) || (!opts?.root && openNestedSubId === item.id)
        }
        class:uiv2-popup-menu__item--checked={!!item.checked}
        data-menu-id={item.id}
        role={item.type === 'toggle' ? 'menuitemcheckbox' : item.type === 'radio' ? 'menuitemradio' : 'menuitem'}
        aria-checked={item.type === 'toggle' || item.type === 'radio' ? !!item.checked : undefined}
        aria-haspopup={itemHasSubmenu(item) ? 'menu' : undefined}
        aria-expanded={
          itemHasSubmenu(item)
            ? (opts?.root ? openSubId === item.id : openNestedSubId === item.id)
            : undefined
        }
        disabled={item.disabled}
        onmouseenter={(e) => {
          if (sheetMode || dragId) return;
          if (opts?.root) {
            if (itemHasSubmenu(item)) openSubmenu(item, e.currentTarget as HTMLElement);
            else closeSubmenu();
            return;
          }
          // Вложенная панель: не закрывать при наведении на обычные radio/action —
          // иначе диагональный путь к третьему меню пересекает соседей и гасит его.
          if (itemHasSubmenu(item)) openNestedSubmenu(item, e.currentTarget as HTMLElement);
        }}
        onclick={(e) => handleItemClick(item, e)}
      >
        {#if isReorderable}
          <span class="uiv2-popup-menu__grip" aria-hidden="true">
            <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
              <circle cx="3" cy="3" r="1.15" />
              <circle cx="7" cy="3" r="1.15" />
              <circle cx="3" cy="7" r="1.15" />
              <circle cx="7" cy="7" r="1.15" />
              <circle cx="3" cy="11" r="1.15" />
              <circle cx="7" cy="11" r="1.15" />
            </svg>
          </span>
        {/if}
        {#if item.thumbnail}
          <span class="uiv2-popup-menu__thumbnail" class:uiv2-popup-menu__thumbnail--blur={item.blurThumbnail}>
            <img src={item.thumbnail} alt="" loading="lazy" decoding="async" />
          </span>
        {:else if item.icon}
          <span class="uiv2-popup-menu__icon" aria-hidden="true">{@html item.icon}</span>
        {:else if item.type === 'radio'}
          <span
            class="uiv2-popup-menu__icon"
            class:uiv2-popup-menu__icon--check={item.checked}
            aria-hidden="true"
          >
            {#if item.checked}
              {@html iconCheck(16)}
            {/if}
          </span>
        {:else}
          <span class="uiv2-popup-menu__icon uiv2-popup-menu__icon--empty" aria-hidden="true"></span>
        {/if}
        {#if item.subtitle}
          <span class="uiv2-popup-menu__copy">
            <span class="uiv2-popup-menu__label">{item.label}</span>
            <span class="uiv2-popup-menu__subtitle">{item.subtitle}</span>
          </span>
        {:else}
          <span class="uiv2-popup-menu__label">{item.label}</span>
        {/if}
        {#if item.type === 'radio' && item.checked && (item.icon || item.thumbnail)}
          <span class="uiv2-popup-menu__icon uiv2-popup-menu__icon--check" aria-hidden="true">
            {@html iconCheck(16)}
          </span>
        {/if}
        {#if item.badgeText}
          <span class="uiv2-popup-menu__badge" class:uiv2-popup-menu__badge--accent={item.badgeTone === 'accent'}>{item.badgeText}</span>
        {/if}
        {#if item.valueText}
          <span class="uiv2-popup-menu__value">{item.valueText}</span>
        {/if}
        {#if item.type === 'toggle'}
          <span
            class="uiv2-popup-menu__switch"
            class:uiv2-popup-menu__switch--on={item.checked}
            aria-hidden="true"
          >
            <span class="uiv2-popup-menu__switch-thumb"></span>
          </span>
        {:else if showChevron(item)}
          <span class="uiv2-popup-menu__chevron" aria-hidden="true">{@html iconChevronRight(14)}</span>
        {/if}
      </button>
      {#if item.trailingIcon}
        <UiV2Tooltip
          text={item.trailingLabel ?? ''}
          placement="top"
          showDelay={80}
          disabled={!item.trailingLabel || (!!mediaMenu && sheetMode)}
          class="uiv2-popup-menu__trailing-tip"
        >
          <button
            type="button"
            class="uiv2-popup-menu__trailing"
            class:uiv2-popup-menu__trailing--active={!!item.trailingActive}
            aria-label={item.trailingLabel ?? 'Дополнительно'}
            disabled={item.disabled}
            onclick={(e) => onTrailing(item, e)}
          >
            {@html item.trailingIcon}
          </button>
        </UiV2Tooltip>
      {/if}
    </li>
  {/if}
{/snippet}

{#snippet menuDescription()}
  {#if description.length && !sheetLevelItem}
    <div class="uiv2-popup-menu__desc">
      {#each description as line, i (i)}
        <span class="uiv2-popup-menu__desc-line">{line}</span>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet menuHeader()}
  <div class="uiv2-popup-menu__header-slot">
    {#if searchOpen}
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:this={searchInputEl}
        class="uiv2-popup-menu__search-input"
        type="search"
        inputmode={searchInputMode}
        aria-label={mediaMenu ? searchPlaceholder : undefined}
        placeholder={searchPlaceholder}
        autocomplete="off"
        spellcheck="false"
        bind:value={searchQuery}
        onclick={(e) => e.stopPropagation()}
        onkeydown={onSearchKeydown}
        in:fly={{ x: 20, duration: 180, easing: cubicOut, opacity: 0 }}
        out:fade={{ duration: 100 }}
      />
    {:else if title}
      <span
        class="uiv2-popup-menu__header-title"
        in:fade={{ duration: 140 }}
        out:fly={{ x: -8, duration: 120, easing: cubicOut }}
      >{title}</span>
    {/if}
  </div>
  {#if searchable}
    <button
      type="button"
      class="uiv2-popup-menu__header-btn"
      class:uiv2-popup-menu__header-btn--active={searchOpen}
      aria-label={searchOpen ? 'Закрыть поиск' : 'Поиск'}
      aria-pressed={searchOpen}
      onclick={(e) => {
        e.stopPropagation();
        void toggleSearch();
      }}
    >{@html searchOpen ? iconX(16) : iconSearch(16)}</button>
  {/if}
{/snippet}

{#snippet rootRows()}
  {#if rootContent}
    <li role="presentation">{@render rootContent()}</li>
  {:else if loading}
    {#each Array.from({ length: skeletonCount }, (_, i) => i) as i (i)}
      <li class="uiv2-popup-menu__skeleton-row" role="presentation">
        <UiV2Skeleton tag="div" class="uiv2-popup-menu__skeleton-icon" rounded="md" />
        <div
          class="uiv2-popup-menu__skeleton-label-wrap"
          style={`width:${skeletonWidths[i % skeletonWidths.length]}`}
        >
          <UiV2Skeleton tag="div" class="uiv2-popup-menu__skeleton-label" rounded="sm" />
        </div>
      </li>
    {/each}
  {:else}
    {#each visibleItems as item (item.id)}
      {@render menuRow(item, { root: true })}
    {:else}
      <li class="uiv2-popup-menu__empty" role="presentation">{emptyLabel}</li>
    {/each}
  {/if}
{/snippet}

<!-- |global: многие экраны создают меню вместе с открытием, иначе шторка появлялась бы без анимации -->
{#if open && sheetMode}
  <div class="uiv2-menu-sheet" data-media-menu={mediaMenu} class:uiv2-menu-sheet--in-place={sheetStaysInPlace} use:sheetHost>
    <button
      type="button"
      class="uiv2-menu-sheet__scrim"
      aria-label="Закрыть"
      onclick={() => onClose?.()}
      transition:fade|global={{ duration: 200 }}
    ></button>
    <div
      bind:this={sheetEl}
      class="uiv2-menu-sheet__panel"
      role="menu"
      aria-label={sheetLevelItem?.label || title || 'Меню'}
      tabindex="-1"
      use:sheetDrag={{ panel: () => sheetEl, onClose: () => onClose?.() }}
      transition:fly|global={{ y: '100%', duration: 280, easing: cubicOut, opacity: 1 }}
    >
      <div
        class="uiv2-menu-sheet__head"
        class:uiv2-menu-sheet__head--has-header={Boolean(header) && !sheetLevelItem}
      >
        <span class="uiv2-menu-sheet__handle" aria-hidden="true"></span>
        {#if sheetLevelItem}
          <div class="uiv2-menu-sheet__bar">
            <button type="button" class="uiv2-menu-sheet__back" aria-label="Назад" onclick={onSheetBack}>
              {@html iconArrowLeft(22)}
            </button>
            <span class="uiv2-menu-sheet__title">{sheetLevelItem.label}</span>
          </div>
        {:else}
          {#if header}
            <div class="uiv2-menu-sheet__custom-header">
              {@render header()}
            </div>
          {/if}
          {#if title || searchable}
            <div class="uiv2-popup-menu__header uiv2-menu-sheet__bar">
              {@render menuHeader()}
            </div>
            {@render menuDescription()}
          {/if}
        {/if}
      </div>
      <div class="uiv2-menu-sheet__body" style:height={sheetBodyHeight == null ? undefined : `${sheetBodyHeight}px`}>
        {#key sheetLevel}
          <div
            class="uiv2-menu-sheet__page uiv2-scroll-area uiv2-scroll-area--y"
            use:uiv2CustomScroll={{ axis: 'y', viewportSelector: '.uiv2-menu-sheet__viewport', showOnScroll: true }}
            in:fly={{ x: sheetDir * 40, duration: 240, easing: cubicOut }}
            out:fly={{ x: sheetDir * -40, duration: 160, easing: cubicOut }}
          >
            <div class="uiv2-menu-sheet__viewport uiv2-scroll-area__viewport" use:sheetPage={(height) => { sheetBodyHeight = height; }}>
              <div class="uiv2-menu-sheet__inner">
                {#if sheetLevelItem?.customSubmenu && submenuContent}
                  {@render submenuContent(sheetLevelItem)}
                {:else}
                  <ul class="uiv2-menu-sheet__list">
                    {#if activeNestedItem}
                      {#each nestedItems as item (item.id)}
                        {@render menuRow(item)}
                      {/each}
                    {:else if activeSubItem}
                      {#if subSearchable}
                        <li class="uiv2-popup-menu__sub-search-row" role="presentation">
                          <div class="uiv2-popup-menu__sub-search">
                            <span class="uiv2-popup-menu__sub-search-icon" aria-hidden="true">{@html iconSearch(14)}</span>
                            <input
                              class="uiv2-popup-menu__sub-search-input"
                              type="search"
                              aria-label={mediaMenu ? 'Поиск' : undefined}
                              placeholder="Поиск…"
                              autocomplete="off"
                              spellcheck="false"
                              bind:value={subSearchQuery}
                              onclick={(e) => e.stopPropagation()}
                              onkeydown={onSearchKeydown}
                            />
                            {#if subSearchQuery}
                              <button
                                type="button"
                                class="uiv2-popup-menu__sub-search-clear"
                                aria-label="Очистить поиск"
                                onclick={(e) => {
                                  e.stopPropagation();
                                  subSearchQuery = '';
                                }}
                              >{@html iconX(13)}</button>
                            {/if}
                          </div>
                        </li>
                      {/if}
                      {#each visibleSubItems as item (item.id)}
                        {@render menuRow(item)}
                      {:else}
                        <li class="uiv2-popup-menu__empty" role="presentation">Ничего не найдено</li>
                      {/each}
                    {:else}
                      {@render rootRows()}
                    {/if}
                  </ul>
                {/if}
              </div>
            </div>
            <div class="uiv2-scroll-area__v-track" aria-hidden="true">
              <div class="uiv2-scroll-area__v-thumb"></div>
            </div>
          </div>
        {/key}
      </div>
    </div>
  </div>
{:else if open}
  <div class="uiv2-popup-menu" data-media-menu={mediaMenu} use:portal aria-hidden="false">
    <div
      bind:this={panelEl}
      class="uiv2-popup-menu__panel"
      class:uiv2-popup-menu__panel--up={!openDown}
      class:uiv2-popup-menu__panel--left={!openRight}
      class:uiv2-popup-menu__panel--wide={panelWide}
      class:uiv2-popup-menu__panel--has-header={Boolean(header)}
      class:uiv2-popup-menu__panel--bridge-right={!!openSubId && subOpenRight}
      class:uiv2-popup-menu__panel--bridge-left={!!openSubId && !subOpenRight}
      style={`left:${left}px;top:${top}px;transform-origin:${originX} ${originY};`}
      role="menu"
      aria-labelledby={labelId}
      tabindex="-1"
      transition:scale|global={{ duration: 170, start: 0.9, opacity: 0, easing: cubicOut }}
      onpointerenter={() => {
        pointerEnteredPopup = true;
        clearLeavePopupTimer();
      }}
    >
      <span id={labelId} class="uiv2-popup-menu__sr">{title || 'Меню'}</span>
      {#if header}
        {@render header()}
      {/if}
      {#if title || searchable}
        <div class="uiv2-popup-menu__header">
          {@render menuHeader()}
        </div>
        {@render menuDescription()}
      {/if}
      <div
        class="uiv2-popup-menu__scroll uiv2-scroll-area uiv2-scroll-area--y"
        use:popupScroll
      >
        <ul
          class="uiv2-popup-menu__list uiv2-scroll-area__viewport"
          class:uiv2-popup-menu__list--skeleton={loading}
          data-uiv2-scroll
          aria-busy={loading || undefined}
          aria-label={loading ? 'Загрузка…' : undefined}
        >
          {@render rootRows()}
        </ul>
        <div class="uiv2-scroll-area__v-track" aria-hidden="true">
          <div class="uiv2-scroll-area__v-thumb"></div>
        </div>
      </div>
    </div>

    {#if openSubId && activeSubItem && subVisible}
      <div
        bind:this={subPanelEl}
        class="uiv2-popup-menu__panel uiv2-popup-menu__panel--sub"
        class:uiv2-popup-menu__panel--sub-left={!subOpenRight}
        class:uiv2-popup-menu__panel--sub-wide={subWide}
        class:uiv2-popup-menu__panel--bridge-right={!!openNestedSubId && nestedOpenRight}
        class:uiv2-popup-menu__panel--bridge-left={!!openNestedSubId && !nestedOpenRight}
        style={`left:${subLeft}px;top:${subTop}px;`}
        role="menu"
        aria-label={mediaMenu ? activeSubItem.label : undefined}
        tabindex="-1"
        transition:scale|global={{ duration: 155, start: 0.92, opacity: 0, easing: cubicOut }}
        onpointerenter={() => {
          pointerEnteredPopup = true;
          clearLeavePopupTimer();
        }}
      >
        {#if subCustom && submenuContent}
          {@render submenuContent(activeSubItem)}
        {:else}
          {#if subSearchable}
            <div
              class="uiv2-popup-menu__sub-search-wrap"
              class:uiv2-popup-menu__sub-search-wrap--hidden={subSearchHidden}
            >
              <div class="uiv2-popup-menu__sub-search">
                <span class="uiv2-popup-menu__sub-search-icon" aria-hidden="true">{@html iconSearch(14)}</span>
                <input
                  class="uiv2-popup-menu__sub-search-input"
                  type="search"
                  aria-label={mediaMenu ? 'Поиск' : undefined}
                  placeholder="Поиск…"
                  autocomplete="off"
                  spellcheck="false"
                  bind:value={subSearchQuery}
                  onfocus={() => {
                    subSearchFocused = true;
                    subSearchHidden = false;
                    clearLeavePopupTimer();
                  }}
                  onblur={() => {
                    subSearchFocused = false;
                  }}
                  onclick={(e) => e.stopPropagation()}
                  onkeydown={onSearchKeydown}
                />
                {#if subSearchQuery}
                  <button
                    type="button"
                    class="uiv2-popup-menu__sub-search-clear"
                    aria-label="Очистить поиск"
                    onclick={(e) => {
                      e.stopPropagation();
                      subSearchQuery = '';
                    }}
                  >{@html iconX(13)}</button>
                {/if}
              </div>
            </div>
          {/if}
          <div
            class="uiv2-popup-menu__scroll uiv2-scroll-area uiv2-scroll-area--y"
            use:popupScroll
          >
            <ul
              class="uiv2-popup-menu__list uiv2-scroll-area__viewport"
              class:uiv2-popup-menu__list--with-sub-search={subSearchable}
              data-uiv2-scroll
              onscroll={handleSubListScroll}
            >
              {#each visibleSubItems as item (item.id)}
                {@render menuRow(item)}
              {:else}
                <li class="uiv2-popup-menu__empty" role="presentation">Ничего не найдено</li>
              {/each}
            </ul>
            <div class="uiv2-scroll-area__v-track" aria-hidden="true">
              <div class="uiv2-scroll-area__v-thumb"></div>
            </div>
          </div>
        {/if}
      </div>
    {/if}

    {#if openNestedSubId && activeNestedItem && nestedVisible}
      <div
        bind:this={nestedPanelEl}
        class="uiv2-popup-menu__panel uiv2-popup-menu__panel--sub uiv2-popup-menu__panel--nested"
        class:uiv2-popup-menu__panel--sub-left={!nestedOpenRight}
        class:uiv2-popup-menu__panel--sub-wide={nestedWide}
        class:uiv2-popup-menu__panel--sub-eq={activeNestedItem.id === 'surround:equalizer'}
        style={`left:${nestedLeft}px;top:${nestedTop}px;`}
        role="menu"
        aria-label={mediaMenu ? activeNestedItem.label : undefined}
        tabindex="-1"
        transition:scale|global={{ duration: 155, start: 0.92, opacity: 0, easing: cubicOut }}
        onpointerenter={() => {
          pointerEnteredPopup = true;
          clearLeavePopupTimer();
        }}
      >
        {#if nestedCustom && submenuContent}
          {@render submenuContent(activeNestedItem)}
        {:else}
          <div
            class="uiv2-popup-menu__scroll uiv2-scroll-area uiv2-scroll-area--y"
            use:popupScroll
          >
            <ul class="uiv2-popup-menu__list uiv2-scroll-area__viewport" data-uiv2-scroll>
              {#each nestedItems as item (item.id)}
                {@render menuRow(item)}
              {/each}
            </ul>
            <div class="uiv2-scroll-area__v-track" aria-hidden="true">
              <div class="uiv2-scroll-area__v-thumb"></div>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<svelte:window
  onkeydown={onWindowKeydown}
  onpointerdown={onWindowPointerDown}
  onpointermove={onWindowPointerMove}
  onpointerup={onWindowPointerUp}
  onpointercancel={onWindowPointerUp}
/>
