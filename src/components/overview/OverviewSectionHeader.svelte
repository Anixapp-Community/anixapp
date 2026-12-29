<script lang="ts">
  import UiSectionHeader from '../uikit-v3/UiSectionHeader.svelte';

  interface Props {
    title: string;
    subtitle?: string;
    showAllLabel?: string;
    onShowAll?: () => void;
  }

  let { title, subtitle = '', showAllLabel = 'Показать всё', onShowAll }: Props = $props();
</script>

<UiSectionHeader {title} {subtitle} moreLabel={showAllLabel} {onShowAll} />
