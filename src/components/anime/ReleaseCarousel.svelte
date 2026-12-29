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

<div data-ukv3="ReleaseCarousel" class="ui-carousel {className}" style={fadeStyle}>
  <ReleaseCarouselNav
    {measureKey}
    navClass="ui-carousel__nav"
    scrollClass="ui-carousel__scroll"
    {initialScrollLeft}
    {onScrollLeftChange}
    mapWheel={wheelScroll}
  >
    {@render children()}
  </ReleaseCarouselNav>
</div>
