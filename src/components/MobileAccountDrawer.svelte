<script lang="ts">
  import { canDownloadTitles } from '../platform/downloads';
  import { onMount } from 'svelte';
  import UiDrawer from './uikit-v3/UiDrawer.svelte';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { isAuthenticated, openLoginPrompt, requireAuth, applyAccountSessionChange } from '../stores/auth';
  import { notificationUnreadCount } from '../stores/notifications';
  import { openProfilePanel, profilePanelPendingEditScreen } from '../stores/profile-panel';
  import { openSupportModal } from '../stores/support-promo';
  import { requestOpenExternal } from '../utils/external-link';
  import { navigateSidebarTab } from '../stores/navigation';
  import { showToast } from '../stores/toast';
  import AccountBanBadge from './AccountBanBadge.svelte';
  import {
    shellIconBell,
    shellIconCalendar,
    shellIconDiamond,
    shellIconDiscord,
    shellIconDownload,
    shellIconEdit,
    shellIconPlus,
    shellIconSettings,
    shellIconTelegram,
    shellIconUser,
    iconChevronRight,
    iconVerifiedSeal,
  } from './uikit-v3/icons';

  interface Props {
    open?: boolean;
    onClose: () => void;
    onSchedule?: () => void;
    onNotifications?: () => void;
    onProfile?: (event: MouseEvent) => void;
    onSettings?: () => void;
  }

  let {
    open = false,
    onClose,
    onSchedule,
    onNotifications,
    onProfile,
    onSettings,
  }: Props = $props();

  type SavedAccount = { id: number; login: string; active: boolean };

  let profileLogin = $state('');
  let avatarUrl = $state<string | null>(null);
  let statusText = $state('');
  let isVerified = $state(false);
  let savedAccounts = $state<SavedAccount[]>([]);
  let accountsBusy = $state(false);

  const unreadCount = $derived($notificationUnreadCount);

  function syncProfile() {
    const p = (window as { __anixProfile?: Record<string, unknown> }).__anixProfile;
    profileLogin = typeof p?.login === 'string' ? p.login : '';
    avatarUrl = typeof p?.avatar === 'string' && p.avatar ? resolveCdnAssetUrl(p.avatar) : null;
    statusText = typeof p?.status === 'string' ? p.status : '';
    isVerified = Boolean(p?.is_verified);
  }

  async function loadAccounts() {
    try {
      const res = await window.anixApi?.auth?.listAccounts?.();
      savedAccounts = Array.isArray(res?.accounts) ? res.accounts : [];
    } catch {
      savedAccounts = [];
    }
  }

  async function switchAccount(id: number) {
    if (accountsBusy) return;
    if (savedAccounts.find((a) => a.id === id)?.active) return;
    accountsBusy = true;
    try {
      const res = await window.anixApi?.auth?.switchAccount?.(id);
      if (!res?.success) throw new Error('switch failed');
      if (!res.alreadyActive) await applyAccountSessionChange();
      onClose();
    } catch {
      showToast('Не удалось переключить аккаунт', 'err');
    } finally {
      accountsBusy = false;
    }
  }

  $effect(() => {
    if (open) {
      syncProfile();
      void loadAccounts();
    }
  });

  onMount(() => {
    syncProfile();
    const onProfileUpdated = () => syncProfile();
    window.addEventListener('anix:profileUpdated', onProfileUpdated);
    return () => window.removeEventListener('anix:profileUpdated', onProfileUpdated);
  });

  function runAndClose(fn?: () => void) {
    onClose();
    fn?.();
  }
</script>

{#if open}
  <UiDrawer {open} {onClose} title="Меню профиля" side="right" class="mobile-menu-drawer">
    <div class="mobile-menu-drawer__content">
      <!-- Карточка профиля -->
      <button
        type="button"
        class="mobile-menu-drawer__profile"
        onclick={(e) => {
          onClose();
          if ($isAuthenticated) {
            onProfile?.(e);
          } else {
            openLoginPrompt();
          }
        }}
      >
        <span
          class="mobile-menu-drawer__avatar {avatarUrl ? 'mobile-menu-drawer__avatar--img' : ''}"
          style={avatarUrl ? `background-image:url(${avatarUrl})` : ''}
        >
          {#if !avatarUrl}{@html shellIconUser(22)}{/if}
          <AccountBanBadge size={14} />
        </span>
        <span class="mobile-menu-drawer__identity">
          <span class="mobile-menu-drawer__name-row">
            <span class="mobile-menu-drawer__name">
              {profileLogin || ($isAuthenticated ? 'Профиль' : 'Войти в аккаунт')}
            </span>
            {#if isVerified}
              <span class="mobile-menu-drawer__verified" aria-label="Подтверждён">
                {@html iconVerifiedSeal(15)}
              </span>
            {/if}
          </span>
          <span class="mobile-menu-drawer__sub">
            {statusText || ($isAuthenticated ? 'Открыть профиль' : 'Нажмите для входа')}
          </span>
        </span>
        <span class="mobile-menu-drawer__chev" aria-hidden="true">{@html iconChevronRight(16)}</span>
      </button>

      <!-- Основные разделы -->
      <div class="mobile-menu-drawer__section">
        {#if $isAuthenticated}
          <button
            type="button"
            class="mobile-menu-drawer__item"
            onclick={() => {
              onClose();
              if (!requireAuth()) return;
              profilePanelPendingEditScreen.set('menu');
              openProfilePanel();
            }}
          >
            <span class="mobile-menu-drawer__icon">{@html shellIconEdit(19)}</span>
            <span class="mobile-menu-drawer__label">Редактировать профиль</span>
          </button>
        {/if}

        <button
          type="button"
          class="mobile-menu-drawer__item"
          onclick={() => runAndClose(onNotifications)}
        >
          <span class="mobile-menu-drawer__icon">{@html shellIconBell(19)}</span>
          <span class="mobile-menu-drawer__label">Уведомления</span>
          {#if unreadCount > 0}
            <span class="mobile-menu-drawer__badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
          {/if}
        </button>

        <button
          type="button"
          class="mobile-menu-drawer__item"
          onclick={() => runAndClose(onSchedule)}
        >
          <span class="mobile-menu-drawer__icon">{@html shellIconCalendar(19)}</span>
          <span class="mobile-menu-drawer__label">Расписание</span>
        </button>

        {#if canDownloadTitles()}
          <button
            type="button"
            class="mobile-menu-drawer__item"
            onclick={() => runAndClose(() => navigateSidebarTab('/downloads'))}
          >
            <span class="mobile-menu-drawer__icon">{@html shellIconDownload(19)}</span>
            <span class="mobile-menu-drawer__label">Загрузки</span>
          </button>
        {/if}

        <button
          type="button"
          class="mobile-menu-drawer__item"
          onclick={() => runAndClose(onSettings)}
        >
          <span class="mobile-menu-drawer__icon">{@html shellIconSettings(19)}</span>
          <span class="mobile-menu-drawer__label">Настройки</span>
        </button>

      </div>

      <!-- Поддержка и сообщество -->
      <div class="mobile-menu-drawer__section">
        <button
          type="button"
          class="mobile-menu-drawer__item mobile-menu-drawer__item--accent"
          onclick={() => runAndClose(() => openSupportModal())}
        >
          <span class="mobile-menu-drawer__icon">{@html shellIconDiamond(19)}</span>
          <span class="mobile-menu-drawer__label">Supporter+</span>
        </button>

        <button
          type="button"
          class="mobile-menu-drawer__item"
          onclick={() => runAndClose(() => requestOpenExternal('https://t.me/anixapp'))}
        >
          <span class="mobile-menu-drawer__icon">{@html shellIconTelegram(19)}</span>
          <span class="mobile-menu-drawer__label">Telegram</span>
        </button>

        <button
          type="button"
          class="mobile-menu-drawer__item"
          onclick={() => runAndClose(() => requestOpenExternal('https://discord.gg/qdFMFxzU9A'))}
        >
          <span class="mobile-menu-drawer__icon">{@html shellIconDiscord(19)}</span>
          <span class="mobile-menu-drawer__label">Discord</span>
        </button>
      </div>

      <!-- Аккаунты -->
      <div class="mobile-menu-drawer__section">
        {#each savedAccounts as acc (acc.id)}
          <button
            type="button"
            class="mobile-menu-drawer__item"
            class:mobile-menu-drawer__item--active={acc.active}
            aria-current={acc.active ? 'true' : undefined}
            disabled={accountsBusy}
            onclick={() => void switchAccount(acc.id)}
          >
            <span class="mobile-menu-drawer__icon">{@html shellIconUser(18)}</span>
            <span class="mobile-menu-drawer__label">{acc.login}</span>
            {#if acc.active}
              <span class="mobile-menu-drawer__active-dot" aria-label="Активный"></span>
            {/if}
          </button>
        {/each}

        <button
          type="button"
          class="mobile-menu-drawer__item"
          onclick={() => runAndClose(() => openLoginPrompt())}
        >
          <span class="mobile-menu-drawer__icon">{@html shellIconPlus(18)}</span>
          <span class="mobile-menu-drawer__label">Добавить аккаунт</span>
        </button>
      </div>
    </div>
  </UiDrawer>
{/if}
