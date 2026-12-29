import { backupMediaProxyUrl, canRetryViaProxy } from '../_utils';

/** A ticket belongs to a single stream, but the CDN failure belongs to this episode.
 * Renew on re-resolution (including a fresh signed URL) instead of retrying the broken direct path. */
export class EpisodeCdnRoute {
  private failed = false;
  private pending = new Map<string, Promise<string | null>>();

  requiresProxy(url: string): boolean {
    return this.failed && canRetryViaProxy(url);
  }

  afterFailure(url: string): Promise<string | null> | null {
    if (!canRetryViaProxy(url)) return null;
    this.failed = true;
    const inFlight = this.pending.get(url);
    if (inFlight) return inFlight;
    const ticket = backupMediaProxyUrl(url).finally(() => this.pending.delete(url));
    this.pending.set(url, ticket);
    return ticket;
  }
}
