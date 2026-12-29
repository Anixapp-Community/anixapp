<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label, title, icon, active, disabled = false, onclick, class: className = '',
  }: {
    label: string;
    title?: string;
    icon?: Snippet;
    active?: boolean;
    disabled?: boolean;
    onclick?: (e: MouseEvent) => void;
    class?: string;
  } = $props();
</script>

<button type="button" data-ukv3="UiChip" class="ui-press {className}" aria-pressed={active} {title} {disabled} {onclick}>
  {@render icon?.()}
  {label}
</button>

<style>
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    padding: 0.35rem 0.75rem;
    min-height: var(--ui-target);
    min-width: var(--ui-target);
    border: none;
    border-radius: var(--ui-radius-sm);
    background-color: var(--ui-surface-2);
    color: var(--ui-text);
    font: inherit;
    font-size: 0.9em;
    font-weight: 550;
    white-space: nowrap;
  }

  button[aria-pressed='true'] {
    background-color: var(--ui-tint);
    font-weight: 700;
  }

  @media (hover: hover) {
    button:hover:enabled { background-color: var(--ui-surface-3); }
    button:hover[aria-pressed='true']:enabled {
      background-color: color-mix(in srgb, var(--ui-accent) 15%, var(--ui-tint));
    }
  }

  button:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
