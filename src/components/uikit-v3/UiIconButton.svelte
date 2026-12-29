<script lang="ts">
  import type { Snippet } from 'svelte';

  type Size = 'sm' | 'md' | 'lg';

  type Props = {
    size?: Size;
    label: string;
    disabled?: boolean;
    tabindex?: number;
    class?: string;
    title?: string;
    ariaHaspopup?: 'dialog' | 'menu' | 'listbox' | 'tree' | 'grid' | boolean;
    ariaExpanded?: boolean;
    ariaPressed?: boolean;
    onclick?: (e: MouseEvent) => void;
    children?: Snippet;
  };

  let {
    size = 'md',
    label,
    disabled = false,
    tabindex,
    class: className = '',
    title,
    ariaHaspopup,
    ariaExpanded,
    ariaPressed,
    onclick,
    children,
  }: Props = $props();
</script>

<button data-ukv3="UiIconButton"
  type="button"
  class="ui-icon-btn ui-icon-btn--{size} {className}"
  {disabled}
  {tabindex}
  title={title || undefined}
  aria-label={label}
  aria-haspopup={ariaHaspopup}
  aria-expanded={ariaExpanded}
  aria-pressed={ariaPressed}
  {onclick}
>
  {#if children}
    {@render children()}
  {/if}
</button>
