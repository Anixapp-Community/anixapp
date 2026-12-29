import type { FluoPlayback } from '../../../fluo/types';

export function mediaIdentity(sourceId: string | number, sourceName: string) {
  // The catalog ID, not a local signed CDN URL, is the lookup key on another device.
  const slug = sourceName.toLowerCase().replace(/[^a-z0-9._~-]+/g, '').slice(0, 64);
  return { provider: slug || 'anixart', sourceKey: `source:${sourceId}` };
}

export function sameMedia(a: { releaseId: string; sourceId: string; ep: string | number; dubberId?: string }, b: FluoPlayback): boolean {
  return String(a.releaseId) === String(b.releaseId) && String(a.sourceId) === String(b.sourceId)
    && Number(a.ep) === Number(b.ep) && String(a.dubberId ?? '') === String(b.dubberId ?? '');
}

/** A second renderer can receive the same clock via the session reply, a barrier
 * and a periodic snapshot. Accept new time samples, but perform a seek only once. */
export class RoomPlayback {
  roomId = '';
  mediaVersion: number | undefined;
  private latest: FluoPlayback | null = null;

  reset(roomId = '', mediaVersion?: number) {
    this.latest = null;
    this.roomId = roomId;
    this.mediaVersion = mediaVersion;
  }

  accept(p: FluoPlayback): FluoPlayback | null {
    if (!this.roomId || p?.roomId !== this.roomId || !p.releaseId || !p.sourceId || p.ep == null
      || !Number.isFinite(p.currentTime) || p.currentTime < 0 || !Number.isSafeInteger(p.mediaVersion)
      || !Number.isSafeInteger(p.seq) || p.mediaVersion! < (this.mediaVersion ?? 0)) return null;
    const old = this.latest;
    if (old && ((p.stateVersion ?? 0) < (old.stateVersion ?? 0) || p.seq! < old.seq!
      || (old.mediaVersion === p.mediaVersion && !sameMedia(old, p)))) return null;
    const replay = old && old.seq === p.seq && old.mediaVersion === p.mediaVersion;
    if (replay && (p.sampledAt ?? 0) < (old.sampledAt ?? 0)) return null;
    this.mediaVersion = p.mediaVersion;
    this.latest = replay ? { ...p, action: null } : p;
    return this.latest;
  }
}
