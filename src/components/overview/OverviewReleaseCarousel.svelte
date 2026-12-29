<script lang="ts">
  import ReleaseCarousel from '../anime/ReleaseCarousel.svelte';
  import ReleaseCard from '../anime/ReleaseCard.svelte';
  import type { ReleaseCardData } from '../../types/release';

  interface Props {
    items: ReleaseCardData[];
    sectionId?: 'recommendations' | 'watching';
    initialScrollLeft?: number;
    onScrollLeftChange?: (left: number) => void;
  }

  let { items, initialScrollLeft = 0, onScrollLeftChange }: Props = $props();
</script>

{#if items.length > 0}
  <ReleaseCarousel measureKey={items.length} {initialScrollLeft} {onScrollLeftChange}>
    {#each items as item (item.id)}
      <div class="ui-carousel__item">
        <ReleaseCard data={item} variant="vertical" />
      </div>
    {/each}
  </ReleaseCarousel>
{/if}
