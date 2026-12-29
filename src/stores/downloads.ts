import { writable, derived, get } from 'svelte/store';
import { canDownloadTitles } from '../platform/downloads';
import { createRateTracker } from '../utils/download-progress';

export type DownloadStatus = 'queued' | 'starting' | 'downloading' | 'paused' | 'done' | 'error' | 'cancelled';

export interface DownloadEntry {
  id: string;
  filename: string;
  received: number;
  total: number;
  status: DownloadStatus;
  error?: string;
  filePath?: string;
  fileSize?: number;
  releaseId?: number;
  sourceId?: number;
  dubberId?: number;
  episodePosition?: number;
  releaseTitle?: string;
  folder?: string;
  dubberName?: string;
  sourceName?: string;
  playable?: boolean;
  /** bytes/sec, calculated on UI from progress deltas */
  speedBps?: number;
  /** seconds remaining estimate */
  etaSec?: number;
}

export interface DownloadLibraryFile {
  name: string;
  path: string;
  size: number;
  modifiedAt: number;
  episodePosition?: number | null;
  dubberName?: string;
  sourceName?: string;
  dubberId?: number | null;
  sourceId?: number | null;
}

export interface DownloadLibraryGroup {
  id: string;
  name: string;
  files: DownloadLibraryFile[];
  releaseId?: number | null;
  sourceId?: number | null;
  dubberId?: number | null;
  releaseTitle?: string;
  dubberName?: string;
  sourceName?: string;
  folderPath?: string;
  posterPath?: string;
}

export interface DownloadSettings {
  directory: string;
  defaultDirectory: string;
  organizeByTitle: boolean;
  /** false = по очереди (1 файл), true = все сразу */
  allAtOnce: boolean;
  autoClearFinished: boolean;
  /** Лимит скорости загрузок, МБ/с; 0 — без ограничений */
  speedLimitMBps: number;
}

const doneTimers = new Map<string, ReturnType<typeof setTimeout>>();
const speedSamples = createRateTracker();

const settingsStore = writable<DownloadSettings>({
  directory: '',
  defaultDirectory: '',
  organizeByTitle: true,
  allAtOnce: false,
  autoClearFinished: true,
  speedLimitMBps: 0,
});
const libraryStore = writable<DownloadLibraryGroup[]>([]);

export interface DownloadFolder {
  path: string;
  /** Сюда качаются новые серии */
  primary: boolean;
  isDefault: boolean;
  exists: boolean;
  /** Сколько занимает скачанное в этой папке */
  bytes: number;
  disk: string;
}

export interface DownloadDisk {
  root: string;
  total: number;
  free: number;
  /** Аниме во всех папках библиотеки на этом диске */
  anime: number;
}

export interface DownloadFoldersState {
  folders: DownloadFolder[];
  disks: DownloadDisk[];
  defaultDirectory: string;
  loaded: boolean;
}

const foldersStore = writable<DownloadFoldersState>({ folders: [], disks: [], defaultDirectory: '', loaded: false });

async function loadFolders() {
  try {
    const res = await window.electron?.listDownloadFolders?.();
    if (res) foldersStore.set({ folders: res.folders, disks: res.disks, defaultDirectory: res.defaultDirectory, loaded: true });
  } catch {}
}
const resumeBlockedStore = writable(false);

function estimateSpeedAndEta(id: string, received: number, total: number, status: DownloadStatus): ReturnType<typeof speedSamples.read> {
  if (status === 'downloading') return speedSamples.read(id, received, total);
  speedSamples.forget(id);
  return {};
}

function applySettingsPayload(data: Partial<DownloadSettings> & { directory?: string; defaultDirectory?: string }) {
  settingsStore.update((s) => ({
    directory: data.directory ?? s.directory,
    defaultDirectory: data.defaultDirectory ?? s.defaultDirectory,
    organizeByTitle: typeof data.organizeByTitle === 'boolean' ? data.organizeByTitle : s.organizeByTitle,
    allAtOnce: typeof data.allAtOnce === 'boolean' ? data.allAtOnce : s.allAtOnce,
    autoClearFinished: typeof data.autoClearFinished === 'boolean' ? data.autoClearFinished : s.autoClearFinished,
    speedLimitMBps: typeof data.speedLimitMBps === 'number' ? data.speedLimitMBps : s.speedLimitMBps,
  }));
}

function createDownloadsStore() {
  const { subscribe, update } = writable<DownloadEntry[]>([]);

  async function loadSettings() {
    try {
      const data = await window.electron?.getDownloadSettings?.();
      if (data?.directory) applySettingsPayload(data);
    } catch {}
  }

  async function saveSettings(patch: {
    organizeByTitle?: boolean;
    allAtOnce?: boolean;
    autoClearFinished?: boolean;
    speedLimitMBps?: number;
  }) {
    try {
      const res = await window.electron?.saveDownloadSettings?.(patch);
      if (res?.ok) applySettingsPayload(res);
      else applySettingsPayload(patch);
    } catch {
      applySettingsPayload(patch);
    }
  }

  async function loadLibrary() {
    try {
      const groups = await window.electron?.listDownloadLibrary?.();
      if (Array.isArray(groups)) libraryStore.set(groups);
    } catch {}
  }

  async function pickDirectory() {
    const res = await window.electron?.pickDownloadDirectory?.();
    if (res?.ok && res.directory) {
      settingsStore.update((s) => ({ ...s, directory: res.directory! }));
      await loadLibrary();
      return res.directory;
    }
    return null;
  }

  /** Сменить основную папку: 'move' — перенести скачанное, 'keep' — старая остаётся в библиотеке. */
  async function setPrimaryFolder(dir: string, mode: 'move' | 'keep') {
    const res = await window.electron?.setPrimaryDownloadFolder?.({ path: dir, mode });
    await loadSettings();
    await Promise.all([loadFolders(), loadLibrary()]);
    return res ?? { ok: false, error: 'unavailable' };
  }

  async function addLibraryFolder(dir: string) {
    const res = await window.electron?.addLibraryFolder?.(dir);
    await Promise.all([loadFolders(), loadLibrary()]);
    return res ?? { ok: false };
  }

  async function removeLibraryFolder(dir: string) {
    const res = await window.electron?.removeLibraryFolder?.(dir);
    await Promise.all([loadFolders(), loadLibrary()]);
    return res ?? { ok: false };
  }

  async function resetDirectory() {
    const res = await window.electron?.resetDownloadDirectory?.();
    if (res?.ok && res.directory) {
      applySettingsPayload(res);
      await loadLibrary();
      return res.directory;
    }
    return null;
  }

  function handleProgress(e: CustomEvent<DownloadEntry>) {
    const d = e.detail;
    if (!d?.id) return;
    const oldTimer = doneTimers.get(d.id);
    if (oldTimer) { clearTimeout(oldTimer); doneTimers.delete(d.id); }

    if (d.status === 'cancelled') {
      speedSamples.forget(d.id);
      update((list) => {
        const idx = list.findIndex((x) => x.id === d.id);
        const entry: DownloadEntry = {
          id: d.id,
          filename: d.filename,
          received: d.received ?? 0,
          total: d.total ?? 0,
          status: 'cancelled',
          error: d.error || 'Загрузка отменена пользователем',
          filePath: d.filePath,
          releaseId: d.releaseId,
          sourceId: d.sourceId,
          dubberId: d.dubberId,
          episodePosition: d.episodePosition,
          releaseTitle: d.releaseTitle,
          folder: d.folder,
          dubberName: d.dubberName,
          sourceName: d.sourceName,
        };
        if (idx === -1) return [...list, entry];
        const next = [...list];
        next[idx] = entry;
        return next;
      });
      doneTimers.set(d.id, setTimeout(() => {
        doneTimers.delete(d.id);
        update((list) => list.filter((x) => !(x.id === d.id && x.status === 'cancelled')));
      }, 12_000));
      return;
    }

    update((list) => {
      const idx = list.findIndex((x) => x.id === d.id);
      const { speedBps, etaSec } = estimateSpeedAndEta(
        d.id,
        d.received ?? 0,
        d.total ?? 0,
        d.status,
      );
      const entry: DownloadEntry = {
        id: d.id,
        filename: d.filename,
        received: d.received ?? 0,
        total: d.total ?? 0,
        status: d.status,
        error: d.error,
        filePath: d.filePath,
        fileSize: d.fileSize,
        releaseId: d.releaseId,
        sourceId: d.sourceId,
        dubberId: d.dubberId,
        episodePosition: d.episodePosition,
        releaseTitle: d.releaseTitle,
        folder: d.folder,
        dubberName: d.dubberName,
        sourceName: d.sourceName,
        playable: d.playable,
        speedBps,
        etaSec,
      };
      if (idx === -1) return [...list, entry];
      const next = [...list];
      next[idx] = entry;
      return next;
    });

    if (d.status === 'done') {
      speedSamples.forget(d.id);
      void loadLibrary();
      if (get(settingsStore).autoClearFinished) {
        doneTimers.set(d.id, setTimeout(() => {
          doneTimers.delete(d.id);
          update((list) => list.filter((x) => x.id !== d.id));
        }, 4000));
      }
    }

    if (d.status === 'error') {
      speedSamples.forget(d.id);
    }
  }

  async function removeEntry(id: string) {
    const entry = get({ subscribe }).find(x => x.id === id);
    if (!entry || !['error', 'cancelled', 'done'].includes(entry.status)) return;
    if (entry.status === 'error') {
      try {
        if (!(await window.electron?.removeDownloadEntry?.(id))?.ok) return;
      } catch { return; }
    }
    // A concurrent retry may have already created a new row under the same id.
    update(list => list.filter(x => x !== entry));
  }

  async function cancelEntry(id: string) {
    try { await window.electron?.cancelDownload?.(id); } catch {}
  }

  async function pauseEntry(id: string) {
    try { await window.electron?.pauseDownload?.(id); } catch {}
  }

  /** Поднять задачу наверх списка (main делает то же со своей очередью). */
  function moveToFrontLocal(id: string) {
    update((list) => {
      const idx = list.findIndex((x) => x.id === id);
      if (idx <= 0) return list;
      const next = [...list];
      const [e] = next.splice(idx, 1);
      next.unshift(e);
      return next;
    });
  }

  /** «Продолжить» = скачивать сейчас: задача становится первой в очереди. */
  async function resumeEntry(id: string) {
    try {
      const res = await window.electron?.resumeDownload?.(id);
      if (res?.ok !== false) moveToFrontLocal(id);
    } catch {}
  }

  /** «Скачать сейчас» для задачи из очереди: наверх (и продолжить, если на паузе). */
  async function startNow(id: string) {
    const list = get({ subscribe });
    const entry = list.find((x) => x.id === id);
    if (!entry) return;
    if (entry.status === 'paused') {
      await resumeEntry(id);
      return;
    }
    await reorderEntries([id, ...list.filter((x) => x.id !== id).map((x) => x.id)]);
  }

  async function retryEntry(id: string) {
    try { await window.electron?.retryDownload?.(id); } catch {}
  }

  async function pauseAllActive() {
    try { await window.electron?.pauseAllDownloads?.(); } catch {}
  }

  async function resumeAllActive() {
    try { await window.electron?.resumeAllDownloads?.(); } catch {}
  }

  async function reorderEntries(orderedIds: string[]) {
    try { await window.electron?.reorderDownloads?.({ orderedIds }); } catch {}
    update((list) => {
      const byId = new Map(list.map((x) => [x.id, x]));
      const next: DownloadEntry[] = [];
      const seen = new Set<string>();
      for (const id of orderedIds) {
        const e = byId.get(id);
        if (!e || seen.has(id)) continue;
        next.push(e);
        seen.add(id);
      }
      for (const e of list) {
        if (!seen.has(e.id)) next.push(e);
      }
      return next;
    });
  }

  async function deleteLibraryFile(filePath: string) {
    try {
      await window.electron?.deleteDownloadFile?.(filePath);
    } catch {}
    await loadLibrary();
  }

  async function deleteLibraryGroup(groupName: string) {
    try {
      await window.electron?.deleteDownloadGroup?.(groupName);
    } catch {}
    await loadLibrary();
  }

  async function cancelAllActive() {
    try { await window.electron?.cancelAllDownloads?.(); } catch {}
  }

  async function clearErrors() {
    const candidates = get({ subscribe }).filter(x => x.status === 'error' || x.status === 'cancelled');
    const removed = new Set<string>();
    for (const entry of candidates) {
      if (entry.status === 'cancelled') { removed.add(entry.id); continue; }
      if (!get({ subscribe }).some(x => x.id === entry.id && x.status === 'error')) continue;
      try {
        const result = await window.electron?.removeDownloadEntry?.(entry.id);
        if (result?.ok) removed.add(entry.id);
      } catch { /* Keep failed rows visible for retry if main could not remove their sidecars. */ }
    }
    update(list => list.filter(x => !removed.has(x.id) || (x.status !== 'error' && x.status !== 'cancelled')));
  }

  async function hydrateQueue() {
    try {
      const items = await window.electron?.getActiveDownloadQueue?.();
      if (!Array.isArray(items) || items.length === 0) return;
      update((list) => {
        const byId = new Map(list.map((x) => [x.id, x]));
        for (const d of items) {
          if (!d?.id) continue;
          const status = (d.status || 'queued') as DownloadStatus;
          const prev = byId.get(d.id);
          byId.set(d.id, {
            id: d.id,
            filename: d.filename || prev?.filename || 'episode.mp4',
            received: typeof d.received === 'number' ? d.received : (prev?.received ?? 0),
            total: typeof d.total === 'number' ? d.total : (prev?.total ?? 0),
            status,
            error: d.error,
            filePath: d.filePath,
            releaseId: d.releaseId,
            sourceId: d.sourceId,
            dubberId: d.dubberId,
            episodePosition: d.episodePosition,
            releaseTitle: d.releaseTitle,
            folder: d.folder,
            dubberName: d.dubberName,
            sourceName: d.sourceName,
            speedBps: prev?.speedBps,
            etaSec: prev?.etaSec,
          });
        }
        return [...byId.values()];
      });
    } catch {}
  }

  function init() {
    if (!canDownloadTitles() || !window.electron?.queueEpisodeDownloads) return () => {};
    void loadSettings();
    void loadLibrary();
    void hydrateQueue();
    void window.electron?.isDownloadResumeBlocked?.()
      .then((r) => { resumeBlockedStore.set(!!r?.blocked); })
      .catch(() => {});
    // Повторно подтянуть очередь — restore в main может завершиться чуть позже
    const t1 = setTimeout(() => { void hydrateQueue(); }, 2500);
    const t2 = setTimeout(() => { void hydrateQueue(); }, 5000);
    const onStreamingHold = (e: Event) => {
      const blocked = !!(e as CustomEvent<{ blocked?: boolean }>).detail?.blocked;
      resumeBlockedStore.set(blocked);
      if (blocked) void hydrateQueue();
    };
    window.addEventListener('episode-download:progress', handleProgress as EventListener);
    window.addEventListener('downloads:streaming-hold', onStreamingHold as EventListener);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('episode-download:progress', handleProgress as EventListener);
      window.removeEventListener('downloads:streaming-hold', onStreamingHold as EventListener);
      for (const t of doneTimers.values()) clearTimeout(t);
      doneTimers.clear();
      speedSamples.clear();
    };
  }

  return {
    subscribe,
    loadSettings,
    saveSettings,
    loadLibrary,
    pickDirectory,
    resetDirectory,
    loadFolders,
    setPrimaryFolder,
    addLibraryFolder,
    removeLibraryFolder,
    handleProgress,
    removeEntry,
    cancelEntry,
    pauseEntry,
    resumeEntry,
    startNow,
    retryEntry,
    pauseAllActive,
    resumeAllActive,
    reorderEntries,
    deleteLibraryFile,
    deleteLibraryGroup,
    cancelAllActive,
    clearErrors,
    hydrateQueue,
    init,
  };
}

export const downloads = createDownloadsStore();
export { foldersStore as downloadFolders };
export { settingsStore as downloadSettings, libraryStore as downloadLibrary, resumeBlockedStore as downloadResumeBlocked };

export const activeDownloadsCount = derived(downloads, ($dl) =>
  $dl.filter((x) =>
    x.status === 'queued'
    || x.status === 'downloading'
    || x.status === 'starting'
    || x.status === 'paused',
  ).length,
);

export const downloadsOverallProgress = derived(downloads, ($dl) => {
  const active = $dl.filter((x) => x.status === 'queued' || x.status === 'downloading');
  if (active.length === 0) return 0;
  let sum = 0;
  for (const e of active) {
    if (e.status === 'queued') {
      sum += 0;
    } else if (e.total > 0) {
      sum += Math.min(1, e.received / e.total);
    } else if (e.received > 0) {
      sum += 0.15;
    } else {
      sum += 0.05;
    }
  }
  return Math.min(100, Math.round((sum / active.length) * 100));
});
