<script lang="ts" module>
  /** Общий наблюдатель для всех видео в ленте: пауза за пределами экрана и при сворачивании окна. */
  const videoVisibleMap = new WeakMap<HTMLVideoElement, boolean>();
  const activeVideos = new Set<HTMLVideoElement>();
  let sharedVideoIo: IntersectionObserver | null = null;
  let visibilityBound = false;

  function syncVideoPlayback(video: HTMLVideoElement) {
    const visible = videoVisibleMap.get(video) ?? false;
    if (visible && !document.hidden) {
      if (video.paused) void video.play().catch(() => {});
    } else if (!video.paused) {
      video.pause();
    }
  }

  function ensureVideoObservers() {
    if (typeof window === 'undefined') return;
    if (!sharedVideoIo && typeof IntersectionObserver !== 'undefined') {
      sharedVideoIo = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const video = entry.target as HTMLVideoElement;
            videoVisibleMap.set(video, entry.isIntersecting);
            syncVideoPlayback(video);
          }
        },
        { rootMargin: '80px 0px', threshold: 0.01 },
      );
    }
    if (!visibilityBound) {
      visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        for (const video of activeVideos) syncVideoPlayback(video);
      });
    }
  }

  function playWhenVisible(video: HTMLVideoElement) {
    ensureVideoObservers();
    activeVideos.add(video);
    videoVisibleMap.set(video, false);
    sharedVideoIo?.observe(video);
    return {
      destroy() {
        sharedVideoIo?.unobserve(video);
        videoVisibleMap.delete(video);
        activeVideos.delete(video);
        video.pause();
      },
    };
  }
</script>

<script lang="ts">
  import { uiScrollBehavior } from '../../platform/tv';
  import { iconChevronLeft, iconChevronRight } from '../icons';
  import type { UiV2FeedPostMedia } from './UiV2FeedPost.svelte';
  import { openFeedMediaLightbox, type FeedLightboxCaption } from '../../utils/feed-media-lightbox';
  import { toCdnProxyUrl, toFeedImageUrl } from '../../utils/posterUrl';

  type Props = {
    items: UiV2FeedPostMedia[];
    caption?: FeedLightboxCaption;
  };

  let { items, caption }: Props = $props();

  let scroller = $state<HTMLDivElement | null>(null);
  let canPrev = $state(false);
  let canNext = $state(false);

  /** 2–6 — плитки; 7+ — карусель. */
  const GALLERY_MAX = 6;
  const useGallery = $derived(items.length >= 2 && items.length <= GALLERY_MAX);
  const useCarousel = $derived(items.length > GALLERY_MAX);
  /** В плитке больше 4 — показываем 4 ячейки, на последней «+N». */
  const TILE_VISIBLE_MAX = 4;
  const galleryItems = $derived(
    useGallery && items.length > TILE_VISIBLE_MAX
      ? items.slice(0, TILE_VISIBLE_MAX)
      : items,
  );
  const galleryOverflow = $derived(
    useGallery ? Math.max(0, items.length - TILE_VISIBLE_MAX) : 0,
  );
  const galleryMod = $derived(
    useGallery
      ? Math.min(items.length, TILE_VISIBLE_MAX)
      : items.length,
  );

  function updateScrollState() {
    const el = scroller;
    if (!el) {
      canPrev = false;
      canNext = false;
      return;
    }
    canPrev = el.scrollLeft > 6;
    canNext = el.scrollLeft + el.clientWidth < el.scrollWidth - 6;
  }

  function scrollCarousel(dir: -1 | 1, e: MouseEvent) {
    e.stopPropagation();
    const el = scroller;
    if (!el) return;
    const slide = el.querySelector<HTMLElement>('.uiv2-feed-post__carousel-slide');
    const gap = 8;
    const step = (slide?.offsetWidth ?? el.clientWidth * 0.9) + gap;
    el.scrollBy({ left: dir * step, behavior: uiScrollBehavior() });
  }

  function showGifBadge(item: UiV2FeedPostMedia): boolean {
    return item.kind === 'gif';
  }

  function previewAt(index: number, e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    openFeedMediaLightbox(items, index, e.currentTarget as HTMLElement, caption);
  }

  $effect(() => {
    items;
    const el = scroller;
    if (!useCarousel || !el) return;
    queueMicrotask(updateScrollState);
    const onResize = () => updateScrollState();
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  });
</script>

{#snippet mediaNode(item: UiV2FeedPostMedia, className = '', tile = false)}
  {#if item.kind === 'video'}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      class={className}
      src={toCdnProxyUrl(item.url) || item.url}
      muted
      playsinline
      loop
      preload="metadata"
      use:playWhenVisible
    ></video>
  {:else}
    <img
      class={className}
      src={toFeedImageUrl(item.url, tile ? 'tile' : 'full')}
      alt=""
      loading="lazy"
      decoding="async"
    />
  {/if}
{/snippet}

{#if items.length === 0}
  <!-- no media -->
{:else if items.length === 1}
  {@const item = items[0]}
  <button
    type="button"
    class="uiv2-feed-post__media uiv2-feed-post__media--single"
    data-post-action
    aria-label="Открыть изображение"
    onclick={(e) => previewAt(0, e)}
  >
    {#if item.kind !== 'video'}
      <img
        class="uiv2-feed-post__media-blur"
        src={toFeedImageUrl(item.url, 'tile')}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
      />
    {/if}
    {@render mediaNode(item, 'uiv2-feed-post__media-img')}
    {#if showGifBadge(item)}
      <span class="uiv2-feed-post__media-badge">GIF</span>
    {/if}
  </button>
{:else if useGallery}
  <div
    class="uiv2-feed-post__gallery uiv2-feed-post__gallery--{galleryMod}"
    role="group"
    aria-label="Изображения записи"
    data-post-action
  >
    {#each galleryItems as item, i (item.url + i)}
      {@const isLastOverflow = galleryOverflow > 0 && i === galleryItems.length - 1}
      <button
        type="button"
        class="uiv2-feed-post__gallery-cell"
        aria-label={
          isLastOverflow
            ? `Открыть изображение ${i + 1}, ещё ${galleryOverflow}`
            : `Открыть изображение ${i + 1}`
        }
        onclick={(e) => previewAt(i, e)}
      >
        {@render mediaNode(item, 'uiv2-feed-post__gallery-img', true)}
        {#if isLastOverflow}
          <span class="uiv2-feed-post__gallery-more" aria-hidden="true">+{galleryOverflow}</span>
        {:else if showGifBadge(item)}
          <span class="uiv2-feed-post__media-badge">GIF</span>
        {/if}
      </button>
    {/each}
  </div>
{:else if useCarousel}
  <div class="uiv2-feed-post__carousel-wrap" data-post-action>
    <div
      class="uiv2-feed-post__carousel"
      bind:this={scroller}
      onscroll={updateScrollState}
    >
      {#each items as item, i (item.url + i)}
        <button
          type="button"
          class="uiv2-feed-post__carousel-slide"
          aria-label={`Открыть изображение ${i + 1}`}
          onclick={(e) => previewAt(i, e)}
        >
          {@render mediaNode(item, 'uiv2-feed-post__carousel-img', true)}
          {#if showGifBadge(item)}
            <span class="uiv2-feed-post__media-badge">GIF</span>
          {/if}
        </button>
      {/each}
    </div>

    {#if canPrev || canNext}
      <div class="uiv2-feed-post__carousel-nav-row">
        <button
          type="button"
          class="uiv2-feed-post__carousel-nav"
          aria-label="Предыдущее фото"
          disabled={!canPrev}
          onclick={(e) => scrollCarousel(-1, e)}
        >
          {@html iconChevronLeft(18)}
        </button>
        <span class="uiv2-feed-post__carousel-count">{items.length}</span>
        <button
          type="button"
          class="uiv2-feed-post__carousel-nav"
          aria-label="Следующее фото"
          disabled={!canNext}
          onclick={(e) => scrollCarousel(1, e)}
        >
          {@html iconChevronRight(18)}
        </button>
      </div>
    {/if}
  </div>
{/if}
