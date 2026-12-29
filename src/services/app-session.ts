import { getApiBase, getAnixbackDirectOrigin } from './anixback-endpoint';

let session: { id: string; exp: number; origin: string } | null = null;
let sessionPromise: { origin: string; task: Promise<string> } | null = null;
let generation = 0;

export function sessionGeneration(): number { return generation; }

async function requestSession(origin: string, version: number): Promise<string> {
  // The bridge needs the real origin (its allow-list rejects the dev Vite proxy path).
  const bridge = window.anixApi?.client?.appSession;
  if (!bridge) throw new Error('no_bridge');
  const res = await bridge(origin);
  if (version !== generation || origin !== getAnixbackDirectOrigin() || !res?.ok || !res.session) {
    throw new Error('session_failed');
  }
  const exp = res.expires_at ? Date.parse(res.expires_at) : Date.now() + 60 * 60 * 1000;
  session = { id: res.session, exp, origin };
  return res.session;
}

async function getSession(): Promise<string> {
  const origin = getAnixbackDirectOrigin();
  if (session && session.origin === origin && session.exp - Date.now() > 60_000) return session.id;
  if (sessionPromise?.origin === origin) return sessionPromise.task;
  const task = requestSession(origin, generation).finally(() => {
    if (sessionPromise?.task === task) sessionPromise = null;
  });
  sessionPromise = { origin, task };
  return task;
}

/** Drop the cached session (logout / account switch). */
export function resetAppSession(): void {
  generation++;
  session = null;
  sessionPromise = null;
}

export async function authedFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const base = getApiBase();
  const version = generation;
  const id = await getSession();
  if (base !== getApiBase() || version !== generation) throw new Error('session_changed');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${id}`);
  const res = await fetch(`${base}${path}`, { ...init, headers });
  if (version !== generation || base !== getApiBase()) throw new Error('session_changed');
  if (res.status === 401 && retry) {
    if (session?.id === id) session = null;
    return authedFetch(path, init, false);
  }
  return res;
}
