<script lang="ts">
  import UserAvatar from '../UserAvatar.svelte';
  import UserBadge from '../UserBadge.svelte';
  import AppBadges from '../AppBadges.svelte';
  import UiScrollArea from '../uikit-v3/UiScrollArea.svelte';
  import ReactionsSkeleton from './ReactionsSkeleton.svelte';
  import { iconCheck, iconChevronDown, iconChevronUp } from '../uikit-v3/icons';
  import { resolveCdnAssetUrl } from '../../utils/posterUrl';
  import { resolveBadgeName, resolveProfileBadgeUrl } from '../../utils/badge';
  import { handleUserProfileClick } from '../../stores/user-profile';

  export type UiReactionVote = 'up' | 'down';
  /** post — оценки самой записи канала (article/votes). */
  export type UiReactionsSource = 'release' | 'article' | 'post' | 'collection';

  export type UiReactionProfile = {
    id: number;
    login: string;
    avatar?: string | null;
    badgeUrl?: string | null;
    badgeName?: string | null;
    vote: UiReactionVote;
  };

  type Filter = 'all' | 'up' | 'down';

  type Props = {
    commentId: number | string | null;
    /** release = комментарии релиза, article = комментарии поста в канале */
    source?: UiReactionsSource;
    onAuthorClick?: (profile: UiReactionProfile) => void;
  };

  let { commentId, source = 'release', onAuthorClick }: Props = $props();

  let filter = $state<Filter>('all');
  let loadState = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
  let errorText = $state('');
  let likes = $state<UiReactionProfile[]>([]);
  let dislikes = $state<UiReactionProfile[]>([]);
  let loadedFor = $state<string | null>(null);

  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Все оценки' },
    { id: 'up', label: 'Положительные' },
    { id: 'down', label: 'Отрицательные' },
  ];

  function voteFromRaw(raw: Record<string, unknown>, fallback?: UiReactionVote): UiReactionVote | null {
    const v = Number(raw.vote ?? raw.user_vote ?? 0);
    if (v === 1) return 'down';
    if (v === 2) return 'up';
    return fallback ?? null;
  }

  function mapProfile(
    raw: Record<string, unknown>,
    fallback?: UiReactionVote,
  ): UiReactionProfile | null {
    const id = Number(raw.id ?? 0);
    if (!Number.isFinite(id) || id <= 0) return null;
    const vote = voteFromRaw(raw, fallback);
    if (!vote) return null;
    return {
      id,
      login: String(raw.login ?? raw.nickname ?? 'Пользователь'),
      avatar: resolveCdnAssetUrl(String(raw.avatar ?? '')),
      badgeUrl: resolveProfileBadgeUrl(raw),
      badgeName: resolveBadgeName(raw.badge) || (typeof raw.badge_name === 'string' ? raw.badge_name : null),
      vote,
    };
  }

  async function fetchVotesPage(sort: number): Promise<Record<string, unknown>[]> {
    const id = typeof commentId === 'number' ? commentId : Number(commentId);
    if (!Number.isFinite(id) || id <= 0) return [];

    let data: { content?: unknown[] } | null = null;
    if (source === 'post') {
      if (!window.anixApi?.article?.votes) {
        throw new Error('API реакций недоступно');
      }
      data = await window.anixApi.article.votes(id, 0, sort);
    } else if (source === 'article') {
      if (!window.anixApi?.article?.commentVotes) {
        throw new Error('API реакций недоступно');
      }
      data = await window.anixApi.article.commentVotes(id, 0, sort);
    } else if (source === 'collection') {
      if (!window.anixApi?.comments?.collection?.votes) {
        throw new Error('API реакций недоступно');
      }
      data = await window.anixApi.comments.collection.votes(id, 0, sort);
    } else {
      if (!window.anixApi?.comments?.release?.votes) {
        throw new Error('API реакций недоступно');
      }
      data = await window.anixApi.comments.release.votes(id, 0, sort);
    }

    const content = Array.isArray(data?.content) ? data.content : [];
    return content.filter(
      (item): item is Record<string, unknown> => !!item && typeof item === 'object',
    );
  }

  async function loadAll(force = false) {
    const id = typeof commentId === 'number' ? commentId : Number(commentId);
    if (!Number.isFinite(id) || id <= 0) return;

    const apiReady =
      source === 'post'
        ? !!window.anixApi?.article?.votes
        : source === 'article'
          ? !!window.anixApi?.article?.commentVotes
          : source === 'collection'
            ? !!window.anixApi?.comments?.collection?.votes
            : !!window.anixApi?.comments?.release?.votes;
    if (!apiReady) {
      loadState = 'error';
      errorText = 'API реакций недоступно';
      return;
    }

    const key = `${source}:${id}`;
    if (!force && loadedFor === key) {
      loadState = 'ready';
      return;
    }

    loadState = 'loading';
    errorText = '';
    try {
      // Как в Android: один список sort=0 + vote на профиле; fallback — раздельные sort=1/2.
      const allRaw = await fetchVotesPage(0);
      let mapped = allRaw
        .map((item) => mapProfile(item))
        .filter((item): item is UiReactionProfile => !!item);

      if (mapped.length === 0 && allRaw.length === 0) {
        const [upRaw, downRaw] = await Promise.all([fetchVotesPage(2), fetchVotesPage(1)]);
        mapped = [
          ...upRaw.map((item) => mapProfile(item, 'up')),
          ...downRaw.map((item) => mapProfile(item, 'down')),
        ].filter((item): item is UiReactionProfile => !!item);
      } else if (mapped.length === 0 && allRaw.length > 0) {
        // API отдал профили без vote — нечего показывать честно
        mapped = [];
      }

      likes = mapped.filter((p) => p.vote === 'up');
      dislikes = mapped.filter((p) => p.vote === 'down');
      loadedFor = key;
      loadState = 'ready';
    } catch (e) {
      loadState = 'error';
      errorText = e instanceof Error ? e.message : String(e);
    }
  }

  $effect(() => {
    void commentId;
    void source;
    filter = 'all';
    void loadAll(true);
  });

  function setFilter(next: Filter, e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    filter = next;
  }

  function openProfile(profile: UiReactionProfile, e: MouseEvent) {
    onAuthorClick?.(profile);
    if (profile.id > 0) handleUserProfileClick(profile.id, e);
  }

  const list = $derived.by((): UiReactionProfile[] => {
    if (filter === 'up') return likes;
    if (filter === 'down') return dislikes;
    return [...likes, ...dislikes];
  });
</script>

<div data-ukv3="CommentReactions" class="ui-reactions" role="group" aria-label="Реакции">
  <ul class="ui-reactions__filters" role="listbox" aria-label="Фильтр оценок">
    {#each FILTERS as item (item.id)}
      <li>
        <button
          type="button"
          class="ui-reactions__filter"
          class:ui-reactions__filter--on={filter === item.id}
          role="option"
          aria-selected={filter === item.id}
          onclick={(e) => setFilter(item.id, e)}
        >
          <span
            class="ui-reactions__filter-check"
            class:ui-reactions__filter-check--empty={filter !== item.id}
            aria-hidden="true"
          >
            {@html iconCheck(16)}
          </span>
          <span class="ui-reactions__filter-label">{item.label}</span>
        </button>
      </li>
    {/each}
  </ul>

  <div class="ui-reactions__divider" aria-hidden="true"></div>

  <div class="ui-reactions__body">
    <UiScrollArea axis="y" class="ui-reactions__scroll">
      {#if loadState === 'loading' || loadState === 'idle'}
        <ReactionsSkeleton count={6} />
      {:else if loadState === 'error'}
        <p class="ui-reactions__state ui-reactions__state--error">{errorText}</p>
      {:else if list.length === 0}
        <p class="ui-reactions__state">Пока пусто</p>
      {:else}
        <ul class="ui-reactions__list">
          {#each list as profile (`${profile.vote}-${profile.id}`)}
            <li>
              <button
                type="button"
                class="ui-reactions__row"
                onclick={(e) => {
                  e.stopPropagation();
                  openProfile(profile, e);
                }}
              >
                <span class="ui-reactions__avatar">
                  <UserAvatar src={profile.avatar} label={profile.login} />
                </span>
                <span class="ui-reactions__login">
                  {profile.login}
                  <UserBadge url={profile.badgeUrl} name={profile.badgeName} profileId={profile.id} size="xs" />
                  <AppBadges userId={profile.id} size="xs" />
                </span>
                <span
                  class="ui-reactions__vote"
                  class:ui-reactions__vote--up={profile.vote === 'up'}
                  class:ui-reactions__vote--down={profile.vote === 'down'}
                  aria-hidden="true"
                >
                  {#if profile.vote === 'up'}
                    {@html iconChevronUp(16)}
                  {:else}
                    {@html iconChevronDown(16)}
                  {/if}
                </span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </UiScrollArea>
  </div>
</div>
