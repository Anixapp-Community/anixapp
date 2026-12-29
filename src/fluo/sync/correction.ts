/** Одна шкала и одинаковые пороги для Web и отдельного окна Electron. */
export function fluoTargetTime(
  sample: { currentTime?: unknown; sampledAt?: unknown; paused?: unknown; rate?: unknown },
  now = Date.now(),
): number {
  const { currentTime, sampledAt, paused, rate } = sample;
  const start = typeof currentTime === 'number' && Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
  if (paused !== false || typeof sampledAt !== 'number' || !Number.isFinite(sampledAt) || !Number.isFinite(now)) return start;
  const speed = typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : 1;
  return start + Math.max(0, now - sampledAt) / 1000 * speed;
}

/** Корректируем только фактическое расхождение, не делая seek на каждом снимке.
 * Явный seek пользователя (включая 0:00) не является коррекцией дрейфа. */
export function fluoCorrection(local: number, target: number, paused: boolean, forceSeek = false): {
  rate: number; seek: number | null; drift: number;
} {
  if (!Number.isFinite(local) || !Number.isFinite(target)) return { rate: 1, seek: null, drift: 0 };
  const drift = Math.max(0, target) - local;
  const delta = Math.abs(drift);
  if (delta > 2 || (forceSeek && delta > 0.01)) return { rate: 1, seek: Math.max(0, target), drift };
  // Допуск на потерю точности при вычитании больших таймкодов (например 1200.4 - 1200).
  if (paused || delta + 1e-9 < 0.4) return { rate: 1, seek: null, drift };
  return { rate: drift > 0 ? 1.05 : 0.95, seek: null, drift };
}

/** Ограниченный экспоненциальный backoff с jitter, чтобы не будить всю комнату одновременно. */
export function fluoReconnectDelay(attempt: number, random = Math.random()): number {
  const base = Math.min(8000, 500 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.8 + random * 0.2));
}
