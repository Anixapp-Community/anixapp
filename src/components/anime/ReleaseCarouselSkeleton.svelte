<script lang="ts">
  import AnimeCardSkeleton from './AnimeCardSkeleton.svelte';

  type Props = {
    count?: number;
    class?: string;
  };

  let { count = 8, class: className = '' }: Props = $props();
</script>

<div data-ukv3="ReleaseCarouselSkeleton" class="ui-carousel ui-carousel-skeleton {className}" aria-busy="true" aria-label="Загрузка карусели">
  <div class="ui-carousel__scroll">
    {#each Array.from({ length: count }) as _, i (i)}
      <div class="ui-carousel__item">
        <AnimeCardSkeleton variant="vertical" />
      </div>
    {/each}
  </div>
</div>
