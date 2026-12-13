import { getApiBase, getAnixbackDirectOrigin } from './anixback-endpoint';

let session: { id: string; exp: number; origin: string } | null = null;
let sessionPromise: Promise<string> | null = null;

async function requestSession(): Promise<string> {
  // The bridge needs the real origin (its allow-list rejects the dev Vite proxy path).
  const origin = getAnixbackDirectOrigin();
  const bridge = window.anixApi?.client?.appSession;
  if (!bridge) throw new Error('no_bridge');
  const res = await bridge(origin);
  if (!res?.ok || !res.session) {
    throw new Error(res?.error || 'session_failed');
  }
  const exp = res.expires_at ? Date.parse(res.expires_at) : Date.now() + 60 * 60 * 1000;
  session = { id: res.session, exp, origin };
  return res.session;
}

async function getSession(force = false): Promise<string> {
  const origin = getAnixbackDirectOrigin();
  if (!force && session && session.origin === origin && session.exp - Date.now() > 60_000) return session.id;
  sessionPromise ??= requestSession().finally(() => {
    sessionPromise = null;
  });
  return sessionPromise;
}

/** Drop the cached session (logout / account switch). */
export function resetAppSession(): void {
  session = null;
}

export async function authedFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const id = await getSession();
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${id}` },
  });
  if (res.status === 401 && retry) {
    session = null;
    await getSession(true);
    return authedFetch(path, init, false);
  }
  return res;
}
