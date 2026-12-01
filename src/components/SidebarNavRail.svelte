<script lang="ts">
  import { onMount } from 'svelte';
  import { navigateSidebarTab } from '../stores/navigation';
  import { isSidebarTabActive } from '../stores/tab-navigation';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import { activeDownloadsCount, downloadsOverallProgress } from '../stores/downloads';
  import { supportInbox, supportInboxLabel } from '../stores/support-inbox';
  import { iconChevronDown } from './icons';
  import { shellIconMore, shellIconPin, shellNavIcon } from './shell-icons';
  import UiV2Tooltip from './uikit-v2/UiV2Tooltip.svelte';
  import {
    SIDEBAR_NAV_ITEMS,
    sidebarNavFolderIconSvg,
    type SidebarNavId,
    type SidebarNavItemDef,
  } from '../constants/sidebar-nav';
  import {
    getSidebarNavLayout,
    setSidebarNavLayout,
    type SidebarNavRailEntry,
  } from '../prefs';
  import {
    isSidebarNavLayoutViable,
    placedIdsOf,
    putItemOnSide,
    stripNavId,
  } from '../utils/sidebar-nav-layout';

  interface Props {
    entries: SidebarNavRailEntry[];
    currentPath?: string;
    side?: 'left' | 'right';
    showMoreMenu?: boolean;
    onNavigate?: () => void;
  }

  let {
    entries,
    currentPath = '/',
    side = 'left',
    showMoreMenu = false,
    onNavigate,
  }: Props = $props();

  const PRIMARY_SPLIT = 4;

  const downloadsBadge = $derived($activeDownloadsCount);
  const supportNews = $derived(supportInboxLabel($supportInbox));
  const dlProgress = $derived($downloadsOverallProgress);
  const showDlProgress = $derived(dlProgress > 0 && downloadsBadge > 0);
  const dlRingOffset = $derived(100 - dlProgress);
  const tooltipPlacement = $derived(side === 'right' ? 'left' : 'right');
  const chevronDown = iconChevronDown(12);
  const moreIcon = shellIconMore(22);

  let hoverFolderId = $state<string | null>(null);
  let reducedMotion = $state(false);

  let moreOpen = $state(false);
  let moreBtnEl = $state<HTMLButtonElement | null>(null);
  let morePopoverEl = $state<HTMLDivElement | null>(null);
  let morePos = $state<{ top: number; left: number }>({ top: 0, left: 0 });
  let layoutVersion = $state(0);

  const primaryEntries = $derived(showMoreMenu ? entries.slice(0, PRIMARY_SPLIT) : entries);
  const secondaryEntries = $derived(showMoreMenu ? entries.slice(PRIMARY_SPLIT) : []);

  const placedIds = $derived.by(() => {
    void layoutVersion;
    void entries;
    return placedIdsOf(getSidebarNavLayout());
  });

  const moreMenuItems = $derived(SIDEBAR_NAV_ITEMS.filter((item) => item.id !== 'home'));

  const hasActiveHiddenItem = $derived(
    moreMenuItems.some((item) => !placedIds.has(item.id) && isActive(item.href)),
  );

  onMount(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => { reducedMotion = mq.matches; };
    sync();
    mq.addEventListener('change', sync);

    const onPrefsChanged = () => { layoutVersion += 1; };
    window.addEventListener('anix:sidebarNavPrefsChanged', onPrefsChanged);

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
      window.removeEventListener('anix:sidebarNavPrefsChanged', onPrefsChanged);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  });

  function positionMorePopover() {
    if (!moreBtnEl) return;
    const rect = moreBtnEl.getBoundingClientRect();
    const popWidth = 228;
    const estHeight = moreMenuItems.length * 38 + 16;
    const top = Math.max(46, Math.min(rect.top - 4, window.innerHeight - estHeight - 12));
    const left = side === 'right'
      ? Math.max(10, rect.left - popWidth - 10)
      : Math.min(window.innerWidth - popWidth - 10, rect.right + 10);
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
    const layout = getSidebarNavLayout();
    const currentlyPinned = placedIdsOf(layout).has(id);
    const next = currentlyPinned
      ? stripNavId(layout, id)
      : putItemOnSide(layout, side, id);
    if (!isSidebarNavLayoutViable(next)) return;
    setSidebarNavLayout(next);
    layoutVersion += 1;
  }

  function goFromMore(item: SidebarNavItemDef, e: MouseEvent) {
    moreOpen = false;
    goTo(item, e);
  }

  function isActive(href: string): boolean {
    return isSidebarTabActive(href, currentPath);
  }

  function activeChildOf(children: SidebarNavItemDef[]): SidebarNavItemDef | null {
    return children.find((c) => isActive(c.href)) ?? null;
  }

  function isFolderExpanded(id: string): boolean {
    return hoverFolderId === id;
  }

  function openFolder(id: string) {
    hoverFolderId = id;
  }

  function closeFolder(id: string) {
    if (hoverFolderId === id) hoverFolderId = null;
  }

  function onFolderFocusOut(e: FocusEvent, id: string) {
    const root = e.currentTarget as HTMLElement;
    const next = e.relatedTarget as Node | null;
    if (next && root.contains(next)) return;
    closeFolder(id);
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

  function collageIcons(children: SidebarNavItemDef[]): SidebarNavItemDef[] {
    return children.slice(0, 4);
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

{#snippet railEntry(entry: SidebarNavRailEntry)}
  {#if entry.kind === 'item'}
    {@const item = entry.item}
    {@const on = isActive(item.href)}
    {@const news = item.href === '/agent' ? supportNews : ''}
    <UiV2Tooltip
      text={news || (item.beta ? '' : item.label)}
      title={news || item.beta ? item.label : ''}
      meta={news || (item.beta ? 'beta' : undefined)}
      placement={tooltipPlacement}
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
        draggable="true"
        aria-current={on ? 'page' : undefined}
        onclick={(e) => goTo(item, e)}
      >
        {@render tabIcon(item, on)}
      </a>
    </UiV2Tooltip>
  {:else}
    {@const expanded = isFolderExpanded(entry.id)}
    {@const activeTab = activeChildOf(entry.children)}
    {@const collage = collageIcons(entry.children)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="uiv2-sidenav__folder"
      class:uiv2-sidenav__folder--open={expanded}
      data-nav-folder={entry.id}
      onmouseenter={() => openFolder(entry.id)}
      onmouseleave={() => closeFolder(entry.id)}
      onfocusin={() => openFolder(entry.id)}
      onfocusout={(e) => onFolderFocusOut(e, entry.id)}
    >
      <div class="uiv2-sidenav__shell" role="group" aria-label={entry.name}>
        <UiV2Tooltip
          text={activeTab && !expanded ? activeTab.label : entry.name}
          placement={tooltipPlacement}
          class="uiv2-sidenav__tip uiv2-sidenav__tip--face"
        >
          <!-- Фиксированный слот: коллаж ↔ иконка папки без схлопывания hitbox -->
          <div class="uiv2-sidenav__face" data-nav-folder-handle={entry.id} draggable="true">
            <button
              type="button"
              class="uiv2-sidenav__pack"
              class:uiv2-sidenav__pack--current={!!activeTab}
              tabindex={expanded ? -1 : 0}
              aria-hidden={expanded}
              aria-label={activeTab && !expanded ? activeTab.label : entry.name}
              aria-expanded={expanded}
            >
              {#if activeTab}
                <span class="uiv2-sidenav__pack-solo" aria-hidden="true">
                  {@render tabIcon(activeTab, true)}
                </span>
              {:else if collage.length > 0}
                <span class="uiv2-sidenav__pack-grid" aria-hidden="true">
                  {#each collage as cell (cell.id)}
                    <span class="uiv2-sidenav__pack-cell">{@html shellNavIcon(cell.id, false, 12)}</span>
                  {/each}
                  {#each Array(Math.max(0, 4 - collage.length)) as _, i (i)}
                    <span class="uiv2-sidenav__pack-cell uiv2-sidenav__pack-cell--empty"></span>
                  {/each}
                </span>
              {:else}
                <span class="uiv2-sidenav__pack-solo" aria-hidden="true">
                  {@html sidebarNavFolderIconSvg(entry.iconId, 16)}
                </span>
              {/if}
            </button>

            <button
              type="button"
              class="uiv2-sidenav__bundle-head"
              tabindex={expanded ? 0 : -1}
              aria-hidden={!expanded}
              aria-label={entry.name}
              aria-expanded={expanded}
            >
              {@html sidebarNavFolderIconSvg(entry.iconId, 16)}
            </button>
          </div>
        </UiV2Tooltip>

        <span
          class="uiv2-sidenav__arrow"
          class:uiv2-sidenav__arrow--open={expanded}
          aria-hidden="true"
        >{@html chevronDown}</span>

        <div class="uiv2-sidenav__list-body" aria-hidden={!expanded}>
          <div class="uiv2-sidenav__list-inner">
            {#each entry.children as child, i (child.id)}
              {@const childOn = isActive(child.href)}
              <div class="uiv2-sidenav__child-wrap" style={`--uiv2-sidenav-i:${i}`}>
                <UiV2Tooltip
                  text={child.beta ? '' : child.label}
                  title={child.beta ? child.label : ''}
                  meta={child.beta ? 'beta' : undefined}
                  placement={tooltipPlacement}
                  class="uiv2-sidenav__tip"
                >
                  <a
                    href={`#${child.href === '/' ? '/' : child.href}`}
                    class="uiv2-sidenav__tab uiv2-sidenav__tab--child"
                    class:uiv2-sidenav__tab--active={childOn}
                    class:uiv2-sidenav__tab--downloads={child.href === '/downloads'}
                    class:uiv2-sidenav__tab--guest={child.href === '/bookmarks' && !$isAuthenticated}
                    tabindex={expanded ? 0 : -1}
                    aria-label={child.beta ? `${child.label} (beta)` : child.label}
                    data-nav-item={child.id}
                    draggable="true"
                    aria-current={childOn ? 'page' : undefined}
                    onclick={(e) => goTo(child, e)}
                  >
                    {@render tabIcon(child, childOn)}
                  </a>
                </UiV2Tooltip>
              </div>
            {:else}
              <span class="uiv2-sidenav__folder-empty" title="Перетащите вкладку в папку"></span>
            {/each}
          </div>
        </div>
      </div>
    </div>
  {/if}
{/snippet}

<nav
  class="uiv2-sidenav"
  class:uiv2-sidenav--right={side === 'right'}
  class:uiv2-sidenav--reduced={reducedMotion}
  aria-label={side === 'right' ? 'Навигация справа' : 'Навигация'}
>
  {#each primaryEntries as entry (entry.kind === 'item' ? entry.item.id : entry.id)}
    {@render railEntry(entry)}
  {/each}

  {#if showMoreMenu}
    <UiV2Tooltip text="Разделы и закрепление" placement={tooltipPlacement} class="uiv2-sidenav__tip">
      <button
        bind:this={moreBtnEl}
        type="button"
        class="uiv2-sidenav__tab uiv2-sidenav__tab--more"
        class:uiv2-sidenav__tab--active={moreOpen || hasActiveHiddenItem}
        aria-label="Все разделы и настройка панели"
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        onclick={toggleMoreMenu}
      >
        {@html moreIcon}
      </button>
    </UiV2Tooltip>

    {#if secondaryEntries.length > 0}
      <div class="uiv2-sidenav__divider" aria-hidden="true"></div>
      {#each secondaryEntries as entry (entry.kind === 'item' ? entry.item.id : entry.id)}
        {@render railEntry(entry)}
      {/each}
    {/if}
  {/if}
</nav>

{#if moreOpen}
  <div
    bind:this={morePopoverEl}
    class="uiv2-sidenav__more-popover"
    role="menu"
    aria-label="Разделы навигации"
    style={`top:${morePos.top}px;left:${morePos.left}px`}
  >
    {#each moreMenuItems as item (item.id)}
      {@const active = isActive(item.href)}
      {@const pinned = placedIds.has(item.id)}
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
