<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title, children, tone = 'accent', class: className = '',
  }: {
    title?: string;
    children: Snippet;
    tone?: 'accent' | 'neutral' | 'danger';
    class?: string;
  } = $props();
</script>

<div data-ukv3="UiCallout" class={className} data-tone={tone} role="note">
  {#if title}<strong>{title}</strong>{/if}
  {@render children()}
</div>

<style>
  div {
    min-width: 0;
    padding: 0.875rem 1rem;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-tint);
    color: var(--ui-text);
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  strong { display: block; margin-bottom: 0.25rem; }
  [data-tone='neutral'] { background: var(--ui-surface-2); }
  [data-tone='danger'] { background: color-mix(in srgb, var(--ui-danger) 14%, var(--ui-surface-1)); }
</style>
