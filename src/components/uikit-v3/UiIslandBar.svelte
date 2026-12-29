<script module lang="ts">
  /** На краю островка возвращаем прокрутку странице; нативные жесты тачпада не трогаем. */
  export function scrollIsland(e: WheelEvent & { currentTarget: HTMLDivElement }) {
    if (e.defaultPrevented || e.ctrlKey || e.shiftKey || e.deltaX || !e.deltaY) return;
    const el = e.currentTarget;
    const previous = el.scrollLeft;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1;
    el.scrollLeft += e.deltaY * unit;
    if (el.scrollLeft !== previous) e.preventDefault();
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    children, ariaLabel, compact = false, bare = false, ref = $bindable(null), class: className, ...attrs
  }: HTMLAttributes<HTMLDivElement> & {
    children: Snippet;
    ref?: HTMLDivElement | null;
    ariaLabel?: string;
    compact?: boolean;
    /** Для шапок со своей сеткой и обработкой прокрутки. */
    bare?: boolean;
  } = $props();
</script>

<div
  bind:this={ref}
  role={ariaLabel ? 'group' : undefined}
  aria-label={ariaLabel}
  class={[className, !bare && 'ui-island-bar', !bare && compact && 'ui-island-bar--compact']}
  onwheel={bare ? undefined : scrollIsland}
  {...attrs}
  data-ukv3="UiIslandBar"
>
  {@render children()}
</div>

<style>
  .ui-island-bar {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    min-width: 0;
    max-width: 100%;
    padding: 0.375rem;
    overflow: auto hidden;
    overscroll-behavior-x: contain;
    scroll-padding-inline: 0.375rem;
    scrollbar-width: none;
    border-radius: var(--ui-radius-lg);
    color: var(--ui-text);
    background: var(--ui-surface-1);
    box-shadow: var(--ui-shadow);
    -webkit-app-region: no-drag;
  }

  .ui-island-bar::-webkit-scrollbar { display: none; }

  :global(:root[data-ui-liquid]:not([data-ui-liquid='0'])) .ui-island-bar {
    -webkit-backdrop-filter: blur(var(--ui-blur));
    backdrop-filter: blur(var(--ui-blur));
  }

  .ui-island-bar--compact {
    gap: 0.25rem;
    padding: 0.25rem;
    border-radius: var(--ui-radius-md);
  }

  .ui-island-bar > :global(*) { flex-shrink: 0; }
  .ui-island-bar > :global([data-ukv3='UiIslandTabs']) { flex: 1 1 auto; min-width: 0; }

  .ui-island-bar > :global([role='separator']) {
    width: 1px;
    height: 1.25em;
    margin-inline: 0.125rem;
    background: var(--ui-divider);
  }
</style>
