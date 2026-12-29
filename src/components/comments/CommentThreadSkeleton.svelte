<script lang="ts">
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';

  type Props = {
    count?: number;
    nested?: boolean;
    class?: string;
  };

  let { count = 4, nested = false, class: className = '' }: Props = $props();
</script>

<div data-ukv3="CommentThreadSkeleton"
  class="ui-comments ui-comment-thread-skeleton"
  class:ui-comments--nested={nested}
  class:ui-comment-thread-skeleton--nested={nested}
  aria-busy="true"
  aria-label="Загрузка комментариев"
>
  {#each Array.from({ length: count }) as _, i (i)}
    <article class="ui-comment ui-comment-thread-skeleton__item" class:ui-comment--nested={nested}>
      <UiSkeleton tag="div" class="ui-comment-thread-skeleton__avatar" rounded="full" />
      <div class="ui-comment-thread-skeleton__main">
        <div class="ui-comment-thread-skeleton__head">
          <UiSkeleton tag="div" class="ui-comment-thread-skeleton__author" rounded="sm" />
          <UiSkeleton tag="div" class="ui-comment-thread-skeleton__time" rounded="sm" />
        </div>
        <UiSkeleton tag="div" class="ui-comment-thread-skeleton__line" rounded="sm" />
        <UiSkeleton tag="div" class="ui-comment-thread-skeleton__line ui-comment-thread-skeleton__line--mid" rounded="sm" />
        <UiSkeleton tag="div" class="ui-comment-thread-skeleton__line ui-comment-thread-skeleton__line--short" rounded="sm" />
        <div class="ui-comment-thread-skeleton__actions">
          <UiSkeleton tag="div" class="ui-comment-thread-skeleton__action" rounded="pill" />
          <UiSkeleton tag="div" class="ui-comment-thread-skeleton__action" rounded="pill" />
        </div>
      </div>
    </article>
  {/each}
</div>
