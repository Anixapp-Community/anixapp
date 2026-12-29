<script lang="ts">
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';

  type Props = {
    count?: number;
    class?: string;
  };

  let { count = 5, class: className = '' }: Props = $props();
</script>

<div data-ukv3="DiscussListSkeleton" class="ui-discuss-skeleton {className}" aria-busy="true" aria-label="Загрузка списка">
  {#each Array.from({ length: count }) as _, i (i)}
    <div class="ui-discuss-skeleton__row">
      <UiSkeleton tag="div" class="ui-discuss-skeleton__poster" rounded="lg" />
      <div class="ui-discuss-skeleton__body">
        <UiSkeleton tag="div" class="ui-discuss-skeleton__title" rounded="sm" />
        <UiSkeleton tag="div" class="ui-discuss-skeleton__meta" rounded="sm" />
        <UiSkeleton tag="div" class="ui-discuss-skeleton__comments" rounded="sm" />
      </div>
    </div>
  {/each}
</div>
