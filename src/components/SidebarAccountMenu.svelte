<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { resolveCdnAssetUrl, toCdnProxyUrl, fetchCdnJson } from '../utils/posterUrl';
  import { isLottieBadgeUrl } from '../views/Profile/_utils';
  import { badgeNameByUrl, rememberBadgeName } from '../utils/badge';
  import { fetchMyBadges, getCachedBadges, cacheBadges, type AppBadge } from '../services/badges-api';
  import { resolveAnixbackUploadUrl } from '../services/anixback-endpoint';
  import { applyAccountSessionChange, isAuthenticated, openLoginPrompt, requireAuth } from '../stores/auth';
  import { notificationUnreadCount } from '../stores/notifications';
  import { isTeamMember } from '../stores/admin';
  import { openProfilePanel, profilePanelPendingEditScreen } from '../stores/profile-panel';
  import { openSupportModal, supportModalUnseen } from '../stores/support-promo';
  import { showToast } from '../stores/toast';
  import { requestOpenExternal } from '../utils/external-link';
  import { enterBigPicture } from '../platform/tv';
  import { isMac } from '../utils/platform';
  import { checkForUpdate, type UpdateInfo } from '../services/update-checker';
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
    shellIconDownload,
    shellIconEdit,
    shellIconPlus,
    shellIconSettings,
    shellIconShield,
    shellIconSwitch,
    shellIconTv,
    shellIconUser,
  } from './shell-icons';

  const hasWindowApi = typeof (window as any).electron?.window !== 'undefined';

  interface Props {
    scheduleOpen?: boolean;
    notificationsOpen?: boolean;
    settingsOpen?: boolean;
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
    onSchedule,
    onNotifications,
    onProfile,
    onSettings,
    onAdmin,
  }: Props = $props();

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
    const info = await checkForUpdate(String(currentVersion)).catch(() => null);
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
    (window.electron as any)?.startUpdateDownload?.().catch(() => {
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

    if (hasWindowApi) {
      list.push({
        id: 'big-picture',
        label: 'Большой экран',
        icon: shellIconTv(19),
        badgeText: 'beta',
      });
    }

    if ($isTeamMember) {
      list.push({
        id: 'admin',
        label: 'Команда',
        icon: shellIconShield(19),
      });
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
        const me = await fetchMyBadges();
        if (profileId !== id) return;
        const list = me?.badges ?? [];
        appBadges = list;
        cacheBadges(id, list);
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
    if (id === 'big-picture') {
      enterBigPicture();
      return;
    }
    if (id === 'admin') {
      onAdmin?.();
      return;
    }
    if (id.startsWith('acc:')) {
      const accId = Number(id.slice(4));
      if (accId > 0) void handleSwitchAccount(accId);
    }
  }

  onMount(() => {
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
      <svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
      </svg>
    </button>
  </UiV2Tooltip>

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
      <svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
      </svg>
    </button>
  </UiV2Tooltip>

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
      <svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M6 3.5h12l3.5 5.75L12 20.5 2.5 9.25z" />
        <path d="M2.5 9.25h19M9 3.5 7.5 9.25 12 20.5l4.5-11.25L15 3.5" />
      </svg>
    </button>
  </UiV2Tooltip>

  <div class="uiv2-sidenav__divider" aria-hidden="true"></div>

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
      {@html shellIconCalendar(20)}
    </button>
  </UiV2Tooltip>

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
      {@html shellIconBell(20)}
      {#if hasUnread}
        <span class="sidebar__notif-dot" aria-hidden="true"></span>
      {/if}
    </button>
  </UiV2Tooltip>

  <UiV2Tooltip text={profileLogin || 'Профиль и меню'} placement="right" disabled={menuOpen} class="sidebar__tooltip">
    <button
      bind:this={avatarBtnEl}
      type="button"
      class="sidebar__avatar-btn"
      class:sidebar__avatar-btn--active={menuOpen || settingsOpen}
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
          {@html shellIconDownload(18)}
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
          {@html shellIconDownload(19)}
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
          {@html shellIconDownload(20)}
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
            <span class="uiv2-sidenav__account-verified" title="Подтверждён">✓</span>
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
  anchor={avatarBtnEl}
  header={accountCardHeader}
  items={menuItems}
  onClose={() => { menuOpen = false; }}
  onSelect={(id) => handleMenuSelect(id)}
  onCheckedChange={(id) => handleMenuSelect(id)}
/>
