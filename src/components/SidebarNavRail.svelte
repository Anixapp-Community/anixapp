<script lang="ts">
  import { onMount } from 'svelte';
  import { navigateSidebarTab } from '../stores/navigation';
  import { isSidebarTabActive } from '../stores/tab-navigation';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import { activeDownloadsCount, downloadsOverallProgress } from '../stores/downloads';
  import { supportInbox, supportInboxLabel } from '../stores/support-inbox';
  import { shellIconMore, shellIconPin, shellNavIcon } from './shell-icons';
  import UiV2Tooltip from './uikit-v2/UiV2Tooltip.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './uikit-v2/UiV2PopupMenu.svelte';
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
  let moreAnchor = $state<{ x: number; y: number }>({ x: 0, y: 0 });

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

  const moreMenuItems = $derived<UiV2PopupMenuItem[]>(
    extraItems.map((item) => {
      const active = isActive(item.href);
      const pinned = pinnedIdSet.has(item.id);
      return {
        id: item.id,
        label: item.label,
        icon: shellNavIcon(item.id, active, 19),
        checked: active,
        badgeText: item.beta ? 'beta' : undefined,
        trailingIcon: shellIconPin(pinned, 15),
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
      moreAnchor = { x: r.right + 8, y: r.top };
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

  <UiV2Tooltip text="Ещё" placement="right" disabled={moreOpen} class="uiv2-sidenav__tip">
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

<UiV2PopupMenu
  open={moreOpen}
  x={moreAnchor.x}
  y={moreAnchor.y}
  placement="point"
  anchor={moreBtnEl}
  items={moreMenuItems}
  onClose={() => { moreOpen = false; }}
  onSelect={(id) => {
    const item = itemsById.get(id as SidebarNavId);
    if (item) goTo(item);
  }}
  onTrailingClick={(id) => {
    togglePinItem(id as SidebarNavId);
  }}
/>
