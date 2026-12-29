<script lang="ts">
  import { onMount } from 'svelte';
  import { on } from 'svelte/events';
  import { iconCopy, iconMinus, iconMoreHorizontal, iconX } from '../../../components/icons';
  import UiV2RoundButton from '../../../components/uikit-v2/UiV2RoundButton.svelte';
  import UiV2Tooltip from '../../../components/uikit-v2/UiV2Tooltip.svelte';

  let maximized = $state(false);
  let expanded = $state(false);
  let controls: HTMLDivElement;
  const resizeLabel = $derived(maximized ? 'Восстановить' : 'Развернуть');

  $effect(() => {
    if (!expanded) return;
    return on(controls, 'keydown', e => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      expanded = false;
      controls.querySelector<HTMLButtonElement>('.watch-page__window-more')?.focus();
    });
  });

  onMount(() => {
    const api = window.electron?.window;
    void api?.isMaximized?.().then(value => { maximized = value; }).catch(() => {});
    return api?.onMaximizedChanged?.(value => { maximized = value; });
  });
</script>

<div
  bind:this={controls}
  class="watch-page__titlebar-controls"
  role="group"
  aria-label="Управление окном"
  onfocusout={e => {
    if (!(e.relatedTarget instanceof Node) || !controls.contains(e.relatedTarget)) expanded = false;
  }}
>
  <UiV2RoundButton
    class="watch-page__window-more"
    label="Управление окном"
    ariaExpanded={expanded}
    onclick={e => { e.stopPropagation(); expanded = !expanded; }}
  >
    {@html iconMoreHorizontal(18)}
  </UiV2RoundButton>
  <div class="watch-page__window-buttons">
    <UiV2Tooltip text="Свернуть" placement="bottom" showDelay={80}>
      <UiV2RoundButton label="Свернуть" onclick={e => { e.stopPropagation(); expanded = false; window.electron?.window?.minimize(); }}>
        {@html iconMinus(17)}
      </UiV2RoundButton>
    </UiV2Tooltip>
    <UiV2Tooltip text={resizeLabel} placement="bottom" showDelay={80}>
      <UiV2RoundButton label={resizeLabel} onclick={e => { e.stopPropagation(); expanded = false; window.electron?.window?.maximize(); }}>
        {#if maximized}
          {@html iconCopy(16)}
        {:else}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="4" y="4" width="16" height="16" rx="3" />
          </svg>
        {/if}
      </UiV2RoundButton>
    </UiV2Tooltip>
    <UiV2Tooltip text="Закрыть" placement="bottom" showDelay={80}>
      <UiV2RoundButton class="watch-page__window-close" label="Закрыть" onclick={e => { e.stopPropagation(); window.electron?.closePlayerWindow?.(); }}>
        {@html iconX(17)}
      </UiV2RoundButton>
    </UiV2Tooltip>
  </div>
</div>
