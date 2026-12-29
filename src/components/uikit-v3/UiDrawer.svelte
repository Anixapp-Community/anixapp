<script lang="ts">
  import type { DialogProps } from './dialog';
  import UiModal from './UiModal.svelte';

  let props: DialogProps & { side?: 'left' | 'right' } = $props();
</script>

<UiModal {...props} data-ukv3="UiDrawer" />
