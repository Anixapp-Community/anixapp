<script lang="ts">
  import { onMount, onDestroy, tick, untrack, setContext } from 'svelte';
  import { UIV2_BACK_BAR_AVATAR } from './uikit-v2/UiV2BackBar.svelte';
  import Page from './Page.svelte';
  import AnimatedMediaOverlay from './AnimatedMediaOverlay.svelte';
  import {
    iconBellFilled,
    iconBellPlus,
    iconMoreHorizontal,
    iconMessageCircle,
    iconMessageSquareX,
    iconBan,
    iconPlus,
    iconChevronDown,
    iconUser,
    iconVerifiedSeal,
  } from './icons';
  import { get } from 'svelte/store';
  import {
    openProfilePanel,
    setProfilePanelInnerView,
    updateProfilePanelLogin,
    profilePanelPendingEditScreen,
    profilePanelPendingView,
    type ProfilePanelEditScreen,
    type ProfilePanelInnerView,
  } from '../stores/profile-panel';
  import { friendStatusById, setFriendStatus } from '../stores/friend-status';
  import { resolveCdnAssetUrl, toCdnProxyUrl, fetchCdnJson } from '../utils/posterUrl';
  import { resolveFriendButtonState } from '../utils/profile-friend';
  import { patchSelfProfileGlobal } from '../utils/profile';
  import {
    fmtDate,
    fmtLastSeen,
    getProfileBanNotice,
    getSelfBanNotice,
    isLottieBadgeUrl,
    posterUrl,
  } from '../views/Profile/_utils';
  import { resolveJacksonRefs } from '../utils/jackson-refs';
  import {
    parseProfileRoles,
    rolePillStyle,
    type ProfileRoleItem,
  } from '../utils/profile-roles';
  import ProfilePanelRoleView from './ProfilePanelRoleView.svelte';
  import { badgeNameByUrl, rememberBadgeName } from '../utils/badge';
  import BadgeTip from './BadgeTip.svelte';
  import UiV2Tooltip from './uikit-v2/UiV2Tooltip.svelte';
  import { isSupportBadge, onSupportBadgeActivate } from '../stores/support-promo';
  import {
    hasProfilePrivacyRestrictions,
    isBlockedByProfile,
    PROFILE_BLOCKED_BY_USER_NOTICE,
    PROFILE_PRIVACY_NOTICE,
  } from '../views/Profile/v2/profile-privacy';
  import ProfilePanelFriendsView from './ProfilePanelFriendsView.svelte';
  import ProfilePanelEditView from './ProfilePanelEditView.svelte';
  import ProfilePanelLoginHistoryView from './ProfilePanelLoginHistoryView.svelte';
  import ProfilePanelBadgesView from './ProfilePanelBadgesView.svelte';
  import ProfileSectionsCard from './profile-sections/ProfileSectionsCard.svelte';
  import ProfileBlogFeed from './profile-sections/ProfileBlogFeed.svelte';
  import ProfileSocialSheet from './ProfileSocialSheet.svelte';
  import ProfilePanelMoreSheet, { type ProfileMoreAction } from './ProfilePanelMoreSheet.svelte';
  import { openFeedMediaLightbox } from '../utils/feed-media-lightbox';
  import UiV2Button from './uikit-v2/UiV2Button.svelte';
  import UiV2RoundButton from './uikit-v2/UiV2RoundButton.svelte';
  import { showToast } from '../stores/toast';
  import { accountBan, isAccountBanActive } from '../stores/account-ban';
  import type { FeedChannel } from '../types/feed';
  import { requireAuth } from '../stores/auth';
  import { fetchMyBadges, fetchUsersBadges, getCachedBadges, cacheBadges, visibleAppBadges, type AppBadge } from '../services/badges-api';
  import { resolveAnixbackUploadUrl } from '../services/anixback-endpoint';
  import {
    hasProfileSocial,
    listSocialLinks,
    normalizeSocialPages,
    openSocialLink,
    SOCIAL_ICONS,
    type ProfileSocialLink,
    type ProfileSocialPages,
  } from '../utils/profile-social';

  interface Props {
    userId: number;
    active?: boolean;
  }

  let { userId, active = false }: Props = $props();

  let loadState = $state<'loading' | 'error' | 'ready'>('loading');
  let errorMsg = $state('');
  let profile = $state.raw<Record<string, unknown> | null>(null);
  let isMyProfile = $state(false);
  let selfProfileId = $state(0);
  let panelView = $state<ProfilePanelInnerView>('overview');
  let activeRole = $state<ProfileRoleItem | null>(null);
  let friendBusy = $state(false);
  let coverUrl = $state<string | null>(null);
  let coverAnimation = $state('');
  let blogChannel = $state<FeedChannel | null>(null);
  let headEl = $state<HTMLDivElement | null>(null);
  let headCompact = $state(false);
  let headFlipInit = false;

  let friends = $state<Record<string, unknown>[]>([]);
  let socialSheetOpen = $state(false);
  let socialPages = $state<ProfileSocialPages | null>(null);
  let loadedSocialPages = $state<ProfileSocialPages | null>(null);
  let socialBusy = $state(false);
  let moreSheetOpen = $state(false);
  let blogChannelId = $state<number | null>(null);
  let blogMuted = $state(false);
  let blogMuteBusy = $state(false);
  let blogSubscribed = $state(false);
  let blogNotificationsEnabled = $state(true);
  let blogNotifBusy = $state(false);
  let editStartScreen = $state<ProfilePanelEditScreen>('menu');

  let badgeLottieEl = $state<HTMLElement | undefined>();
  let badgeAnim: { destroy?: () => void; play?: () => void; pause?: () => void } | null = null;
  let badgeInView = $state(true);
  let docHidden = $state(typeof document !== 'undefined' ? document.hidden : false);
  const overviewPaused = $derived(!active || panelView !== 'overview');

  const login = $derived(String(profile?.login ?? 'Профиль'));
  const avatarUrl = $derived(profile?.avatar ? posterUrl(String(profile.avatar)) : '');
  // Шапки внутренних экранов (друзья, значки, редактор …) показывают аватарку профиля рядом со стрелкой
  setContext(UIV2_BACK_BAR_AVATAR, () => avatarUrl);
  /** Anixart 11+: анимированный аватар (видео) */
  const avatarAnimation = $derived(
    typeof profile?.avatar_animation === 'string' ? String(profile.avatar_animation) : '',
  );
  const statusText = $derived(
    profile?.status && String(profile.status).trim() ? String(profile.status).trim() : '',
  );
  const isOnline = $derived(!!profile?.is_online);
  const level = $derived.by(() => {
    if (profile?.rating_score == null || profile.rating_score === '') return null;
    const n = Number(profile.rating_score);
    return Number.isFinite(n) ? n : null;
  });
  const registerLabel = $derived.by(() => {
    const ts = Number(profile?.register_date ?? 0);
    if (!ts) return '';
    return `на проекте с ${fmtDate(ts)}`;
  });
  const activityLabel = $derived.by(() => {
    if (!profile) return '';
    if (profile.is_online) return 'в сети';
    const ts = Number(profile.last_activity_time ?? 0);
    return ts ? fmtLastSeen(ts) : '';
  });
  const metaSecondary = $derived(registerLabel || activityLabel);
  /** Always observe header width for smooth FLIP reflow between wide and compact layouts. */
  $effect(() => {
    const root = headEl;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const flipTargets = () => Array.from(root.querySelectorAll<HTMLElement>('[data-pp-flip]'));

    const applyCompact = (nextCompact: boolean) => {
      if (!headFlipInit) {
        headFlipInit = true;
        headCompact = nextCompact;
        return;
      }
      if (nextCompact === headCompact) return;
      if (import.meta.env.VITE_TV_MODE === '1' || reduced) {
        headCompact = nextCompact;
        return;
      }

      const els = flipTargets();
      const before = new Map<HTMLElement, DOMRect>();
      for (const el of els) {
        before.set(el, el.getBoundingClientRect());
      }

      headCompact = nextCompact;
      void tick().then(() => {
        for (const el of flipTargets()) {
          const prev = before.get(el);
          if (!prev) continue;
          const next = el.getBoundingClientRect();
          const dx = prev.left - next.left;
          const dy = prev.top - next.top;
          if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
          for (const anim of el.getAnimations()) anim.cancel();
          el.animate(
            [
              { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' },
            ],
            {
              duration: 340,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            },
          );
        }
      });
    };

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? root.clientWidth;
      if (w <= 0) return;
      applyCompact(w < 540);
    });
    ro.observe(root);
    return () => {
      ro.disconnect();
      headFlipInit = false;
    };
  });

  /** Показываем и статус онлайна, и дату регистрации сразу без скрытия. */
  const lastOnlineLabel = $derived.by(() => {
    if (!profile) return '';
    if (profile.is_online) return 'в сети';
    const ts = Number(profile.last_activity_time ?? 0);
    return ts ? fmtLastSeen(ts) : '';
  });
  const metaLine = $derived(lastOnlineLabel || registerLabel);
  const incognitoHint = $derived(isMyProfile && !!profile?.is_incognito);
  const deletionLabel = $derived.by(() => {
    if (!isMyProfile || !profile?.is_deletion_requested) return '';
    const ts = Number(profile.deletion_delete_at ?? 0);
    return ts ? `Ваш аккаунт будет удалён ${fmtDate(ts)}` : 'Ваш аккаунт будет удалён';
  });
  const roles = $derived(parseProfileRoles(profile?.roles));
  const badge = $derived((profile?.badge as { image_url?: string; name?: string } | null) ?? null);
  $effect(() => {
    if (badge?.image_url && badge.name) rememberBadgeName(badge.image_url, badge.name);
  });

  // ── Anixapp badges (anixback): only what the DB has for this profile ──────
  // «В AnixApp» is granted server-side after a verified launch (app-presence).
  let appBadges = $state<AppBadge[]>([]);
  let appBadgesLoaded = $state(false);

  async function loadAppBadges(): Promise<void> {
    if (!Number.isFinite(userId) || userId <= 0) return;
    try {
      const cached = getCachedBadges(userId);
      if (cached) {
        appBadges = cached;
        appBadgesLoaded = true;
        return;
      }
      // Own profile → exact list with statuses; other profiles → bulk public API.
      const selfId = Number((window as { __anixProfile?: { id?: number } }).__anixProfile?.id ?? 0);
      if (selfId === userId) {
        const me = await fetchMyBadges(userId, '');
        appBadges = me?.badges ?? [];
      } else {
        const map = await fetchUsersBadges([userId]);
        appBadges = map.get(userId) ?? [];
      }
      // Order comes from anixback (admin can reorder); pending purchases hidden.
      appBadges = visibleAppBadges(appBadges);
      cacheBadges(userId, appBadges);
    } catch {
      /* badges are cosmetic — never block profile */
    } finally {
      appBadgesLoaded = true;
    }
  }

  $effect(() => {
    if (loadState === 'ready' && userId > 0) void loadAppBadges();
  });

  // Badge just granted by the first verified launch → refresh own profile.
  $effect(() => {
    const onChanged = (e: Event) => {
      if (Number((e as CustomEvent<{ userId?: number }>).detail?.userId) === userId) void loadAppBadges();
    };
    window.addEventListener('anix:appBadgesChanged', onChanged);
    return () => window.removeEventListener('anix:appBadgesChanged', onChanged);
  });

  const friendCount = $derived(Number(profile?.friend_count ?? 0));
  const blockedByUser = $derived(isBlockedByProfile(profile));
  const showPrivacy = $derived(
    profile && !blockedByUser ? hasProfilePrivacyRestrictions(profile, isMyProfile) : false,
  );
  /** Если сервер уже ответил 402/403, а в профиле флагов нет — показываем бан из общего состояния. */
  const serverBanNotice = $derived.by(() => {
    if (!isMyProfile) return null;
    const state = $accountBan;
    if (!isAccountBanActive(state)) return null;
    return getSelfBanNotice({
      is_banned: true,
      is_perm_banned: state.permanent,
      ban_expires: state.expires || null,
      ban_reason: state.reason || null,
    });
  });
  const banNotice = $derived(
    (isMyProfile ? getSelfBanNotice(profile) : getProfileBanNotice(profile)) ?? serverBanNotice,
  );
  const friendNamesPreview = $derived.by(() => {
    const names = friends
      .map((f) => String(f.login ?? '').trim())
      .filter(Boolean)
      .slice(0, 2);
    if (!names.length) return '';
    if (friendCount > names.length) return `${names.join(', ')} и другие`;
    return names.join(', ');
  });
  const friendsAvatars = $derived(friends.slice(0, 3));
  const hasSocial = $derived.by(() => {
    if (!profile || profile.is_social_hidden) return false;
    if (profile.is_social === true) return true;
    return !!(
      profile.vk_page
      || profile.tg_page
      || profile.inst_page
      || profile.tt_page
      || profile.discord_page
    );
  });
  const profileSocialLinks = $derived.by(() => {
    if (!profile) return [];
    if (isMyProfile && profile.is_social_hidden) return [];
    const merged = loadedSocialPages
      ? { ...profile, ...loadedSocialPages }
      : profile;
    return listSocialLinks(merged);
  });
  const watchDynamics = $derived(
    Array.isArray(profile?.watch_dynamics) ? (profile!.watch_dynamics as unknown[]) : [],
  );
  const recentHistory = $derived(
    Array.isArray(profile?.history) ? (profile!.history as Record<string, unknown>[]) : [],
  );

  /** Статус дружбы из общего стора (кнопка в ленте и панели живут синхронно). */
  const sharedFriendStatus = $derived(
    $friendStatusById[userId] as number | null | undefined,
  );
  const effectiveFriendStatus = $derived(
    sharedFriendStatus !== undefined
      ? sharedFriendStatus
      : (profile?.friend_status as number | null | undefined),
  );

  const friendButton = $derived(resolveFriendButtonState(
    Number(profile?.id ?? 0),
    selfProfileId,
    effectiveFriendStatus,
    {
      requestsDisallowed: !!profile?.is_friend_requests_disallowed,
      isBlocked: !!profile?.is_blocked,
      isMeBlocked: blockedByUser,
    },
  ));

  const primaryLabel = $derived.by(() => {
    if (isMyProfile) return 'Редактировать профиль';
    if (friendButton.action === 'none' && friendButton.disabled) return friendButton.label;
    return friendButton.label;
  });

  const bannerStyle = $derived.by(() => {
    if (coverUrl) return `background-image:url('${toCdnProxyUrl(coverUrl)}')`;
    const accent = roles[0]?.color;
    if (accent) return `background:linear-gradient(160deg, ${accent} 0%, #1a1a1a 70%)`;
    return '';
  });

  function roleStyle(color?: string) {
    return rolePillStyle(color);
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
      const lottie = (mod?.default ?? mod) as {
        loadAnimation?: (opts: object) => { destroy?: () => void; play?: () => void; pause?: () => void };
      };
      if (!lottie?.loadAnimation) return;
      destroyBadgeAnim();
      badgeAnim = lottie.loadAnimation({
        container: target,
        renderer: 'svg',
        loop: true,
        autoplay: import.meta.env.VITE_TV_MODE !== '1' && !overviewPaused && badgeInView && !docHidden,
        animationData: json,
        rendererSettings: { preserveAspectRatio: 'xMidYMid meet' },
      });
    } catch { /* ignore */ }
  }

  async function loadCover(id: number) {
    try {
      const ch = window.anixApi?.channel?.getBlog
        ? await window.anixApi.channel.getBlog(id)
        : await window.anixApi?.channel?.info?.(id);
      const channel = (ch as { channel?: Record<string, unknown> } | undefined)?.channel
        ?? (ch as { blogInfo?: { channel?: Record<string, unknown> } } | undefined)?.blogInfo?.channel
        ?? null;
      const cover = channel?.cover ? String(channel.cover) : null;
      coverUrl = cover;
      coverAnimation = typeof channel?.cover_animation === 'string' ? channel.cover_animation : '';
      blogChannel = Number(channel?.id ?? 0) > 0 ? (channel as unknown as FeedChannel) : null;
      const channelId = Number(channel?.id ?? 0);
      blogChannelId = channelId > 0 ? channelId : null;
      blogMuted = !!channel?.is_muted;
      blogSubscribed = !!channel?.is_subscribed;
      blogNotificationsEnabled = channel?.is_notifications_enabled !== false;
    } catch {
      coverUrl = null;
      coverAnimation = '';
      blogChannel = null;
      blogChannelId = null;
      blogMuted = false;
      blogSubscribed = false;
      blogNotificationsEnabled = true;
    }
  }

  async function resolveBlogChannelId(): Promise<number | null> {
    if (blogChannelId && blogChannelId > 0) return blogChannelId;
    const id = Number(profile?.id ?? userId ?? 0);
    if (!(id > 0)) return null;
    try {
      const ch = window.anixApi?.channel?.getBlog
        ? await window.anixApi.channel.getBlog(id)
        : await window.anixApi?.channel?.info?.(id);
      const channel = (ch as { channel?: Record<string, unknown> } | undefined)?.channel
        ?? (ch as { blogInfo?: { channel?: Record<string, unknown> } } | undefined)?.blogInfo?.channel
        ?? null;
      const channelId = Number(channel?.id ?? 0);
      if (channelId > 0) {
        blogChannelId = channelId;
        blogMuted = !!channel?.is_muted;
        return channelId;
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  async function loadProfile() {
    const id = userId;
    if (!window.anixApi?.profile || !id) {
      loadState = 'error';
      errorMsg = 'API недоступно';
      return;
    }
    loadState = 'loading';
    try {
      const cachedId = import.meta.env.VITE_TV_MODE === '1'
        ? (window as { __anixProfile?: { id?: number } }).__anixProfile?.id
        : undefined;
      const [info, self] = await Promise.all([
        window.anixApi.profile.info(id) as Promise<Record<string, unknown>>,
        cachedId ? { profile: { id: cachedId } } : window.anixApi.profile.self().catch(() => null) as Promise<Record<string, unknown> | null>,
      ]);
      const resolved = resolveJacksonRefs(info);
      const p = resolved.profile as Record<string, unknown> | undefined;
      if (!p) {
        loadState = 'error';
        errorMsg = 'Профиль не найден';
        return;
      }
      profile = p;
      isMyProfile = !!info.is_my_profile || Number(p.id) === Number((self?.profile as { id?: number } | undefined)?.id);
      selfProfileId = Number((self?.profile as { id?: number } | undefined)?.id ?? 0);
      loadState = 'ready';
      updateProfilePanelLogin(id, String(p.login ?? ''));
      if (isMyProfile) {
        patchSelfProfileGlobal({
          ...(typeof p.login === 'string' && p.login ? { login: p.login } : {}),
          ...('avatar' in p ? { avatar: p.avatar ? String(p.avatar) : null } : {}),
          ...('status' in p ? { status: typeof p.status === 'string' ? p.status.trim() : '' } : {}),
          ...('is_verified' in p ? { is_verified: Boolean(p.is_verified) } : {}),
          ...('badge' in p ? { badge: (p.badge as { image_url?: string; name?: string } | null) ?? null } : {}),
          ...(Array.isArray(p.roles) ? { roles: p.roles as { color?: string }[] } : {}),
        });
      }
      void loadCover(id);
      void loadFriendsPreview();
      void loadProfileSocialLinks(id, p, isMyProfile);
    } catch (err) {
      errorMsg = String(err);
      loadState = 'error';
    }
  }

  async function loadProfileSocialLinks(id: number, p: Record<string, unknown>, own: boolean) {
    loadedSocialPages = null;
    if (own || p.is_social === false || p.is_me_blocked) return;
    const api = window.anixApi?.profile?.getSocialPages;
    if (!api) return;
    try {
      const data = await api(id);
      if (userId !== id) return;
      loadedSocialPages = normalizeSocialPages(data);
    } catch {
      loadedSocialPages = null;
    }
  }

  async function loadFriendsPreview() {
    if (!window.anixApi?.profile || !userId || profile?.is_counts_hidden || profile?.is_me_blocked) return;
    try {
      const data = await window.anixApi.profile.getFriends(userId, 0) as { content?: Record<string, unknown>[] };
      friends = (data?.content ?? []).slice(0, 12);
    } catch {
      friends = [];
    }
  }

  let innerSlideReady = $state(false);

  /** Один шаг слайда: обзор ↔ любой внутренний экран (как настройки). */
  const innerOffset = $derived(panelView === 'overview' ? 0 : -100);
  const innerTrackStyle = $derived(
    innerOffset === 0
      ? 'transform:none'
      : `transform:translate3d(${innerOffset}%,0,0)`,
  );
  const subViewActive = $derived(panelView !== 'overview');

  function profileShareUrl(): string {
    return `https://anixart-app.com/profile/${userId}`;
  }

  function openFriendsView() {
    panelView = 'friends';
  }

  /**
   * Переход в подэкран, запрошенный снаружи (карточка автора в ленте → «Друзья»/«Все»).
   * Через tick, иначе при монтировании профиля следом срабатывает сброс на overview.
   */
  function consumePendingView() {
    if (!active) return;
    const pending = get(profilePanelPendingView);
    if (!pending) return;
    profilePanelPendingView.set(null);
    void tick().then(() => {
      if (pending === 'friends') openFriendsView();
      else panelView = pending;
    });
  }

  function closeFriendsView() {
    panelView = 'overview';
  }

  function openEditView(screen: ProfilePanelEditScreen = 'menu') {
    editStartScreen = screen;
    panelView = 'edit';
  }

  /** Deep link «profile-badge»: открыть экран значков своего профиля. */
  function consumePendingEditScreen() {
    if (!active || !isMyProfile || loadState !== 'ready') return;
    const pending = get(profilePanelPendingEditScreen);
    if (!pending) return;
    profilePanelPendingEditScreen.set(null);
    // После tick: при монтировании с готовым профилем иначе следом срабатывает сброс на overview
    void tick().then(() => openEditView(pending));
  }

  function closeEditView() {
    panelView = 'overview';
    editStartScreen = 'menu';
  }

  function openLoginHistoryView() {
    panelView = 'loginHistory';
  }

  /** «Показать все» в разделе «Значки»: свой профиль — установка значка, чужой — просмотр коллекции */
  function openBadgesView() {
    if (isMyProfile) openEditView('badge');
    else panelView = 'badges';
  }

  function closeBadgesView() {
    panelView = 'overview';
  }

  function openRoleView(role: ProfileRoleItem) {
    activeRole = role;
    panelView = 'role';
  }

  function closeRoleView() {
    panelView = 'overview';
  }

  function closeLoginHistoryView() {
    panelView = 'overview';
  }

  async function onOwnSocialClick(link: ProfileSocialLink) {
    const result = await openSocialLink(link);
    if (result === 'copied') showToast(`Discord: ${link.value} скопирован`);
    else if (result === 'error') showToast('Не удалось открыть', 'err');
  }

  function onProfilePatched(patch: Record<string, unknown>) {
    if ('cover' in patch) {
      coverUrl = patch.cover ? String(patch.cover) : null;
      if (isMyProfile) {
        patchSelfProfileGlobal({ cover: coverUrl });
      }
    }
    if (!profile) return;
    const { cover: _cover, ...rest } = patch;
    if (Object.keys(rest).length === 0) return;
    profile = { ...profile, ...rest };
    if (typeof rest.login === 'string' && rest.login) {
      updateProfilePanelLogin(userId, rest.login);
    }
    // Любые изменения своего профиля (аватар, ник, значок, статус, роли) → сразу обновляем шапку и миниатюру сайдбара
    if (isMyProfile) {
      patchSelfProfileGlobal({
        ...('avatar' in rest ? { avatar: rest.avatar ? String(rest.avatar) : null } : {}),
        ...(typeof rest.login === 'string' && rest.login ? { login: rest.login } : {}),
        ...('status' in rest ? { status: typeof rest.status === 'string' ? rest.status.trim() : '' } : {}),
        ...('is_verified' in rest ? { is_verified: Boolean(rest.is_verified) } : {}),
        ...('badge' in rest ? { badge: (rest.badge as { image_url?: string; name?: string } | null) ?? null } : {}),
        ...(Array.isArray(rest.roles) ? { roles: rest.roles as { color?: string }[] } : {}),
      });
    }
  }

  $effect(() => {
    if (!active) {
      if (panelView !== 'overview') panelView = 'overview';
      return;
    }
    setProfilePanelInnerView(panelView);
  });

  $effect(() => {
    if (!active) return;
    const onInnerBack = () => {
      if (panelView !== 'overview') {
        panelView = 'overview';
      }
    };
    window.addEventListener('anix:profilePanelInnerBack', onInnerBack);
    return () => window.removeEventListener('anix:profilePanelInnerBack', onInnerBack);
  });

  $effect(() => {
    void active;
    void isMyProfile;
    void loadState;
    // Подписка на сам стор: deep link приходит и когда панель уже открыта и загружена
    void $profilePanelPendingEditScreen;
    consumePendingEditScreen();
  });

  async function onFriendClick() {
    if (isMyProfile) {
      openEditView();
      return;
    }
    if (!requireAuth()) return;
    if (!profile || friendBusy || friendButton.disabled || friendButton.action === 'none') return;
    if (!window.anixApi?.profile) return;
    friendBusy = true;
    try {
      const fn = friendButton.action === 'send'
        ? window.anixApi.profile.sendFriendRequest
        : window.anixApi.profile.removeFriendRequest;
      const res = await fn(Number(profile.id)) as { friend_status?: number | null };
      const nextStatus = res?.friend_status ?? null;
      profile = { ...profile, friend_status: nextStatus };
      setFriendStatus(Number(profile.id), nextStatus);
    } catch {
      /* ignore */
    } finally {
      friendBusy = false;
    }
  }

  async function openSocialSheet(targetId: number, known?: Record<string, unknown> | null) {
    if (socialBusy) return;
    const hint = known ?? profile;
    if (hint?.is_social === false) {
      showToast('У пользователя нет соцсетей', 'err');
      return;
    }

    socialBusy = true;
    try {
      const api = window.anixApi?.profile?.getSocialPages;
      if (api) {
        const data = await api(targetId);
        const pages = normalizeSocialPages(data);
        if (!hasProfileSocial(pages)) {
          showToast('Соцсети скрыты или не указаны', 'err');
          return;
        }
        socialPages = pages;
        socialSheetOpen = true;
        return;
      }
      const fallback = normalizeSocialPages(hint ?? {});
      if (!hasProfileSocial(fallback)) {
        showToast('У пользователя нет соцсетей', 'err');
        return;
      }
      socialPages = fallback;
      socialSheetOpen = true;
    } catch {
      showToast('Не удалось загрузить соцсети', 'err');
    } finally {
      socialBusy = false;
    }
  }

  function closeSocialSheet() {
    socialSheetOpen = false;
    socialPages = null;
  }

  function closeMoreSheet() {
    moreSheetOpen = false;
  }

  async function copyProfileLink() {
    try {
      await navigator.clipboard.writeText(profileShareUrl());
      showToast('Ссылка скопирована');
    } catch {
      showToast('Не удалось скопировать ссылку', 'err');
    }
  }

  async function shareProfile() {
    const url = profileShareUrl();
    const title = login || 'Профиль';
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title, url, text: title });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('Ссылка скопирована');
    } catch {
      showToast('Не удалось поделиться', 'err');
    }
  }

  function onMoreAction(id: ProfileMoreAction) {
    if (id === 'loginHistory') openLoginHistoryView();
    else if (id === 'share') void shareProfile();
    else if (id === 'copyLink') void copyProfileLink();
    else if (id === 'block') void toggleBlockProfile();
    else if (id === 'muteBlog') void toggleMuteBlog();
  }

  async function toggleBlogNotifications() {
    if (isMyProfile || blogNotifBusy || !blogSubscribed) return;
    const api = window.anixApi?.channel;
    const enable = !blogNotificationsEnabled;
    const call = enable ? api?.enableNotifications : api?.disableNotifications;
    if (!call) {
      showToast('API недоступно', 'err');
      return;
    }
    blogNotifBusy = true;
    try {
      const channelId = await resolveBlogChannelId();
      if (!(channelId && channelId > 0)) {
        showToast('У пользователя нет блога', 'err');
        return;
      }
      const res = await call(channelId);
      const next = typeof res?.is_notifications_enabled === 'boolean'
        ? res.is_notifications_enabled
        : typeof res?.is_article_notifications_enabled === 'boolean'
          ? res.is_article_notifications_enabled
          : enable;
      blogNotificationsEnabled = next;
      if (blogChannel) {
        blogChannel = { ...blogChannel, is_notifications_enabled: next };
      }
      showToast(
        next
          ? 'Уведомления о новых записях включены'
          : 'Уведомления о новых записях отключены',
        'ok',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      blogNotifBusy = false;
    }
  }

  async function toggleMuteBlog() {
    if (isMyProfile || blogMuteBusy) return;
    const api = window.anixApi?.channel;
    if (!api?.mute || !api?.unmute) {
      showToast('API недоступно', 'err');
      return;
    }
    blogMuteBusy = true;
    try {
      const channelId = await resolveBlogChannelId();
      if (!(channelId && channelId > 0)) {
        showToast('У пользователя нет блога', 'err');
        return;
      }
      if (blogMuted) {
        await api.unmute(channelId);
        blogMuted = false;
        showToast('Скрытие блога отменено, он снова будет в ленте', 'ok');
      } else {
        const ok = window.confirm(
          'Скрыть блог из ленты?\n\nЗаписи этого блога перестанут отображаться в ленте и поиске. Отменить можно в настройках профиля → Скрытые каналы.',
        );
        if (!ok) return;
        await api.mute(channelId);
        blogMuted = true;
        showToast('Блог скрыт из ленты', 'ok');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      blogMuteBusy = false;
    }
  }

  async function toggleBlockProfile() {
    const id = Number(profile?.id ?? 0);
    if (!(id > 0) || isMyProfile) return;
    const blocked = !!profile?.is_blocked;
    const api = blocked ? window.anixApi?.profile?.blockRemove : window.anixApi?.profile?.blockAdd;
    if (!api) {
      showToast('API недоступно', 'err');
      return;
    }
    if (!blocked) {
      const loginName = String(profile?.login ?? 'пользователя');
      const ok = window.confirm(`Заблокировать ${loginName}?\n\nЭтот пользователь не сможет просматривать вашу страницу.`);
      if (!ok) return;
    }
    try {
      await api(id);
      if (profile) profile = { ...profile, is_blocked: !blocked };
      showToast(blocked ? 'Пользователь разблокирован' : 'Пользователь заблокирован', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  function openFriend(id: number, friendLogin?: string) {
    openProfilePanel(id, { login: friendLogin });
  }

  function onMoreClick() {
    moreSheetOpen = true;
  }

  function friendAvatar(fr: Record<string, unknown>): string {
    return fr.avatar ? resolveCdnAssetUrl(String(fr.avatar)) : '';
  }

  function friendWord(n: number) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'друг';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'друга';
    return 'друзей';
  }

  function previewCover(e: MouseEvent) {
    if (!coverUrl) return;
    e.preventDefault();
    e.stopPropagation();
    openFeedMediaLightbox(
      [{ url: toCdnProxyUrl(coverUrl), kind: 'image' }],
      0,
      e.currentTarget as HTMLElement,
    );
  }

  function previewAvatar(e: MouseEvent) {
    if (!avatarUrl) return;
    e.preventDefault();
    e.stopPropagation();
    openFeedMediaLightbox(
      [{ url: avatarUrl, kind: 'image' }],
      0,
      e.currentTarget as HTMLElement,
    );
  }

  $effect(() => {
    const onVis = () => {
      docHidden = document.hidden;
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  });

  $effect(() => {
    const el = badgeLottieEl;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        badgeInView = entries.some((entry) => entry.isIntersecting);
      },
      { rootMargin: '80px 0px', threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  });

  $effect(() => {
    const url = badge?.image_url;
    if (badgeLottieEl && url && isLottieBadgeUrl(url)) {
      void loadBadgeLottie(url, badgeLottieEl);
    }
  });

  $effect(() => {
    if (!badgeAnim) return;
    if (import.meta.env.VITE_TV_MODE !== '1' && !overviewPaused && badgeInView && !docHidden) badgeAnim.play?.();
    else badgeAnim.pause?.();
  });

  $effect(() => {
    void userId;
    // Только смена профиля: без untrack эффект перезапускался от active и сбрасывал
    // экран, открытый deep link'ом (уведомление «Новое достижение» → значки)
    untrack(() => {
      panelView = 'overview';
      closeSocialSheet();
      closeMoreSheet();
      if (active) setProfilePanelInnerView('overview');
      innerSlideReady = false;
    });
    const id = requestAnimationFrame(() => {
      innerSlideReady = true;
    });
    return () => cancelAnimationFrame(id);
  });

  // «Друзья»/«Все» из карточки автора в ленте → список друзей, а не обзор профиля.
  $effect(() => {
    void active;
    void $profilePanelPendingView;
    consumePendingView();
  });

  onMount(() => {
    void loadProfile();
  });

  onDestroy(() => destroyBadgeAnim());
</script>

<div
  class="profile-panel__block"
  class:profile-panel__block--active={active}
  aria-hidden={!active}
  inert={active ? undefined : true}
>
  {#if loadState === 'loading' || loadState === 'error'}
    <Page scrollId={`profile-panel-${userId}`} extraClass="profile-panel__page">
      {#if loadState === 'loading'}
        <p class="profile-panel__state">Загрузка…</p>
      {:else}
        <div class="profile-panel__state">
          <p>{errorMsg || 'Не удалось загрузить'}</p>
          <button type="button" class="profile-panel__retry" onclick={() => void loadProfile()}>Повторить</button>
        </div>
      {/if}
    </Page>
  {:else if profile}
    <div class="profile-panel__inner-viewport">
      <div
        class="profile-panel__inner-track"
        class:profile-panel__inner-track--ready={innerSlideReady}
        style={innerTrackStyle}
      >
        <div
          class="profile-panel__inner-slide"
          class:profile-panel__inner-slide--active={panelView === 'overview'}
          aria-hidden={panelView !== 'overview'}
          inert={panelView === 'overview' ? undefined : true}
        >
          <Page scrollId={`profile-panel-${userId}`} extraClass="profile-panel__page">
            <section
              class="profile-panel__top"
            >
              {#if coverUrl}
                <button
                  type="button"
                  class="profile-panel__banner profile-panel__banner--clickable"
                  style={bannerStyle}
                  aria-label="Смотреть обложку"
                  onclick={previewCover}
                ><AnimatedMediaOverlay src={coverAnimation} paused={overviewPaused} /></button>
              {:else}
                <div
                  class="profile-panel__banner"
                  class:profile-panel__banner--empty={!roles[0]?.color}
                  style={bannerStyle}
                ></div>
              {/if}

              <div class="profile-panel__head" class:profile-panel__head--compact={headCompact} bind:this={headEl}>
                <div class="profile-panel__identity">
                  <div class="profile-panel__avatar-wrap" data-pp-flip>
                    {#if avatarUrl}
                      <button
                        type="button"
                        class="profile-panel__avatar profile-panel__avatar--clickable"
                        style={`background-image:url('${avatarUrl}')`}
                        aria-label="Смотреть аватар"
                        onclick={previewAvatar}
                      ><AnimatedMediaOverlay src={avatarAnimation} paused={overviewPaused} /></button>
                    {:else}
                      <div
                        class="profile-panel__avatar profile-panel__avatar--empty"
                        role="img"
                        aria-label={login}
                      >{@html iconUser(36)}</div>
                    {/if}
                    <span
                      class="profile-panel__online"
                      class:profile-panel__online--on={isOnline}
                      aria-hidden="true"
                    ></span>
                  </div>

                  <div class="profile-panel__identity-main" data-pp-flip>
                    <div class="profile-panel__name-row">
                      <h2 class="profile-panel__name">
                        <span class="profile-panel__name-text">{login}</span>
                        {#if profile.is_verified}
                          <UiV2Tooltip text="Подтверждён" placement="top" class="badge-tip-trigger">
                            <span
                              class="profile-panel__verified profile-panel__badge-hit"
                              role="button"
                              tabindex="0"
                              aria-label="Подтверждён"
                            >{@html iconVerifiedSeal(18)}</span>
                          </UiV2Tooltip>
                        {/if}
                        {#if badge?.image_url}
                          {@const badgeTitle = badge.name || badgeNameByUrl(badge.image_url) || 'Значок Anixart'}
                          <!-- Клик по значку Anixart → выбор значка (свой профиль) или витрина значков -->
                          <BadgeTip name={badgeTitle} url={badge.image_url}>
                          <span
                            class="profile-panel__badge-hit"
                            role="button"
                            tabindex="0"
                            aria-label="{badgeTitle} — значки"
                            onclick={openBadgesView}
                            onkeydown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openBadgesView();
                              }
                            }}
                          >
                            {#if isLottieBadgeUrl(badge.image_url)}
                              <span
                                class="profile-panel__badge"
                                bind:this={badgeLottieEl}
                              ></span>
                            {:else}
                              <img
                                class="profile-panel__badge-img"
                                src={toCdnProxyUrl(badge.image_url)}
                                alt={badge.name ?? ''}
                                loading="lazy"
                                decoding="async"
                              />
                            {/if}
                          </span>
                          </BadgeTip>
                        {/if}
                        {#if appBadgesLoaded}
                          {#each appBadges as ab (ab.slug)}
                            {#if ab.status !== 'pending'}
                              <BadgeTip name={ab.name} imageSrc={resolveAnixbackUploadUrl(ab.image_url)}>
                              {#if isSupportBadge(ab.slug)}
                                <span
                                  class="profile-panel__badge-hit"
                                  role="button"
                                  tabindex="0"
                                  aria-label="{ab.name} — подробнее о Supporter+"
                                  onclick={onSupportBadgeActivate}
                                  onkeydown={onSupportBadgeActivate}
                                >
                                  <img
                                    class="profile-panel__badge-img"
                                    src={resolveAnixbackUploadUrl(ab.image_url)}
                                    alt={ab.name}
                                    loading="lazy"
                                    decoding="async"
                                  />
                                </span>
                              {:else}
                                <span
                                  class="profile-panel__badge-hit"
                                  role="button"
                                  tabindex="0"
                                  aria-label={ab.name}
                                >
                                  <img
                                    class="profile-panel__badge-img"
                                    src={resolveAnixbackUploadUrl(ab.image_url)}
                                    alt={ab.name}
                                    loading="lazy"
                                    decoding="async"
                                  />
                                </span>
                              {/if}
                              </BadgeTip>
                            {/if}
                          {/each}
                        {/if}
                      </h2>
                    </div>

                    {#if level != null || lastOnlineLabel || registerLabel}
                      <div class="profile-panel__meta">
                        {#if level != null}
                          <span
                            class="profile-panel__level"
                            class:profile-panel__level--zero={level === 0}
                            class:profile-panel__level--negative={level < 0}
                          >{String(level).replace('-', '–')}</span>
                        {/if}
                        {#if lastOnlineLabel}
                          {#if level != null}
                            <span class="profile-panel__meta-dot" aria-hidden="true">·</span>
                          {/if}
                          <span class="profile-panel__meta-text">{lastOnlineLabel}</span>
                        {/if}
                        {#if registerLabel}
                          {#if level != null || lastOnlineLabel}
                            <span class="profile-panel__meta-dot" aria-hidden="true">·</span>
                          {/if}
                          <span class="profile-panel__meta-text profile-panel__meta-register-inline">{registerLabel}</span>
                        {/if}
                      </div>
                    {/if}
                  </div>

                  {#if !blockedByUser && !profile.is_counts_hidden}
                    <button type="button" class="profile-panel__friends-pill" data-pp-flip onclick={openFriendsView}>
                      {#if friendsAvatars.length}
                        <span class="profile-panel__friends-stack" aria-hidden="true">
                          {#each friendsAvatars as fr, i (fr.id ?? i)}
                            {@const av = friendAvatar(fr)}
                            <span
                              class="profile-panel__friends-av"
                              style={`${av ? `background-image:url('${av}');` : ''}z-index:${friendsAvatars.length - i}`}
                            ></span>
                          {/each}
                        </span>
                      {/if}
                      <span class="profile-panel__friends-count">{friendCount > 0 ? `${friendCount} ${friendWord(friendCount)}` : 'Нет друзей'}</span>
                    </button>
                  {/if}
                </div>

                {#if isMyProfile || statusText || roles.length}
                  <div class="profile-panel__extra" data-pp-flip>
                    {#if isMyProfile}
                      <button
                        type="button"
                        class="profile-panel__bio profile-panel__bio--own"
                        class:profile-panel__bio--empty={!statusText}
                        onclick={() => openEditView('status')}
                      >{statusText || 'Статус не установлен'}</button>
                    {:else if statusText}
                      <p class="profile-panel__bio">{statusText}</p>
                    {/if}

                    {#if roles.length}
                      <div class="profile-panel__roles">
                        {#each roles as role (role.id ?? role.name)}
                          {#if role.id}
                            <button
                              type="button"
                              class="profile-panel__role profile-panel__role--btn"
                              style={roleStyle(role.color)}
                              onclick={() => openRoleView(role)}
                            >
                              <i class="profile-panel__role-dot"></i>
                              <span>{role.name}</span>
                            </button>
                          {:else}
                            <span class="profile-panel__role" style={roleStyle(role.color)}>
                              <i class="profile-panel__role-dot"></i>
                              <span>{role.name}</span>
                            </span>
                          {/if}
                        {/each}
                      </div>
                    {/if}
                  </div>
                {/if}

                <div class="profile-panel__actions-row">
                  <div class="profile-panel__cta" data-pp-flip>
                    {#if isMyProfile || friendButton.action !== 'none'}
                      <span class="profile-panel__cta-primary">
                        <UiV2Button
                          label={friendBusy ? '…' : primaryLabel}
                          size="lg"
                          block
                          variant={!isMyProfile && friendButton.action === 'send' ? 'light' : 'chrome'}
                          disabled={!isMyProfile && (friendBusy || friendButton.disabled)}
                          onclick={() => void onFriendClick()}
                        />
                      </span>
                    {:else if friendButton.disabled}
                      <span class="profile-panel__cta-primary">
                        <UiV2Button
                          label={friendButton.label}
                          size="lg"
                          block
                          variant="light"
                          disabled
                          title={blockedByUser ? PROFILE_BLOCKED_BY_USER_NOTICE : friendButton.label}
                        />
                      </span>
                    {/if}
                    {#if !isMyProfile && blogChannelId && blogSubscribed}
                      <UiV2RoundButton
                        label={blogNotificationsEnabled ? 'Отключить уведомления о записях' : 'Включить уведомления о записях'}
                        size="lg"
                        title={blogNotificationsEnabled ? 'Уведомления о новых записях включены' : 'Уведомления о новых записях отключены'}
                        disabled={blogNotifBusy}
                        class={!blogNotificationsEnabled ? 'uiv2-round-btn--muted' : ''}
                        onclick={() => void toggleBlogNotifications()}
                      >
                        {@html blogNotificationsEnabled ? iconBellFilled(18) : iconBellPlus(18)}
                      </UiV2RoundButton>
                    {/if}
                    <UiV2RoundButton
                      label="Ещё"
                      size="lg"
                      title="Ещё"
                      ariaHaspopup="dialog"
                      ariaExpanded={moreSheetOpen}
                      onclick={onMoreClick}
                    >
                      {@html iconMoreHorizontal(18)}
                    </UiV2RoundButton>
                  </div>

                  {#if isMyProfile || profileSocialLinks.length}
                    <div class="profile-panel__social-row" data-pp-flip aria-label="Социальные сети">
                      {#each profileSocialLinks as link (link.id)}
                        <UiV2RoundButton
                          label={link.label}
                          title={link.label}
                          size="lg"
                          class={`uiv2-round-btn--social uiv2-round-btn--social-${link.id}`}
                          onclick={() => void onOwnSocialClick(link)}
                        >
                          {@html SOCIAL_ICONS[link.id]}
                        </UiV2RoundButton>
                      {/each}
                      {#if isMyProfile}
                        <UiV2RoundButton
                          label="Добавить соцсети"
                          title="Добавить соцсети"
                          size="lg"
                          class="profile-panel__social-add"
                          onclick={() => openEditView('social')}
                        >
                          {@html iconPlus(18)}
                        </UiV2RoundButton>
                      {/if}
                    </div>
                  {/if}
                </div>
              </div>

              {#if friendButton.label === 'Принять заявку' && !isMyProfile}
                <p class="profile-panel__friend-hint">Отправил(а) Вам заявку в друзья</p>
              {/if}

              {#if banNotice}
                <div class="profile-panel__ban-alert" role="status">
                  <span class="profile-panel__ban-alert-icon" aria-hidden="true">
                    {@html iconMessageSquareX(18)}
                  </span>
                  <div class="profile-panel__ban-alert-body">
                    <p class="profile-panel__ban-alert-text">{banNotice}</p>
                    {#if isMyProfile}
                      <button
                        type="button"
                        class="profile-panel__ban-alert-more"
                        onclick={() => openEditView('health')}
                      >Подробнее</button>
                    {/if}
                  </div>
                </div>
              {/if}

              {#if deletionLabel}
                <div class="profile-panel__deletion" role="status">{deletionLabel}</div>
              {/if}

              {#if incognitoHint}
                <p class="profile-panel__privacy">У вас включен режим инкогнито. Ваш онлайн-статус и время последнего визита скрыты от других пользователей.</p>
              {/if}



              {#if blockedByUser}
                <div class="profile-panel__block-hint" role="status">
                  <span class="profile-panel__block-hint-icon" aria-hidden="true">
                    {@html iconBan(22)}
                  </span>
                  <p class="profile-panel__block-hint-text">{PROFILE_BLOCKED_BY_USER_NOTICE}</p>
                </div>
              {:else if showPrivacy}
                <p class="profile-panel__privacy">{PROFILE_PRIVACY_NOTICE}</p>
              {/if}
            </section>

            <div class="profile-panel__tab-body">
              {#if !blockedByUser}
                <!-- Разделы как в Android 11: статистика (с динамикой и историей), оценки, коллекции, комментарии, видео, значки -->
                <ProfileSectionsCard
                  {profile}
                  profileId={userId}
                  {isMyProfile}
                  {watchDynamics}
                  history={recentHistory}
                  paused={overviewPaused}
                  onOpenBadges={openBadgesView}
                  {onProfilePatched}
                />
              {/if}
              {#if !blockedByUser && blogChannel}
                {#key blogChannel.id}
                  <ProfileBlogFeed channel={blogChannel} profileUserId={userId} {isMyProfile} {avatarUrl} />
                {/key}
              {/if}
            </div>
          </Page>
        </div>

        <div
          class="profile-panel__inner-slide"
          class:profile-panel__inner-slide--active={subViewActive}
          aria-hidden={!subViewActive}
          inert={subViewActive ? undefined : true}
        >
          {#if panelView === 'friends'}
            <Page scrollId={`profile-panel-friends-${userId}`} extraClass="profile-panel__page">
              <ProfilePanelFriendsView
                profileId={userId}
                {login}
                {isMyProfile}
                {friendCount}
                onBack={closeFriendsView}
                onOpenFriend={openFriend}
                onOpenMessage={(id, fr) => void openSocialSheet(id, fr)}
              />
            </Page>
          {:else if panelView === 'edit'}
            <Page scrollId={`profile-panel-edit-${userId}`} extraClass="profile-panel__page">
              <ProfilePanelEditView
                profileId={userId}
                {login}
                status={statusText}
                badgeName={badge?.name ?? null}
                badgeUrl={badge?.image_url ?? null}
                avatarUrl={avatarUrl}
                coverUrl={coverUrl ? toCdnProxyUrl(coverUrl) : null}
                profilePreview={{
                  status: statusText,
                  badgeUrl: badge?.image_url ?? null,
                  badgeName: badge?.name ?? null,
                  verified: !!profile.is_verified,
                  online: isOnline,
                  level,
                  meta: metaSecondary,
                  roles,
                }}
                startScreen={editStartScreen}
                onBack={closeEditView}
                onProfilePatched={onProfilePatched}
              />
            </Page>
          {:else if panelView === 'badges'}
            <Page scrollId={`profile-panel-badges-${userId}`} extraClass="profile-panel__page">
              <ProfilePanelBadgesView profileId={userId} {login} onBack={closeBadgesView} />
            </Page>
          {:else if panelView === 'loginHistory'}
            <Page scrollId={`profile-panel-login-history-${userId}`} extraClass="profile-panel__page">
              <ProfilePanelLoginHistoryView
                profileId={userId}
                {login}
                onBack={closeLoginHistoryView}
              />
            </Page>
          {:else if panelView === 'role' && activeRole}
            <Page scrollId={`profile-panel-role-${userId}`} extraClass="profile-panel__page">
              <ProfilePanelRoleView
                initialRole={activeRole}
                onBack={closeRoleView}
                onOpenProfile={openFriend}
              />
            </Page>
          {/if}
        </div>
      </div>
    </div>
  {/if}

  {#if socialSheetOpen && socialPages}
    <ProfileSocialSheet pages={socialPages} onClose={closeSocialSheet} />
  {/if}

  {#if moreSheetOpen}
    <ProfilePanelMoreSheet
      {isMyProfile}
      {blogMuted}
      blocked={!!profile?.is_blocked}
      onClose={closeMoreSheet}
      onAction={onMoreAction}
    />
  {/if}
</div>
