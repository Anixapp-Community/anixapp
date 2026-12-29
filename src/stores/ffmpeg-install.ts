import { writable, derived, get } from 'svelte/store';
import type { FfmpegStatus } from '../types/electron';

export type FfmpegInstallProgress = {
  received: number;
  total: number;
  percent: number | null;
};

type InstallEvent = {
  stage?: 'download' | 'verify' | 'install' | 'done' | 'error';
  received: number;
  total: number;
  busy: boolean;
  error?: string;
};

type State = {
  busy: boolean;
  checking: boolean;
  progress: FfmpegInstallProgress | null;
  stage: InstallEvent['stage'];
  message: string;
  available: boolean | null;
  path: string;
  customPath: string;
  version: string;
  source: string;
};

const store = writable<State>({
  busy: false, checking: false, progress: null, stage: undefined, message: '',
  available: null, path: '', customPath: '', version: '', source: '',
});

let listening = false;
let revision = 0;
function update(patch: Partial<State>) {
  store.update(s => ({ ...s, ...patch }));
}
function statusFields(status?: FfmpegStatus) {
  return {
    available: !!status?.available,
    version: status?.version || '',
    path: status?.path || '',
    source: status?.source || '',
    customPath: status?.customPath || '',
  };
}
function applyInstall(event: InstallEvent) {
  const received = Math.max(0, Number(event.received) || 0);
  const total = Math.max(0, Number(event.total) || 0);
  const percent = total > 0 ? Math.min(99, Math.round(100 * received / total)) : null;
  update({
    stage: event.stage, busy: event.busy,
    progress: event.busy ? { received, total, percent } : null,
    message: event.busy ? '' : event.stage === 'done' ? 'FFmpeg установлен' : event.error || '',
  });
}

function ensureProgressListener() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('downloads:ffmpeg-install-progress', (e: Event) => {
    const event = (e as CustomEvent<InstallEvent>).detail;
    if (!event) return;
    applyInstall(event);
    // The install may have started before this renderer mounted, or in a different window.
    if (!event.busy) void ffmpegInstall.refreshStatus();
  });
}

export const ffmpegInstall = {
  subscribe: store.subscribe,
  busy: derived(store, s => s.busy),
  progress: derived(store, s => s.progress),
  init: ensureProgressListener,

  async refreshStatus() {
    if (!window.electron?.getFfmpegStatus) return;
    const id = ++revision;
    update({ checking: true });
    try {
      const status = await window.electron.getFfmpegStatus();
      const install = await window.electron.getFfmpegInstallState?.();
      if (id !== revision) return;
      update({ ...statusFields(status), checking: false });
      if (install) applyInstall(install);
    } catch {
      if (id === revision) update({ ...statusFields(), checking: false, busy: false, progress: null, message: 'Не удалось проверить FFmpeg.' });
    }
  },

  async choosePath(reset = false) {
    const choose = window.electron?.chooseFfmpegPath;
    if (!choose || get(store).busy || get(store).checking) return;
    const id = ++revision;
    update({ checking: true, message: '' });
    try {
      const status = await choose(reset);
      if (id === revision) update({ ...statusFields(status), checking: false, message: status.error || '' });
    } catch {
      if (id === revision) update({ checking: false, message: 'Не удалось изменить путь к FFmpeg.' });
    }
  },

  async install() {
    ensureProgressListener();
    if (get(store).busy || get(store).checking) return;
    const id = ++revision;
    applyInstall({ busy: true, stage: 'download', received: 0, total: 0 });
    try {
      const result = await window.electron?.installFfmpeg?.();
      if (id !== revision) return;
      if (result?.ok || result?.busy) await ffmpegInstall.refreshStatus();
      else update({ busy: false, progress: null, message: result?.error || 'Не удалось установить FFmpeg.' });
    } catch {
      if (id === revision) update({ busy: false, progress: null, message: 'Ошибка установки FFmpeg.' });
    }
  },
};
