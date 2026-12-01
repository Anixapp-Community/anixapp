<script lang="ts">
  import { onMount } from 'svelte';
  import { navigateSidebarTab } from '../stores/navigation';
  import { isSidebarTabActive } from '../stores/tab-navigation';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import { activeDownloadsCount, downloadsOverallProgress } from '../stores/downloads';
  import { supportInbox, supportInboxLabel } from '../stores/support-inbox';
  import { shellIconMore, shellIconPin, shellNavIcon } from './shell-icons';
  import UiV2Tooltip from './uikit-v2/UiV2Tooltip.svelte';
  import {
    SIDEBAR_NAV_ITEMS,
    type SidebarNavId,
    type SidebarNavItemDef,
  } from '../constants/sidebar-nav';

  interface Props {
    currentPath?: string;
    onNavigate?: () => void;
  }

  let {
    currentPath = '/',
    onNavigate,
  }: Props = $props();

  /** 4 главные страницы, которые всегда закреплены сверху слева. */
  const PRIMARY_NAV_IDS: readonly SidebarNavId[] = ['home', 'overview', 'feed', 'popular'];
  const PINNED_STORAGE_KEY = 'anixapp.sidebarPinnedTabs';
  const DEFAULT_PINNED_IDS: readonly SidebarNavId[] = ['collections', 'bookmarks'];

  const itemsById = new Map(SIDEBAR_NAV_ITEMS.map((item) => [item.id, item]));
  const primaryItems: SidebarNavItemDef[] = PRIMARY_NAV_IDS
    .map((id) => itemsById.get(id))
    .filter((item): item is SidebarNavItemDef => Boolean(item));
  const extraItems: SidebarNavItemDef[] = SIDEBAR_NAV_ITEMS.filter(
    (item) => !PRIMARY_NAV_IDS.includes(item.id),
  );
  const extraIdsSet = new Set(extraItems.map((item) => item.id));

  function loadPinnedIds(): SidebarNavId[] {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return DEFAULT_PINNED_IDS.filter((id) => extraIdsSet.has(id));
    }
    try {
      const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
      if (raw != null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const seen = new Set<SidebarNavId>();
          const out: SidebarNavId[] = [];
          for (const id of parsed) {
            if (typeof id === 'string' && extraIdsSet.has(id as SidebarNavId) && !seen.has(id as SidebarNavId)) {
              seen.add(id as SidebarNavId);
              out.push(id as SidebarNavId);
            }
          }
          return out;
        }
      }
    } catch {
      /* fallback to defaults */
    }
    return DEFAULT_PINNED_IDS.filter((id) => extraIdsSet.has(id));
  }

  function savePinnedIds(ids: SidebarNavId[]) {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
    try {
      window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      /* ignore storage errors */
    }
  }

  let pinnedIds = $state<SidebarNavId[]>(loadPinnedIds());
  let reducedMotion = $state(false);
  let moreOpen = $state(false);
  let moreBtnEl = $state<HTMLButtonElement | null>(null);
  let morePopoverEl = $state<HTMLDivElement | null>(null);
  let morePos = $state<{ top: number; left: number }>({ top: 0, left: 0 });

  const downloadsBadge = $derived($activeDownloadsCount);
  const supportNews = $derived(supportInboxLabel($supportInbox));
  const dlProgress = $derived($downloadsOverallProgress);
  const showDlProgress = $derived(dlProgress > 0 && downloadsBadge > 0);
  const dlRingOffset = $derived(100 - dlProgress);
  const moreIcon = shellIconMore(22);

  const pinnedIdSet = $derived(new Set(pinnedIds));
  const pinnedItems = $derived(
    pinnedIds
      .map((id) => itemsById.get(id))
      .filter((item): item is SidebarNavItemDef => Boolean(item)),
  );
  const hasActiveHiddenItem = $derived(
    extraItems.some((item) => !pinnedIdSet.has(item.id) && isActive(item.href)),
  );

  onMount(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => { reducedMotion = mq.matches; };
    sync();
    mq.addEventListener('change', sync);

    const onPointerDown = (e: PointerEvent) => {
      if (!moreOpen) return;
      const target = e.target as Node | null;
      if (morePopoverEl?.contains(target) || moreBtnEl?.contains(target)) return;
      moreOpen = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && moreOpen) moreOpen = false;
    };
    const onResize = () => {
      if (moreOpen) positionMorePopover();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);

    return () => {
      mq.removeEventListener('change', sync);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  });

  function isActive(href: string): boolean {
    return isSidebarTabActive(href, currentPath);
  }

  function positionMorePopover() {
    if (!moreBtnEl) return;
    const rect = moreBtnEl.getBoundingClientRect();
    const popWidth = 236;
    const estHeight = extraItems.length * 42 + 16;
    const top = Math.max(46, Math.min(rect.top - 4, window.innerHeight - estHeight - 12));
    const left = Math.min(window.innerWidth - popWidth - 10, rect.right + 10);
    morePos = { top, left };
  }

  function toggleMoreMenu(e: MouseEvent) {
    e.stopPropagation();
    if (moreOpen) {
      moreOpen = false;
      return;
    }
    positionMorePopover();
    moreOpen = true;
  }

  function togglePinItem(id: SidebarNavId, e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    const next = pinnedIdSet.has(id)
      ? pinnedIds.filter((x) => x !== id)
      : [...pinnedIds, id];
    pinnedIds = next;
    savePinnedIds(next);
  }

  function goTo(item: SidebarNavItemDef, e: MouseEvent) {
    onNavigate?.();
    e.preventDefault();
    if (item.href === '/bookmarks' && !requireAuth()) {
      (e.currentTarget as HTMLElement).blur();
      return;
    }
    navigateSidebarTab(item.href);
    (e.currentTarget as HTMLElement).blur();
  }

  function goFromMore(item: SidebarNavItemDef, e: MouseEvent) {
    moreOpen = false;
    goTo(item, e);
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
    {#if item.href === '/agent' && $supportInbox.unread > 0}
      <span class="uiv2-sidenav__note">{ $supportInbox.unread > 9 ? '9+' : $supportInbox.unread }</span>
    {:else if item.beta}
      <span class="uiv2-sidenav__beta" aria-hidden="true">β</span>
    {/if}
  {/if}
{/snippet}

{#snippet railItem(item: SidebarNavItemDef)}
  {@const on = isActive(item.href)}
  {@const news = item.href === '/agent' ? supportNews : ''}
  <UiV2Tooltip
    text={news || (item.beta ? '' : item.label)}
    title={news || item.beta ? item.label : ''}
    meta={news || (item.beta ? 'beta' : undefined)}
    placement="right"
    class="uiv2-sidenav__tip"
  >
    <a
      href={`#${item.href === '/' ? '/' : item.href}`}
      class="uiv2-sidenav__tab"
      class:uiv2-sidenav__tab--active={on}
      class:uiv2-sidenav__tab--downloads={item.href === '/downloads'}
      class:uiv2-sidenav__tab--guest={item.href === '/bookmarks' && !$isAuthenticated}
      aria-label={news ? `${item.label}: ${news}` : item.beta ? `${item.label} (beta)` : item.label}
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
  {#each primaryItems as item (item.id)}
    {@render railItem(item)}
  {/each}

  <UiV2Tooltip text="Ещё" placement="right" class="uiv2-sidenav__tip">
    <button
      bind:this={moreBtnEl}
      type="button"
      class="uiv2-sidenav__tab uiv2-sidenav__tab--more"
      class:uiv2-sidenav__tab--active={moreOpen || hasActiveHiddenItem}
      aria-label="Дополнительные разделы"
      aria-haspopup="menu"
      aria-expanded={moreOpen}
      onclick={toggleMoreMenu}
    >
      {@html moreIcon}
    </button>
  </UiV2Tooltip>

  {#if pinnedItems.length > 0}
    <div class="uiv2-sidenav__divider" aria-hidden="true"></div>
    {#each pinnedItems as item (item.id)}
      {@render railItem(item)}
    {/each}
  {/if}
</nav>

{#if moreOpen}
  <div
    bind:this={morePopoverEl}
    class="uiv2-sidenav__more-popover"
    role="menu"
    aria-label="Дополнительные разделы"
    style={`top:${morePos.top}px;left:${morePos.left}px`}
  >
    {#each extraItems as item (item.id)}
      {@const active = isActive(item.href)}
      {@const pinned = pinnedIdSet.has(item.id)}
      <div
        class="uiv2-sidenav__more-row"
        class:uiv2-sidenav__more-row--active={active}
        class:uiv2-sidenav__more-row--pinned={pinned}
        role="none"
      >
        <button
          type="button"
          class="uiv2-sidenav__more-link"
          class:uiv2-sidenav__more-link--guest={item.href === '/bookmarks' && !$isAuthenticated}
          role="menuitem"
          onclick={(e) => goFromMore(item, e)}
        >
          <span class="uiv2-sidenav__more-icon" aria-hidden="true">
            {@html shellNavIcon(item.id, active, 20)}
          </span>
          <span class="uiv2-sidenav__more-label">{item.label}</span>
          {#if item.beta}
            <span class="uiv2-sidenav__more-beta">beta</span>
          {/if}
        </button>
        <button
          type="button"
          class="uiv2-sidenav__more-pin"
          class:uiv2-sidenav__more-pin--active={pinned}
          aria-label={pinned ? `Открепить «${item.label}» с панели` : `Закрепить «${item.label}» на панели`}
          title={pinned ? 'Открепить с панели' : 'Закрепить на панели'}
          aria-pressed={pinned}
          onclick={(e) => togglePinItem(item.id, e)}
        >
          {@html shellIconPin(pinned, 16)}
        </button>
      </div>
    {/each}
  </div>
{/if}
