<script lang="ts">
  import UiIcon from './UiIcon.svelte';
  import UiIconButton from './UiIconButton.svelte';
  import type { IconName } from './icons';

  let {
    message, onClose, tone = 'neutral', icon, floating = false, class: className = '',
  }: {
    message: string;
    onClose?: () => void;
    tone?: 'accent' | 'neutral' | 'danger' | 'success';
    icon?: IconName;
    floating?: boolean;
    class?: string;
  } = $props();
</script>

<div data-ukv3="UiToast" class={className} class:floating data-tone={tone}>
  {#if icon}<UiIcon name={icon} size={18} />{/if}
  <span role="status">{message}</span>
  {#if onClose}
    <UiIconButton label="Закрыть уведомление" onclick={onClose}>
      <UiIcon name="x" size={18} />
    </UiIconButton>
  {/if}
</div>

<style>
  div {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: fit-content;
    max-width: 100%;
    min-height: var(--ui-target);
    padding: 0.5rem 0.75rem;
    background: var(--ui-surface-3);
    border-radius: var(--ui-radius-md);
    color: var(--ui-text);
    box-shadow: var(--ui-shadow);
    overflow-wrap: anywhere;
  }

  .floating {
    position: fixed;
    z-index: 11000;
    bottom: calc(100% - var(--ui-viewport-height, 100%) - var(--ui-viewport-top, 0px) + max(1rem, env(safe-area-inset-bottom)));
    inset-inline: max(1rem, env(safe-area-inset-left)) max(1rem, env(safe-area-inset-right));
    margin-inline: auto;
    max-width: min(calc(100% - 2rem), 32rem);
  }

  [data-tone='accent'] { background: var(--ui-tint); }
  [data-tone='success'] { background: color-mix(in srgb, var(--color-success) 18%, var(--ui-surface-2)); }
  div > :global(svg) { flex-shrink: 0; }
  [data-tone='success'] > :global(svg) { color: var(--color-success); }
  [data-tone='danger'] > :global(svg) { color: var(--ui-danger-fg); }
  [data-tone='danger'] { background: color-mix(in srgb, var(--ui-danger) 18%, var(--ui-surface-2)); }
</style>
