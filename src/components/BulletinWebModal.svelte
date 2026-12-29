<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { portal } from '../actions/portal';
  import {
    iconChevronLeft,
    iconExternalLink,
    iconRefreshCw,
    iconX,
  } from './uikit-v3/icons';
  import { openExternalInBrowser } from '../utils/external-link';
  import {
    bulletinDialogText,
    closeBulletinDialog,
    type BulletinMorphRect,
    type BulletinMorphSource,
  } from '../stores/bulletins';

  interface Props {
    open: boolean;
    url: string;
    title?: string;
    source?: BulletinMorphSource | null;
    onClose: () => void;
  }

  let { open, url, title = 'Итоги года', source = null, onClose }: Props = $props();

  type Phase = 'closed' | 'from' | 'expanding' | 'open' | 'closing';

  let phase = $state<Phase>('closed');
  let frameKey = $state(0);
  let iframeLoaded = $state(false);
  let slowLoad = $state(false);
  let activeUrl = $state('');
  let activeTitle = $state('Итоги года');
  let activeSource = $state<BulletinMorphSource | null>(null);
  let viewportW = $state(typeof window !== 'undefined' ? window.innerWidth : 1280);
  let viewportH = $state(typeof window !== 'undefined' ? window.innerHeight : 800);

  const RECAP_URL_RE = /^https?:\/\/(?:www\.)?(?:anixart-app\.com|anixart\.tv|anixart\.app|anixartapp\.com)\/recap(?:\/|$|\?|#)/i;
  const isElectron = typeof window !== 'undefined' && Boolean((window as any).electron);
  const isWebRecapDesktop = $derived(
    !isElectron
      && RECAP_URL_RE.test(activeUrl)
      && viewportW >= 640
      && viewportH >= 560,
  );

  // В веб-версии Anixart ограничивает карточку scale: 1.1 (~880px высоты), из-за чего на 1080p/1440p/4K
  // она кажется мелкой. Мягко масштабируем сам iframe, чтобы рекап заполнял высоту монитора.
  const webIframeScale = $derived.by(() => {
    if (!isWebRecapDesktop) return 1;
    const targetH = Math.min(viewportH * 0.96, viewportW * 0.92 * (800 / 566));
    const desired = targetH / 848;
    return Math.round(Math.min(1.42, Math.max(1, desired)) * 1000) / 1000;
  });

  // Точная полуширина карточки рекапа на экране (390px * cardScale * webIframeScale / 2) для чистого выреза боковых крыльев
  const webCardHalfWidth = $derived.by(() => {
    if (!isWebRecapDesktop) return 240;
    const virtW = viewportW / webIframeScale;
    const virtH = viewportH / webIframeScale;
    const innerCardScale = Math.min((virtW - 176) / 390, (virtH - 48) / 800, 1.1);
    return Math.round((390 * innerCardScale * webIframeScale) / 2);
  });

  let raf1: number | null = null;
  let raf2: number | null = null;
  let phaseTimer: ReturnType<typeof setTimeout> | null = null;
  let slowTimer: ReturnType<typeof setTimeout> | null = null;

  const isVisible = $derived(phase !== 'closed');
  const isExpanded = $derived(phase === 'expanding' || phase === 'open');
  const showIframe = $derived(phase === 'open' && iframeLoaded);

  const strokeStart = $derived(activeSource?.strokeStart || '#ff6b7a');
  const strokeEnd = $derived(activeSource?.strokeEnd || '#ffe082');

  function clearTimers() {
    if (raf1 != null) {
      cancelAnimationFrame(raf1);
      raf1 = null;
    }
    if (raf2 != null) {
      cancelAnimationFrame(raf2);
      raf2 = null;
    }
    if (phaseTimer) {
      clearTimeout(phaseTimer);
      phaseTimer = null;
    }
    if (slowTimer) {
      clearTimeout(slowTimer);
      slowTimer = null;
    }
  }

  function computeClipFromRect(r: BulletinMorphRect | null | undefined): string {
    if (!r || typeof window === 'undefined') {
      return 'inset(8% 8% 8% 8% round 24px)';
    }
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const top = Math.max(0, Math.round(r.top));
    const left = Math.max(0, Math.round(r.left));
    const right = Math.max(0, Math.round(vw - (r.left + r.width)));
    const bottom = Math.max(0, Math.round(vh - (r.top + r.height)));
    const radius = Math.max(0, Math.round(r.radius));
    return `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`;
  }

  const clipPathStyle = $derived.by(() => {
    if (isExpanded) return 'inset(0px 0px 0px 0px round 0px)';
    return computeClipFromRect(activeSource?.rect);
  });

  const haloStyle = $derived.by(() => {
    const r = activeSource?.rect;
    if (!r) return '';
    if (isExpanded) {
      return 'left:0px;top:0px;width:100vw;height:100dvh;border-radius:0px;';
    }
    return `left:${Math.round(r.left)}px;top:${Math.round(r.top)}px;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;border-radius:${Math.round(r.radius)}px;`;
  });

  function startSlowWatch() {
    slowLoad = false;
    if (slowTimer) clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      if (!iframeLoaded) slowLoad = true;
    }, 6500);
  }

  function handleIframeLoad() {
    iframeLoaded = true;
    slowLoad = false;
    if (slowTimer) {
      clearTimeout(slowTimer);
      slowTimer = null;
    }
  }

  function handleReload() {
    iframeLoaded = false;
    frameKey += 1;
    startSlowWatch();
  }

  function handleOpenExternal() {
    if (!activeUrl) return;
    void openExternalInBrowser(activeUrl);
  }

  function requestClose() {
    if (phase === 'closed' || phase === 'closing') return;
    clearTimers();
    const reduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      phase = 'closed';
      onClose();
      return;
    }
    phase = 'closing';
    phaseTimer = setTimeout(() => {
      phaseTimer = null;
      phase = 'closed';
      onClose();
    }, 360);
  }

  $effect(() => {
    const isOpen = open;
    const nextUrl = url;
    const nextTitle = title;
    const nextSource = source;

    untrack(() => {
      if (isOpen && nextUrl) {
        clearTimers();
        activeUrl = nextUrl;
        activeTitle = nextTitle || 'Итоги года';
        activeSource = nextSource ?? null;
        iframeLoaded = false;
        frameKey += 1;
        startSlowWatch();

        const reduced = typeof window !== 'undefined'
          && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reduced) {
          phase = 'open';
          return;
        }

        phase = 'from';
        raf1 = requestAnimationFrame(() => {
          raf1 = null;
          raf2 = requestAnimationFrame(() => {
            raf2 = null;
            phase = 'expanding';
            phaseTimer = setTimeout(() => {
              phaseTimer = null;
              phase = 'open';
            }, 460);
          });
        });
      } else if (!isOpen && phase !== 'closed' && phase !== 'closing') {
        clearTimers();
        phase = 'closed';
      }
    });
  });

  onDestroy(() => {
    clearTimers();
  });

  $effect(() => {
    if (!isVisible) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
      }
    };

    const onResize = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
    };
    onResize();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    };
  });
</script>

{#if isVisible && activeUrl}
  <div
    class="bulletin-fs"
    class:bulletin-fs--from={phase === 'from'}
    class:bulletin-fs--expanding={phase === 'expanding'}
    class:bulletin-fs--open={phase === 'open'}
    class:bulletin-fs--closing={phase === 'closing'}
    style:--bfs-start={strokeStart}
    style:--bfs-end={strokeEnd}
    use:portal
    role="dialog"
    aria-modal="true"
    aria-label={activeTitle}
  >
    <!-- Мягкое затемнение подложки под морфом -->
    <div class="bulletin-fs__scrim" aria-hidden="true"></div>

    <!-- Главная полноэкранная поверхность с GPU clip-path морфом из исходной плашки / квадратика -->
    <div
      class="bulletin-fs__surface"
      style:clip-path={clipPathStyle}
    >
      <!-- Полноэкранный iframe итогов (грузится заранее в фоне) -->
      {#key `${activeUrl}::${frameKey}`}
        <iframe
          class="bulletin-fs__iframe"
          class:bulletin-fs__iframe--ready={showIframe}
          class:bulletin-fs__iframe--web-scaled={webIframeScale > 1.005}
          style:--web-scale={webIframeScale}
          src={activeUrl}
          title={activeTitle}
          allow="autoplay; fullscreen; clipboard-write; web-share"
          allowfullscreen
          referrerpolicy="no-referrer-when-downgrade"
          onload={handleIframeLoad}
        ></iframe>
      {/key}

      <!-- Веб-версия (без прокси): манга-атмосфера по бокам, продолжающая лучи и полутоны на весь экран -->
      {#if isWebRecapDesktop}
        <div
          class="bulletin-fs__web-wings"
          class:bulletin-fs__web-wings--visible={showIframe && phase === 'open'}
          style:--wing-hole={`${webCardHalfWidth + 6}px`}
          aria-hidden="true"
        >
          <div class="bulletin-fs__web-speedlines"></div>
          <div class="bulletin-fs__web-halftone"></div>
          <div class="bulletin-fs__web-glow"></div>
        </div>
      {/if}

      <!-- Бесшовный стартовый экран-морф с фоном и символикой самой плашки -->
      <div
        class="bulletin-fs__splash"
        class:bulletin-fs__splash--hidden={showIframe && phase === 'open'}
        aria-hidden={showIframe && phase === 'open'}
      >
        {#if activeSource?.bgImageUrl}
          <div
            class="bulletin-fs__splash-art"
            style:background-image={`url('${activeSource.bgImageUrl}')`}
          ></div>
        {/if}
        <div class="bulletin-fs__splash-glow"></div>

        <div class="bulletin-fs__splash-center">
          {#if activeSource?.iconUrl}
            <img class="bulletin-fs__hero-icon" src={activeSource.iconUrl} alt="" />
          {:else if activeSource?.yearParts}
            <div class="bulletin-fs__hero-tile" aria-hidden="true">
              <span class="bulletin-fs__hero-tile-inner">
                <span class="bulletin-fs__hero-tile-rays"></span>
                <span class="bulletin-fs__hero-tile-dots"></span>
                <svg class="bulletin-fs__hero-tile-svg" viewBox="0 0 36 36" fill="none">
                  <defs>
                    <linearGradient id="bfs-hero-num-grad" x1="0" y1="4" x2="0" y2="32" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stop-color="#FFF7CE" />
                      <stop offset="52%" stop-color="#FDE28A" />
                      <stop offset="100%" stop-color="#F6B95E" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M29.4 4.4L30.1 6.3L32 7L30.1 7.7L29.4 9.6L28.7 7.7L26.8 7L28.7 6.3Z"
                    fill="var(--bfs-end, #FCE08B)"
                  />
                  <path
                    d="M6.4 26.8L6.85 28.05L8.1 28.5L6.85 28.95L6.4 30.2L5.95 28.95L4.7 28.5L5.95 28.05Z"
                    fill="var(--bfs-start, #F05A78)"
                  />
                  <g transform="rotate(-7 18 18)">
                    <g transform="translate(1.5 1.55)">
                      <text class="bulletin-fs__hero-num-shadow" x="16.0" y="16.7" text-anchor="middle">{activeSource.yearParts[0]}</text>
                      <text class="bulletin-fs__hero-num-shadow" x="19.8" y="29.2" text-anchor="middle">{activeSource.yearParts[1]}</text>
                    </g>
                    <text class="bulletin-fs__hero-num-fill" x="16.0" y="16.7" text-anchor="middle">{activeSource.yearParts[0]}</text>
                    <text class="bulletin-fs__hero-num-fill" x="19.8" y="29.2" text-anchor="middle">{activeSource.yearParts[1]}</text>
                  </g>
                </svg>
              </span>
            </div>
          {/if}

          <h2 class="bulletin-fs__hero-title">{activeTitle}</h2>
          {#if activeSource?.subtitle}
            <p class="bulletin-fs__hero-sub">{activeSource.subtitle}</p>
          {/if}

          <div class="bulletin-fs__loader-dots" aria-hidden="true">
            <span></span><span></span><span></span>
          </div>

          {#if slowLoad && phase === 'open'}
            <p class="bulletin-fs__slow-hint">
              Если страница загружается слишком долго, её можно открыть в браузере.
            </p>
            <button
              type="button"
              class="bulletin-fs__fallback-btn"
              onclick={handleOpenExternal}
            >
              {@html iconExternalLink(15)}
              <span>Открыть в браузере</span>
            </button>
          {/if}
        </div>
      </div>

      <!-- Плавающие минималистичные стеклянные кнопки поверх полноэкранных итогов -->
      <div
        class="bulletin-fs__controls"
        class:bulletin-fs__controls--visible={phase === 'open'}
      >
        <button
          type="button"
          class="bulletin-fs__ctrl bulletin-fs__ctrl--mobile-back"
          onclick={requestClose}
          title="Назад"
          aria-label="Назад"
          data-tv-focusable
        >
          {@html iconChevronLeft(20)}
        </button>

        <div class="bulletin-fs__ctrl-group">
          <button
            type="button"
            class="bulletin-fs__ctrl"
            onclick={handleReload}
            title="Обновить"
            aria-label="Обновить"
            data-tv-focusable
          >
            {@html iconRefreshCw(19)}
          </button>

          <button
            type="button"
            class="bulletin-fs__ctrl"
            onclick={handleOpenExternal}
            title="Открыть в браузере"
            aria-label="Открыть в браузере"
            data-tv-focusable
          >
            {@html iconExternalLink(19)}
          </button>

          <button
            type="button"
            class="bulletin-fs__ctrl bulletin-fs__ctrl--close"
            onclick={requestClose}
            title="Закрыть (Esc)"
            aria-label="Закрыть"
            data-tv-focusable
          >
            {@html iconX(21)}
          </button>
        </div>
      </div>
    </div>

    <!-- Светящаяся градиентная рамка-ореол, синхронно растягивающаяся из исходной плашки -->
    {#if activeSource?.rect}
      <div
        class="bulletin-fs__halo"
        style={haloStyle}
        aria-hidden="true"
      ></div>
    {/if}
  </div>
{/if}

{#if $bulletinDialogText}
  <div
    class="bulletin-info-backdrop"
    use:portal
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) closeBulletinDialog();
    }}
  >
    <div class="bulletin-info-dialog" role="alertdialog" aria-modal="true" aria-label={$bulletinDialogText.title}>
      <h3 class="bulletin-info-dialog__title">{$bulletinDialogText.title}</h3>
      <p class="bulletin-info-dialog__body">{$bulletinDialogText.body}</p>
      <div class="bulletin-info-dialog__foot">
        <button type="button" class="bulletin-info-dialog__ok" onclick={closeBulletinDialog}>
          Закрыть
        </button>
      </div>
    </div>
  </div>
{/if}

<style lang="scss">
  $morph-open-ease: cubic-bezier(0.22, 1, 0.36, 1);
  $morph-close-ease: cubic-bezier(0.32, 0, 0.2, 1);

  .bulletin-fs {
    position: fixed;
    inset: 0;
    z-index: 12600;
    -webkit-app-region: no-drag;
    overflow: hidden;
  }

  .bulletin-fs__scrim {
    position: absolute;
    inset: 0;
    background: rgba(5, 5, 8, 0.78);
    backdrop-filter: var(--ui-backdrop);
    opacity: 0;
    transition: opacity 0.38s ease;
    pointer-events: none;
  }

  .bulletin-fs--expanding .bulletin-fs__scrim,
  .bulletin-fs--open .bulletin-fs__scrim {
    opacity: 1;
  }

  .bulletin-fs--closing .bulletin-fs__scrim {
    opacity: 0;
    transition: opacity 0.3s ease;
  }

  .bulletin-fs__surface {
    position: absolute;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    background: #0b0a0e;
    will-change: clip-path;
  }

  .bulletin-fs--from .bulletin-fs__surface {
    transition: none;
  }

  .bulletin-fs--expanding .bulletin-fs__surface,
  .bulletin-fs--open .bulletin-fs__surface {
    transition: clip-path 0.48s $morph-open-ease;
  }

  .bulletin-fs--closing .bulletin-fs__surface {
    transition: clip-path 0.35s $morph-close-ease;
  }

  // Синхронный градиентный ореол рамки при растягивании/сворачивании
  .bulletin-fs__halo {
    position: fixed;
    z-index: 4;
    pointer-events: none;
    border: none;
    background:
      linear-gradient(135deg, var(--bfs-start, #ff6b7a), var(--bfs-end, #ffe082)) border-box;
    -webkit-mask:
      linear-gradient(#fff 0 0) padding-box,
      linear-gradient(#fff 0 0);
    mask:
      linear-gradient(#fff 0 0) padding-box,
      linear-gradient(#fff 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    box-shadow: 0 0 28px color-mix(in srgb, var(--bfs-start, #ff6b7a) 45%, transparent);
    opacity: 1;
    will-change: left, top, width, height, border-radius, opacity;
  }

  .bulletin-fs--from .bulletin-fs__halo {
    transition: none;
    opacity: 1;
  }

  .bulletin-fs--expanding .bulletin-fs__halo,
  .bulletin-fs--open .bulletin-fs__halo {
    opacity: 0;
    transition:
      left 0.48s $morph-open-ease,
      top 0.48s $morph-open-ease,
      width 0.48s $morph-open-ease,
      height 0.48s $morph-open-ease,
      border-radius 0.48s $morph-open-ease,
      opacity 0.36s ease 0.14s;
  }

  .bulletin-fs--closing .bulletin-fs__halo {
    opacity: 0.92;
    transition:
      left 0.35s $morph-close-ease,
      top 0.35s $morph-close-ease,
      width 0.35s $morph-close-ease,
      height 0.35s $morph-close-ease,
      border-radius 0.35s $morph-close-ease,
      opacity 0.16s ease;
  }

  .bulletin-fs__iframe {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    background: #0b0a0e;
    opacity: 0;
    transition: opacity 0.32s ease;

    &--ready {
      opacity: 1;
    }

    &--web-scaled {
      top: 50%;
      left: 50%;
      right: auto;
      bottom: auto;
      width: calc(100vw / var(--web-scale, 1));
      height: calc(100dvh / var(--web-scale, 1));
      transform: translate(-50%, -50%) scale(var(--web-scale, 1));
      transform-origin: center center;
    }
  }

  // Полноэкранное манга-дополнение для веб-версии поверх боковых полей (без прокси и без перекрытия карточки)
  .bulletin-fs__web-wings {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
    overflow: hidden;
    mix-blend-mode: screen;
    opacity: 0;
    transition: opacity 0.55s ease;
    // Вырезаем ровно ширину центральной карточки, чтобы лучи начинались мягко сразу за её краями
    -webkit-mask-image: linear-gradient(
      90deg,
      #000 0%,
      #000 calc(50% - var(--wing-hole, 240px) - 72px),
      transparent calc(50% - var(--wing-hole, 240px)),
      transparent calc(50% + var(--wing-hole, 240px)),
      #000 calc(50% + var(--wing-hole, 240px) + 72px),
      #000 100%
    );
    mask-image: linear-gradient(
      90deg,
      #000 0%,
      #000 calc(50% - var(--wing-hole, 240px) - 72px),
      transparent calc(50% - var(--wing-hole, 240px)),
      transparent calc(50% + var(--wing-hole, 240px)),
      #000 calc(50% + var(--wing-hole, 240px) + 72px),
      #000 100%
    );

    &--visible {
      opacity: 1;
    }
  }

  .bulletin-fs__web-speedlines {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 170vmax;
    height: 170vmax;
    opacity: 0.22;
    background:
      repeating-conic-gradient(
        from 0deg at 50% 50%,
        transparent 0 3.1deg,
        color-mix(in srgb, var(--bfs-end, #ffe082) 55%, transparent) 3.3deg 3.65deg,
        transparent 3.85deg 7deg
      ),
      repeating-conic-gradient(
        from 1.4deg at 50% 50%,
        transparent 0 5.2deg,
        color-mix(in srgb, var(--bfs-start, #ff6b7a) 52%, transparent) 5.4deg 6deg,
        transparent 6.2deg 11deg
      ),
      repeating-conic-gradient(
        from 2.6deg at 50% 50%,
        transparent 0 8.6deg,
        rgba(255, 255, 255, 0.28) 8.8deg 9.2deg,
        transparent 9.4deg 13deg
      );
    transform: translate(-50%, -50%) rotate(0deg);
    animation: bfs-wings-spin 48s linear infinite;
  }

  .bulletin-fs__web-halftone {
    position: absolute;
    inset: 0;
    opacity: 0.34;
    background: radial-gradient(
      circle,
      color-mix(in srgb, var(--bfs-start, #ff6b7a) 68%, transparent) 1.2px,
      transparent 1.75px
    ) 0 0 / 8px 8px;
    -webkit-mask-image:
      linear-gradient(25deg, #000 0%, transparent 34%),
      linear-gradient(205deg, #000 0%, transparent 32%);
    mask-image:
      linear-gradient(25deg, #000 0%, transparent 34%),
      linear-gradient(205deg, #000 0%, transparent 32%);
  }

  .bulletin-fs__web-glow {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(circle at 12% 28%, color-mix(in srgb, var(--bfs-start, #ff6b7a) 22%, transparent), transparent 44%),
      radial-gradient(circle at 88% 72%, color-mix(in srgb, var(--bfs-end, #ffe082) 18%, transparent), transparent 46%);
  }

  @keyframes bfs-wings-spin {
    from {
      transform: translate(-50%, -50%) rotate(0deg);
    }
    to {
      transform: translate(-50%, -50%) rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bulletin-fs__web-speedlines {
      animation: none;
    }
  }

  .bulletin-fs--closing .bulletin-fs__iframe {
    opacity: 0.35;
    transition: opacity 0.18s ease;
  }

  // Бесшовный splash-экран во время морфа и загрузки итогов
  .bulletin-fs__splash {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: grid;
    place-items: center;
    background:
      radial-gradient(
        circle at 50% 42%,
        color-mix(in srgb, var(--bfs-start, #ff6b7a) 22%, #130b0f) 0%,
        #0b0a0e 72%
      );
    opacity: 1;
    transform: scale(1);
    transition: opacity 0.34s ease, transform 0.38s $morph-open-ease;

    &--hidden {
      opacity: 0;
      transform: scale(1.03);
      pointer-events: none;
    }
  }

  .bulletin-fs--closing .bulletin-fs__splash {
    opacity: 0.85;
    transform: scale(1);
    transition: opacity 0.2s ease;
  }

  .bulletin-fs__splash-art {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center;
    opacity: 0.42;
    filter: saturate(1.15);
    pointer-events: none;
  }

  .bulletin-fs__splash-glow {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      circle at 50% 48%,
      color-mix(in srgb, var(--bfs-end, #ffe082) 16%, transparent) 0%,
      rgba(9, 8, 12, 0.52) 55%,
      rgba(9, 8, 12, 0.88) 100%
    );
    pointer-events: none;
  }

  .bulletin-fs__splash-center {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 1.5rem;
    max-width: 26rem;
    animation: bfs-hero-in 0.42s $morph-open-ease both;
  }

  .bulletin-fs__hero-icon {
    width: 76px;
    height: 76px;
    border-radius: var(--ui-radius-xl);
    object-fit: contain;
    filter: drop-shadow(0 12px 28px rgba(0, 0, 0, 0.55));
    margin-bottom: 1rem;
  }

  .bulletin-fs__hero-tile {
    position: relative;
    display: block;
    width: 78px;
    height: 78px;
    padding: 2.5px;
    border-radius: var(--ui-radius-xl);
    margin-bottom: 1rem;
    background: linear-gradient(
      135deg,
      var(--bfs-start, #f05a78) 0%,
      color-mix(in srgb, var(--bfs-start, #f05a78) 48%, var(--bfs-end, #fce08b)) 48%,
      var(--bfs-end, #fce08b) 100%
    );
    box-shadow:
      0 0 26px color-mix(in srgb, var(--bfs-start, #f05a78) 44%, transparent),
      0 16px 40px rgba(0, 0, 0, 0.56);
  }

  .bulletin-fs__hero-tile-inner {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    border-radius: var(--ui-radius-xl);
    overflow: hidden;
    background:
      radial-gradient(
        circle at 18% 14%,
        color-mix(in srgb, var(--bfs-start, #f05a78) 30%, transparent) 0%,
        transparent 60%
      ),
      radial-gradient(
        circle at 86% 90%,
        color-mix(in srgb, var(--bfs-end, #fce08b) 24%, transparent) 0%,
        transparent 58%
      ),
      #0b0a0e;
  }

  .bulletin-fs__hero-tile-rays {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 185%;
    height: 185%;
    transform: translate(-50%, -50%);
    opacity: 0.68;
    background: repeating-conic-gradient(
      from 4deg at 50% 50%,
      color-mix(in srgb, var(--bfs-end, #fce08b) 50%, transparent) 0deg 2.2deg,
      transparent 2.2deg 13deg,
      color-mix(in srgb, var(--bfs-start, #f05a78) 56%, transparent) 13deg 15.2deg,
      transparent 15.2deg 27deg
    );
    -webkit-mask-image: radial-gradient(circle at center, transparent 14%, #000 54%);
    mask-image: radial-gradient(circle at center, transparent 14%, #000 54%);
  }

  .bulletin-fs__hero-tile-dots {
    position: absolute;
    inset: 0;
    opacity: 0.72;
    background-image: radial-gradient(
      circle,
      color-mix(in srgb, var(--bfs-start, #f05a78) 72%, transparent) 1.2px,
      transparent 1.5px
    );
    background-size: 6px 6px;
    -webkit-mask-image: radial-gradient(circle at center, transparent 36%, #000 92%);
    mask-image: radial-gradient(circle at center, transparent 36%, #000 92%);
  }

  .bulletin-fs__hero-tile-svg {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    display: block;
  }

  .bulletin-fs__hero-num-shadow,
  .bulletin-fs__hero-num-fill {
    font-family: 'Montserrat', 'Inter', 'Segoe UI', system-ui, sans-serif;
    font-weight: 900;
    font-size: 14.6px;
    letter-spacing: -0.7px;
    paint-order: stroke fill;
    stroke-linejoin: round;
    stroke-linecap: round;
  }

  .bulletin-fs__hero-num-shadow {
    fill: var(--bfs-start, #f05a78);
    stroke: #0b0a0e;
    stroke-width: 2.5px;
  }

  .bulletin-fs__hero-num-fill {
    fill: url(#bfs-hero-num-grad);
    stroke: #130b10;
    stroke-width: 2.3px;
  }

  .bulletin-fs__hero-title {
    margin: 0;
    font-size: 1.35rem;
    font-weight: 700;
    color: #fff;
    letter-spacing: -0.01em;
  }

  .bulletin-fs__hero-sub {
    margin: 0.35rem 0 0;
    font-size: 0.9rem;
    line-height: 1.4;
    color: rgba(255, 255, 255, 0.72);
  }

  .bulletin-fs__loader-dots {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin-top: 1.25rem;

    span {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--bfs-end, #ffe082);
      opacity: 0.35;
      animation: bfs-dot-pulse 1.1s ease-in-out infinite;

      &:nth-child(2) {
        animation-delay: 0.16s;
      }

      &:nth-child(3) {
        animation-delay: 0.32s;
      }
    }
  }

  .bulletin-fs__slow-hint {
    margin: 1rem 0 0;
    font-size: 0.82rem;
    line-height: 1.45;
    color: rgba(255, 255, 255, 0.6);
  }

  .bulletin-fs__fallback-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    margin-top: 0.65rem;
    padding: 0.55rem 1.05rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: var(--bfs-end, #ffe082);
    color: #141416;
    font-family: inherit;
    font-size: 0.84rem;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 0.14s ease, transform 0.12s ease;

    &:hover {
      opacity: 0.92;
    }

    &:active {
      transform: scale(0.97);
    }
  }

  // Кнопки управления в едином стиле с .recap-icon-button рекапа (прозрачные 40×40 круги на линии тулбара)
  .bulletin-fs__controls {
    position: absolute;
    top: calc(var(--safe-top, 0px) + 27px);
    left: 16px;
    right: 16px;
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    pointer-events: none;
    opacity: 0;
    transform: translateY(-4px);
    transition: opacity 0.22s ease, transform 0.22s $morph-open-ease;

    &--visible {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .bulletin-fs__ctrl-group {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0;
    background: transparent;
    pointer-events: auto;
    -webkit-app-region: no-drag;
  }

  .bulletin-fs__ctrl {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: #ffffffd9;
    cursor: pointer;
    pointer-events: auto;
    -webkit-app-region: no-drag;
    transition: opacity 0.15s ease, background-color 0.15s ease, color 0.15s ease, transform 0.12s ease;

    &:hover {
      background: #ffffff1a;
      color: #fff;
    }

    &:active {
      transform: scale(0.94);
    }

    &--mobile-back {
      display: none;
    }
  }

  @keyframes bfs-hero-in {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes bfs-dot-pulse {
    0%, 100% {
      opacity: 0.3;
      transform: scale(0.85);
    }
    50% {
      opacity: 1;
      transform: scale(1.15);
    }
  }

  @mixin bulletin-fs-mobile {
    .bulletin-fs__controls {
      top: calc(var(--safe-top, 0px) + 10px);
      left: 10px;
      right: 10px;
      justify-content: space-between;
    }

    .bulletin-fs__ctrl--mobile-back {
      display: inline-flex;
    }

    .bulletin-fs__ctrl--close {
      display: none;
    }
  }

  :global(html.mobile-mode) {
    @include bulletin-fs-mobile;
  }

  @media (max-width: 640px) {
    @include bulletin-fs-mobile;
  }

  :global(html.tv-mode) {
    .bulletin-fs__ctrl:focus-visible {
      outline: 2px solid var(--ui-accent, #e35454);
      outline-offset: 2px;
    }
  }

  .bulletin-info-backdrop {
    position: fixed;
    inset: 0;
    z-index: 12650;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.6);
    backdrop-filter: var(--ui-backdrop);
    -webkit-app-region: no-drag;
  }

  .bulletin-info-dialog {
    width: min(420px, 100%);
    padding: 1.25rem;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-surface-1, #1c1c1f);
    color: var(--ui-text, #f2f2f2);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.5);
  }

  .bulletin-info-dialog__title {
    margin: 0 0 0.5rem;
    font-size: 1rem;
    font-weight: 600;
  }

  .bulletin-info-dialog__body {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.5;
    white-space: pre-wrap;
    color: var(--ui-muted);
  }

  .bulletin-info-dialog__foot {
    display: flex;
    justify-content: flex-end;
    margin-top: 1rem;
  }

  .bulletin-info-dialog__ok {
    padding: 0.5rem 1rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--ui-text, #fff) 10%, transparent);
    color: var(--ui-text, #f2f2f2);
    font-family: inherit;
    font-size: 0.86rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: color-mix(in srgb, var(--ui-text, #fff) 16%, transparent);
    }
  }
</style>
