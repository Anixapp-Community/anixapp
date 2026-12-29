<script lang="ts">
  import UiV2RoundButton from '../../../components/uikit-v2/UiV2RoundButton.svelte';
  import UiV2Tooltip from '../../../components/uikit-v2/UiV2Tooltip.svelte';
  import { iconPlay, iconPause, iconSkipBack, iconSkipForward } from '../../../components/icons';
  import { isTvMode } from '../../../platform/tv';

  interface Props {
    paused: boolean;
    overlayVisible?: boolean;
    onplay: () => void;
    ontogglePlay?: () => void;
    onprev?: () => void;
    onnext?: () => void;
  }

  let { paused, overlayVisible = true, onplay, ontogglePlay, onprev, onnext }: Props = $props();
  const tvMode = isTvMode();
  const showCenter = $derived(tvMode ? (paused || overlayVisible) : paused);
</script>

<div
  class="watch-page__center-play"
  class:watch-page__center-play--hidden={!showCenter}
  role="group"
  aria-label="Воспроизведение и переключение серий"
>
  <div class="watch-page__adjacent">
    {#if onprev}
      <UiV2Tooltip text="Предыдущая серия" placement="top">
        <UiV2RoundButton label="Предыдущая серия" onclick={onprev}>{@html iconSkipBack(22)}</UiV2RoundButton>
      </UiV2Tooltip>
    {/if}
  </div>
  <UiV2Tooltip text={paused ? 'Воспроизвести' : 'Пауза'} placement="top" showDelay={80}>
    <UiV2RoundButton
      size="lg"
      label={paused ? 'Воспроизвести' : 'Пауза'}
      class="watch-page__center-play-btn watch-page__play-btn"
      onclick={() => (paused ? onplay() : (ontogglePlay ?? onplay)())}
    >
      {@html paused ? iconPlay(36) : iconPause(36)}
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
