import { demote, hardware, newProfile, pair, targetFor, type Profile } from '../../../upscale/policy';
import { restore, save } from '../../../upscale/profile';
import { cancelInspection, inspecting, loadEngine, setDimensions, showProfile, upscaleStatus } from '../../../upscale/status.svelte';
import { playerHidden, renderFrames } from '../../../upscale/frames';
import { drawStill } from '../../../upscale/still';
import type { Lease } from '../../../upscale/engine';
import type { Backend, Dimensions, Model, Tier } from '../../../upscale/types';

interface Playback {
  video: HTMLVideoElement;
  host: HTMLElement;
  model: Model;
  aspect: string;
  limit: number | null;
}

const labels: Record<Tier, string> = { lite: 'Лёгкого', s: 'Быстрого', m: 'Сбалансированного', high: 'Высокого' };
const disabled = 'Апскейл отключён: устройство не справляется с нагрузкой';

function layout({ host, video, limit, aspect }: Playback): Dimensions {
  const input = { width: video.videoWidth, height: video.videoHeight };
  const area = host.parentElement?.getBoundingClientRect() ?? video.getBoundingClientRect();
  const fit = Math.min(area.width / input.width, area.height / input.height);
  host.style.width = aspect === 'auto' ? `${Math.round(input.width * fit)}px` : '';
  host.style.height = aspect === 'auto' ? `${Math.round(input.height * fit)}px` : '';
  return { input, target: targetFor(input, area, window.devicePixelRatio, limit) };
}

// Only defer the initial, automatic startup. Live sources without seekable ranges
// and explicit settings changes must work too. Never hold up native playback.
function lowBuffer(video: HTMLVideoElement) {
  const ranges = video.buffered;
  if (!ranges?.length) return false;
  const now = video.currentTime;
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= now && ranges.end(i) >= now) {
      return ranges.end(i) < now + 1.5 && !(ranges.end(i) >= video.duration - 0.1);
    }
  }
  return true;
}

/** Own the entire lifetime of one video graph. The native video is always the fallback. */
export class UpscaleController {
  private key = '';
  private job?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private host?: HTMLElement;
  private lease?: Lease;
  private frozen?: HTMLCanvasElement;
  private pauseTime: number | null = null;
  private freeze?: () => void;
  private checking = false;
  private remoteChecking = false;
  private failedKey = '';
  onVisible?: (visible: boolean) => void;
  onNotice?: (message: string) => void;
  frames = 0;
  cost = 0;
  lastError = '';

  get active() { return !!this.host?.firstChild; }

  setChecking(checking: boolean, source: 'local' | 'remote' = 'local') {
    // Detaching media cancels local inspection, but not another window's test.
    if (source === 'remote') this.remoteChecking = checking;
    else this.checking = checking;
    if (checking) this.stop(); else this.failedKey = '';
  }

  stop() {
    this.key = '';
    this.pauseTime = null;
    this.freeze = undefined;
    if (this.frozen) {
      this.frozen.remove();
      this.frozen.width = this.frozen.height = 1;
      this.frozen = undefined;
    }
    this.job?.abort();
    this.job = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.host = undefined;
    this.lease = undefined;
    this.onVisible?.(false);
    upscaleStatus.active = null;
    upscaleStatus.still = false;
    if (!inspecting()) upscaleStatus.busy = false;
  }

  detach() {
    this.stop();
    this.checking = false;
    this.failedKey = this.lastError = '';
    setDimensions();
    cancelInspection();
  }

  update(opts: Playback, delay = 2000) {
    const { video, host, model } = opts;
    if (video.videoWidth < 2 || video.videoHeight < 2) { this.stop(); return; }
    const dims = layout(opts);
    const key = `${pair(dims)}:${model}`;
    if (this.checking || this.remoteChecking) return;
    setDimensions(dims);
    if (model === 'off') {
      this.failedKey = this.lastError = '';
      upscaleStatus.message = '';
    }
    if (model === 'off' || video.ended || playerHidden() || video.seeking || video.readyState < 2) {
      this.stop();
      return;
    }
    const at = video.paused ? video.currentTime : null;
    if (this.key === key && host === this.host) {
      if (this.pauseTime === at) return;
      if (at !== null && this.pauseTime === null && this.freeze) {
        // Reuse the live graph once instead of compiling again or leaving a
        // WebGL/WebGPU presentation surface allocated for the entire pause.
        this.pauseTime = at;
        this.freeze();
        return;
      }
    }
    const live = this.lease;
    if (at === null && this.pauseTime === null && model === 'lite' && this.key.endsWith(':lite') && host === this.host && live &&
      live.profile.dims.input.width === dims.input.width && live.profile.dims.input.height === dims.input.height) {
      // DoG always renders natively. Re-key the calibration, not the pipeline,
      // so the picker can still benchmark CNN at the current display resolution.
      const next = restore(newProfile(live.renderer, hardware(), dims));
      if (next.ratings.lite.status === 'unknown') next.ratings.lite = live.profile.ratings.lite;
      if (next.ratings.lite.status !== 'unavailable') {
        this.key = key;
        live.profile = next;
        showProfile(next);
        save(next);
        return;
      }
    }
    // A transient paused state during loadeddata is not a warm resume.
    const resume = !!this.frozen && at === null;
    this.stop();
    if (this.failedKey === key) return;
    this.key = key;
    this.pauseTime = at;
    this.host = host;
    this.failedKey = this.lastError = '';
    this.frames = this.cost = 0;
    this.schedule(opts, dims, at !== null || resume ? Math.min(delay, 100) : delay, 0);
  }

  private schedule(opts: Playback, dims: Dimensions, delay: number, losses: number, prefer?: Backend, ceiling?: Tier) {
    this.job?.abort();
    this.freeze = undefined;
    this.lease = undefined;
    this.onVisible?.(false);
    upscaleStatus.active = null;
    upscaleStatus.still = false;
    if (!inspecting()) upscaleStatus.busy = false;
    const job = this.job = new AbortController();
    const { signal } = job;
    const { video, model, host } = opts;
    const resized = () => video.videoWidth !== dims.input.width || video.videoHeight !== dims.input.height;
    const current = () => !signal.aborted && !playerHidden() && !video.ended && !video.seeking && !resized()
      && (this.pauseTime === null ? !video.paused : video.paused && this.pauseTime === video.currentTime);
    const fail = (message: string) => {
      if (signal.aborted) return;
      this.failedKey = this.key;
      this.stop();
      this.lastError = upscaleStatus.message = message;
      this.onNotice?.(message);
    };
    const recover = (name: Backend) => {
      if (!signal.aborted && resized()) { this.update(opts, 250); return; }
      if (!current()) return;
      if (losses >= 2) { fail('Апскейл отключён: потеряно соединение с GPU'); return; }
      this.schedule(opts, dims, 650, losses + 1, name === 'webgpu' ? 'webgl2' : 'webgpu', ceiling);
    };
    const overloaded = (profile: Profile, tier: Tier) => {
      if (!current()) return;
      const lower = demote(profile, tier);
      save(profile);
      showProfile(profile);
      if (!lower || model !== 'auto') { fail(disabled); return; }
      this.schedule(opts, profile.dims, 350, losses, profile.backend, lower);
    };
    let bufferChecks = 0;
    const start = async () => {
      if (!current() || video.readyState < 2) { if (!signal.aborted) this.stop(); return; }
      if (delay >= 2000 && bufferChecks++ < 8 && lowBuffer(video)) {
        this.timer = setTimeout(launch, 500);
        return;
      }
      cancelInspection();
      upscaleStatus.busy = true;
      upscaleStatus.message = '';
      const { acquire, bounded } = await loadEngine();
      if (signal.aborted) return;
      const lease = await acquire({ dims, signal, mode: model, source: video, prefer, ceiling, onLost: recover, onProfile: showProfile });
      if (signal.aborted) return;
      if (!current()) { this.stop(); return; }
      upscaleStatus.busy = false;
      if (!lease?.tier) { fail(model === 'auto' || ceiling ? disabled : 'Модель недоступна. Выберите «Авто» или перепроверьте устройство'); return; }
      this.lease = lease;
      const { renderer, canvas, tier } = lease;
      // Stop scheduling immediately on pause, but let any already submitted
      // frame finish before drawing the exact paused position. The snapshot
      // owns no shader resources, and seek/teardown aborts stale copies.
      const loop = new AbortController();
      signal.addEventListener('abort', () => loop.abort(), { once: true });
      let flight: Promise<void> | undefined;
      const capture = async () => {
        loop.abort();
        this.freeze = undefined;
        if (flight) await flight;
        if (!current()) { if (!signal.aborted) this.stop(); return; }
        const start = performance.now();
        const still = await bounded(drawStill(lease, video, signal), signal, 1800);
        if (!current()) {
          still.width = still.height = 1;
          if (!signal.aborted) this.stop();
          return;
        }
        host.replaceChildren(still);
        this.frozen = still;
        this.lease = undefined;
        job.abort();
        this.job = undefined;
        this.cost = performance.now() - start;
        this.frames++;
        upscaleStatus.active = tier;
        upscaleStatus.still = true;
        this.onVisible?.(true);
      };
      this.freeze = () => {
        void capture().catch(() => {
          if (signal.aborted) return;
          this.stop();
          upscaleStatus.message = 'Не удалось обработать стоп-кадр';
        });
      };
      if (this.pauseTime !== null) { this.freeze(); return; }
      // A detached canvas cannot retain presentation contents across compositor ticks.
      // Mount it behind the visibility gate and reveal it only after a fresh decoded frame.
      host.replaceChildren(canvas);
      renderFrames(video, loop.signal, {
        draw: () => flight = bounded(renderer.draw(video), signal, 1800),
        complete: ms => {
          this.cost = ms;
          this.frames++;
          if (upscaleStatus.active === tier) return;
          upscaleStatus.active = tier;
          this.onVisible?.(true);
          if (ceiling) this.onNotice?.(`Апскейл снижен до ${labels[tier]} для плавности`);
        },
        overload: () => overloaded(lease.profile, tier),
        failed: err => {
          if (err instanceof DOMException && err.name === 'SecurityError') fail('Источник не разрешает обработку кадров');
          else recover(renderer.backend);
        },
      });
    };
    const launch = () => {
      void start().catch(error => {
        if (signal.aborted) return;
        if (resized()) { this.update(opts, 250); return; }
        fail(error instanceof DOMException && error.name === 'SecurityError'
          ? 'Источник не разрешает обработку кадров' : 'Апскейл отключён: не удалось запустить GPU');
      });
    };
    this.timer = setTimeout(launch, delay);
  }
}
