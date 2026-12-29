<script lang="ts">
  import ReleaseCarousel from '../anime/ReleaseCarousel.svelte';
  import CollectionCard, { type CollectionCardData } from '../collections/CollectionCard.svelte';

  interface Props {
    items: CollectionCardData[];
  }

  let { items }: Props = $props();
</script>

{#if items.length > 0}
  <div class="overview-collections-week">
    <ReleaseCarousel measureKey={items.length}>
      {#each items as item (item.id)}
        <div class="overview-collections-week__item">
          <CollectionCard data={item} />
        </div>
      {/each}
    </ReleaseCarousel>
  </div>
{/if}
