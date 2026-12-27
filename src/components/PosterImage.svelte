<script module lang="ts">
  const pendingPosters = new WeakMap<Element, () => void>();
  let posterObserver: IntersectionObserver | undefined;

  function observePoster(node: HTMLElement, enter: () => void) {
    posterObserver ??= new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const callback = pendingPosters.get(entry.target);
        posterObserver?.unobserve(entry.target);
        pendingPosters.delete(entry.target);
        callback?.();
      }
    }, { rootMargin: '400px 0px' });
    pendingPosters.set(node, enter);
    posterObserver.observe(node);
    return () => {
      if (pendingPosters.delete(node)) posterObserver?.unobserve(node);
    };
  }
</script>

<script lang="ts">
  import { isTvMode } from '../platform/tv';
  import { untrack } from 'svelte';
  import {
    toCdnProxyUrl,
    toCdnThumbnailUrl,
    toPosterDisplayUrl,
    fromCdnProxyUrl,
    unwrapCdnUrl,
    isAnixartCdnUrl,
    type PosterThumbPreset,
  } from '../utils/posterUrl';
  import {
    buildAnixAppProxyImageUrl,
    isAnixAppProxyImagesEnabled,
    isImageProxyModeActive,
    markDirectImageHostFailed,
    onImageProxyModeChange,
  } from '../services/anixapp-proxy';

  interface Props {
    src?: string | null;
    alt?: string;
    class?: string;
    loading?: 'lazy' | 'eager';
    /** Если задан — Electron отдаёт физически уменьшенный постер под область */
    thumb?: PosterThumbPreset | null;
    /** Подбирать размер превью динамически по реальной ширине/высоте элемента (с шагом кэширования) */
    adaptive?: boolean;
    /** Не подставлять mirror-* хост (для собственных медиафайлов anixmedia) */
    noMirror?: boolean;
  }

  let {
    src = '',
    alt = '',
    class: className = '',
    loading = 'lazy',
    thumb = null,
    adaptive = false,
    noMirror = false,
  }: Props = $props();

  // TV WebViews may fetch lazy images several screens ahead. Only prepare
  // mirror URLs, retry listeners and the image once its card is near the screen.
  let deferred = $state(isTvMode() && typeof IntersectionObserver !== 'undefined'
    && untrack(() => loading === 'lazy' && (thumb === 'cardVertical' || thumb === 'cardHorizontal')));

  function waitForCard(node: HTMLElement) {
    return { destroy: observePoster(node, () => {
      inView = true;
      deferred = false;
    }) };
  }

  let loaded = $state(false);
  let failed = $state(false);
  let imgSrc = $state('');
  let retryTimer = $state<ReturnType<typeof setTimeout> | null>(null);
  let adaptiveSize = $state<{ w: number; h: number } | null>(null);
  let lastSourceKey = '';

  function computeAdaptiveSize(w: number, h: number): { w: number; h: number } | null {
    if (!Number.isFinite(w) || w < 24 || !Number.isFinite(h) || h < 24) return null;
    const dpr = typeof window !== 'undefined'
      ? Math.min(2, Math.max(1, Math.round((window.devicePixelRatio || 1) * 2) / 2))
      : 1;
    const ratio = Math.max(0.4, Math.min(2.5, h / w));
    // Квантуем с шагом 64px, чтобы кэш миниатюр не раздувался при плавном ресайзе окна
    const bucketW = Math.min(640, Math.max(128, Math.ceil((w * dpr) / 64) * 64));
    const bucketH = Math.min(960, Math.max(128, Math.round(bucketW * ratio)));
    return { w: bucketW, h: bucketH };
  }

  function proxiedSrc(raw: string, preferMirror: boolean): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const https = fromCdnProxyUrl(trimmed);
    const target = preferMirror ? (buildCdnMirrorHttps(https) || https) : https;
    if (adaptive && adaptiveSize) {
      return toCdnThumbnailUrl(target, adaptiveSize.w, adaptiveSize.h);
    }
    if (thumb) return toPosterDisplayUrl(target, thumb);
    return toCdnProxyUrl(target);
  }

  /** Только HTTPS зеркала (без повторного anix-cdn), чтобы не плодить mirror-mirror-*. */
  function buildCdnMirrorHttps(url: string): string {
    const source = fromCdnProxyUrl(url?.trim() ?? '');
    if (!source) return '';
    try {
      const parsed = new URL(source.startsWith('http') ? source : `https://${source}`);
      const host = parsed.hostname.replace(/^www\./, '');
      if (host.startsWith('mirror-') || host.startsWith('mirror.')) return parsed.toString();
      const parts = host.split('.');
      parsed.hostname = parts.length > 2
        ? `mirror-${parts[0]}.${parts.slice(1).join('.')}`
        : `mirror.${host}`;
      return parsed.toString();
    } catch {
      return '';
    }
  }

  const normalizedSrc = $derived(proxiedSrc(src ?? '', false));
  const mirrorSrc = $derived(noMirror ? '' : proxiedSrc(src ?? '', true));
  const showImage = $derived(Boolean(normalizedSrc) && Boolean(imgSrc));
  const showFallback = $derived(!normalizedSrc || (failed && !loaded));

  function clearRetryTimer() {
    if (retryTimer != null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  $effect(() => {
    if (deferred) return;
    const sourceKey = (src ?? '').trim();
    const next = normalizedSrc;
    untrack(() => {
      const sourceChanged = sourceKey !== lastSourceKey;
      lastSourceKey = sourceKey;
      clearRetryTimer();
      hostIdx = 0;
      round = 0;
      proxyFallbackTriggered = false;
      if (sourceChanged || !loaded) {
        loaded = false;
      }
      failed = false;
      retrying = false;
      imgSrc = candidates[0] || next;
      clearLoadTimer();
      if (next && inView && !loaded) armLoadTimer();
    });
  });

  $effect(() => {
    return () => clearRetryTimer();
  });

  /** Кандидаты хостов: основной → AnixApp Proxy (если включён) → зеркало → оригинал. */
  const candidates = $derived.by(() => {
    const raw = unwrapCdnUrl((src ?? '').trim());
    let direct = '';
    try {
      const u = new URL(raw);
      if (/^mirror-/.test(u.hostname) && /^mirror-s\./.test(u.hostname)) {
        u.hostname = u.hostname.replace(/^mirror-/, '');
        direct = u.toString();
      }
    } catch {
      /* ignore */
    }
    const proxyTarget = direct || raw;
    const proxyCandidate =
      isAnixAppProxyImagesEnabled() && /^https?:\/\//i.test(proxyTarget) && isAnixartCdnUrl(proxyTarget)
        ? buildAnixAppProxyImageUrl(proxyTarget)
        : '';
    // Вне Electron прямой URL надёжнее зеркала; как только прямой CDN упал — сразу идём через AnixApp Proxy.
    const isElectron = typeof window !== 'undefined' && !!(window as unknown as { electron?: unknown }).electron;
    const preferProxy = Boolean(proxyCandidate) && isImageProxyModeActive();
    const list = preferProxy
      ? [proxyCandidate, normalizedSrc, mirrorSrc, raw]
      : direct && !isElectron
        ? [direct, proxyCandidate, normalizedSrc, mirrorSrc]
        : [normalizedSrc, proxyCandidate, mirrorSrc, raw];
    const filtered = list.filter(Boolean);
    return filtered.filter((u, i) => filtered.indexOf(u) === i);
  });

  /** Если картинка не пришла за это время — считаем хост зависшим и идём дальше. */
  const LOAD_TIMEOUT_MS = 8000;
  const ROUND_DELAY_MS = [1500, 5000];
  const MAX_ROUNDS = 2;
  let hostIdx = 0;
  let round = 0;
  let proxyFallbackTriggered = false;
  let loadTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Картинка подошла к экрану. Ленивая (`loading="lazy"`) до этого не грузится вовсе —
   * таймаут, взведённый раньше, принимал ожидание за зависший хост и уводил её в ретраи.
   */
  let inView = untrack(() => loading) === 'eager';
  /** Уже была ошибка: ленивая картинка под `display:none` не загрузится — повторы грузим сразу. */
  let retrying = $state(false);

  function clearLoadTimer() {
    if (loadTimer != null) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
  }

  function handleLoad() {
    clearLoadTimer();
    loaded = true;
    failed = false;
  }

  function withBust(baseUrl: string, n: number): string {
    try {
      const parsed = new URL(baseUrl, 'anix-cdn://asset/');
      parsed.searchParams.set('_retry', String(n));
      parsed.searchParams.set('_t', String(Date.now()));
      return parsed.toString();
    } catch {
      const sep = baseUrl.includes('?') ? '&' : '?';
      return `${baseUrl}${sep}_retry=${n}&_t=${Date.now()}`;
    }
  }

  function armLoadTimer() {
    clearLoadTimer();
    loadTimer = setTimeout(() => {
      loadTimer = null;
      if (!loaded) handleError();
    }, LOAD_TIMEOUT_MS);
  }

  function tryCandidate(delay: number) {
    clearRetryTimer();
    const list = candidates;
    if (!list.length) {
      failed = true;
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      const base = list[hostIdx % list.length];
      imgSrc = round === 0 && hostIdx === 0 ? base : withBust(base, round * 10 + hostIdx);
      if (inView) armLoadTimer();
    }, delay);
  }

  function handleError() {
    retrying = true;
    loaded = false;
    clearLoadTimer();
    const failedSrc = imgSrc;
    if (failedSrc && !failedSrc.includes('/api/anixapp-proxy/image?')) {
      const target = unwrapCdnUrl(failedSrc);
      if (/^https?:\/\//i.test(target) && isAnixartCdnUrl(target)) {
        markDirectImageHostFailed(target);
      }
    }
    const list = candidates;
    if (!list.length) {
      failed = true;
      return;
    }
    if (
      !proxyFallbackTriggered
      && round === 0
      && isImageProxyModeActive()
      && list[0]?.includes('/api/anixapp-proxy/image?')
      && !failedSrc.includes('/api/anixapp-proxy/image?')
    ) {
      proxyFallbackTriggered = true;
      hostIdx = 0;
      round = 0;
      tryCandidate(0);
      return;
    }
    if (failedSrc.includes('/api/anixapp-proxy/image?')) {
      proxyFallbackTriggered = true;
    }
    hostIdx += 1;
    if (hostIdx >= list.length) {
      hostIdx = 0;
      round += 1;
      failed = true;
      if (round >= MAX_ROUNDS) {
        clearRetryTimer();
        clearLoadTimer();
        return;
      }
      const delay = ROUND_DELAY_MS[Math.min(round - 1, ROUND_DELAY_MS.length - 1)];
      tryCandidate(delay);
      return;
    }
    tryCandidate(200);
  }

  /** Таймаут — только для картинки у экрана; ленивую браузер начинает грузить сам, когда она подходит к нему. */
  function watchInView(node: HTMLImageElement) {
    const cleanups: Array<() => void> = [];

    // TV uses fixed thumbnail presets. Avoid a second URL and a layout read per card.
    if (adaptive && !(isTvMode() && thumb) && typeof ResizeObserver !== 'undefined') {
      let debounceTimer: ReturnType<typeof setTimeout> | null = null;
      const updateFromRect = (w: number, h: number, immediate: boolean) => {
        const next = computeAdaptiveSize(w, h);
        if (!next) return;
        const apply = () => {
          if (adaptiveSize && adaptiveSize.w === next.w && adaptiveSize.h === next.h) return;
          adaptiveSize = next;
        };
        if (immediate) {
          apply();
        } else {
          if (debounceTimer != null) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            debounceTimer = null;
            apply();
          }, 160);
        }
      };

      const initialRect = node.getBoundingClientRect();
      updateFromRect(initialRect.width, initialRect.height, true);

      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const rect = entry.contentRect;
        updateFromRect(rect.width, rect.height, adaptiveSize == null);
      });
      ro.observe(node);
      cleanups.push(() => {
        if (debounceTimer != null) clearTimeout(debounceTimer);
        ro.disconnect();
      });
    }

    if (inView || typeof IntersectionObserver === 'undefined') {
      inView = true;
    } else {
      cleanups.push(observePoster(node, () => {
        inView = true;
        if (!loaded && loadTimer == null && retryTimer == null) armLoadTimer();
      }));
    }

    return {
      destroy: () => {
        for (const fn of cleanups) fn();
      },
    };
  }

  /** Сеть вернулась / приложение снова на экране — повторяем сразу, если картинка так и не загрузилась. */
  function kick(resetRounds = false) {
    if (loaded || !normalizedSrc) return;
    if (resetRounds) {
      round = 0;
      proxyFallbackTriggered = false;
    } else if (round >= MAX_ROUNDS) {
      return;
    }
    hostIdx = 0;
    tryCandidate(0);
  }

  $effect(() => {
    if (deferred) return;
    const onOnline = () => kick(true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') kick(false);
    };
    const offProxyMode = onImageProxyModeChange(() => {
      if (loaded || !normalizedSrc || proxyFallbackTriggered) return;
      proxyFallbackTriggered = true;
      hostIdx = 0;
      round = 0;
      tryCandidate(0);
    });
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      offProxyMode();
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      clearLoadTimer();
    };
  });
</script>

{#if deferred}
  <span class="poster-image__preloader {className}" aria-hidden="true" use:waitForCard></span>
{:else if !loaded && !showFallback}
  <span class="poster-image__preloader {className}" aria-hidden="true"></span>
{/if}
{#if !deferred && showImage}
  <img
    class={className}
    class:poster-image--loading={!loaded}
    class:poster-image--loaded={loaded}
    src={imgSrc}
    {alt}
    loading={retrying ? 'eager' : loading}
    decoding="async"
    data-anix-img-fallback="managed"
    onload={handleLoad}
    onerror={handleError}
    use:watchInView
    style:display={failed && !loaded ? 'none' : null}
  />
{/if}
{#if !deferred && showFallback}
  <span class="poster-image__fallback {className}" aria-hidden="true"></span>
{/if}
