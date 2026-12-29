<script lang="ts">
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';

  type Props = {
    count?: number;
    class?: string;
  };

  let { count = 6, class: className = '' }: Props = $props();
</script>

<div data-ukv3="ReactionsSkeleton" class="ui-reactions-skeleton {className}" aria-busy="true" aria-label="Загрузка реакций">
  {#each Array.from({ length: count }) as _, i (i)}
    <div class="ui-reactions-skeleton__row">
      <UiSkeleton tag="div" class="ui-reactions-skeleton__avatar" rounded="full" />
      <UiSkeleton tag="div" class="ui-reactions-skeleton__login" rounded="sm" />
      <UiSkeleton tag="div" class="ui-reactions-skeleton__vote" rounded="sm" />
    </div>
  {/each}
</div>
