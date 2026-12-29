<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    children, level = 1, padded = true, ...attrs
  }: HTMLAttributes<HTMLDivElement> & {
    children: Snippet;
    level?: 1 | 2 | 3;
    padded?: boolean;
  } = $props();
</script>

<div {...attrs} data-ukv3="UiSurface" data-level={level} class:padded>
  {@render children()}
</div>

<style>
  div {
    min-width: 0;
    border-radius: var(--ui-radius-lg);
    background-color: var(--ui-surface-1);
    color: var(--ui-text);
    box-shadow: var(--ui-shadow);
  }

  .padded { padding: 1rem; }
  [data-level='2'] { background-color: var(--ui-surface-2); }
  [data-level='3'] { background-color: var(--ui-surface-3); }
</style>
