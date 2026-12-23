import {
  fetchWatchProgress,
  isResumable,
  saveWatchProgress,
  type WatchProgress,
} from '../../services/watch-progress';

type Phase = 'off' | 'checking' | 'pending' | 'open';

type EpisodeContext = Omit<WatchProgress, 'position_sec' | 'duration_sec' | 'updated_at'>;

const SAVE_EVERY_MS = 15_000;
/** Shorter positions are the transient start of a stream, not a place to come back to. */
const MIN_SAVE_SEC = 3;

/** Read progress alongside source resolution. A room supplies its own position. */
export class WatchResume {
  private phase: Phase = 'off';
  private key = '';
  private saved: WatchProgress | null = null;
  private sample: WatchProgress | null = null;
  private dirty = false;
  private lastSaveAt = 0;
  private loadGen = 0;
  private lookup: Promise<void> | undefined;

  openEpisode(key: string, releaseId: number, episode: number, opts: { room: boolean; startsElsewhere: boolean }): void {
    if (key === this.key) return;
    this.flush();
    this.key = key;
    this.sample = null;
    this.saved = null;
    const gen = ++this.loadGen;
    if (!key) {
      this.phase = 'off';
      return;
    }
    if (opts.room || opts.startsElsewhere) {
      this.phase = 'open';
      return;
    }
    this.phase = 'checking';
    this.lookup = fetchWatchProgress(releaseId, episode).then((items) => {
      if (gen !== this.loadGen || this.phase !== 'checking') return;
      // Unknown state of the server: do not risk overwriting a timecode we have not seen.
      if (!items) {
        this.phase = 'off';
        return;
      }
      const hit = items[0];
      if (hit && isResumable(hit)) {
        this.saved = hit;
        this.phase = 'pending';
      } else {
        this.phase = 'open';
      }
    });
  }

  skipLookup(): void {
    if (this.phase === 'checking') {
      this.loadGen++;
      this.phase = 'open';
    }
    if (this.phase === 'pending') this.phase = 'open';
  }

  // The player resolves the stream concurrently. Only spend extra time if progress is slower.
  async takeStartPosition(key: string): Promise<number | undefined> {
    if (key !== this.key) return;
    const gen = this.loadGen;
    if (this.phase === 'checking') {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([this.lookup, new Promise<void>(done => { timer = setTimeout(done, 1500); })]);
      } finally {
        clearTimeout(timer);
      }
      if (gen !== this.loadGen) return;
      // Don't jump later or overwrite unknown progress after a timeout.
      if (this.phase === 'checking') this.phase = 'off';
    }
    if (this.phase !== 'pending' || !this.saved) return;
    this.phase = 'open';
    return this.saved.position_sec;
  }

  enterRoom(): void {
    this.flush();
    this.loadGen++;
    this.sample = null;
    if (this.phase !== 'off') this.phase = 'open';
  }

  /** Called on `timeupdate`; `solid` = the video really shows this episode (no room, no source swap). */
  track(ctx: EpisodeContext, position: number, duration: number, opts: { solid: boolean; playing: boolean }): void {
    if (this.phase !== 'open' || !opts.solid) return;
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return;
    if (position < MIN_SAVE_SEC || position > duration) return;
    this.sample = { ...ctx, position_sec: position, duration_sec: duration };
    this.dirty = true;
    if (opts.playing && Date.now() - this.lastSaveAt >= SAVE_EVERY_MS) this.flush();
  }

  /** Writes the last position, if there is a new one. */
  flush(): void {
    if (!this.dirty || !this.sample) return;
    this.dirty = false;
    this.lastSaveAt = Date.now();
    const sample = this.sample;
    void saveWatchProgress(sample).then((ok) => {
      // Lost: the next tick or flush tries again unless a newer position already waits.
      if (!ok && this.sample === sample) this.dirty = true;
    });
  }
}
