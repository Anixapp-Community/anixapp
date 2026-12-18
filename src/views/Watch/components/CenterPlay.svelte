<script lang="ts">
  import UiV2RoundButton from '../../../components/uikit-v2/UiV2RoundButton.svelte';
  import UiV2Tooltip from '../../../components/uikit-v2/UiV2Tooltip.svelte';
  import { iconPlay, iconSkipBack, iconSkipForward } from '../../../components/icons';

  interface Props {
    paused: boolean;
    onplay: () => void;
    onprev?: () => void;
    onnext?: () => void;
  }

  let { paused, onplay, onprev, onnext }: Props = $props();
</script>

<div class="watch-page__center-play" class:watch-page__center-play--hidden={!paused}>
  <div class="watch-page__adjacent">
    {#if onprev}
      <UiV2Tooltip text="Предыдущая серия" placement="top">
        <UiV2RoundButton label="Предыдущая серия" onclick={onprev}>{@html iconSkipBack(22)}</UiV2RoundButton>
      </UiV2Tooltip>
    {/if}
  </div>
  <UiV2Tooltip text="Воспроизвести" placement="top" showDelay={80}>
    <UiV2RoundButton
      size="lg"
      label="Воспроизвести"
      class="watch-page__center-play-btn"
      onclick={onplay}
    >
      {@html iconPlay(36)}
    </UiV2RoundButton>
  </UiV2Tooltip>
  <div class="watch-page__adjacent">
    {#if onnext}
      <UiV2Tooltip text="Следующая серия" placement="top">
        <UiV2RoundButton label="Следующая серия" onclick={onnext}>{@html iconSkipForward(22)}</UiV2RoundButton>
      </UiV2Tooltip>
    {/if}
  </div>
</div>
