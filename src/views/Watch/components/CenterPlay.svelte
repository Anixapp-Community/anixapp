<script lang="ts">
  import UiIcon from '../../../components/uikit-v3/UiIcon.svelte';
  import UiIconButton from '../../../components/uikit-v3/UiIconButton.svelte';
  import UiTooltip from '../../../components/uikit-v3/UiTooltip.svelte';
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
      <UiTooltip text="Предыдущая серия" placement="top">
        <UiIconButton label="Предыдущая серия" onclick={onprev}><UiIcon name="skip-back" size={22} /></UiIconButton>
      </UiTooltip>
    {/if}
  </div>
  <UiTooltip text={paused ? 'Воспроизвести' : 'Пауза'} placement="top" showDelay={80}>
    <UiIconButton
      size="lg"
      label={paused ? 'Воспроизвести' : 'Пауза'}
      class="watch-page__center-play-btn watch-page__play-btn"
      onclick={() => (paused ? onplay() : (ontogglePlay ?? onplay)())}
    >
      <UiIcon name="play" active={!paused} size={36} />
    </UiIconButton>
  </UiTooltip>
  <div class="watch-page__adjacent">
    {#if onnext}
      <UiTooltip text="Следующая серия" placement="top">
        <UiIconButton label="Следующая серия" onclick={onnext}><UiIcon name="skip-forward" size={22} /></UiIconButton>
      </UiTooltip>
    {/if}
  </div>
</div>
