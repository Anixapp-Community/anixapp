<script lang="ts">
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';

  type Props = {
    count?: number;
    class?: string;
  };

  let { count = 1, class: className = '' }: Props = $props();
</script>

<div data-ukv3="FeedPostSkeleton" class="ui-feed-post-skeleton-wrap {className}" aria-busy="true" aria-label="Загрузка постов">
  {#each Array.from({ length: count }) as _, i (i)}
    <article class="ui-feed-post ui-feed-post--skeleton">
      <div class="ui-feed-post-skeleton__head">
        <UiSkeleton tag="div" class="ui-feed-post-skeleton__avatar" rounded="full" />
        <div class="ui-feed-post-skeleton__meta">
          <UiSkeleton tag="div" class="ui-feed-post-skeleton__line ui-feed-post-skeleton__line--title" rounded="sm" />
          <UiSkeleton tag="div" class="ui-feed-post-skeleton__line ui-feed-post-skeleton__line--time" rounded="sm" />
        </div>
      </div>
      <div class="ui-feed-post-skeleton__body">
        <UiSkeleton tag="div" class="ui-feed-post-skeleton__line" rounded="sm" />
        <UiSkeleton tag="div" class="ui-feed-post-skeleton__line ui-feed-post-skeleton__line--short" rounded="sm" />
        <UiSkeleton tag="div" class="ui-feed-post-skeleton__media" rounded="none" />
        <div class="ui-feed-post-skeleton__foot">
          <UiSkeleton tag="div" class="ui-feed-post-skeleton__chip" rounded="full" />
          <UiSkeleton tag="div" class="ui-feed-post-skeleton__chip" rounded="full" />
        </div>
      </div>
    </article>
  {/each}
</div>
