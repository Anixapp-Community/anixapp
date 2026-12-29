import { emptyRatings, pair, targetFor, tiers, type Profile } from './policy';
import { lastDimensions, retestKey } from './profile';
import { playerHidden } from './frames';
import { isTvMode } from '../platform/tv';
import type { Dimensions, Tier } from './types';

export const upscaleStatus = $state({
  busy: false, still: false, backend: '', gpu: '', resolution: '', active: null as Tier | null,
  message: '', models: emptyRatings(), revision: 0, inputHeight: 0, targetHeight: 0,
});

let inspection: AbortController | null = null;
let dimensions: Dimensions | undefined;
let lastPair = '';

export function setDimensions(next?: Dimensions) {
  if (next && dimensions && pair(next) === pair(dimensions)) return;
  dimensions = next;
  if (next && pair(next) !== lastPair) {
    cancelInspection();
    upscaleStatus.models = emptyRatings();
    upscaleStatus.backend = upscaleStatus.gpu = '';
    upscaleStatus.message = '';
    upscaleStatus.resolution = format(next);
    lastPair = '';
  }
}

function format(dims: Dimensions) {
  return pair(dims).replaceAll('x', '×').replace('>', ' → ');
}

export function showProfile(profile: Profile) {
  lastPair = pair(profile.dims);
  // Svelte proxies do not observe direct writes made to the watchdog's raw object.
  upscaleStatus.models = { ...profile.ratings };
  upscaleStatus.backend = profile.backend === 'webgpu' ? 'WebGPU' : 'WebGL2';
  upscaleStatus.gpu = profile.gpu;
  upscaleStatus.resolution = format(profile.dims);
  upscaleStatus.inputHeight = profile.dims.input.height;
  upscaleStatus.targetHeight = profile.dims.target.height;
  upscaleStatus.message = '';
}

export function inspecting() { return inspection !== null; }

export function cancelInspection() {
  if (!inspection) return;
  inspection.abort();
  inspection = null;
  upscaleStatus.busy = false;
}

function sampleDimensions(): Dimensions {
  const input = { width: 1280, height: 720 };
  return dimensions ?? lastDimensions() ?? {
    input, target: targetFor(input, { width: screen.width, height: screen.height }, devicePixelRatio, null),
  };
}

// A settings window and an Electron player share storage but not DOM events.
// A token keeps late completions from restarting playback during a newer test.
function announce(token: string, running: boolean) {
  try { localStorage.setItem(retestKey, `${running ? 'start' : 'end'}:${token}`); }
  catch { /* The same-window path still works in private browsing. */ }
}

export function listenForRechecks(change: (checking: boolean) => void) {
  let remote = '';
  let expire: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    clearTimeout(expire);
    remote = '';
    // Even an off/paused player must invalidate a menu opened before a retest.
    // Only mounted pickers will reload the profile; closed menus do no GPU work.
    lastPair = '';
    upscaleStatus.models = emptyRatings();
    upscaleStatus.message = '';
    upscaleStatus.revision++;
    change(false);
  };
  const receive = (event: StorageEvent) => {
    if (event.key !== retestKey || !event.newValue) return;
    const [state, token] = event.newValue.split(':');
    if (state === 'start' && token) {
      remote = token;
      clearTimeout(expire);
      // Do not leave a player suspended if the settings window is closed or crashes.
      expire = setTimeout(finish, 60000);
      change(true);
    } else if (state === 'end' && token === remote) finish();
  };
  window.addEventListener('storage', receive);
  return () => { clearTimeout(expire); window.removeEventListener('storage', receive); };
}

async function inspect(check: 'retest' | 'probe') {
  if (playerHidden() || isTvMode() || inspection) return;
  const dims = sampleDimensions();
  if (check === 'probe' && (upscaleStatus.busy || upscaleStatus.active || lastPair === pair(dims))) return;
  const token = `${Date.now()}|${pair(dims)}`;
  if (check === 'retest') {
    window.dispatchEvent(new Event('anix:upscaleChecking'));
    announce(token, true);
  }
  const job = inspection = new AbortController();
  const stop = () => { if (playerHidden()) job.abort(); };
  const close = () => job.abort();
  window.addEventListener('pagehide', close, { signal: job.signal });
  document.addEventListener('visibilitychange', stop, { signal: job.signal });
  window.addEventListener('anix:playerVisibility', stop, { signal: job.signal });
  upscaleStatus.busy = true;
  upscaleStatus.message = '';
  let found = false;
  try {
    // Let other windows stop submitting work before starting the timer.
    if (check === 'retest') await new Promise(resolve => setTimeout(resolve, 75));
    if (job.signal.aborted) return;
    const { acquire } = await loadEngine();
    await acquire({ dims, signal: job.signal, mode: 'auto', check, onProfile(profile) {
      found = true;
      showProfile(profile);
    } });
    if (!found && !job.signal.aborted) throw new Error('Нет подходящего GPU');
  } catch {
    if (job.signal.aborted) return;
    upscaleStatus.message = 'Не удалось запустить WebGPU или WebGL2';
    upscaleStatus.backend = upscaleStatus.gpu = '';
    upscaleStatus.models = emptyRatings();
    for (const tier of tiers) upscaleStatus.models[tier].status = 'unavailable';
  } finally {
    job.abort();
    if (check === 'retest') announce(token, false);
    if (inspection === job) {
      inspection = null;
      upscaleStatus.busy = false;
      if (check === 'retest') window.dispatchEvent(new Event('anix:upscaleChecked'));
    }
  }
}

// A compile-time branch keeps both shader bundles out of TV builds.
export function loadEngine() {
  if (import.meta.env.VITE_TV_MODE === '1' || import.meta.env.VITE_TV_MODE === 'true') throw new Error('TV');
  return import('./engine');
}
export function loadDeviceProfile() { return inspect('probe'); }
export function recheckDevice() { return inspect('retest'); }
