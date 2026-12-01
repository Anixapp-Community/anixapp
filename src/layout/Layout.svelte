<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import type { Snippet } from 'svelte';
  import { navigate, goBack, goForward, navigateSidebarTab } from '../stores/navigation';
  import { openAdminArea, restoreAdminSession, checkTeamMembership, isTeamMember } from '../stores/admin';
  import { toggleNotificationsModal, openNotificationsModal, openSettingsModal, settingsModalOpen, settingsBossFightLock } from '../stores/modals';
  import { isAuthenticated, requireAuth, openLoginPrompt, applyAccountSessionChange } from '../stores/auth';
  import { notificationUnreadCount } from '../stores/notifications';
  import { showToast } from '../stores/toast';
  import { ensureProfileId } from '../utils/profile';
  import { bindSearchHotkeys, openSearch } from '../search-controller';
  import { loadSelfProfileGlobal } from '../utils/profile';
  import { downloads } from '../stores/downloads';

  import TitleBar from '../components/TitleBar.svelte';
  import LobbyNowWatching from '../components/LobbyNowWatching.svelte';
  import SidebarSchedulePanel from '../components/SidebarSchedulePanel.svelte';
  import SidebarProfilePanel from '../components/SidebarProfilePanel.svelte';
  import CommentsPanel from '../components/CommentsPanel.svelte';
  import SettingsModal from '../components/SettingsModal.svelte';
  import SidebarPanelResizeHandle from '../components/SidebarPanelResizeHandle.svelte';
  import SidebarPins from '../components/SidebarPins.svelte';
  import SidebarNavigation, { type SidebarDrag } from '../components/SidebarNavigation.svelte';
  import SidebarNavRail from '../components/SidebarNavRail.svelte';
  import Page from '../components/Page.svelte';
  import UiV2Tooltip from '../components/uikit-v2/UiV2Tooltip.svelte';
  import { openSupportModal, supportModalUnseen } from '../stores/support-promo';
  import { watchSupportInbox } from '../stores/support-inbox';
  import UiV2MediaLightbox from '../components/uikit-v2/UiV2MediaLightbox.svelte';
  import { feedMediaLightbox } from '../utils/feed-media-lightbox';
  import { requestOpenExternal } from '../utils/external-link';
  import { initSidebarPins } from '../stores/sidebar-pins';
  import { initShellIconHover } from '../utils/shell-icon-hover';
  import {
    profilePanelOpen,
    profilePanelUserId,
    resetProfilePanelHistory,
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
    getSidebarNavChromeSide,
    getSidebarNavEntriesForSide,
    getSidebarPinsPlacement,
    type SidebarNavRailEntry,
  } from '../prefs';
  import { AGENT_ENABLED, SIDEBAR_NAV_ITEMS, type SidebarPinsPlacement } from '../constants/sidebar-nav';
  import { isMac } from '../utils/platform';

  interface Props {
    children?: Snippet;
    currentPath?: string;
    onConnectionRetry?: () => void | Promise<void>;
  }

  let { children, currentPath = '/', onConnectionRetry }: Props = $props();

  let leftNavEntries = $state<SidebarNavRailEntry[]>(getSidebarNavEntriesForSide('left'));
  let rightNavEntries = $state<SidebarNavRailEntry[]>(getSidebarNavEntriesForSide('right'));
  let pinsPlacement = $state<SidebarPinsPlacement>(getSidebarPinsPlacement());
  let navChromeSide = $state<'left' | 'right'>(getSidebarNavChromeSide());
  let draggingNavigation = $state<SidebarDrag | null>(null);
  const showLeftSidebar = $derived(leftNavEntries.length > 0 || pinsPlacement === 'left');
  const showRightSidebar = $derived(rightNavEntries.length > 0 || pinsPlacement === 'right');

  function syncSidebarNavPrefs() {
    leftNavEntries = getSidebarNavEntriesForSide('left');
    rightNavEntries = getSidebarNavEntriesForSide('right');
    navChromeSide = getSidebarNavChromeSide();
  }

  function syncPinsPlacement() {
    pinsPlacement = getSidebarPinsPlacement();
  }

  onMount(() => {
    const cleanupDl = downloads.init();
    const cleanupPins = initSidebarPins();
    const cleanupIconHover = initShellIconHover();
    syncSidebarNavPrefs();
    syncPinsPlacement();
    window.addEventListener('anix:sidebarNavPrefsChanged', syncSidebarNavPrefs);
    window.addEventListener('anix:sidebarPinsPrefsChanged', syncPinsPlacement);
    return () => {
      cleanupDl?.();
      cleanupPins();
      cleanupIconHover();
      window.removeEventListener('anix:sidebarNavPrefsChanged', syncSidebarNavPrefs);
      window.removeEventListener('anix:sidebarPinsPrefsChanged', syncPinsPlacement);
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
    if (immediate) {
      commentsVisible = false;
      return;
    }
    commentsCloseTimer = setTimeout(finishCommentsClose, SCHEDULE_ANIM_MS + 50);
  }

  function actuallyOpenSchedule() {
    if (scheduleVisible && scheduleActive) return;
    clearScheduleCloseTimer();
    scheduleVisible = true;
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

  function openSchedule() {
    openSettingsAfterProfileClose = false;
    openSettingsAfterScheduleClose = false;
    openProfileAfterSettingsClose = null;
    closeComments(true);
    if (settingsVisible) {
      openScheduleAfterSettingsClose = true;
      closeSettings(false);
      return;
    }
    if (profileVisible) {
      // Сначала анимация закрытия профиля, потом расписание
      openScheduleAfterProfileClose = true;
      openProfileAfterScheduleClose = null;
      closeProfile(false);
      return;
    }
    actuallyOpenSchedule();
  }

  function closeSchedule(immediate = false) {
    if (!scheduleVisible) return;
    scheduleActive = false;
    clearScheduleCloseTimer();
    if (immediate) {
      scheduleVisible = false;
      const pendingId = openProfileAfterScheduleClose;
      if (pendingId != null) {
        openProfileAfterScheduleClose = null;
        actuallyOpenProfile(pendingId);
      }
      return;
    }
    scheduleCloseTimer = setTimeout(finishScheduleClose, SCHEDULE_ANIM_MS + 50);
  }

  function actuallyOpenProfile(userId: number) {
    clearProfileCloseTimer();
    panelUserId = userId;
    profilePanelUserId.set(userId);
    profilePanelOpen.set(true);
    if (profileVisible && profileActive) return;
    profileVisible = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        profileActive = true;
      });
    });
  }

  function openProfile(userId: number) {
    openScheduleAfterProfileClose = false;
    openSettingsAfterProfileClose = false;
    openSettingsAfterScheduleClose = false;
    openScheduleAfterSettingsClose = false;
    closeComments(true);
    if (settingsVisible) {
      openProfileAfterSettingsClose = userId;
      closeSettings(false);
      return;
    }
    if (scheduleVisible) {
      // Сначала анимация закрытия расписания, потом профиль
      openProfileAfterScheduleClose = userId;
      closeSchedule(false);
      return;
    }
    actuallyOpenProfile(userId);
  }

  function closeProfile(immediate = false) {
    if (!profileVisible) {
      if (immediate) openScheduleAfterProfileClose = false;
      return;
    }
    profileActive = false;
    profilePanelOpen.set(false);
    clearProfileCloseTimer();
    if (immediate) {
      profileVisible = false;
      panelUserId = null;
      profilePanelUserId.set(null);
      resetProfilePanelHistory();
      if (openScheduleAfterProfileClose) {
        openScheduleAfterProfileClose = false;
        actuallyOpenSchedule();
      }
      return;
    }
    profileCloseTimer = setTimeout(finishProfileClose, SCHEDULE_ANIM_MS + 50);
  }

  function actuallyOpenSettings() {
    clearSettingsCloseTimer();
    settingsModalOpen.set(true);
    if (settingsVisible && settingsActive) return;
    settingsVisible = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        settingsActive = true;
      });
    });
  }

  function openSettings() {
    openScheduleAfterProfileClose = false;
    openProfileAfterScheduleClose = null;
    openScheduleAfterSettingsClose = false;
    openProfileAfterSettingsClose = null;
    closeComments(true);
    if (settingsVisible && settingsActive) return;
    if (profileVisible) {
      openSettingsAfterProfileClose = true;
      openSettingsAfterScheduleClose = false;
      closeProfile(false);
      return;
    }
    if (scheduleVisible) {
      openSettingsAfterScheduleClose = true;
      openSettingsAfterProfileClose = false;
      closeSchedule(false);
      return;
    }
    actuallyOpenSettings();
  }

  function closeSettings(immediate = false) {
    if ($settingsBossFightLock) return;
    if (!settingsVisible) return;
    if (!settingsActive && !immediate) return;
    settingsActive = false;
    settingsModalOpen.set(false);
    clearSettingsCloseTimer();
    if (immediate) {
      settingsVisible = false;
      const pendingSchedule = openScheduleAfterSettingsClose;
      const pendingProfile = openProfileAfterSettingsClose;
      openScheduleAfterSettingsClose = false;
      openProfileAfterSettingsClose = null;
      if (pendingSchedule) actuallyOpenSchedule();
      else if (pendingProfile != null) actuallyOpenProfile(pendingProfile);
      return;
    }
    settingsCloseTimer = setTimeout(finishSettingsClose, SCHEDULE_ANIM_MS + 50);
  }

  function toggleSchedule() {
    if (scheduleVisible && scheduleActive) closeSchedule();
    else openSchedule();
  }

  function onScheduleTransitionEnd(e: TransitionEvent) {
    if (e.target !== e.currentTarget) return;
    if (e.propertyName !== 'width') return;
    if (!scheduleActive) finishScheduleClose();
  }

  function onProfileTransitionEnd(e: TransitionEvent) {
    if (e.target !== e.currentTarget) return;
    if (e.propertyName !== 'width') return;
    if (!profileActive) finishProfileClose();
  }

  function onSettingsTransitionEnd(e: TransitionEvent) {
    if (e.target !== e.currentTarget) return;
    if (e.propertyName !== 'width') return;
    if (!settingsActive) finishSettingsClose();
  }

  const isChatPage = $derived(/^\/announcement\/[^/]+\/chat$/.test(currentPath ?? ''));
  const isFeedPage = $derived((currentPath ?? '') === '/feed');
  const isAgentPage = $derived(AGENT_ENABLED && (currentPath ?? '') === '/agent');
  const pageExtraClass = $derived(
    [isChatPage ? 'page--chat' : '', isFeedPage ? 'page--feed' : '', isAgentPage ? 'page--agent' : '']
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
      if (e.key === 'Escape' && scheduleVisible && scheduleActive) closeSchedule();
      if (e.key === 'Escape' && commentsVisible && commentsActive) closeCommentsPanel();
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
    const stopSupportInbox = watchSupportInbox();

    return () => {
      stopSupportInbox();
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

  async function onProfileClick(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!requireAuth()) return;
    const selfId = Number((window as { __anixProfile?: { id?: number } }).__anixProfile?.id ?? 0)
      || Number(await ensureProfileId() ?? 0);
    if (selfId) toggleProfilePanel(selfId);
  }
</script>

{#snippet sidebarChrome(side: 'left' | 'right')}
  {@const tipSide = side === 'right' ? 'left' : 'right'}
  <div class="sidebar__bottom">
    {#if $isTeamMember}
      <UiV2Tooltip text="Команда" placement={tipSide} class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link sidebar__link--social sidebar__link--admin"
          class:sidebar__link--active={currentPath.startsWith('/admin')}
          aria-label="Команда"
          onclick={(e) => {
            closeSchedule();
            openAdminArea();
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          <svg class="icon" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 21s7.5-3.75 7.5-9.5V5.25L12 2.75 4.5 5.25v6.25C4.5 17.25 12 21 12 21z"/>
          </svg>
        </button>
      </UiV2Tooltip>
    {/if}
    <UiV2Tooltip text="Discord" placement={tipSide} class="sidebar__tooltip">
      <button
        type="button"
        class="sidebar__link sidebar__link--social sidebar__link--discord"
        aria-label="Discord"
        onclick={(e) => {
          requestOpenExternal('https://discord.gg/qdFMFxzU9A');
          (e.currentTarget as HTMLElement).blur();
        }}
      >
        <svg class="icon" width="21" height="21" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
        </svg>
      </button>
    </UiV2Tooltip>
    <UiV2Tooltip text="Telegram" placement={tipSide} class="sidebar__tooltip">
      <button
        type="button"
        class="sidebar__link sidebar__link--social sidebar__link--telegram"
        aria-label="Telegram"
        onclick={(e) => {
          requestOpenExternal('https://t.me/anixapp');
          (e.currentTarget as HTMLElement).blur();
        }}
      >
        <svg class="icon" width="21" height="21" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
        </svg>
      </button>
    </UiV2Tooltip>
    <UiV2Tooltip text="Поддержать AnixApp" placement={tipSide} class="sidebar__tooltip">
      <button
        type="button"
        class="sidebar__link sidebar__link--social sidebar__link--support"
        class:sidebar__link--support-new={$supportModalUnseen}
        aria-label="Поддержать AnixApp"
        onclick={(e) => {
          openSupportModal();
          (e.currentTarget as HTMLElement).blur();
        }}
      >
        <svg class="icon" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M6 3.5h12l3.5 5.75L12 20.5 2.5 9.25z" />
          <path d="M2.5 9.25h19M9 3.5 7.5 9.25 12 20.5l4.5-11.25L15 3.5" />
        </svg>
      </button>
    </UiV2Tooltip>
  </div>
{/snippet}

<div class="layout">
  <TitleBar
    onSchedule={toggleSchedule}
    scheduleOpen={scheduleActive}
    onNotifications={() => {
      if (!requireAuth()) return;
      toggleNotificationsModal();
    }}
    onSettings={() => openSettingsModal()}
    settingsOpen={settingsActive}
    onProfile={onProfileClick}
    {onConnectionRetry}
  />

  <LobbyNowWatching />

  <div class="layout__body">
    {#if showLeftSidebar || draggingNavigation}
      <div class="sidebar-column">
        <SidebarNavigation side="left" bind:dragging={draggingNavigation}>
          <SidebarNavRail
            entries={leftNavEntries}
            {currentPath}
            side="left"
            showMoreMenu={navChromeSide === 'left'}
            onNavigate={closeSchedule}
          />
          {#if pinsPlacement === 'left'}
            <SidebarPins currentPath={currentPath} side="left" />
          {/if}
          {#if navChromeSide === 'left'}
            {@render sidebarChrome('left')}
          {/if}
        </SidebarNavigation>
      </div>
    {/if}

    <main class="layout__main">
      <div class="content-panel" class:content-panel--with-right={showRightSidebar}
        class:content-panel--without-left={!showLeftSidebar && !draggingNavigation}>
        <div class="content-panel__body">
          <Page scrollId="content" extraClass={pageExtraClass} noPadding={isFeedPage || isAgentPage}>
            {@render children?.()}
          </Page>
        </div>
      </div>
    </main>

    {#if showRightSidebar || draggingNavigation}
      <div class="sidebar-column sidebar-column--right">
        <SidebarNavigation side="right" bind:dragging={draggingNavigation}>
          <SidebarNavRail
            entries={rightNavEntries}
            {currentPath}
            side="right"
            showMoreMenu={navChromeSide === 'right'}
            onNavigate={closeSchedule}
          />
          {#if pinsPlacement === 'right'}
            <SidebarPins currentPath={currentPath} side="right" />
          {:else if navChromeSide !== 'right'}
            <div class="sidebar__spacer" aria-hidden="true"></div>
          {/if}
          {#if navChromeSide === 'right'}
            {@render sidebarChrome('right')}
          {/if}
        </SidebarNavigation>
      </div>
    {/if}
  </div>

  {#if scheduleVisible || (profileVisible && panelUserId) || settingsVisible || (commentsVisible && commentsTarget)}
    <button
      type="button"
      class="schedule-panel-backdrop"
      class:schedule-panel-backdrop--open={scheduleActive || profileActive || settingsActive || commentsActive}
      class:schedule-panel-backdrop--locked={$settingsBossFightLock && settingsActive}
      aria-label="Закрыть панель"
      onclick={() => {
        if ($settingsBossFightLock && settingsActive) return;
        if (scheduleActive) closeSchedule();
        else if (profileActive) closeProfile();
        else if (settingsActive) closeSettings();
        else if (commentsActive) closeCommentsPanel();
      }}
    ></button>
  {/if}

  {#if scheduleVisible}
    <aside
      class="schedule-panel-wrap"
      class:schedule-panel-wrap--open={scheduleActive}
      aria-label="Расписание"
      aria-hidden={!scheduleActive}
      ontransitionend={onScheduleTransitionEnd}
    >
      <div class="schedule-panel-shell" style={`width: ${schedulePanelWidthPx}px`}>
        <div class="schedule-panel-shell__body">
          <SidebarSchedulePanel onClose={() => closeSchedule()} />
        </div>
        <SidebarPanelResizeHandle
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
  {:else if profileVisible && panelUserId}
    <aside
      class="schedule-panel-wrap schedule-panel-wrap--profile"
      class:schedule-panel-wrap--open={profileActive}
      aria-label="Профиль"
      aria-hidden={!profileActive}
      ontransitionend={onProfileTransitionEnd}
    >
      <div class="schedule-panel-shell schedule-panel-shell--profile" style={`width: ${profilePanelWidthPx}px`}>
        <div class="schedule-panel-shell__body">
          <SidebarProfilePanel userId={panelUserId} onClose={() => closeProfile()} />
        </div>
        <SidebarPanelResizeHandle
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
  {:else if settingsVisible}
    <aside
      class="schedule-panel-wrap schedule-panel-wrap--profile"
      class:schedule-panel-wrap--open={settingsActive}
      aria-label="Настройки"
      aria-hidden={!settingsActive}
      ontransitionend={onSettingsTransitionEnd}
    >
      <div class="schedule-panel-shell schedule-panel-shell--profile" style={`width: ${settingsPanelWidthPx}px`}>
        <div class="schedule-panel-shell__body">
          <SettingsModal onClose={() => closeSettings()} />
        </div>
        <SidebarPanelResizeHandle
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
  {:else if commentsVisible && commentsTarget}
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

  <UiV2MediaLightbox />
</div>
