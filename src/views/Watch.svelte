<script lang="ts">
  import WatchPage from './Watch/page.svelte';

  let { onback }: { onback?: () => void } = $props();
</script>

<WatchPage {onback} />
