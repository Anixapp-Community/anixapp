<script lang="ts">
  import ReleaseCardUiV2 from '../ReleaseCardUiV2.svelte';
  import type { OverviewDiscussItem } from '../../utils/overview';

  interface Props {
    items: OverviewDiscussItem[];
  }

  let { items }: Props = $props();
</script>

{#if items.length > 0}
  <div class="overview-discuss-cards">
    {#each items as item (item.id)}
      <ReleaseCardUiV2
        data={item}
        variant="horizontal"
        compact={true}
        discussCommentCount={item.commentPerDayCount}
      />
    {/each}
  </div>
{/if}
