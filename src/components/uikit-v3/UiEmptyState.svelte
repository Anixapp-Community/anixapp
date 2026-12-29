<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title, description, children, class: className = '',
  }: {
    title: string;
    description?: string;
    children?: Snippet;
    class?: string;
  } = $props();
</script>

<div data-ukv3="UiEmptyState" class={className}>
  <strong>{title}</strong>
  {#if description}<p>{description}</p>{/if}
  {@render children?.()}
</div>

<style>
  div {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.6rem;
    min-width: 0;
    padding: 1.75rem 1rem;
    color: var(--ui-text);
    text-align: center;
    overflow-wrap: anywhere;
  }

  strong { font-size: 1.08em; }
  p { max-width: 48ch; margin: 0; color: var(--ui-muted); line-height: 1.5; }
</style>
