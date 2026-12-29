import { get, readonly, writable } from 'svelte/store';
import { ACCOUNT_CHANGE_KEY, authReady, isAuthenticated, notifyAuthChanged, syncAuthStatus, webAccountRevision } from './auth';
import { connectionKind } from './connection';
import { AppSessionRejected, resetAppSession, sessionGeneration } from '../services/app-session';
import {
  fetchAnixAppProxyStatus, hasAnixAppProxyRoute, isAnixAppProxySourcesEnabled, isWebPlatform,
  type AnixAppProxyRemoteStatus,
} from '../services/anixapp-proxy';

const ACTIVITY_REFRESH_MS = 4 * 60_000;
const RETRY_AFTER_MS = 30_000;
type Snapshot = { status: AnixAppProxyRemoteStatus | null; loading: boolean; rejected?: boolean };
const state = writable<Snapshot>({ status: null, loading: false });
export const proxyStatus = readonly(state);

type Check = { generation: number; retryAt: number; pending?: Promise<void> };
let latest: Check | undefined;

function canCheck() {
  return get(authReady) && get(isAuthenticated) && isAnixAppProxySourcesEnabled();
}

/** Settings and web startup share an in-flight check. A rotation needs a fresh result. */
export async function refreshProxyStatus(reason: 'activity' | 'settings' | 'rotation' = 'settings'): Promise<void> {
  if (!canCheck()) return;
  const generation = sessionGeneration();
  if (latest?.generation === generation && reason !== 'rotation') {
    if (latest.pending) return latest.pending;
    if (reason === 'activity' && Date.now() < latest.retryAt) return;
  }
  const check: Check = { generation, retryAt: 0 };
  latest = check;
  function finish(status: AnixAppProxyRemoteStatus | null, rejected = false) {
    if (latest !== check) return;
    check.pending = undefined;
    const valid = generation === sessionGeneration() && canCheck();
    const transient = !hasAnixAppProxyRoute(status) && !rejected && !status?.blocked && status?.authenticated !== false;
    check.retryAt = Date.now() + (transient ? RETRY_AFTER_MS : ACTIVITY_REFRESH_MS);
    state.set(valid && rejected ? { status: null, loading: false, rejected: true }
      : { status: valid ? status : null, loading: false });
  }
  check.pending = fetchAnixAppProxyStatus().then(status => finish(status), error => finish(null, error instanceof AppSessionRejected));
  state.set({ status: null, loading: true });
  return check.pending;
}

function clearStatus() {
  latest = undefined;
  state.set({ status: null, loading: false });
}

/** The main web shell only. Never drive assignment from the analytics heartbeat. */
export function startWebProxyAssignment(endpointReady: Promise<unknown>): () => void {
  if (!isWebPlatform()) return () => {};
  let stopped = false;
  let revision = webAccountRevision();
  let syncing = false;
  // BFCache can miss a storage event. Invalidate the cached session synchronously,
  // even in a hidden tab, before allowing activity to renew a previous viewer.
  const syncOtherTab = () => {
    const next = webAccountRevision();
    if (next === revision) return;
    revision = next;
    syncing = true;
    resetAppSession();
    clearStatus();
    const generation = sessionGeneration();
    void syncAuthStatus().then(() => {
      if (!stopped && generation === sessionGeneration()) notifyAuthChanged();
    });
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === ACCOUNT_CHANGE_KEY || event.key === null) syncOtherTab();
  };
  const onActivity = async () => {
    await endpointReady;
    if (stopped || document.hidden) return;
    syncOtherTab();
    if (!syncing) void refreshProxyStatus('activity');
  };
  const onAuthChanged = () => {
    revision = webAccountRevision();
    syncing = false;
    if (latest && latest.generation !== sessionGeneration()) clearStatus();
    // App also announces auth changes on every failed offline reconnect.
    const kind = get(connectionKind);
    if (kind === 'checking' || kind === 'ok') void onActivity();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('anix:authChanged', onAuthChanged);
  window.addEventListener('anix:navigate', onActivity);
  window.addEventListener('focus', onActivity);
  window.addEventListener('pageshow', onActivity);
  document.addEventListener('visibilitychange', onActivity);
  void onActivity();
  return () => {
    stopped = true;
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('anix:authChanged', onAuthChanged);
    window.removeEventListener('anix:navigate', onActivity);
    window.removeEventListener('focus', onActivity);
    window.removeEventListener('pageshow', onActivity);
    document.removeEventListener('visibilitychange', onActivity);
  };
}
