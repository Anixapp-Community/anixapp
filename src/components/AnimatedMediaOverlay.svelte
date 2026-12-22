<script lang="ts" module>
  /** Общий наблюдатель для анимированных обложек/аватаров/постеров: пауза за пределами окна. */
  const animatedMediaCallbacks = new WeakMap<Element, (visible: boolean) => void>();
  const animatedMediaSyncSet = new Set<() => void>();
  let animatedMediaIo: IntersectionObserver | null = null;
  let animatedMediaVisBound = false;

  function ensureAnimatedMediaObservers() {
    if (typeof window === 'undefined') return;
    if (!animatedMediaIo && typeof IntersectionObserver !== 'undefined') {
      animatedMediaIo = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            animatedMediaCallbacks.get(entry.target)?.(entry.isIntersecting);
          }
        },
        { rootMargin: '80px 0px', threshold: 0.01 },
      );
    }
    if (!animatedMediaVisBound) {
      animatedMediaVisBound = true;
      document.addEventListener('visibilitychange', () => {
        for (const sync of animatedMediaSyncSet) sync();
      });
    }
  }
</script>

<script lang="ts">
  /**
   * Анимированная версия картинки (Anixart 11+: poster_animation, avatar_animation,
   * cover_animation…): короткое видео без звука по кругу поверх статичного изображения,
   * как LoopVideoView в Android. Пока видео не готово или не загрузилось, видна картинка.
   */
  import { resolveCdnAssetUrl } from '../utils/posterUrl';

  interface Props {
    src?: string | null;
    class?: string;
    /** Принудительная пауза (например, скрытый слайд профиля или открытый подэкран). */
    paused?: boolean;
    /** Видео впервые готово к показу (длительность уже известна) */
    onReady?: (video: HTMLVideoElement) => void;
  }

  let { src, class: className = '', paused = false, onReady }: Props = $props();

  const reducedMotion = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const raw = $derived(typeof src === 'string' ? src.trim() : '');
  const proxied = $derived(raw ? resolveCdnAssetUrl(raw) : '');
  /** Прокси CDN может не отдать видео — тогда пробуем прямую ссылку, потом сдаёмся. */
  let attempt = $state(0);
  let ready = $state(false);
  let videoEl = $state<HTMLVideoElement | null>(null);
  let inView = $state(false);

  $effect(() => {
    void raw;
    attempt = 0;
    ready = false;
  });

  const videoSrc = $derived.by(() => {
    if (import.meta.env.VITE_TV_MODE === '1' || !raw || reducedMotion) return '';
    if (attempt === 0) return proxied || raw;
    if (attempt === 1 && proxied && proxied !== raw && /^https?:\/\//.test(raw)) return raw;
    return '';
  });

  function syncPlay() {
    const el = videoEl;
    if (!el) return;
    if (inView && !paused && !document.hidden) {
      if (el.paused) void el.play().catch(() => {});
    } else if (!el.paused) {
      el.pause();
    }
  }

  $effect(() => {
    const el = videoEl;
    if (!el) return;
    ensureAnimatedMediaObservers();
    animatedMediaCallbacks.set(el, (visible) => {
      inView = visible;
    });
    animatedMediaSyncSet.add(syncPlay);
    animatedMediaIo?.observe(el);
    return () => {
      animatedMediaIo?.unobserve(el);
      animatedMediaCallbacks.delete(el);
      animatedMediaSyncSet.delete(syncPlay);
      el.pause();
    };
  });

  $effect(() => {
    void inView;
    void paused;
    void videoSrc;
    syncPlay();
  });

  function onCanPlay(e: Event) {
    if (!ready) {
      ready = true;
      onReady?.(e.currentTarget as HTMLVideoElement);
    }
    syncPlay();
  }

  function onError() {
    ready = false;
    attempt += 1;
  }
</script>

{#if videoSrc}
  <video
    bind:this={videoEl}
    class="animated-media {className}"
    class:animated-media--ready={ready}
    src={videoSrc}
    muted
    loop
    playsinline
    disablepictureinpicture
    preload="metadata"
    aria-hidden="true"
    tabindex="-1"
    oncanplay={onCanPlay}
    onerror={onError}
  ></video>
{/if}

<style>
  .animated-media {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: inherit;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.3s ease;
  }

  .animated-media--ready {
    opacity: 1;
  }
</style>
