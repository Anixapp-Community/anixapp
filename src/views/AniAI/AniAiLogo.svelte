<script module lang="ts">
  let uidCounter = 0;
</script>

<script lang="ts">
  interface Props {
    size?: number;
    mode?: 'welcome' | 'active' | 'static';
  }

  let { size = 64, mode = 'welcome' }: Props = $props();

  const uid = `aniai-logo-${++uidCounter}`;
  const gradBaseId = `${uid}-base`;
  const gradPulseId = `${uid}-pulse`;

  const heightPx = $derived(Math.round((size * 484) / 678));
</script>

<span
  class="aniai-logo"
  class:aniai-logo--welcome={mode === 'welcome'}
  class:aniai-logo--active={mode === 'active'}
  class:aniai-logo--static={mode === 'static'}
  style="--aniai-logo-w: {size}px; --aniai-logo-h: {heightPx}px;"
  aria-hidden="true"
>
  <svg class="aniai-logo__mark" viewBox="0 0 678 484" fill="none">
    <defs>
      <linearGradient id={gradBaseId} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#f1f5f9" stop-opacity="0.82" />
        <stop offset="100%" stop-color="#94a3b8" stop-opacity="0.38" />
      </linearGradient>
      <linearGradient id={gradPulseId} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92" />
        <stop offset="100%" stop-color="#cbd5e1" stop-opacity="0.6" />
      </linearGradient>
    </defs>

    <g
      stroke="url(#{gradBaseId})"
      stroke-width="74"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M 37 37 V 372 A 75 75 0 0 0 187 372 V 114" />
      <path d="M 287.5 369 V 88.25 A 51.25 51.25 0 0 1 390 88.25 V 446" />
      <path d="M 490 114 V 372 A 75 75 0 0 0 640 372 V 37" />
    </g>

    {#if mode === 'active'}
      <g
        stroke="url(#{gradPulseId})"
        stroke-width="74"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path
          class="aniai-logo__flow aniai-logo__flow--1"
          pathLength="100"
          d="M 37 37 V 372 A 75 75 0 0 0 187 372 V 114"
        />
        <path
          class="aniai-logo__flow aniai-logo__flow--2"
          pathLength="100"
          d="M 287.5 369 V 88.25 A 51.25 51.25 0 0 1 390 88.25 V 446"
        />
        <path
          class="aniai-logo__flow aniai-logo__flow--3"
          pathLength="100"
          d="M 490 114 V 372 A 75 75 0 0 0 640 372 V 37"
        />
      </g>
    {/if}
  </svg>
</span>

<style lang="scss">
  .aniai-logo {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--aniai-logo-w);
    height: var(--aniai-logo-h);
    flex-shrink: 0;
  }

  .aniai-logo__mark {
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .aniai-logo--welcome .aniai-logo__mark {
    animation: aniaiGentleBreathe 4.8s ease-in-out infinite;
  }

  .aniai-logo--active .aniai-logo__mark {
    animation: aniaiActiveBreathe 1.4s ease-in-out infinite;
  }

  .aniai-logo__flow {
    stroke-dasharray: 28 72;
    stroke-dashoffset: 100;
    opacity: 0.75;
    animation: aniaiStrokeFlow 1.4s ease-in-out infinite;
  }

  .aniai-logo__flow--2 {
    animation-delay: -0.45s;
  }

  .aniai-logo__flow--3 {
    animation-delay: -0.9s;
  }

  @keyframes aniaiGentleBreathe {
    0%,
    100% {
      opacity: 0.85;
      transform: scale(1);
    }

    50% {
      opacity: 1;
      transform: scale(1.025);
    }
  }

  @keyframes aniaiActiveBreathe {
    0%,
    100% {
      opacity: 0.78;
      transform: scale(0.97);
    }

    50% {
      opacity: 1;
      transform: scale(1.03);
    }
  }

  @keyframes aniaiStrokeFlow {
    0% {
      stroke-dashoffset: 100;
    }

    100% {
      stroke-dashoffset: -100;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .aniai-logo__mark,
    .aniai-logo__flow {
      animation: none;
    }
  }
</style>
