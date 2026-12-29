import { isCapacitorNative } from '../../../native/anix-api-native';
import { isTvMode } from '../../../platform/tv';
import { bufferLimits } from './buffer-limits';
import Hls from 'hls.js';
import type { HlsConfig } from 'hls.js';
import { refererForMediaUrl } from './hls-media-context';

/**
 * Capacitor (CapacitorHttp) подменяет XHR своим интерцептором: `responseURL` приходит как
 * `https://localhost/_capacitor_http_interceptor_?u=<реальный URL>`, и hls.js резолвит относительные сегменты
 * плейлиста от localhost (404). Возвращаем реальный URL в ответ загрузчика.
 */
function unwrapInterceptorUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.includes('_capacitor_http_interceptor_')) return null;
  try {
    const u = new URL(url).searchParams.get('u');
    return u && /^https?:/i.test(u) ? u : null;
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BaseLoader = (Hls as any).DefaultConfig.loader as new (config: unknown) => any;

class CapacitorSafeLoader extends BaseLoader {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  load(context: any, config: any, callbacks: any): void {
    const onSuccess = callbacks.onSuccess;
    super.load(context, config, {
      ...callbacks,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onSuccess: (response: any, stats: any, ctx: any, details: any) => {
        const real = unwrapInterceptorUrl(response?.url);
        onSuccess(real ? { ...response, url: real } : response, stats, ctx, details);
      },
    });
  }
}

export function buildHlsConfig(): Partial<HlsConfig> {
  const tv = isTvMode();
  const limits = bufferLimits(tv, isCapacitorNative());
  return {
    ...(tv || isCapacitorNative()
      ? { loader: CapacitorSafeLoader as unknown as HlsConfig['loader'] }
      : {}),
    // Unstable CDNs / proxy: longer timeouts + deep forward buffer so a slow
    // fragment doesn't freeze playback. Keep maxBufferHole near default so we
    // don't jump the playhead through empty ranges (black frames / fake skips).
    enableWorker: true,
    lowLatencyMode: false,
    startFragPrefetch: true,
    maxBufferLength: limits.ahead,
    maxMaxBufferLength: limits.max,
    maxBufferSize: limits.megabytes * 1000 * 1000,
    backBufferLength: limits.keep,
    maxBufferHole: 0.2,
    nudgeMaxRetry: 3,
    highBufferWatchdogPeriod: 3,
    manifestLoadingTimeOut: 20_000,
    manifestLoadingMaxRetry: 6,
    manifestLoadingRetryDelay: 800,
    manifestLoadingMaxRetryTimeout: 12_000,
    levelLoadingTimeOut: 20_000,
    levelLoadingMaxRetry: 6,
    levelLoadingRetryDelay: 800,
    levelLoadingMaxRetryTimeout: 12_000,
    fragLoadingTimeOut: 60_000,
    fragLoadingMaxRetry: 10,
    fragLoadingRetryDelay: 400,
    fragLoadingMaxRetryTimeout: 20_000,
    xhrSetup: (xhr, url) => {
      const ref = refererForMediaUrl(url);
      if (!ref) return;
      try {
        xhr.setRequestHeader('Referer', ref);
      } catch { /* ignore */ }
    },
  };
}
