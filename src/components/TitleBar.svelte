<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { fly } from 'svelte/transition';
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
  import { iconChevronDown } from './icons';
  import { shortcutLabel } from '../utils/platform';
  import { enterBigPicture } from '../platform/tv';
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
  import AccountBanBadge from './AccountBanBadge.svelte';
  import { refreshAccountBan, resetAccountBan } from '../stores/account-ban';

  const hasWindowApi = typeof (window as any).electron?.window !== 'undefined';

  interface Props {
    onNotifications?: () => void;
    onSchedule?: () => void;
    scheduleOpen?: boolean;
    onSettings?: () => void;
    settingsOpen?: boolean;
    onProfile?: (event: MouseEvent) => void;
    onConnectionRetry?: () => void | Promise<void>;
  }

  let {
    onNotifications,
    onSchedule,
    scheduleOpen = false,
    onSettings,
    settingsOpen = false,
    onProfile,
    onConnectionRetry,
  }: Props = $props();

  let avatarUrl: string | null = $state(null);
  let hasUnreadNotifications = $state(false);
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
  let titlebarEl = $state<HTMLDivElement | null>(null);
  let lastScrollTop = 0;

  const releaseActions = $derived($titlebarReleaseActions);
  const showReleaseDock = $derived(!!releaseActions && !releaseSearchExpanded);
  const searchShortcut = shortcutLabel('K');
  let statusMenuOpen = $state(false);
  let statusBtnEl = $state<HTMLButtonElement | null>(null);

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
    if (!releaseActions && releaseSearchExpanded) {
      releaseSearchExpanded = false;
    }
  });

  async function expandReleaseSearch() {
    releaseSearchExpanded = true;
    searchFocused = true;
    searchHidden = false;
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
      if (el.id !== 'content' && !el.hasAttribute('data-page-scroll')) return;
      const top = el.scrollTop;
      const delta = top - lastScrollTop;
      lastScrollTop = top;
      if (top <= 28) {
        searchHidden = false;
      } else if (delta > 6 && top > 48 && !searchFocused) {
        searchHidden = true;
      } else if (delta < -6) {
        searchHidden = false;
      }
    };

    const resetSearchVisibility = () => {
      searchHidden = false;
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
      dragHovered = enteringFromBelow;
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
      const target = event.target as HTMLElement | null;
      const overInteractive = !!target?.closest(
        '.titlebar__nav, .titlebar__search-btn, .titlebar__release-dock, .titlebar-island, .titlebar__menu, .titlebar__controls, .schedule-panel-shell, .schedule-panel-backdrop'
      );
      dragHovered = !overInteractive && inBar;
    };

    const onOpenSearchIsland = () => {
      if (releaseActions) {
        releaseSearchExpanded = true;
        searchHidden = false;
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

<div class="titlebar__scrim" aria-hidden="true"></div>
<div
  class="titlebar__grab-bar"
  class:titlebar__grab-bar--visible={dragHovered}
  aria-hidden="true"
></div>

<div
  bind:this={titlebarEl}
  class="titlebar"
  class:titlebar--drag-hover={dragHovered}
  role="banner"
>
  <div class="titlebar__drag-surface" aria-hidden="true"></div>
  <span class="titlebar__grab-pill" aria-hidden="true"></span>

  <div class="titlebar__left">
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

    {#if showReleaseDock}
      <UiV2Tooltip text={`Поиск (${searchShortcut})`}>
        <button
          type="button"
          class="titlebar__search-btn"
          aria-label="Поиск"
          in:fly={{ x: -10, duration: 240, easing: cubicOut }}
          out:fly={{ x: -10, duration: 170, easing: cubicOut }}
          onpointerenter={onInteractiveEnter}
          onpointerleave={onInteractiveLeave}
          onclick={() => void expandReleaseSearch()}
        >
          {@html shellIconSearch(16)}
        </button>
      </UiV2Tooltip>
    {/if}
  </div>

  <!-- Прозрачная середина: морфинг между поиском и панелью действий релиза -->
  <div class="titlebar__space">
    <div class="titlebar__center-stage">
      {#if showReleaseDock && releaseActions}
        <div
          class="titlebar__release-dock"
          role="group"
          aria-label="Действия с релизом"
          in:fly={{ y: -10, duration: 260, easing: cubicOut }}
          out:fly={{ y: -8, duration: 170, easing: cubicOut }}
          onpointerenter={onInteractiveEnter}
          onpointerleave={onInteractiveLeave}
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

          <div class="titlebar__release-more">
            <TitleInfoTrigger
              titleRu={releaseActions.titleRu}
              titleEn={releaseActions.titleEn}
              titleAlt={releaseActions.titleAlt}
              releaseId={releaseActions.releaseId}
            />
          </div>
        </div>
      {:else}
        <div
          class="titlebar__search-slot"
          class:titlebar__search-slot--hidden={!releaseSearchExpanded && searchHidden && !searchFocused && !titlebarHovered}
          role="search"
          in:fly={{ y: -10, duration: 260, easing: cubicOut }}
          out:fly={{ y: -8, duration: 170, easing: cubicOut }}
          onpointerenter={onInteractiveEnter}
          onpointerleave={onInteractiveLeave}
          onfocusin={() => {
            searchFocused = true;
            searchHidden = false;
          }}
          onfocusout={(e) => {
            const container = e.currentTarget;
            if (!container.contains(e.relatedTarget as Node | null)) {
              searchFocused = false;
              if (releaseSearchExpanded) {
                window.setTimeout(() => {
                  const active = document.activeElement;
                  const inSearch =
                    container.contains(active)
                    || !!active?.closest('#titlebar-search-drop');
                  if (!inSearch) releaseSearchExpanded = false;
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

    {#if hasWindowApi}
      <div class="titlebar__controls">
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
</div>
