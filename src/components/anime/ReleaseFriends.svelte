<script lang="ts">
  import { uiDuration } from '../../utils/ui-motion';
  import { tick } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';
  import { fade } from 'svelte/transition';
  import UserBadge from '../UserBadge.svelte';
  import AppBadges from '../AppBadges.svelte';
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';
  import { iconBookmark, iconLayoutGrid, iconTags, iconType } from '../uikit-v3/icons';
  import { resolveCdnAssetUrl } from '../../utils/posterUrl';
  import {
    getReleaseFriendsLayout,
    getReleaseFriendsSort,
    setReleaseFriendsLayout,
    setReleaseFriendsSort,
  } from '../../prefs';

  export type UiReleaseFriendStatus =
    | 'watching'
    | 'planned'
    | 'completed'
    | 'on_hold'
    | 'dropped';

  export type UiReleaseFriend = {
    id: number;
    login: string;
    avatar?: string;
    isOnline?: boolean;
    badgeUrl?: string | null;
    badgeName?: string;
    status: UiReleaseFriendStatus;
  };

  export type UiReleaseFriendsSort = 'status' | 'nickname';
  export type UiReleaseFriendsLayout = 'grid' | 'mini';

  export const UI_RELEASE_FRIEND_STATUSES: {
    id: UiReleaseFriendStatus;
    label: string;
    color: string;
  }[] = [
    { id: 'watching', label: 'Смотрю', color: '#6fa873' },
    { id: 'planned', label: 'В планах', color: '#a76fac' },
    { id: 'completed', label: 'Просмотрено', color: '#6974ac' },
    { id: 'on_hold', label: 'Отложено', color: '#d29742' },
    { id: 'dropped', label: 'Брошено', color: '#c24e4d' },
  ];

  type Props = {
    friends?: UiReleaseFriend[];
    idle?: boolean;
    hideHeaderTitle?: boolean;
    scanning?: boolean;
    checkedCount?: number;
    friendsTotal?: number;
    onLoadRequest?: () => void;
    onSortChange?: (id: UiReleaseFriendsSort) => void;
    onLayoutChange?: (id: UiReleaseFriendsLayout) => void;
    onFriendClick?: (id: number, event: MouseEvent) => void;
    class?: string;
  };

  let {
    friends = [],
    idle = false,
    hideHeaderTitle = false,
    scanning = false,
    checkedCount = 0,
    friendsTotal = 0,
    onLoadRequest,
    onSortChange,
    onLayoutChange,
    onFriendClick,
    class: className = '',
  }: Props = $props();

  let appeared = $state(new Set<number>());
  let sort = $state<UiReleaseFriendsSort>(getReleaseFriendsSort());
  let layout = $state<UiReleaseFriendsLayout>(getReleaseFriendsLayout());

  const statusCounts = $derived(
    UI_RELEASE_FRIEND_STATUSES.map((row) => ({
      ...row,
      count: friends.filter((f) => f.status === row.id).length,
    })),
  );

  const visibleStatusCounts = $derived(statusCounts.filter((row) => row.count > 0));

  const statusOrder = $derived(
    Object.fromEntries(UI_RELEASE_FRIEND_STATUSES.map((row, i) => [row.id, i])),
  );

  const shownFriends = $derived.by(() => {
    const list = [...friends];
    if (sort === 'nickname') {
      list.sort((a, b) => a.login.localeCompare(b.login, 'ru'));
    } else {
      list.sort((a, b) => {
        const byStatus = (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99);
        if (byStatus !== 0) return byStatus;
        return a.login.localeCompare(b.login, 'ru');
      });
    }
    return list;
  });

  let listFading = $state(false);
  let displayedLayout = $state(getReleaseFriendsLayout());

  const skeletonCount = $derived(
    scanning ? (friends.length === 0 ? (displayedLayout === 'mini' ? 5 : 3) : 1) : 0,
  );

  const scanLabel = $derived(`ищем… ${checkedCount}/${friendsTotal || '…'}`);

  const showStats = $derived(!idle && (scanning || friends.length > 0));

  $effect(() => {
    if (friends.length === 0) appeared = new Set();
  });

  $effect(() => {
    const onSort = (event: Event) => {
      const id = (event as CustomEvent<{ sort?: UiReleaseFriendsSort }>).detail?.sort;
      if (id !== 'status' && id !== 'nickname') return;
      if (id === sort) return;
      sort = id;
    };
    const onLayout = (event: Event) => {
      const id = (event as CustomEvent<{ layout?: UiReleaseFriendsLayout }>).detail?.layout;
      if (id !== 'grid' && id !== 'mini') return;
      if (id === layout) return;
      layout = id;
    };
    window.addEventListener('anix:releaseFriendsSortChanged', onSort);
    window.addEventListener('anix:releaseFriendsLayoutChanged', onLayout);
    return () => {
      window.removeEventListener('anix:releaseFriendsSortChanged', onSort);
      window.removeEventListener('anix:releaseFriendsLayoutChanged', onLayout);
    };
  });

  $effect(() => {
    const next = layout;
    if (next === displayedLayout) return;
    if (prefersReducedMotion()) {
      displayedLayout = next;
      return;
    }
    listFading = true;
    const timer = window.setTimeout(() => {
      displayedLayout = next;
      void tick().then(() => {
        requestAnimationFrame(() => {
          listFading = false;
        });
      });
    }, 160);
    return () => window.clearTimeout(timer);
  });

  function friendWord(n: number): string {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'друг';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'друга';
    return 'друзей';
  }

  function statusLabel(status: UiReleaseFriendStatus): string {
    return UI_RELEASE_FRIEND_STATUSES.find((s) => s.id === status)?.label ?? status;
  }

  function statusColor(status: UiReleaseFriendStatus): string {
    return UI_RELEASE_FRIEND_STATUSES.find((s) => s.id === status)?.color ?? 'var(--ui-muted)';
  }

  function avatarUrl(avatar: string | undefined): string {
    return avatar ? resolveCdnAssetUrl(avatar.trim()) : '';
  }

  function prefersReducedMotion(): boolean {
    if (import.meta.env.VITE_TV_MODE === '1') return true;
    return typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function requestSort(id: UiReleaseFriendsSort) {
    if (id === sort) return;
    sort = id;
    setReleaseFriendsSort(id);
    onSortChange?.(id);
  }

  function requestLayout(id: UiReleaseFriendsLayout) {
    if (id === layout || listFading) return;
    layout = id;
    setReleaseFriendsLayout(id);
    onLayoutChange?.(id);
  }

  function markAppeared(id: number) {
    if (appeared.has(id)) return;
    appeared = new Set(appeared).add(id);
  }

  function onSlotAnimEnd(id: number, event: AnimationEvent) {
    if (event.target !== event.currentTarget) return;
    markAppeared(id);
  }

  function slotStyle(friend: UiReleaseFriend): string {
    return displayedLayout === 'mini' ? `--mini-status:${statusColor(friend.status)}` : '';
  }
</script>

<section data-ukv3="ReleaseFriends" class="ui-release-friends {className}" aria-label="Друзья">
  {#if !hideHeaderTitle || !idle}
    <header class="ui-release-friends__head">
      {#if !hideHeaderTitle}
        <div class="ui-release-friends__title-row">
          <h2 class="ui-release-friends__title">Друзья</h2>
          {#if friends.length > 0}
            <span class="ui-release-friends__count">
              {friends.length} {friendWord(friends.length)}
            </span>
          {/if}
        </div>
      {/if}

      {#if !idle}
        <div class="ui-release-friends__toolbar">
      <div class="ui-release-friends__sort">
        <span class="ui-release-friends__sort-label">Сортировать по</span>
        <div class="ui-release-friends__btns" role="group" aria-label="Сортировать по">
          <button
            type="button"
            class="ui-release-friends__icon-btn ui-release-friends__icon-btn--label"
            class:ui-release-friends__icon-btn--on={sort === 'status'}
            aria-pressed={sort === 'status'}
            onclick={() => requestSort('status')}
          >
            {@html iconBookmark(16)}
            Статусу
          </button>
          <button
            type="button"
            class="ui-release-friends__icon-btn ui-release-friends__icon-btn--label"
            class:ui-release-friends__icon-btn--on={sort === 'nickname'}
            aria-pressed={sort === 'nickname'}
            onclick={() => requestSort('nickname')}
          >
            {@html iconType(16)}
            Никнейму
          </button>
        </div>
      </div>
      <div class="ui-release-friends__btns" role="group" aria-label="Вид списка">
        <button
          type="button"
          class="ui-release-friends__icon-btn"
          class:ui-release-friends__icon-btn--on={layout === 'grid'}
          aria-label="Сетка"
          aria-pressed={layout === 'grid'}
          title="Сетка"
          onclick={() => requestLayout('grid')}
        >
          {@html iconLayoutGrid(16)}
        </button>
        <button
          type="button"
          class="ui-release-friends__icon-btn"
          class:ui-release-friends__icon-btn--on={layout === 'mini'}
          aria-label="Мини"
          aria-pressed={layout === 'mini'}
          title="Мини"
          onclick={() => requestLayout('mini')}
        >
          {@html iconTags(16)}
        </button>
      </div>
        </div>
      {/if}
    </header>
  {/if}

  {#if idle}
    <div class="ui-release-friends__idle">
      <button
        type="button"
        class="ui-release-friends__load-btn"
        onclick={() => onLoadRequest?.()}
      >
        Загрузить список
      </button>
      <span class="ui-release-friends__idle-hint">
        Проверим списки друзей для этого тайтла по нажатию
      </span>
    </div>
  {:else if showStats}
    <div class="ui-release-friends__stats">
      <div
        class="ui-release-friends__bar"
        class:ui-release-friends__bar--empty={friends.length === 0}
        aria-hidden="true"
      >
        {#each statusCounts as row (row.id)}
          <span
            class="ui-release-friends__bar-seg"
            style={`width:${friends.length ? (row.count / friends.length) * 100 : 0}%;background:${row.color}`}
          ></span>
        {/each}
      </div>
      {#if visibleStatusCounts.length > 0}
        <ul class="ui-release-friends__legend">
          {#each visibleStatusCounts as row (row.id)}
            <li class="ui-release-friends__legend-item" transition:fade={{ duration: uiDuration(180) }}>
              <i class="ui-release-friends__dot" style={`background:${row.color}`}></i>
              {row.label} — {row.count}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#if !idle && (shownFriends.length > 0 || scanning)}
    <ul
      class="ui-release-friends__list"
      class:ui-release-friends__list--grid={displayedLayout === 'grid'}
      class:ui-release-friends__list--mini={displayedLayout === 'mini'}
      class:ui-release-friends__list--fading={listFading}
    >
      {#each shownFriends as friend, index (friend.id)}
        <li
          class="ui-release-friends__slot"
          class:ui-release-friends__slot--in={!appeared.has(friend.id)}
          style={`--enter-i:${index};${slotStyle(friend)}`}
          animate:flip={{ duration: listFading || prefersReducedMotion() ? 0 : 280, easing: cubicOut }}
          onanimationend={(event) => onSlotAnimEnd(friend.id, event)}
        >
          <button
            type="button"
            class="ui-release-friends__item"
            class:ui-release-friends__item--mini={displayedLayout === 'mini'}
            aria-label={`${friend.login || `id ${friend.id}`}, ${statusLabel(friend.status)}${friend.isOnline ? ', онлайн' : ''}`}
            onclick={(event) => onFriendClick?.(friend.id, event)}
          >
            {#if displayedLayout === 'mini'}
              {#if friend.isOnline}
                <span class="ui-release-friends__mini-online" aria-hidden="true"></span>
              {/if}
            {:else}
              <span
                class="ui-release-friends__av"
                class:ui-release-friends__av--img={!!friend.avatar}
                class:ui-release-friends__av--online={!!friend.isOnline}
                style={friend.avatar ? `background-image:url('${avatarUrl(friend.avatar)}')` : ''}
              ></span>
            {/if}
            <span class="ui-release-friends__meta">
              <span class="ui-release-friends__name-row">
                <span class="ui-release-friends__login">{friend.login || `id ${friend.id}`}</span>
                <UserBadge
                  class="ui-release-friends__badge"
                  url={friend.badgeUrl}
                  name={friend.badgeName}
                  profileId={friend.id}
                  size="sm"
                />
                <AppBadges userId={friend.id} size="sm" class="ui-release-friends__badge" />
              </span>
              {#if displayedLayout !== 'mini'}
                <span class="ui-release-friends__status ui-release-friends__status--{friend.status}">
                  {statusLabel(friend.status)}
                </span>
              {/if}
            </span>
          </button>
        </li>
      {/each}

      {#each Array.from({ length: skeletonCount }, (_, i) => i) as i (`skel-${displayedLayout}-${i}`)}
        <li
          class="ui-release-friends__slot ui-release-friends__slot--skel"
          class:ui-release-friends__slot--skel-mini={displayedLayout === 'mini'}
          class:ui-release-friends__slot--skel-scan={i === 0}
          aria-hidden={i !== 0}
          style={`--enter-i:${shownFriends.length + i}`}
        >
          {#if displayedLayout === 'mini'}
            {#if i === 0}
              <span class="ui-release-friends__skel-chip ui-release-friends__skel-chip--label">
                <span class="ui-release-friends__scan" aria-live="polite">{scanLabel}</span>
              </span>
            {:else}
              <UiSkeleton rounded="sm" class="ui-release-friends__skel-chip" />
            {/if}
          {:else if i === 0}
            <div class="ui-release-friends__skel-row">
              <UiSkeleton rounded="full" class="ui-release-friends__skel-av" />
              <span class="ui-release-friends__skel-lines">
                <span class="ui-release-friends__scan" aria-live="polite">{scanLabel}</span>
                <UiSkeleton rounded="sm" class="ui-release-friends__skel-line ui-release-friends__skel-line--sm" />
              </span>
            </div>
          {:else}
            <div class="ui-release-friends__skel-row">
              <UiSkeleton rounded="full" class="ui-release-friends__skel-av" />
              <span class="ui-release-friends__skel-lines">
                <UiSkeleton rounded="sm" class="ui-release-friends__skel-line" />
                <UiSkeleton rounded="sm" class="ui-release-friends__skel-line ui-release-friends__skel-line--sm" />
              </span>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if !idle}
    <p class="ui-release-friends__hint">Ваши друзья еще не смотрели это тайтл</p>
  {/if}
</section>

<style>
  .ui-release-friends {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    color: var(--ui-text);
    font-family: var(--ui-font);
  }

  .ui-release-friends__head {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .ui-release-friends__title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.45rem 0.7rem;
  }

  .ui-release-friends__title {
    margin: 0;
    font-size: 1.15rem;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .ui-release-friends__count {
    font-size: 0.92rem;
    font-weight: 600;
    color: var(--ui-muted);
    font-variant-numeric: tabular-nums;
  }

  .ui-release-friends__idle {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem 0.9rem;
  }

  .ui-release-friends__load-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.5rem 0.95rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--ui-text) 9%, transparent);
    color: var(--ui-text);
    font: inherit;
    font-size: 0.86rem;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.16s ease, color 0.16s ease;
  }

  .ui-release-friends__load-btn:hover {
    background: color-mix(in srgb, var(--ui-accent) 20%, transparent);
    color: var(--ui-accent);
  }

  .ui-release-friends__load-btn:active {
    background: color-mix(in srgb, var(--ui-accent) 28%, transparent);
  }

  .ui-release-friends__idle-hint {
    font-size: 0.84rem;
    color: var(--ui-muted);
  }

  .ui-release-friends__scan {
    font-size: 0.82rem;
    font-weight: 500;
    color: var(--ui-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .ui-release-friends__toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .ui-release-friends__sort {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.55rem;
  }

  .ui-release-friends__sort-label {
    font-size: 0.78rem;
    color: var(--ui-muted);
  }

  .ui-release-friends__btns {
    display: flex;
    gap: 0.15rem;
  }

  .ui-release-friends__icon-btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    width: 1.85rem;
    height: 1.85rem;
    padding: 0;
    border: none;
    border-radius: var(--ui-radius-xs);
    background: transparent;
    color: var(--ui-muted);
    font: inherit;
    cursor: pointer;
    transition: background 0.22s ease, color 0.22s ease;
  }

  .ui-release-friends__icon-btn--label {
    width: auto;
    padding: 0 0.55rem 0 0.4rem;
    font-size: 0.78rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .ui-release-friends__icon-btn--on {
    color: var(--ui-text);
    background: var(--ui-hover-bg);
  }

  .ui-release-friends__icon-btn:hover {
    color: var(--ui-text);
  }

  .ui-release-friends__icon-btn:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--ui-accent) 55%, transparent);
    outline-offset: 2px;
  }

  .ui-release-friends__stats {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .ui-release-friends__bar {
    display: flex;
    height: 6px;
    overflow: hidden;
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface-raised);
  }

  .ui-release-friends__bar--empty {
    background: linear-gradient(
      90deg,
      var(--ui-skeleton-base) 0%,
      var(--ui-skeleton-highlight) 50%,
      var(--ui-skeleton-base) 100%
    );
    background-size: 200% 100%;
    animation: ui-rf-shimmer 1.35s ease-in-out infinite;
  }

  .ui-release-friends__bar-seg {
    display: block;
    height: 100%;
    min-width: 0;
    flex: 0 0 auto;
    transition: width 0.48s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .ui-release-friends__legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ui-release-friends__legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.78rem;
    color: var(--ui-muted);
    font-variant-numeric: tabular-nums;
  }

  .ui-release-friends__dot {
    width: 0.55rem;
    height: 0.55rem;
    border-radius: var(--ui-radius-xs);
    flex-shrink: 0;
  }

  .ui-release-friends__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.35rem;
    overflow: clip;
    isolation: isolate;
    transition: opacity 0.16s ease;
  }

  .ui-release-friends__list--fading {
    opacity: 0;
    pointer-events: none;
  }

  .ui-release-friends__list--grid {
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  }

  .ui-release-friends__list--mini {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .ui-release-friends__slot {
    min-width: 0;
  }

  .ui-release-friends__slot--in {
    animation: ui-rf-enter 0.46s cubic-bezier(0.22, 1, 0.36, 1) both;
    animation-delay: calc(var(--enter-i, 0) * 42ms);
  }

  .ui-release-friends__slot--skel {
    animation: ui-rf-enter 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
    animation-delay: calc(var(--enter-i, 0) * 42ms);
  }

  .ui-release-friends__item {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    padding: 0.45rem 0.5rem;
    border: none;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 0.2s ease;
  }

  .ui-release-friends__item:hover {
    background: var(--ui-hover-bg);
  }

  .ui-release-friends__item:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--ui-accent) 55%, transparent);
    outline-offset: 2px;
  }

  .ui-release-friends__item--mini {
    width: auto;
    gap: 0.35rem;
    padding: 0.22rem 0.5rem;
    border: none;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-surface-2, var(--ui-surface-raised));
  }

  .ui-release-friends__item--mini:has(.ui-release-friends__mini-online) {
    padding-left: 0.38rem;
  }

  .ui-release-friends__mini-online {
    flex-shrink: 0;
    width: 0.45rem;
    height: 0.45rem;
    border-radius: var(--ui-radius-sm);
    background: #22c55e;
  }

  .ui-release-friends__item--mini:hover {
    background: color-mix(in srgb, var(--mini-status) 14%, var(--ui-surface-2, var(--ui-surface-raised)));
  }

  .ui-release-friends__item--mini:focus-visible {
    outline-color: var(--mini-status);
  }

  .ui-release-friends__item--mini .ui-release-friends__meta {
    gap: 0;
  }

  .ui-release-friends__item--mini .ui-release-friends__login {
    font-size: 0.82rem;
    font-weight: 600;
  }

  .ui-release-friends__item--mini .ui-release-friends__name-row :global(.user-badge) {
    width: 0.85rem;
    height: 0.85rem;
  }

  .ui-release-friends__av {
    position: relative;
    flex-shrink: 0;
    width: 40px;
    height: 40px;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-surface-raised) center / cover no-repeat;
  }

  .ui-release-friends__av--online::after {
    content: '';
    position: absolute;
    right: 0;
    bottom: 0;
    width: 10px;
    height: 10px;
    border-radius: var(--ui-radius-sm);
    background: #22c55e;
    border: 2px solid var(--ui-canvas);
    box-sizing: border-box;
  }

  .ui-release-friends__meta {
    display: flex;
    flex-direction: column;
    gap: 0.12rem;
    min-width: 0;
  }

  .ui-release-friends__name-row {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
    max-width: 100%;
  }

  .ui-release-friends__login {
    font-size: 0.92rem;
    font-weight: 650;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ui-release-friends__name-row :global(.user-badge) {
    flex-shrink: 0;
    width: 1rem;
    height: 1rem;
  }

  .ui-release-friends__status {
    font-size: 0.78rem;
    font-weight: 500;
    color: var(--ui-muted);
  }

  .ui-release-friends__status--watching { color: #6fa873; }
  .ui-release-friends__status--planned { color: #a76fac; }
  .ui-release-friends__status--completed { color: #6974ac; }
  .ui-release-friends__status--on_hold { color: #d29742; }
  .ui-release-friends__status--dropped { color: #c24e4d; }

  .ui-release-friends__hint {
    margin: 0;
    font-size: 0.88rem;
    color: var(--ui-muted);
  }

  .ui-release-friends__skel-row {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.45rem 0.5rem;
  }

  .ui-release-friends__slot--skel-mini {
    display: flex;
  }

  :global(.ui-release-friends__skel-av) {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
  }

  .ui-release-friends__skel-lines {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
    flex: 1;
  }

  :global(.ui-release-friends__skel-line) {
    width: 72%;
    height: 0.72rem;
  }

  :global(.ui-release-friends__skel-line--sm) {
    width: 44%;
    height: 0.58rem;
  }

  :global(.ui-release-friends__skel-chip) {
    width: 5.6rem;
    height: 1.65rem;
  }

  .ui-release-friends__skel-chip--label {
    display: inline-flex;
    align-items: center;
    width: auto;
    min-width: 5.6rem;
    padding: 0 0.55rem;
    border-radius: var(--ui-radius-xs);
    background: linear-gradient(
      90deg,
      var(--ui-skeleton-base) 0%,
      var(--ui-skeleton-highlight) 50%,
      var(--ui-skeleton-base) 100%
    );
    background-size: 200% 100%;
    animation: ui-rf-shimmer 1.35s ease-in-out infinite;
  }

  .ui-release-friends__slot--skel-mini:nth-child(3n) :global(.ui-release-friends__skel-chip) {
    width: 4.4rem;
  }

  .ui-release-friends__slot--skel-mini:nth-child(3n + 1) :global(.ui-release-friends__skel-chip) {
    width: 7.2rem;
  }

  @keyframes ui-rf-enter {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes ui-rf-shimmer {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }

  @media (prefers-reduced-motion: reduce) {
    .ui-release-friends__slot--in,
    .ui-release-friends__slot--skel,
    .ui-release-friends__bar--empty,
    .ui-release-friends__skel-chip--label {
      animation: none;
    }

    .ui-release-friends__bar-seg,
    .ui-release-friends__icon-btn,
    .ui-release-friends__item,
    .ui-release-friends__list {
      transition: none;
    }
  }
</style>
