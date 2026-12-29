<script lang="ts">
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';

  type Props = {
    count?: number;
    class?: string;
    /** `poster` — карточка хаба: обложка сверху, подпись снизу */
    layout?: 'overlay' | 'poster';
    /** Без обёртки-сетки: элементы кладутся прямо в сетку страницы */
    bare?: boolean;
  };

  let { count = 1, class: className = '', layout = 'poster', bare = false }: Props = $props();
</script>

{#snippet deck()}
  <div class="ui-collection__deck" aria-hidden="true">
    <span class="ui-collection__sheet ui-collection__sheet--back"></span>
    <span class="ui-collection__sheet ui-collection__sheet--mid"></span>
  </div>
{/snippet}

{#snippet tile()}
  {#if layout === 'poster'}
    <article class="ui-collection-skeleton ui-collection-skeleton--poster">
      {@render deck()}
      <UiSkeleton tag="div" class="ui-collection-skeleton__media ui-collection-skeleton__media--poster" rounded="none" />
      <div class="ui-collection-skeleton__caption">
        <UiSkeleton tag="div" class="ui-collection-skeleton__title" rounded="sm" />
        <UiSkeleton tag="div" class="ui-collection-skeleton__meta" rounded="sm" />
        <div class="ui-collection-skeleton__footer" aria-hidden="true">
          <UiSkeleton tag="div" class="ui-collection-skeleton__pill" rounded="sm" />
          <UiSkeleton tag="div" class="ui-collection-skeleton__stat" rounded="sm" />
        </div>
      </div>
    </article>
  {:else}
    <article class="ui-collection-skeleton">
      {@render deck()}
      <div class="ui-collection-skeleton__card">
        <UiSkeleton tag="div" class="ui-collection-skeleton__media" rounded="none" />
        <div class="ui-collection-skeleton__overlay">
          <UiSkeleton tag="div" class="ui-collection-skeleton__title" rounded="sm" />
          <UiSkeleton tag="div" class="ui-collection-skeleton__meta" rounded="sm" />
        </div>
      </div>
    </article>
  {/if}
{/snippet}

{#if bare}
  {#each Array.from({ length: count }) as _, i (i)}
    {@render tile()}
  {/each}
{:else}
  <div data-ukv3="CollectionCardSkeleton" class="ui-collection-skeleton-wrap {className}" aria-busy="true" aria-label="Загрузка коллекций">
    {#each Array.from({ length: count }) as _, i (i)}
      {@render tile()}
    {/each}
  </div>
{/if}
