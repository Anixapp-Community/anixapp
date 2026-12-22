<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { cubicInOut, cubicOut } from 'svelte/easing';
  import type { TransitionConfig } from 'svelte/transition';
  import { resolveCdnAssetUrl, toCdnProxyUrl, fetchCdnJson } from '../utils/posterUrl';
  import { isLottieBadgeUrl } from '../views/Profile/_utils';
  import { badgeNameByUrl, rememberBadgeName } from '../utils/badge';
  import { loadUserBadges, getCachedBadges, type AppBadge } from '../services/badges-api';
  import { resolveAnixbackUploadUrl } from '../services/anixback-endpoint';
  import { applyAccountSessionChange, isAuthenticated, openLoginPrompt, requireAuth } from '../stores/auth';
  import { notificationUnreadCount } from '../stores/notifications';
  import { isTeamMember } from '../stores/admin';
  import { openProfilePanel, profilePanelPendingEditScreen } from '../stores/profile-panel';
  import { openSupportModal, supportModalUnseen } from '../stores/support-promo';
  import { showToast } from '../stores/toast';
  import { requestOpenExternal } from '../utils/external-link';
  import { isMac } from '../utils/platform';
  import { checkForBetaUpdate, checkForUpdate, getUpdateChannel, type UpdateInfo } from '../services/update-checker';
  import {
    platformPreview,
    testUpdateState,
    toTestUpdateInfo,
    simulateTestUpdateDownload,
    setTestUpdatePhase,
  } from '../stores/admin-helper';
  import type { AppUpdateProgress } from '../types/electron';
  import AccountBanBadge from './AccountBanBadge.svelte';
  import BadgeTip from './BadgeTip.svelte';
  import UiV2Tooltip from './uikit-v2/UiV2Tooltip.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './uikit-v2/UiV2PopupMenu.svelte';
  import { getSidebarPopoverX } from '../utils/sidebar-popover';
  import {
    shellIconBell,
    shellIconCalendar,
    shellIconDiamond,
    shellIconDiscord,
    shellIconDownload,
    shellIconEdit,
    shellIconPlus,
    shellIconSettings,
    shellIconShield,
    shellIconSwitch,
    shellIconTelegram,
    shellIconTv,
    shellIconUser,
  } from './shell-icons';
  import { iconVerifiedSeal } from './icons';

  const hasWindowApi = typeof (window as any).electron?.window !== 'undefined';

  interface Props {
    scheduleOpen?: boolean;
    notificationsOpen?: boolean;
    settingsOpen?: boolean;
    hiddenBottomIds?: ReadonlySet<string>;
    mobileDock?: boolean;
    onSchedule?: () => void;
    onNotifications?: () => void;
    onProfile?: (event: MouseEvent) => void;
    onSettings?: () => void;
    onAdmin?: () => void;
  }

  let {
    scheduleOpen = false,
    notificationsOpen = false,
    settingsOpen = false,
    hiddenBottomIds = new Set<string>(),
    mobileDock = false,
    onSchedule,
    onNotifications,
    onProfile,
    onSettings,
    onAdmin,
  }: Props = $props();

  let reducedMotion = $state(false);

  function slotReveal(
    node: HTMLElement,
    params: { duration?: number; easing?: (t: number) => number } = {},
  ): TransitionConfig {
    const duration = params.duration ?? 220;
    const easing = params.easing ?? cubicOut;
    const height = node.getBoundingClientRect().height;
    return {
      duration,
      easing,
      css: (t, u) => {
        const opacity = Math.min(1, t * 1.25);
        const transform = `translate3d(${(-8 * u).toFixed(2)}px, 0, 0) scale(${(0.82 + 0.18 * t).toFixed(3)})`;
        return (
          `overflow: hidden;` +
          `height: ${(height * t).toFixed(2)}px;` +
          `opacity: ${opacity.toFixed(3)};` +
          `transform: ${transform};`
        );
      },
    };
  }

  const showDiscord = $derived(!hiddenBottomIds.has('discord'));
  const showTelegram = $derived(!hiddenBottomIds.has('telegram'));
  const showSupport = $derived(!hiddenBottomIds.has('support'));
  const showSchedule = $derived(!hiddenBottomIds.has('schedule'));
  const showNotifications = $derived(!hiddenBottomIds.has('notifications'));
  const showSocialDivider = $derived(
    (showDiscord || showTelegram || showSupport) && (showSchedule || showNotifications),
  );

  type SavedAccount = { id: number; login: string; active: boolean };

  let profileId = $state<number>(0);
  let avatarUrl = $state<string | null>(null);
  let profileLogin = $state<string>('');
  let statusText = $state<string>('');
  let coverUrl = $state<string | null>(null);
  let roleColor = $state<string | null>(null);
  let isVerified = $state<boolean>(false);
  let badge = $state<{ image_url?: string; name?: string } | null>(null);
  let appBadges = $state<AppBadge[]>([]);
  let badgeLottieEl = $state<HTMLElement | undefined>();
  let badgeAnim: { destroy?: () => void } | null = null;
  let loadedDetailsForId = 0;

  let savedAccounts = $state<SavedAccount[]>([]);
  let accountsBusy = $state(false);

  let menuOpen = $state(false);
  let avatarBtnEl = $state<HTMLButtonElement | null>(null);
  let menuAnchor = $state<{ x: number; y: number }>({ x: 0, y: 0 });

  let updateInfo: UpdateInfo | null = $state(null);
  let updateDownloading = $state(false);
  let updatePct = $state(0);
  let updateState: 'idle' | 'downloading' | 'ready' | 'error' | 'installing' | 'install-error' = $state('idle');
  let installType: string | null = $state(null);

  const isTestUpdateActive = $derived($testUpdateState.phase !== 'off');
  const effectiveUpdateInfo = $derived<UpdateInfo | null>(
    isTestUpdateActive ? toTestUpdateInfo($testUpdateState) : updateInfo,
  );
  const effectiveUpdateState = $derived<'idle' | 'downloading' | 'ready' | 'error' | 'installing' | 'install-error'>(
    isTestUpdateActive
      ? ($testUpdateState.phase === 'available' ? 'idle' : ($testUpdateState.phase as 'downloading' | 'ready' | 'error' | 'installing'))
      : updateState,
  );
  const effectiveUpdatePct = $derived(isTestUpdateActive ? $testUpdateState.percent : updatePct);
  const effectiveIsMac = $derived($platformPreview === 'mac' || ($platformPreview === 'auto' && isMac));

  function installLabel(): string {
    if (installType === 'appimage') return 'Установить и перезапустить';
    if (installType === 'pacman')   return 'Установить (Arch)';
    if (installType === 'flatpak')  return 'Обновить (Flatpak)';
    return 'Установить обновление';
  }

  function installTooltip(): string {
    if (installType === 'appimage') return 'Файл скачан — приложение заменится и перезапустится';
    if (installType === 'pacman')   return 'Откроется окно pkexec (ввод пароля root)';
    if (installType === 'flatpak')  return 'Запустится flatpak update';
    if (effectiveIsMac) return 'Откроется образ .dmg — перетащите AnixApp в «Программы»';
    return 'Откроется установщик пакета';
  }

  async function loadUpdateInfo() {
    const currentVersion =
      (await window.electron?.getVersions?.().then((v: any) => v?.app).catch(() => undefined))
      ?? (await window.electron?.getAppVersion?.().catch(() => undefined));
    if (!currentVersion) return;
    const info = getUpdateChannel() === 'beta'
      ? await checkForBetaUpdate(String(currentVersion)).catch(() => null)
      : await checkForUpdate(String(currentVersion)).catch(() => null);
    if (info) updateInfo = info;
  }

  function handleStartUpdate() {
    if (isTestUpdateActive) {
      if ($testUpdateState.phase === 'ready') {
        setTestUpdatePhase('installing', 100);
        showToast('Тестовая установка обновления…', 'info');
        window.setTimeout(() => {
          if ($testUpdateState.phase === 'installing') {
            setTestUpdatePhase('ready', 100);
            showToast('Тестовое обновление готово (реальный установщик не запускался)', 'success');
          }
        }, 1600);
        return;
      }
      if ($testUpdateState.phase === 'available' || $testUpdateState.phase === 'error') {
        simulateTestUpdateDownload();
      }
      return;
    }
    if (updateState === 'ready') {
      (window.electron as any)?.installUpdate?.();
      return;
    }
    if (updateDownloading || !updateInfo) return;
    updateDownloading = true;
    updateState = 'downloading';
    updatePct = 0;
    (window.electron as any)?.startUpdateDownload?.(
      updateInfo.downloadUrl
        ? {
            version: updateInfo.version,
            downloadUrl: updateInfo.downloadUrl,
            fileName: updateInfo.fileName ?? undefined,
          }
        : undefined,
    ).catch(() => {
      updateDownloading = false;
      updateState = 'error';
    });
  }

  const hasUnread = $derived($notificationUnreadCount > 0);
  const canSwitchAccounts = $derived(typeof window !== 'undefined' && !!window.anixApi?.auth?.listAccounts);

  const bannerStyle = $derived.by(() => {
    if (coverUrl) return `background-image:url('${toCdnProxyUrl(coverUrl)}')`;
    if (roleColor) return `background:linear-gradient(145deg, ${roleColor} 0%, rgba(20, 20, 22, 0.9) 85%)`;
    return '';
  });

  const menuItems = $derived.by<UiV2PopupMenuItem[]>(() => {
    const list: UiV2PopupMenuItem[] = [];
    if ($isAuthenticated) {
      list.push({
        id: 'edit-profile',
        label: 'Редактировать профиль',
        icon: shellIconEdit(19),
      });
      if (canSwitchAccounts) {
        const accountChildren: UiV2PopupMenuItem[] = savedAccounts.map((acc) => ({
          id: `acc:${acc.id}`,
          label: acc.login,
          type: 'radio',
          checked: acc.active,
          disabled: accountsBusy,
        }));
        accountChildren.push({
          id: 'add-account',
          label: 'Добавить аккаунт',
          icon: shellIconPlus(19),
          dividerBefore: accountChildren.length > 0,
        });
        list.push({
          id: 'switch-account',
          label: 'Смена аккаунта',
          icon: shellIconSwitch(19),
          children: accountChildren,
        });
      }
    }

    list.push({
      id: 'settings',
      label: 'Настройки',
      icon: shellIconSettings(19),
      checked: settingsOpen,
      dividerBefore: list.length > 0,
    });

    if ($isTeamMember) {
      list.push({
        id: 'admin',
        label: 'Команда',
        icon: shellIconShield(19),
      });
    }

    // Скрытые из-за нехватки высоты нижние кнопки переносятся сюда
    const overflowItems: UiV2PopupMenuItem[] = [];
    if (!showNotifications) {
      overflowItems.push({
        id: 'overflow-notifications',
        label: 'Уведомления',
        icon: shellIconBell(19, notificationsOpen),
        checked: notificationsOpen,
        badgeText: hasUnread ? 'новое' : undefined,
      });
    }
    if (!showSchedule) {
      overflowItems.push({
        id: 'overflow-schedule',
        label: 'Расписание',
        icon: shellIconCalendar(19),
        checked: scheduleOpen,
      });
    }
    if (!showSupport) {
      overflowItems.push({
        id: 'overflow-support',
        label: 'Поддержать AnixApp',
        icon: shellIconDiamond(19),
      });
    }
    if (!showTelegram) {
      overflowItems.push({
        id: 'overflow-telegram',
        label: 'Telegram',
        icon: shellIconTelegram(19),
      });
    }
    if (!showDiscord) {
      overflowItems.push({
        id: 'overflow-discord',
        label: 'Discord',
        icon: shellIconDiscord(19),
      });
    }
    if (overflowItems.length > 0) {
      overflowItems[0].dividerBefore = list.length > 0;
      list.push(...overflowItems);
    }

    return list;
  });

  function syncProfileBase() {
    const p = (window as unknown as {
      __anixProfile?: { id?: number; login?: string; avatar?: string | null };
    }).__anixProfile;
    const nextId = Number(p?.id ?? 0);
    if (nextId !== profileId) {
      loadedDetailsForId = 0;
      coverUrl = null;
      statusText = '';
      roleColor = null;
      isVerified = false;
      badge = null;
      appBadges = nextId > 0 ? (getCachedBadges(nextId) ?? []) : [];
    }
    profileId = nextId;
    avatarUrl = p?.avatar ? resolveCdnAssetUrl(p.avatar) : null;
    profileLogin = p?.login?.trim() || '';
  }

  function destroyBadgeAnim() {
    if (badgeAnim?.destroy) badgeAnim.destroy();
    badgeAnim = null;
  }

  async function loadBadgeLottie(url: string, target: HTMLElement) {
    try {
      const json = await fetchCdnJson(url);
      if (!json || typeof json !== 'object') return;
      const mod: { default?: unknown } = await import('lottie-web/build/player/lottie_light');
      const lottie = (mod?.default ?? mod) as { loadAnimation?: (opts: object) => { destroy?: () => void } };
      if (!lottie?.loadAnimation) return;
      destroyBadgeAnim();
      badgeAnim = lottie.loadAnimation({
        container: target,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData: json,
        rendererSettings: { preserveAspectRatio: 'xMidYMid meet' },
      });
    } catch {
      /* ignore */
    }
  }

  $effect(() => {
    const url = badge?.image_url;
    if (menuOpen && badgeLottieEl && url && isLottieBadgeUrl(url)) {
      void loadBadgeLottie(url, badgeLottieEl);
    } else if (!menuOpen) {
      destroyBadgeAnim();
    }
  });

  async function loadRichProfileData(force = false) {
    syncProfileBase();
    if (!$isAuthenticated || !(profileId > 0)) return;
    const id = profileId;
    if (!force && loadedDetailsForId === id) return;
    loadedDetailsForId = id;

    const cached = getCachedBadges(id);
    if (cached) appBadges = cached;

    void (async () => {
      try {
        const res = await window.anixApi?.profile?.info?.(id);
        if (profileId !== id) return;
        const p = (res as { profile?: Record<string, unknown> } | undefined)?.profile ?? null;
        if (!p) return;
        if (typeof p.login === 'string' && p.login.trim()) profileLogin = p.login.trim();
        if (typeof p.avatar === 'string' && p.avatar) avatarUrl = resolveCdnAssetUrl(p.avatar);
        statusText = typeof p.status === 'string' ? p.status.trim() : '';
        isVerified = Boolean(p.is_verified);
        const b = (p.badge as { image_url?: string; name?: string } | null) ?? null;
        if (b?.image_url && b.name) rememberBadgeName(b.image_url, b.name);
        badge = b;
        const roles = Array.isArray(p.roles) ? (p.roles as { color?: string }[]) : [];
        roleColor = roles[0]?.color ?? null;
      } catch {
        /* ignore */
      }
    })();

    void (async () => {
      try {
        const ch = window.anixApi?.channel?.getBlog
          ? await window.anixApi.channel.getBlog(id)
          : await window.anixApi?.channel?.info?.(id);
        if (profileId !== id) return;
        const channel = (ch as { channel?: Record<string, unknown> } | undefined)?.channel
          ?? (ch as { blogInfo?: { channel?: Record<string, unknown> } } | undefined)?.blogInfo?.channel
          ?? null;
        coverUrl = channel?.cover ? String(channel.cover) : null;
      } catch {
        /* ignore */
      }
    })();

    void (async () => {
      try {
        const list = await loadUserBadges(id);
        if (profileId !== id) return;
        appBadges = list;
      } catch {
        /* ignore */
      }
    })();
  }

  async function loadSavedAccounts() {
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

  function toggleMenu(e: MouseEvent) {
    e.stopPropagation();
    if (menuOpen) {
      menuOpen = false;
      return;
    }
    syncProfileBase();
    if (avatarBtnEl) {
      const r = avatarBtnEl.getBoundingClientRect();
      menuAnchor = { x: getSidebarPopoverX(avatarBtnEl), y: r.bottom };
    }
    menuOpen = true;
    void loadRichProfileData();
    void loadSavedAccounts();
  }

  async function handleSwitchAccount(id: number) {
    if (accountsBusy) return;
    if (savedAccounts.find((a) => a.id === id)?.active) {
      menuOpen = false;
      return;
    }
    accountsBusy = true;
    try {
      const res = await window.anixApi?.auth?.switchAccount?.(id);
      if (!res?.success) throw new Error('switch failed');
      menuOpen = false;
      if (!res.alreadyActive) {
        loadedDetailsForId = 0;
        await applyAccountSessionChange();
      }
    } catch {
      showToast('Не удалось переключить аккаунт', 'err');
    } finally {
      accountsBusy = false;
    }
  }

  function handleMenuSelect(id: string) {
    if (id === 'edit-profile') {
      if (!requireAuth()) return;
      profilePanelPendingEditScreen.set('menu');
      openProfilePanel();
      return;
    }
    if (id === 'add-account') {
      openLoginPrompt();
      return;
    }
    if (id === 'settings') {
      onSettings?.();
      return;
    }
    if (id === 'admin') {
      onAdmin?.();
      return;
    }
    if (id === 'overflow-notifications') {
      onNotifications?.();
      return;
    }
    if (id === 'overflow-schedule') {
      onSchedule?.();
      return;
    }
    if (id === 'overflow-support') {
      openSupportModal();
      return;
    }
    if (id === 'overflow-telegram') {
      requestOpenExternal('https://t.me/anixapp');
      return;
    }
    if (id === 'overflow-discord') {
      requestOpenExternal('https://discord.gg/qdFMFxzU9A');
      return;
    }
    if (id.startsWith('acc:')) {
      const accId = Number(id.slice(4));
      if (accId > 0) void handleSwitchAccount(accId);
    }
  }

  onMount(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => { reducedMotion = mq.matches; };
    syncMotion();
    mq.addEventListener('change', syncMotion);

    syncProfileBase();
    const onProfileUpdated = () => {
      loadedDetailsForId = 0;
      syncProfileBase();
      if (menuOpen) void loadRichProfileData(true);
    };
    window.addEventListener('anix:profileUpdated', onProfileUpdated);

    const unsubAuth = isAuthenticated.subscribe((ok) => {
      if (!ok) {
        profileId = 0;
        loadedDetailsForId = 0;
        avatarUrl = null;
        profileLogin = '';
        statusText = '';
        coverUrl = null;
        roleColor = null;
        isVerified = false;
        badge = null;
        appBadges = [];
        savedAccounts = [];
      } else {
        syncProfileBase();
      }
    });

    window.electron?.getLinuxInstallType?.().then((t) => {
      if (t) installType = t;
    }).catch(() => {});
    void loadUpdateInfo();

    const onUpdateProgress = (ev: Event) => {
      const data = (ev as CustomEvent<AppUpdateProgress>).detail;
      if (data.installType && !installType) installType = data.installType;
      if (data.state === 'downloading') {
        updatePct = data.total > 0 ? Math.round((data.received / data.total) * 100) : data.percent || 0;
        updateState = 'downloading';
      } else if (data.state === 'ready') {
        updateState = 'ready';
        updatePct = 100;
      } else if (data.state === 'error') {
        updateState = 'error';
        updateDownloading = false;
      } else if (data.state === 'installing') {
        updateState = 'installing';
      } else if (data.state === 'install-error') {
        updateState = 'ready';
        updateDownloading = false;
      }
    };
    window.addEventListener('app-update-progress', onUpdateProgress);

    return () => {
      mq.removeEventListener('change', syncMotion);
      window.removeEventListener('anix:profileUpdated', onProfileUpdated);
      window.removeEventListener('app-update-progress', onUpdateProgress);
      unsubAuth();
    };
  });

  onDestroy(() => {
    destroyBadgeAnim();
  });
</script>

<div class="sidebar__bottom">
  <!-- Соцсети и поддержка на левой панели -->
  {#if showDiscord}
    <div
      class="sidebar__slot"
      in:slotReveal={{ duration: reducedMotion ? 0 : 220, easing: cubicOut }}
      out:slotReveal={{ duration: reducedMotion ? 0 : 200, easing: cubicInOut }}
    >
      <UiV2Tooltip text="Discord" placement="right" class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link sidebar__link--social sidebar__link--discord"
          aria-label="Discord"
          onclick={(e) => {
            requestOpenExternal('https://discord.gg/qdFMFxzU9A');
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          {@html shellIconDiscord(22)}
        </button>
      </UiV2Tooltip>
    </div>
  {/if}

  {#if showTelegram}
    <div
      class="sidebar__slot"
      in:slotReveal={{ duration: reducedMotion ? 0 : 220, easing: cubicOut }}
      out:slotReveal={{ duration: reducedMotion ? 0 : 200, easing: cubicInOut }}
    >
      <UiV2Tooltip text="Telegram" placement="right" class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link sidebar__link--social sidebar__link--telegram"
          aria-label="Telegram"
          onclick={(e) => {
            requestOpenExternal('https://t.me/anixapp');
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          {@html shellIconTelegram(22)}
        </button>
      </UiV2Tooltip>
    </div>
  {/if}

  {#if showSupport}
    <div
      class="sidebar__slot"
      in:slotReveal={{ duration: reducedMotion ? 0 : 220, easing: cubicOut }}
      out:slotReveal={{ duration: reducedMotion ? 0 : 200, easing: cubicInOut }}
    >
      <UiV2Tooltip text="Поддержать AnixApp" placement="right" class="sidebar__tooltip">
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
          {@html shellIconDiamond(22)}
        </button>
      </UiV2Tooltip>
    </div>
  {/if}

  {#if showSocialDivider}
    <div
      class="uiv2-sidenav__divider"
      aria-hidden="true"
      in:slotReveal={{ duration: reducedMotion ? 0 : 180, easing: cubicOut }}
      out:slotReveal={{ duration: reducedMotion ? 0 : 160, easing: cubicInOut }}
    ></div>
  {/if}

  {#if showSchedule}
    <div
      class="sidebar__slot"
      in:slotReveal={{ duration: reducedMotion ? 0 : 220, easing: cubicOut }}
      out:slotReveal={{ duration: reducedMotion ? 0 : 200, easing: cubicInOut }}
    >
      <UiV2Tooltip text="Расписание" placement="right" class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link"
          class:sidebar__link--active={scheduleOpen}
          id="titlebar-schedule"
          aria-label="Расписание"
          aria-expanded={scheduleOpen}
          onclick={(e) => {
            onSchedule?.();
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          {@html shellIconCalendar(22)}
        </button>
      </UiV2Tooltip>
    </div>
  {/if}

  {#if showNotifications}
    <div
      class="sidebar__slot"
      in:slotReveal={{ duration: reducedMotion ? 0 : 220, easing: cubicOut }}
      out:slotReveal={{ duration: reducedMotion ? 0 : 200, easing: cubicInOut }}
    >
      <UiV2Tooltip text={hasUnread ? 'Уведомления (есть новые)' : 'Уведомления'} placement="right" class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link sidebar__link--notif"
          class:sidebar__link--active={notificationsOpen}
          id="titlebar-notifications"
          aria-label={hasUnread ? 'Уведомления (есть новые)' : 'Уведомления'}
          aria-expanded={notificationsOpen}
          onclick={(e) => {
            onNotifications?.();
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          {@html shellIconBell(22, notificationsOpen)}
          {#if hasUnread}
            <span class="sidebar__notif-dot" aria-hidden="true"></span>
          {/if}
        </button>
      </UiV2Tooltip>
    </div>
  {/if}

  <UiV2Tooltip text={profileLogin || 'Профиль и меню'} placement={mobileDock ? 'top' : 'right'} disabled={menuOpen || mobileDock} class="sidebar__tooltip">
    <button
      bind:this={avatarBtnEl}
      type="button"
      class="sidebar__avatar-btn"
      class:sidebar__avatar-btn--active={menuOpen || settingsOpen || (!showSchedule && scheduleOpen) || (!showNotifications && notificationsOpen)}
      id="titlebar-profile"
      aria-label="Меню профиля и настроек"
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      onclick={toggleMenu}
    >
      <span
        class="sidebar__avatar {avatarUrl ? 'sidebar__avatar--image' : 'sidebar__avatar--placeholder'}"
        style={avatarUrl ? `background-image:url(${avatarUrl})` : ''}
      >
        {#if !avatarUrl}{@html shellIconUser(18)}{/if}
        <AccountBanBadge size={13} />
      </span>
      {#if !showNotifications && hasUnread}
        <span class="sidebar__notif-dot" aria-hidden="true"></span>
      {/if}
    </button>
  </UiV2Tooltip>

  {#if effectiveUpdateInfo}
    {#if effectiveUpdateState === 'downloading'}
      <UiV2Tooltip text="Загрузка обновления {effectiveUpdatePct}%" placement="right" class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link sidebar__link--update sidebar__link--update-downloading"
          aria-label="Загрузка обновления {effectiveUpdatePct}%"
        >
          <span class="sidebar__update-fill" style="height:{effectiveUpdatePct}%"></span>
          <span class="sidebar__update-pct">{effectiveUpdatePct}%</span>
        </button>
      </UiV2Tooltip>
    {:else if effectiveUpdateState === 'installing'}
      <UiV2Tooltip text="Установка обновления… Введите пароль в диалоге авторизации" placement="right" class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link sidebar__link--update sidebar__link--update-installing"
          aria-label="Установка обновления…"
        >
          <span class="sidebar__update-fill sidebar__update-fill--pulse" style="height:100%"></span>
          {@html shellIconDownload(22)}
        </button>
      </UiV2Tooltip>
    {:else if effectiveUpdateState === 'ready'}
      <UiV2Tooltip text={`${installLabel()} — ${installTooltip()}`} placement="right" class="sidebar__tooltip">
        <button
          type="button"
          class="sidebar__link sidebar__link--update sidebar__link--update-ready"
          aria-label={installLabel()}
          onclick={(e) => {
            handleStartUpdate();
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          {@html shellIconDownload(22)}
        </button>
      </UiV2Tooltip>
    {:else}
      <UiV2Tooltip
        text={effectiveUpdateState === 'error'
          ? 'Ошибка загрузки. Нажмите для повтора'
          : `Доступна версия ${effectiveUpdateInfo.version}. Нажмите для загрузки.`}
        placement="right"
        class="sidebar__tooltip"
      >
        <button
          type="button"
          class="sidebar__link sidebar__link--update"
          id="titlebar-update"
          aria-label="Доступно обновление"
          onclick={(e) => {
            handleStartUpdate();
            (e.currentTarget as HTMLElement).blur();
          }}
        >
          {@html shellIconDownload(22)}
          <span class="sidebar__notif-dot" aria-hidden="true"></span>
        </button>
      </UiV2Tooltip>
    {/if}
  {/if}
</div>

{#snippet accountCardHeader()}
  <div class="uiv2-sidenav__account-card">
    <div
      class="uiv2-sidenav__account-banner"
      class:uiv2-sidenav__account-banner--has-img={Boolean(coverUrl)}
      style={bannerStyle}
    ></div>
    <button
      type="button"
      class="uiv2-sidenav__account-card-body"
      role="menuitem"
      onclick={(e) => {
        menuOpen = false;
        onProfile?.(e);
      }}
    >
      <span
        class="uiv2-sidenav__account-avatar-lg {avatarUrl ? 'uiv2-sidenav__account-avatar-lg--image' : ''}"
        style={avatarUrl ? `background-image:url(${avatarUrl})` : ''}
      >
        {#if !avatarUrl}{@html shellIconUser(22)}{/if}
        {#if $isAuthenticated}
          <span class="uiv2-sidenav__account-online" aria-hidden="true"></span>
        {/if}
      </span>

      <div class="uiv2-sidenav__account-identity">
        <div class="uiv2-sidenav__account-name-row">
          <span class="uiv2-sidenav__account-name">{profileLogin || ($isAuthenticated ? 'Профиль' : 'Гость')}</span>
          {#if badge?.image_url}
            {@const badgeTitle = badge.name || badgeNameByUrl(badge.image_url) || 'Значок Anixart'}
            <BadgeTip name={badgeTitle} url={badge.image_url}>
              <span class="uiv2-sidenav__account-badge" aria-label={badgeTitle}>
                {#if isLottieBadgeUrl(badge.image_url)}
                  <span class="uiv2-sidenav__account-badge-lottie" bind:this={badgeLottieEl}></span>
                {:else}
                  <img
                    class="uiv2-sidenav__account-badge-img"
                    src={toCdnProxyUrl(badge.image_url)}
                    alt={badgeTitle}
                  />
                {/if}
              </span>
            </BadgeTip>
          {/if}
          {#if isVerified}
            <span class="uiv2-sidenav__account-verified" title="Подтверждён" aria-label="Подтверждён">{@html iconVerifiedSeal(16)}</span>
          {/if}
          {#each appBadges as ab (ab.slug)}
            {#if ab.status !== 'pending'}
              <BadgeTip name={ab.name} imageSrc={resolveAnixbackUploadUrl(ab.image_url)}>
                <img
                  class="uiv2-sidenav__account-badge-img"
                  src={resolveAnixbackUploadUrl(ab.image_url)}
                  alt={ab.name}
                  loading="lazy"
                />
              </BadgeTip>
            {/if}
          {/each}
        </div>
        <span class="uiv2-sidenav__account-sub">
          {statusText || ($isAuthenticated ? 'Открыть профиль' : 'Войти в аккаунт')}
        </span>
      </div>
    </button>
  </div>
{/snippet}

<UiV2PopupMenu
  open={menuOpen}
  x={menuAnchor.x}
  y={menuAnchor.y}
  placement="point"
  dropdown={mobileDock}
  anchor={avatarBtnEl}
  header={accountCardHeader}
  items={menuItems}
  onClose={() => { menuOpen = false; }}
  onSelect={(id) => handleMenuSelect(id)}
  onCheckedChange={(id) => handleMenuSelect(id)}
/>
