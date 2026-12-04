<script lang="ts">
  import type { Snippet } from 'svelte';
  import ReleaseCarouselNav from '../../views/Release/components/ReleaseCarouselNav.svelte';

  type Props = {
    children: Snippet;
    measureKey?: unknown;
    class?: string;
    initialScrollLeft?: number;
    onScrollLeftChange?: (left: number) => void;
    scrollbar?: boolean;
    wheelScroll?: boolean;
    /** Цвет fade по краям; по умолчанию фон страницы (--carousel-fade-color) */
    fadeColor?: string;
  };

  let {
    children,
    measureKey,
    class: className = '',
    initialScrollLeft = 0,
    onScrollLeftChange,
    wheelScroll = true,
    fadeColor,
  }: Props = $props();

  const fadeStyle = $derived(fadeColor ? `--carousel-fade-color: ${fadeColor}` : undefined);
</script>

<div class="uiv2-carousel {className}" style={fadeStyle}>
  <ReleaseCarouselNav
    {measureKey}
    navClass="uiv2-carousel__nav"
    scrollClass="uiv2-carousel__scroll"
    {initialScrollLeft}
    {onScrollLeftChange}
    mapWheel={wheelScroll}
  >
    {@render children()}
  </ReleaseCarouselNav>
</div>
