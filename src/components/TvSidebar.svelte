<script lang="ts">
  import { onMount } from 'svelte';
  import { navigateSidebarTab, navigate } from '../stores/navigation';
  import { isSidebarTabActive } from '../stores/tab-navigation';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import { notificationUnreadCount } from '../stores/notifications';
  import { titlebarPageDock, type TitleBarPageDockAction, type TitleBarPageDockTab } from '../stores/titlebar-page-dock';
  import { SIDEBAR_NAV_ITEMS, type SidebarNavItemDef } from '../constants/sidebar-nav';
  import {
    shellNavIcon,
    shellIconSearch,
    shellIconCalendar,
    shellIconBell,
    shellIconSettings,
    shellIconUser,
  } from './shell-icons';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { openSearch } from '../search-controller';
  import { focusMainContent, focusSidebar } from '../utils/spatial-nav';

  interface Props {
    currentPath?: string;
    appLogoSrc?: string;
    appVersion?: string;
    scheduleOpen?: boolean;
    notificationsOpen?: boolean;
    settingsOpen?: boolean;
    profileOpen?: boolean;
    onSchedule?: () => void;
    onNotifications?: () => void;
    onSettings?: () => void;
    onProfile?: (event: MouseEvent) => void;
    onNavigate?: () => void;
  }

  let {
    currentPath = '/',
    appLogoSrc = '/logo/512x512.png',
    appVersion = '',
    scheduleOpen = false,
    notificationsOpen = false,
    settingsOpen = false,
    profileOpen = false,
    onSchedule,
    onNotifications,
    onSettings,
    onProfile,
    onNavigate,
  }: Props = $props();

  let expanded = $state(false);
  let activeCol = $state<'primary' | 'sub'>('primary');
  let sidebarEl = $state<HTMLElement | null>(null);
  let profileLogin = $state('');
  let profileAvatar = $state<string | null>(null);
  let tabPeekLabel = $state('');
  let tabPeekTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSeenTabId = '';

  const unreadCount = $derived($notificationUnreadCount);
  const searchActive = $derived(currentPath.startsWith('/search'));
  const anyDrawerOpen = $derived(scheduleOpen || notificationsOpen || settingsOpen || profileOpen);

  // Категории и опции текущей страницы (из $titlebarPageDock) — отображаются во второй колонке ТВ-меню
  const dock = $derived($titlebarPageDock);
  const dockTabs = $derived<TitleBarPageDockTab[]>(!searchActive && dock?.tabs?.length ? dock.tabs : []);
  const dockActions = $derived<TitleBarPageDockAction[]>(
    !searchActive && dock?.actions?.length
      ? dock.actions.filter((a) => !a.disabled)
      : [],
  );
  const hasSubColumn = $derived(dockTabs.length > 0 || dockActions.length > 0);
  const activeTabObj = $derived(dockTabs.find((t) => t.id === dock?.activeTabId) ?? dockTabs[0] ?? null);

  // При переключении категории через LB/RB в свёрнутом состоянии кратко показываем её название рядом с индикатором
  $effect(() => {
    const id = dock?.activeTabId ?? '';
    const label = activeTabObj?.label ?? '';
    if (!id || id === lastSeenTabId) return;
    const hadPrev = lastSeenTabId !== '';
    lastSeenTabId = id;
    if (!hadPrev || expanded || !label) return;
    tabPeekLabel = label;
    if (tabPeekTimer) clearTimeout(tabPeekTimer);
    tabPeekTimer = setTimeout(() => {
      tabPeekLabel = '';
      tabPeekTimer = null;
    }, 1300);
  });

  // Все основные разделы на одном уровне — без скрытых popup-меню «⋯»
  const TV_NAV_ORDER = ['home', 'overview', 'popular', 'collections', 'bookmarks', 'feed', 'fluo', 'aniai'] as const;
  const tvNavItems = $derived.by(() => {
    const map = new Map(SIDEBAR_NAV_ITEMS.map((i) => [i.id, i]));
    const out: SidebarNavItemDef[] = [];
    for (const id of TV_NAV_ORDER) {
      const found = map.get(id);
      if (found) out.push(found);
    }
    return out;
  });

  function syncProfile() {
    const p = (window as unknown as { __anixProfile?: { login?: string; avatar?: string } }).__anixProfile;
    profileLogin = p?.login || '';
    profileAvatar = p?.avatar ? resolveCdnAssetUrl(p.avatar) : null;
  }

  onMount(() => {
    syncProfile();
    window.addEventListener('anix:profileUpdated', syncProfile);
    window.addEventListener('anix:authChanged', syncProfile);
    return () => {
      if (tabPeekTimer) clearTimeout(tabPeekTimer);
      if (sectionSwitchTimer) clearTimeout(sectionSwitchTimer);
      window.removeEventListener('anix:profileUpdated', syncProfile);
      window.removeEventListener('anix:authChanged', syncProfile);
    };
  });

  function onFocusIn(e: FocusEvent) {
    expanded = true;
    tabPeekLabel = '';
    const target = e.target as HTMLElement | null;
    if (target?.closest('.tv-sidebar__sub')) {
      activeCol = 'sub';
    } else if (target?.closest('.tv-sidebar__primary')) {
      activeCol = 'primary';
    }
  }

  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (sidebarEl && next && sidebarEl.contains(next)) return;
    expanded = false;
  }

  let sectionSwitchTimer: ReturnType<typeof setTimeout> | null = null;

  function goToSection(item: SidebarNavItemDef, e: MouseEvent) {
    e.preventDefault();
    onNavigate?.();
    if (item.href === '/bookmarks' && !requireAuth()) return;
    if (sectionSwitchTimer) {
      clearTimeout(sectionSwitchTimer);
      sectionSwitchTimer = null;
    }
    navigateSidebarTab(item.href);
    // Даём новой странице смонтироваться и опубликовать категории/фильтры в $titlebarPageDock:
    // если у раздела есть категории или параметры — оставляем меню открытым и переводим фокус на них,
    // а страница остаётся на фоне; если нет — закрываем меню и переходим к контенту.
    sectionSwitchTimer = setTimeout(() => {
      sectionSwitchTimer = null;
      if (hasSubColumn) {
        expanded = true;
        activeCol = 'sub';
        requestAnimationFrame(() => focusSidebar(true));
      } else {
        expanded = false;
        focusMainContent();
      }
    }, 110);
  }

  function goToSearch(e: MouseEvent) {
    e.preventDefault();
    onNavigate?.();
    expanded = false;
    (window as unknown as { __anixOpenSearchDock?: boolean }).__anixOpenSearchDock = true;
    navigate('/search');
    window.setTimeout(() => openSearch(), 60);
  }

  function selectDockTab(tab: TitleBarPageDockTab, e: MouseEvent) {
    e.preventDefault();
    (e.currentTarget as HTMLElement | null)?.blur?.();
    dock?.onSelectTab?.(tab.id);
    expanded = false;
    window.setTimeout(() => focusMainContent(), 90);
  }

  function runDockAction(action: TitleBarPageDockAction, e: MouseEvent) {
    e.preventDefault();
    const btn = e.currentTarget as HTMLButtonElement;
    btn?.blur?.();
    expanded = false;
    action.onClick(e, btn);
  }
</script>

<div class="tv-sidebar-spacer" aria-hidden="true"></div>

<div
  class="tv-sidebar-scrim"
  class:tv-sidebar-scrim--visible={expanded}
  aria-hidden="true"
></div>

{#if !expanded && dockTabs.length > 1}
  <div class="tv-rail-tabs" aria-hidden="true">
    {#each dockTabs as tab (tab.id)}
      <span
        class="tv-rail-tabs__dot"
        class:tv-rail-tabs__dot--active={dock?.activeTabId === tab.id}
      ></span>
    {/each}
    {#if tabPeekLabel}
      <span class="tv-rail-tabs__peek">{tabPeekLabel}</span>
    {/if}
  </div>
{/if}

<aside
  bind:this={sidebarEl}
  class="tv-sidebar"
  class:tv-sidebar--expanded={expanded}
  class:tv-sidebar--has-sub={hasSubColumn}
  aria-label="Навигация"
  onfocusin={onFocusIn}
  onfocusout={onFocusOut}
  onmouseenter={() => { expanded = true; }}
  onmouseleave={() => {
    if (!sidebarEl?.contains(document.activeElement)) expanded = false;
  }}
>
  <div
    class="tv-sidebar__primary"
    role="group"
    aria-label="Разделы"
    class:tv-sidebar__col--dimmed={expanded && hasSubColumn && activeCol === 'sub'}
    onmouseenter={() => { activeCol = 'primary'; }}
  >
    <div class="tv-sidebar__brand">
      <img src={appLogoSrc} alt="" class="tv-sidebar__logo" />
      <div class="tv-sidebar__brand-text">
        <span class="tv-sidebar__brand-name">AnixApp</span>
        <span class="tv-sidebar__brand-meta">TV{appVersion ? ` · ${appVersion}` : ''}</span>
      </div>
    </div>

    <nav class="tv-sidebar__nav" aria-label="Разделы">
      <a
        href="#/search"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={searchActive && !anyDrawerOpen}
        aria-current={searchActive && !anyDrawerOpen ? 'page' : undefined}
        onclick={goToSearch}
      >
        <span class="tv-sidebar__icon">{@html shellIconSearch(20)}</span>
        <span class="tv-sidebar__label">Поиск</span>
      </a>

      {#each tvNavItems as item (item.id)}
        {@const active = !searchActive && !anyDrawerOpen && isSidebarTabActive(item.href, currentPath)}
        <a
          href={`#${item.href}`}
          class="tv-sidebar__item"
          class:tv-sidebar__item--active={active}
          class:tv-sidebar__item--guest={item.href === '/bookmarks' && !$isAuthenticated}
          aria-current={active ? 'page' : undefined}
          onclick={(e) => goToSection(item, e)}
        >
          <span class="tv-sidebar__icon">
            {@html shellNavIcon(item.id, active, 20)}
          </span>
          <span class="tv-sidebar__label">{item.label}</span>
          {#if item.beta}
            <span class="tv-sidebar__pill">beta</span>
          {/if}
        </a>
      {/each}
    </nav>

    <div class="tv-sidebar__footer">
      <button
        type="button"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={scheduleOpen}
        onclick={() => {
          expanded = false;
          onSchedule?.();
        }}
      >
        <span class="tv-sidebar__icon">{@html shellIconCalendar(20)}</span>
        <span class="tv-sidebar__label">Расписание</span>
      </button>

      <button
        type="button"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={notificationsOpen}
        onclick={() => {
          expanded = false;
          onNotifications?.();
        }}
      >
        <span class="tv-sidebar__icon">
          {@html shellIconBell(20)}
          {#if unreadCount > 0}
            <span class="tv-sidebar__dot" aria-hidden="true"></span>
          {/if}
        </span>
        <span class="tv-sidebar__label">Уведомления</span>
        {#if unreadCount > 0}
          <span class="tv-sidebar__pill tv-sidebar__pill--count">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        {/if}
      </button>

      <button
        type="button"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={settingsOpen}
        onclick={() => {
          expanded = false;
          onSettings?.();
        }}
      >
        <span class="tv-sidebar__icon">{@html shellIconSettings(20)}</span>
        <span class="tv-sidebar__label">Настройки</span>
      </button>

      <button
        type="button"
        class="tv-sidebar__item tv-sidebar__item--profile"
        class:tv-sidebar__item--active={profileOpen}
        onclick={(e) => {
          expanded = false;
          onProfile?.(e);
        }}
      >
        <span class="tv-sidebar__icon">
          {#if profileAvatar}
            <img src={profileAvatar} alt="" class="tv-sidebar__avatar" />
          {:else}
            {@html shellIconUser(20)}
          {/if}
        </span>
        <span class="tv-sidebar__label">
          {$isAuthenticated ? (profileLogin || 'Профиль') : 'Войти'}
        </span>
      </button>
    </div>
  </div>

  {#if hasSubColumn}
    <div
      class="tv-sidebar__sub"
      class:tv-sidebar__col--dimmed={expanded && activeCol === 'primary'}
      aria-label={dock?.pageTitle || 'Категории'}
      aria-hidden={!expanded}
      inert={!expanded ? true : undefined}
      onmouseenter={() => { activeCol = 'sub'; }}
    >
      <div class="tv-sidebar__sub-header">
        <span class="tv-sidebar__sub-title">{dock?.pageTitle || 'Категории'}</span>
      </div>

      {#if dockTabs.length > 0}
        <div class="tv-sidebar__sub-list" role="tablist" aria-label="Категории раздела">
          {#each dockTabs as tab (tab.id)}
            {@const isTabActive = dock?.activeTabId === tab.id}
            <button
              type="button"
              role="tab"
              aria-selected={isTabActive}
              class="tv-sidebar__sub-item"
              class:tv-sidebar__sub-item--active={isTabActive}
              class:tv-sidebar__sub-item--divided={tab.dividerBefore}
              onclick={(e) => selectDockTab(tab, e)}
            >
              <span class="tv-sidebar__sub-label">{tab.label}</span>
              {#if tab.badge != null && tab.badge !== ''}
                <span class="tv-sidebar__sub-badge">{tab.badge}</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}

      {#if dockActions.length > 0}
        <div class="tv-sidebar__sub-actions" aria-label="Параметры раздела">
          <span class="tv-sidebar__sub-section">Параметры</span>
          {#each dockActions as action (action.id)}
            <button
              type="button"
              class="tv-sidebar__sub-item tv-sidebar__sub-item--action"
              class:tv-sidebar__sub-item--active={!!action.active}
              onclick={(e) => runDockAction(action, e)}
            >
              <span class="tv-sidebar__sub-icon">{@html action.icon}</span>
              <span class="tv-sidebar__sub-label">{action.text || action.label}</span>
              {#if action.accentDot}
                <span class="tv-sidebar__sub-dot" aria-hidden="true"></span>
              {:else if action.badge != null && action.badge !== ''}
                <span class="tv-sidebar__sub-badge">{action.badge}</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</aside>
