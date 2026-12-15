<script lang="ts">
  import { onMount } from 'svelte';
  import { cubicInOut, cubicOut } from 'svelte/easing';
  import type { TransitionConfig } from 'svelte/transition';
  import { navigateSidebarTab } from '../stores/navigation';
  import { isSidebarTabActive } from '../stores/tab-navigation';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import { activeDownloadsCount, downloadsOverallProgress } from '../stores/downloads';
  import { shellIconMore, shellIconPin, shellNavIcon } from './shell-icons';
  import UiV2Tooltip from './uikit-v2/UiV2Tooltip.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './uikit-v2/UiV2PopupMenu.svelte';
  import { getSidebarPopoverX } from '../utils/sidebar-popover';
  import {
    SIDEBAR_NAV_ITEMS,
    type SidebarNavId,
    type SidebarNavItemDef,
  } from '../constants/sidebar-nav';

  interface Props {
    currentPath?: string;
    maxVisiblePinned?: number | null;
    mobileDock?: boolean;
    onPinnedCountChange?: (count: number) => void;
    onNavigate?: () => void;
  }

  let {
    currentPath = '/',
    maxVisiblePinned = null,
    mobileDock = false,
    onPinnedCountChange,
    onNavigate,
  }: Props = $props();

  /** Стандартный пресет вкладок при первой установке. */
  const DEFAULT_PINNED_IDS: readonly SidebarNavId[] = ['home', 'overview', 'feed', 'bookmarks', 'popular'];
  const PINNED_STORAGE_KEY = 'anixapp.sidebarPinnedTabs.v2';
  const ORDER_STORAGE_KEY = 'anixapp.sidebarNavOrder.v1';
  const LEGACY_PINNED_STORAGE_KEY = 'anixapp.sidebarPinnedTabs';
  const LEGACY_PRIMARY_IDS: readonly SidebarNavId[] = ['home', 'overview', 'feed', 'bookmarks'];

  const itemsById = new Map(SIDEBAR_NAV_ITEMS.map((item) => [item.id, item]));
  /** Базовый порядок всех вкладок (сначала пресет, затем остальные). */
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
      /* fallback to defaults */
    }
    return [...defaultOrderIds];
  }

  function saveMenuOrder(ids: SidebarNavId[]) {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
    try {
      window.localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      /* ignore storage errors */
    }
  }

  function loadPinnedIds(): SidebarNavId[] {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return DEFAULT_PINNED_IDS.filter((id) => allIdsSet.has(id));
    }
    try {
      const rawV2 = window.localStorage.getItem(PINNED_STORAGE_KEY);
      if (rawV2 != null) {
        const parsed = JSON.parse(rawV2);
        if (Array.isArray(parsed)) {
          return sanitizeIds(parsed);
        }
      }
      // Одноразовая миграция со старого формата (где 4 главных вкладки не хранились в списке)
      const rawLegacy = window.localStorage.getItem(LEGACY_PINNED_STORAGE_KEY);
      if (rawLegacy != null) {
        const parsed = JSON.parse(rawLegacy);
        if (Array.isArray(parsed)) {
          const migrated = sanitizeIds([...LEGACY_PRIMARY_IDS, ...parsed]);
          savePinnedIds(migrated);
          return migrated;
        }
      }
    } catch {
      /* fallback to defaults */
    }
    return DEFAULT_PINNED_IDS.filter((id) => allIdsSet.has(id));
  }

  function pinReveal(
    node: HTMLElement,
    params: { duration?: number; easing?: (t: number) => number } = {},
  ): TransitionConfig {
    const duration = params.duration ?? 240;
    const easing = params.easing ?? cubicOut;
    const height = node.getBoundingClientRect().height;

    return {
      duration,
      easing,
      css: (t, u) => {
        const opacity = Math.min(1, t * 1.25);
        const transform = `translate3d(${(-8 * u).toFixed(2)}px, 0, 0) scale(${(0.82 + 0.18 * t).toFixed(3)})`;
        return (
          `overflow: hidden;` +
          `height: ${(height * t).toFixed(2)}px;` +
          `opacity: ${opacity.toFixed(3)};` +
          `transform: ${transform};`
        );
      },
    };
  }

  function savePinnedIds(ids: SidebarNavId[]) {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
    try {
      window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      /* ignore storage errors */
    }
  }

  let menuOrder = $state<SidebarNavId[]>(loadMenuOrder());
  let pinnedIds = $state<SidebarNavId[]>(loadPinnedIds());
  let reducedMotion = $state(false);
  let moreOpen = $state(false);
  let moreBtnEl = $state<HTMLButtonElement | null>(null);
  let moreAnchor = $state<{ x: number; y: number }>({ x: 0, y: 0 });

  const downloadsBadge = $derived($activeDownloadsCount);
  const dlProgress = $derived($downloadsOverallProgress);
  const showDlProgress = $derived(dlProgress > 0 && downloadsBadge > 0);
  const dlRingOffset = $derived(100 - dlProgress);
  const moreIcon = shellIconMore(22);

  const orderedMenuItems = $derived(
    menuOrder
      .map((id) => itemsById.get(id))
      .filter((item): item is SidebarNavItemDef => Boolean(item)),
  );
  const pinnedIdSet = $derived(new Set(pinnedIds));
  const pinnedItems = $derived(
    orderedMenuItems.filter((item) => pinnedIdSet.has(item.id)),
  );
  const visiblePinnedItems = $derived(
    maxVisiblePinned == null ? pinnedItems : pinnedItems.slice(0, Math.max(0, maxVisiblePinned)),
  );
  const visiblePinnedIdSet = $derived(new Set(visiblePinnedItems.map((item) => item.id)));
  const hasActiveHiddenItem = $derived(
    orderedMenuItems.some((item) => !visiblePinnedIdSet.has(item.id) && isActive(item.href)),
  );

  $effect(() => {
    onPinnedCountChange?.(pinnedItems.length);
  });

  const moreMenuItems = $derived<UiV2PopupMenuItem[]>(
    orderedMenuItems.map((item) => {
      const active = isActive(item.href);
      const pinned = pinnedIdSet.has(item.id);
      return {
        id: item.id,
        label: item.label,
        icon: shellNavIcon(item.id, active, 17),
        checked: active,
        badgeText: item.beta ? 'beta' : undefined,
        trailingIcon: shellIconPin(pinned, 14),
        trailingLabel: pinned ? `Открепить «${item.label}» с панели` : `Закрепить «${item.label}» на панели`,
        trailingActive: pinned,
      };
    }),
  );

  onMount(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => { reducedMotion = mq.matches; };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  });

  function isActive(href: string): boolean {
    return isSidebarTabActive(href, currentPath);
  }

  function toggleMoreMenu(e: MouseEvent) {
    e.stopPropagation();
    if (moreOpen) {
      moreOpen = false;
      return;
    }
    if (moreBtnEl) {
      const r = moreBtnEl.getBoundingClientRect();
      moreAnchor = { x: getSidebarPopoverX(moreBtnEl), y: r.top };
    }
    moreOpen = true;
  }

  function togglePinItem(id: SidebarNavId) {
    const next = pinnedIdSet.has(id)
      ? pinnedIds.filter((x) => x !== id)
      : [...pinnedIds, id];
    pinnedIds = next;
    savePinnedIds(next);
  }

  function handleReorderMenu(orderedIds: string[]) {
    const valid = sanitizeIds(orderedIds);
    const missing = defaultOrderIds.filter((id) => !valid.includes(id));
    const next = [...valid, ...missing];
    menuOrder = next;
    saveMenuOrder(next);
  }

  function goTo(item: SidebarNavItemDef, e?: MouseEvent) {
    onNavigate?.();
    e?.preventDefault();
    if (item.href === '/bookmarks' && !requireAuth()) {
      (e?.currentTarget as HTMLElement | undefined)?.blur?.();
      return;
    }
    navigateSidebarTab(item.href);
    (e?.currentTarget as HTMLElement | undefined)?.blur?.();
  }
</script>

{#snippet tabIcon(item: SidebarNavItemDef, active = false)}
  {#if item.href === '/downloads'}
    <span class="sidebar-dl-wrap">
      {#if showDlProgress}
        <svg class="sidebar-dl-ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle class="sidebar-dl-ring__bg" cx="18" cy="18" r="15" pathLength="100" />
          <circle
            class="sidebar-dl-ring__fill"
            cx="18"
            cy="18"
            r="15"
            pathLength="100"
            stroke-dasharray="100 100"
            stroke-dashoffset={dlRingOffset}
          />
        </svg>
      {/if}
      {@html shellNavIcon(item.id, active, 22)}
    </span>
    {#if downloadsBadge > 0}
      <span class="downloads-badge">{downloadsBadge > 9 ? '9+' : downloadsBadge}</span>
    {/if}
  {:else}
    {@html shellNavIcon(item.id, active, 22)}
    {#if item.beta}
      <span class="uiv2-sidenav__beta" aria-hidden="true">β</span>
    {/if}
  {/if}
{/snippet}

{#snippet railItem(item: SidebarNavItemDef)}
  {@const on = isActive(item.href)}
  <UiV2Tooltip
    text={item.beta ? '' : item.label}
    title={item.beta ? item.label : ''}
    meta={item.beta ? 'beta' : undefined}
    placement={mobileDock ? 'top' : 'right'}
    disabled={mobileDock}
    class="uiv2-sidenav__tip"
  >
    <a
      href={`#${item.href === '/' ? '/' : item.href}`}
      class="uiv2-sidenav__tab"
      class:uiv2-sidenav__tab--active={on}
      class:uiv2-sidenav__tab--downloads={item.href === '/downloads'}
      class:uiv2-sidenav__tab--guest={item.href === '/bookmarks' && !$isAuthenticated}
      aria-label={item.beta ? `${item.label} (beta)` : item.label}
      data-nav-item={item.id}
      aria-current={on ? 'page' : undefined}
      onclick={(e) => goTo(item, e)}
    >
      {@render tabIcon(item, on)}
    </a>
  </UiV2Tooltip>
{/snippet}

<nav
  class="uiv2-sidenav"
  class:uiv2-sidenav--reduced={reducedMotion}
  aria-label="Навигация"
>
  <div class="uiv2-sidenav__pinned-group">
    {#each visiblePinnedItems as item (item.id)}
      <div
        class="uiv2-sidenav__pinned-slot"
        in:pinReveal={{ duration: reducedMotion ? 0 : 240, easing: cubicOut }}
        out:pinReveal={{ duration: reducedMotion ? 0 : 220, easing: cubicInOut }}
      >
        <div class="uiv2-sidenav__pinned-inner">
          {@render railItem(item)}
        </div>
      </div>
    {/each}
  </div>

  <UiV2Tooltip text="Ещё" placement={mobileDock ? 'top' : 'right'} disabled={moreOpen || mobileDock} class="uiv2-sidenav__tip">
    <button
      bind:this={moreBtnEl}
      type="button"
      class="uiv2-sidenav__tab uiv2-sidenav__tab--more"
      class:uiv2-sidenav__tab--active={moreOpen || hasActiveHiddenItem}
      aria-label="Все разделы"
      aria-haspopup="menu"
      aria-expanded={moreOpen}
      onclick={toggleMoreMenu}
    >
      {@html moreIcon}
    </button>
  </UiV2Tooltip>
</nav>

<UiV2PopupMenu
  open={moreOpen}
  x={moreAnchor.x}
  y={moreAnchor.y}
  placement="point"
  dropdown={mobileDock}
  anchor={moreBtnEl}
  items={moreMenuItems}
  reorderable={true}
  onReorder={handleReorderMenu}
  onClose={() => { moreOpen = false; }}
  onSelect={(id) => {
    const item = itemsById.get(id as SidebarNavId);
    if (item) goTo(item);
  }}
  onTrailingClick={(id) => {
    togglePinItem(id as SidebarNavId);
  }}
/>
