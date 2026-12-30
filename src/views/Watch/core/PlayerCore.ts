import { mediaTicketUrl } from '../../../services/anixapp-proxy';
import { isTvMode } from '../../../platform/tv';
import { isCustomSourceId } from '../../../../electron/lib/custom-sources.mjs';
import { notifyHistoryChanged } from '../../../utils/favorites-events';
import { resolveOfficialHistorySourceId } from '../../../utils/official-history-source';
import { isLocalMediaUrl } from '../../../utils/local-media-url';
import { canRetryViaProxy, isHlsUrl } from '../_utils';
import { bufferAheadAtPlayhead, detachHls, getAttachedHls, startHlsFromTime, swapMediaSource, type StreamQuality } from './hls-engine';
import { prefetchEpisodeUrl, resolveEpisodeUrlCached, invalidateEpisodeUrlCache, type ResolvedEpisodeMedia } from './url-cache';
import { UpscaleController } from './upscale';
import { SurroundController } from './surround-audio';

export type PlayerCorePlayOpts = {
  url: string;
  useVideo: boolean;
  ep: number;
  title: string;
  sourceName: string;
  dubberId: string;
  seekTime?: number;
  manualHeight?: string;
  initialPaused?: boolean;
  volume: number;
  muted?: boolean;
  onFallback: () => void;
  onReresolve: (savedTime: number, wasPaused: boolean, cause?: 'refresh-ticket') => void;
  /** Soft mid-watch reconnect (HLS backoff / stall). */
  onReconnect?: (active: boolean) => void;
  onStreamQuality?: (quality: StreamQuality) => void;
  syncPlaybackRate: () => void;
  releaseId?: string;
  sourceId?: string;
  dubberName?: string;
};

const WD_DELAY_MS = 5_000;
const WD_LONG_DELAY_MS = 20_000;
const STALL_TICK_MS = 6_000;
/** Progressive: waiting/stalled longer than this → soft reconnect kick. */
const PROGRESSIVE_WAIT_MS = 10_000;
/** Soft stall kicks before full reresolve (× STALL_TICK_MS). */
const STALL_SOFT_TICKS = 2;

export class PlayerCore {
  video: HTMLVideoElement | null = null;
  iframe: HTMLIFrameElement | null = null;

  origEpUrl = '';
  readonly upscale = new UpscaleController();
  readonly surround = new SurroundController();

  private wdTimer: ReturnType<typeof setTimeout> | null = null;
  private wdGen = 0;
  private stallCheckTimer: ReturnType<typeof setInterval> | null = null;
  private progressiveWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private mediaAbort: AbortController | null = null;

  setOrigEpisodeUrl(rawUrl: string): void {
    const abs = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
    this.origEpUrl = abs;
  }

  invalidateCache(embedUrl?: string): void {
    invalidateEpisodeUrlCache(embedUrl);
  }

  resolve(embedUrl: string, iframe: boolean, maxAttempts?: number,
    mediaHeaders?: { Referer?: string; Cookie?: string }): Promise<ResolvedEpisodeMedia> {
    return resolveEpisodeUrlCached(embedUrl, iframe, maxAttempts, mediaHeaders);
  }

  prefetch(embedUrl: string, iframe: boolean): void {
    prefetchEpisodeUrl(embedUrl, iframe);
  }

  applySource(opts: PlayerCorePlayOpts): void {
    const video = this.video;
    const iframeEl = this.iframe;
    if (!opts.useVideo) {
      ++this.wdGen;
      this.mediaAbort?.abort();
      this.wdClear();
      this.clearStallWatch();
      this.stopUpscale();
      this.unloadVideo();
      if (iframeEl) iframeEl.hidden = false;
      opts.onReconnect?.(false);
      return;
    }
    if (!video) return;

    this.wdClear();
    this.clearStallWatch();
    this.stopUpscale();
    this.mediaAbort?.abort();
    this.mediaAbort = new AbortController();
    const { signal } = this.mediaAbort;
    const myGen = ++this.wdGen;
    const isLocal = isLocalMediaUrl(opts.url);
    // Keep soft-reconnect UI while silently re-applying after stall/network (seek resume).
    if (opts.seekTime == null) opts.onReconnect?.(false);

    video.hidden = false;
    if (iframeEl) iframeEl.hidden = true;
    if (opts.volume !== undefined) {
      const muted = opts.muted === true || opts.volume <= 0;
      video.muted = muted;
      video.volume = muted ? 0 : opts.volume / 100;
      this.surround.setOutputLevel(muted ? 0 : opts.volume / 100);
    }

    const doPlay = () => {
      if (!opts.initialPaused) video.play().catch(() => {});
    };

    if (opts.seekTime != null) {
      let restored = false;
      const restoreTime = () => {
        if (restored) return;
        const t = Math.max(0, opts.seekTime!);
        if (Math.abs(video.currentTime - t) < 0.25) {
          restored = true;
          return;
        }
        try {
          video.currentTime = Number.isFinite(video.duration) && video.duration > 0
            ? Math.min(t, Math.max(0, video.duration - 0.25))
            : t;
          restored = true;
        } catch { return; }
        if (opts.initialPaused) video.pause();
      };
      if (opts.seekTime > 0) {
        video.addEventListener('loadedmetadata', restoreTime, { once: true, signal });
      }
      video.addEventListener('loadeddata', restoreTime, { once: true, signal });
      video.addEventListener('canplay', restoreTime, { once: true, signal });
    }

    const fallback = () => {
      if (myGen !== this.wdGen) return;
      opts.onReconnect?.(false);
      if (isLocal) {
        opts.onFallback();
        return;
      }
      if (this.origEpUrl) opts.onFallback();
    };

    // HTMLMediaElement.load() resets currentTime and paused. Keep the pre-reload
    // intent until a new frame is decoded or the independent deadline expires.
    let reload: { at: number; paused: boolean; cancel: () => void } | undefined;
    const silentReresolve = (cause?: 'refresh-ticket') => {
      if (myGen !== this.wdGen) return;
      const savedTime = reload?.at ?? (Number.isFinite(video.currentTime) ? video.currentTime : 0);
      const wasPaused = reload?.paused ?? video.paused;
      reload?.cancel();
      if (cause === 'refresh-ticket') {
        // Keep the frame, but retire every retry path for the expired playlist.
        this.wdClear();
        this.clearStallWatch();
        this.mediaAbort?.abort();
      }
      opts.onReconnect?.(true);
      opts.onReresolve(savedTime, wasPaused, cause);
    };
    const kickProgressiveReload = (at: number) => {
      if (signal.aborted || reload) return;
      const paused = video.paused;
      const deadline = setTimeout(silentReresolve, PROGRESSIVE_WAIT_MS);
      const cancel = () => {
        clearTimeout(deadline);
        video.removeEventListener('loadeddata', restore);
        video.removeEventListener('canplay', restore);
        signal.removeEventListener('abort', cancel);
        reload = undefined;
      };
      const restore = () => {
        cancel();
        if (signal.aborted) return;
        try {
          video.currentTime = Number.isFinite(video.duration) && video.duration > 0
            ? Math.min(at, Math.max(0, video.duration - 0.25)) : at;
        } catch { opts.onReresolve(at, paused); return; }
        if (!paused) video.play().catch(() => {});
      };
      reload = { at, paused, cancel };
      signal.addEventListener('abort', cancel, { once: true });
      video.addEventListener('loadeddata', restore);
      video.addEventListener('canplay', restore);
      try { video.src = opts.url; video.load(); } catch { silentReresolve(); }
    };

    const { isHls, isDash } = swapMediaSource(video, opts.url, {
      onStreamQuality: (quality) => {
        if (myGen === this.wdGen) opts.onStreamQuality?.(quality);
      },
      forceNew: true,
      // Load from resume time — avoid fetching seg-1 then seeking (OP/black flash).
      startPosition: opts.seekTime,
      manualHeight: opts.manualHeight,
      onReady: () => {
        if (myGen !== this.wdGen) return;
        opts.onReconnect?.(false);
        doPlay();
        opts.syncPlaybackRate();
      },
      onReconnect: (active) => {
        if (myGen !== this.wdGen) return;
        opts.onReconnect?.(active);
      },
      onFatal: (kind) => {
        if (myGen !== this.wdGen) return;
        if (kind === 'reresolve' || kind === 'refresh-ticket') {
          silentReresolve(kind === 'refresh-ticket' ? kind : undefined);
        } else if (kind === 'fallback') {
          fallback();
        }
        // 'recover' — silent soft kick, no overlay
      },
    });

    if (signal.aborted) return;
    video.addEventListener('loadedmetadata', () => opts.syncPlaybackRate(), { once: true, signal });
    video.addEventListener('playing', () => {
      if (myGen !== this.wdGen) return;
      opts.onReconnect?.(false);
      opts.syncPlaybackRate();
    }, { signal });

    video.addEventListener('canplay', () => {
      if (myGen !== this.wdGen) return;
      opts.onReconnect?.(false);
    }, { signal });

    // ── Stall escalate (HLS + progressive) ─────────────────────────────────
    const tv = isTvMode();
    const fragmentBytes = () => tv && isHls ? getAttachedHls(video)?.inFlightFragments.main.frag?.stats.loaded ?? 0 : 0;
    let lastFragmentBytes = 0;
    let lastStall = -1;
    let stallTicks = 0;
    let progressiveEscalated = false;

    this.stallCheckTimer = setInterval(() => {
      if (myGen !== this.wdGen) return;
      // The startup watchdog owns recovery until the first frame on TV.
      if (video.paused || video.ended || video.hidden || (tv && this.wdTimer !== null)) {
        lastStall = -1;
        stallTicks = 0;
        return;
      }
      const bytes = fragmentBytes();
      const downloading = bytes > lastFragmentBytes;
      lastFragmentBytes = bytes;
      // Forward buffer at playhead (not last TimeRanges end — that ignores holes).
      if (bufferAheadAtPlayhead(video, 1.5)) {
        lastStall = video.currentTime;
        stallTicks = 0;
        opts.onReconnect?.(false);
        return;
      }

      const ct = video.currentTime;
      if (lastStall >= 0 && Math.abs(ct - lastStall) < 0.05) {
        stallTicks += 1;
        if (stallTicks <= STALL_SOFT_TICKS) {
          // startLoad aborts the current fragment. Don't discard a large UHD transfer
          // that is still growing, but keep the hard stall deadline below.
          if (downloading) return;
          if (isHls) startHlsFromTime(video, ct);
          // dash.js owns its MediaSource; assigning the MPD to src breaks that attachment.
          else if (!isDash) kickProgressiveReload(ct);
        } else {
          stallTicks = 0;
          lastStall = -1;
          silentReresolve();
        }
      } else {
        stallTicks = 0;
      }
      lastStall = ct;
    }, STALL_TICK_MS);

    // Progressive: long waiting/stalled → soft reconnect then reresolve
    if (!isHls && !isDash && !isLocal) {
      const clearWait = () => {
        if (this.progressiveWaitTimer) {
          clearTimeout(this.progressiveWaitTimer);
          this.progressiveWaitTimer = null;
        }
      };
      const onWaitStart = () => {
        if (myGen !== this.wdGen || video.paused || video.ended) return;
        clearWait();
        const startedAt = !isNaN(video.currentTime) ? video.currentTime : 0;
        this.progressiveWaitTimer = setTimeout(() => {
          this.progressiveWaitTimer = null;
          if (myGen !== this.wdGen || video.paused || video.ended) return;
          const ct = !isNaN(video.currentTime) ? video.currentTime : 0;
          // A TV can keep playing native HLS/MP4 with very little forward buffer.
          if (tv && this.wdTimer !== null) return;
          if (ct - startedAt > 1 && (tv || (video.readyState >= 3 && bufferAheadAtPlayhead(video, 1.5)))) return;
          if (!progressiveEscalated) {
            progressiveEscalated = true;
            // Quiet soft reload — no overlay.
            kickProgressiveReload(ct);
          } else {
            silentReresolve();
          }
        }, PROGRESSIVE_WAIT_MS);
      };
      video.addEventListener('waiting', onWaitStart, { signal });
      video.addEventListener('stalled', onWaitStart, { signal });
      video.addEventListener('playing', clearWait, { signal });
      video.addEventListener('canplay', clearWait, { signal });
    }

    // Progressive hard error: try soft reload once, then reresolve, then fallback
    let hardErrors = 0;
    video.addEventListener('error', () => {
      if (myGen !== this.wdGen) return;
      if (isLocal) {
        fallback();
        return;
      }
      if (reload || canRetryViaProxy(opts.url)) { silentReresolve(); return; }
      hardErrors += 1;
      const ct = !isNaN(video.currentTime) ? video.currentTime : 0;
      if (hardErrors === 1 && !isHls && !isDash && !(ct === 0 && opts.seekTime)) {
        // Quiet soft reload.
        kickProgressiveReload(ct);
        return;
      }
      if (hardErrors <= 2) {
        silentReresolve();
        return;
      }
      fallback();
    }, { signal });

    video.addEventListener('playing', () => {
      if (myGen === this.wdGen) this.wdClear();
      if (opts.releaseId && opts.sourceId) {
        this.recordHistory(opts.releaseId, opts.sourceId, opts.ep, opts.dubberName);
      }
    }, { once: true, signal });

    if (!isHls && !isDash) {
      opts.syncPlaybackRate();
      doPlay();
    }

    if (!opts.initialPaused && !isLocal) {
      let receivedData = false;
      if (tv && !isHls) video.addEventListener('progress', () => { receivedData = true; }, { once: true, signal });
      const scheduleWd = (delay: number) => {
        this.wdTimer = setTimeout(() => {
          this.wdTimer = null;
          if (myGen !== this.wdGen) return;
          if (!this.video || (this.video.currentTime > 0 && this.video.readyState >= 2)) return;
          if (!this.origEpUrl) return;
          // Resolution is not known until decoding starts. Allow one bounded extension
          // for a slow first segment; a silent URL still fails at the normal deadline.
          if (tv && delay === WD_DELAY_MS && (receivedData || video.readyState > 0 || fragmentBytes() > 0)) {
            scheduleWd(WD_LONG_DELAY_MS - delay);
            return;
          }
          // A hung first load may never produce a fatal hls.js event. Use the same episode-bound
          // failure handler as a hard error so the UI, seek position and issued ticket stay in sync.
          silentReresolve();
        }, delay);
      };
      scheduleWd(canRetryViaProxy(opts.url) || mediaTicketUrl(opts.url) ? WD_LONG_DELAY_MS : WD_DELAY_MS);
    }
  }

  recordHistory(releaseId: string, sourceId: string, ep: number, dubberName?: string): void {
    const rId = Number.parseInt(releaseId, 10);
    const sId = Number.parseInt(sourceId, 10);
    if (!Number.isFinite(rId) || rId <= 0 || !Number.isFinite(sId) || sId <= 0) return;
    const send = (targetSourceId: number) => {
      const api = (window as unknown as { anixApi?: { history?: { add?: (a: number, b: number, c: number) => void; markWatched?: (a: number, b: number, c: number) => Promise<unknown> } } }).anixApi;
      api?.history?.add?.(rId, targetSourceId, ep);
      api?.history?.markWatched?.(rId, targetSourceId, ep)?.catch?.(() => {});
      notifyHistoryChanged({ releaseId: rId });
    };
    if (!isCustomSourceId(sId)) {
      send(sId);
      return;
    }
    void resolveOfficialHistorySourceId(rId, sId, { dubberName, ep }).then((officialId) => {
      if (officialId != null) send(officialId);
    });
  }

  stopUpscale(): void {
    this.upscale.stop();
  }

  hideMedia(): void {
    ++this.wdGen;
    this.wdClear();
    this.clearStallWatch();
    this.mediaAbort?.abort();
    this.mediaAbort = null;
    this.stopUpscale();
    this.unloadVideo();
    const iframeEl = this.iframe;
    if (iframeEl) {
      iframeEl.hidden = true;
      try { iframeEl.src = ''; } catch { /* ignore */ }
    }
  }

  private unloadVideo(): void {
    const video = this.video;
    if (!video) return;
    detachHls(video);
    video.hidden = true;
    try { video.removeAttribute('src'); video.load(); } catch { /* already detached */ }
  }

  destroy(): void {
    this.hideMedia();
    this.surround.dispose();
  }

  isHls(url: string): boolean {
    return isHlsUrl(url);
  }

  private clearStallWatch(): void {
    if (this.stallCheckTimer) {
      clearInterval(this.stallCheckTimer);
      this.stallCheckTimer = null;
    }
    if (this.progressiveWaitTimer) {
      clearTimeout(this.progressiveWaitTimer);
      this.progressiveWaitTimer = null;
    }
  }

  private wdClear(): void {
    if (this.wdTimer) {
      clearTimeout(this.wdTimer);
      this.wdTimer = null;
    }
  }
}
