<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import {
    shellNavIcon,
    shellIconBack,
    shellIconForward,
    shellIconRefresh,
    shellIconBell,
    shellIconUser,
    shellIconSearch,
    shellIconComments,
    shellIconCollectionAdd,
    shellIconStatus,
  } from './uikit-v3/icons';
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
  } from './uikit-v3/icons';
  import UserAvatar from './UserAvatar.svelte';
  import { isMac, shortcutLabel } from '../utils/platform';
  import { getCssZoom, isTvMode } from '../platform/tv';
  import { uiDuration, uiMotionEnabled } from '../utils/ui-motion';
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
  import UiIcon from './uikit-v3/UiIcon.svelte';
  import UiIslandBar, { scrollIsland } from './uikit-v3/UiIslandBar.svelte';
  import UiIslandTabs from './uikit-v3/UiIslandTabs.svelte';
  import UiTooltip from './uikit-v3/UiTooltip.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from './uikit-v3/UiPopupMenu.svelte';
  import TitleInfoTrigger from './TitleInfoTrigger.svelte';
  import { titlebarReleaseActions } from '../stores/titlebar-release-actions';
  import { titlebarCollectionActions } from '../stores/titlebar-collection-actions';
  import { titlebarPageDock, type TitleBarPageDockAction } from '../stores/titlebar-page-dock';
  import { titlebarMediaDock } from '../stores/titlebar-media-dock';
  import AccountBanBadge from './AccountBanBadge.svelte';
  import { refreshAccountBan, resetAccountBan } from '../stores/account-ban';
  import { computeTitlebarZoneColors, type TitlebarZoneColors } from '../utils/titlebar-luminance';

  const hasWindowApi = typeof window.electron?.window !== 'undefined';
  const previewSearchShortcut = shortcutLabel('Ctrl+K');

  interface Props {
    mobileLayout?: boolean;
    mobileMenuOpen?: boolean;
    appLogoSrc?: string;
    currentPath?: string;
    profileOpen?: boolean;
    onHome?: () => void;
    onSearchUsers?: () => void;
    searchActive?: boolean;
    onMobileMenu?: () => void;
    onNotifications?: () => void;
    notificationsOpen?: boolean;
    onConnectionRetry?: () => void | Promise<void>;
  }

  let {
    mobileLayout = false,
    mobileMenuOpen = false,
    appLogoSrc = '',
    currentPath = '/',
    profileOpen = false,
    onHome,
    onSearchUsers,
    searchActive = false,
    onMobileMenu,
    onNotifications,
    notificationsOpen = false,
    onConnectionRetry,
  }: Props = $props();
  const showMobileWinBar = $derived(mobileLayout && hasWindowApi && !isMac);

  let avatarUrl: string | null = $state(null);
  let hasUnreadNotifications = $state(false);
  const unreadCount = $derived($notificationUnreadCount);
  let minimizeToTray = $state(false);
  let isMaximized = $state(false);

  function syncAvatarFromGlobalProfile() {
    const profile = (window as any).__anixProfile;
    avatarUrl = profile?.avatar ? resolveCdnAssetUrl(profile.avatar) : null;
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

  const mediaDock = $derived($titlebarMediaDock);
  const releaseActions = $derived($titlebarReleaseActions);
  const collectionActions = $derived($titlebarCollectionActions);
  const pageDock = $derived($titlebarPageDock);
  const showMediaDock = $derived(!!mediaDock);
  const showReleaseDock = $derived(!mediaDock && !!releaseActions && !releaseSearchExpanded);
  const showCollectionDock = $derived(!mediaDock && !releaseActions && !!collectionActions && !releaseSearchExpanded);
  const showPageDock = $derived(!mediaDock && !releaseActions && !collectionActions && !!pageDock && !pageDockSearchExpanded);
  const islandMode = $derived(
    showMediaDock ? 'media' : showReleaseDock ? 'release' : showCollectionDock ? 'collection' : showPageDock ? 'page' : 'search'
  );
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
  const islandHidden = $derived(
    (isTvMode() && !searchActive && (islandMode === 'search' || islandMode === 'page'))
    || (islandMode === 'search'
    && !releaseSearchExpanded
    && !pageDockSearchExpanded
    && !scrolledSearchExpanded
    && searchHidden
    && !searchFocused)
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
    const kids = Array.from(container.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && !el.classList.contains('ui-island-tabs__indicator'),
    );
    let total = padX + Math.max(0, kids.length - 1) * gap;
    for (const kid of kids) {
      const kcs = getComputedStyle(kid);
      const marginX = (parseFloat(kcs.marginLeft) || 0) + (parseFloat(kcs.marginRight) || 0);
      total += marginX;
      const track = kid.classList.contains('titlebar__page-tabs')
        ? kid.querySelector<HTMLElement>('.ui-island-tabs__track') : null;
      total += track ? measureChildrenNaturalWidth(track) : elWidth(kid);
    }
    return Math.ceil(total);
  }

  function measureIslandWidth() {
    const space = spaceEl;
    if (!space || mobileLayout) return;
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
      if (uiMotionEnabled() && !islandAnimated) {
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
    void mobileLayout;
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
      requestAnimationFrame(measureIslandWidth);
    });
  });

  $effect(() => {
    const space = spaceEl;
    if (!space) return;
    const ro = new ResizeObserver(() => {
      measureIslandWidth();
      scheduleLuminanceUpdate();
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
  let statusMenuOpen = $state(false);
  let statusBtnEl = $state<HTMLButtonElement | null>(null);
  let pageSearchInputEl = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (mobileLayout || !pagePaneEl || !showPageDock || pageDockSearchOpen || !pageDock?.tabs?.length) return;
    // Счётчики меняют естественную ширину полосы; индикатором управляет UiIslandTabs.
    const ro = new ResizeObserver(measureIslandWidth);
    for (const btn of pagePaneEl.querySelectorAll<HTMLElement>('.ui-island-tabs__item')) {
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
    closePageSearch();
  }

  async function closePageSearch() {
    pageDock?.search?.onOpenChange(false);
    await tick();
    const trigger = titlebarEl?.querySelector<HTMLButtonElement>(
      '.titlebar__mobile-query-pill, [data-action-id="search-trigger"], [data-action-id="search"]',
    );
    trigger?.focus({ preventScroll: true });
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

  const releaseStatusMenuItems = $derived.by((): UiPopupMenuItem[] => {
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
      if (releaseActions || collectionActions) {
        releaseSearchExpanded = true;
      } else if (pageDock?.hideCompactSearch && pageDock.search) {
        pageDockSearchExpanded = false;
        pageDock.search.onOpenChange(true);
        void tick().then(() => pageSearchInputEl?.focus());
      } else if (pageDock) {
        pageDockSearchExpanded = true;
      } else if (mobileLayout || searchHidden) {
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

{#snippet pageAction(action: TitleBarPageDockAction)}
  <UiTooltip text={action.label} disabled={!!action.ariaExpanded}>
    <button
      type="button"
      class="titlebar__release-btn titlebar__page-action"
      class:titlebar__release-btn--active={!!action.active}
      class:titlebar__release-btn--dot={!!action.accentDot}
      class:titlebar__release-btn--badge={action.badge != null && action.badge !== ''}
      class:titlebar__release-btn--text={!!action.text}
      data-action-id={action.id}
      aria-label={action.label}
      aria-haspopup={action.ariaHaspopup}
      aria-expanded={action.ariaExpanded}
      disabled={!!action.disabled}
      onclick={(e) => action.onClick(e, e.currentTarget)}
    >
      <span class="titlebar__release-btn-icon" aria-hidden="true">{@html action.icon}</span>
      {#if action.text}
        <span class="titlebar__release-btn-text">{action.text}</span>
      {/if}
      {#if action.badge != null && action.badge !== ''}
        <span class="titlebar__release-btn-badge" aria-hidden="true">{action.badge}</span>
      {/if}
    </button>
  </UiTooltip>
{/snippet}

{#snippet navButtons()}
  <UiIslandBar bare
    class="titlebar__nav"
    id="titlebar-nav"
    ariaLabel="Навигация"
    onpointerenter={onInteractiveEnter}
    onpointerleave={onInteractiveLeave}
  >
    <UiTooltip text="Назад">
      <button
        type="button"
        class="titlebar__nav-btn"
        id="titlebar-back"
        aria-label="Назад"
        onclick={handleBack}
      >
        {@html shellIconBack(19)}
      </button>
    </UiTooltip>
    <UiTooltip text="Вперёд">
      <button
        type="button"
        class="titlebar__nav-btn"
        id="titlebar-forward"
        aria-label="Вперёд"
        onclick={handleForward}
      >
        {@html shellIconForward(19)}
      </button>
    </UiTooltip>
    <UiTooltip text="Обновить (F5)">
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
    </UiTooltip>
  </UiIslandBar>
{/snippet}

{#snippet compactSearchBtn(flyX: number)}
  {#if showCompactSearchBtn}
    <UiTooltip text={`Поиск (${previewSearchShortcut})`}>
      <button
        type="button"
        class="titlebar__search-btn"
        aria-label="Поиск"
        in:fly={{ x: flyX, duration: uiDuration(240), easing: cubicOut }}
        out:fly={{ x: flyX, duration: uiDuration(170), easing: cubicOut }}
        onpointerenter={onInteractiveEnter}
        onpointerleave={onInteractiveLeave}
        onclick={() => void expandReleaseSearch()}
      >
        <UiIcon name="search" size={16} />
      </button>
    </UiTooltip>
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
  {#if hasWindowApi && !mobileLayout}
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
    <div class="titlebar__mobile-top" inert={mobileSearchExpanded}>
      <a
        href="#/"
        class="titlebar__mobile-logo"
        aria-label="AnixApp — Главная"
        onclick={(e) => {
          e.preventDefault();
          onHome?.();
          if (e.detail) e.currentTarget.blur();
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
          <span class="titlebar__mobile-query-icon" aria-hidden="true"><UiIcon name="search" size={16} /></span>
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
          aria-expanded={notificationsOpen}
          onclick={() => onNotifications?.()}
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
          aria-haspopup="dialog"
          aria-expanded={mobileMenuOpen}
          onclick={() => onMobileMenu?.()}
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
      {#if !isMac}
        {@render navButtons()}
        {@render compactSearchBtn(-10)}
      {/if}
    </div>
  {/if}

  <!-- Прозрачная середина: единый динамический островок (поиск ↔ вкладки страницы ↔ действия релиза) -->
  <div class="titlebar__space" bind:this={spaceEl}>
    <UiIslandBar bare
      bind:ref={islandEl}
      inert={islandHidden}
      class={['titlebar__dynamic-island', {
        'titlebar__dynamic-island--animated': islandAnimated,
        'titlebar__dynamic-island--hidden': islandHidden,
        'titlebar__dynamic-island--focused': islandMode === 'search' && searchFocused,
        'titlebar__dynamic-island--search': islandMode === 'search',
      }]}
      style={!mobileLayout && islandWidth != null ? `width: ${islandWidth}px` : undefined}
      onpointerenter={onInteractiveEnter}
      onpointerleave={onInteractiveLeave}
    >
      {#if islandMode === 'media' && mediaDock}
        <div
          bind:this={mediaPaneEl}
          class="titlebar__island-pane titlebar__release-dock titlebar__media-dock"
          onwheel={scrollIsland}
          role="group"
          aria-label="Управление предпросмотром"
          in:fade={{ duration: uiDuration(160), delay: uiDuration(30) }}
          out:fade={{ duration: uiDuration(110) }}
        >
          {#if mediaDock.total > 1}
            <UiTooltip text="Предыдущее (← или колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Предыдущее"
                onclick={mediaDock.onPrev}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconChevronLeft(16)}</span>
              </button>
            </UiTooltip>
            <span class="titlebar__media-count">{mediaDock.index + 1} / {mediaDock.total}</span>
            <UiTooltip text="Следующее (→ или колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Следующее"
                onclick={mediaDock.onNext}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconChevronRight(16)}</span>
              </button>
            </UiTooltip>
            <span class="titlebar__release-sep" aria-hidden="true"></span>
          {/if}

          {#if mediaDock.canZoom}
            <UiTooltip text="Уменьшить (Ctrl + колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Уменьшить"
                disabled={mediaDock.zoomPct <= 100}
                onclick={mediaDock.onZoomOut}
              >
                <span class="titlebar__media-sign" aria-hidden="true">−</span>
              </button>
            </UiTooltip>
            <UiTooltip text="Сбросить масштаб (0)">
              <button
                type="button"
                class="titlebar__media-zoom"
                class:titlebar__media-zoom--active={mediaDock.zoomPct > 100}
                aria-label={`Масштаб ${mediaDock.zoomPct}%`}
                onclick={mediaDock.onZoomReset}
              >
                {mediaDock.zoomPct}%
              </button>
            </UiTooltip>
            <UiTooltip text="Увеличить (Ctrl + колёсико)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Увеличить"
                disabled={mediaDock.zoomPct >= 500}
                onclick={mediaDock.onZoomIn}
              >
                <span class="titlebar__media-sign" aria-hidden="true">+</span>
              </button>
            </UiTooltip>
            <span class="titlebar__release-sep" aria-hidden="true"></span>
          {/if}

          {#if mediaDock.canUpscale}
            <UiTooltip text="Anime4K улучшение" disabled={mediaDock.upscaleOpen}>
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
            </UiTooltip>
            {#if mediaDock.upscaleActive}
              <UiTooltip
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
              </UiTooltip>
            {/if}
          {/if}

          <UiTooltip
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
          </UiTooltip>

          <UiTooltip text="Скопировать ссылку">
            <button
              type="button"
              class="titlebar__release-btn"
              aria-label="Скопировать ссылку"
              disabled={mediaDock.copyBusy}
              onclick={mediaDock.onCopy}
            >
              <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconCopy(16)}</span>
            </button>
          </UiTooltip>

          <span class="titlebar__release-sep" aria-hidden="true"></span>

          <UiTooltip text="Закрыть (Esc)">
            <button
              type="button"
              class="titlebar__release-btn titlebar__media-close"
              aria-label="Закрыть предпросмотр"
              onclick={mediaDock.onClose}
            >
              <span class="titlebar__release-btn-icon" aria-hidden="true">{@html iconX(16)}</span>
            </button>
          </UiTooltip>
        </div>
      {:else if islandMode === 'release' && releaseActions}
        <div
          bind:this={releasePaneEl}
          class="titlebar__island-pane titlebar__release-dock"
          onwheel={scrollIsland}
          role="group"
          aria-label="Действия с релизом"
          in:fade={{ duration: uiDuration(200), delay: uiDuration(45) }}
          out:fade={{ duration: uiDuration(120) }}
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

          <UiPopupMenu
            open={statusMenuOpen}
            dropdown
            anchor={statusBtnEl}
            items={releaseStatusMenuItems}
            onSelect={handleStatusMenuSelect}
            onClose={() => { statusMenuOpen = false; }}
            ariaLabel="Статус в списке"
          />

          <span class="titlebar__release-sep" aria-hidden="true"></span>

          <UiTooltip text={releaseActions.isFavorite ? 'Убрать из избранного' : 'В избранное'}>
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
          </UiTooltip>

          <UiTooltip text="Комментарии">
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
          </UiTooltip>

          {#if releaseActions.showNotify}
            <UiTooltip text={releaseActions.notifyEnabled ? 'Уведомления о сериях включены' : 'Уведомления о сериях'}>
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
            </UiTooltip>
          {/if}

          {#if releaseActions.onAddToCollection}
            <UiTooltip text="Добавить в коллекцию">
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
            </UiTooltip>
          {/if}

          {#if releaseActions.canShuffle && releaseActions.onShuffle}
            <UiTooltip text="Следующий случайный релиз">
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
            </UiTooltip>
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
          onwheel={scrollIsland}
          role="group"
          aria-label="Действия с коллекцией"
          in:fade={{ duration: uiDuration(200), delay: uiDuration(45) }}
          out:fade={{ duration: uiDuration(120) }}
        >
          {#if collectionActions.authorName}
            <UiTooltip text="Автор коллекции">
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
            </UiTooltip>
            <span class="titlebar__release-sep" aria-hidden="true"></span>
          {/if}

          <UiTooltip text={collectionActions.isFavorite ? 'Убрать из избранного' : 'В избранное'}>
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
          </UiTooltip>

          <UiTooltip text="Комментарии">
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
          </UiTooltip>

          {#if collectionActions.canRandom}
            <UiTooltip text="Случайный релиз">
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
            </UiTooltip>
          {/if}

          <UiTooltip text="Ещё">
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
          </UiTooltip>
        </div>
      {:else if islandMode === 'page' && pageDock}
        <div
          bind:this={pagePaneEl}
          class="titlebar__island-pane titlebar__release-dock titlebar__page-dock"
          onwheel={scrollIsland}
          class:titlebar__page-dock--search={pageDockSearchOpen}
          role="group"
          aria-label={pageDock.pageTitle}
          in:fade={{ duration: uiDuration(200), delay: uiDuration(45) }}
          out:fade={{ duration: uiDuration(120) }}
        >
          {#if pageDockSearchOpen && pageDock.search}
            {@const curVal = pageDock.search.value}
            {@const ghost = pageDock.search.ghostText?.trim() ?? ''}
            {@const ghostTag = pageDock.search.ghostTag?.trim() ?? ''}
            {@const isPrefixGhost = !!curVal && !!ghost && !ghostTag && ghost.toLocaleLowerCase('ru-RU').startsWith(curVal.toLocaleLowerCase('ru-RU')) && ghost.length > curVal.length}
            {@const isFixGhost = !!curVal && !!ghost && !isPrefixGhost && ghost.toLocaleLowerCase('ru-RU') !== curVal.toLocaleLowerCase('ru-RU')}
            {@const showFixPreviewText = isFixGhost && (!!ghostTag || curVal.length <= 14)}
            <UiTooltip text="К вкладкам (Esc)">
              <button
                type="button"
                class="titlebar__release-btn"
                aria-label="Закрыть поиск по списку"
                onclick={closePageSearch}
              >
                <span class="titlebar__release-btn-icon" aria-hidden="true">{@html shellIconBack(16)}</span>
              </button>
            </UiTooltip>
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
                {@render pageAction(act)}
              {/each}
            {/if}
          {:else}
            {#if pageDock.profile}
              <UiTooltip text={pageDock.profile.title ?? pageDock.profile.label}>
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
              </UiTooltip>
              <span class="titlebar__release-sep" aria-hidden="true"></span>
            {/if}

            {@const visibleLeftActions = mobileLayout && pageDock.search
              ? pageDockLeftActions.filter((a) => a.id !== 'search-trigger' && a.id !== 'search')
              : pageDockLeftActions}
            {#if visibleLeftActions.length > 0}
              {#each visibleLeftActions as act (act.id)}
                {@render pageAction(act)}
              {/each}
              <span class="titlebar__release-sep" aria-hidden="true"></span>
            {/if}

            {#if pageDock.tabs && pageDock.tabs.length > 0}
              <UiIslandTabs
                class="titlebar__page-tabs"
                ariaLabel={pageDock.pageTitle}
                tabs={pageDock.tabs}
                activeId={pageDock.activeTabId ?? ''}
                onChange={(id) => pageDock?.onSelectTab?.(id)}
                onTabContextMenu={pageDock.onTabContextMenu}
              />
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
                {@render pageAction(act)}
              {/each}
            {/if}
          {/if}
        </div>
      {:else}
        <div
          class="titlebar__island-pane titlebar__search-slot"
          role="search"
          in:fade={{ duration: uiDuration(200), delay: uiDuration(45) }}
          out:fade={{ duration: uiDuration(120) }}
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
    </UiIslandBar>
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

    {#if isMac}
      <div class="titlebar__mac-right-nav" bind:this={rightZoneEl}>
        {@render compactSearchBtn(10)}
        {@render navButtons()}
      </div>
    {:else if hasWindowApi}
      <UiIslandBar bare class="titlebar__controls" bind:ref={rightZoneEl}>
        <UiTooltip text="Свернуть">
          <button
            type="button"
            class="titlebar__btn titlebar__btn--min"
            aria-label="Свернуть"
            onclick={handleMinimize}
          ></button>
        </UiTooltip>
        <UiTooltip text={isMaximized ? 'Восстановить' : 'Развернуть'}>
          <button
            type="button"
            class="titlebar__btn titlebar__btn--max"
            class:titlebar__btn--max-restore={isMaximized}
            aria-label={isMaximized ? 'Восстановить' : 'Развернуть'}
            onclick={handleMaximize}
          ></button>
        </UiTooltip>
        <UiTooltip text={minimizeToTray ? 'Свернуть в трей' : 'Закрыть'}>
          <button
            type="button"
            class="titlebar__btn titlebar__btn--close"
            aria-label={minimizeToTray ? 'Свернуть в трей' : 'Закрыть'}
            onclick={handleClose}
          ></button>
        </UiTooltip>
      </UiIslandBar>
    {/if}
  </div>
  {/if}
</div>
