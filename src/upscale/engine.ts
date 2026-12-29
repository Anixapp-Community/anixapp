import { buildGraph } from './graph';
import { calibrate, criticalCost, fitsMemory, hardware, isSoftware, manualOverride, median, newProfile, rating, tiers, type Profile, type Trial } from './policy';
import { restore, save } from './profile';
import type { Backend, CreateRenderer, Dimensions, Model, Renderer, Tier } from './types';

export interface Lease {
  renderer: Renderer;
  canvas: HTMLCanvasElement;
  profile: Profile;
  tier: Tier | null;
  release(): void;
}

interface Request {
  dims: Dimensions;
  mode: Model;
  signal: AbortSignal;
  source?: HTMLVideoElement;
  check?: 'probe' | 'retest';
  prefer?: Backend;
  ceiling?: Tier;
  unlocked?: boolean;
  trial?: Trial;
  onLost?(backend: Backend): void;
  onProfile?(profile: Profile): void;
}

async function backend(name: Backend): Promise<CreateRenderer> {
  return name === 'webgpu' ? (await import('./webgpu')).createWebGPU : (await import('./webgl')).createWebGL;
}

// A dead adapter, lost context or throttled driver must not hold up the native player.
export function bounded<T>(pending: Promise<T>, signal: AbortSignal, timeout: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(() => reject(new DOMException('Превышено время ожидания GPU', 'TimeoutError'))), timeout);
    function finish(done: () => void) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      done();
    }
    function abort() { finish(() => reject(new DOMException('Aborted', 'AbortError'))); }
    pending.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
    if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
  });
}

function sampleFrame({ input }: Dimensions) {
  const canvas = document.createElement('canvas');
  canvas.width = input.width;
  canvas.height = input.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Нет контекста 2D');
  const gradient = ctx.createLinearGradient(0, 0, input.width, input.height);
  gradient.addColorStop(0, '#162144');
  gradient.addColorStop(1, '#ffcfad');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, input.width, input.height);
  return canvas;
}

async function configure(lease: Lease, req: Request, signal: AbortSignal) {
  const { renderer, profile } = lease;
  if (req.check === 'probe') return;
  let prepared: Tier | null = null;
  let prepareFailure: unknown;
  const prepare = async (tier: Tier) => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const graph = buildGraph(tier, req.dims);
    const hw = hardware();
    if (!(req.unlocked === true && !hw.mobile) && !fitsMemory(graph, hw)) return false;
    prepared = null;
    try {
      await bounded(renderer.prepare(graph, signal), signal, 8000);
    } catch (error) {
      // GPUPipelineError itself inherits DOMException. Only lifecycle, timeout
      // and source-access errors are fatal to this calibration, not bad weights.
      if (signal.aborted || req.mode !== 'auto' || (error instanceof DOMException &&
        ['AbortError', 'SecurityError', 'TimeoutError'].includes(error.name))) throw error;
      // A CNN can fail to compile or allocate on an otherwise healthy GPU. Try
      // the smaller graph on this same device before abandoning the backend.
      prepareFailure = error;
      return false;
    }
    prepared = tier;
    return true;
  };
  if (req.unlocked === true && req.mode !== 'off') {
    // Never let an unmeasured, explicitly forced graph pollute Auto's protected profile.
    if (req.mode === 'auto') {
      for (const tier of tiers) {
        if (profile.ratings[tier].status === 'unavailable') continue;
        if (await prepare(tier)) {
          lease.tier = tier;
          return;
        }
      }
      if (prepareFailure) throw prepareFailure;
      return;
    }
    if (profile.ratings[req.mode].status !== 'unavailable' && await prepare(req.mode)) lease.tier = req.mode;
    return;
  }
  let sample: HTMLCanvasElement | undefined;
  try {
    const measure = async (tier: Tier) => {
      if (!await prepare(tier)) return Infinity;
      const source = req.source ?? (sample ??= sampleFrame(req.dims));
      const costs = [];
      // Submit no more than one frame at a time. Include upload and GPU completion, not compilation.
      for (let i = 0; i < 4; i++) {
        // Spread live calibration over video frames instead of issuing a burst
        // right after the media pipeline starts. A settings-only test can run faster.
        const gap = req.source ? 36 : 8;
        await bounded(new Promise<void>(resolve => setTimeout(resolve, gap)), signal, 1500);
        const start = performance.now();
        await bounded(renderer.draw(source), signal, 2500);
        const elapsed = performance.now() - start;
        if (i > 0) costs.push(elapsed);
        if (costs.length === 2 && costs.every(ms => ms > criticalCost)) break;
      }
      return median(costs);
    };
    let chosen: Tier | null;
    if (req.trial?.key === profile.key && req.mode === 'auto' && !req.check) {
      const { from, to, ms } = req.trial;
      // Cached demotions are soft. Check the actual adapter again, including after device loss.
      const supported = newProfile(renderer, hardware(), req.dims).ratings;
      if (supported[from].status === 'unavailable') return;
      chosen = from;
      if (supported[to].status !== 'unavailable') {
        const result = rating(await measure(to));
        if (result.status === 'excellent' && (result.ms ?? Infinity) <= req.trial.budget) {
          profile.ratings[from] = rating(ms);
          profile.ratings[to] = result;
          if (profile.ceiling !== undefined) profile.ceiling = to;
          chosen = to;
        }
      }
    } else {
      chosen = await calibrate(profile, req.mode, measure, req.check === 'retest');
    }
    while (chosen && !req.check && prepared !== chosen && !await prepare(chosen)) {
      // A cached graph can stop compiling after a driver change. Do not retry it
      // on every frame, and do not discard a lighter, already measured model.
      profile.ratings[chosen] = { status: 'unavailable' };
      chosen = await calibrate(profile, req.mode, measure);
    }
    if (signal.aborted) return;
    if (!chosen && prepareFailure && !tiers.some(tier => profile.ratings[tier].ms !== undefined)) throw prepareFailure;
    save(profile);
    if (!req.check) lease.tier = chosen;
  } finally {
    if (sample) sample.width = sample.height = 1;
  }
}

async function open(name: Backend, req: Request) {
  const canvas = document.createElement('canvas');
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let renderer: Renderer | undefined;
  let active = false;
  const release = () => {
    if (signal.aborted) return;
    req.signal.removeEventListener('abort', release);
    lifetime.abort();
    renderer?.destroy();
    canvas.remove();
    canvas.width = canvas.height = 1;
  };
  req.signal.addEventListener('abort', release, { once: true });
  const lost = () => {
    if (signal.aborted) return;
    release();
    if (active) req.onLost?.(name);
  };
  try {
    const create = await bounded(backend(name), signal, 6000);
    const pending = create(canvas, lost, signal).then(r => {
      if (signal.aborted) r.destroy(); else renderer = r;
      return r;
    });
    const ready = await bounded(pending, signal, 3500);
    const unlocked = manualOverride(req.mode, req.unlocked);
    const profile = newProfile(ready, hardware(), req.dims, unlocked);
    if (req.check !== 'retest' && !unlocked) restore(profile);
    if (req.ceiling) {
      // Carry the cap across adapters and storage failures during a live demotion.
      for (const tier of tiers.slice(0, tiers.indexOf(req.ceiling))) profile.ratings[tier].status = 'unavailable';
      if (profile.ceiling === undefined || (profile.ceiling && tiers.indexOf(profile.ceiling) < tiers.indexOf(req.ceiling))) {
        profile.ceiling = req.ceiling;
      }
    }
    const lease: Lease = { renderer: ready, canvas, profile, tier: null, release };
    return {
      ...lease,
      async prepare() {
        await configure(this, req, signal);
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        active = !!this.tier;
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

export async function acquire(req: Request): Promise<Lease | null> {
  const first = req.prefer ?? (hardware().mobile ? 'webgl2' : 'webgpu');
  const order: Backend[] = [first, first === 'webgpu' ? 'webgl2' : 'webgpu'];
  let fallback: Awaited<ReturnType<typeof open>> | undefined;
  let error: unknown;
  // Probe a second API only if the preferred adapter is missing, software-only or
  // lacks the required format. Never launch two benchmarks for a single request.
  try {
    while (order.length || fallback) {
      if (req.signal.aborted) return null;
      const name = order.shift();
      if (name === 'webgpu' && !navigator.gpu?.requestAdapter) continue;
      let lease: typeof fallback;
      try {
        if (name) lease = await open(name, req);
        else { lease = fallback; fallback = undefined; }
        if (!lease) continue;
        const { renderer, profile } = lease;
        if (order.length && profile.ceiling === undefined && (isSoftware(renderer) || (!renderer.float16 && req.mode !== 'lite'))) {
          fallback = lease;
          continue;
        }
        if (fallback && isSoftware(renderer) && !isSoftware(fallback.renderer)) {
          lease.release();
          continue;
        }
        await lease.prepare();
        if (req.signal.aborted) { lease.release(); return null; }
        // The controls must continue to display protected capabilities, never the temporary override.
        req.onProfile?.(manualOverride(req.mode, req.unlocked)
          ? restore(newProfile(renderer, hardware(), req.dims)) : profile);
        if (lease.tier) return lease;
        // A slow benchmark or watchdog verdict is not a driver failure.
        lease.release();
        return null;
      } catch (e) {
        lease?.release();
        if (req.signal.aborted) return null;
        if (e instanceof DOMException && e.name === 'SecurityError') throw e;
        error = e;
      }
    }
    if (error) throw error;
    return null;
  } finally {
    fallback?.release();
  }
}
