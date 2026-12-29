<script lang="ts">
  import type { DialogProps } from './dialog';
  import UiModal from './UiModal.svelte';

  let props: DialogProps = $props();
</script>

<UiModal {...props} data-ukv3="UiSheet" />
