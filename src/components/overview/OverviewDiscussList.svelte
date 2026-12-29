<script lang="ts">
  import ReleaseCard from '../anime/ReleaseCard.svelte';
  import type { OverviewDiscussItem } from '../../utils/overview';

  interface Props {
    items: OverviewDiscussItem[];
  }

  let { items }: Props = $props();
</script>

{#if items.length > 0}
  <div class="overview-discuss-cards">
    {#each items as item (item.id)}
      <ReleaseCard
        data={item}
        variant="horizontal"
        compact={true}
        discussCommentCount={item.commentPerDayCount}
      />
    {/each}
  </div>
{/if}
