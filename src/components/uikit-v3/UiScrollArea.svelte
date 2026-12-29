<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    uiCustomScroll,
    type UiScrollAxis,
  } from '../../actions/uiCustomScroll';

  type Props = {
    axis?: UiScrollAxis;
    scrollId?: string;
    class?: string;
    viewportClass?: string;
    /** Внутренний padding viewport (CSS value) */
    padding?: string;
    /** Гасить края маской, когда за ними есть контент (только axis y) */
    fade?: boolean;
    onscroll?: (e: Event) => void;
    children?: Snippet;
  };

  let {
    axis = 'y',
    scrollId,
    class: className = '',
    viewportClass = '',
    padding,
    fade = false,
    onscroll,
    children,
  }: Props = $props();

  let viewportEl = $state<HTMLDivElement | null>(null);
  let canUp = $state(false);
  let canDown = $state(false);

  const rootClass = $derived(
    [
      'ui-scroll-area',
      axis === 'y' ? 'ui-scroll-area--y' : '',
      axis === 'x' ? 'ui-scroll-area--x' : '',
      axis === 'both' ? 'ui-scroll-area--y ui-scroll-area--x' : '',
      fade ? 'ui-scroll-area--fade' : '',
      fade && canUp ? 'ui-scroll-area--can-up' : '',
      fade && canDown ? 'ui-scroll-area--can-down' : '',
      className,
    ]
      .filter(Boolean)
      .join(' '),
  );

  function updateFade() {
    const el = viewportEl;
    if (!el) return;
    canUp = el.scrollTop > 1;
    canDown = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  }

  function handleScroll(e: Event) {
    if (fade) updateFade();
    onscroll?.(e);
  }

  $effect(() => {
    const el = viewportEl;
    if (!fade || !el) return;
    updateFade();
    const ro = new ResizeObserver(updateFade);
    ro.observe(el);
    const mo = new MutationObserver(updateFade);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  });

  const viewportStyle = $derived(padding ? `padding:${padding};` : undefined);
</script>

<div data-ukv3="UiScrollArea"
  class={rootClass}
  use:uiCustomScroll={{ axis }}
>
  <div
    bind:this={viewportEl}
    id={scrollId || undefined}
    class="ui-scroll-area__viewport {viewportClass}"
    style={viewportStyle}
    data-ui-scroll
    data-page-scroll
    onscroll={handleScroll}
  >
    {@render children?.()}
  </div>

  {#if axis === 'y' || axis === 'both'}
    <div class="ui-scroll-area__v-track" aria-hidden="true">
      <div class="ui-scroll-area__v-thumb"></div>
    </div>
  {/if}

  {#if axis === 'x' || axis === 'both'}
    <div class="ui-scroll-area__h-track" aria-hidden="true">
      <div class="ui-scroll-area__h-thumb"></div>
    </div>
  {/if}
</div>
