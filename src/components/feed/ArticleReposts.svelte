<script lang="ts">
  import UserAvatar from '../UserAvatar.svelte';
  import UiScrollArea from '../uikit-v3/UiScrollArea.svelte';
  import ReactionsSkeleton from '../comments/ReactionsSkeleton.svelte';
  import type { FeedArticle } from '../../types/feed';
  import { channelAvatarUrl, formatFeedRelativeTime } from '../../utils/feed-article';

  type Props = {
    articleId: number;
    /** Клик по репосту — открыть запись-репост. */
    onOpen?: (article: FeedArticle) => void;
  };

  let { articleId, onOpen }: Props = $props();

  let loadState = $state<'loading' | 'ready' | 'error'>('loading');
  let errorText = $state('');
  let reposts = $state<FeedArticle[]>([]);

  async function load(id: number) {
    const api = window.anixApi?.article?.reposts;
    if (!api) {
      loadState = 'error';
      errorText = 'API репостов недоступно';
      return;
    }
    loadState = 'loading';
    try {
      const res = await api(id, 0);
      const content = Array.isArray(res?.content) ? res.content : [];
      reposts = content.filter((item): item is FeedArticle => (
        !!item && typeof item === 'object' && Number((item as FeedArticle).id) > 0
      ));
      loadState = 'ready';
    } catch (e) {
      loadState = 'error';
      errorText = e instanceof Error ? e.message : String(e);
    }
  }

  $effect(() => {
    if (articleId > 0) void load(articleId);
  });
</script>

<div data-ukv3="ArticleReposts" class="ui-reactions ui-reactions--auto" role="group" aria-label="Репосты">
  <div class="ui-reactions__body">
    <UiScrollArea axis="y" class="ui-reactions__scroll">
      {#if loadState === 'loading'}
        <ReactionsSkeleton count={4} />
      {:else if loadState === 'error'}
        <p class="ui-reactions__state ui-reactions__state--error">{errorText}</p>
      {:else if reposts.length === 0}
        <p class="ui-reactions__state">Пока никто не репостнул</p>
      {:else}
        <ul class="ui-reactions__list">
          {#each reposts as repost (repost.id)}
            {@const ch = repost.channel}
            {@const title = ch?.title?.trim() || (ch?.is_blog ? 'Блог' : 'Канал')}
            <li>
              <button
                type="button"
                class="ui-reactions__row"
                onclick={(e) => {
                  e.stopPropagation();
                  onOpen?.(repost);
                }}
              >
                <span class="ui-reactions__avatar">
                  <UserAvatar
                    src={channelAvatarUrl(ch?.avatar)}
                    label={title}
                    shape={ch?.is_blog ? 'circle' : 'channel'}
                  />
                </span>
                <span class="ui-reactions__login">{title}</span>
                <span class="ui-reactions__meta">{formatFeedRelativeTime(repost.creation_date)}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </UiScrollArea>
  </div>
</div>
