<script lang="ts">
  import { isTvMode } from '../platform/tv';

  type Flake = {
    x: number;
    size: number;
    dur: number;
    delay: number;
    drift: number;
    opacity: number;
    kind: 0 | 1;
  };

  const ALL_FLAKES: Flake[] = [
    { x: 3,  size: 13, dur: 9.2,  delay: -1.4, drift: 12,  opacity: 0.42, kind: 0 },
    { x: 9,  size: 17, dur: 11.4, delay: -6.2, drift: -14, opacity: 0.34, kind: 1 },
    { x: 15, size: 12, dur: 8.6,  delay: -3.5, drift: 10,  opacity: 0.48, kind: 0 },
    { x: 21, size: 16, dur: 10.8, delay: -8.1, drift: -11, opacity: 0.30, kind: 1 },
    { x: 27, size: 14, dur: 9.7,  delay: -2.0, drift: 15,  opacity: 0.44, kind: 0 },
    { x: 33, size: 11, dur: 8.2,  delay: -5.4, drift: -9,  opacity: 0.36, kind: 0 },
    { x: 39, size: 18, dur: 12.1, delay: -9.3, drift: 14,  opacity: 0.32, kind: 1 },
    { x: 45, size: 13, dur: 9.0,  delay: -0.9, drift: -12, opacity: 0.46, kind: 0 },
    { x: 51, size: 15, dur: 10.4, delay: -4.8, drift: 11,  opacity: 0.38, kind: 1 },
    { x: 57, size: 12, dur: 8.8,  delay: -7.2, drift: -13, opacity: 0.42, kind: 0 },
    { x: 63, size: 17, dur: 11.6, delay: -2.7, drift: 16,  opacity: 0.30, kind: 1 },
    { x: 69, size: 13, dur: 9.4,  delay: -6.5, drift: -10, opacity: 0.45, kind: 0 },
    { x: 75, size: 16, dur: 10.9, delay: -1.8, drift: 12,  opacity: 0.34, kind: 1 },
    { x: 81, size: 12, dur: 8.5,  delay: -5.1, drift: -14, opacity: 0.46, kind: 0 },
    { x: 87, size: 18, dur: 11.8, delay: -8.7, drift: 11,  opacity: 0.32, kind: 1 },
    { x: 93, size: 14, dur: 9.5,  delay: -3.2, drift: -12, opacity: 0.44, kind: 0 },
    { x: 97, size: 11, dur: 8.9,  delay: -6.9, drift: 9,   opacity: 0.36, kind: 0 },
  ];

  const tv = isTvMode();
  const flakes = tv ? ALL_FLAKES.filter((_, i) => i % 3 === 0) : ALL_FLAKES;
</script>

<div class="top-snowfall" class:top-snowfall--tv={tv} aria-hidden="true">
  {#each flakes as f, idx (idx)}
    <span
      class="top-snowfall__flake"
      style="left:{f.x}%;--sf-size:{f.size}px;--sf-dur:{f.dur}s;--sf-delay:{f.delay}s;--sf-drift:{f.drift}px;--sf-op:{f.opacity};"
    >
      {#if f.kind === 1}
        <svg viewBox="0 0 24 24" width={f.size} height={f.size} fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07" />
          <path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5M4.5 9.5L7 12l-2.5 2.5M19.5 9.5L17 12l2.5 2.5" />
        </svg>
      {:else}
        <svg viewBox="0 0 24 24" width={f.size} height={f.size} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
          <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
        </svg>
      {/if}
    </span>
  {/each}
</div>

<style lang="scss">
  .top-snowfall {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 136px;
    z-index: 45;
    overflow: hidden;
    pointer-events: none;
    user-select: none;
    color: var(--color-text, #ffffff);
    mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
    -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
  }

  .top-snowfall--tv {
    height: 118px;
    // Fade each flake without compositing a full-width masked surface.
    mask-image: none;
    -webkit-mask-image: none;
    contain: strict;

    .top-snowfall__flake {
      animation-name: tv-snowfall-drop;
    }
  }

  @keyframes tv-snowfall-drop {
    0% { transform: translate3d(0, -10px, 0); }
    55% { opacity: var(--sf-op, 0.4); }
    100% {
      opacity: 0;
      transform: translate3d(var(--sf-drift, 12px), 140px, 0) rotate(150deg);
    }
  }

  .top-snowfall__flake {
    position: absolute;
    top: -22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--sf-size, 14px);
    height: var(--sf-size, 14px);
    opacity: var(--sf-op, 0.4);
    will-change: transform;
    animation: top-snowfall-drop var(--sf-dur, 10s) linear var(--sf-delay, 0s) infinite;
  }

  @keyframes top-snowfall-drop {
    0% {
      transform: translate3d(0, -10px, 0) rotate(0deg);
    }
    50% {
      transform: translate3d(var(--sf-drift, 12px), 78px, 0) rotate(90deg);
    }
    100% {
      transform: translate3d(0, 158px, 0) rotate(180deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .top-snowfall {
      display: none;
    }
  }
</style>
