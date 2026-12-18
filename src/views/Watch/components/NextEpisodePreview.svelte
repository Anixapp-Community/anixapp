<script lang="ts">
  import { onDestroy } from 'svelte';
  import { isDashUrl, isHlsUrl } from '../_utils';
  import { detachHls, swapMediaSource } from '../core/hls-engine';

  interface Props {
    visible: boolean;
    url: string;
    nextEp: number;
    /** 0–100, заливка как на зелёной кнопке пропуска */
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
  <div
    class="next-ep-preview"
    class:next-ep-preview--visible={visible}
    aria-hidden={!visible}
  >
    <button
      type="button"
      class="next-ep-preview__card"
      class:next-ep-preview__card--shown={visible}
      class:next-ep-preview__card--chrome-up={visible && chromeUp}
      class:next-ep-preview__card--chrome-down={visible && !chromeUp}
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
        <div class="next-ep-preview__scrim" aria-hidden="true"></div>
        <div
          class="next-ep-preview__cta"
          style:--cta-pct="{fillPct}"
          aria-hidden="true"
        >
          <span class="next-ep-preview__cta-fill"></span>
          <span class="next-ep-preview__cta-label">
            Следующая {nextEp} серия
            <span class="next-ep-preview__arrow">→</span>
          </span>
        </div>
      {/if}
    </button>
  </div>
{/if}

<style>
  .next-ep-preview {
    position: absolute;
    inset: 0;
    z-index: 12;
    pointer-events: none;
  }

  .next-ep-preview__card {
    --card-ease: cubic-bezier(0.22, 1, 0.36, 1);
    --ep-accent: var(--uikit-v2-accent, var(--color-accent, #3b82f6));
    position: absolute;
    right: clamp(0.75rem, 2.2vw, 1.5rem);
    left: auto;
    bottom: clamp(1rem, 2.8vh, 1.75rem);
    width: clamp(176px, 28vw, 296px);
    aspect-ratio: 16 / 9;
    max-height: min(26vh, 11.5rem);
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 16px;
    overflow: hidden;
    cursor: pointer;
    background: var(--uikit-v2-surface, #141418);
    opacity: 0;
    transform: translate3d(0, 14px, 0) scale(0.94);
    pointer-events: none;
    box-shadow: none;
    will-change: transform, bottom, opacity, box-shadow;
    transition:
      opacity 0.38s var(--card-ease),
      transform 0.48s var(--card-ease),
      bottom 0.45s var(--card-ease),
      box-shadow 0.35s ease,
      filter 0.3s ease;
  }

  .next-ep-preview__card--shown {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
    pointer-events: auto;
    box-shadow: 0 16px 40px color-mix(in srgb, #000 54%, transparent);
  }

  .next-ep-preview__card--chrome-down {
    bottom: clamp(1rem, 2.8vh, 1.75rem);
  }

  .next-ep-preview__card--chrome-up {
    bottom: calc(var(--player-clearance, 110px) + env(safe-area-inset-bottom));
  }

  .next-ep-preview__card--shown:hover {
    transform: translate3d(0, -5px, 0) scale(1.035);
    box-shadow:
      0 22px 48px color-mix(in srgb, #000 58%, transparent),
      0 0 28px color-mix(in srgb, var(--ep-accent) 24%, transparent);
    filter: brightness(1.04);
  }

  .next-ep-preview__card--shown:hover .next-ep-preview__cta {
    transform: translateY(-1px) scale(1.02);
    box-shadow:
      0 6px 18px color-mix(in srgb, #000 38%, transparent),
      0 0 18px color-mix(in srgb, var(--ep-accent) 30%, transparent);
  }

  .next-ep-preview__card--shown:hover .next-ep-preview__video--ready {
    transform: scale(1.04);
  }

  .next-ep-preview__card--shown:active {
    transform: translate3d(0, -2px, 0) scale(1.01);
    transition-duration: 0.16s;
  }

  .next-ep-preview__card:not(.next-ep-preview__card--shown) {
    position: fixed;
    left: -9999px;
    right: auto;
    top: 0;
    bottom: auto;
    width: 160px;
    height: 90px;
    max-height: none;
    opacity: 0;
    transform: none;
    will-change: auto;
  }

  .next-ep-preview__card:focus-visible {
    outline: 2px solid color-mix(in srgb, #fff 70%, transparent);
    outline-offset: 3px;
  }

  .next-ep-preview__video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    background: #000;
    opacity: 0;
    transform: scale(1);
    transition:
      opacity 0.35s ease,
      transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .next-ep-preview__video--ready {
    opacity: 1;
  }

  .next-ep-preview__scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      180deg,
      transparent 40%,
      color-mix(in srgb, var(--uikit-v2-bg, #09090b) 56%, transparent) 78%,
      color-mix(in srgb, var(--uikit-v2-bg, #09090b) 82%, transparent) 100%
    );
    pointer-events: none;
    animation: next-ep-fade-in 0.35s ease both;
  }

  .next-ep-preview__cta {
    position: absolute;
    right: 0.55rem;
    bottom: 0.55rem;
    left: 0.55rem;
    isolation: isolate;
    overflow: hidden;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2rem;
    padding: 0 0.8rem;
    border-radius: 10px;
    background: color-mix(in srgb, var(--uikit-v2-surface, #16161c) 72%, rgba(8, 8, 10, 0.72));
    backdrop-filter: blur(14px) saturate(1.25);
    -webkit-backdrop-filter: blur(14px) saturate(1.25);
    color: #fff;
    font-size: clamp(0.74rem, 1.35vw, 0.86rem);
    font-weight: 650;
    letter-spacing: -0.01em;
    box-shadow: 0 4px 14px color-mix(in srgb, #000 36%, transparent);
    transform: translateY(0) scale(1);
    transition:
      transform 0.35s cubic-bezier(0.22, 1, 0.36, 1),
      box-shadow 0.3s ease;
    animation: next-ep-fade-in 0.36s ease 0.06s both;
  }

  .next-ep-preview__cta-fill {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 0;
    background: linear-gradient(
      90deg,
      var(--ep-accent) 0%,
      var(--ep-accent) max(0%, calc(var(--cta-pct) * 1% - 14px)),
      color-mix(in srgb, var(--ep-accent) 76%, #fff 16%) calc(var(--cta-pct) * 1%),
      color-mix(in srgb, var(--ep-accent) 26%, transparent) calc(var(--cta-pct) * 1% + 14px),
      transparent calc(var(--cta-pct) * 1% + 28px)
    );
    transition: background 0.12s linear;
  }

  .next-ep-preview__cta-label {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
    text-shadow: 0 1px 6px color-mix(in srgb, #000 40%, transparent);
  }

  .next-ep-preview__arrow {
    font-size: 1.05em;
    line-height: 1;
    transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .next-ep-preview__card--shown:hover .next-ep-preview__arrow {
    transform: translateX(3px);
  }

  @keyframes next-ep-fade-in {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @media (max-width: 720px) {
    .next-ep-preview__card--shown,
    .next-ep-preview__card {
      width: clamp(164px, 44vw, 230px);
      right: 0.65rem;
      border-radius: 13px;
    }

    .next-ep-preview__card--chrome-up {
      bottom: calc(var(--player-clearance, 98px) + env(safe-area-inset-bottom));
    }

    .next-ep-preview__card--chrome-down {
      bottom: 0.85rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .next-ep-preview__card,
    .next-ep-preview__cta,
    .next-ep-preview__video,
    .next-ep-preview__arrow {
      transition-duration: 0.01ms !important;
    }
  }
</style>
