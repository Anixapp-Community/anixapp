export function playerHidden() {
  return document.hidden || Boolean(document.documentElement?.hasAttribute('data-anix-player-hidden'));
}

/** Measure presented video frames, never the display's refresh rate. */
export class Watchdog {
  private samples = 0;
  private skipped = 0;
  private costs: number[] = [];
  private slow = 0;
  private blocked = 0;
  private stableMs = 0;
  private stableCost = 0;
  private quality?: VideoPlaybackQuality;
  private period = 1000 / 24;
  private lastTime = -1;
  private lastFrame = 0;

  constructor(private video: HTMLVideoElement, private onHeadroom?: (ms: number, period: number) => void) {
    this.quality = this.readQuality();
  }

  private readQuality() {
    try { return this.video.getVideoPlaybackQuality?.(); } catch { return undefined; }
  }

  frame(time: number, number: number, busy: boolean) {
    const count = number - this.lastFrame;
    if (this.lastTime >= 0 && count > 0) {
      const dt = (time - this.lastTime) * 1000 / count;
      if (dt >= 8 && dt <= 100) this.period += (dt - this.period) * 0.25;
      this.skipped += Math.min(30, count - 1);
    }
    this.lastTime = time;
    this.lastFrame = number;
    this.samples++;
    if (busy) this.skipped++;
  }

  complete(costMs: number): boolean {
    const period = this.period / (this.video.playbackRate || 1);
    // Don't wait 150 frames for a driver taking hundreds of ms on every submission.
    this.blocked = costMs > Math.max(100, period * 3) ? this.blocked + 1 : 0;
    if (this.blocked >= 3) return true;
    this.costs.push(costMs);
    if (this.samples < 30) return false;
    const q = this.readQuality();
    const dropped = q && this.quality ? q.droppedVideoFrames - this.quality.droppedVideoFrames : 0;
    const total = q && this.quality ? q.totalVideoFrames - this.quality.totalVideoFrames : 0;
    const lagging = this.costs.filter(ms => ms > period).length > this.costs.length / 2
      || this.skipped >= this.samples * 0.2 || (total > 0 && dropped / total >= 0.15);
    this.slow = lagging ? this.slow + 1 : 0;
    if (this.onHeadroom) {
      const mean = this.costs.reduce((sum, ms) => sum + ms, 0) / this.costs.length;
      if (lagging || mean > Math.min(10, period * 0.35) || this.skipped > 1 || (total > 0 && dropped / total > 0.02)) {
        this.stableMs = this.stableCost = 0;
      } else {
        // Accumulate decoded time, not wall time: a long pause/stall earns no credit.
        this.stableMs += this.samples * period;
        this.stableCost = Math.max(this.stableCost, mean);
        if (this.stableMs >= 30_000) {
          this.onHeadroom(this.stableCost, period);
          this.stableMs = this.stableCost = 0;
        }
      }
    }
    this.skipped = this.samples = this.costs.length = 0;
    this.quality = q;
    return this.slow >= 5;
  }
}

interface FrameSink {
  draw(): Promise<void>;
  complete(ms: number): void;
  overload?(): void;
  headroom?(ms: number, period: number): void;
  failed(error: unknown): void;
}

/** One queued callback and at most one submitted frame, including on 144 Hz displays. */
export function renderFrames(video: HTMLVideoElement, signal: AbortSignal, sink: FrameSink) {
  const watch = sink.overload ? new Watchdog(video, sink.headroom) : null;
  const rvfc = typeof video.requestVideoFrameCallback === 'function';
  const quality = () => {
    try { return video.getVideoPlaybackQuality?.().totalVideoFrames; } catch { return undefined; }
  };
  let busy = false;
  let id: number | undefined;
  let lastTime = -1;
  let lastCount = -1;
  let fallbackFrames = 0;
  let lastSubmit = -Infinity;
  const running = () => !signal.aborted && !video.paused && !video.ended && !playerHidden() && !video.seeking;
  const schedule = () => {
    if (!running()) return;
    id = rvfc ? video.requestVideoFrameCallback(next) : requestAnimationFrame(now => next(now));
  };
  const cancel = () => {
    if (id == null) return;
    if (rvfc) video.cancelVideoFrameCallback(id); else cancelAnimationFrame(id);
    id = undefined;
  };
  const failed = (err: unknown) => { cancel(); if (running()) sink.failed(err); };
  function next(now: number, info?: VideoFrameCallbackMetadata) {
    id = undefined;
    if (!running()) return;
    schedule();
    if (video.readyState < 2) return;
    const time = info?.mediaTime ?? video.currentTime;
    const count = info?.presentedFrames ?? quality();
    if (time === lastTime || (count && count === lastCount)) return;
    // Very old WebViews have neither rVFC nor a decoded-frame counter.
    if (!count && now - lastSubmit < 1000 / 30 - 1) return;
    lastCount = count ?? -1;
    lastTime = time;
    lastSubmit = now;
    watch?.frame(time, count || ++fallbackFrames, busy);
    if (busy) return;
    busy = true;
    const start = performance.now();
    try {
      void sink.draw().then(() => {
        busy = false;
        if (!running()) return;
        const ms = performance.now() - start;
        sink.complete(ms);
        if (watch?.complete(ms)) { cancel(); sink.overload?.(); }
      }, failed);
    } catch (error) { failed(error); }
  }
  signal.addEventListener('abort', cancel, { once: true });
  schedule();
}
