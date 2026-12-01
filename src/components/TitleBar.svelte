<script lang="ts">
  import { onMount } from 'svelte';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import {
    shellIconBack,
    shellIconForward,
    shellIconRefresh,
    shellIconBell,
    shellIconCalendar,
    shellIconTv,
    shellIconUser,
    shellIconSettings,
    shellIconDownload,
  } from './shell-icons';
  import { checkForUpdate, type UpdateInfo } from '../services/update-checker';
  import type { AppUpdateProgress } from '../types/electron';
  import { isMac } from '../utils/platform';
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

  let updateInfo: UpdateInfo | null = $state(null);
  let updateDownloading = $state(false);
  let updatePct = $state(0);
  let updateState: 'idle' | 'downloading' | 'ready' | 'error' | 'installing' | 'install-error' = $state('idle');
  let installType: string | null = $state(null);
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

  async function loadUpdateInfo() {
    const currentVersion =
      (await window.electron?.getVersions?.().then((v: any) => v?.app).catch(() => undefined))
      ?? (await window.electron?.getAppVersion?.().catch(() => undefined));
    if (!currentVersion) return;
    const info = await checkForUpdate(String(currentVersion)).catch(() => null);
    if (info) updateInfo = info;
  }

  /** Человекочитаемая подпись кнопки установки для текущего типа пакета. */
  function installLabel(): string {
    if (installType === 'appimage') return 'Установить и перезапустить';
    if (installType === 'pacman')   return 'Установить (Arch)';
    if (installType === 'flatpak')  return 'Обновить (Flatpak)';
    return 'Установить';
  }

  /** Подсказка в тултипе кнопки "готово к установке". */
  function installTooltip(): string {
    if (installType === 'appimage') return 'Файл скачан — приложение заменится и перезапустится';
    if (installType === 'pacman')   return 'Откроется окно pkexec (ввод пароля root)';
    if (installType === 'flatpak')  return 'Запустится flatpak update';
    if (isMac) return 'Откроется образ .dmg — перетащите AnixApp в «Программы»';
    return 'Откроется установщик пакета';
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

    // Получаем тип установки для правильных подписей кнопки
    window.electron?.getLinuxInstallType?.().then((t) => {
      if (t) installType = t;
    }).catch(() => {});

    // Check for app updates
    void loadUpdateInfo();

    // App update progress listener
    const onProgress = (ev: Event) => {
      const data = (ev as CustomEvent<AppUpdateProgress>).detail;
      // Синхронизируем тип установки из прогресс-события (если ещё не получен)
      if (data.installType && !installType) installType = data.installType;
      if (data.state === 'downloading') {
        updatePct = data.total > 0 ? Math.round((data.received / data.total) * 100) : data.percent || 0;
        updateState = 'downloading';
      } else if (data.state === 'ready') {
        updateState = 'ready';
        updatePct = 100;
        // Не устанавливаем автоматически — пользователь должен явно нажать кнопку.
      } else if (data.state === 'error') {
        updateState = 'error';
        updateDownloading = false;
      } else if (data.state === 'installing') {
        // Ждём ввода пароля пользователем — показываем индикатор
        updateState = 'installing';
      } else if (data.state === 'install-error') {
        // Пользователь отменил или установка упала — возвращаемся в ready
        updateState = 'ready';
        updateDownloading = false;
      }
    };
    window.addEventListener('app-update-progress', onProgress);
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
      window.removeEventListener('app-update-progress', onProgress);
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

  function handleStartUpdate() {
    if (updateState === 'ready') {
      // Download done — now install
      (window.electron as any)?.installUpdate?.();
      return;
    }
    if (updateDownloading || !updateInfo) return;
    updateDownloading = true;
    updateState = 'downloading';
    updatePct = 0;
    (window.electron as any)?.startUpdateDownload?.().catch(() => {
      updateDownloading = false;
      updateState = 'error';
    });
  }

  let isRefreshing = $state(false);
  let searchHidden = $state(false);
  let searchFocused = $state(false);
  let dragHovered = $state(false);
  let titlebarHovered = $state(false);
  let titlebarEl = $state<HTMLDivElement | null>(null);
  let lastScrollTop = 0;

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
        '.titlebar__nav, .titlebar-island, .titlebar__menu, .titlebar__controls'
      );
      dragHovered = !overInteractive && inBar;
    };

    const clearDragHover = () => {
      dragHovered = false;
      titlebarHovered = false;
    };

    window.addEventListener('keydown', handleRefreshShortcut, true);
    document.addEventListener('scroll', onPageScroll, { capture: true, passive: true });
    window.addEventListener('popstate', resetSearchVisibility);
    window.addEventListener('hashchange', resetSearchVisibility);
    document.documentElement.addEventListener('mouseleave', onDocMouseLeave);
    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    window.addEventListener('blur', clearDragHover);
    return () => {
      window.removeEventListener('keydown', handleRefreshShortcut, true);
      document.removeEventListener('scroll', onPageScroll, true);
      window.removeEventListener('popstate', resetSearchVisibility);
      window.removeEventListener('hashchange', resetSearchVisibility);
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
  <span class="titlebar__grab-pill" aria-hidden="true"></span>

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

  <!-- Прозрачная середина + плавающий контейнер поиска, уезжающий при скролле вниз -->
  <div class="titlebar__space">
    <div
      class="titlebar__search-slot"
      class:titlebar__search-slot--hidden={searchHidden && !searchFocused && !titlebarHovered}
      role="search"
      onpointerenter={onInteractiveEnter}
      onpointerleave={onInteractiveLeave}
      onfocusin={() => {
        searchFocused = true;
        searchHidden = false;
      }}
      onfocusout={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          searchFocused = false;
        }
      }}
    >
      <TitleBarSearchIsland />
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
    <!-- Update button -->
    {#if updateInfo}
      {#if updateState === 'downloading'}
        <button
          type="button"
          class="titlebar__menu-item titlebar__menu-item--update titlebar__menu-item--update-downloading"
          aria-label="Загрузка обновления {updatePct}%"
        >
          <span class="titlebar__update-fill" style="width:{updatePct}%"></span>
          {@html shellIconDownload(14)}
          <span class="titlebar__update-label">{updatePct}%</span>
        </button>
      {:else if updateState === 'installing'}
        <UiV2Tooltip text="Введите пароль в диалоге авторизации">
          <button
            type="button"
            class="titlebar__menu-item titlebar__menu-item--update titlebar__menu-item--update-downloading"
            aria-label="Установка обновления…"
          >
            <span class="titlebar__update-fill titlebar__update-fill--pulse" style="width:100%"></span>
            {@html shellIconDownload(14)}
            <span class="titlebar__update-label">Установка…</span>
          </button>
        </UiV2Tooltip>
      {:else if updateState === 'ready'}
        <UiV2Tooltip text={installTooltip()}>
          <button
            type="button"
            class="titlebar__menu-item titlebar__menu-item--update titlebar__menu-item--update-downloading titlebar__menu-item--update-ready"
            aria-label={installLabel()}
            onclick={handleStartUpdate}
          >
            <span class="titlebar__update-fill" style="width:100%"></span>
            {@html shellIconDownload(14)}
            <span class="titlebar__update-label">{installLabel()}</span>
          </button>
        </UiV2Tooltip>
      {:else}
        <UiV2Tooltip
          text={updateState === 'error'
            ? 'Ошибка загрузки. Нажмите для повтора'
            : `Доступна версия ${updateInfo.version}. Нажмите для загрузки.`}
        >
          <button
            type="button"
            class="titlebar__menu-item titlebar__menu-item--update"
            id="titlebar-update"
            aria-label="Доступно обновление"
            onclick={handleStartUpdate}
          >
            <span class="titlebar__update-icon">{@html shellIconDownload(20)}</span>
            <span class="titlebar__update-dot" aria-hidden="true"></span>
          </button>
        </UiV2Tooltip>
      {/if}
    {/if}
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
