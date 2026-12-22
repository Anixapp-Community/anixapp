<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import {
    shellNavIcon,
    shellIconBack,
    shellIconForward,
    shellIconRefresh,
    shellIconBell,
    shellIconCalendar,
    shellIconTv,
    shellIconUser,
    shellIconSettings,
    shellIconSearch,
    shellIconComments,
    shellIconCollectionAdd,
    shellIconStatus,
  } from './shell-icons';
  import {
    iconChevronDown,
    iconChevronLeft,
    iconChevronRight,
    iconCopy,
    iconDownload,
    iconMoreHorizontal,
    iconShuffle,
    iconSparkles,
    iconX,
  } from './icons';
  import UserAvatar from './UserAvatar.svelte';
  import { isMac, shortcutLabel } from '../utils/platform';
  import { uiScrollBehavior, getCssZoom, isTvMode } from '../platform/tv';
  import { platformPreview, fullscreenPreview } from '../stores/admin-helper';
  import { isAuthenticated } from '../stores/auth';
  import { goBack, goForward, refreshCurrentPage } from '../stores/navigation';
  import { notificationUnreadCount, refreshNotificationUnreadCount } from '../stores/notifications';
  import {
    startDeviceNotificationPolling,
    startBadgeAchievementPolling,
    resetDeviceNotificationBaseline,
    loadDeviceNotificationSettings,
  } from '../stores/device-notifications';
  import { startNotificationSoundListener } from '../utils/notification-sound';
  import ConnectionBanner from './ConnectionBanner.svelte';
  import TitleBarSearchIsland from './TitleBarSearchIsland.svelte';
  import UiV2Tooltip from './uikit-v2/UiV2Tooltip.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './uikit-v2/UiV2PopupMenu.svelte';
  import TitleInfoTrigger from './TitleInfoTrigger.svelte';
  import { titlebarReleaseActions } from '../stores/titlebar-release-actions';
  import { titlebarCollectionActions } from '../stores/titlebar-collection-actions';
  import { titlebarPageDock } from '../stores/titlebar-page-dock';
  import { titlebarMediaDock } from '../stores/titlebar-media-dock';
  import AccountBanBadge from './AccountBanBadge.svelte';
  import { refreshAccountBan, resetAccountBan } from '../stores/account-ban';
  import { computeTitlebarZoneColors, type TitlebarZoneColors } from '../utils/titlebar-luminance';

  const hasWindowApi = typeof (window as any).electron?.window !== 'undefined';
  const effectiveIsMac = $derived($platformPreview === 'mac' || ($platformPreview === 'auto' && isMac));
  const showMobileWinBar = $derived(mobileLayout && hasWindowApi && !effectiveIsMac);
  const showMacPreviewTrafficLights = $derived($platformPreview === 'mac' && !isMac && !$fullscreenPreview && !$titlebarMediaDock);
  const previewSearchShortcut = $derived(
    $platformPreview === 'mac' ? '⌘K' : $platformPreview === 'win' ? 'Ctrl+K' : shortcutLabel('Ctrl+K'),
  );

  interface Props {
    mobileLayout?: boolean;
    appLogoSrc?: string;
    currentPath?: string;
    profileOpen?: boolean;
    onHome?: () => void;
    onSearch?: () => void;
    onSearchUsers?: () => void;
    searchActive?: boolean;
    onMobileMenu?: () => void;
    onNotifications?: () => void;
    notificationsOpen?: boolean;
    onSchedule?: () => void;
    scheduleOpen?: boolean;
    onSettings?: () => void;
    settingsOpen?: boolean;
    onProfile?: (event: MouseEvent) => void;
    onConnectionRetry?: () => void | Promise<void>;
  }

  let {
    mobileLayout = false,
    appLogoSrc = '',
    currentPath = '/',
    profileOpen = false,
    onHome,
    onSearch,
    onSearchUsers,
    searchActive = false,
    onMobileMenu,
    onNotifications,
    notificationsOpen = false,
    onSchedule,
    scheduleOpen = false,
    onSettings,
    settingsOpen = false,
    onProfile,
    onConnectionRetry,
  }: Props = $props();

  let avatarUrl: string | null = $state(null);
  let hasUnreadNotifications = $state(false);
  const unreadCount = $derived($notificationUnreadCount);
  let appVersion = $state('');
  let minimizeToTray = $state(false);
  let isMaximized = $state(false);

  function syncAvatarFromGlobalProfile() {
    const profile = (window as any).__anixProfile;
    avatarUrl = profile?.avatar ? resolveCdnAssetUrl(profile.avatar) : null;
  }

  async function loadAppVersion() {
    try {
      const versions = await window.electron?.getVersions?.();
      const v = versions?.app || (await window.electron?.getAppVersion?.());
      if (v) appVersion = String(v).replace(/^v/i, '');
    } catch {
      // ignore
    }
  }

  async function loadWindowBehavior() {
    try {
      const settings = await window.electron?.getSettings?.();
      minimizeToTray = settings?.minimizeToTray === true;
    } catch {
      // ignore
    }
  }

  async function loadWindowState() {
    try {
      isMaximized = (await window.electron?.window?.isMaximized?.()) === true;
    } catch {
      // ignore
    }
  }

  onMount(() => {
    syncAvatarFromGlobalProfile();
    void refreshAccountBan();
    void loadAppVersion();
    void loadWindowBehavior();
    void loadWindowState();

    const stopMaximizedChanges = window.electron?.window?.onMaximizedChanged?.((value) => {
      isMaximized = value;
    });

    const onMinimizeToTrayChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ minimizeToTray?: boolean }>).detail;
      if (typeof detail?.minimizeToTray === 'boolean') minimizeToTray = detail.minimizeToTray;
    };
    window.addEventListener('anix:minimizeToTrayChanged', onMinimizeToTrayChanged);

    const onProfileUpdated = () => {
      syncAvatarFromGlobalProfile();
      void refreshAccountBan(true);
    };
    window.addEventListener('anix:profileUpdated', onProfileUpdated);

    const unsubUnread = notificationUnreadCount.subscribe((n) => {
      hasUnreadNotifications = n > 0;
    });
    const unsubAuth = isAuthenticated.subscribe((ok) => {
      if (ok) {
        void refreshNotificationUnreadCount();
      } else {
        notificationUnreadCount.set(0);
        resetDeviceNotificationBaseline();
        avatarUrl = null;
        resetAccountBan();
      }
    });
    void refreshNotificationUnreadCount();
    void loadDeviceNotificationSettings();
    const unreadPoll = setInterval(() => {
      void refreshNotificationUnreadCount();
    }, 60_000);

    // Уведомления устройства: опрашиваем новые и показываем тост/баннер.
    // Poll — запасной канал, если FCM topic ещё не подписан; при активном FCM тосты идут пушем.
    const stopDevicePolling = startDeviceNotificationPolling(45_000);
    // Значки: на Android только FCM; на ПК дополнительно смотрим каталог badges.
    const stopBadgePolling = startBadgeAchievementPolling(60_000);
    const stopSound = startNotificationSoundListener();

    return () => {
      window.removeEventListener('anix:profileUpdated', onProfileUpdated);
      window.removeEventListener('anix:minimizeToTrayChanged', onMinimizeToTrayChanged);
      stopMaximizedChanges?.();
      unsubUnread();
      unsubAuth();
      clearInterval(unreadPoll);
      stopDevicePolling();
      stopBadgePolling();
      stopSound();
    };
  });

  let isRefreshing = $state(false);
  let searchHidden = $state(false);
  let searchFocused = $state(false);
  let dragHovered = $state(false);
  let titlebarHovered = $state(false);
  let releaseSearchExpanded = $state(false);
  let pageDockSearchExpanded = $state(false);
  let scrolledSearchExpanded = $state(false);
  let titlebarEl = $state<HTMLDivElement | null>(null);
  let lastScrollTop = 0;

  const mediaDock = $derived($titlebarMediaDock);
  const releaseActions = $derived($titlebarReleaseActions);
  const collectionActions = $derived($titlebarCollectionActions);
  const pageDock = $derived($titlebarPageDock);
  const showMediaDock = $derived(!!mediaDock);
  const showReleaseDock = $derived(!mediaDock && !!releaseActions && !releaseSearchExpanded);
  const showCollectionDock = $derived(!mediaDock && !releaseActions && !!collectionActions && !releaseSearchExpanded);
  const showPageDock = $derived(!mediaDock && !releaseActions && !collectionActions && !!pageDock && !pageDockSearchExpanded);
  const mobileSearchExpanded = $derived(
    mobileLayout
    && (
      (showPageDock && !!pageDock?.search?.open)
      || (islandMode === 'search' && (searchFocused || releaseSearchExpanded || pageDockSearchExpanded || scrolledSearchExpanded))
    )
  );
  const mobileSingleRow = $derived(
    mobileLayout && !mobileSearchExpanded && !showMediaDock && islandMode === 'search'
  );
  const mobileQueryPillInfo = $derived.by(() => {
    if (!mobileLayout || showMediaDock) return null;
    if (showPageDock && pageDock?.search) {
      const qVal = pageDock.search.value?.trim() ?? '';
      return {
        text: qVal || pageDock.search.placeholder || 'Поиск…',
        filled: !!qVal,
        kind: 'page' as const,
      };
    }
    if (profileOpen || currentPath.startsWith('/profile')) {
      return {
        text: 'Поиск пользователей',
        filled: false,
        kind: 'users' as const,
      };
    }
    return {
      text: 'Поиск тайтлов',
      filled: false,
      kind: 'global' as const,
    };
  });

  function handleMobileQueryPillClick(e: MouseEvent) {
    const info = mobileQueryPillInfo;
    if (!info) return;
    if (info.kind === 'page' && pageDock?.search) {
      const searchAct = pageDock.actions?.find((a) => a.id === 'search' || a.id === 'search-trigger');
      if (searchAct) {
        searchAct.onClick(e, e.currentTarget as HTMLButtonElement);
      } else {
        pageDock.search.onOpenChange(true);
      }
      return;
    }
    if (info.kind === 'users') {
      onSearchUsers?.();
      return;
    }
    void expandReleaseSearch();
  }
  const showCompactSearchBtn = $derived(
    !mediaDock
    && !(showPageDock && pageDock?.hideCompactSearch)
    && (
      showReleaseDock
      || showCollectionDock
      || showPageDock
      || (!releaseActions && !collectionActions && !pageDock && searchHidden && !searchFocused && !scrolledSearchExpanded)
    )
  );
  const islandMode = $derived<'media' | 'release' | 'collection' | 'page' | 'search'>(
    showMediaDock && mediaDock
      ? 'media'
      : showReleaseDock && releaseActions
        ? 'release'
        : showCollectionDock && collectionActions
          ? 'collection'
          : showPageDock && pageDock
            ? 'page'
            : 'search'
  );
  const islandHidden = $derived(
    islandMode === 'search'
    && !releaseSearchExpanded
    && !pageDockSearchExpanded
    && !scrolledSearchExpanded
    && searchHidden
    && !searchFocused
  );
  let spaceEl = $state<HTMLDivElement | null>(null);
  let leftZoneEl = $state<HTMLDivElement | null>(null);
  let islandEl = $state<HTMLDivElement | null>(null);
  let rightZoneEl = $state<HTMLDivElement | null>(null);
  let mediaPaneEl = $state<HTMLDivElement | null>(null);
  let releasePaneEl = $state<HTMLDivElement | null>(null);
  let collectionPaneEl = $state<HTMLDivElement | null>(null);
  let pagePaneEl = $state<HTMLDivElement | null>(null);
  let islandWidth = $state<number | null>(null);
  let islandAnimated = $state(false);
  let zoneColors = $state<TitlebarZoneColors | null>(null);

  function measureChildrenNaturalWidth(container: HTMLElement): number {
    const cssZoom = getCssZoom();
    const elWidth = (el: HTMLElement): number => {
      const ow = el.offsetWidth;
      if (ow > 0) return ow;
      return el.getBoundingClientRect().width / cssZoom;
    };
    const cs = getComputedStyle(container);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const gap = parseFloat(cs.columnGap || cs.gap) || 0;
    const kids = Array.from(container.children) as HTMLElement[];
    let total = padX + Math.max(0, kids.length - 1) * gap;
    for (const kid of kids) {
      const kcs = getComputedStyle(kid);
      const marginX = (parseFloat(kcs.marginLeft) || 0) + (parseFloat(kcs.marginRight) || 0);
      total += marginX;
      if (kid.classList.contains('titlebar__page-tabs')) {
        const tcs = getComputedStyle(kid);
        const tPad = (parseFloat(tcs.paddingLeft) || 0) + (parseFloat(tcs.paddingRight) || 0);
        const tGap = parseFloat(tcs.columnGap || tcs.gap) || 0;
        const items = Array.from(kid.children).filter(
          (el): el is HTMLElement =>
            el instanceof HTMLElement && !el.classList.contains('titlebar__page-tabs-indicator'),
        );
        total += tPad + Math.max(0, items.length - 1) * tGap;
        for (const item of items) {
          const ics = getComputedStyle(item);
          const imX = (parseFloat(ics.marginLeft) || 0) + (parseFloat(ics.marginRight) || 0);
          total += imX + elWidth(item);
        }
      } else {
        total += elWidth(kid);
      }
    }
    return Math.ceil(total);
  }

  function measureIslandWidth() {
    const space = spaceEl;
    if (!space) return;
    const avail = Math.max(120, Math.floor(space.clientWidth));
    let next: number | null = null;
    if (islandMode === 'search') {
      next = Math.min(avail, 420);
    } else if (islandMode === 'media' && mediaPaneEl) {
      const natural = measureChildrenNaturalWidth(mediaPaneEl);
      if (natural > 0) {
        next = Math.min(avail, natural);
      }
    } else if (islandMode === 'page' && pagePaneEl) {
      if (pageDock?.search?.open) {
        const target = pageDockSearchRightActions.length > 0 ? 496 : 420;
        next = Math.min(avail, target);
      } else {
        const natural = measureChildrenNaturalWidth(pagePaneEl);
        if (natural > 0) {
          next = Math.min(avail, 1080, natural);
        }
      }
    } else if (islandMode === 'release' && releasePaneEl) {
      const natural = measureChildrenNaturalWidth(releasePaneEl);
      if (natural > 0) {
        next = Math.min(avail, natural);
      }
    } else if (islandMode === 'collection' && collectionPaneEl) {
      const natural = measureChildrenNaturalWidth(collectionPaneEl);
      if (natural > 0) {
        next = Math.min(avail, natural);
      }
    }
    if (next != null) {
      if (next !== islandWidth) islandWidth = next;
      if (!islandAnimated) {
        requestAnimationFrame(() => {
          islandAnimated = true;
        });
      }
    }
  }

  let lumRaf = 0;
  function scheduleLuminanceUpdate() {
    if (isTvMode()) return;
    if (lumRaf) return;
    lumRaf = requestAnimationFrame(() => {
      lumRaf = 0;
      if (!titlebarEl) return;
      zoneColors = computeTitlebarZoneColors(
        titlebarEl,
        leftZoneEl,
        islandEl,
        rightZoneEl,
        () => scheduleLuminanceUpdate()
      );
    });
  }

  $effect(() => {
    void islandMode;
    void mediaDock;
    void releaseActions;
    void collectionActions;
    void pageDock;
    void pageDock?.tabs;
    void pageDock?.actions;
    void pageDock?.profile;
    void pageDock?.search?.open;
    void tick().then(() => {
      measureIslandWidth();
      scheduleLuminanceUpdate();
      requestAnimationFrame(() => {
        measureIslandWidth();
        if (showPageDock && !pageDock?.search?.open) {
          syncPageTabIndicator(false);
          updatePageTabsFade();
        }
      });
    });
  });

  $effect(() => {
    const space = spaceEl;
    if (!space) return;
    const ro = new ResizeObserver(() => {
      measureIslandWidth();
      scheduleLuminanceUpdate();
      if (showPageDock) {
        syncPageTabIndicator(false);
        updatePageTabsFade();
      }
    });
    ro.observe(space);
    return () => ro.disconnect();
  });

  onMount(() => {
    const tv = isTvMode();
    if (!tv) scheduleLuminanceUpdate();
    const t1 = window.setTimeout(() => {
      measureIslandWidth();
      if (!tv) scheduleLuminanceUpdate();
    }, 180);
    const t2 = tv ? null : window.setTimeout(() => scheduleLuminanceUpdate(), 550);
    void document.fonts?.ready?.then(() => measureIslandWidth());

    if (tv) {
      return () => {
        clearTimeout(t1);
      };
    }

    const onTrigger = () => scheduleLuminanceUpdate();
    window.addEventListener('scroll', onTrigger, { capture: true, passive: true });
    window.addEventListener('resize', onTrigger, { passive: true });
    window.addEventListener('anix:customBgChanged', onTrigger);
    window.addEventListener('anix:releaseBackdropReady', onTrigger);
    window.addEventListener('anix:themeChanged', onTrigger);
    window.addEventListener('hashchange', onTrigger);
    window.addEventListener('popstate', onTrigger);

    const mo = new MutationObserver(() => scheduleLuminanceUpdate());
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme-id', 'style', 'class'],
    });
    const layoutEl = document.querySelector('.layout');
    if (layoutEl) {
      mo.observe(layoutEl, { attributes: true, attributeFilter: ['class'] });
    }

    return () => {
      clearTimeout(t1);
      if (t2 != null) clearTimeout(t2);
      if (lumRaf) cancelAnimationFrame(lumRaf);
      window.removeEventListener('scroll', onTrigger, { capture: true });
      window.removeEventListener('resize', onTrigger);
      window.removeEventListener('anix:customBgChanged', onTrigger);
      window.removeEventListener('anix:releaseBackdropReady', onTrigger);
      window.removeEventListener('anix:themeChanged', onTrigger);
      window.removeEventListener('hashchange', onTrigger);
      window.removeEventListener('popstate', onTrigger);
      mo.disconnect();
    };
  });
  const searchShortcut = shortcutLabel('Ctrl+K');
  let statusMenuOpen = $state(false);
  let statusBtnEl = $state<HTMLButtonElement | null>(null);
  let pageTabsEl = $state<HTMLDivElement | null>(null);
  let pageSearchInputEl = $state<HTMLInputElement | null>(null);
  let pageTabIndicator = $state<{ left: number; width: number; ready: boolean }>({ left: 0, width: 0, ready: false });
  let pageTabsFadeLeft = $state(false);
  let pageTabsFadeRight = $state(false);
  let lastPageTabBadges = $state<Record<string, string | number>>({});

  $effect(() => {
    const tabs = pageDock?.tabs;
    const prev = untrack(() => lastPageTabBadges);
    if (!tabs) {
      if (Object.keys(prev).length > 0) lastPageTabBadges = {};
      return;
    }
    let changed = false;
    const next = { ...prev };
    for (const tab of tabs) {
      if (tab.badge != null && tab.badge !== '' && next[tab.id] !== tab.badge) {
        next[tab.id] = tab.badge;
        changed = true;
      }
    }
    if (changed) lastPageTabBadges = next;
  });

  $effect(() => {
    const el = pageTabsEl;
    const _tabs = pageDock?.tabs;
    void _tabs;
    if (!el || !showPageDock || pageDockSearchOpen) return;
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      syncPageTabIndicator(false);
      measureIslandWidth();
    });
    for (const btn of el.querySelectorAll<HTMLElement>('.titlebar__page-tab-item')) {
      ro.observe(btn);
    }
    return () => ro.disconnect();
  });

  const pageDockLeftActions = $derived(
    (pageDock?.actions ?? []).filter((a) => a.position === 'left')
  );
  const pageDockRightActions = $derived(
    (pageDock?.actions ?? []).filter((a) => a.position !== 'left')
  );
  const pageDockSearchRightActions = $derived(
    pageDockRightActions.filter((a) => a.keepInSearch)
  );
  const pageDockSearchOpen = $derived(!!pageDock?.search?.open);

  $effect(() => {
    if (!showPageDock || !pageDockSearchOpen) return;
    void tick().then(() => {
      pageSearchInputEl?.focus();
    });
  });

  function handlePageSearchKeydown(e: KeyboardEvent) {
    const search = pageDock?.search;
    if (search?.onKeydown) {
      search.onKeydown(e);
      if (e.defaultPrevented) return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (!search) return;
    if (search.value) search.onClear();
    search.onOpenChange(false);
  }

  function updatePageTabsFade() {
    const el = pageTabsEl;
    if (!el) {
      pageTabsFadeLeft = false;
      pageTabsFadeRight = false;
      return;
    }
    const overflows = el.scrollWidth > el.clientWidth + 4;
    if (!overflows) {
      pageTabsFadeLeft = false;
      pageTabsFadeRight = false;
      return;
    }
    pageTabsFadeLeft = el.scrollLeft > 4;
    pageTabsFadeRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
  }

  $effect(() => {
    const el = pageTabsEl;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      updatePageTabsFade();
      syncPageTabIndicator(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  });

  function syncPageTabIndicator(scrollActiveIntoView = false) {
    const el = pageTabsEl;
    if (!el) return;
    const activeBtn = el.querySelector<HTMLButtonElement>('.titlebar__page-tab-item--active');
    if (!activeBtn) {
      pageTabIndicator = { left: 0, width: 0, ready: false };
      return;
    }
    pageTabIndicator = {
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    };
    if (scrollActiveIntoView) {
      const targetLeft = activeBtn.offsetLeft - (el.clientWidth - activeBtn.offsetWidth) / 2;
      el.scrollTo({ left: Math.max(0, targetLeft), behavior: uiScrollBehavior() });
    }
    updatePageTabsFade();
  }

  $effect(() => {
    const _tabs = pageDock?.tabs;
    const _active = pageDock?.activeTabId;
    const _show = showPageDock;
    const _searchOpen = pageDockSearchOpen;
    void _tabs;
    void _active;
    if (!_show || _searchOpen) return;
    void tick().then(() => {
      syncPageTabIndicator(true);
      requestAnimationFrame(() => syncPageTabIndicator(false));
    });
  });

  function handlePageTabsWheel(e: WheelEvent) {
    const el = pageTabsEl;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta === 0) return;
    e.preventDefault();
    el.scrollLeft += delta;
    updatePageTabsFade();
  }

  const STATUS_COLORS: Record<string, string> = {
    watching: '#6fa873',
    planned: '#a76fac',
    completed: '#6974ac',
    on_hold: '#d29742',
    dropped: '#c24e4d',
  };

  const releaseStatusColor = $derived(
    releaseActions?.currentStatus ? (STATUS_COLORS[releaseActions.currentStatus] ?? '#8f8f8f') : '#7a7a85'
  );

  const releaseStatusLabel = $derived.by(() => {
    if (!releaseActions) return 'Не в списке';
    const current = releaseActions.currentStatus ?? '';
    return releaseActions.statusOptions.find((o) => o.value === current)?.label ?? 'Не в списке';
  });

  const releaseStatusMenuItems = $derived.by((): UiV2PopupMenuItem[] => {
    if (!releaseActions) return [];
    const current = releaseActions.currentStatus ?? '';
    return releaseActions.statusOptions.map((opt) => ({
      id: `status:${opt.value}`,
      label: opt.label,
      type: 'radio',
      icon: shellIconStatus(opt.value, 18, opt.value ? (STATUS_COLORS[opt.value] ?? '#8f8f8f') : '#8f8f99'),
      checked: current === opt.value,
    }));
  });

  function toggleStatusMenu(e: MouseEvent) {
    e.stopPropagation();
    statusMenuOpen = !statusMenuOpen;
  }

  function handleStatusMenuSelect(id: string) {
    if (!releaseActions || !id.startsWith('status:')) return;
    releaseActions.onSetStatus(id.slice('status:'.length));
    statusMenuOpen = false;
  }

  $effect(() => {
    if (!releaseActions && !collectionActions && releaseSearchExpanded) {
      releaseSearchExpanded = false;
    }
    if (!pageDock) {
      pageDockSearchExpanded = false;
    }
  });

  async function expandReleaseSearch() {
    if (releaseActions || collectionActions) releaseSearchExpanded = true;
    else if (pageDock) pageDockSearchExpanded = true;
    else scrolledSearchExpanded = true;
    searchFocused = true;
    await tick();
    window.dispatchEvent(new CustomEvent('anix:openSearchIsland'));
  }

  function handleRefresh() {
    if (isRefreshing) return;
    isRefreshing = true;
    refreshCurrentPage();
    window.setTimeout(() => { isRefreshing = false; }, 700);
  }

  function handleRefreshShortcut(event: KeyboardEvent) {
    if (event.key !== 'F5' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    void handleRefresh();
  }

  onMount(() => {
    const onPageScroll = (event: Event) => {
      const el = event.target;
      if (!(el instanceof HTMLElement)) return;
      if (el.closest('.schedule-panel-shell, [role="dialog"]')) return;
      if (el.id !== 'content' && !(el.hasAttribute('data-page-scroll') && el.closest('.content-panel'))) return;
      const top = el.scrollTop;
      lastScrollTop = top;
      if (top <= 28) {
        searchHidden = false;
        scrolledSearchExpanded = false;
      } else if (top > 48) {
        searchHidden = true;
      }
    };

    const resetSearchVisibility = () => {
      searchHidden = false;
      scrolledSearchExpanded = false;
      lastScrollTop = 0;
    };

    // В Electron на Windows -webkit-app-region: drag перехватывает pointermove (HTCAPTION),
    // поэтому отслеживаем вход в drag-зону через mouseleave документа, уход с кнопок и траекторию курсора.
    let lastClientY = 9999;

    const isInsideTitlebarX = (x: number): boolean => {
      if (!titlebarEl) return false;
      const rect = titlebarEl.getBoundingClientRect();
      return x >= rect.left + 1 && x <= rect.right - 1;
    };

    const isInsideTitlebarDragZone = (x: number, y: number): boolean => {
      if (!titlebarEl) return false;
      const rect = titlebarEl.getBoundingClientRect();
      return isInsideTitlebarX(x) && y > rect.top + 2 && y <= rect.bottom + 14;
    };

    const onDocMouseLeave = (event: MouseEvent) => {
      if (!titlebarEl) return;
      const rect = titlebarEl.getBoundingClientRect();
      const enteringFromBelow =
        isInsideTitlebarX(event.clientX)
        && event.clientY > rect.top + 2
        && (event.clientY <= rect.bottom + 16 || lastClientY <= rect.bottom + 44);
      dragHovered = hasWindowApi && enteringFromBelow;
      titlebarHovered = enteringFromBelow;
    };

    const onWindowMouseMove = (event: MouseEvent) => {
      lastClientY = event.clientY;
      if (!titlebarEl) return;
      const rect = titlebarEl.getBoundingClientRect();
      if (event.clientY > rect.bottom + 4 || event.clientX < rect.left) {
        if (dragHovered) dragHovered = false;
        if (titlebarHovered) titlebarHovered = false;
        return;
      }
      const inBar = isInsideTitlebarDragZone(event.clientX, event.clientY);
      titlebarHovered = inBar;
      if (!hasWindowApi) {
        if (dragHovered) dragHovered = false;
        return;
      }
      const target = event.target as HTMLElement | null;
      const overInteractive = !!target?.closest(
        '.titlebar__nav, .titlebar__search-btn, .titlebar__release-dock, .titlebar-island, .titlebar__menu, .titlebar__controls, .titlebar__mac-traffic-preview, .schedule-panel-shell, .schedule-panel-backdrop'
      );
      dragHovered = !overInteractive && inBar;
    };

    const onOpenSearchIsland = () => {
      if (releaseActions) {
        releaseSearchExpanded = true;
      } else if (pageDock?.hideCompactSearch && pageDock.search) {
        pageDock.search.onOpenChange(true);
      } else if (pageDock) {
        pageDockSearchExpanded = true;
      } else if (searchHidden) {
        scrolledSearchExpanded = true;
      }
    };

    const clearDragHover = () => {
      dragHovered = false;
      titlebarHovered = false;
    };

    window.addEventListener('keydown', handleRefreshShortcut, true);
    document.addEventListener('scroll', onPageScroll, { capture: true, passive: true });
    window.addEventListener('popstate', resetSearchVisibility);
    window.addEventListener('hashchange', resetSearchVisibility);
    window.addEventListener('anix:openSearchIsland', onOpenSearchIsland);
    document.documentElement.addEventListener('mouseleave', onDocMouseLeave);
    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    window.addEventListener('blur', clearDragHover);
    return () => {
      window.removeEventListener('keydown', handleRefreshShortcut, true);
      document.removeEventListener('scroll', onPageScroll, true);
      window.removeEventListener('popstate', resetSearchVisibility);
      window.removeEventListener('hashchange', resetSearchVisibility);
      window.removeEventListener('anix:openSearchIsland', onOpenSearchIsland);
      document.documentElement.removeEventListener('mouseleave', onDocMouseLeave);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('blur', clearDragHover);
    };
  });

  function onInteractiveEnter() {
    dragHovered = false;
    titlebarHovered = true;
  }

  function onInteractiveLeave(event: PointerEvent) {
    if (!titlebarEl) return;
    if (event.relatedTarget !== null) return;
    const rect = titlebarEl.getBoundingClientRect();
    if (
      event.clientX >= rect.left + 1
      && event.clientX <= rect.right - 1
      && event.clientY > rect.top + 2
      && event.clientY <= rect.bottom + 6
    ) {
      dragHovered = true;
      titlebarHovered = true;
    } else {
      titlebarHovered = false;
    }
  }

  function handleBack() { goBack(); }
  function handleForward() { goForward(); }
  function handleMinimize() { (window as any).electron?.window?.minimize(); }
  function handleMaximize() { (window as any).electron?.window?.maximize(); }
  function handleClose() { (window as any).electron?.window?.close(); }

</script>

{#snippet navButtons()}
  <div
    class="titlebar__nav"
    id="titlebar-nav"
    role="group"
    aria-label="Навигация"
    onpointerenter={onInteractiveEnter}
    onpointerleave={onInteractiveLeave}
  >
    <UiV2Tooltip text="Назад">
      <button
        type="button"
        class="titlebar__nav-btn"
        id="titlebar-back"
        aria-label="Назад"
        onclick={handleBack}
      >
        {@html shellIconBack(19)}
      </button>
    </UiV2Tooltip>
    <UiV2Tooltip text="Вперёд">
      <button
        type="button"
        class="titlebar__nav-btn"
        id="titlebar-forward"
        aria-label="Вперёд"
        onclick={handleForward}
      >
        {@html shellIconForward(19)}
      </button>
    </UiV2Tooltip>
    <UiV2Tooltip text="Обновить (F5)">
      <button
        type="button"
        class="titlebar__nav-btn"
        class:titlebar__nav-btn--refreshing={isRefreshing}
        id="titlebar-refresh"
        aria-label="Обновить страницу"
        onclick={() => void handleRefresh()}
      >
        {@html shellIconRefresh(18)}
      </button>
    </UiV2Tooltip>
  </div>
{/snippet}

{#snippet compactSearchBtn(flyX: number)}
  {#if showCompactSearchBtn}
    <UiV2Tooltip text={`Поиск (${previewSearchShortcut})`}>
      <button
        type="button"
        class="titlebar__search-btn"
        aria-label="Поиск"
        in:fly={{ x: flyX, duration: 240, easing: cubicOut }}
        out:fly={{ x: flyX, duration: 170, easing: cubicOut }}
        onpointerenter={onInteractiveEnter}
        onpointerleave={onInteractiveLeave}
        onclick={() => void expandReleaseSearch()}
      >
        {@html shellIconSearch(16)}
      </button>
    </UiV2Tooltip>
  {/if}
{/snippet}

<div class="titlebar__scrim" aria-hidden="true"></div>
{#if hasWindowApi}
  <div
    class="titlebar__grab-bar"
    class:titlebar__grab-bar--visible={dragHovered}
    aria-hidden="true"
  ></div>
{/if}

<div
  bind:this={titlebarEl}
  class="titlebar"
  class:titlebar--mobile={mobileLayout}
  class:titlebar--mobile-winbar={showMobileWinBar}
  class:titlebar--mobile-searching={mobileSearchExpanded}
  class:titlebar--mobile-single-row={mobileSingleRow}
  class:titlebar--drag-hover={hasWindowApi && dragHovered}
  class:titlebar--page-dock={showPageDock}
  class:titlebar--media-lightbox={showMediaDock}
  style:--titlebar-pill-bg-left={zoneColors?.left}
  style:--titlebar-pill-bg-center={zoneColors?.center}
  style:--titlebar-pill-bg-right={zoneColors?.right}
  role="banner"
>
  {#if hasWindowApi}
    <div class="titlebar__drag-surface" aria-hidden="true"></div>
    <span class="titlebar__grab-pill" aria-hidden="true"></span>
  {/if}

  {#if showMobileWinBar}
    <div class="titlebar__mobile-winbar" role="group" aria-label="Управление окном">
      <div class="titlebar__mobile-winbar-drag" aria-hidden="true">
        <span class="titlebar__mobile-winbar-brand">AnixApp</span>
      </div>
      <div class="titlebar__mobile-winbar-controls">
        <button
          type="button"
          class="titlebar__btn titlebar__btn--min"
          aria-label="Свернуть"
          onclick={handleMinimize}
        ></button>
        <button
          type="button"
          class="titlebar__btn titlebar__btn--max"
          class:titlebar__btn--max-restore={isMaximized}
          aria-label={isMaximized ? 'Восстановить' : 'Развернуть'}
          onclick={handleMaximize}
        ></button>
        <button
          type="button"
          class="titlebar__btn titlebar__btn--close"
          aria-label={minimizeToTray ? 'Свернуть в трей' : 'Закрыть'}
          onclick={handleClose}
        ></button>
      </div>
    </div>
  {/if}

  {#if mobileLayout}
    <div class="titlebar__mobile-top">
      <a
        href="#/"
        class="titlebar__mobile-logo"
        aria-label="AnixApp — Главная"
        onclick={(e) => {
          e.preventDefault();
          onHome?.();
          (e.currentTarget as HTMLElement).blur();
        }}
      >
        {#if appLogoSrc}
          <img src={appLogoSrc} alt="" class="titlebar__mobile-logo-img" />
        {/if}
      </a>

      {#if mobileQueryPillInfo}
        <button
          type="button"
          class="titlebar__mobile-query-pill"
          class:titlebar__mobile-query-pill--filled={mobileQueryPillInfo.filled}
          aria-label={mobileQueryPillInfo.text}
          onclick={handleMobileQueryPillClick}
        >
          <span class="titlebar__mobile-query-icon" aria-hidden="true">{@html shellIconSearch(16)}</span>
          <span class="titlebar__mobile-query-text">{mobileQueryPillInfo.text}</span>
        </button>
      {/if}

      <div class="titlebar__mobile-actions">
        <ConnectionBanner onRetry={onConnectionRetry} />

        <button
          type="button"
          class="titlebar__mobile-icon-btn"
          class:titlebar__mobile-icon-btn--active={notificationsOpen}
          aria-label={hasUnreadNotifications ? `Уведомления (${unreadCount})` : 'Уведомления'}
          onclick={(e) => {
            onNotifications?.();
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          {@html shellIconBell(19, notificationsOpen)}
          {#if unreadCount > 0}
            <span class="titlebar__mobile-badge" aria-hidden="true">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          {/if}
        </button>

        <button
          type="button"
          class="titlebar__mobile-avatar-btn"
          aria-label="Меню профиля"
          onclick={(e) => {
            onMobileMenu?.();
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          <span
            class="titlebar__mobile-avatar {avatarUrl ? 'titlebar__mobile-avatar--image' : ''}"
            style={avatarUrl ? `background-image:url(${avatarUrl})` : ''}
          >
            {#if !avatarUrl}{@html shellIconUser(18)}{/if}
            <AccountBanBadge size={12} />
          </span>
        </button>
      </div>
    </div>
  {:else}
    <div class="titlebar__left" bind:this={leftZoneEl}>
      {#if showMacPreviewTrafficLights}
        <div
          class="titlebar__mac-traffic-preview"
          role="group"
          aria-label="macOS traffic lights (превью)"
          onpointerenter={onInteractiveEnter}
          onpointerleave={onInteractiveLeave}
        >
          <UiV2Tooltip text="Закрыть (macOS превью)">
            <button
              type="button"
              class="titlebar__mac-dot titlebar__mac-dot--close"
              aria-label="Закрыть"
              onclick={handleClose}
            ></button>
          </UiV2Tooltip>
          <UiV2Tooltip text="Свернуть (macOS превью)">
            <button
              type="button"
              class="titlebar__mac-dot titlebar__mac-dot--min"
              aria-label="Свернуть"
              onclick={handleMinimize}
            ></button>
          </UiV2Tooltip>
          <UiV2Tooltip text="Развернуть (macOS превью)">
            <button
              type="button"
              class="titlebar__mac-dot titlebar__mac-dot--max"
              aria-label="Развернуть"
              onclick={handleMaximize}
            ></button>
          </UiV2Tooltip>
        </div>
      {:else if !effectiveIsMac}
        {@render navButtons()}
        {@render compactSearchBtn(-10)}
      {/if}
    </div>
  {/if}

  <!-- Прозрачная середина: единый динамический островок (поиск ↔ вкладки страницы ↔ действия релиза) -->
  <div class="titlebar__space" bind:this={spaceEl}>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      bind:this={islandEl}
      class="titlebar__dynamic-island"
      class:titlebar__dynamic-island--animated={islandAnimated}
      class:titlebar__dynamic-island--hidden={islandHidden || (isTvMode() && islandMode !== 'media' && islandMode !== 'release' && islandMode !== 'collection' && !searchActive)}
      class:titlebar__dynamic-island--focused={islandMode === 'search' && searchFocused}
      class:titlebar__dynamic-island--search={islandMode === 'search'}
      style:width={!mobileLayout && islandWidth != null ? `${islandWidth}px` : undefined}
      onpointerenter={onInteractiveEnter}
      onpointerleave={onInteractiveLeave}
    >
      {#if islandMode === 'media' && mediaDock}
        <div
          bind:this={mediaPaneEl}
          class="titlebar__island-pane titlebar__release-dock titlebar__media-dock"
          role="group"
          aria-label="Управление предпросмотром"
          in:fade={{ duration: 160, delay: 30 }}
          out:fade={{ duration: 110 }}
        >
          {#if mediaDock.total > 1}
            <UiV2Tooltip text="Предыдущее (← или колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Предыдущее"
                onclick={mediaDock.onPrev}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconChevronLeft(16)}</span>
              </button>
            </UiV2Tooltip>
            <span class="titlebar__media-count">{mediaDock.index + 1} / {mediaDock.total}</span>
            <UiV2Tooltip text="Следующее (→ или колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Следующее"
                onclick={mediaDock.onNext}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconChevronRight(16)}</span>
              </button>
            </UiV2Tooltip>
            <span class="titlebar__release-sep" aria-hidden="true"></span>
          {/if}

          {#if mediaDock.canZoom}
            <UiV2Tooltip text="Уменьшить (Ctrl + колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Уменьшить"
                disabled={mediaDock.zoomPct <= 100}
                onclick={mediaDock.onZoomOut}
              >
                <span class="titlebar__media-sign" aria-hidden="true">−</span>
              </button>
            </UiV2Tooltip>
            <UiV2Tooltip text="Сбросить масштаб (0)">
              <button
                type="button"
                class="titlebar__media-zoom"
                class:titlebar__media-zoom--active={mediaDock.zoomPct > 100}
                aria-label={`Масштаб ${mediaDock.zoomPct}%`}
                onclick={mediaDock.onZoomReset}
              >
                {mediaDock.zoomPct}%
              </button>
            </UiV2Tooltip>
            <UiV2Tooltip text="Увеличить (Ctrl + колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Увеличить"
                disabled={mediaDock.zoomPct >= 500}
                onclick={mediaDock.onZoomIn}
              >
                <span class="titlebar__media-sign" aria-hidden="true">+</span>
              </button>
            </UiV2Tooltip>
            <span class="titlebar__release-sep" aria-hidden="true"></span>
          {/if}

          {#if mediaDock.canUpscale}
            <UiV2Tooltip text="Anime4K улучшение" disabled={mediaDock.upscaleOpen}>
              <button
                type="button"
                class="titlebar__release-btn"
                class:titlebar__release-btn--active={mediaDock.upscaleShowing || mediaDock.upscaleOpen}
                aria-label="Anime4K"
                aria-haspopup="menu"
                aria-expanded={mediaDock.upscaleOpen}
                disabled={mediaDock.upscaleBusy}
                onclick={(e) => mediaDock.onToggleUpscale(e.currentTarget as HTMLElement)}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconSparkles(16)}</span>
              </button>
            </UiV2Tooltip>
            {#if mediaDock.upscaleActive}
              <UiV2Tooltip
                text={mediaDock.upscaleShowing ? 'Показать оригинал (Пробел)' : 'Показать Anime4K (Пробел)'}
              >
                <button
                  type="button"
                  class="titlebar__media-a4k-toggle"
                  class:titlebar__media-a4k-toggle--active={mediaDock.upscaleShowing}
                  aria-pressed={mediaDock.upscaleShowing}
                  onclick={mediaDock.onToggleUpscaleView}
                >
                  {mediaDock.upscaleShowing ? 'Anime4K' : 'Оригинал'}
                </button>
              </UiV2Tooltip>
            {/if}
          {/if}

          <UiV2Tooltip
            text={mediaDock.upscaleActive ? 'Сохранить (оригинал / Anime4K)' : 'Сохранить как…'}
            disabled={mediaDock.downloadMenuOpen}
          >
            <button
              type="button"
              class="titlebar__release-btn"
              class:titlebar__release-btn--active={mediaDock.downloadMenuOpen}
              aria-label="Скачать"
              aria-haspopup={mediaDock.upscaleActive ? 'menu' : undefined}
              aria-expanded={mediaDock.upscaleActive ? mediaDock.downloadMenuOpen : undefined}
              disabled={mediaDock.downloadBusy}
              onclick={(e) => mediaDock.onDownload(e.currentTarget as HTMLElement)}
            >
              <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconDownload(16)}</span>
            </button>
          </UiV2Tooltip>

          <UiV2Tooltip text="Скопировать ссылку">
            <button
              type="button"
              class="titlebar__release-btn"
              aria-label="Скопировать ссылку"
              disabled={mediaDock.copyBusy}
              onclick={mediaDock.onCopy}
            >
              <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconCopy(16)}</span>
            </button>
          </UiV2Tooltip>

          <span class="titlebar__release-sep" aria-hidden="true"></span>

          <UiV2Tooltip text="Закрыть (Esc)">
            <button
              type="button"
              class="titlebar__release-btn titlebar__media-close"
              aria-label="Закрыть предпросмотр"
              onclick={mediaDock.onClose}
            >
              <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconX(16)}</span>
            </button>
          </UiV2Tooltip>
        </div>
      {:else if islandMode === 'release' && releaseActions}
        <div
          bind:this={releasePaneEl}
          class="titlebar__island-pane titlebar__release-dock"
          role="group"
          aria-label="Действия с релизом"
          in:fade={{ duration: 200, delay: 45 }}
          out:fade={{ duration: 120 }}
        >
          <button
            bind:this={statusBtnEl}
            type="button"
            class="titlebar__release-btn titlebar__release-btn--status"
            class:titlebar__release-btn--status-set={!!releaseActions.currentStatus}
            class:titlebar__release-btn--status-open={statusMenuOpen}
            style={releaseActions.currentStatus ? `--status-color: ${releaseStatusColor}` : undefined}
            aria-haspopup="menu"
            aria-expanded={statusMenuOpen}
            aria-label="Статус в списке"
            onclick={toggleStatusMenu}
          >
            <span class="titlebar__release-btn-icon" aria-hidden="true">
              {@html shellIconStatus(releaseActions.currentStatus ?? '', 16)}
            </span>
            <span class="titlebar__release-status-label">{releaseStatusLabel}</span>
            <span class="titlebar__release-status-chevron" aria-hidden="true">{@html iconChevronDown(14)}</span>
          </button>

          <UiV2PopupMenu
            open={statusMenuOpen}
            dropdown
            anchor={statusBtnEl}
            items={releaseStatusMenuItems}
            onSelect={handleStatusMenuSelect}
            onClose={() => { statusMenuOpen = false; }}
            ariaLabel="Статус в списке"
          />

          <span class="titlebar__release-sep" aria-hidden="true"></span>

          <UiV2Tooltip text={releaseActions.isFavorite ? 'Убрать из избранного' : 'В избранное'}>
            <button
              type="button"
              class="titlebar__release-btn titlebar__release-btn--fav"
              class:titlebar__release-btn--active={releaseActions.isFavorite}
              aria-label={releaseActions.isFavorite ? 'Убрать из избранного' : 'Добавить в избранное'}
              aria-pressed={releaseActions.isFavorite}
              onclick={releaseActions.onToggleFavorite}
            >
              <span class="titlebar__release-btn-icon">{@html shellNavIcon('bookmarks', releaseActions.isFavorite, 16)}</span>
              {#if releaseActions.favLabel}
                <span class="titlebar__release-btn-label">{releaseActions.favLabel}</span>
              {/if}
            </button>
          </UiV2Tooltip>

          <UiV2Tooltip text="Комментарии">
            <button
              type="button"
              class="titlebar__release-btn"
              class:titlebar__release-btn--counted={!!releaseActions.commentsLabel}
              aria-label="Комментарии"
              onclick={releaseActions.onScrollToComments}
            >
              <span class="titlebar__release-btn-icon">{@html shellIconComments(16)}</span>
              {#if releaseActions.commentsLabel}
                <span class="titlebar__release-btn-label">{releaseActions.commentsLabel}</span>
              {/if}
            </button>
          </UiV2Tooltip>

          {#if releaseActions.showNotify}
            <UiV2Tooltip text={releaseActions.notifyEnabled ? 'Уведомления о сериях включены' : 'Уведомления о сериях'}>
              <button
                type="button"
                class="titlebar__release-btn"
                class:titlebar__release-btn--active={releaseActions.notifyEnabled}
                aria-label="Уведомления о сериях"
                onclick={releaseActions.onOpenNotify}
              >
                <span class="titlebar__release-btn-icon">
                  {@html shellIconBell(16, releaseActions.notifyEnabled)}
                </span>
              </button>
            </UiV2Tooltip>
          {/if}

          {#if releaseActions.onAddToCollection}
            <UiV2Tooltip text="Добавить в коллекцию">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Добавить в коллекцию"
                onclick={releaseActions.onAddToCollection}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">
                  {@html shellIconCollectionAdd(16)}
                </span>
              </button>
            </UiV2Tooltip>
          {/if}

          {#if releaseActions.canShuffle && releaseActions.onShuffle}
            <UiV2Tooltip text="Следующий случайный релиз">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Следующий случайный релиз"
                disabled={releaseActions.shuffleLoading}
                onclick={releaseActions.onShuffle}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">
                  {@html iconShuffle(16)}
                </span>
              </button>
            </UiV2Tooltip>
          {/if}

          <div class="titlebar__release-more">
            <TitleInfoTrigger
              titleRu={releaseActions.titleRu}
              titleEn={releaseActions.titleEn}
              titleAlt={releaseActions.titleAlt}
              releaseId={releaseActions.releaseId}
            />
          </div>
        </div>
      {:else if islandMode === 'collection' && collectionActions}
        <div
          bind:this={collectionPaneEl}
          class="titlebar__island-pane titlebar__release-dock titlebar__collection-dock"
          role="group"
          aria-label="Действия с коллекцией"
          in:fade={{ duration: 200, delay: 45 }}
          out:fade={{ duration: 120 }}
        >
          {#if collectionActions.authorName}
            <UiV2Tooltip text="Автор коллекции">
              <button
                type="button"
                class="titlebar__release-btn titlebar__collection-author"
                aria-label="Автор коллекции: {collectionActions.authorName}"
                onclick={collectionActions.onAuthorClick}
              >
                <UserAvatar
                  src={collectionActions.authorAvatar}
                  label={collectionActions.authorName}
                  class="titlebar__collection-author-avatar"
                />
                <span class="titlebar__release-btn-label titlebar__collection-author-name">
                  {collectionActions.authorName}
                </span>
              </button>
            </UiV2Tooltip>
            <span class="titlebar__release-sep" aria-hidden="true"></span>
          {/if}

          <UiV2Tooltip text={collectionActions.isFavorite ? 'Убрать из избранного' : 'В избранное'}>
            <button
              type="button"
              class="titlebar__release-btn titlebar__release-btn--fav"
              class:titlebar__release-btn--active={collectionActions.isFavorite}
              aria-label={collectionActions.isFavorite ? 'Убрать из избранного' : 'Добавить в избранное'}
              aria-pressed={collectionActions.isFavorite}
              onclick={collectionActions.onToggleFavorite}
            >
              <span class="titlebar__release-btn-icon">{@html shellNavIcon('bookmarks', collectionActions.isFavorite, 16)}</span>
              {#if collectionActions.favLabel}
                <span class="titlebar__release-btn-label">{collectionActions.favLabel}</span>
              {/if}
            </button>
          </UiV2Tooltip>

          <UiV2Tooltip text="Комментарии">
            <button
              type="button"
              class="titlebar__release-btn"
              class:titlebar__release-btn--counted={!!collectionActions.commentsLabel}
              aria-label="Комментарии"
              onclick={collectionActions.onScrollToComments}
            >
              <span class="titlebar__release-btn-icon">{@html shellIconComments(16)}</span>
              {#if collectionActions.commentsLabel}
                <span class="titlebar__release-btn-label">{collectionActions.commentsLabel}</span>
              {/if}
            </button>
          </UiV2Tooltip>

          {#if collectionActions.canRandom}
            <UiV2Tooltip text="Случайный релиз">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Случайный релиз"
                onclick={collectionActions.onRandomRelease}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">
                  {@html iconShuffle(16)}
                </span>
              </button>
            </UiV2Tooltip>
          {/if}

          <UiV2Tooltip text="Ещё">
            <button
              type="button"
              class="titlebar__release-btn"
              aria-haspopup="menu"
              aria-expanded={collectionActions.moreOpen}
              aria-label="Опции коллекции"
              onclick={collectionActions.onOpenMore}
            >
              <span class="titlebar__release-btn-icon" aria-hidden="true">
                {@html iconMoreHorizontal(16)}
              </span>
            </button>
          </UiV2Tooltip>
        </div>
      {:else if islandMode === 'page' && pageDock}
        <div
          bind:this={pagePaneEl}
          class="titlebar__island-pane titlebar__release-dock titlebar__page-dock"
          class:titlebar__page-dock--search={pageDockSearchOpen}
          role="group"
          aria-label={pageDock.pageTitle}
          in:fade={{ duration: 200, delay: 45 }}
          out:fade={{ duration: 120 }}
        >
          {#if pageDockSearchOpen && pageDock.search}
            {@const curVal = pageDock.search.value}
            {@const ghost = pageDock.search.ghostText?.trim() ?? ''}
            {@const ghostTag = pageDock.search.ghostTag?.trim() ?? ''}
            {@const isPrefixGhost = !!curVal && !!ghost && !ghostTag && ghost.toLocaleLowerCase('ru-RU').startsWith(curVal.toLocaleLowerCase('ru-RU')) && ghost.length > curVal.length}
            {@const isFixGhost = !!curVal && !!ghost && !isPrefixGhost && ghost.toLocaleLowerCase('ru-RU') !== curVal.toLocaleLowerCase('ru-RU')}
            {@const showFixPreviewText = isFixGhost && (!!ghostTag || curVal.length <= 14)}
            <UiV2Tooltip text="К вкладкам (Esc)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Закрыть поиск по списку"
                onclick={() => pageDock.search?.onOpenChange(false)}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">{@html shellIconBack(16)}</span>
              </button>
            </UiV2Tooltip>
            <span class="titlebar__release-sep" aria-hidden="true"></span>
            <label class="titlebar__page-search">
              <span class="titlebar__page-search-icon" aria-hidden="true">{@html shellIconSearch(15)}</span>
              <span class="titlebar__page-search-field">
                {#if isPrefixGhost}
                  <span class="titlebar__page-search-ghost" aria-hidden="true">
                    <span class="titlebar__page-search-ghost-prefix">{curVal}</span><span class="titlebar__page-search-ghost-tail">{ghost.slice(curVal.length)}</span>
                  </span>
                {/if}
                <input
                  bind:this={pageSearchInputEl}
                  type="search"
                  class="titlebar__page-search-input"
                  placeholder={pageDock.search.placeholder}
                  aria-label={pageDock.search.placeholder}
                  value={curVal}
                  autocomplete="off"
                  spellcheck={false}
                  oninput={(e) => pageDock.search?.onInput((e.currentTarget as HTMLInputElement).value)}
                  onfocus={() => pageDock.search?.onFocusChange?.(true)}
                  onblur={() => pageDock.search?.onFocusChange?.(false)}
                  onkeydown={handlePageSearchKeydown}
                />
              </span>
              {#if isFixGhost}
                <span class="titlebar__page-search-fix" aria-hidden="true">
                  {#if ghostTag}
                    <span class="titlebar__page-search-tag">{ghostTag}</span>
                  {/if}
                  {#if showFixPreviewText}
                    <span class="titlebar__page-search-fix-text">→ {ghost}</span>
                  {/if}
                  <kbd class="titlebar__page-search-tab">Tab</kbd>
                </span>
              {:else if isPrefixGhost}
                <kbd class="titlebar__page-search-tab" aria-hidden="true">Tab</kbd>
              {/if}
              {#if curVal}
                <button
                  type="button"
                  class="titlebar__page-search-clear"
                  aria-label="Очистить поиск"
                  onclick={() => {
                    pageDock.search?.onClear();
                    pageSearchInputEl?.focus();
                  }}
                >
                  {@html iconX(13)}
                </button>
              {/if}
            </label>
            {#if pageDockSearchRightActions.length > 0}
              <span class="titlebar__release-sep" aria-hidden="true"></span>
              {#each pageDockSearchRightActions as act (act.id)}
                <UiV2Tooltip text={act.label} disabled={!!act.ariaExpanded}>
                  <button
                    type="button"
                    class="titlebar__release-btn"
                    class:titlebar__release-btn--active={!!act.active}
                    class:titlebar__release-btn--dot={!!act.accentDot}
                    class:titlebar__release-btn--badge={act.badge != null && act.badge !== ''}
                    class:titlebar__release-btn--text={!!act.text}
                    aria-label={act.label}
                    aria-haspopup={act.ariaHaspopup}
                    aria-expanded={act.ariaExpanded}
                    disabled={!!act.disabled}
                    onclick={(e) => act.onClick(e, e.currentTarget as HTMLButtonElement)}
                  >
                    <span class="titlebar__release-btn-icon" aria-hidden="true">{@html act.icon}</span>
                    {#if act.text}
                      <span class="titlebar__release-btn-text">{act.text}</span>
                    {/if}
                    {#if act.badge != null && act.badge !== ''}
                      <span class="titlebar__release-btn-badge" aria-hidden="true">{act.badge}</span>
                    {/if}
                  </button>
                </UiV2Tooltip>
              {/each}
            {/if}
          {:else}
            {#if pageDock.profile}
              <UiV2Tooltip text={pageDock.profile.title ?? pageDock.profile.label}>
                <button
                  type="button"
                  class="titlebar__page-profile"
                  onclick={(e) => pageDock.profile?.onClick(e)}
                >
                  <span
                    class="titlebar__page-profile-avatar"
                    style={pageDock.profile.avatarUrl ? `background-image:url('${pageDock.profile.avatarUrl}')` : undefined}
                    aria-hidden="true"
                  ></span>
                  <span class="titlebar__page-profile-name">{pageDock.profile.label}</span>
                </button>
              </UiV2Tooltip>
              <span class="titlebar__release-sep" aria-hidden="true"></span>
            {/if}

            {@const visibleLeftActions = mobileLayout && pageDock.search
              ? pageDockLeftActions.filter((a) => a.id !== 'search-trigger' && a.id !== 'search')
              : pageDockLeftActions}
            {#if visibleLeftActions.length > 0}
              {#each visibleLeftActions as act (act.id)}
                <UiV2Tooltip text={act.label} disabled={!!act.ariaExpanded}>
                  <button
                    type="button"
                    class="titlebar__release-btn"
                    class:titlebar__release-btn--active={!!act.active}
                    class:titlebar__release-btn--dot={!!act.accentDot}
                    class:titlebar__release-btn--badge={act.badge != null && act.badge !== ''}
                    class:titlebar__release-btn--text={!!act.text}
                    aria-label={act.label}
                    aria-haspopup={act.ariaHaspopup}
                    aria-expanded={act.ariaExpanded}
                    disabled={!!act.disabled}
                    onclick={(e) => act.onClick(e, e.currentTarget as HTMLButtonElement)}
                  >
                    <span class="titlebar__release-btn-icon" aria-hidden="true">{@html act.icon}</span>
                    {#if act.text}
                      <span class="titlebar__release-btn-text">{act.text}</span>
                    {/if}
                    {#if act.badge != null && act.badge !== ''}
                      <span class="titlebar__release-btn-badge" aria-hidden="true">{act.badge}</span>
                    {/if}
                  </button>
                </UiV2Tooltip>
              {/each}
              <span class="titlebar__release-sep" aria-hidden="true"></span>
            {/if}

            {#if pageDock.tabs && pageDock.tabs.length > 0}
              <div
                bind:this={pageTabsEl}
                class="titlebar__page-tabs"
                class:titlebar__page-tabs--fade-left={pageTabsFadeLeft}
                class:titlebar__page-tabs--fade-right={pageTabsFadeRight}
                role="tablist"
                aria-label={pageDock.pageTitle}
                onscroll={updatePageTabsFade}
                onwheel={handlePageTabsWheel}
              >
                {#if pageTabIndicator.ready}
                  <span
                    class="titlebar__page-tabs-indicator"
                    style={`transform:translate3d(${pageTabIndicator.left}px, 0, 0);width:${pageTabIndicator.width}px;`}
                    aria-hidden="true"
                  ></span>
                {/if}
                {#each pageDock.tabs as tab (tab.id)}
                  {@const isOn = tab.id === pageDock.activeTabId}
                  {@const hasBadge = tab.badge != null && tab.badge !== ''}
                  {@const shownBadge = hasBadge ? tab.badge : lastPageTabBadges[tab.id]}
                  {#if tab.dividerBefore}
                    <span class="titlebar__page-tab-sep" aria-hidden="true"></span>
                  {/if}
                  <button
                    type="button"
                    role="tab"
                    class="titlebar__page-tab-item"
                    class:titlebar__page-tab-item--active={isOn}
                    aria-selected={isOn}
                    onclick={() => pageDock.onSelectTab?.(tab.id)}
                    oncontextmenu={(e) => {
                      if (pageDock.onTabContextMenu) {
                        e.preventDefault();
                        pageDock.onTabContextMenu(tab.id, e);
                      }
                    }}
                  >
                    <span class="titlebar__page-tab-content">
                      <span class="titlebar__page-tab-label">{tab.label}</span>
                      {#if shownBadge != null && shownBadge !== ''}
                        <span
                          class="titlebar__page-tab-badge"
                          class:titlebar__page-tab-badge--visible={hasBadge}
                          aria-hidden={!hasBadge}
                        >
                          <span class="titlebar__page-tab-badge-inner">{shownBadge}</span>
                        </span>
                      {/if}
                    </span>
                  </button>
                {/each}
              </div>
            {:else if pageDock.loading}
              <span class="titlebar__page-loading" role="status" aria-live="polite">
                <span class="titlebar__page-spinner" aria-hidden="true"></span>
                <span class="titlebar__page-loading-text">{pageDock.pageTitle}</span>
              </span>
            {:else}
              <span class="titlebar__page-title-only">
                <span class="titlebar__page-title-main">{pageDock.pageTitle}</span>
                {#if pageDock.subtitle}
                  <span class="titlebar__page-title-sep" aria-hidden="true">·</span>
                  <span class="titlebar__page-title-sub">{pageDock.subtitle}</span>
                {/if}
              </span>
            {/if}

            {@const visibleRightActions = mobileLayout && pageDock.search
              ? pageDockRightActions.filter((a) => a.id !== 'search-trigger' && a.id !== 'search')
              : pageDockRightActions}
            {#if visibleRightActions.length > 0}
              <span class="titlebar__release-sep" aria-hidden="true"></span>
              {#each visibleRightActions as act (act.id)}
                <UiV2Tooltip text={act.label} disabled={!!act.ariaExpanded}>
                  <button
                    type="button"
                    class="titlebar__release-btn"
                    class:titlebar__release-btn--active={!!act.active}
                    class:titlebar__release-btn--dot={!!act.accentDot}
                    class:titlebar__release-btn--badge={act.badge != null && act.badge !== ''}
                    class:titlebar__release-btn--text={!!act.text}
                    aria-label={act.label}
                    aria-haspopup={act.ariaHaspopup}
                    aria-expanded={act.ariaExpanded}
                    disabled={!!act.disabled}
                    onclick={(e) => act.onClick(e, e.currentTarget as HTMLButtonElement)}
                  >
                    <span class="titlebar__release-btn-icon" aria-hidden="true">{@html act.icon}</span>
                    {#if act.text}
                      <span class="titlebar__release-btn-text">{act.text}</span>
                    {/if}
                    {#if act.badge != null && act.badge !== ''}
                      <span class="titlebar__release-btn-badge" aria-hidden="true">{act.badge}</span>
                    {/if}
                  </button>
                </UiV2Tooltip>
              {/each}
            {/if}
          {/if}
        </div>
      {:else}
        <div
          class="titlebar__island-pane titlebar__search-slot"
          role="search"
          in:fade={{ duration: 200, delay: 45 }}
          out:fade={{ duration: 120 }}
          onfocusin={() => {
            searchFocused = true;
            if (searchHidden && !pageDock) scrolledSearchExpanded = true;
          }}
          onfocusout={(e) => {
            const container = e.currentTarget;
            if (!container.contains(e.relatedTarget as Node | null)) {
              searchFocused = false;
              if (releaseSearchExpanded || pageDockSearchExpanded || scrolledSearchExpanded) {
                window.setTimeout(() => {
                  const active = document.activeElement;
                  const inSearch =
                    container.contains(active)
                    || !!active?.closest('#titlebar-search-drop');
                  if (!inSearch) {
                    releaseSearchExpanded = false;
                    pageDockSearchExpanded = false;
                    scrolledSearchExpanded = false;
                  }
                }, 140);
              }
            }
          }}
        >
          <TitleBarSearchIsland />
        </div>
      {/if}
    </div>
  </div>

  {#if !mobileLayout}
  <div
    class="titlebar__right"
    role="group"
    aria-label="Управление окном"
    onpointerenter={onInteractiveEnter}
    onpointerleave={onInteractiveLeave}
  >
    <div class="titlebar__menu" id="titlebar-menu">
      <ConnectionBanner onRetry={onConnectionRetry} />
    </div>

    {#if effectiveIsMac}
      <div class="titlebar__mac-right-nav" bind:this={rightZoneEl}>
        {@render compactSearchBtn(10)}
        {@render navButtons()}
      </div>
    {:else if hasWindowApi}
      <div class="titlebar__controls" bind:this={rightZoneEl}>
        <UiV2Tooltip text="Свернуть">
          <button
            type="button"
            class="titlebar__btn titlebar__btn--min"
            aria-label="Свернуть"
            onclick={handleMinimize}
          ></button>
        </UiV2Tooltip>
        <UiV2Tooltip text={isMaximized ? 'Восстановить' : 'Развернуть'}>
          <button
            type="button"
            class="titlebar__btn titlebar__btn--max"
            class:titlebar__btn--max-restore={isMaximized}
            aria-label={isMaximized ? 'Восстановить' : 'Развернуть'}
            onclick={handleMaximize}
          ></button>
        </UiV2Tooltip>
        <UiV2Tooltip text={minimizeToTray ? 'Свернуть в трей' : 'Закрыть'}>
          <button
            type="button"
            class="titlebar__btn titlebar__btn--close"
            aria-label={minimizeToTray ? 'Свернуть в трей' : 'Закрыть'}
            onclick={handleClose}
          ></button>
        </UiV2Tooltip>
      </div>
    {/if}
  </div>
  {/if}
</div>
