export interface TransferRate {
  speedBps?: number;
  etaSec?: number;
}

/** Sample actual byte deltas; the first observation may already include gigabytes from a resumed transfer. */
export function createRateTracker() {
  const samples = new Map<string, { bytes: number; time: number; speed: number }>();
  function read(id: string, bytes: number, total: number, percent = 0, now = Date.now()): TransferRate {
    const sample = samples.get(id);
    if (!sample || bytes < sample.bytes || now < sample.time || now - sample.time > 12_000) {
      samples.set(id, { bytes, time: now, speed: 0 });
      return {};
    }
    const elapsed = now - sample.time;
    if (elapsed >= 200 && bytes > sample.bytes) {
      const speed = (bytes - sample.bytes) * 1000 / elapsed;
      sample.speed = sample.speed ? 0.6 * sample.speed + 0.4 * speed : speed;
      sample.time = now;
      sample.bytes = bytes;
    }
    if (now - sample.time > 5_000 || sample.speed < 1) return {};
    // Segmented media often exposes segment progress but no aggregate content length.
    const size = total > 0 ? total : percent > 0 && percent <= 100 ? bytes * 100 / percent : 0;
    return {
      speedBps: sample.speed,
      etaSec: size > bytes ? Math.max(1, Math.round((size - bytes) / sample.speed)) : undefined,
    };
  }
  return { read, forget: (id: string) => samples.delete(id), clear: () => samples.clear() };
}
