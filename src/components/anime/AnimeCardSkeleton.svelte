<script lang="ts">
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';

  type Props = {
    variant?: 'vertical' | 'horizontal';
    class?: string;
  };

  let { variant = 'vertical', class: className = '' }: Props = $props();
</script>

{#if variant === 'vertical'}
  <article data-ukv3="AnimeCardSkeleton"
    class="ui-anime-card-skeleton ui-anime-card-skeleton--vertical {className}"
    aria-busy="true"
    aria-label="Загрузка карточки"
  >
    <UiSkeleton tag="div" class="ui-anime-card-skeleton__poster" rounded="lg" />
    <UiSkeleton tag="div" class="ui-anime-card-skeleton__title" rounded="sm" />
    <UiSkeleton tag="div" class="ui-anime-card-skeleton__meta" rounded="sm" />
  </article>
{:else}
  <article data-ukv3="AnimeCardSkeleton"
    class="ui-anime-card-skeleton ui-anime-card-skeleton--horizontal {className}"
    aria-busy="true"
    aria-label="Загрузка карточки"
  >
    <UiSkeleton tag="div" class="ui-anime-card-skeleton__poster-h" rounded="lg" />
    <div class="ui-anime-card-skeleton__body-h">
      <UiSkeleton tag="div" class="ui-anime-card-skeleton__title-h" rounded="sm" />
      <UiSkeleton tag="div" class="ui-anime-card-skeleton__subtitle-h" rounded="sm" />
      <UiSkeleton tag="div" class="ui-anime-card-skeleton__line-h" rounded="sm" />
      <UiSkeleton tag="div" class="ui-anime-card-skeleton__line-h ui-anime-card-skeleton__line-h--short" rounded="sm" />
      <UiSkeleton tag="div" class="ui-anime-card-skeleton__desc-h" rounded="sm" />
    </div>
  </article>
{/if}
