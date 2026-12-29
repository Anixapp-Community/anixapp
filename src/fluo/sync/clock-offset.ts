/**
 * Оценка расхождения часов клиента и сервера Fluo по ping/pong (как в NTP).
 *
 * t0 в часах комнаты — серверное время. Если сравнивать его с локальным
 * Date.now(), спешащие или отстающие системные часы сдвигают позицию видео
 * у участника на величину расхождения.
 */

export type FluoClockSample = {
  /** Серверное время минус локальное, мс. */
  offsetMs: number;
  /** Время в сети туда-обратно без обработки на сервере, мс. */
  rttMs: number;
};

const DEFAULT_WINDOW = 8;

/**
 * Один замер: clientSend/clientRecv — локальное время отправки ping и получения pong,
 * serverRecv/serverSend — серверное время получения ping и отправки pong.
 */
export function fluoClockSample(
  clientSendMs: number,
  serverRecvMs: number,
  serverSendMs: number,
  clientRecvMs: number,
): FluoClockSample | null {
  if (![clientSendMs, serverRecvMs, serverSendMs, clientRecvMs].every(Number.isFinite)) return null;
  const serverHoldMs = serverSendMs - serverRecvMs;
  const elapsedMs = clientRecvMs - clientSendMs;
  // Изменение системного времени во время замера не должно давать «идеальный» RTT = 0.
  if (serverHoldMs < 0 || elapsedMs < 0 || elapsedMs > 15_000 || serverHoldMs > elapsedMs + 1) return null;
  const rttMs = Math.max(0, elapsedMs - serverHoldMs);
  const offsetMs = ((serverRecvMs - clientSendMs) + (serverSendMs - clientRecvMs)) / 2;
  return { offsetMs, rttMs };
}

/** Скользящее окно замеров; берётся замер с наименьшим RTT — он точнее всех. */
export function createFluoClockOffset(windowSize = DEFAULT_WINDOW) {
  const samples: FluoClockSample[] = [];
  let offsetMs = 0;
  return {
    /** Начальная оценка из серверного снимка до первого полного измерения. */
    reset(initialOffsetMs = 0): void {
      samples.length = 0;
      offsetMs = Number.isFinite(initialOffsetMs) ? initialOffsetMs : 0;
    },
    add(sample: FluoClockSample): number {
      samples.push(sample);
      if (samples.length > windowSize) samples.shift();
      let best = samples[0];
      for (const s of samples) {
        if (s.rttMs < best.rttMs) best = s;
      }
      offsetMs = best.offsetMs;
      return offsetMs;
    },
    offsetMs(): number {
      return offsetMs;
    },
    hasSamples(): boolean {
      return samples.length > 0;
    },
  };
}
