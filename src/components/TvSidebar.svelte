<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { navigateSidebarTab, navigate } from '../stores/navigation';
  import { isSidebarTabActive } from '../stores/tab-navigation';
  import { applyAccountSessionChange, isAuthenticated, openLoginPrompt, requireAuth } from '../stores/auth';
  import { isTeamMember } from '../stores/admin';
  import { openProfilePanel, profilePanelPendingEditScreen } from '../stores/profile-panel';
  import { notificationUnreadCount } from '../stores/notifications';
  import { showToast } from '../stores/toast';
  import { titlebarPageDock, type TitleBarPageDockAction, type TitleBarPageDockTab } from '../stores/titlebar-page-dock';
  import { SIDEBAR_NAV_ITEMS, type SidebarNavItemDef } from '../constants/sidebar-nav';
  import { HOME_TAB_DEFS } from '../data/homeTabs';
  import {
    shellNavIcon,
    shellIconSearch,
    shellIconCalendar,
    shellIconBell,
    shellIconSettings,
    shellIconUser,
    shellIconEdit,
    shellIconPlus,
    shellIconShield,
  } from './shell-icons';
  import { iconCheck } from './icons';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { focusMainContent, focusSidebar } from '../utils/spatial-nav';

  type SavedAccount = { id: number; login: string; active: boolean };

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
    onAdmin?: () => void;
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
    onAdmin,
    onNavigate,
  }: Props = $props();

  let expanded = $state(false);
  let activeCol = $state<'primary' | 'sub'>('primary');
  let hoveredSectionId = $state<string | null>(null);
  let sidebarEl = $state<HTMLElement | null>(null);
  let firstAccountBtnEl = $state<HTMLButtonElement | null>(null);
  let profileLogin = $state('');
  let profileAvatar = $state<string | null>(null);
  let profileStatus = $state('');
  let savedAccounts = $state<SavedAccount[]>([]);
  let accountsBusy = $state(false);
  let tabPeekLabel = $state('');
  let tabPeekTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSeenTabId = '';
  let dockCache = $state<Record<string, { pageTitle: string; tabs: TitleBarPageDockTab[] }>>({});
  let pendingPreviewTab: { sectionId: string; tabId: string; timer: ReturnType<typeof setTimeout> | null } | null = null;

  const DEFAULT_SECTION_TABS: Record<string, { pageTitle: string; tabs: TitleBarPageDockTab[] }> = {
    home: {
      pageTitle: 'Главная',
      tabs: HOME_TAB_DEFS.map((t) => ({ id: t.id, label: t.label })),
    },
    popular: {
      pageTitle: 'Популярное',
      tabs: [
        { id: 'all', label: 'Все' },
        { id: 'ongoing', label: 'Онгоинги' },
        { id: 'completed', label: 'Завершённые' },
      ],
    },
    collections: {
      pageTitle: 'Коллекции',
      tabs: [
        { id: 'overview', label: 'Обзор' },
        { id: 'recommended', label: 'Под ваш вкус' },
        { id: 'mine', label: 'Мои коллекции' },
      ],
    },
    bookmarks: {
      pageTitle: 'Закладки',
      tabs: [
        { id: 'watching', label: 'Смотрю' },
        { id: 'planned', label: 'В планах' },
        { id: 'watched', label: 'Просмотрено' },
        { id: 'hold', label: 'Отложено' },
        { id: 'dropped', label: 'Брошено' },
        { id: 'favorites', label: 'Избранное' },
        { id: 'history', label: 'История' },
      ],
    },
    feed: {
      pageTitle: 'Лента',
      tabs: [
        { id: 'latest', label: 'Свежее' },
        { id: 'popular', label: 'Популярное' },
        { id: 'subscriptions', label: 'Подписки' },
      ],
    },
  };

  const unreadCount = $derived($notificationUnreadCount);
  const searchActive = $derived(currentPath.startsWith('/search'));
  const anyDrawerOpen = $derived(scheduleOpen || notificationsOpen || settingsOpen || profileOpen);
  const canSwitchAccounts = $derived(typeof window !== 'undefined' && !!window.anixApi?.auth?.listAccounts);

  // Категории и опции текущей страницы (из $titlebarPageDock)
  const dock = $derived($titlebarPageDock);
  const dockTabs = $derived<TitleBarPageDockTab[]>(!searchActive && dock?.tabs?.length ? dock.tabs : []);
  const dockActions = $derived<TitleBarPageDockAction[]>(
    !searchActive && dock?.actions?.length
      ? dock.actions.filter((a) => !a.disabled)
      : [],
  );

  // Определяем, какой раздел сейчас является активным на экране
  const currentSectionId = $derived.by(() => {
    if (searchActive) return 'search';
    for (const item of tvNavItems) {
      if (isSidebarTabActive(item.href, currentPath)) return item.id;
    }
    return null;
  });

  // Какой раздел показывать во второй колонке (тот, на который навели/сфокусировались, иначе активный)
  const displayedSectionId = $derived(hoveredSectionId ?? currentSectionId);
  const isShowingLiveDock = $derived(
    displayedSectionId != null
      && displayedSectionId !== 'account'
      && displayedSectionId === currentSectionId,
  );
  const hasAccountSub = $derived(displayedSectionId === 'account' && $isAuthenticated);
  const previewData = $derived.by(() => {
    const id = displayedSectionId;
    if (!id || id === 'account' || id === currentSectionId) return null;
    return dockCache[id] ?? DEFAULT_SECTION_TABS[id] ?? null;
  });
  const subTitle = $derived(
    hasAccountSub
      ? 'Аккаунт'
      : isShowingLiveDock
        ? (dock?.pageTitle || 'Категории')
        : (previewData?.pageTitle || 'Категории'),
  );
  const subTabs = $derived<TitleBarPageDockTab[]>(
    isShowingLiveDock ? dockTabs : (previewData?.tabs ?? []),
  );
  const subActions = $derived<TitleBarPageDockAction[]>(isShowingLiveDock ? dockActions : []);
  const hasSubColumn = $derived(hasAccountSub || subTabs.length > 0 || subActions.length > 0);
  const activeTabObj = $derived(dockTabs.find((t) => t.id === dock?.activeTabId) ?? dockTabs[0] ?? null);

  // Кешируем реальные вкладки каждого раздела, как только пользователь его посетил
  $effect(() => {
    const secId = currentSectionId;
    const curDock = dock;
    if (!secId || searchActive || !curDock?.tabs?.length) return;
    const cachedTabs = curDock.tabs.map((t) => ({ id: t.id, label: t.label, badge: t.badge, dividerBefore: t.dividerBefore }));
    dockCache[secId] = {
      pageTitle: curDock.pageTitle || DEFAULT_SECTION_TABS[secId]?.pageTitle || '',
      tabs: cachedTabs,
    };
    if (pendingPreviewTab && pendingPreviewTab.sectionId === secId && curDock.onSelectTab) {
      const targetTabId = pendingPreviewTab.tabId;
      if (pendingPreviewTab.timer) clearTimeout(pendingPreviewTab.timer);
      pendingPreviewTab = null;
      curDock.onSelectTab(targetTabId);
    }
  });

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
    const p = (window as unknown as { __anixProfile?: { login?: string; avatar?: string; status?: string } }).__anixProfile;
    profileLogin = p?.login || '';
    profileAvatar = p?.avatar ? resolveCdnAssetUrl(p.avatar) : null;
    profileStatus = typeof p?.status === 'string' ? p.status.trim() : '';
  }

  async function loadAccountMenuData() {
    syncProfile();
    if (!canSwitchAccounts) {
      savedAccounts = [];
      return;
    }
    try {
      const res = await window.anixApi?.auth?.listAccounts?.();
      savedAccounts = Array.isArray(res?.accounts) ? res.accounts : [];
    } catch {
      savedAccounts = [];
    }
  }

  function openAccountSub(moveFocus: boolean) {
    if (!$isAuthenticated) return;
    hoveredSectionId = 'account';
    expanded = true;
    void loadAccountMenuData();
    if (moveFocus) {
      activeCol = 'sub';
      requestAnimationFrame(() => {
        firstAccountBtnEl?.focus();
      });
    }
  }

  function closeSidebar() {
    expanded = false;
    hoveredSectionId = null;
    activeCol = 'primary';
  }

  async function handleSwitchAccount(acc: SavedAccount) {
    if (accountsBusy) return;
    if (acc.active) {
      closeSidebar();
      return;
    }
    accountsBusy = true;
    try {
      const res = await window.anixApi?.auth?.switchAccount?.(acc.id);
      if (!res?.success) throw new Error('switch failed');
      closeSidebar();
      if (!res.alreadyActive) {
        await applyAccountSessionChange();
      }
    } catch {
      showToast('Не удалось переключить аккаунт', 'err');
    } finally {
      accountsBusy = false;
    }
  }

  onMount(() => {
    syncProfile();
    window.addEventListener('anix:profileUpdated', syncProfile);
    window.addEventListener('anix:authChanged', syncProfile);
    return () => {
      if (tabPeekTimer) clearTimeout(tabPeekTimer);
      if (sectionSwitchFrame) cancelAnimationFrame(sectionSwitchFrame);
      if (pendingPreviewTab?.timer) clearTimeout(pendingPreviewTab.timer);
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
      const navEl = target.closest<HTMLElement>('[data-tv-section]');
      const secId = navEl?.dataset.tvSection ?? null;
      if (secId === 'account' && $isAuthenticated) {
        if (hoveredSectionId !== 'account') {
          hoveredSectionId = 'account';
          void loadAccountMenuData();
        }
      } else if (secId) {
        hoveredSectionId = secId;
      } else {
        hoveredSectionId = null;
      }
    }
  }

  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (sidebarEl && next && sidebarEl.contains(next)) return;
    expanded = false;
    hoveredSectionId = null;
  }

  let sectionSwitchFrame: number | null = null;

  function goToSection(item: SidebarNavItemDef, e: MouseEvent) {
    e.preventDefault();
    onNavigate?.();
    if (item.href === '/bookmarks' && !requireAuth()) return;
    if (sectionSwitchFrame) {
      cancelAnimationFrame(sectionSwitchFrame);
      sectionSwitchFrame = null;
    }
    hoveredSectionId = item.id;
    navigateSidebarTab(item.href);
    // Даём новой странице смонтироваться и опубликовать категории/фильтры в $titlebarPageDock
    sectionSwitchFrame = requestAnimationFrame(() => {
      sectionSwitchFrame = null;
      if (hasSubColumn) {
        expanded = true;
        activeCol = 'sub';
        void tick().then(() => { if (expanded && activeCol === 'sub') focusSidebar(true); });
      } else {
        closeSidebar();
        focusMainContent();
      }
    });
  }

  function goToSearch(e: MouseEvent) {
    e.preventDefault();
    onNavigate?.();
    closeSidebar();
    (window as unknown as { __anixOpenSearchDock?: boolean }).__anixOpenSearchDock = true;
    navigate('/search');
    // The navigation listener focuses the search field once the page mounts.
  }

  function selectDockTab(tab: TitleBarPageDockTab, e: MouseEvent) {
    e.preventDefault();
    (e.currentTarget as HTMLElement | null)?.blur?.();
    if (isShowingLiveDock) {
      dock?.onSelectTab?.(tab.id);
      closeSidebar();
      requestAnimationFrame(() => focusMainContent());
      return;
    }
    const targetSecId = displayedSectionId;
    const targetItem = targetSecId ? tvNavItems.find((i) => i.id === targetSecId) : null;
    if (!targetItem) return;
    if (targetItem.href === '/bookmarks' && !requireAuth()) return;
    if (pendingPreviewTab?.timer) clearTimeout(pendingPreviewTab.timer);
    pendingPreviewTab = {
      sectionId: targetItem.id,
      tabId: tab.id,
      timer: setTimeout(() => {
        pendingPreviewTab = null;
      }, 3000),
    };
    navigateSidebarTab(targetItem.href);
    closeSidebar();
    requestAnimationFrame(() => focusMainContent());
  }

  function runDockAction(action: TitleBarPageDockAction, e: MouseEvent) {
    e.preventDefault();
    const btn = e.currentTarget as HTMLButtonElement;
    btn?.blur?.();
    closeSidebar();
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
    if (!sidebarEl?.contains(document.activeElement)) {
      expanded = false;
      hoveredSectionId = null;
    }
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
        data-tv-section="search"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={searchActive && !anyDrawerOpen}
        aria-current={searchActive && !anyDrawerOpen ? 'page' : undefined}
        onmouseenter={() => { hoveredSectionId = 'search'; }}
        onclick={goToSearch}
      >
        <span class="tv-sidebar__icon">{@html shellIconSearch(20)}</span>
        <span class="tv-sidebar__label">Поиск</span>
      </a>

      {#each tvNavItems as item (item.id)}
        {@const active = !searchActive && !anyDrawerOpen && isSidebarTabActive(item.href, currentPath)}
        <a
          href={`#${item.href}`}
          data-tv-section={item.id}
          class="tv-sidebar__item"
          class:tv-sidebar__item--active={active}
          class:tv-sidebar__item--guest={item.href === '/bookmarks' && !$isAuthenticated}
          aria-current={active ? 'page' : undefined}
          onmouseenter={() => { hoveredSectionId = item.id; }}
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
        data-tv-section="schedule"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={scheduleOpen}
        onmouseenter={() => { hoveredSectionId = 'schedule'; }}
        onclick={() => {
          closeSidebar();
          onSchedule?.();
        }}
      >
        <span class="tv-sidebar__icon">{@html shellIconCalendar(20)}</span>
        <span class="tv-sidebar__label">Расписание</span>
      </button>

      <button
        type="button"
        data-tv-section="notifications"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={notificationsOpen}
        onmouseenter={() => { hoveredSectionId = 'notifications'; }}
        onclick={() => {
          closeSidebar();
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
        data-tv-section="settings"
        class="tv-sidebar__item"
        class:tv-sidebar__item--active={settingsOpen}
        onmouseenter={() => { hoveredSectionId = 'settings'; }}
        onclick={() => {
          closeSidebar();
          onSettings?.();
        }}
      >
        <span class="tv-sidebar__icon">{@html shellIconSettings(20)}</span>
        <span class="tv-sidebar__label">Настройки</span>
      </button>

      <button
        type="button"
        data-tv-section="account"
        class="tv-sidebar__item tv-sidebar__item--profile"
        class:tv-sidebar__item--active={profileOpen || (expanded && displayedSectionId === 'account')}
        aria-haspopup={$isAuthenticated ? 'menu' : undefined}
        aria-expanded={$isAuthenticated ? expanded && displayedSectionId === 'account' : undefined}
        onmouseenter={() => {
          if ($isAuthenticated) {
            hoveredSectionId = 'account';
            void loadAccountMenuData();
          } else {
            hoveredSectionId = null;
          }
        }}
        onclick={(e) => {
          if (!$isAuthenticated) {
            closeSidebar();
            onProfile?.(e);
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          openAccountSub(true);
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
      data-tv-displayed-section={displayedSectionId ?? ''}
      aria-label={subTitle}
      aria-hidden={!expanded}
      inert={!expanded ? true : undefined}
      onmouseenter={() => { activeCol = 'sub'; }}
    >
      {#if hasAccountSub}
        <div class="tv-sidebar__sub-header">
          <span class="tv-sidebar__sub-title">Аккаунт</span>
        </div>

        <div class="tv-sidebar__account-card">
          <span class="tv-sidebar__account-avatar">
            {#if profileAvatar}
              <img src={profileAvatar} alt="" />
            {:else}
              {@html shellIconUser(20)}
            {/if}
          </span>
          <div class="tv-sidebar__account-meta">
            <span class="tv-sidebar__account-name">{profileLogin || 'Профиль'}</span>
            {#if profileStatus}
              <span class="tv-sidebar__account-status">{profileStatus}</span>
            {/if}
          </div>
        </div>

        <div class="tv-sidebar__sub-list" role="menu" aria-label="Меню аккаунта">
          <button
            bind:this={firstAccountBtnEl}
            type="button"
            role="menuitem"
            class="tv-sidebar__sub-item tv-sidebar__sub-item--action"
            onclick={(e) => {
              closeSidebar();
              onProfile?.(e);
            }}
          >
            <span class="tv-sidebar__sub-icon">{@html shellIconUser(18)}</span>
            <span class="tv-sidebar__sub-label">Открыть профиль</span>
          </button>

          <button
            type="button"
            role="menuitem"
            class="tv-sidebar__sub-item tv-sidebar__sub-item--action"
            onclick={() => {
              closeSidebar();
              if (!requireAuth()) return;
              profilePanelPendingEditScreen.set('menu');
              openProfilePanel();
            }}
          >
            <span class="tv-sidebar__sub-icon">{@html shellIconEdit(18)}</span>
            <span class="tv-sidebar__sub-label">Редактировать</span>
          </button>

          <button
            type="button"
            role="menuitem"
            class="tv-sidebar__sub-item tv-sidebar__sub-item--action"
            onclick={() => {
              closeSidebar();
              onSettings?.();
            }}
          >
            <span class="tv-sidebar__sub-icon">{@html shellIconSettings(18)}</span>
            <span class="tv-sidebar__sub-label">Настройки</span>
          </button>

          {#if $isTeamMember && onAdmin}
            <button
              type="button"
              role="menuitem"
              class="tv-sidebar__sub-item tv-sidebar__sub-item--action"
              onclick={() => {
                closeSidebar();
                onAdmin?.();
              }}
            >
              <span class="tv-sidebar__sub-icon">{@html shellIconShield(18)}</span>
              <span class="tv-sidebar__sub-label">Команда</span>
            </button>
          {/if}
        </div>

        {#if canSwitchAccounts}
          <div class="tv-sidebar__sub-actions" role="menu" aria-label="Смена аккаунта">
            <span class="tv-sidebar__sub-section">Аккаунты</span>
            {#each savedAccounts as acc (acc.id)}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={acc.active}
                class="tv-sidebar__sub-item tv-sidebar__sub-item--action"
                class:tv-sidebar__sub-item--active={acc.active}
                disabled={accountsBusy}
                onclick={() => void handleSwitchAccount(acc)}
              >
                <span class="tv-sidebar__sub-icon tv-sidebar__sub-check">
                  {#if acc.active}
                    {@html iconCheck(16)}
                  {/if}
                </span>
                <span class="tv-sidebar__sub-label">{acc.login}</span>
              </button>
            {/each}

            <button
              type="button"
              role="menuitem"
              class="tv-sidebar__sub-item tv-sidebar__sub-item--action"
              onclick={() => {
                closeSidebar();
                openLoginPrompt();
              }}
            >
              <span class="tv-sidebar__sub-icon">{@html shellIconPlus(18)}</span>
              <span class="tv-sidebar__sub-label">Добавить аккаунт</span>
            </button>
          </div>
        {/if}
      {:else}
        <div class="tv-sidebar__sub-header">
          <span class="tv-sidebar__sub-title">{subTitle}</span>
        </div>

        {#if subTabs.length > 0}
          <div class="tv-sidebar__sub-list" role="tablist" aria-label="Категории раздела">
            {#each subTabs as tab (tab.id)}
              {@const isTabActive = isShowingLiveDock && dock?.activeTabId === tab.id}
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

        {#if subActions.length > 0}
          <div class="tv-sidebar__sub-actions" aria-label="Параметры раздела">
            <span class="tv-sidebar__sub-section">Параметры</span>
            {#each subActions as action (action.id)}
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
      {/if}
    </div>
  {/if}
</aside>
