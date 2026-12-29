import { getApiBase, getAnixbackDirectOrigin } from './anixback-endpoint';

type AppSession = { id: string; exp: number; origin: string };
let session: AppSession | null = null;
let sessionPromise: { origin: string; task: Promise<AppSession> } | null = null;
let generation = 0;

export function sessionGeneration(): number { return generation; }

/** A refused login is different from a timeout, network error or unavailable verifier. */
export class AppSessionRejected extends Error {
  constructor() { super('session_failed'); }
}

async function requestSession(origin: string, version: number): Promise<AppSession> {
  // The bridge needs the real origin (its allow-list rejects the dev Vite proxy path).
  const bridge = window.anixApi?.client?.appSession;
  if (!bridge) throw new Error('no_bridge');
  const res = await bridge(origin);
  if (version !== generation || origin !== getAnixbackDirectOrigin()) throw new Error('session_changed');
  if (!res?.ok || !res.session) {
    if (res?.status === 401 || res?.error === 'not_logged_in') throw new AppSessionRejected();
    throw new Error('session_failed');
  }
  const exp = res.expires_at ? Date.parse(res.expires_at) : Date.now() + 60 * 60 * 1000;
  session = { id: res.session, exp, origin };
  return session;
}

async function getSession(signal?: AbortSignal | null): Promise<AppSession> {
  const origin = getAnixbackDirectOrigin();
  if (session && session.origin === origin && session.exp - Date.now() > 60_000) return session;
  if (sessionPromise?.origin !== origin) {
    const task = requestSession(origin, generation).finally(() => {
      if (sessionPromise?.task === task) sessionPromise = null;
    });
    sessionPromise = { origin, task };
  }
  const { task } = sessionPromise;
  if (!signal) return task;
  // The bridge is shared. Only bound this caller's wait, not the renewal itself.
  let onAbort!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([task, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/** Drop the cached session (logout / account switch). */
export function resetAppSession(): void {
  generation++;
  session = null;
  sessionPromise = null;
}

async function shouldRefreshSession(path: string, res: Response): Promise<boolean> {
  // Public status can answer 200 even when the cached session has expired.
  if (path === '/anixapp-proxy/status' && res.status === 200) {
    const status = await res.clone().json().catch(() => null);
    return status?.authenticated === false;
  }
  if (res.status !== 401) return false;
  if (path !== '/anixapp-proxy/fetch') return true;
  // /fetch relays provider responses verbatim. Replay a POST only for our own denial,
  // never for a provider's challenge, even when its JSON looks like ours.
  if (res.headers.has('X-AnixApp-Proxy-Node')) return false;
  const denial = await res.clone().json().catch(() => null);
  return denial?.error === 'auth_required';
}

export async function authedFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const { signal } = init;
  signal?.throwIfAborted();
  const base = getApiBase();
  const version = generation;
  const current = await getSession(signal);
  if (base !== getApiBase() || version !== generation) throw new Error('session_changed');
  signal?.throwIfAborted();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${current.id}`);
  const res = await fetch(`${base}${path}`, { ...init, headers });
  const refresh = retry && !signal?.aborted && await shouldRefreshSession(path, res);
  const changed = version !== generation || base !== getApiBase();
  if (!changed && !refresh && !signal?.aborted) return res;
  void res.body?.cancel().catch(() => undefined);
  if (changed) throw new Error('session_changed');
  signal?.throwIfAborted();
  // A concurrent renewal may have kept the same opaque id. Invalidate only our cache entry.
  if (session === current) session = null;
  return authedFetch(path, init, false);
}
