import type { Action } from 'svelte/action';
import {
  observedWatchMs, splitWatchDays, type WatchSample, type WatchStatsDay, type WatchStatsHandle,
} from '../../../electron/lib/watch-stats-model.mjs';
import { beginWatchStats, enrichWatchStatsRelease, saveWatchStats } from '../../services/watch-stats';

interface Context {
  ready: boolean;
  profileId: number | null;
  releaseId: number;
  episodePosition: number;
  title: string;
}

interface Recording {
  handle?: WatchStatsHandle;
  baseline: Map<string, number>;
  accrued: Map<string, number>;
  sinceSave: number;
  lost: boolean;
}

const SAVE_INTERVAL_MS = 15_000;

function canRecord(context: Context): context is Context & { profileId: number } {
  return context.ready && !!context.profileId && Number.isSafeInteger(context.releaseId) && context.releaseId > 0 &&
    Number.isSafeInteger(context.episodePosition) && context.episodePosition >= 0;
}

function sample(video: HTMLVideoElement): WatchSample {
  const now = new Date();
  return {
    monoMs: Math.round(performance.now()), wallMs: now.getTime(), offset: now.getTimezoneOffset(),
    positionSec: video.currentTime, rate: video.playbackRate,
  };
}

export const watchStats: Action<HTMLVideoElement, Context> = (video, initial) => {
  let context = initial;
  let sessionId: string | undefined;
  let recorded = new Map<string, number>();
  let previous: WatchSample | undefined;
  let recording: Recording | undefined;
  let tail = Promise.resolve();
  let enriched = false;
  const listeners = new AbortController();
  const { signal } = listeners;

  function enqueue(operation: () => Promise<void>): void {
    tail = tail.then(operation).catch(() => {
      // Статистика не мешает воспроизведению, следующий checkpoint может повторить запись.
    });
  }

  function start(): void {
    if (recording || !canRecord(context) || video.paused || video.seeking || video.readyState < 2) return;
    const profileId = context.profileId;
    sessionId ??= crypto.randomUUID();
    const keys = { sessionId, releaseId: context.releaseId, episodePosition: context.episodePosition };
    const committed = recorded;
    const run: Recording = { baseline: new Map(), accrued: new Map(), sinceSave: 0, lost: false };
    recording = run;
    previous = sample(video);
    enqueue(async () => {
      run.baseline = new Map(committed);
      run.handle = await beginWatchStats(profileId, keys);
    });
  }

  function save(run: Recording, finish: boolean): void {
    run.sinceSave = 0;
    const accrued = new Map(run.accrued);
    const committed = recorded;
    enqueue(async () => {
      if (!run.handle || run.lost) return;
      const days: WatchStatsDay[] = [...accrued].map(([date, ms]) => ({
        date, watchedMs: (run.baseline.get(date) ?? 0) + ms,
      }));
      if (!days.length && !finish) return;
      const accepted = await saveWatchStats(run.handle, days, finish);
      if (!accepted) {
        run.lost = true;
        return;
      }
      for (const day of days) committed.set(day.date, day.watchedMs);
    });
  }

  function observe(): void {
    const run = recording;
    if (!run || run.lost) return;
    const current = sample(video);
    const startSample = previous;
    previous = current;
    if (!startSample) return;
    const watchedMs = observedWatchMs(startSample, current);
    if (watchedMs <= 0) return;
    for (const day of splitWatchDays(startSample.wallMs, watchedMs)) {
      run.accrued.set(day.date, (run.accrued.get(day.date) ?? 0) + day.watchedMs);
    }
    if (!enriched && context.profileId) {
      enriched = true;
      void enrichWatchStatsRelease(context.profileId, context.releaseId, context.title);
    }
    run.sinceSave += watchedMs;
    if (run.sinceSave >= SAVE_INTERVAL_MS) save(run, false);
  }

  function stop(observeLast = false): void {
    if (!recording) return;
    if (observeLast && !video.seeking) observe();
    save(recording, true);
    recording = undefined;
    previous = undefined;
  }

  video.addEventListener('playing', start, { signal });
  video.addEventListener('timeupdate', () => {
    if (!video.paused && !video.seeking && video.readyState >= 2) observe();
  }, { signal });
  for (const event of ['pause', 'ended', 'waiting']) {
    video.addEventListener(event, () => stop(true), { signal });
  }
  for (const event of ['seeking', 'emptied', 'error', 'abort']) {
    video.addEventListener(event, () => stop(), { signal });
  }
  video.addEventListener('seeked', start, { signal });
  video.addEventListener('ratechange', () => { previous = undefined; }, { signal });
  window.addEventListener('pagehide', () => stop(true), { signal });
  window.addEventListener('beforeunload', () => stop(true), { signal });
  window.addEventListener('pageshow', start, { signal });
  start();

  return {
    update(next) {
      const changed = context.profileId !== next.profileId || context.releaseId !== next.releaseId ||
        context.episodePosition !== next.episodePosition;
      if (changed || !next.ready) stop();
      if (changed) {
        sessionId = undefined;
        recorded = new Map();
        enriched = false;
      }
      context = next;
      start();
    },
    destroy() {
      stop(true);
      listeners.abort();
    },
  };
};
