<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { fade } from 'svelte/transition';
  import { cubicIn, cubicOut, quintOut } from 'svelte/easing';
  import { get } from 'svelte/store';
  import type { Snippet } from 'svelte';
  import { navigate, goBack, goForward, navigateSidebarTab } from '../stores/navigation';
  import { openAdminArea, restoreAdminSession, checkTeamMembership, isTeamMember } from '../stores/admin';
  import {
    toggleNotificationsModal,
    openNotificationsModal,
    closeNotificationsModal,
    notificationsModalOpen,
    openSettingsModal,
    settingsModalOpen,
    settingsBossFightLock,
  } from '../stores/modals';
  import { isAuthenticated, requireAuth, openLoginPrompt, applyAccountSessionChange } from '../stores/auth';
  import { notificationUnreadCount } from '../stores/notifications';
  import { showToast } from '../stores/toast';
  import { ensureProfileId } from '../utils/profile';
  import { bindSearchHotkeys, openSearch } from '../search-controller';
  import { loadSelfProfileGlobal } from '../utils/profile';
  import { clearReleaseDynamicTheme } from '../utils/poster-theme-sync';
  import { titlebarReleaseActions } from '../stores/titlebar-release-actions';
  import { downloads } from '../stores/downloads';

  import TitleBar from '../components/TitleBar.svelte';
  import LobbyNowWatching from '../components/LobbyNowWatching.svelte';
  import SidebarSchedulePanel from '../components/SidebarSchedulePanel.svelte';
  import NotificationsModal from '../components/NotificationsModal.svelte';
  import SidebarProfilePanel from '../components/SidebarProfilePanel.svelte';
  import CommentsPanel from '../components/CommentsPanel.svelte';
  import SettingsModal from '../components/SettingsModal.svelte';
  import SidebarPanelResizeHandle from '../components/SidebarPanelResizeHandle.svelte';
  import SidebarNavRail from '../components/SidebarNavRail.svelte';
  import SidebarContinueButton from '../components/SidebarContinueButton.svelte';
  import SidebarBulletinButton from '../components/SidebarBulletinButton.svelte';
  import SidebarAccountMenu from '../components/SidebarAccountMenu.svelte';
  import MobileAccountDrawer from '../components/MobileAccountDrawer.svelte';
  import MobileArcNav from '../components/MobileArcNav.svelte';
  import TvSidebar from '../components/TvSidebar.svelte';
  import ControllerHintsBar from '../components/ControllerHintsBar.svelte';
  import UpdateBottomBar from '../components/UpdateBottomBar.svelte';
  import TopSnowfall from '../components/TopSnowfall.svelte';
  import { isTvMode } from '../platform/tv';
  import Page from '../components/Page.svelte';
  import UiV2Tooltip from '../components/uikit-v2/UiV2Tooltip.svelte';
  import UiV2MediaLightbox from '../components/uikit-v2/UiV2MediaLightbox.svelte';
  import AniAiSpaceBg from '../views/AniAI/AniAiSpaceBg.svelte';
  import { feedMediaLightbox } from '../utils/feed-media-lightbox';
  import { initShellIconHover } from '../utils/shell-icon-hover';
  import {
    profilePanelOpen,
    profilePanelUserId,
    resetProfilePanelHistory,
    profilePanelBack,
    profilePanelHistoryIndex,
    profilePanelInnerView,
    toggleProfilePanel,
  } from '../stores/profile-panel';
  import {
    commentsPanelOpen,
    commentsPanelTarget,
    closeCommentsPanel,
  } from '../stores/comments-panel';
  import {
    getCommentsPanelWidthPx,
    getProfilePanelWidthPx,
    getSettingsPanelWidthPx,
    getSchedulePanelWidthPx,
    setCommentsPanelWidthPx,
    setProfilePanelWidthPx,
    setSettingsPanelWidthPx,
    setSchedulePanelWidthPx,
    getTransparentSidebar,
    getCustomBgEnabled,
    getCustomBgOpacity,
    getCustomBgOpacityEnd,
    getCustomBgBlur,
    getCustomBgLayout,
    getCustomBgGradient,
    getCustomBgGradientAngle,
    getCustomBgPosY,
    applyPageMaxWidthPx,
    type CustomBgLayout,
  } from '../prefs';
  import { loadCustomWallpaperBlob } from '../utils/custom-wallpaper';
  import { SIDEBAR_NAV_ITEMS } from '../constants/sidebar-nav';
  import { isMac } from '../utils/platform';

  interface Props {
    children?: Snippet;
    currentPath?: string;
    onConnectionRetry?: () => void | Promise<void>;
  }

  let { children, currentPath = '/', onConnectionRetry }: Props = $props();
  let appVersion = $state('');
  const appLogoSrc = typeof window !== 'undefined' && window.location.protocol === 'file:'
    ? 'logo/512x512.png'
    : '/logo/512x512.png';

  onMount(() => {
    const cleanupDl = downloads.init();
    const cleanupIconHover = initShellIconHover();
    void (async () => {
      try {
        const versions = await window.electron?.getVersions?.();
        const v = versions?.app || (await window.electron?.getAppVersion?.());
        if (v) appVersion = String(v).replace(/^v/i, '');
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cleanupDl?.();
      cleanupIconHover();
    };
  });

  const SCHEDULE_ANIM_MS = 340;

  /** Панель в DOM (для outro-анимации) */
  let scheduleVisible = $state(false);
  /** Визуально открыта (CSS-класс --open) */
  let scheduleActive = $state(false);
  let scheduleCloseTimer: ReturnType<typeof setTimeout> | null = null;

  let profileVisible = $state(false);
  let profileActive = $state(false);
  let profileCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let panelUserId = $state<number | null>(null);
  let settingsVisible = $state(false);
  let settingsActive = $state(false);
  let settingsCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let notificationsVisible = $state(false);
  let notificationsActive = $state(false);
  let notificationsCloseTimer: ReturnType<typeof setTimeout> | null = null;
  /** После анимации закрытия профиля открыть расписание */
  let openScheduleAfterProfileClose = $state(false);
  /** После анимации закрытия расписания открыть профиль */
  let openProfileAfterScheduleClose = $state<number | null>(null);
  let openSettingsAfterProfileClose = $state(false);
  let openSettingsAfterScheduleClose = $state(false);
  let openScheduleAfterSettingsClose = $state(false);
  let openProfileAfterSettingsClose = $state<number | null>(null);

  let schedulePanelWidthPx = $state(getSchedulePanelWidthPx());
  let profilePanelWidthPx = $state(getProfilePanelWidthPx());
  let settingsPanelWidthPx = $state(getSettingsPanelWidthPx());
  let commentsPanelWidthPx = $state(getCommentsPanelWidthPx());

  /** Комментарии: панель в DOM (outro) и визуально открытая (CSS --open). */
  let commentsVisible = $state(false);
  let commentsActive = $state(false);
  let commentsCloseTimer: ReturnType<typeof setTimeout> | null = null;
  const commentsTarget = $derived($commentsPanelTarget);

  function clearScheduleCloseTimer() {
    if (scheduleCloseTimer != null) {
      clearTimeout(scheduleCloseTimer);
      scheduleCloseTimer = null;
    }
  }

  function clearProfileCloseTimer() {
    if (profileCloseTimer != null) {
      clearTimeout(profileCloseTimer);
      profileCloseTimer = null;
    }
  }

  function clearSettingsCloseTimer() {
    if (settingsCloseTimer != null) {
      clearTimeout(settingsCloseTimer);
      settingsCloseTimer = null;
    }
  }

  function clearCommentsCloseTimer() {
    if (commentsCloseTimer != null) {
      clearTimeout(commentsCloseTimer);
      commentsCloseTimer = null;
    }
  }

  function finishScheduleClose() {
    if (!scheduleActive) scheduleVisible = false;
    clearScheduleCloseTimer();
    if (openSettingsAfterScheduleClose) {
      openSettingsAfterScheduleClose = false;
      actuallyOpenSettings();
      return;
    }
    const pendingId = openProfileAfterScheduleClose;
    if (pendingId != null) {
      openProfileAfterScheduleClose = null;
      actuallyOpenProfile(pendingId);
    }
  }

  function finishProfileClose() {
    if (!profileActive) {
      profileVisible = false;
      panelUserId = null;
      profilePanelUserId.set(null);
      resetProfilePanelHistory();
    }
    clearProfileCloseTimer();
    if (openSettingsAfterProfileClose) {
      openSettingsAfterProfileClose = false;
      actuallyOpenSettings();
      return;
    }
    if (openScheduleAfterProfileClose) {
      openScheduleAfterProfileClose = false;
      actuallyOpenSchedule();
    }
  }

  function finishSettingsClose() {
    if (!settingsActive) settingsVisible = false;
    clearSettingsCloseTimer();
    if (openScheduleAfterSettingsClose) {
      openScheduleAfterSettingsClose = false;
      actuallyOpenSchedule();
      return;
    }
    const pendingId = openProfileAfterSettingsClose;
    if (pendingId != null) {
      openProfileAfterSettingsClose = null;
      actuallyOpenProfile(pendingId);
    }
  }

  function finishCommentsClose() {
    if (!commentsActive) commentsVisible = false;
    clearCommentsCloseTimer();
  }

  function actuallyOpenComments() {
    if (!commentsTarget) return;
    clearCommentsCloseTimer();
    if (commentsVisible && commentsActive) return;
    commentsVisible = true;
    if (tvMode) {
      commentsActive = true;
      return;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        commentsActive = true;
      });
    });
  }

  function openComments() {
    if (!commentsTarget || commentsActive) return;
    // Комментарии живут в той же правой колонке, что расписание/профиль/настройки:
    // остальные панели убираем сразу, без обратной анимации.
    if (settingsVisible) closeSettings(true);
    if (profileVisible) closeProfile(true);
    if (scheduleVisible) closeSchedule(true);
    actuallyOpenComments();
  }

  function closeComments(immediate = false) {
    if (!commentsVisible) return;
    commentsActive = false;
    // Панель открывает и другая панель (только что), поэтому стор держим в согласии:
    // иначе эффект `$commentsPanelOpen` тут же откроет её снова.
    if (get(commentsPanelOpen)) commentsPanelOpen.set(false);
    clearCommentsCloseTimer();
    if (immediate || tvMode) {
      commentsVisible = false;
      return;
    }
    commentsCloseTimer = setTimeout(finishCommentsClose, SCHEDULE_ANIM_MS + 50);
  }

  function actuallyOpenSchedule() {
    if (scheduleVisible && scheduleActive) return;
    clearScheduleCloseTimer();
    scheduleVisible = true;
    if (tvMode) {
      scheduleActive = true;
      return;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scheduleActive = true;
      });
    });
  }

  /** Команды из меню трея. Аккаунты меняются тем же путём, что в панели профиля. */
  async function runTrayAction(action: string, profileId?: number) {
    if (action === 'search') return openSearch();
    if (action === 'schedule') return openSchedule();
    if (action === 'login') return openLoginPrompt();
    if (action === 'history') {
      if (requireAuth()) navigate('/bookmarks?tab=history');
      return;
    }
    if (action === 'notifications') {
      if (requireAuth()) openNotificationsModal();
      return;
    }
    if (action === 'switchAccount') {
      const id = Number(profileId);
      if (!(id > 0)) return;
      try {
        const res = await window.anixApi?.auth?.switchAccount?.(id);
        if (!res?.success) throw new Error('switch failed');
        if (!res.alreadyActive) await applyAccountSessionChange();
      } catch {
        showToast('Не удалось переключить аккаунт', 'err');
      }
      return;
    }
    if (action === 'logout') {
      if (!confirm('Выйти из аккаунта и убрать его из списка быстрой смены?')) return;
      try {
        await window.anixApi?.auth?.logout?.();
        await applyAccountSessionChange();
      } catch {
        showToast('Не удалось выйти', 'err');
      }
    }
  }

  function closeAllLeftExcept(keep: 'schedule' | 'notifications' | 'profile' | 'settings' | null) {
    closeComments(true);
    if (keep !== 'schedule' && (scheduleActive || scheduleVisible)) {
      clearScheduleCloseTimer();
      scheduleActive = false;
      scheduleVisible = false;
    }
    if (keep !== 'notifications' && (notificationsActive || notificationsVisible || get(notificationsModalOpen))) {
      if (notificationsCloseTimer != null) {
        clearTimeout(notificationsCloseTimer);
        notificationsCloseTimer = null;
      }
      notificationsActive = false;
      notificationsVisible = false;
      if (get(notificationsModalOpen)) closeNotificationsModal();
    }
    if (keep !== 'profile' && (profileActive || profileVisible || get(profilePanelOpen))) {
      clearProfileCloseTimer();
      profileActive = false;
      profileVisible = false;
      panelUserId = null;
      profilePanelOpen.set(false);
      profilePanelUserId.set(null);
      resetProfilePanelHistory();
    }
    if (keep !== 'settings' && !$settingsBossFightLock && (settingsActive || settingsVisible || get(settingsModalOpen))) {
      clearSettingsCloseTimer();
      settingsActive = false;
      settingsVisible = false;
      if (get(settingsModalOpen)) settingsModalOpen.set(false);
    }
  }

  function openSchedule() {
    if ($settingsBossFightLock && settingsActive) return;
    closeAllLeftExcept('schedule');
    scheduleVisible = true;
    scheduleActive = true;
  }

  function closeSchedule(_immediate = false) {
    clearScheduleCloseTimer();
    scheduleActive = false;
    scheduleVisible = false;
  }

  function openProfile(userId: number) {
    if ($settingsBossFightLock && settingsActive) return;
    closeAllLeftExcept('profile');
    panelUserId = userId;
    profilePanelUserId.set(userId);
    profilePanelOpen.set(true);
    profileVisible = true;
    profileActive = true;
  }

  function closeProfile(_immediate = false) {
    clearProfileCloseTimer();
    profileActive = false;
    profileVisible = false;
    panelUserId = null;
    profilePanelOpen.set(false);
    profilePanelUserId.set(null);
    resetProfilePanelHistory();
  }

  function openSettings() {
    closeAllLeftExcept('settings');
    if (!get(settingsModalOpen)) settingsModalOpen.set(true);
    settingsVisible = true;
    settingsActive = true;
  }

  function closeSettings(_immediate = false) {
    if ($settingsBossFightLock) return;
    clearSettingsCloseTimer();
    settingsActive = false;
    settingsVisible = false;
    if (get(settingsModalOpen)) settingsModalOpen.set(false);
  }

  function toggleSchedule() {
    if (scheduleActive) closeSchedule();
    else openSchedule();
  }

  function openNotifications() {
    if ($settingsBossFightLock && settingsActive) return;
    closeAllLeftExcept('notifications');
    if (!get(notificationsModalOpen)) openNotificationsModal();
    notificationsVisible = true;
    notificationsActive = true;
  }

  function closeNotifications(_immediate = false) {
    if (notificationsCloseTimer != null) {
      clearTimeout(notificationsCloseTimer);
      notificationsCloseTimer = null;
    }
    notificationsActive = false;
    notificationsVisible = false;
    if (get(notificationsModalOpen)) closeNotificationsModal();
  }

  const isChatPage = $derived(/^\/announcement\/[^/]+\/chat$/.test(currentPath ?? ''));
  const isFeedPage = $derived((currentPath ?? '') === '/feed');
  const isAniAiPage = $derived((currentPath ?? '') === '/aniai');

  $effect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('aniai-space-theme', isAniAiPage);
    return () => document.documentElement.classList.remove('aniai-space-theme');
  });
  const pageExtraClass = $derived(
    [isChatPage ? 'page--chat' : '', isFeedPage ? 'page--feed' : '', isAniAiPage ? 'page--aniai' : '']
      .filter(Boolean)
      .join(' ') || undefined,
  );
  const mediaPreviewOpen = $derived($feedMediaLightbox != null);

  $effect(() => {
    if (currentPath === '/schedule') {
      openSchedule();
      navigate('/overview');
    }
  });

  $effect(() => {
    if ($settingsModalOpen) openSettings();
    else if (settingsVisible && settingsActive) closeSettings();
  });

  const isReleasePage = $derived(/^\/release\/\d+$/.test(currentPath));
  let leavingDrawers = $state(0);
  const anyLeftDrawerOpen = $derived(
    scheduleActive || notificationsActive || (profileActive && !!panelUserId) || settingsActive || leavingDrawers > 0
  );

  // Пользовательский фон окна и прозрачный сайдбар (настройки «Внешний вид»)
  // На ТВ боковая панель всегда прозрачна независимо от сохранённой настройки.
  let transparentSidebar = $state(isTvMode() || getTransparentSidebar());
  let customBgEnabled = $state(getCustomBgEnabled());
  let customBgOpacity = $state(getCustomBgOpacity());
  let customBgOpacityEnd = $state(getCustomBgOpacityEnd());
  let customBgBlur = $state(getCustomBgBlur());
  let customBgLayout = $state<CustomBgLayout>(getCustomBgLayout());
  let customBgGradient = $state(getCustomBgGradient());
  let customBgGradientAngle = $state(getCustomBgGradientAngle());
  let customBgPosY = $state(getCustomBgPosY());
  let customBgScrollY = $state(0);
  let contentScrollY = $state(0);
  let contentScrolled = $state(false);
  let customBgUrl = $state<string | null>(null);
  let releaseBackdropReady = $state(false);

  const customBgVisible = $derived(
    customBgEnabled && !!customBgUrl && !(isReleasePage && releaseBackdropReady) && !isAniAiPage
  );
  const customBgScrolledPast = $derived(
    (customBgVisible && customBgLayout === 'top-scroll' && contentScrollY >= 290)
    || (isReleasePage && contentScrollY >= 290)
  );

  function syncShellAppearancePrefs() {
    transparentSidebar = isTvMode() || getTransparentSidebar();
    customBgEnabled = getCustomBgEnabled();
    customBgOpacity = getCustomBgOpacity();
    customBgOpacityEnd = getCustomBgOpacityEnd();
    customBgBlur = getCustomBgBlur();
    customBgLayout = getCustomBgLayout();
    customBgGradient = getCustomBgGradient();
    customBgGradientAngle = getCustomBgGradientAngle();
    customBgPosY = getCustomBgPosY();
    applyPageMaxWidthPx();
    if (customBgLayout !== 'top-scroll') customBgScrollY = 0;
  }

  $effect(() => {
    void currentPath;
    customBgScrollY = 0;
    contentScrollY = 0;
    contentScrolled = false;
    if (!isReleasePage) releaseBackdropReady = false;
  });

  async function reloadCustomWallpaper() {
    const blob = await loadCustomWallpaperBlob();
    const prev = customBgUrl;
    if (blob) {
      customBgUrl = URL.createObjectURL(blob);
    } else {
      customBgUrl = null;
    }
    if (prev) URL.revokeObjectURL(prev);
  }

  onMount(() => {
    applyPageMaxWidthPx();
    void reloadCustomWallpaper();
    const onShellPrefs = () => syncShellAppearancePrefs();
    const onWallpaperUpdated = () => { void reloadCustomWallpaper(); };
    const onReleaseBackdropReady = (event: Event) => {
      releaseBackdropReady = Boolean((event as CustomEvent<{ ready?: boolean }>).detail?.ready);
    };
    const onPageScroll = (event: Event) => {
      const el = event.target;
      if (!(el instanceof HTMLElement)) return;
      if (el.closest('.schedule-panel-shell, [role="dialog"]')) return;
      if (el.id !== 'content' && !(el.hasAttribute('data-page-scroll') && el.closest('.content-panel'))) return;
      contentScrollY = Math.max(0, el.scrollTop);
      contentScrolled = el.scrollTop > 8;
      if (customBgLayout === 'top-scroll') {
        customBgScrollY = Math.max(0, Math.min(el.scrollTop, 720));
      }
    };
    window.addEventListener('anix:appearanceShellChanged', onShellPrefs);
    window.addEventListener('anix:customWallpaperUpdated', onWallpaperUpdated);
    window.addEventListener('anix:releaseBackdropReady', onReleaseBackdropReady);
    document.addEventListener('scroll', onPageScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('anix:appearanceShellChanged', onShellPrefs);
      window.removeEventListener('anix:customWallpaperUpdated', onWallpaperUpdated);
      window.removeEventListener('anix:releaseBackdropReady', onReleaseBackdropReady);
      document.removeEventListener('scroll', onPageScroll, true);
      if (customBgUrl) {
        URL.revokeObjectURL(customBgUrl);
        customBgUrl = null;
      }
    };
  });

  function onDrawerOutroStart() {
    leavingDrawers += 1;
  }

  function onDrawerOutroEnd() {
    leavingDrawers = Math.max(0, leavingDrawers - 1);
  }

  $effect(() => {
    if ($notificationsModalOpen) openNotifications();
    else if (notificationsVisible && notificationsActive) closeNotifications();
  });

  // Страховка: при любом уходе со страницы тайтла плавно возвращаем базовые цвета темы и очищаем кнопки шапки
  $effect(() => {
    if (!isReleasePage) {
      clearReleaseDynamicTheme();
      titlebarReleaseActions.set(null);
    }
  });

  // Панель комментариев открывается стором (страница тайтла, «Показать всё», прямой адрес).
  $effect(() => {
    if ($commentsPanelOpen && commentsTarget) openComments();
    else if (commentsVisible && commentsActive) closeComments();
  });

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Профиль закрывается только крестиком или расписанием — Esc только для расписания
      if (e.key === 'Escape' && mediaPreviewOpen) return;
      if (e.key === 'Escape' && settingsVisible && settingsActive) {
        if ($settingsBossFightLock) {
          e.preventDefault();
          return;
        }
        closeSettings();
      }
      const hasTopSheet = Boolean(
        document.querySelector('.uiv2-menu-sheet__panel, .uiv2-popup-menu, .uiv2-lightbox, .uiv2-choice-sheet'),
      );
      if (e.key === 'Escape' && scheduleVisible && scheduleActive && !hasTopSheet) closeSchedule();
      if (e.key === 'Escape' && profileVisible && profileActive) {
        // Если поверх профиля открыта шторка/попап/модалка — закрываем только её, не сам профиль
        if (hasTopSheet) {
          return;
        }
        if ($profilePanelInnerView !== 'overview') {
          window.dispatchEvent(new CustomEvent('anix:profilePanelInnerBack'));
          return;
        }
        if ($profilePanelHistoryIndex > 0) {
          profilePanelBack();
          return;
        }
        closeProfile();
      }
      if (e.key === 'Escape' && notificationsVisible && notificationsActive && !hasTopSheet) closeNotifications();
      if (e.key === 'Escape' && commentsVisible && commentsActive && !hasTopSheet) closeCommentsPanel();
    };
    window.addEventListener('keydown', onKeyDown);

    const onProfilePanelOpen = (e: Event) => {
      const id = Number((e as CustomEvent<{ userId?: number }>).detail?.userId ?? 0);
      if (id > 0) openProfile(id);
    };
    const onProfilePanelClose = () => closeProfile();
    window.addEventListener('anix:profilePanelOpen', onProfilePanelOpen);
    window.addEventListener('anix:profilePanelClose', onProfilePanelClose);

    // macOS: «Настройки…» из меню приложения — только открывает, повторное нажатие не закрывает
    const onMenuOpenSettings = () => {
      if (!$settingsModalOpen) openSettingsModal();
    };
    window.addEventListener('app:openSettings', onMenuOpenSettings);

    // Меню «Переход» на macOS и меню трея: разделы те же, что в боковой панели, плюс команды трея
    const onMenuNavigate = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string; id?: string; profileId?: number }>).detail;
      if (detail?.action === 'back') return goBack();
      if (detail?.action === 'forward') return goForward();
      if (detail?.action) return void runTrayAction(detail.action, detail.profileId);
      const item = SIDEBAR_NAV_ITEMS.find((i) => i.id === detail?.id);
      if (!item) return;
      if (item.href === '/bookmarks' && !requireAuth()) return;
      navigateSidebarTab(item.href);
    };
    window.addEventListener('app:menuNavigate', onMenuNavigate);
    if (isMac) {
      window.electron?.setAppMenuNav?.(SIDEBAR_NAV_ITEMS.map(({ id, label }) => ({ id, label })));
    }
    window.dispatchEvent(new CustomEvent('app:menuReady'));

    // Трей: история просмотров, аккаунты и непрочитанные — меню пересобирает main-процесс
    const syncTray = (history: boolean) => window.electron?.syncTray?.({ history });
    syncTray(true);
    const stopTrayUnread = notificationUnreadCount.subscribe((n) => {
      window.electron?.syncTray?.({ unreadNotifications: n });
    });
    const onTrayAuthChanged = () => syncTray(true);
    const onTrayBookmarksChanged = (e: Event) => {
      const kind = (e as CustomEvent<{ kind?: string }>).detail?.kind;
      if (kind === 'history') syncTray(true);
    };
    window.addEventListener('anix:authChanged', onTrayAuthChanged);
    window.addEventListener('anix:bookmarksChanged', onTrayBookmarksChanged);

    bindSearchHotkeys();
    void restoreAdminSession();

    const onProfileUpdated = () => {
      void checkTeamMembership();
    };
    window.addEventListener('anix:profileUpdated', onProfileUpdated);

    function loadSelfProfile() {
      if (!window.anixApi) {
        void checkTeamMembership();
        return;
      }
      void loadSelfProfileGlobal().then((found) => {
        if (found) void checkTeamMembership();
      });
    }

    loadSelfProfile();
    const onAuthChanged = () => loadSelfProfile();
    window.addEventListener('anix:authChanged', onAuthChanged);

    return () => {
      stopTrayUnread();
      window.removeEventListener('anix:authChanged', onTrayAuthChanged);
      window.removeEventListener('anix:bookmarksChanged', onTrayBookmarksChanged);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('app:openSettings', onMenuOpenSettings);
      window.removeEventListener('app:menuNavigate', onMenuNavigate);
      window.removeEventListener('anix:profileUpdated', onProfileUpdated);
      window.removeEventListener('anix:profilePanelOpen', onProfilePanelOpen);
      window.removeEventListener('anix:profilePanelClose', onProfilePanelClose);
      window.removeEventListener('anix:authChanged', onAuthChanged);
    };
  });

  function drawerSlide(
    _node: HTMLElement,
    params: { width: number; duration?: number; easing?: (t: number) => number }
  ) {
    if (tvMode) return { duration: 0 };
    const { width, duration = 340, easing = quintOut } = params;
    const travel = width + 24;
    return {
      duration,
      easing,
      css: (t: number) => {
        const x = -((1 - t) * travel);
        const shadowAlpha = (0.52 * t).toFixed(3);
        const opacity = t < 0.25 ? (t / 0.25).toFixed(3) : '1';
        return `transform: translate3d(${x.toFixed(1)}px, 0, 0); box-shadow: 20px 0 48px rgba(0, 0, 0, ${shadowAlpha}); opacity: ${opacity}; --drawer-t: ${t.toFixed(3)};`;
      },
    };
  }

  async function onProfileClick(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!requireAuth()) return;
    const selfId = Number((window as { __anixProfile?: { id?: number } }).__anixProfile?.id ?? 0)
      || Number(await ensureProfileId() ?? 0);
    if (selfId) toggleProfilePanel(selfId);
  }

  // Адаптивное сворачивание кнопок левого сайдбара при нехватке высоты окна и адаптив под планшет/мобилку
  const SIDEBAR_BOTTOM_OVERFLOW_ORDER = ['discord', 'telegram', 'support', 'schedule', 'notifications'] as const;
  let sidebarEl = $state<HTMLElement | null>(null);
  let sidebarHeight = $state(0);
  let sidebarPinnedCount = $state(5);
  let viewportWidth = $state(typeof window !== 'undefined' ? window.innerWidth : 1280);
  const tvMode = isTvMode();
  const isMobileViewport = $derived(!tvMode && viewportWidth > 0 && viewportWidth <= 640);
  const isTabletViewport = $derived(!tvMode && viewportWidth > 640 && viewportWidth <= 900);
  let mobileMenuOpen = $state(false);

  $effect(() => {
    if (!isMobileViewport && mobileMenuOpen) {
      mobileMenuOpen = false;
    }
  });

  $effect(() => {
    const onWinResize = () => {
      viewportWidth = window.innerWidth;
    };
    onWinResize();
    window.addEventListener('resize', onWinResize);
    return () => window.removeEventListener('resize', onWinResize);
  });

  $effect(() => {
    const el = sidebarEl;
    if (!el) return;
    const sync = () => {
      sidebarHeight = el.clientHeight;
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  });

  const sidebarBudget = $derived.by(() => {
    if (isMobileViewport) {
      return {
        hiddenBottom: new Set<string>(SIDEBAR_BOTTOM_OVERFLOW_ORDER),
        maxTopPinned: 4,
      };
    }
    if (sidebarHeight <= 0) {
      return { hiddenBottom: new Set<string>(), maxTopPinned: null as number | null };
    }
    const SLOT_H = 44;
    const BASE_H = 228;
    const totalSlots = Math.max(0, Math.floor((sidebarHeight - BASE_H) / SLOT_H));
    const totalDesired = sidebarPinnedCount + SIDEBAR_BOTTOM_OVERFLOW_ORDER.length;
    let overflow = Math.max(0, totalDesired - totalSlots);
    const hiddenBottom = new Set<string>();
    // 1. Сначала прячем нижние кнопки (Discord → Telegram → Поддержка → Расписание → Уведомления) в меню профиля
    for (const id of SIDEBAR_BOTTOM_OVERFLOW_ORDER) {
      if (overflow <= 0) break;
      hiddenBottom.add(id);
      overflow -= 1;
    }
    // 2. Если места всё ещё не хватает — прячем закреплённые вкладки сверху в меню «⋯»
    const maxTopPinned = overflow > 0 ? Math.max(0, sidebarPinnedCount - overflow) : null;
    return { hiddenBottom, maxTopPinned };
  });
</script>

<div
  class="layout"
  class:layout--tv={tvMode}
  class:layout--tv-topbar={tvMode && (currentPath.startsWith('/search') || isReleasePage || currentPath.startsWith('/collection/') || mediaPreviewOpen)}
  class:layout--mobile={isMobileViewport}
  class:layout--tablet={isTabletViewport}
  class:layout--release-immersive={isReleasePage}
  class:layout--aniai-space={isAniAiPage}
  class:layout--sidebar-transparent={transparentSidebar}
  class:layout--has-custom-bg={!!customBgUrl}
  class:layout--custom-bg-active={customBgVisible}
  class:layout--custom-bg-scrolled-past={customBgScrolledPast}
  class:layout--scrolled={contentScrolled}
  class:layout--drawer-open={anyLeftDrawerOpen}
>
  {#if customBgUrl}
    <div
      class="layout__custom-bg"
      class:layout__custom-bg--visible={customBgVisible}
      class:layout__custom-bg--top={customBgLayout === 'top-fixed' || customBgLayout === 'top-scroll'}
      class:layout__custom-bg--top-scroll={customBgLayout === 'top-scroll'}
      class:layout__custom-bg--gradient={customBgGradient}
      style={`--custom-bg-opacity: ${customBgOpacity}; --custom-bg-opacity-end: ${customBgOpacityEnd}; --custom-bg-blur: ${customBgBlur}px; --custom-bg-angle: ${customBgGradientAngle}deg; --custom-bg-pos-y: ${customBgPosY}%; --custom-bg-scroll: ${customBgScrollY}px;`}
      aria-hidden="true"
    >
      {#key customBgUrl}
        <img
          src={customBgUrl}
          alt=""
          class="layout__custom-bg-img"
          decoding="async"
          transition:fade={{ duration: 480, easing: cubicOut }}
        />
      {/key}
    </div>
  {/if}

  {#if isAniAiPage}
    <div transition:fade={{ duration: 420, easing: cubicOut }}>
      <AniAiSpaceBg />
    </div>
  {/if}

  <div class="layout__body">
    <div class="sidebar-column">
      {#if tvMode}
        <TvSidebar
          {currentPath}
          {appLogoSrc}
          {appVersion}
          scheduleOpen={scheduleActive}
          notificationsOpen={notificationsActive}
          settingsOpen={settingsActive}
          profileOpen={profileActive}
          onNavigate={closeSchedule}
          onSchedule={() => {
            if (notificationsActive) closeNotifications(true);
            toggleSchedule();
          }}
          onNotifications={() => {
            if (!requireAuth()) return;
            toggleNotificationsModal();
          }}
          onSettings={() => openSettingsModal()}
          onProfile={onProfileClick}
          onAdmin={() => {
            closeSchedule();
            openAdminArea();
          }}
        />
      {:else if isMobileViewport}
        <MobileArcNav {currentPath} onNavigate={closeSchedule} />
      {:else}
        <aside class="sidebar" bind:this={sidebarEl} aria-label="Навигация">
          <div class="sidebar__brand">
            <UiV2Tooltip text={appVersion ? `AnixApp v${appVersion}` : 'AnixApp'} placement="right" class="sidebar__tooltip">
              <a
                href="#/"
                class="sidebar__logo-btn"
                aria-label={appVersion ? `AnixApp v${appVersion}` : 'AnixApp'}
                onclick={(e) => {
                  e.preventDefault();
                  closeSchedule();
                  navigateSidebarTab('/');
                  (e.currentTarget as HTMLElement).blur();
                }}
              >
                <img src={appLogoSrc} alt="" class="sidebar__logo-img" />
              </a>
            </UiV2Tooltip>
          </div>

          <SidebarNavRail
            {currentPath}
            maxVisiblePinned={sidebarBudget.maxTopPinned}
            onPinnedCountChange={(n) => { sidebarPinnedCount = n; }}
            onNavigate={closeSchedule}
          />

          <SidebarContinueButton />
          <SidebarBulletinButton />
          <LobbyNowWatching />

          <SidebarAccountMenu
            scheduleOpen={scheduleActive}
            notificationsOpen={notificationsActive}
            settingsOpen={settingsActive}
            hiddenBottomIds={sidebarBudget.hiddenBottom}
            onSchedule={() => {
              if (notificationsActive) closeNotifications(true);
              toggleSchedule();
            }}
            onNotifications={() => {
              if (!requireAuth()) return;
              toggleNotificationsModal();
            }}
            onProfile={onProfileClick}
            onSettings={() => openSettingsModal()}
            onAdmin={() => {
              closeSchedule();
              openAdminArea();
            }}
          />
        </aside>
      {/if}
    </div>

    <main class="layout__main">
      <TitleBar
        mobileLayout={isMobileViewport}
        {appLogoSrc}
        {currentPath}
        profileOpen={profileActive}
        notificationsOpen={notificationsActive}
        searchActive={currentPath.startsWith('/search')}
        onHome={() => {
          closeSchedule();
          navigateSidebarTab('/');
        }}
        onSearch={() => {
          closeSchedule();
          navigateSidebarTab('/search');
        }}
        onSearchUsers={() => {
          closeSchedule();
          if (profileActive) closeProfile();
          (window as unknown as { __anixOpenSearchDock?: boolean }).__anixOpenSearchDock = true;
          navigate('/search?tab=profiles');
        }}
        onNotifications={() => {
          if (!requireAuth()) return;
          toggleNotificationsModal();
        }}
        onMobileMenu={() => {
          mobileMenuOpen = true;
        }}
        {onConnectionRetry}
      />
      <div class="content-panel">
        <div class="content-panel__body">
          <Page scrollId="content" extraClass={pageExtraClass} noPadding={isFeedPage || isAniAiPage}>
            {@render children?.()}
          </Page>
        </div>
      </div>
    </main>
  </div>

  <TopSnowfall />
  <UpdateBottomBar />
  <ControllerHintsBar />

  {#if scheduleActive || notificationsActive || (profileActive && panelUserId) || settingsActive}
    <button
      type="button"
      class="schedule-panel-backdrop schedule-panel-backdrop--open schedule-panel-backdrop--from-left"
      class:schedule-panel-backdrop--locked={$settingsBossFightLock && settingsActive}
      aria-label="Закрыть панель"
      in:fade={{ duration: 300, easing: cubicOut }}
      out:fade={{ duration: 240, easing: cubicIn }}
      onclick={() => {
        if ($settingsBossFightLock && settingsActive) return;
        if (scheduleActive) closeSchedule();
        else if (notificationsActive) closeNotifications();
        else if (profileActive) closeProfile();
        else if (settingsActive) closeSettings();
      }}
    ></button>
  {:else if commentsVisible && commentsTarget}
    <button
      type="button"
      class="schedule-panel-backdrop"
      class:schedule-panel-backdrop--open={commentsActive}
      aria-label="Закрыть панель"
      onclick={() => {
        if (commentsActive) closeCommentsPanel();
      }}
    ></button>
  {/if}

  {#if scheduleActive}
    <aside
      class="schedule-panel-wrap schedule-panel-wrap--left schedule-panel-wrap--open"
      aria-label="Расписание"
    >
      <div
        class="schedule-panel-shell schedule-panel-shell--left"
        style={`width: ${schedulePanelWidthPx}px`}
        in:drawerSlide={{ width: schedulePanelWidthPx, duration: 340, easing: quintOut }}
        out:drawerSlide={{ width: schedulePanelWidthPx, duration: 260, easing: cubicIn }}
        onoutrostart={onDrawerOutroStart}
        onoutroend={onDrawerOutroEnd}
      >
        <div class="schedule-panel-shell__body">
          <SidebarSchedulePanel onClose={() => closeSchedule()} />
        </div>
        <SidebarPanelResizeHandle
          side="right"
          widthPx={schedulePanelWidthPx}
          label="Ширина расписания"
          onWidthChange={(w) => {
            schedulePanelWidthPx = w;
          }}
          onWidthCommit={(w) => {
            schedulePanelWidthPx = setSchedulePanelWidthPx(w);
          }}
        />
      </div>
    </aside>
  {/if}

  {#if notificationsActive}
    <aside
      class="schedule-panel-wrap schedule-panel-wrap--left schedule-panel-wrap--notifications schedule-panel-wrap--open"
      aria-label="Уведомления"
    >
      <div
        class="schedule-panel-shell schedule-panel-shell--left"
        style={`width: ${schedulePanelWidthPx}px`}
        in:drawerSlide={{ width: schedulePanelWidthPx, duration: 340, easing: quintOut }}
        out:drawerSlide={{ width: schedulePanelWidthPx, duration: 260, easing: cubicIn }}
        onoutrostart={onDrawerOutroStart}
        onoutroend={onDrawerOutroEnd}
      >
        <div class="schedule-panel-shell__body">
          <NotificationsModal drawer onClose={() => closeNotifications()} />
        </div>
        <SidebarPanelResizeHandle
          side="right"
          widthPx={schedulePanelWidthPx}
          label="Ширина уведомлений"
          onWidthChange={(w) => {
            schedulePanelWidthPx = w;
          }}
          onWidthCommit={(w) => {
            schedulePanelWidthPx = setSchedulePanelWidthPx(w);
          }}
        />
      </div>
    </aside>
  {/if}

  {#if profileActive && panelUserId}
    <aside
      class="schedule-panel-wrap schedule-panel-wrap--left schedule-panel-wrap--profile schedule-panel-wrap--open"
      aria-label="Профиль"
    >
      <div
        class="schedule-panel-shell schedule-panel-shell--left schedule-panel-shell--profile"
        style={`width: ${profilePanelWidthPx}px`}
        in:drawerSlide={{ width: profilePanelWidthPx, duration: 340, easing: quintOut }}
        out:drawerSlide={{ width: profilePanelWidthPx, duration: 260, easing: cubicIn }}
        onoutrostart={onDrawerOutroStart}
        onoutroend={onDrawerOutroEnd}
      >
        <div class="schedule-panel-shell__body">
          <SidebarProfilePanel userId={panelUserId} onClose={() => closeProfile()} />
        </div>
        <SidebarPanelResizeHandle
          side="right"
          widthPx={profilePanelWidthPx}
          label="Ширина профиля"
          onWidthChange={(w) => {
            profilePanelWidthPx = w;
          }}
          onWidthCommit={(w) => {
            profilePanelWidthPx = setProfilePanelWidthPx(w);
          }}
        />
      </div>
    </aside>
  {/if}

  {#if settingsActive}
    <aside
      class="schedule-panel-wrap schedule-panel-wrap--left schedule-panel-wrap--profile schedule-panel-wrap--open"
      aria-label="Настройки"
    >
      <div
        class="schedule-panel-shell schedule-panel-shell--left schedule-panel-shell--profile"
        style={`width: ${settingsPanelWidthPx}px`}
        in:drawerSlide={{ width: settingsPanelWidthPx, duration: 340, easing: quintOut }}
        out:drawerSlide={{ width: settingsPanelWidthPx, duration: 260, easing: cubicIn }}
        onoutrostart={onDrawerOutroStart}
        onoutroend={onDrawerOutroEnd}
      >
        <div class="schedule-panel-shell__body">
          <SettingsModal onClose={() => closeSettings()} />
        </div>
        <SidebarPanelResizeHandle
          side="right"
          widthPx={settingsPanelWidthPx}
          label="Ширина настроек"
          onWidthChange={(w) => {
            settingsPanelWidthPx = w;
          }}
          onWidthCommit={(w) => {
            settingsPanelWidthPx = setSettingsPanelWidthPx(w);
          }}
        />
      </div>
    </aside>
  {/if}

  {#if commentsVisible && commentsTarget}
    <aside
      class="schedule-panel-wrap schedule-panel-wrap--comments"
      class:schedule-panel-wrap--open={commentsActive}
      aria-label="Комментарии"
      aria-hidden={!commentsActive}
    >
      <div class="schedule-panel-shell schedule-panel-shell--comments" style={`width: ${commentsPanelWidthPx}px`}>
        <div class="schedule-panel-shell__body">
          {#key `${commentsTarget.kind}-${commentsTarget.id}-${commentsTarget.replyId ?? 0}`}
            <CommentsPanel target={commentsTarget} />
          {/key}
        </div>
        <SidebarPanelResizeHandle
          widthPx={commentsPanelWidthPx}
          label="Ширина комментариев"
          onWidthChange={(w) => {
            commentsPanelWidthPx = w;
          }}
          onWidthCommit={(w) => {
            commentsPanelWidthPx = setCommentsPanelWidthPx(w);
          }}
        />
      </div>
    </aside>
  {/if}

  <MobileAccountDrawer
    open={mobileMenuOpen && isMobileViewport}
    onClose={() => { mobileMenuOpen = false; }}
    onSchedule={() => {
      if (notificationsActive) closeNotifications(true);
      toggleSchedule();
    }}
    onNotifications={() => {
      if (!requireAuth()) return;
      toggleNotificationsModal();
    }}
    onProfile={onProfileClick}
    onSettings={() => openSettingsModal()}
    onAdmin={() => {
      closeSchedule();
      openAdminArea();
    }}
  />

  <UiV2MediaLightbox />
</div>
