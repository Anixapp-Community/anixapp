<script lang="ts">
  import { untrack } from 'svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../uikit-v2/UiV2PopupMenu.svelte';
  import UserAvatar from '../UserAvatar.svelte';
  import UserBadge from '../UserBadge.svelte';
  import AppBadges from '../AppBadges.svelte';
  import { openProfilePanel, openProfilePanelFriends } from '../../stores/profile-panel';
  import { friendStatusById, setFriendStatus } from '../../stores/friend-status';
  import { requireAuth } from '../../stores/auth';
  import { showToast } from '../../stores/toast';
  import type { FeedChannel, FeedProfile } from '../../types/feed';
  import {
    channelAvatarUrl,
    channelCoverUrl,
    formatCompactCount,
  } from '../../utils/feed-article';
  import { openFeedMediaLightbox } from '../../utils/feed-media-lightbox';
  import { resolveFriendButtonState } from '../../utils/profile-friend';
  import { resolveJacksonRefs } from '../../utils/jackson-refs';
  import { fmtDate, fmtLastSeen } from '../../views/Profile/_utils';
  import { isBlockedByProfile } from '../../views/Profile/v2/profile-privacy';
  import {
    iconCheck,
    iconChevronDown,
    iconUser,
    iconUserPlus,
    iconUserX,
    iconVerifiedSeal,
  } from '../icons';

  type Props = {
    channel: FeedChannel;
    profileId?: number;
    authorHint?: FeedProfile | null;
    onMuted?: (channelId: number) => void;
    onUnmuted?: (channelId: number) => void;
  };

  let {
    channel,
    profileId = 0,
    authorHint = null,
    onMuted,
    onUnmuted,
  }: Props = $props();

  let resolvedProfileId = $state(0);
  let profile = $state<Record<string, unknown> | null>(null);
  let selfProfileId = $state(0);
  let isMyProfile = $state(false);
  let profileLoading = $state(false);
  let friends = $state<Record<string, unknown>[]>([]);
  let friendsLoading = $state(false);
  let friendBusy = $state(false);
  let muteBusy = $state(false);
  let infoOpen = $state(false);
  let moreOpen = $state(false);
  let moreX = $state(0);
  let moreY = $state(0);

  let loadGen = 0;

  const hintProfileId = $derived(
    Number(profileId || channel.blog_profile_id || authorHint?.id || 0),
  );
  const channelId = $derived(Number(channel.id ?? 0));
  const login = $derived(
    String(profile?.login ?? authorHint?.login ?? channel.title ?? '').trim() || 'Пользователь',
  );
  const avatar = $derived(
    channelAvatarUrl(String(profile?.avatar ?? authorHint?.avatar ?? channel.avatar ?? '')),
  );
  const cover = $derived(channelCoverUrl(channel.cover));
  const roles = $derived(
    Array.isArray(profile?.roles)
      ? (profile!.roles as { name?: string; color?: string }[]).filter((r) => r?.name)
      : [],
  );
  const coverStyle = $derived.by(() => {
    if (cover) return `background-image:url('${cover}')`;
    const accent = roles[0]?.color;
    if (accent) return `background:linear-gradient(155deg, ${accent} 0%, rgba(20,20,24,0.92) 78%)`;
    return undefined;
  });
  const badge = $derived(
    (profile?.badge as { image_url?: string; name?: string } | null) ?? null,
  );
  const isVerified = $derived(!!profile?.is_verified || !!channel.is_verified);
  const isOnline = $derived(!!profile?.is_online);
  const blockedByUser = $derived(isBlockedByProfile(profile));
  const countsHidden = $derived(!!profile?.is_counts_hidden);
  const friendCount = $derived(Math.max(0, Number(profile?.friend_count ?? 0)));
  const watchedCount = $derived(Math.max(0, Number(profile?.completed_count ?? 0)));
  const statusText = $derived(
    String(profile?.status ?? '').trim() || String(channel.description ?? '').trim(),
  );
  const registerLabel = $derived.by(() => {
    const ts = Number(profile?.register_date ?? 0);
    return ts > 0 ? `На проекте с ${fmtDate(ts)}` : '';
  });
  const lastOnlineLabel = $derived.by(() => {
    if (!profile || isOnline) return '';
    const ts = Number(profile.last_activity_time ?? 0);
    return ts > 0 ? fmtLastSeen(ts) : '';
  });
  const kickerLabel = $derived(isOnline ? 'В сети' : 'Пользователь');

  function ruFriendsWord(n: number): string {
    const abs = Math.abs(Math.floor(n)) % 100;
    const d = abs % 10;
    if (abs > 10 && abs < 20) return 'друзей';
    if (d === 1) return 'друг';
    if (d >= 2 && d <= 4) return 'друга';
    return 'друзей';
  }

  const statsLabel = $derived.by(() => {
    const parts: string[] = [];
    if (profile && !countsHidden && !blockedByUser) {
      parts.push(`${formatCompactCount(friendCount)} ${ruFriendsWord(friendCount)}`);
      if (watchedCount > 0) {
        parts.push(`${formatCompactCount(watchedCount)} просмотрено`);
      }
    }
    if (channel.article_count != null && parts.length < 2) {
      parts.push(`${formatCompactCount(channel.article_count)} записей`);
    }
    return parts.join(' · ');
  });

  const hasExtraFacts = $derived(
    !!lastOnlineLabel || !!registerLabel || roles.length > 0 || statusText.length > 120,
  );

  /** Можно ли увести в список друзей: профиль известен и список не скрыт. */
  const friendsOpenable = $derived(
    (resolvedProfileId > 0 || hintProfileId > 0) && !countsHidden && !blockedByUser,
  );

  /**
   * Статус дружбы: локальный ответ API перекрывает общий стор,
   * чтобы кнопка менялась сразу и здесь, и в панели профиля.
   */
  const sharedFriendStatus = $derived(
    $friendStatusById[resolvedProfileId] as number | null | undefined,
  );
  const effectiveFriendStatus = $derived(
    sharedFriendStatus !== undefined
      ? sharedFriendStatus
      : (profile?.friend_status as number | null | undefined),
  );

  const friendButton = $derived(
    resolveFriendButtonState(
      resolvedProfileId,
      selfProfileId,
      effectiveFriendStatus,
      {
        requestsDisallowed: !!profile?.is_friend_requests_disallowed,
        isBlocked: !!profile?.is_blocked,
        isMeBlocked: blockedByUser,
      },
    ),
  );

  const isAlreadyFriend = $derived(Number(effectiveFriendStatus) === 2);

  const friendButtonLabel = $derived.by(() => {
    if (friendBusy) return 'Сохранение…';
    if (isAlreadyFriend) return 'В друзьях';
    return friendButton.label;
  });

  const moreItems = $derived.by((): UiV2PopupMenuItem[] => {
    const items: UiV2PopupMenuItem[] = [];
    if (resolvedProfileId > 0) {
      items.push({ id: 'copy_profile', label: 'Скопировать ссылку на профиль' });
    }
    if (!isMyProfile && channelId > 0) {
      items.push({
        id: channel.is_muted ? 'unmute' : 'mute',
        label: channel.is_muted ? 'Показывать записи в ленте' : 'Скрыть записи в ленте',
      });
    }
    return items;
  });

  async function loadUserData(targetHintId: number, targetChannelId: number): Promise<void> {
    const gen = ++loadGen;
    profileLoading = true;
    friendsLoading = true;
    profile = null;
    friends = [];
    isMyProfile = false;
    infoOpen = false;
    moreOpen = false;

    let id = targetHintId;
    if (!(id > 0) && targetChannelId > 0) {
      try {
        const res = await window.anixApi?.channel?.info?.(targetChannelId);
        if (gen !== loadGen) return;
        const ch = (res?.channel ?? null) as FeedChannel | null;
        id = Number(ch?.blog_profile_id ?? 0);
      } catch {
        /* ignore */
      }
    }

    resolvedProfileId = id;
    if (!(id > 0) || !window.anixApi?.profile?.info) {
      profileLoading = false;
      friendsLoading = false;
      return;
    }

    try {
      const [info, self] = await Promise.all([
        window.anixApi.profile.info(id) as Promise<Record<string, unknown>>,
        window.anixApi.profile.self().catch(() => null) as Promise<Record<string, unknown> | null>,
      ]);
      if (gen !== loadGen) return;
      const resolved = resolveJacksonRefs(info);
      const p = (resolved.profile ?? null) as Record<string, unknown> | null;
      const myId = Number((self?.profile as { id?: number } | undefined)?.id ?? 0);
      selfProfileId = myId;
      profile = p;
      isMyProfile = !!info?.is_my_profile || (myId > 0 && Number(p?.id ?? id) === myId);
      profileLoading = false;

      if (!p || p.is_counts_hidden || isBlockedByProfile(p) || !window.anixApi.profile.getFriends) {
        friends = [];
        friendsLoading = false;
        return;
      }

      try {
        const fr = await window.anixApi.profile.getFriends(id, 0) as {
          content?: Record<string, unknown>[];
        };
        if (gen !== loadGen) return;
        friends = (Array.isArray(fr?.content) ? fr.content : []).slice(0, 8);
      } catch {
        if (gen !== loadGen) return;
        friends = [];
      } finally {
        if (gen === loadGen) friendsLoading = false;
      }
    } catch {
      if (gen === loadGen) {
        profileLoading = false;
        friendsLoading = false;
      }
    }
  }

  $effect(() => {
    const id = hintProfileId;
    const chId = channelId;
    void untrack(() => loadUserData(id, chId));
  });

  function openProfile(scrollToPosts = false) {
    if (resolvedProfileId > 0) {
      openProfilePanel(resolvedProfileId, { login, scrollToPosts });
    }
  }

  /** «Друзья»/«Все» в карточке — сразу список друзей, а не обзор профиля. */
  function openFriends() {
    const id = resolvedProfileId > 0 ? resolvedProfileId : hintProfileId;
    if (id > 0) {
      openProfilePanelFriends(id, { login });
    }
  }

  function openFriendProfile(friend: Record<string, unknown>) {
    const id = Number(friend.id ?? 0);
    if (id > 0) {
      openProfilePanel(id, { login: String(friend.login ?? '') });
    }
  }

  async function onFriendAction() {
    if (!requireAuth()) return;
    if (friendBusy || friendButton.disabled || friendButton.action === 'none') return;
    if (!(resolvedProfileId > 0) || !window.anixApi?.profile) return;

    friendBusy = true;
    try {
      const fn = friendButton.action === 'send'
        ? window.anixApi.profile.sendFriendRequest
        : window.anixApi.profile.removeFriendRequest;
      const res = await fn(resolvedProfileId) as { friend_status?: number | null };
      const nextStatus = res?.friend_status ?? null;
      profile = { ...(profile ?? { id: resolvedProfileId }), friend_status: nextStatus };
      setFriendStatus(resolvedProfileId, nextStatus);
      if (nextStatus === 2) showToast('Пользователь добавлен в друзья');
      else if (friendButton.action === 'send') showToast('Заявка в друзья отправлена');
      else showToast(isAlreadyFriend ? 'Удалено из друзей' : 'Заявка отменена');
    } catch {
      showToast('Не удалось обновить статус дружбы', 'err');
    } finally {
      friendBusy = false;
    }
  }

  function openMore(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    moreX = r.left + r.width / 2;
    moreY = r.bottom;
    moreOpen = !moreOpen;
  }

  async function onMoreSelect(id: string) {
    moreOpen = false;
    if (id === 'copy_profile' && resolvedProfileId > 0) {
      try {
        await navigator.clipboard.writeText(`https://anixart-app.com/profile/${resolvedProfileId}`);
        showToast('Ссылка на профиль скопирована');
      } catch {
        showToast('Не удалось скопировать ссылку', 'err');
      }
      return;
    }
    if ((id === 'mute' || id === 'unmute') && channelId > 0 && !muteBusy) {
      if (!requireAuth()) return;
      const fn = id === 'mute' ? window.anixApi?.channel?.mute : window.anixApi?.channel?.unmute;
      if (!fn) return;
      muteBusy = true;
      try {
        await fn(channelId);
        if (id === 'mute') {
          onMuted?.(channelId);
          showToast('Записи пользователя скрыты из ленты');
        } else {
          onUnmuted?.(channelId);
          showToast('Записи пользователя снова в ленте');
        }
      } catch {
        showToast('Не удалось обновить настройки ленты', 'err');
      } finally {
        muteBusy = false;
      }
    }
  }
  function previewCover(e: MouseEvent) {
    if (!cover) return;
    e.preventDefault();
    e.stopPropagation();
    openFeedMediaLightbox([{ url: cover, kind: 'image' }], 0, e.currentTarget as HTMLElement);
  }

  function onAvatarClick(e: MouseEvent) {
    if (avatar) {
      e.preventDefault();
      e.stopPropagation();
      openFeedMediaLightbox([{ url: avatar, kind: 'image' }], 0, e.currentTarget as HTMLElement);
      return;
    }
    openProfile(false);
  }
</script>

<div class="feed-group feed-group--user">
  <header class="feed-group__hero">
    {#if cover}
      <button
        type="button"
        class="feed-group__cover feed-group__cover--clickable"
        style={coverStyle}
        aria-label={`Открыть обложку ${login}`}
        onclick={previewCover}
      ></button>
    {:else}
      <div
        class="feed-group__cover"
        class:feed-group__cover--empty={!roles[0]?.color}
        style={coverStyle}
        aria-hidden="true"
      ></div>
    {/if}
    <div class="feed-group__body">
      <button
        type="button"
        class="feed-group__avatar feed-user__avatar-btn"
        class:feed-group__avatar--clickable={!!avatar}
        class:feed-group__avatar--empty={!avatar}
        style={avatar ? `background-image:url('${avatar}')` : undefined}
        aria-label={avatar ? `Открыть аватарку ${login}` : `Открыть профиль ${login}`}
        onclick={onAvatarClick}
      >
        {#if isOnline}
          <span class="feed-user__online-dot" aria-hidden="true"></span>
        {/if}
      </button>

      <p class="feed-group__kicker" class:feed-user__kicker--online={isOnline}>
        {kickerLabel}
      </p>

      <h2 class="feed-group__title feed-user__title">
        <button
          type="button"
          class="feed-user__title-btn"
          onclick={() => openProfile(false)}
        >
          {login}
        </button>
        {#if badge?.image_url}
          <UserBadge url={badge.image_url} name={badge.name} size="sm" />
        {/if}
        {#if resolvedProfileId > 0}
          <AppBadges userId={resolvedProfileId} size="sm" />
        {/if}
        {#if isVerified}
          <span class="uiv2-feed-post__verified" title="Подтверждённый профиль" aria-hidden="true">
            {@html iconVerifiedSeal(16)}
          </span>
        {/if}
      </h2>

      {#if statsLabel}
        <p class="feed-group__stats">{statsLabel}</p>
      {/if}

      {#if statusText}
        <p class="feed-group__text" class:feed-group__text--clamp={!infoOpen}>
          {statusText}
        </p>
      {:else if !profileLoading}
        <p class="feed-group__text feed-group__text--muted">Статус не указан.</p>
      {/if}

      {#if infoOpen}
        {#if roles.length > 0}
          <div class="feed-user__roles">
            {#each roles as role (role.name)}
              <span
                class="feed-user__role"
                style={role.color ? `--role-c:${role.color}` : undefined}
              >
                {role.name}
              </span>
            {/each}
          </div>
        {/if}
        {#if lastOnlineLabel || registerLabel}
          <ul class="feed-group__facts">
            {#if lastOnlineLabel}
              <li>{lastOnlineLabel}</li>
            {/if}
            {#if registerLabel}
              <li>{registerLabel}</li>
            {/if}
          </ul>
        {/if}
      {/if}

      {#if hasExtraFacts}
        <button
          type="button"
          class="feed-group__more-info"
          aria-expanded={infoOpen}
          onclick={() => { infoOpen = !infoOpen; }}
        >
          {infoOpen ? 'Свернуть' : 'Подробнее'}
        </button>
      {/if}

      {#if !isMyProfile && friendButton.label === 'Принять заявку'}
        <p class="feed-user__friend-hint">Отправил(а) вам заявку в друзья</p>
      {/if}

      <div
        class="feed-group__actions feed-user__actions"
        class:feed-user__actions--self={isMyProfile}
      >
        {#if isMyProfile}
          <button
            type="button"
            class="feed-group__action feed-group__action--accent"
            onclick={() => openProfile(false)}
          >
            <span class="feed-group__action-ico" aria-hidden="true">{@html iconUser(15)}</span>
            <span>Открыть профиль</span>
          </button>
        {:else}
          <button
            type="button"
            class="feed-group__action feed-group__action--accent"
            title={isAlreadyFriend ? 'Удалить из друзей' : friendButton.label}
            disabled={friendBusy || friendButton.disabled || profileLoading || !(resolvedProfileId > 0)}
            onclick={() => void onFriendAction()}
          >
            <span class="feed-group__action-ico" aria-hidden="true">
              {#if isAlreadyFriend}
                {@html iconCheck(15)}
              {:else if friendButton.action === 'remove'}
                {@html iconUserX(15)}
              {:else}
                {@html iconUserPlus(15)}
              {/if}
            </span>
            <span>{friendButtonLabel}</span>
          </button>
          <button
            type="button"
            class="feed-group__action"
            disabled={!(resolvedProfileId > 0)}
            onclick={() => openProfile(false)}
          >
            <span class="feed-group__action-ico" aria-hidden="true">{@html iconUser(15)}</span>
            <span>Профиль</span>
          </button>
        {/if}

        {#if moreItems.length > 0}
          <button
            type="button"
            class="feed-group__action"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onclick={openMore}
          >
            <span>Ещё</span>
            <span class="feed-group__action-ico" aria-hidden="true">{@html iconChevronDown(14)}</span>
          </button>
        {/if}
      </div>
    </div>
  </header>

  <section class="feed-group__card">
    <h3 class="feed-group__card-title-row">
      <button
        type="button"
        class="feed-group__card-head"
        class:feed-group__card-head--link={friendsOpenable}
        disabled={!friendsOpenable}
        aria-label={`Открыть друзей ${login}`}
        onclick={openFriends}
      >
        Друзья
        {#if profile && !countsHidden && !blockedByUser}
          <span class="feed-group__count">{formatCompactCount(friendCount)}</span>
        {/if}
      </button>
      {#if resolvedProfileId > 0 && !countsHidden && !blockedByUser && friendCount > 0}
        <button
          type="button"
          class="feed-group__all"
          onclick={openFriends}
        >
          Все
        </button>
      {/if}
    </h3>
    {#if blockedByUser}
      <p class="feed-group__text feed-group__text--muted">
        Пользователь ограничил доступ к профилю.
      </p>
    {:else if countsHidden}
      <p class="feed-group__text feed-group__text--muted">
        Список друзей скрыт.
      </p>
    {:else if friendsLoading && friends.length === 0}
      <p class="feed-group__text feed-group__text--muted">
        Загрузка…
      </p>
    {:else if friends.length > 0}
      <ul class="feed-group__people">
        {#each friends as friend, i (friend.id ?? i)}
          {@const fid = Number(friend.id ?? 0)}
          {@const fname = String(friend.login ?? '').trim() || 'Пользователь'}
          <li>
            <button
              type="button"
              class="feed-group__person"
              onclick={() => openFriendProfile(friend)}
            >
              <span class="feed-group__avatar-clip">
                <UserAvatar src={channelAvatarUrl(String(friend.avatar ?? ''))} label={fname} />
              </span>
              <span class="feed-group__person-name">
                {fname}
                {#if fid > 0}
                  <AppBadges userId={fid} size="xs" />
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="feed-group__text feed-group__text--muted">
        Друзей пока нет.
      </p>
    {/if}
  </section>
</div>

<UiV2PopupMenu
  open={moreOpen}
  x={moreX}
  y={moreY}
  placement="anchor"
  items={moreItems}
  onClose={() => { moreOpen = false; }}
  onSelect={onMoreSelect}
/>
