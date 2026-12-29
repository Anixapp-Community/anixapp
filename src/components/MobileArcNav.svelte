<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { on } from 'svelte/events';
  import { uiMotionEnabled } from '../utils/ui-motion';
  import { navigateSidebarTab } from '../stores/navigation';
  import { isSidebarTabActive } from '../stores/tab-navigation';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import { activeDownloadsCount } from '../stores/downloads';
  import {
    SIDEBAR_NAV_ITEMS,
    type SidebarNavId,
    type SidebarNavItemDef,
  } from '../constants/sidebar-nav';
  import { iconGripVertical, shellIconPin, shellNavIcon } from './uikit-v3/icons';

  interface Props {
    currentPath?: string;
    onNavigate?: () => void;
    onExpandedChange?: (expanded: boolean) => void;
  }

  let { currentPath = '/', onNavigate, onExpandedChange }: Props = $props();

  const DEFAULT_PINNED_IDS: readonly SidebarNavId[] = ['home', 'overview', 'feed', 'bookmarks', 'popular'];
  const PINNED_STORAGE_KEY = 'anixapp.sidebarPinnedTabs.v2';
  const ORDER_STORAGE_KEY = 'anixapp.sidebarNavOrder.v1';

  const itemsById = new Map(SIDEBAR_NAV_ITEMS.map((item) => [item.id, item]));
  const defaultOrderIds: SidebarNavId[] = [
    ...DEFAULT_PINNED_IDS.filter((id) => itemsById.has(id)),
    ...SIDEBAR_NAV_ITEMS.map((item) => item.id).filter((id) => !DEFAULT_PINNED_IDS.includes(id)),
  ];
  const allIdsSet = new Set(defaultOrderIds);

  function sanitizeIds(rawList: unknown[]): SidebarNavId[] {
    const seen = new Set<SidebarNavId>();
    const out: SidebarNavId[] = [];
    for (const id of rawList) {
      if (typeof id === 'string' && allIdsSet.has(id as SidebarNavId) && !seen.has(id as SidebarNavId)) {
        seen.add(id as SidebarNavId);
        out.push(id as SidebarNavId);
      }
    }
    return out;
  }

  function loadMenuOrder(): SidebarNavId[] {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return [...defaultOrderIds];
    }
    try {
      const raw = window.localStorage.getItem(ORDER_STORAGE_KEY);
      if (raw != null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = sanitizeIds(parsed);
          const missing = defaultOrderIds.filter((id) => !valid.includes(id));
          return [...valid, ...missing];
        }
      }
    } catch {
      /* ignore */
    }
    return [...defaultOrderIds];
  }

  function loadPinnedIds(): SidebarNavId[] {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return DEFAULT_PINNED_IDS.filter((id) => allIdsSet.has(id));
    }
    try {
      const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
      if (raw != null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return sanitizeIds(parsed);
      }
    } catch {
      /* ignore */
    }
    return DEFAULT_PINNED_IDS.filter((id) => allIdsSet.has(id));
  }

  function saveOrder(ids: SidebarNavId[]) {
    try {
      window.localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      /* ignore */
    }
  }

  function savePinned(ids: SidebarNavId[]) {
    try {
      window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      /* ignore */
    }
  }

  let menuOrder = $state<SidebarNavId[]>(loadMenuOrder());
  let pinnedIds = $state<SidebarNavId[]>(loadPinnedIds());
  const pinnedSet = $derived(new Set(pinnedIds));

  const orderedAllItems = $derived<SidebarNavItemDef[]>(
    menuOrder.map((id) => itemsById.get(id)).filter((x): x is SidebarNavItemDef => Boolean(x)),
  );

  const wheelItems = $derived.by<SidebarNavItemDef[]>(() => {
    const pinned = orderedAllItems.filter((item) => pinnedSet.has(item.id));
    return pinned.length > 0 ? pinned : orderedAllItems;
  });

  const downloadsBadge = $derived($activeDownloadsCount);

  const MAX_VISIBLE_ITEMS = 5;

  function clamp(n: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, n));
  }

  function findActiveIndex(list: SidebarNavItemDef[], path: string): number {
    const idx = list.findIndex((i) => isSidebarTabActive(i.href, path));
    return idx >= 0 ? idx : 0;
  }

  const COLLAPSED_H = 88;

  let viewportH = $state(typeof window !== 'undefined' ? window.innerHeight : 760);
  let viewportW = $state(typeof window !== 'undefined' ? window.innerWidth : 390);
  const stepPx = $derived(
    Math.max(44, Math.min(82, Math.floor((viewportW - 16) / MAX_VISIBLE_ITEMS))),
  );
  const expandedH = $derived(
    Math.min(Math.round(viewportH * 0.86), Math.max(360, orderedAllItems.length * 50 + 84)),
  );
  const travelH = $derived(Math.max(1, expandedH - COLLAPSED_H));

  // Скролл по горизонтали разрешён только если закреплённых разделов больше 5
  const canScrollX = $derived(wheelItems.length > MAX_VISIBLE_ITEMS);
  const minScrollPos = $derived(canScrollX ? (MAX_VISIBLE_ITEMS - 1) / 2 : (wheelItems.length - 1) / 2);
  const maxScrollPos = $derived(canScrollX ? wheelItems.length - 1 - (MAX_VISIBLE_ITEMS - 1) / 2 : (wheelItems.length - 1) / 2);

  // Единый непрерывный прогресс трансформации: 0 = нижняя полоса, 1 = раскрытая шторка
  let expand = $state(0);
  const expanded = $derived(expand > 0.5);
  let handleEl: HTMLButtonElement;
  $effect(() => onExpandedChange?.(expanded));
  let expandTarget = 0;
  let expandRaf = 0;
  let scrollHidden = $state(false);
  let lastPageScrollTop = 0;

  const initialPos = untrack(() => {
    const len = wheelItems.length;
    if (len <= MAX_VISIBLE_ITEMS) return Math.max(0, (len - 1) / 2);
    const active = findActiveIndex(wheelItems, currentPath);
    return clamp(active, 2, len - 3);
  });
  let pos = $state<number>(initialPos);
  let targetPos = $state<number>(initialPos);
  let lastHapticIdx = Math.round(initialPos);
  let isDragging = $state(false);
  let lastSyncedPath = untrack(() => currentPath);

  function hapticTick(ms = 8) {
    if (!uiMotionEnabled()) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* ignore */
    }
  }

  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartPos = 0;
  let dragStartExpand = 0;
  let dragAxis: 'none' | 'x' | 'y' = 'none';
  let dragFromList = false;
  let suppressClickUntil = 0;
  let lastX = 0;
  let lastY = 0;
  let lastTime = 0;
  let velocityX = 0;
  let velocityY = 0; // expand units per second (positive = upward)
  let posRaf = 0;

  // Перетаскивание порядка строк в раскрытом состоянии
  let reorderId = $state<SidebarNavId | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);

  function stopPosAnim() {
    if (posRaf) {
      cancelAnimationFrame(posRaf);
      posRaf = 0;
    }
  }

  function stopExpandAnim() {
    if (expandRaf) {
      cancelAnimationFrame(expandRaf);
      expandRaf = 0;
    }
  }

  function animatePosTo(nextTarget: number) {
    targetPos = clamp(nextTarget, minScrollPos, maxScrollPos);
    stopPosAnim();
    if (!uiMotionEnabled()) {
      pos = targetPos;
      return;
    }
    let prevTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - prevTs) / 1000));
      prevTs = ts;
      const diff = targetPos - pos;
      if (Math.abs(diff) < 0.003) {
        pos = targetPos;
        posRaf = 0;
        return;
      }
      pos += diff * Math.min(1, dt * 15);
      const rounded = Math.round(pos);
      if (rounded !== lastHapticIdx) {
        lastHapticIdx = rounded;
        hapticTick(7);
      }
      posRaf = requestAnimationFrame(step);
    };

    posRaf = requestAnimationFrame(step);
  }

  function animateExpandTo(nextTarget: number) {
    expandTarget = Math.max(0, Math.min(1, nextTarget));
    stopExpandAnim();
    if (!expandTarget && listEl?.contains(document.activeElement)) handleEl.focus({ preventScroll: true });
    if (!uiMotionEnabled()) {
      expand = expandTarget;
      return;
    }
    let prevTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - prevTs) / 1000));
      prevTs = ts;
      const diff = expandTarget - expand;
      if (Math.abs(diff) < 0.002) {
        expand = expandTarget;
        expandRaf = 0;
        return;
      }
      expand += diff * Math.min(1, dt * 14);
      expandRaf = requestAnimationFrame(step);
    };

    expandRaf = requestAnimationFrame(step);
  }

  function openItem(item: SidebarNavItemDef) {
    if (item.href === '/bookmarks' && !$isAuthenticated) {
      requireAuth();
      return;
    }
    onNavigate?.();
    navigateSidebarTab(item.href);
  }

  function togglePin(id: SidebarNavId) {
    const next = pinnedSet.has(id)
      ? pinnedIds.filter((x) => x !== id)
      : [...pinnedIds, id];
    pinnedIds = next;
    savePinned(next);
  }

  $effect(() => {
    const path = currentPath;
    const len = wheelItems.length;
    if (len <= 0) return;
    if (!canScrollX) {
      const center = (len - 1) / 2;
      if (Math.abs(pos - center) > 0.01) {
        stopPosAnim();
        pos = center;
        targetPos = center;
      }
      if (path !== lastSyncedPath) {
        lastSyncedPath = path;
        scrollHidden = false;
        lastPageScrollTop = 0;
      }
      return;
    }
    if (path === lastSyncedPath) {
      const clamped = clamp(pos, minScrollPos, maxScrollPos);
      if (Math.abs(clamped - pos) > 0.01 && !isDragging) {
        animatePosTo(clamped);
      }
      return;
    }
    lastSyncedPath = path;
    scrollHidden = false;
    lastPageScrollTop = 0;
    if (isDragging) return;
    const activeIdx = findActiveIndex(wheelItems, path);
    // Плавно доводим полосу, чтобы активный пункт был виден
    const half = (MAX_VISIBLE_ITEMS - 1) / 2;
    if (activeIdx < pos - half) {
      animatePosTo(activeIdx + half);
    } else if (activeIdx > pos + half) {
      animatePosTo(activeIdx - half);
    }
  });

  function onPanelPointerDown(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClickUntil = 0;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.mobile-arc-sheet__grip')) return;

    const inList = expanded && !!target?.closest('.mobile-arc-sheet__list');
    // В списке touch-скролл нативный, свайп вниз обрабатываем отдельно в WebView.
    if (inList && e.pointerType === 'touch') return;
    dragPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartPos = pos;
    dragStartExpand = expand;
    dragFromList = inList;
    dragAxis = 'none';
    lastX = e.clientX;
    lastY = e.clientY;
    lastTime = performance.now();
    velocityX = 0;
    velocityY = 0;
    isDragging = !inList;
    if (!inList) {
      // Захват на кнопке сохраняет нативный click при тапе, события всплывают в nav.
      const owner = target?.closest('button') ?? (e.currentTarget as HTMLElement);
      owner.setPointerCapture(e.pointerId);
    }
  }

  function onPanelPointerMove(e: PointerEvent) {
    if (dragPointerId == null || dragPointerId !== e.pointerId) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    const now = performance.now();
    const dt = Math.max(1, now - lastTime) / 1000;

    if (dragFromList && !isDragging) {
      if (Math.hypot(dx, dy) < 8) return;
      const atTop = !listEl || listEl.scrollTop <= 1;
      if (dy > 0 && dy > Math.abs(dx) && atTop) {
        stopExpandAnim();
        isDragging = true;
        dragAxis = 'y';
        dragStartY = e.clientY;
        dragStartExpand = expand;
        lastY = e.clientY;
        lastTime = now;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      } else {
        dragPointerId = null;
        dragFromList = false;
        return;
      }
    }

    if (!isDragging) return;

    if (dragAxis === 'none') {
      if (Math.hypot(dx, dy) < 6) return;
      // Плитка исчезает при раскрытии, поэтому дальше жест ведёт сам nav.
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      stopPosAnim();
      stopExpandAnim();
      if (dragStartExpand > 0.35 || Math.abs(dy) > Math.abs(dx)) {
        dragAxis = 'y';
      } else if (canScrollX) {
        dragAxis = 'x';
      } else {
        // Если иконок <= 5, горизонтальный скролл отключён
        return;
      }
    }

    if (dragAxis === 'y') {
      const instVy = (-(e.clientY - lastY) / travelH) / dt;
      velocityY = velocityY * 0.6 + instVy * 0.4;
      lastY = e.clientY;
      lastTime = now;
      expand = Math.max(0, Math.min(1, dragStartExpand - (e.clientY - dragStartY) / travelH));
      return;
    }

    if (!canScrollX) return;
    const instVx = ((e.clientX - lastX) / stepPx) / dt;
    velocityX = velocityX * 0.65 + instVx * 0.35;
    lastX = e.clientX;
    lastTime = now;
    const rawPos = dragStartPos - dx / stepPx;
    // Небольшое сопротивление на краях ленты
    if (rawPos < minScrollPos) {
      pos = minScrollPos - (minScrollPos - rawPos) * 0.22;
    } else if (rawPos > maxScrollPos) {
      pos = maxScrollPos + (rawPos - maxScrollPos) * 0.22;
    } else {
      pos = rawPos;
    }
    const rounded = Math.round(pos);
    if (rounded !== lastHapticIdx) {
      lastHapticIdx = rounded;
      hapticTick(8);
    }
  }

  function onPanelPointerUp(e: PointerEvent) {
    if (dragPointerId == null || dragPointerId !== e.pointerId) return;
    const wasDragging = isDragging;
    const wasFromList = dragFromList;
    const axis = dragAxis;
    const movedDist = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
    isDragging = false;
    dragPointerId = null;
    dragAxis = 'none';
    dragFromList = false;
    if (!wasDragging) return;

    if (e.type === 'pointercancel') {
      if (axis === 'y') animateExpandTo(dragStartExpand > 0.5 ? 1 : 0);
      if (axis === 'x') animatePosTo(Math.round(dragStartPos));
      return;
    }
    if (axis === 'none' && movedDist < 7 && !wasFromList) return;
    suppressClickUntil = performance.now() + 260;

    if (axis === 'y') {
      const projected = expand + velocityY * 0.16;
      animateExpandTo(projected >= 0.36 ? 1 : 0);
      return;
    }

    if (canScrollX) {
      const projected = pos - Math.max(-2.6, Math.min(2.6, velocityX * 0.14));
      animatePosTo(Math.round(projected));
    }
  }

  function onPanelClickCapture(e: MouseEvent) {
    if (e.detail && performance.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  // Надёжный touch-свайп вниз прямо за пункты списка в Android WebView
  let listTouchActive = false;
  let listTouchDragging = false;
  let listTouchStartX = 0;
  let listTouchStartY = 0;
  let listTouchStartExpand = 1;
  let listTouchLastY = 0;
  let listTouchLastTime = 0;
  let listTouchVy = 0;

  function onListTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1 || expand < 0.5) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.mobile-arc-sheet__grip')) return;
    const t = e.touches[0];
    listTouchActive = true;
    listTouchDragging = false;
    listTouchStartX = t.clientX;
    listTouchStartY = t.clientY;
    listTouchStartExpand = expand;
    listTouchLastY = t.clientY;
    listTouchLastTime = performance.now();
    listTouchVy = 0;
  }

  function onListTouchMove(e: TouchEvent) {
    if (!listTouchActive || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - listTouchStartX;
    const dy = t.clientY - listTouchStartY;

    if (!listTouchDragging) {
      if (Math.hypot(dx, dy) < 7) return;
      const atTop = !listEl || listEl.scrollTop <= 1;
      if (dy > 0 && dy > Math.abs(dx) && atTop) {
        listTouchDragging = true;
        stopExpandAnim();
        listTouchStartY = t.clientY;
        listTouchStartExpand = expand;
        listTouchLastY = t.clientY;
        listTouchLastTime = performance.now();
      } else {
        listTouchActive = false;
        return;
      }
    }

    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    const dt = Math.max(1, now - listTouchLastTime) / 1000;
    const instVy = (-(t.clientY - listTouchLastY) / travelH) / dt;
    listTouchVy = listTouchVy * 0.6 + instVy * 0.4;
    listTouchLastY = t.clientY;
    listTouchLastTime = now;
    expand = Math.max(0, Math.min(1, listTouchStartExpand - (t.clientY - listTouchStartY) / travelH));
  }

  $effect(() => {
    if (listEl) return on(listEl, 'touchmove', onListTouchMove, { passive: false });
  });

  function onListTouchEnd(event: TouchEvent) {
    if (!listTouchActive) return;
    listTouchActive = false;
    if (!listTouchDragging) return;
    listTouchDragging = false;
    suppressClickUntil = performance.now() + 280;
    const projected = event.type === 'touchcancel' ? 1 : expand + listTouchVy * 0.16;
    animateExpandTo(projected >= 0.36 ? 1 : 0);
  }

  function onArcWheel(e: WheelEvent) {
    if (e.ctrlKey || expand > 0.35 || !canScrollX) return;
    e.preventDefault();
    const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(raw) < 4) return;
    const dir = raw > 0 ? 1 : -1;
    animatePosTo(Math.round(targetPos) + dir);
  }

  // Перетаскивание строк для смены порядка
  function onRowGripDown(id: SidebarNavId, e: PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    reorderId = id;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function onRowGripMove(e: PointerEvent) {
    if (!reorderId || !listEl) return;
    const rows = Array.from(listEl.querySelectorAll<HTMLElement>('[data-order-id]'));
    let targetIdx = -1;
    for (let i = 0; i < rows.length; i++) {
      const rect = rows[i].getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        targetIdx = i;
        break;
      }
    }
    moveRow(reorderId, targetIdx);
  }

  function moveRow(id: SidebarNavId, targetIdx: number) {
    if (targetIdx < 0 || targetIdx >= menuOrder.length) return;
    const curIdx = menuOrder.indexOf(id);
    if (curIdx < 0 || curIdx === targetIdx) return;
    const next = [...menuOrder];
    const [moved] = next.splice(curIdx, 1);
    next.splice(targetIdx, 0, moved);
    menuOrder = next;
    saveOrder(next);
    hapticTick(10);
  }

  async function onGripKeydown(id: SidebarNavId, e: KeyboardEvent) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const grip = e.currentTarget as HTMLButtonElement;
    moveRow(id, menuOrder.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1));
    await tick();
    grip.focus();
    grip.scrollIntoView({ block: 'nearest' });
  }

  function onRowGripUp(e: PointerEvent) {
    if (!reorderId) return;
    reorderId = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  onMount(() => {
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !expanded) return;
      event.preventDefault();
      animateExpandTo(0);
      handleEl.focus({ preventScroll: true });
    };
    const onResize = () => {
      viewportH = window.innerHeight;
      viewportW = window.innerWidth;
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === ORDER_STORAGE_KEY) menuOrder = loadMenuOrder();
      if (ev.key === PINNED_STORAGE_KEY) pinnedIds = loadPinnedIds();
    };
    const onPageScroll = (ev: Event) => {
      if (expand > 0.05 || isDragging || handleEl.closest('nav')?.matches(':has(:focus-visible)')) return;
      const el = ev.target as HTMLElement | null;
      if (!el || !el.classList?.contains('page__scroll')) return;
      const top = el.scrollTop;
      const diff = top - lastPageScrollTop;
      lastPageScrollTop = top;
      if (top <= 36) {
        scrollHidden = false;
      } else if (diff > 10) {
        scrollHidden = true;
      } else if (diff < -6) {
        scrollHidden = false;
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('storage', onStorage);
    document.addEventListener('scroll', onPageScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeydown);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('scroll', onPageScroll, true);
    };
  });

  onDestroy(() => {
    onExpandedChange?.(false);
    stopPosAnim();
    stopExpandAnim();
  });

  const visibleSlots = $derived.by(() => {
    const list = wheelItems;
    const len = list.length;
    if (len === 0) return [];
    const scrollCenter = canScrollX ? pos : (len - 1) / 2;
    const out: Array<{
      slotKey: string;
      itemIndex: number;
      delta: number;
      item: SidebarNavItemDef;
      x: number;
      y: number;
      rot: number;
      scale: number;
      opacity: number;
      isCurrent: boolean;
    }> = [];

    for (let i = 0; i < len; i++) {
      const item = list[i];
      const delta = i - scrollCenter;
      const absD = Math.abs(delta);
      if (canScrollX && absD > 3.2) continue;
      // Почти плоская линия: едва заметная дуга и лёгкое затухание по краям при прокрутке
      const x = delta * stepPx;
      const y = absD * absD * 1.1;
      const rot = delta * 0.45;
      const isCurrent = isSidebarTabActive(item.href, currentPath);
      const scale = canScrollX ? Math.max(0.9, 1.0 - Math.max(0, absD - 1.5) * 0.08) : 1;
      const opacity = canScrollX
        ? Math.max(0, Math.min(1, 1 - Math.max(0, absD - 2.1) * 0.95))
        : 1;
      out.push({
        slotKey: item.id,
        itemIndex: i,
        delta,
        item,
        x,
        y,
        rot,
        scale,
        opacity,
        isCurrent,
      });
    }
    return out;
  });

  // Непрерывные производные: 0 = безрамные иконки над градиентной тенью, 1 = раскрытая шторка
  const currentHeight = $derived(COLLAPSED_H + expand * travelH);
  const arcOpacity = $derived(Math.max(0, 1 - expand * 2.5));
  const sheetOpacity = $derived(Math.max(0, Math.min(1, (expand - 0.16) / 0.55)));
  const deckOpacity = $derived(Math.min(1, expand * 2.2));
</script>

<div
  class="mobile-arc-scrim"
  class:mobile-arc-scrim--hidden={scrollHidden && expand < 0.05}
  aria-hidden="true"
></div>

{#if expand > 0.01}
  <button
    type="button"
    class="mobile-arc-backdrop"
    tabindex="-1"
    aria-label="Свернуть разделы"
    style:opacity={(expand * 0.95).toFixed(3)}
    style:pointer-events={expand > 0.12 ? 'auto' : 'none'}
    onclick={() => animateExpandTo(0)}
  ></button>
{/if}

<nav
  class="mobile-arc-nav"
  class:mobile-arc-nav--dragging={isDragging}
  class:mobile-arc-nav--expanded={expanded}
  class:mobile-arc-nav--scroll-hidden={scrollHidden && expand < 0.05}
  aria-label="Навигация"
  onfocusin={() => { scrollHidden = false; }}
  style:height={`calc(${currentHeight.toFixed(1)}px + 14px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)))`}
  onpointerdown={onPanelPointerDown}
  onpointermove={onPanelPointerMove}
  onpointerup={onPanelPointerUp}
  onpointercancel={onPanelPointerUp}
  onclickcapture={onPanelClickCapture}
  onwheel={onArcWheel}
>
  <div
    class="mobile-arc-nav__deck"
    aria-hidden="true"
    style:opacity={deckOpacity.toFixed(3)}
  ></div>

  <button
    bind:this={handleEl}
    type="button"
    class="mobile-arc-nav__handle"
    aria-label={expanded ? 'Свернуть разделы' : 'Показать все разделы'}
    aria-expanded={expanded}
    onclick={() => animateExpandTo(expanded ? 0 : 1)}
  >
    {#if expand < 0.25}
      <svg
        class="mobile-arc-nav__chevron"
        style:opacity={(1 - expand * 4).toFixed(3)}
        width="18"
        height="8"
        viewBox="0 0 18 8"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M2 6.2L9 1.8L16 6.2"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    {:else}
      <span
        class="mobile-arc-nav__handle-pill"
        style:opacity={Math.min(1, (expand - 0.25) * 3).toFixed(3)}
      ></span>
    {/if}
  </button>

  <!-- Слой 1: Полукруглая карусель (плавно выравнивается и растворяется при подъёме) -->
  {#if arcOpacity > 0.01}
    <div
      class="mobile-arc-nav__stage"
      inert={expand >= 0.25}
      style:opacity={arcOpacity.toFixed(3)}
      style:transform={`translate3d(0, ${(-expand * 18).toFixed(1)}px, 0) scale(${(1 - expand * 0.06).toFixed(3)})`}
      style:pointer-events={expand < 0.25 ? 'auto' : 'none'}
    >
      {#each visibleSlots as slot (slot.slotKey)}
        <button
          type="button"
          class="mobile-arc-nav__slot"
          class:mobile-arc-nav__slot--current={slot.isCurrent}
          aria-current={slot.isCurrent ? 'page' : undefined}
          inert={Math.abs(slot.delta) > MAX_VISIBLE_ITEMS / 2}
          onclick={() => openItem(slot.item)}
          data-arc-index={slot.itemIndex}
          style:width={`${stepPx}px`}
          style:margin-left={`${(-stepPx / 2).toFixed(1)}px`}
          style:transform={`translate3d(${slot.x.toFixed(1)}px, ${(slot.y * (1 - expand)).toFixed(1)}px, 0) rotate(${(slot.rot * (1 - expand)).toFixed(1)}deg) scale(${slot.scale.toFixed(3)})`}
          style:opacity={slot.opacity.toFixed(3)}
          style:z-index={slot.isCurrent ? 12 : Math.round(10 - Math.abs(slot.delta))}
        >
          <span class="mobile-arc-nav__tile">
            <span class="mobile-arc-nav__icon">
              {@html shellNavIcon(slot.item.id, slot.isCurrent, 22)}
            </span>
            {#if slot.item.id === 'downloads' && downloadsBadge > 0}
              <span class="mobile-arc-nav__badge">{downloadsBadge > 9 ? '9+' : downloadsBadge}</span>
            {:else if slot.item.beta}
              <span class="mobile-arc-nav__beta" aria-hidden="true">β</span>
            {/if}
          </span>
          <span class="mobile-arc-nav__label">{slot.item.label}</span>
        </button>
      {/each}
    </div>
  {/if}

  <!-- Слой 2: Полный список разделов с закрепом и порядком (плавно проявляется прямо в процессе вытягивания) -->
  {#if sheetOpacity > 0.01}
    <div
      class="mobile-arc-sheet__body"
      inert={!expanded}
      style:opacity={sheetOpacity.toFixed(3)}
      style:transform={`translate3d(0, ${((1 - sheetOpacity) * 18).toFixed(1)}px, 0)`}
      style:pointer-events={expand > 0.45 ? 'auto' : 'none'}
    >
      <div class="mobile-arc-sheet__title-row">
        <span class="mobile-arc-sheet__title">Разделы</span>
        <span class="mobile-arc-sheet__hint">Порядок и закреп на панель</span>
      </div>

      <div
        class="mobile-arc-sheet__list"
        role="list"
        bind:this={listEl}
        ontouchstart={onListTouchStart}
        ontouchend={onListTouchEnd}
        ontouchcancel={onListTouchEnd}
      >
        {#each orderedAllItems as item (item.id)}
          {@const active = isSidebarTabActive(item.href, currentPath)}
          {@const pinned = pinnedSet.has(item.id)}
          <div
            class="mobile-arc-sheet__row"
            role="listitem"
            class:mobile-arc-sheet__row--active={active}
            class:mobile-arc-sheet__row--dragging={reorderId === item.id}
            data-order-id={item.id}
          >
            <button
              type="button"
              class="mobile-arc-sheet__grip"
              aria-label={`Переместить «${item.label}»`}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onkeydown={(e) => onGripKeydown(item.id, e)}
              onpointerdown={(e) => onRowGripDown(item.id, e)}
              onpointermove={onRowGripMove}
              onpointerup={onRowGripUp}
              onpointercancel={onRowGripUp}
            >
              {@html iconGripVertical(15)}
            </button>

            <button
              type="button"
              class="mobile-arc-sheet__item"
              aria-current={active ? 'page' : undefined}
              onclick={() => {
                animateExpandTo(0);
                openItem(item);
              }}
            >
              <span class="mobile-arc-sheet__icon">
                {@html shellNavIcon(item.id, active, 19)}
              </span>
              <span class="mobile-arc-sheet__label">{item.label}</span>
              {#if item.beta}
                <span class="mobile-arc-sheet__beta">beta</span>
              {/if}
            </button>

            <button
              type="button"
              class="mobile-arc-sheet__pin"
              class:mobile-arc-sheet__pin--active={pinned}
              aria-label={pinned ? `Открепить «${item.label}»` : `Закрепить «${item.label}»`}
              onclick={(e) => {
                e.stopPropagation();
                togglePin(item.id);
              }}
            >
              {@html shellIconPin(pinned, 15)}
            </button>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</nav>
