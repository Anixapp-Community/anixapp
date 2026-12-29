import type { Backend, Dimensions, Graph, Model, Renderer, Size, Tier } from './types';

// Change together with the shaders, graph semantics or cost measurement method.
export const SHADER_VERSION = 'v11.3-7684e95.2';
export const tiers: Tier[] = ['high', 'm', 's', 'lite'];
export type Status = 'unknown' | 'excellent' | 'medium' | 'heavy' | 'unavailable';
export type Rating = { status: Status; ms?: number; deferred?: boolean };
export type Ratings = Record<Tier, Rating>;
export interface Hardware {
  platform: 'PC' | 'Android' | 'Web';
  mobile: boolean;
  cores: number;
  memory: number;
}
export interface Profile {
  backend: Backend;
  gpu: string;
  key: string;
  dims: Dimensions;
  ratings: Ratings;
  /** Highest allowed tier following sustained overload. Null = even Lite failed. */
  ceiling?: Tier | null;
}
export const frameBudget = 17;
export const criticalCost = 50;

export function hardware(): Hardware {
  const ua = navigator.userAgent;
  const android = /Android/i.test(ua);
  return {
    platform: android ? 'Android' : window.electron?.getSettings ? 'PC' : 'Web',
    mobile: android || /Mobile|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1),
    cores: navigator.hardwareConcurrency || 0,
    memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0,
  };
}

const TARGET_HEIGHT_BUCKETS = [720, 1080, 1440, 2160];

export function targetFor(input: Size, area: Size, dpr: number, limit: number | null): Size {
  const { width, height } = input;
  // The 2× limit applies to the source, not to CSS pixels on a HiDPI phone.
  const zoom = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const fit = Math.min(area.width / width, area.height / height) * zoom;
  const maxRatio = Math.min(2, 3840 / Math.max(width, height), limit ? limit / height : 2);
  const rawRatio = limit ? maxRatio : Math.min(fit, maxRatio);
  // Even when targeting 1440p a CNN would create a 2× intermediate. Never allocate 8K.
  if (!(rawRatio > 1.2) || Math.max(width, height) * 2 > 3840 || width * height > 1920 * 1080) return input;
  const maxHeight = height * maxRatio;
  const desiredHeight = height * rawRatio;
  const bucketHeight = TARGET_HEIGHT_BUCKETS.find(h => h >= desiredHeight - 1) ?? maxHeight;
  const finalHeight = Math.min(bucketHeight, maxHeight);
  const finalRatio = finalHeight / height;
  if (!(finalRatio > 1.2)) return input;
  const target = { width: Math.round(width * finalRatio), height: Math.round(height * finalRatio) };
  return target.width > width * 1.2 && target.height > height * 1.2 ? target : input;
}

export function stepDownTarget(dims: Dimensions): Dimensions | null {
  const { input, target } = dims;
  if (target.height <= input.height) return null;
  for (const height of [1440, 1080]) {
    if (target.height > height && height > input.height * 1.2) {
      const ratio = height / input.height;
      return { input, target: { width: Math.round(input.width * ratio), height: Math.round(input.height * ratio) } };
    }
  }
  return { input, target: { width: input.width, height: input.height } };
}

export function pair({ input, target }: Dimensions): string {
  return `${input.width}x${input.height}>${target.width}x${target.height}`;
}

export function rating(ms: number): Rating {
  if (!Number.isFinite(ms) || ms < 0) return { status: 'unavailable' };
  return { status: ms <= frameBudget ? 'excellent' : ms <= 28 ? 'medium' : ms <= criticalCost ? 'heavy' : 'unavailable', ms: Math.round(ms * 10) / 10 };
}

export function median(samples: number[]): number {
  if (!samples.length) return Infinity;
  const sorted = [...samples].sort((a, b) => a - b);
  return (sorted[Math.floor(sorted.length / 2)] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2;
}

export function emptyRatings(): Ratings {
  return { lite: { status: 'unknown' }, s: { status: 'unknown' }, m: { status: 'unknown' }, high: { status: 'unknown' } };
}

export function isSoftware(renderer: Pick<Renderer, 'software' | 'gpu'>) {
  return renderer.software || /swiftshader|llvmpipe|lavapipe|softpipe|microsoft basic render|software rasterizer/i.test(renderer.gpu);
}

export function newProfile(renderer: Pick<Renderer, 'backend' | 'gpu' | 'maxTextureSize' | 'float16' | 'software'>, hw: Hardware, dims: Dimensions, unlocked = false): Profile {
  const { backend, gpu, maxTextureSize, float16 } = renderer;
  const software = isSoftware(renderer);
  const low = (hw.cores > 0 && hw.cores <= 2) || (hw.memory > 0 && hw.memory <= 2);
  const ratings = emptyRatings();
  const { width, height } = dims.input;
  const oversized = Math.max(width, height) > Math.min(3840, maxTextureSize) || width * height > 3840 * 2160;
  const tooLargeToDouble = dims.target.width > width && Math.max(width, height) * 2 > maxTextureSize;
  // Manual opt-in relaxes performance estimates, never renderer capabilities or allocations.
  const restrictCNN = !float16 || software || tooLargeToDouble || (!unlocked && low);
  for (const tier of tiers) {
    if (oversized || (tier !== 'lite' && restrictCNN) || (!unlocked && tier === 'high' && (hw.mobile || (hw.cores > 0 && hw.cores < 4)))) {
      ratings[tier].status = 'unavailable';
    }
  }
  const key = [SHADER_VERSION, hw.platform, hw.mobile, hw.cores, hw.memory, backend, gpu, maxTextureSize, float16, software, pair(dims)].join('|');
  return { key, backend, gpu, dims, ratings };
}

export function fitsMemory(graph: Graph, hw: Hardware): boolean {
  // Reserve the upload, a decoder copy and two presentation buffers in addition to the live pool.
  const bytes = graph.slots.reduce((sum, slot) => sum + slot.width * slot.height * (slot.format === 'rgba16f' ? 8 : 4),
    graph.input.width * graph.input.height * 8 + graph.target.width * graph.target.height * 8);
  const mib = hw.memory && hw.memory <= 2 ? 48 : hw.mobile ? 96 : hw.memory && hw.memory <= 4 ? 256 : 384;
  return bytes <= mib * 1024 * 1024;
}

export function demote(profile: Profile, current: Tier): Tier | null {
  const index = tiers.indexOf(current);
  for (const tier of tiers.slice(0, index + 1)) profile.ratings[tier].status = 'unavailable';
  profile.ceiling = tiers.slice(index + 1).find(t => profile.ratings[t].status !== 'unavailable') ?? null;
  return profile.ceiling;
}

export function manualOverride(mode: Model, unlocked?: boolean) {
  return unlocked === true && mode !== 'off';
}

/** A recovery trial is one step, not a full benchmark during playback. */
export interface Trial { key: string; from: Tier; to: Tier; ms: number; budget: number }

export function nextTrial(profile: Profile, from: Tier, ms: number, period: number): Trial | undefined {
  const to = tiers[tiers.indexOf(from) - 1];
  if (!to || (to === 'high' && ms > 9)) return;
  const old = profile.ratings[to];
  if (old.status === 'unavailable' && old.ms === undefined && !old.deferred) return;
  if (old.status === 'unknown' && to !== 's') return;
  return { key: profile.key, from, to, ms, budget: Math.min(frameBudget, period * 0.8) };
}

/** Protected manual modes pass the same checks as Auto. */
export async function calibrate(profile: Profile, mode: Model, test: (tier: Tier) => Promise<number>, full = false): Promise<Tier | null> {
  if (mode === 'off') return null;
  const { ratings } = profile;
  const measure = async (tier: Tier) => {
    if (ratings[tier].status === 'unknown') ratings[tier] = rating(await test(tier));
    return ratings[tier];
  };
  if (!full && mode === 'high' && ratings.high.status === 'unavailable') return null;
  if (!full && mode !== 'auto' && mode !== 'high') {
    return (await measure(mode)).status !== 'unavailable' ? mode : null;
  }
  const m = await measure('m');
  if (m.status !== 'excellent' || (m.ms ?? Infinity) > 10) {
    // Older profiles only recorded M's timing. Preserve the reason even after M recovers.
    if ((m.ms ?? 0) > 10 && ratings.high.ms === undefined) ratings.high.deferred = true;
    ratings.high.status = 'unavailable';
  } else if (ratings.high.status !== 'unavailable') {
    if ((await measure('high')).status !== 'excellent') ratings.high.status = 'unavailable';
  }
  if (mode === 'high' && !full) return ratings.high.status === 'excellent' ? 'high' : null;
  // A skipped measurement is not a failure. S can still be tested explicitly.
  if ((m.ms ?? 0) <= criticalCost && (full || m.status !== 'excellent')) await measure('s');
  if (full || (m.status !== 'excellent' && ratings.s.status !== 'excellent')) await measure('lite');
  for (const status of ['excellent', 'medium']) {
    const suitable = tiers.find(tier => ratings[tier].status === status);
    if (suitable) return suitable;
  }
  return null;
}
