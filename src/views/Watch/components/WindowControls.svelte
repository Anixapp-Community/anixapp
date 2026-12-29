<script lang="ts">
  import { onMount } from 'svelte';
  import { on } from 'svelte/events';
  import { iconCopy, iconMinus, iconMoreHorizontal, iconX } from '../../../components/uikit-v3/icons';
  import UiIconButton from '../../../components/uikit-v3/UiIconButton.svelte';
  import UiTooltip from '../../../components/uikit-v3/UiTooltip.svelte';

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
  <UiIconButton
    class="watch-page__window-more"
    label="Управление окном"
    ariaExpanded={expanded}
    onclick={e => { e.stopPropagation(); expanded = !expanded; }}
  >
    {@html iconMoreHorizontal(18)}
  </UiIconButton>
  <div class="watch-page__window-buttons">
    <UiTooltip text="Свернуть" placement="bottom" showDelay={80}>
      <UiIconButton label="Свернуть" onclick={e => { e.stopPropagation(); expanded = false; window.electron?.window?.minimize(); }}>
        {@html iconMinus(17)}
      </UiIconButton>
    </UiTooltip>
    <UiTooltip text={resizeLabel} placement="bottom" showDelay={80}>
      <UiIconButton label={resizeLabel} onclick={e => { e.stopPropagation(); expanded = false; window.electron?.window?.maximize(); }}>
        {#if maximized}
          {@html iconCopy(16)}
        {:else}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="4" y="4" width="16" height="16" rx="3" />
          </svg>
        {/if}
      </UiIconButton>
    </UiTooltip>
    <UiTooltip text="Закрыть" placement="bottom" showDelay={80}>
      <UiIconButton class="watch-page__window-close" label="Закрыть" onclick={e => { e.stopPropagation(); window.electron?.closePlayerWindow?.(); }}>
        {@html iconX(17)}
      </UiIconButton>
    </UiTooltip>
  </div>
</div>
