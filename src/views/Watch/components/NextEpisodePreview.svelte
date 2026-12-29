<script lang="ts">
  import { onDestroy } from 'svelte';
  import { iconArrowRight } from '../../../components/uikit-v3/icons';
  import { isDashUrl, isHlsUrl } from '../_utils';
  import { detachHls, swapMediaSource } from '../core/hls-engine';

  interface Props {
    visible: boolean;
    url: string;
    nextEp: number;
    /** 0–100, заполнение до перехода к следующей серии */
    countdownPct?: number;
    mediaReady?: boolean;
    /** Интерфейс плеера виден — плашка выше контролов */
    chromeUp?: boolean;
    bufferAt?: number;
    playAt?: number;
    onready?: () => void;
    onselect?: () => void;
  }

  let {
    visible = false,
    url = '',
    nextEp,
    countdownPct = 0,
    mediaReady = false,
    chromeUp = true,
    bufferAt = 6 * 60,
    playAt = 6 * 60 + 20,
    onready,
    onselect,
  }: Props = $props();

  let videoEl = $state<HTMLVideoElement | null>(null);
  let loadGen = 0;
  let armedUrl = '';
  let readyTimer: ReturnType<typeof setTimeout> | null = null;

  const fillPct = $derived(Math.min(100, Math.max(0, countdownPct)));

  function clearReadyTimer() {
    if (readyTimer) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
  }

  function tearDown() {
    clearReadyTimer();
    const v = videoEl;
    if (!v) return;
    try { v.pause(); } catch { /* ignore */ }
    detachHls(v);
    try { v.removeAttribute('src'); v.load(); } catch { /* ignore */ }
  }

  function seekWhenReady(v: HTMLVideoElement, t: number) {
    const apply = () => {
      try {
        if (Number.isFinite(v.duration) && v.duration > 0) {
          v.currentTime = Math.min(t, Math.max(0, v.duration - 1));
        } else {
          v.currentTime = t;
        }
      } catch { /* ignore */ }
    };
    if (v.readyState >= 1) apply();
    else v.addEventListener('loadedmetadata', apply, { once: true });
  }

  $effect(() => {
    const src = url;
    const v = videoEl;
    if (!src || !v) return;
    if (src === armedUrl) return;
    armedUrl = src;
    const gen = ++loadGen;
    clearReadyTimer();

    v.muted = true;
    v.defaultMuted = true;
    v.volume = 0;
    v.playsInline = true;

    const markReady = () => {
      if (gen !== loadGen) return;
      clearReadyTimer();
      seekWhenReady(v, bufferAt);
      try { v.pause(); } catch { /* ignore */ }
      onready?.();
    };

    readyTimer = setTimeout(() => {
      if (gen !== loadGen) return;
      onready?.();
    }, 8000);

    if (isHlsUrl(src) || isDashUrl(src)) {
      const result = swapMediaSource(v, src, { forceNew: true, onReady: markReady });
      if (!result.isHls && !result.isDash) {
        const onCan = () => {
          v.removeEventListener('canplay', onCan);
          markReady();
        };
        v.addEventListener('canplay', onCan);
      }
    } else {
      detachHls(v);
      v.src = src;
      const onCan = () => {
        v.removeEventListener('canplay', onCan);
        markReady();
      };
      v.addEventListener('canplay', onCan);
      v.load();
    }
  });

  $effect(() => {
    const v = videoEl;
    if (!v || !url) return;
    if (visible) {
      seekWhenReady(v, playAt);
      v.muted = true;
      void v.play().catch(() => {});
    } else {
      try { v.pause(); } catch { /* ignore */ }
      if (armedUrl) seekWhenReady(v, bufferAt);
    }
  });

  onDestroy(() => {
    loadGen++;
    tearDown();
  });
</script>

{#if url || visible}
  <div class="next-ep-preview" aria-hidden={!visible}>
    <button
      type="button"
      class="next-ep-preview__card"
      class:next-ep-preview__card--shown={visible}
      class:next-ep-preview__card--chrome-up={visible && chromeUp}
      disabled={!visible}
      tabindex={visible ? 0 : -1}
      onclick={(e) => {
        e.stopPropagation();
        onselect?.();
      }}
      onpointerdown={(e) => e.stopPropagation()}
      aria-label={`Следующая ${nextEp} серия`}
    >
      {#if url}
        <video
          bind:this={videoEl}
          class="next-ep-preview__video"
          class:next-ep-preview__video--ready={mediaReady}
          muted
          playsinline
          preload="auto"
          disablepictureinpicture
        ></video>
      {/if}
      {#if visible}
        <span class="next-ep-preview__cta" aria-hidden="true">
          <span class="next-ep-preview__cta-fill" style:transform="scaleX({fillPct / 100})"></span>
          Следующая {nextEp} серия
          {@html iconArrowRight(16)}
        </span>
      {/if}
    </button>
  </div>
{/if}

<style>
  .next-ep-preview {
    position: absolute;
    inset: var(--player-top) var(--player-right) var(--player-bottom) var(--player-left);
    container: next-ep / size;
    z-index: 12;
    pointer-events: none;
  }

  .next-ep-preview__card {
    position: absolute;
    right: clamp(8px, 2.4cqw, 26px);
    bottom: clamp(10px, 2.8cqh, 26px);
    width: clamp(200px, 28cqw, 288px);
    max-width: calc(100% - 16px);
    aspect-ratio: 16 / 9;
    min-height: 44px;
    max-height: 34cqh;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--watch-radius);
    overflow: hidden;
    cursor: pointer;
    background: var(--watch-panel);
    box-shadow: var(--watch-shadow);
    color: var(--watch-ink);
    font: inherit;
  }

  .next-ep-preview__card--shown { pointer-events: auto; }
  .next-ep-preview__card--chrome-up { bottom: var(--player-clearance); }
  .next-ep-preview__card:active .next-ep-preview__cta { background: var(--watch-raised); }

  /* Keep the preloaded video attached until the countdown begins. */
  .next-ep-preview__card:not(.next-ep-preview__card--shown) {
    position: fixed;
    inset: 0 auto auto -9999px;
    width: 160px;
    height: 90px;
    max-height: none;
    opacity: 0;
  }

  .next-ep-preview__video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
  }

  .next-ep-preview__video--ready { opacity: 1; }

  .next-ep-preview__card::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    background: linear-gradient(transparent 35%, var(--watch-overlay));
  }

  .next-ep-preview__cta {
    position: absolute;
    inset: auto 8px 8px;
    z-index: 2;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 36px;
    padding: 4px 8px;
    border-radius: var(--ui-radius-md);
    background: var(--watch-float);
    font-size: 0.84rem;
    line-height: 1.25;
    font-weight: 600;
    text-wrap: balance;
  }

  .next-ep-preview__cta-fill {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: var(--watch-tint);
    border-bottom: 3px solid var(--watch-active);
    transform-origin: left;
  }

  @media (hover: hover) {
    .next-ep-preview__card:hover .next-ep-preview__cta { background: var(--watch-raised); }
  }

  @media (prefers-reduced-motion: no-preference) {
    .next-ep-preview__cta { transition: background-color var(--ui-duration) ease; }
    .next-ep-preview__cta-fill { transition: transform 120ms linear; }
    .next-ep-preview__video { transition: opacity 180ms ease; }
  }

  /* Leave the central play and skip controls reachable in a short player. */
  @container next-ep (max-height: 510px) and (max-width: 610px) {
    .next-ep-preview__card--chrome-up {
      width: clamp(88px, 50cqw - 92px, 200px);
      bottom: clamp(64px, 40cqh, var(--player-clearance));
      border-radius: var(--ui-radius-md);
    }
    .next-ep-preview__card--chrome-up .next-ep-preview__cta {
      inset: auto 3px 3px;
      padding: 3px;
      border-radius: var(--ui-radius-sm);
      font-size: 0.75rem;
    }
    .next-ep-preview__card--chrome-up :global(svg) { display: none; }
  }
</style>
