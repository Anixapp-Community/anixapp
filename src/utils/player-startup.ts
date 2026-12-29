import { resolveAuth } from '../stores/auth';
import { isWatchAuthRequired } from '../services/anixapp-proxy';
import { whenAnixbackEndpointReady } from '../services/anixback-endpoint';

/** Electron sends the file or external URL once at did-finish-load. It deliberately isn't in the URL. */
export async function startStandalonePlayer(mountPlayer: () => Promise<void>, replacement?: Event): Promise<boolean> {
  const query = new URLSearchParams(window.location.search);
  const local = !!window.electron && (query.get('playbackMode') === 'local' || !!query.get('localFile')?.trim());
  const pending = new Map<string, Event>();
  const buffer = (event: Event) => {
    if (event.type === 'player:changeContent') pending.clear(); // sync belonged to the previous content
    pending.set(event.type, event);
  };
  const localIpc = () => {
    const path = (pending.get('player:changeContent') as CustomEvent | undefined)?.detail?.localFile;
    return !!window.electron && typeof path === 'string' && !!path.trim();
  };
  if (replacement) buffer(replacement);
  const events = ['player:changeContent', 'player:applySync'];
  for (const type of events) window.addEventListener(type, buffer);
  try {
    if (!local && !localIpc() && isWatchAuthRequired()) {
      const auth = await resolveAuth();
      if (auth.hasToken) await whenAnixbackEndpointReady();
      else if (!localIpc()) {
        // Electron reuses this window. Retry on new content, not on a stale room sync.
        if (window.electron) window.addEventListener('player:changeContent', (event) => {
          void startStandalonePlayer(mountPlayer, event);
        }, { once: true });
        return false;
      }
    }
    if (replacement || (localIpc() && !local)) {
      // Mount in IPC-only mode: the denied online episode must never start from the old URL.
      window.history.replaceState(null, '', localIpc() ? '?playbackMode=local' : '?playbackMode=external');
    }
    await mountPlayer(); // include Svelte's onMount listeners
  } finally {
    for (const type of events) window.removeEventListener(type, buffer);
  }
  for (const event of pending.values()) window.dispatchEvent(event);
  return true;
}
