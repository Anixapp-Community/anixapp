<script lang="ts">
  import { uiCustomScroll } from '../actions/uiCustomScroll';
  import type { Snippet } from 'svelte';

  interface Props {
    scrollId?: string;
    extraClass?: string;
    noPadding?: boolean;
    children?: Snippet;
  }

  let { scrollId = 'content', extraClass, noPadding = false, children }: Props = $props();

  const pageClass = $derived(
    [
      'page',
      'ui-scroll-area',
      'ui-scroll-area--y',
      !noPadding ? 'page--padded' : '',
      extraClass ?? '',
    ]
      .filter(Boolean)
      .join(' '),
  );
</script>

<div
  class={pageClass}
  use:uiCustomScroll={{ axis: 'y', viewportSelector: '.page__scroll' }}
>
  <div
    id={scrollId || undefined}
    class="page__scroll ui-scroll-area__viewport"
    data-page-scroll
    data-ui-scroll
  >
    {@render children?.()}
  </div>

  <div class="ui-scroll-area__v-track" aria-hidden="true">
    <div class="ui-scroll-area__v-thumb"></div>
  </div>
</div>
