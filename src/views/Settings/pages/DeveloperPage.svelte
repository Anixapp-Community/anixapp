<script lang="ts">
  import DeveloperApiBridgeSection from './DeveloperApiBridgeSection.svelte';
  import DeveloperAnixbackSection from './DeveloperAnixbackSection.svelte';
  import UiSettingsToggle from '../../../components/uikit-v3/UiSettingsToggle.svelte';
  import UiButton from '../../../components/uikit-v3/UiButton.svelte';
  import UiCard from '../../../components/uikit-v3/UiCard.svelte';
  import { ukv3Inspector } from '../../../stores/ui-appearance';
  import { navigate } from '../../../stores/navigation';

  let { onClose }: { onClose?: () => void } = $props();

  function openKit() {
    onClose?.();
    navigate('/uikit-v3');
  }
</script>

<div class="settings-modal-content developer-settings" data-ukv3="DeveloperPage">
  <UiCard title="UIKit v3">
    <UiSettingsToggle
      label="Инспектор UKV3 (Ctrl + Shift + ;)"
      checked={$ukv3Inspector}
      onChange={ukv3Inspector.set}
    />
    <UiButton label="Открыть UIKit v3" variant="primary" block onclick={openKit} />
  </UiCard>
  {#if import.meta.env.DEV}
    {#if window.electron?.getDevBridgeStatus}
      <DeveloperApiBridgeSection />
    {/if}
    <DeveloperAnixbackSection />
  {/if}
</div>
