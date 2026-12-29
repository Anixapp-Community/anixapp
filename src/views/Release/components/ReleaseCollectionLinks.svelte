<script lang="ts">
  import { uiDuration } from '../../../utils/ui-motion';
  /**
   * Строки под связанными релизами (как в Anixart 11): «Значки», «Показать в коллекциях»,
   * «Добавить к себе в коллекцию» и раскрываемый блок «Друзья».
   */
  import { onMount, onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { navigate } from '../../../stores/navigation';
  import { isAuthenticated, requireAuth } from '../../../stores/auth';
  import { handleUserProfileClick } from '../../../stores/user-profile';
  import UserBadge from '../../../components/UserBadge.svelte';
  import ReleaseFriends from '../../../components/anime/ReleaseFriends.svelte';
  import {
    iconChevronDown,
    iconChevronRight,
    iconPlus,
  } from '../../../components/uikit-v3/icons';
  import type { ApiBadge } from '../../../types/api';
  import { badgeImage } from '../../../utils/badge-collection';
  import {
    watchFriendsForRelease,
    type FriendReleaseMatch,
    type FriendsReleaseLookupState,
  } from '../../../services/friends-release-index';
  import ReleaseBadgesSheet from './ReleaseBadgesSheet.svelte';
  import ReleaseAddToCollectionSheet from './ReleaseAddToCollectionSheet.svelte';

  interface Props {
    releaseId: number;
    release: Record<string, unknown>;
  }

  let { releaseId, release }: Props = $props();

  let badgesOpen = $state(false);
  let addOpen = $state(false);

  // Раскрываемый блок «Друзья» с остановкой загрузки при скрытии
  let auth = $state(get(isAuthenticated));
  let friendsOpen = $state(false);
  let friendsMatches = $state<FriendReleaseMatch[]>([]);
  let friendsScanning = $state(false);
  let friendsTotal = $state(0);
  let friendsCheckedCount = $state(0);
  let friendsDone = $state(false);
  let abortFriendsWatch: (() => void) | null = null;
  let unsubAuth: (() => void) | null = null;

  const isDeleted = $derived(!!release.is_deleted);
  const badgeCount = $derived(Math.max(0, Number(release.badge_count) || 0));
  const badgesPreview = $derived(
    ((release.badges_preview ?? []) as ApiBadge[])
      .filter((b) => b && Number(b.id) > 0)
      .slice(0, 3),
  );
  const collectionCount = $derived(Math.max(0, Number(release.collection_count) || 0));
  const showBadges = $derived(badgeCount > 0 && !isDeleted);

  function formatCount(n: number): string {
    return n.toLocaleString('ru-RU');
  }

  function pluralRu(n: number, one: string, few: string, many: string): string {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
  }

  function openAdd() {
    if (!requireAuth()) return;
    addOpen = true;
  }

  function stopFriendsWatch() {
    abortFriendsWatch?.();
    abortFriendsWatch = null;
    friendsScanning = false;
  }

  function resetFriendsState() {
    stopFriendsWatch();
    friendsOpen = false;
    friendsMatches = [];
    friendsTotal = 0;
    friendsCheckedCount = 0;
    friendsDone = false;
  }

  function applyFriendsState(state: FriendsReleaseLookupState) {
    friendsMatches = state.matches;
    friendsScanning = state.scanning;
    friendsTotal = state.friendsTotal;
    friendsCheckedCount = state.checkedCount;
    if (!state.scanning) friendsDone = true;
  }

  function startFriendsWatch(id: number) {
    if (!auth || !id) return;
    stopFriendsWatch();
    friendsDone = false;
    friendsScanning = true;
    abortFriendsWatch = watchFriendsForRelease(id, applyFriendsState).abort;
  }

  function toggleFriends() {
    if (!auth) return;
    if (friendsOpen) {
      friendsOpen = false;
      stopFriendsWatch();
    } else {
      friendsOpen = true;
      if (!friendsDone) {
        startFriendsWatch(releaseId);
      }
    }
  }

  onMount(() => {
    unsubAuth = isAuthenticated.subscribe((ok) => {
      auth = ok;
      if (!ok) {
        resetFriendsState();
      }
    });
  });

  onDestroy(() => {
    stopFriendsWatch();
    unsubAuth?.();
  });

  $effect(() => {
    void releaseId;
    resetFriendsState();
  });

  // Кнопка «+» в верхней панели мобильной версии лежит вне страницы
  $effect(() => {
    window.addEventListener('anix:release-add-to-collection', openAdd);
    return () => window.removeEventListener('anix:release-add-to-collection', openAdd);
  });
</script>

<div class="release-page__section release-links">
  <div class="release-links__list">
    {#if showBadges}
      <button type="button" class="release-links__segment release-links__row" onclick={() => (badgesOpen = true)}>
        <span class="release-links__text">
          <span class="release-links__title">Значки</span>
          <span class="release-links__subtitle">
            {formatCount(badgeCount)} {pluralRu(badgeCount, 'значок', 'значка', 'значков')}
          </span>
        </span>
        <span class="release-links__end">
          {#if badgesPreview.length}
            <span class="release-links__badges" aria-hidden="true">
              {#each badgesPreview as badge (badge.id)}
                <UserBadge url={badgeImage(badge, 'static')} name={badge.name} size="md" showTooltip={false} />
              {/each}
            </span>
          {/if}
          <span class="release-links__icon" aria-hidden="true">{@html iconChevronRight(20)}</span>
        </span>
      </button>
    {/if}

    <button
      type="button"
      class="release-links__segment release-links__row"
      onclick={() => navigate(`/release/${releaseId}/collections`)}
    >
      <span class="release-links__text">
        <span class="release-links__title">В коллекциях</span>
        {#if collectionCount > 0}
          <span class="release-links__subtitle">
            {formatCount(collectionCount)} {pluralRu(collectionCount, 'коллекция', 'коллекции', 'коллекций')}
          </span>
        {/if}
      </span>
      <span class="release-links__end">
        <span class="release-links__icon" aria-hidden="true">{@html iconChevronRight(20)}</span>
      </span>
    </button>

    <button type="button" class="release-links__segment release-links__row" onclick={openAdd}>
      <span class="release-links__text">
        <span class="release-links__title">Добавить в свою коллекцию</span>
      </span>
      <span class="release-links__end">
        <span class="release-links__icon" aria-hidden="true">{@html iconPlus(20)}</span>
      </span>
    </button>

    {#if auth}
      <div
        class="release-links__segment release-links__friends-card"
        class:release-links__friends-card--open={friendsOpen}
      >
        <button
          type="button"
          class="release-links__friends-toggle"
          aria-expanded={friendsOpen}
          onclick={toggleFriends}
        >
          <span class="release-links__text">
            <span class="release-links__title">Друзья</span>
            <span class="release-links__subtitle">
              {#if friendsScanning}
                {#if friendsMatches.length > 0}
                  {formatCount(friendsMatches.length)} {pluralRu(friendsMatches.length, 'друг', 'друга', 'друзей')} · проверяем {friendsCheckedCount}/{friendsTotal || '…'}
                {:else}
                  Проверяем списки · {friendsCheckedCount}/{friendsTotal || '…'}
                {/if}
              {:else if friendsMatches.length > 0 || friendsDone}
                {formatCount(friendsMatches.length)} {pluralRu(friendsMatches.length, 'друг', 'друга', 'друзей')}
              {:else}
                Показать, у кого есть в списках
              {/if}
            </span>
          </span>
          <span class="release-links__end">
            <span
              class="release-links__icon release-links__icon--accordion"
              class:release-links__icon--rotated={friendsOpen}
              aria-hidden="true"
            >
              {@html iconChevronDown(20)}
            </span>
          </span>
        </button>

        {#if friendsOpen}
          <div class="release-links__friends-panel" transition:slide={{ duration: uiDuration(220), easing: cubicOut }}>
            <ReleaseFriends
              hideHeaderTitle
              friends={friendsMatches}
              scanning={friendsScanning}
              checkedCount={friendsCheckedCount}
              friendsTotal={friendsTotal}
              onFriendClick={(id, event) => handleUserProfileClick(id, event)}
            />
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

{#if badgesOpen}
  <ReleaseBadgesSheet {releaseId} total={badgeCount} onClose={() => (badgesOpen = false)} />
{/if}

{#if addOpen}
  <ReleaseAddToCollectionSheet {releaseId} {release} onClose={() => (addOpen = false)} />
{/if}

<style lang="scss">
  .release-links__list {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .release-links__segment {
    border-radius: var(--ui-radius-xs);
    background: transparent;
    overflow: hidden;

    &:first-child {
      border-top-left-radius: var(--ui-radius-xl);
      border-top-right-radius: var(--ui-radius-xl);
    }

    &:last-child {
      border-bottom-left-radius: var(--ui-radius-xl);
      border-bottom-right-radius: var(--ui-radius-xl);
    }
  }

  .release-links__row,
  .release-links__friends-toggle {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-width: 0;
    min-height: 3.75rem;
    padding: 0.85rem 1.15rem;
    border: 0;
    background: var(--ui-surface-raised, rgba(255, 255, 255, 0.045));
    color: var(--ui-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.16s ease;

    &:hover {
      background: color-mix(
        in srgb,
        var(--ui-text, #fff) 8%,
        var(--ui-surface-raised, rgba(255, 255, 255, 0.045))
      );

      .release-links__icon {
        color: var(--ui-text);
      }
    }

    &:focus-visible {
      outline: none;
      background: color-mix(
        in srgb,
        var(--ui-text, #fff) 12%,
        var(--ui-surface-raised, rgba(255, 255, 255, 0.045))
      );
    }
  }

  .release-links__friends-toggle {
    border-radius: 0;
  }

  .release-links__text {
    display: flex;
    flex-direction: column;
    gap: 0.18rem;
    min-width: 0;
  }

  .release-links__title {
    min-width: 0;
    overflow: hidden;
    font-size: 1rem;
    font-weight: 600;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .release-links__subtitle {
    min-width: 0;
    overflow: hidden;
    font-size: 0.84rem;
    font-weight: 400;
    line-height: 1.3;
    color: var(--ui-fg-muted);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .release-links__end {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    margin-left: auto;
    flex: 0 0 auto;
  }

  .release-links__badges {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .release-links__icon {
    display: grid;
    place-items: center;
    color: var(--ui-fg-muted);
    transition: color 0.16s ease, transform 0.2s ease;

    &--accordion.release-links__icon--rotated {
      transform: rotate(180deg);
    }
  }

  .release-links__friends-panel {
    padding: 0.85rem 1.15rem 1.05rem;
    background: var(--ui-surface-raised, rgba(255, 255, 255, 0.045));
    border-top: 1px solid var(--ui-border-subtle);
  }
</style>
