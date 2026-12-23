<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { navigate } from '../../stores/navigation';
  import { openWatchModal } from '../../stores/modals';
  import AnimatedMediaOverlay from '../AnimatedMediaOverlay.svelte';
  import type { OverviewBanner } from '../../utils/overview';
  import { parseBannerReleaseId } from '../../utils/heroPlayback';
  import {
    clearSteamSlideMediaInflight,
    getSteamSlideMedia,
    getSteamSlideMediaInflight,
    setSteamSlideMedia,
    setSteamSlideMediaInflight,
    warmSteamImage,
    type SteamSlideMediaCacheValue,
  } from '../../services/steam-carousel-cache';
  import { buildScreenshotUrl } from '../../utils/posterUrl';
  import { iconChevronLeft, iconChevronRight, iconPlay } from '../icons';

  interface Props {
    items: OverviewBanner[];
    initialActiveIndex?: number;
    onActiveIndexChange?: (index: number) => void;
  }

  type SlideMedia = SteamSlideMediaCacheValue;

  let { items, initialActiveIndex = 0, onActiveIndexChange }: Props = $props();

  const AUTO_ADVANCE_SEC = 8;
  /** Длительность текущего слайда: 8 с или целое число проигрываний видео баннера */
  let slideDurationMs = AUTO_ADVANCE_SEC * 1000;
  /** Слайд, для которого таймер уже подогнан под видео (повторно не сбрасываем) */
  let slideSyncedId = 0;
  const tvMode = import.meta.env.VITE_TV_MODE === '1';
  const SLIDE_ANIM_MS = tvMode ? 0 : 520;
  let activeIndex = $state(0);
  let initialIndexApplied = false;
  let animDir = $state<0 | 1 | -1>(0);
  let animating = $state(false);
  let thumbPreview = $state('');
  let autoPaused = $state(false);
  let slideProgress = $state(0);
  let progressRaf: number | null = null;
  let progressElapsedMs = 0;
  let progressLastTs = 0;
  let animTimer: ReturnType<typeof setTimeout> | null = null;
  let carouselPointerInside = false;
  let carouselFocusInside = false;

  let slideMediaById = $state<Record<number, SlideMedia>>({});
  const appliedMediaKeys = new Map<number, string>();
  const requestedMediaKeys = new Map<number, string>();
  let lastCoverCatalogKey = '';

  const count = $derived(items.length);
  const activeBanner = $derived(items[activeIndex] ?? null);
  const prevBanner = $derived(count > 1 ? items[(activeIndex - 1 + count) % count] : null);
  const nextBanner = $derived(count > 1 ? items[(activeIndex + 1) % count] : null);

  const activeMedia = $derived(activeBanner ? slideMediaById[activeBanner.id] : undefined);
  const displayPoster = $derived(
    thumbPreview || activeMedia?.poster || activeBanner?.image || ''
  );
  /** Anixart 11+: анимированный баннер, пока не выбран скриншот */
  const bannerAnimation = $derived(
    !tvMode && activeBanner?.imageAnimation && !thumbPreview
      ? activeBanner.imageAnimation
      : ''
  );

  function resolveAbsoluteUrl(url: string | null | undefined): string {
    if (!url) return '';
    try {
      const absolute = new URL(url, window.location.href).href;
      if (absolute.startsWith('http://') || absolute.startsWith('https://')) return absolute;
    } catch {
      /* ignore */
    }
    return url;
  }

  async function loadSlideMedia(banner: OverviewBanner): Promise<SlideMedia> {
    const cacheKey = [
      banner.id,
      banner.image,
      'banner-image',
    ].join('|');
    requestedMediaKeys.set(banner.id, cacheKey);

    const cached = getSteamSlideMedia(cacheKey);
    if (cached) {
      void warmSteamImage(cached.poster);
      if (
        requestedMediaKeys.get(banner.id) === cacheKey
        && appliedMediaKeys.get(banner.id) !== cacheKey
      ) {
        appliedMediaKeys.set(banner.id, cacheKey);
        slideMediaById = { ...slideMediaById, [banner.id]: cached };
      }
      return cached;
    }

    const pending = getSteamSlideMediaInflight(cacheKey);
    if (pending) {
      const media = await pending;
      if (requestedMediaKeys.get(banner.id) === cacheKey) {
        appliedMediaKeys.set(banner.id, cacheKey);
        slideMediaById = { ...slideMediaById, [banner.id]: media };
      }
      return media;
    }

    const task = (async () => {
      const fallback = resolveAbsoluteUrl(banner.image);
      const releaseId = parseBannerReleaseId(banner);

      // Фон слайда — картинка баннера (banner.image), не кадр из галереи релиза.
      const poster = fallback;
      let screenshots: string[] = [];

      if (releaseId) {
        const api = window.anixApi?.release;
        if (api?.info) {
          try {
            const data = await api.info(releaseId, true);
            const release = data?.release as Record<string, unknown> | undefined;
            const shots = (release?.screenshot_images ?? release?.screenshots) as string[] | undefined;
            if (shots?.length) {
              screenshots = shots
                .slice(0, 4)
                .map((s) => buildScreenshotUrl(s))
                .filter(Boolean);
            }
          } catch {
            /* ignore */
          }
        }
      }

      const media: SlideMedia = {
        poster: resolveAbsoluteUrl(poster),
        screenshots,
      };
      setSteamSlideMedia(cacheKey, media);
      if (requestedMediaKeys.get(banner.id) === cacheKey) {
        appliedMediaKeys.set(banner.id, cacheKey);
        slideMediaById = { ...slideMediaById, [banner.id]: media };
      }
      void warmSteamImage(media.poster);
      if (!tvMode) for (const screenshot of media.screenshots) void warmSteamImage(screenshot);
      return media;
    })().finally(() => {
      clearSteamSlideMediaInflight(cacheKey);
    });

    setSteamSlideMediaInflight(cacheKey, task);
    return task;
  }

  function preloadNeighbors(
    index = activeIndex,
    bannerItems: OverviewBanner[] = items,
  ) {
    const itemCount = bannerItems.length;
    if (itemCount === 0) return;
    const indices = new Set([
      index,
      (index + 1) % itemCount,
      (index - 1 + itemCount) % itemCount,
    ]);
    for (const idx of indices) {
      const banner = bannerItems[idx];
      if (banner) void loadSlideMedia(banner);
    }
  }

  async function preloadAllCovers(bannerItems: OverviewBanner[]) {
    if (tvMode) return;
    for (const banner of bannerItems) {
      if (banner.image) void warmSteamImage(resolveAbsoluteUrl(banner.image));
    }

    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(4, bannerItems.length) },
      async () => {
        while (cursor < bannerItems.length) {
          const banner = bannerItems[cursor++];
          if (!banner) continue;
          await loadSlideMedia(banner);
        }
      }
    );
    await Promise.allSettled(workers);
  }

  function peekPoster(banner: OverviewBanner | null): string {
    if (!banner) return '';
    const cached = slideMediaById[banner.id];
    return cached?.poster || banner.image || '';
  }

  function syncAutoPaused() {
    autoPaused = carouselPointerInside || carouselFocusInside;
  }

  function pauseAutoAdvance() {
    carouselPointerInside = true;
    syncAutoPaused();
  }

  function resumeAutoAdvance() {
    carouselPointerInside = false;
    syncAutoPaused();
  }

  function pauseAutoAdvanceForFocus() {
    carouselFocusInside = true;
    syncAutoPaused();
  }

  function resumeAutoAdvanceAfterFocus() {
    carouselFocusInside = false;
    syncAutoPaused();
  }

  function beginAnim(dir: 1 | -1, nextIndex: number) {
    if (animating || count <= 1) return;
    animating = true;
    animDir = dir;
    thumbPreview = '';
    activeIndex = nextIndex;
    onActiveIndexChange?.(nextIndex);
    progressElapsedMs = 0;
    slideProgress = 0;
    slideDurationMs = AUTO_ADVANCE_SEC * 1000;
    slideSyncedId = 0;

    if (animTimer != null) clearTimeout(animTimer);
    animTimer = setTimeout(() => {
      animTimer = null;
      animDir = 0;
      animating = false;
      preloadNeighbors();
    }, SLIDE_ANIM_MS);
  }

  function goTo(index: number) {
    if (count === 0 || animating) return;
    const next = ((index % count) + count) % count;
    if (next === activeIndex) return;

    const forward = (next - activeIndex + count) % count;
    const backward = (activeIndex - next + count) % count;
    const dir: 1 | -1 = forward <= backward ? 1 : -1;
    beginAnim(dir, next);
  }

  function goNext() {
    goTo(activeIndex + 1);
  }

  function goPrev() {
    goTo(activeIndex - 1);
  }

  function openBanner(banner: OverviewBanner) {
    const action = banner.action.trim();
    if (!action) return;
    if (banner.type === 1) {
      const rid = parseInt(action, 10);
      if (rid) navigate(`/release/${rid}`);
      return;
    }
    if (banner.type === 2) {
      if (window.electron?.openExternal) window.electron.openExternal(action);
      else window.open(action, '_blank', 'noopener,noreferrer');
      return;
    }
    if (banner.type === 3) {
      const cid = parseInt(action, 10);
      if (cid) navigate(`/collection/${cid}`);
    }
  }

  function watchBanner(banner: OverviewBanner) {
    const id = parseBannerReleaseId(banner);
    if (!id) return openBanner(banner);
    openWatchModal(id, banner.title || 'Просмотр');
  }

  /**
   * Видео баннера готово: слайд длится целое число его проигрываний (ближайшее к 8 с),
   * чтобы перелистывание совпадало с концом ролика. Отсчёт начинается вместе с видео.
   */
  function syncSlideToVideo(bannerId: number, video: HTMLVideoElement) {
    if (activeBanner?.id !== bannerId || slideSyncedId === bannerId) return;
    const sec = video.duration;
    if (!Number.isFinite(sec) || sec <= 0) return;
    const loops = Math.max(1, Math.round(AUTO_ADVANCE_SEC / sec));
    slideSyncedId = bannerId;
    slideDurationMs = loops * sec * 1000;
    progressElapsedMs = video.currentTime * 1000;
    slideProgress = Math.min(1, progressElapsedMs / slideDurationMs);
  }

  function startProgressTimer() {
    if (tvMode) return;
    stopProgressTimer();
    progressLastTs = 0;

    const tick = (now: number) => {
      if (progressLastTs === 0) progressLastTs = now;
      const delta = Math.min(now - progressLastTs, 100);
      progressLastTs = now;

      if (!autoPaused && !animating && count > 1) {
        progressElapsedMs += delta;
        slideProgress = Math.min(1, progressElapsedMs / slideDurationMs);
        if (progressElapsedMs >= slideDurationMs) {
          progressElapsedMs = 0;
          slideProgress = 0;
          goNext();
        }
      }

      progressRaf = requestAnimationFrame(tick);
    };

    progressRaf = requestAnimationFrame(tick);
  }

  function stopProgressTimer() {
    if (progressRaf != null) {
      cancelAnimationFrame(progressRaf);
      progressRaf = null;
    }
    progressLastTs = 0;
  }

  $effect(() => {
    const index = activeIndex;
    const bannerItems = items;
    const coverCatalogKey = bannerItems.map((banner) => `${banner.id}:${banner.image}`).join('|');
    untrack(() => {
      preloadNeighbors(index, bannerItems);
      if (coverCatalogKey !== lastCoverCatalogKey) {
        lastCoverCatalogKey = coverCatalogKey;
        void preloadAllCovers(bannerItems);
      }
    });
  });

  onMount(() => {
    startProgressTimer();
    return () => stopProgressTimer();
  });

  $effect(() => {
    const n = items.length;
    if (initialIndexApplied || n === 0) return;
    const clamped = Math.max(0, Math.min(initialActiveIndex, n - 1));
    activeIndex = clamped;
    initialIndexApplied = true;
  });

  onDestroy(() => {
    if (animTimer != null) clearTimeout(animTimer);
    stopProgressTimer();
  });
</script>

{#if items.length > 0}
  <section
    class="steam-hero"
    class:steam-hero--paused={autoPaused}
    aria-label="Подборка"
    onmouseenter={pauseAutoAdvance}
    onmouseleave={resumeAutoAdvance}
    onfocusin={pauseAutoAdvanceForFocus}
    onfocusout={resumeAutoAdvanceAfterFocus}
  >
    <div class="steam-hero__frame">
      {#if count > 1}
        <button
          type="button"
          class="steam-hero__peek steam-hero__peek--left"
          aria-label="Предыдущий"
          onclick={goPrev}
          disabled={animating}
        >
          {#if peekPoster(prevBanner)}
            <img class="steam-hero__peek-img" src={peekPoster(prevBanner)} alt="" decoding="async" />
          {/if}
          <span class="steam-hero__peek-shade" aria-hidden="true"></span>
          {#if prevBanner?.title}
            <span class="steam-hero__peek-title">{prevBanner.title}</span>
          {/if}
          <span class="steam-hero__peek-arrow" aria-hidden="true">{@html iconChevronLeft(20)}</span>
        </button>
      {/if}

      <div
        class="steam-hero__main"
        class:steam-hero__main--anim-next={animDir === 1}
        class:steam-hero__main--anim-prev={animDir === -1}
      >
        {#if activeBanner}
          <article
            class="steam-hero__card"
            role="group"
            aria-label={activeBanner.title || 'Баннер'}
          >
            <div
              class="steam-hero__media"
              role="img"
              aria-label={activeBanner.title || 'Баннер'}
            >
              {#if displayPoster}
                <img
                  class="steam-hero__media-backdrop"
                  src={displayPoster}
                  alt=""
                  decoding="async"
                  aria-hidden="true"
                />
                <img
                  class="steam-hero__poster"
                  src={displayPoster}
                  alt=""
                  decoding="async"
                  fetchpriority="high"
                />
                {#key activeBanner.id}
                  <AnimatedMediaOverlay
                    src={bannerAnimation}
                    class="steam-hero__anim"
                    onReady={(video) => syncSlideToVideo(activeBanner.id, video)}
                  />
                {/key}
              {:else}
                <div class="steam-hero__poster steam-hero__poster--placeholder"></div>
              {/if}

            </div>

            <div class="steam-hero__panel">
              <div class="steam-hero__panel-body">
                {#if activeBanner.title}
                  <h2 class="steam-hero__title">{activeBanner.title}</h2>
                {/if}
                {#if activeBanner.description}
                  <p class="steam-hero__desc">{activeBanner.description}</p>
                {/if}

                {#if activeMedia?.screenshots?.length}
                  <div class="steam-hero__shots" role="list" aria-label="Скриншоты">
                    {#each activeMedia.screenshots as shot, i (shot)}
                      <button
                        type="button"
                        class="steam-hero__shot"
                        class:steam-hero__shot--active={thumbPreview === shot}
                        aria-label={`Скриншот ${i + 1}`}
                        onmouseenter={() => { thumbPreview = shot; }}
                        onmouseleave={() => { thumbPreview = ''; }}
                        onclick={() => openBanner(activeBanner)}
                      >
                        <img src={shot} alt="" loading="lazy" decoding="async" />
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              <div class="steam-hero__actions">
                <button
                  type="button"
                  class="steam-hero__btn steam-hero__btn--primary"
                  onclick={() => watchBanner(activeBanner)}
                >
                  <span class="steam-hero__btn-icon" aria-hidden="true">{@html iconPlay(16)}</span>
                  Смотреть
                </button>
                <button
                  type="button"
                  class="steam-hero__btn steam-hero__btn--ghost"
                  onclick={() => openBanner(activeBanner)}
                >
                  Подробнее
                </button>
              </div>
            </div>
          </article>
        {/if}
      </div>

      {#if count > 1}
        <button
          type="button"
          class="steam-hero__peek steam-hero__peek--right"
          aria-label="Следующий"
          onclick={goNext}
          disabled={animating}
        >
          {#if peekPoster(nextBanner)}
            <img class="steam-hero__peek-img" src={peekPoster(nextBanner)} alt="" decoding="async" />
          {/if}
          <span class="steam-hero__peek-shade" aria-hidden="true"></span>
          {#if nextBanner?.title}
            <span class="steam-hero__peek-title">{nextBanner.title}</span>
          {/if}
          <span class="steam-hero__peek-arrow" aria-hidden="true">{@html iconChevronRight(20)}</span>
        </button>
      {/if}
    </div>

    {#if count > 1}
      <div class="steam-hero__dots" role="tablist" aria-label="Слайды">
        {#each items as banner, i (banner.id)}
          <button
            type="button"
            role="tab"
            class="steam-hero__dot"
            class:steam-hero__dot--active={i === activeIndex}
            class:steam-hero__dot--paused={i === activeIndex && autoPaused}
            aria-label={`Слайд ${i + 1}`}
            aria-selected={i === activeIndex}
            onclick={() => goTo(i)}
            disabled={animating}
          >
            <span
              class="steam-hero__dot-fill"
              style:transform={i === activeIndex ? `scaleX(${slideProgress})` : 'scaleX(0)'}
            ></span>
          </button>
        {/each}
      </div>
    {/if}
  </section>
{/if}
