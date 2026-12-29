<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    label, children, tone = 'neutral', ...attrs
  }: HTMLAttributes<HTMLSpanElement> & {
    label?: string | number;
    children?: Snippet;
    tone?: 'accent' | 'neutral' | 'danger';
  } = $props();
</script>

<span {...attrs} data-ukv3="UiBadge" data-tone={tone}>
  {#if children}{@render children()}{:else}{label}{/if}
</span>

<style>
  @layer ui-defaults {
    :where(span) {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.2rem;
      padding: 0.15rem 0.4rem;
      border-radius: var(--ui-radius-xs);
      background: var(--ui-surface-3);
      color: var(--ui-text);
      font-weight: 650;
      font-size: 0.78em;
      font-variant-numeric: tabular-nums;
      line-height: 1.3;
      white-space: nowrap;
    }

    [data-tone='accent'] { background: var(--ui-accent); color: var(--ui-on-accent); }
    [data-tone='danger'] { background: color-mix(in srgb, var(--ui-danger) 22%, var(--ui-surface-1)); }
  }
</style>
