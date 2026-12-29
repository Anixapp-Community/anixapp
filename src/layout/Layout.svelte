<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { fade } from 'svelte/transition';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { get } from 'svelte/store';
  import type { Snippet } from 'svelte';
  import { navigate, goBack, goForward, navigateSidebarTab } from '../stores/navigation';
  import {
    toggleNotificationsModal,
    openNotificationsModal,
    closeNotificationsModal,
    notificationsModalOpen,
    openSettingsModal,
    settingsModalOpen,
    watchModalOpen,
    watchModalReleaseId,
    watchModalReleaseTitle,
    closeWatchModal,
  } from '../stores/modals';
  import { requireAuth, openLoginPrompt, applyAccountSessionChange } from '../stores/auth';
  import { notificationUnreadCount } from '../stores/notifications';
  import { showToast } from '../stores/toast';
  import { ensureProfileId } from '../utils/profile';
  import { bindSearchHotkeys, openSearch } from '../search-controller';
  import { loadSelfProfileGlobal } from '../utils/profile';
  import { clearReleaseDynamicTheme } from '../utils/poster-theme-sync';
  import { titlebarReleaseActions } from '../stores/titlebar-release-actions';
  import { canDownloadTitles } from '../platform/downloads';
  import { downloads } from '../stores/downloads';

  import TitleBar from '../components/TitleBar.svelte';
  import LobbyNowWatching from '../components/LobbyNowWatching.svelte';
  import SidebarSchedulePanel from '../components/SidebarSchedulePanel.svelte';
  import NotificationsModal from '../components/NotificationsModal.svelte';
  import SidebarProfilePanel from '../components/SidebarProfilePanel.svelte';
  import CommentsPanel from '../components/CommentsPanel.svelte';
  import WatchModal from '../components/WatchModal.svelte';
  import SettingsModal from '../components/SettingsModal.svelte';
  import UiSidePanel from '../components/uikit-v3/UiSidePanel.svelte';
  import SidebarNavRail from '../components/SidebarNavRail.svelte';
  import SidebarContinueButton from '../components/SidebarContinueButton.svelte';
  import SidebarBulletinButton from '../components/SidebarBulletinButton.svelte';
  import SidebarAccountMenu from '../components/SidebarAccountMenu.svelte';
  import MobileAccountDrawer from '../components/MobileAccountDrawer.svelte';
  import MobileArcNav from '../components/MobileArcNav.svelte';
  import TvSidebar from '../components/TvSidebar.svelte';
  import ControllerHintsBar from '../components/ControllerHintsBar.svelte';
  import TopSnowfall from '../components/TopSnowfall.svelte';
  import { isMobileViewport } from '../platform/mobile';
  import { isTvMode } from '../platform/tv';
  import { motionRestricted, uiAppearance } from '../stores/ui-appearance';
  import Page from '../components/Page.svelte';
  import UiTooltip from '../components/uikit-v3/UiTooltip.svelte';
  import MediaLightbox from '../components/media/MediaLightbox.svelte';
  import AniAiSpaceBg from '../views/AniAI/AniAiSpaceBg.svelte';
  import { feedMediaLightbox } from '../utils/feed-media-lightbox';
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
    getWatchPanelWidthPx,
    setCommentsPanelWidthPx,
    setProfilePanelWidthPx,
    setSettingsPanelWidthPx,
    setSchedulePanelWidthPx,
    setWatchPanelWidthPx,
    SIDEBAR_PANEL_WIDTH_MIN_PX,
    WATCH_PANEL_WIDTH_MAX_PX,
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
    const cleanupDl = canDownloadTitles() ? downloads.init() : undefined;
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
    };
  });

  const SCHEDULE_ANIM_MS = 340;
  const motion = $derived($uiAppearance.motion && !$motionRestricted);

  // Svelte оставляет закрывающуюся панель в DOM до конца drawerSlide.
  let scheduleActive = $state(false);
  let profileActive = $state(false);
  let panelUserId = $state<number | null>(null);
  let settingsActive = $state(false);
  let notificationsActive = $state(false);

  let schedulePanelWidthPx = $state(getSchedulePanelWidthPx());
  let profilePanelWidthPx = $state(getProfilePanelWidthPx());
  let settingsPanelWidthPx = $state(getSettingsPanelWidthPx());
  let commentsPanelWidthPx = $state(getCommentsPanelWidthPx());
  let watchPanelWidthPx = $state(getWatchPanelWidthPx());

  /** Комментарии: панель в DOM (outro) и визуально открытая (CSS --open). */
  let commentsVisible = $state(false);
  let commentsActive = $state(false);
  let commentsCloseTimer: ReturnType<typeof setTimeout> | null = null;
  const commentsTarget = $derived($commentsPanelTarget);

  /** «Смотреть»: та же правая выдвижная панель UiSidePanel, что и комментарии. */
  let watchVisible = $state(false);
  let watchActive = $state(false);
  let watchCloseTimer: ReturnType<typeof setTimeout> | null = null;

  function clearCommentsCloseTimer() {
    if (commentsCloseTimer != null) {
      clearTimeout(commentsCloseTimer);
      commentsCloseTimer = null;
    }
  }
  function clearWatchCloseTimer() {
    if (watchCloseTimer != null) {
      clearTimeout(watchCloseTimer);
      watchCloseTimer = null;
    }
  }
  onDestroy(() => {
    clearCommentsCloseTimer();
    clearWatchCloseTimer();
  });

  function finishCommentsClose() {
    if (!commentsActive) commentsVisible = false;
    clearCommentsCloseTimer();
  }

  function finishWatchClose() {
    if (!watchActive) watchVisible = false;
    clearWatchCloseTimer();
  }

  function openComments() {
    if (!commentsTarget || commentsActive) return;
    closeWatchDrawer(true);
    if (settingsActive) closeSettings();
    if (profileActive) closeProfile();
    if (scheduleActive) closeSchedule();
    clearCommentsCloseTimer();
    commentsVisible = true;
    if (!motion) {
      commentsActive = true;
      return;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!commentsVisible || !get(commentsPanelOpen)) return;
        commentsActive = true;
      });
    });
  }

  function closeComments(immediate = false) {
    if (!commentsVisible) return;
    commentsActive = false;
    // Панель открывает и другая панель (только что), поэтому стор держим в согласии:
    // иначе эффект `$commentsPanelOpen` тут же откроет её снова.
    if (get(commentsPanelOpen)) commentsPanelOpen.set(false);
    clearCommentsCloseTimer();
    if (immediate || !motion) {
      commentsVisible = false;
      return;
    }
    commentsCloseTimer = setTimeout(finishCommentsClose, SCHEDULE_ANIM_MS + 50);
  }

  function openWatchDrawer() {
    if ($watchModalReleaseId <= 0 || watchActive) return;
    closeComments(true);
    if (settingsActive) closeSettings();
    if (profileActive) closeProfile();
    if (scheduleActive) closeSchedule();
    if (notificationsActive) closeNotifications();
    clearWatchCloseTimer();
    watchVisible = true;
    if (!motion) {
      watchActive = true;
      return;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!watchVisible || !get(watchModalOpen)) return;
        watchActive = true;
      });
    });
  }

  function closeWatchDrawer(immediate = false) {
    if (!watchVisible) return;
    watchActive = false;
    if (get(watchModalOpen)) watchModalOpen.set(false);
    clearWatchCloseTimer();
    if (immediate || !motion) {
      watchVisible = false;
      return;
    }
    watchCloseTimer = setTimeout(finishWatchClose, SCHEDULE_ANIM_MS + 50);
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

  function closeAllLeftExcept(keep: 'schedule' | 'notifications' | 'profile' | 'settings') {
    closeComments(true);
    closeWatchDrawer(true);
    if (keep !== 'schedule' && scheduleActive) closeSchedule();
    if (keep !== 'notifications' && (notificationsActive || get(notificationsModalOpen))) closeNotifications();
    if (keep !== 'profile' && (profileActive || get(profilePanelOpen))) closeProfile();
    if (keep !== 'settings' && (settingsActive || get(settingsModalOpen))) closeSettings();
  }

  function openSchedule() {
    closeAllLeftExcept('schedule');
    scheduleActive = true;
  }

  function closeSchedule() {
    scheduleActive = false;
  }

  function openProfile(userId: number) {
    closeAllLeftExcept('profile');
    panelUserId = userId;
    profilePanelUserId.set(userId);
    profilePanelOpen.set(true);
    profileActive = true;
  }

  function closeProfile() {
    profileActive = false;
    panelUserId = null;
    profilePanelOpen.set(false);
    profilePanelUserId.set(null);
    resetProfilePanelHistory();
  }

  function openSettings() {
    closeAllLeftExcept('settings');
    if (!get(settingsModalOpen)) settingsModalOpen.set(true);
    settingsActive = true;
  }

  function closeSettings() {
    settingsActive = false;
    if (get(settingsModalOpen)) settingsModalOpen.set(false);
  }

  function toggleSchedule() {
    if (scheduleActive) closeSchedule();
    else openSchedule();
  }

  function openNotifications() {
    closeAllLeftExcept('notifications');
    if (!get(notificationsModalOpen)) openNotificationsModal();
    notificationsActive = true;
  }

  function closeNotifications() {
    notificationsActive = false;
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
    else if (settingsActive) closeSettings();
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
    else if (notificationsActive) closeNotifications();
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
    else if (commentsVisible) closeComments();
  });

  // Окно «Смотреть» на ПК/Веб/мобилке открывается той же правой панелью UiSidePanel.
  $effect(() => {
    if ($watchModalOpen && $watchModalReleaseId > 0 && !isTvMode()) openWatchDrawer();
    else if (watchVisible) closeWatchDrawer();
  });

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || mediaPreviewOpen) return;
      // Escape обслуживает только верхний слой, не закрывая вместе с ним панель.
      if (document.querySelector('dialog[open], .ui-menu-sheet__panel, .ui-popup-menu, .ui-select__panel, .ui-media-lightbox, .ui-choice-sheet')) return;
      if (settingsActive) closeSettings();
      else if (scheduleActive) closeSchedule();
      else if (profileActive) {
        if ($profilePanelInnerView !== 'overview') {
          window.dispatchEvent(new CustomEvent('anix:profilePanelInnerBack'));
          return;
        }
        if ($profilePanelHistoryIndex > 0) {
          profilePanelBack();
          return;
        }
        closeProfile();
      } else if (notificationsActive) closeNotifications();
      else if (commentsVisible && commentsActive) closeCommentsPanel();
      else if (watchVisible && watchActive) closeWatchModal();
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
    function loadSelfProfile() {
      if (window.anixApi) void loadSelfProfileGlobal();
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
      window.removeEventListener('anix:profilePanelOpen', onProfilePanelOpen);
      window.removeEventListener('anix:profilePanelClose', onProfilePanelClose);
      window.removeEventListener('anix:authChanged', onAuthChanged);
    };
  });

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
  let mobileLayout = $state(isMobileViewport());
  let coarsePointer = $state(false);
  const isTabletViewport = $derived(!tvMode && !mobileLayout && viewportWidth > 640 && viewportWidth <= 900);
  let mobileMenuOpen = $state(false);
  let mobileSectionsOpen = $state(false);

  $effect(() => {
    if (!mobileLayout && mobileMenuOpen) {
      mobileMenuOpen = false;
    }
  });

  $effect(() => {
    if (tvMode) return;
    const pointer = window.matchMedia('(pointer: coarse)');
    const onWinResize = () => {
      viewportWidth = window.innerWidth;
      mobileLayout = isMobileViewport();
      coarsePointer = pointer.matches;
    };
    onWinResize();
    window.addEventListener('resize', onWinResize);
    pointer.addEventListener('change', onWinResize);
    return () => {
      window.removeEventListener('resize', onWinResize);
      pointer.removeEventListener('change', onWinResize);
    };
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
    if (mobileLayout) {
      return {
        hiddenBottom: new Set<string>(SIDEBAR_BOTTOM_OVERFLOW_ORDER),
        maxTopPinned: 4,
      };
    }
    if (sidebarHeight <= 0) {
      return { hiddenBottom: new Set<string>(), maxTopPinned: null as number | null };
    }
    const SLOT_H = coarsePointer ? 48 : 44;
    const BASE_H = coarsePointer ? 252 : 228;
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
  class:layout--mobile={mobileLayout}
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
          transition:fade={{ duration: motion ? 480 : 0, easing: cubicOut }}
        />
      {/key}
    </div>
  {/if}

  {#if isAniAiPage}
    <div transition:fade={{ duration: motion ? 420 : 0, easing: cubicOut }}>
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
            if (notificationsActive) closeNotifications();
            toggleSchedule();
          }}
          onNotifications={() => {
            if (!requireAuth()) return;
            toggleNotificationsModal();
          }}
          onSettings={() => openSettingsModal()}
          onProfile={onProfileClick}
        />
      {:else if mobileLayout}
        <MobileArcNav {currentPath} onNavigate={closeSchedule} onExpandedChange={(open) => { mobileSectionsOpen = open; }} />
      {:else}
        <aside class="sidebar" bind:this={sidebarEl} aria-label="Навигация">
          <div class="sidebar__brand">
            <UiTooltip text={appVersion ? `AnixApp v${appVersion}` : 'AnixApp'} placement="right" class="sidebar__tooltip">
              <a
                href="#/"
                class="sidebar__logo-btn"
                aria-label={appVersion ? `AnixApp v${appVersion}` : 'AnixApp'}
                onclick={(e) => {
                  e.preventDefault();
                  closeSchedule();
                  navigateSidebarTab('/');
                  if (e.detail) e.currentTarget.blur();
                }}
              >
                <img src={appLogoSrc} alt="" class="sidebar__logo-img" />
              </a>
            </UiTooltip>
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
              if (notificationsActive) closeNotifications();
              toggleSchedule();
            }}
            onNotifications={() => {
              if (!requireAuth()) return;
              toggleNotificationsModal();
            }}
            onProfile={onProfileClick}
            onSettings={() => openSettingsModal()}
          />
        </aside>
      {/if}
    </div>

    <main class="layout__main" inert={mobileSectionsOpen}>
      <TitleBar
        {mobileLayout}
        {mobileMenuOpen}
        {appLogoSrc}
        {currentPath}
        profileOpen={profileActive}
        notificationsOpen={notificationsActive}
        searchActive={currentPath.startsWith('/search')}
        onHome={() => {
          closeSchedule();
          navigateSidebarTab('/');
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

  {#if motion}<TopSnowfall />{/if}
  <ControllerHintsBar />

  {#if scheduleActive || notificationsActive || (profileActive && panelUserId) || settingsActive}
    <button
      type="button"
      class="schedule-panel-backdrop schedule-panel-backdrop--open schedule-panel-backdrop--from-left"
      aria-label="Закрыть панель"
      in:fade={{ duration: motion ? 300 : 0, easing: cubicOut }}
      out:fade={{ duration: motion ? 240 : 0, easing: cubicIn }}
      onclick={() => {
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
  {:else if watchVisible && $watchModalReleaseId > 0}
    <button
      type="button"
      class="schedule-panel-backdrop"
      class:schedule-panel-backdrop--open={watchActive}
      aria-label="Закрыть панель"
      onclick={() => {
        if (watchActive) closeWatchModal();
      }}
    ></button>
  {/if}

  {#if scheduleActive}
    <UiSidePanel
      side="left"
      widthPx={schedulePanelWidthPx}
      ariaLabel="Расписание"
      resizeLabel="Ширина расписания"
      {motion}
      onOutroStart={onDrawerOutroStart}
      onOutroEnd={onDrawerOutroEnd}
      onWidthChange={(w) => {
        schedulePanelWidthPx = w;
      }}
      onWidthCommit={(w) => {
        schedulePanelWidthPx = setSchedulePanelWidthPx(w);
      }}
    >
      <SidebarSchedulePanel onClose={() => closeSchedule()} />
    </UiSidePanel>
  {/if}

  {#if notificationsActive}
    <UiSidePanel
      side="left"
      wrapClass="schedule-panel-wrap--notifications"
      widthPx={schedulePanelWidthPx}
      ariaLabel="Уведомления"
      resizeLabel="Ширина уведомлений"
      {motion}
      onOutroStart={onDrawerOutroStart}
      onOutroEnd={onDrawerOutroEnd}
      onWidthChange={(w) => {
        schedulePanelWidthPx = w;
      }}
      onWidthCommit={(w) => {
        schedulePanelWidthPx = setSchedulePanelWidthPx(w);
      }}
    >
      <NotificationsModal drawer onClose={() => closeNotifications()} />
    </UiSidePanel>
  {/if}

  {#if profileActive && panelUserId}
    <UiSidePanel
      side="left"
      wrapClass="schedule-panel-wrap--profile"
      shellClass="schedule-panel-shell--profile"
      widthPx={profilePanelWidthPx}
      ariaLabel="Профиль"
      resizeLabel="Ширина профиля"
      {motion}
      onOutroStart={onDrawerOutroStart}
      onOutroEnd={onDrawerOutroEnd}
      onWidthChange={(w) => {
        profilePanelWidthPx = w;
      }}
      onWidthCommit={(w) => {
        profilePanelWidthPx = setProfilePanelWidthPx(w);
      }}
    >
      <SidebarProfilePanel userId={panelUserId} onClose={() => closeProfile()} />
    </UiSidePanel>
  {/if}

  {#if settingsActive}
    <UiSidePanel
      side="left"
      wrapClass="schedule-panel-wrap--profile"
      shellClass="schedule-panel-shell--profile"
      widthPx={settingsPanelWidthPx}
      ariaLabel="Настройки"
      resizeLabel="Ширина настроек"
      {motion}
      onOutroStart={onDrawerOutroStart}
      onOutroEnd={onDrawerOutroEnd}
      onWidthChange={(w) => {
        settingsPanelWidthPx = w;
      }}
      onWidthCommit={(w) => {
        settingsPanelWidthPx = setSettingsPanelWidthPx(w);
      }}
    >
      <SettingsModal onClose={() => closeSettings()} />
    </UiSidePanel>
  {/if}

  {#if commentsVisible && commentsTarget}
    <UiSidePanel
      side="right"
      open={commentsActive}
      wrapClass="schedule-panel-wrap--comments"
      shellClass="schedule-panel-shell--comments"
      widthPx={commentsPanelWidthPx}
      ariaLabel="Комментарии"
      resizeLabel="Ширина комментариев"
      onWidthChange={(w) => {
        commentsPanelWidthPx = w;
      }}
      onWidthCommit={(w) => {
        commentsPanelWidthPx = setCommentsPanelWidthPx(w);
      }}
    >
      {#key `${commentsTarget.kind}-${commentsTarget.id}-${commentsTarget.replyId ?? 0}`}
        <CommentsPanel target={commentsTarget} />
      {/key}
    </UiSidePanel>
  {/if}

  {#if watchVisible && $watchModalReleaseId > 0}
    <UiSidePanel
      side="right"
      open={watchActive}
      wrapClass="schedule-panel-wrap--comments"
      shellClass="schedule-panel-shell--comments"
      widthPx={watchPanelWidthPx}
      minWidthPx={SIDEBAR_PANEL_WIDTH_MIN_PX}
      maxWidthPx={WATCH_PANEL_WIDTH_MAX_PX}
      ariaLabel="Смотреть"
      resizeLabel="Ширина панели просмотра"
      onWidthChange={(w) => {
        watchPanelWidthPx = w;
      }}
      onWidthCommit={(w) => {
        watchPanelWidthPx = setWatchPanelWidthPx(w);
      }}
    >
      {#key $watchModalReleaseId}
        <WatchModal
          drawer
          releaseId={$watchModalReleaseId}
          releaseTitle={$watchModalReleaseTitle}
          onClose={closeWatchModal}
        />
      {/key}
    </UiSidePanel>
  {/if}

  <MobileAccountDrawer
    open={mobileMenuOpen && mobileLayout}
    onClose={() => { mobileMenuOpen = false; }}
    onSchedule={() => {
      if (notificationsActive) closeNotifications();
      toggleSchedule();
    }}
    onNotifications={() => {
      if (!requireAuth()) return;
      toggleNotificationsModal();
    }}
    onProfile={onProfileClick}
    onSettings={() => openSettingsModal()}
  />

  <MediaLightbox />
</div>
