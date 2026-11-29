import { get } from 'svelte/store';
import {
  checkBackupSize, decodeWatchStatsBackup, emptyWatchStats, encodeWatchStatsBackup,
  mergeWatchStats, parseWatchStats, WatchStatsError,
  type WatchStatsDay, type WatchStatsDocument, type WatchStatsEpisode, type WatchStatsHandle,
  type WatchStatsRelease, type WatchStatsRequest, type WatchStatsTransfer,
} from '../../electron/lib/watch-stats-model.mjs';
import { isAndroidWatchStats, requestNativeWatchStats } from '../native/anix-watch-stats';
import { activeProfileId } from '../stores/auth';
import { isTvMode } from '../platform/tv';

const OWNER_TIMEOUT_MS = 45_000;
interface BrowserProfile {
  document: WatchStatsDocument;
  owner?: { handle: WatchStatsHandle; session: WatchStatsEpisode; expiresAt: number };
}
let browserDatabase: Promise<IDBDatabase> | undefined;
let profileGeneration = 0;
activeProfileId.subscribe(() => { profileGeneration++; });

function openBrowserDatabase(): Promise<IDBDatabase> {
  browserDatabase ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('anixapp-watch-stats', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('profiles');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    browserDatabase = undefined;
    throw error;
  });
  return browserDatabase;
}

function checkActiveProfile(profileId: number): void {
  if (!Number.isSafeInteger(profileId) || profileId <= 0 || get(activeProfileId) !== profileId) {
    throw new WatchStatsError('profile', 'Текущий профиль изменился');
  }
}

async function browserTransaction<T>(
  profileId: number,
  update: (record: BrowserProfile) => { value: T; changed?: boolean },
): Promise<T> {
  const database = await openBrowserDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction('profiles', 'readwrite');
    const profiles = transaction.objectStore('profiles');
    const request = profiles.get(profileId);
    let value: T;
    transaction.oncomplete = () => resolve(value);
    transaction.onabort = () => reject(transaction.error ?? new WatchStatsError('io', 'Не удалось сохранить статистику'));
    request.onsuccess = () => {
      try {
        checkActiveProfile(profileId);
        const record: BrowserProfile = request.result ?? { document: emptyWatchStats(profileId) };
        const result = update(record);
        value = result.value;
        if (result.changed) profiles.put(record, profileId);
      } catch (error) {
        reject(error);
        transaction.abort();
      }
    };
  });
}

function browserRequest(request: WatchStatsRequest): Promise<unknown> {
  const { profileId, op } = request;
  return browserTransaction<unknown>(profileId, (record) => {
    const owner = record.owner;
    const empty = emptyWatchStats(profileId);
    switch (op) {
      case 'read':
        return { value: parseWatchStats(record.document, profileId) };
      case 'begin': {
        const [session] = parseWatchStats({ ...empty, sessions: [{ ...request.session, days: [] }] }, profileId).sessions;
        const handle = { profileId, sessionId: session.sessionId, generation: crypto.randomUUID() };
        record.owner = { handle, session, expiresAt: Date.now() + OWNER_TIMEOUT_MS };
        return { value: handle, changed: true };
      }
      case 'save':
      case 'finish': {
        if (!owner || owner.handle.generation !== request.handle.generation ||
            owner.handle.sessionId !== request.handle.sessionId || request.handle.profileId !== profileId ||
            owner.expiresAt < Date.now()) return { value: false };
        const patch = parseWatchStats({ ...empty, sessions: [{ ...owner.session, days: request.days }] }, profileId);
        if (request.days.length) record.document = mergeWatchStats(parseWatchStats(record.document, profileId), patch);
        if (op === 'finish') delete record.owner;
        else owner.expiresAt = Date.now() + OWNER_TIMEOUT_MS;
        return { value: true, changed: true };
      }
      case 'metadata': {
        const patch = parseWatchStats({ ...empty, releases: [request.release] }, profileId);
        record.document = mergeWatchStats(parseWatchStats(record.document, profileId), patch);
        return { value: undefined, changed: true };
      }
      default:
        throw new WatchStatsError('unavailable', 'Эта операция недоступна в браузере');
    }
  });
}

async function request<T>(message: WatchStatsRequest): Promise<T> {
  checkActiveProfile(message.profileId);
  if (isTvMode()) throw new WatchStatsError('unavailable', 'Статистика просмотра недоступна в этом режиме');
  const invoke = window.electron?.watchStats ?? (isAndroidWatchStats() ? requestNativeWatchStats : null);
  if (!invoke) {
    if (window.electron || !import.meta.env.DEV) {
      throw new WatchStatsError('unavailable', 'Локальное хранилище статистики недоступно');
    }
    return await browserRequest(message) as T;
  }
  const result = await invoke(message);
  if (!result.ok) throw new WatchStatsError(result.code, result.error);
  return result.value as T;
}

export function readWatchStats(profileId: number): Promise<WatchStatsDocument> {
  return request({ op: 'read', profileId });
}

export function beginWatchStats(profileId: number, session: WatchStatsEpisode): Promise<WatchStatsHandle> {
  return request({ op: 'begin', profileId, session });
}

export function saveWatchStats(handle: WatchStatsHandle, days: WatchStatsDay[], finish = false): Promise<boolean> {
  return request({ op: finish ? 'finish' : 'save', profileId: handle.profileId, handle, days });
}

export function saveWatchStatsMetadata(profileId: number, release: WatchStatsRelease): Promise<void> {
  return request({ op: 'metadata', profileId, release });
}

function inViteBrowser(): boolean {
  return import.meta.env.DEV && !window.electron && !isAndroidWatchStats() && !isTvMode();
}

function chooseBackupFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function downloadFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importWatchStats(profileId: number): Promise<WatchStatsTransfer> {
  if (!inViteBrowser()) return request({ op: 'backupImport', profileId });
  checkActiveProfile(profileId);
  const generation = profileGeneration;
  const file = await chooseBackupFile();
  if (!file) return 'cancelled';
  checkBackupSize(file.size);
  const incoming = decodeWatchStatsBackup(new Uint8Array(await file.arrayBuffer()), profileId);
  return browserTransaction(profileId, (record) => {
    if (profileGeneration !== generation) throw new WatchStatsError('profile', 'Текущий профиль изменился');
    record.document = mergeWatchStats(parseWatchStats(record.document, profileId), incoming);
    return { value: 'done', changed: true };
  });
}

export async function exportWatchStats(profileId: number): Promise<WatchStatsTransfer> {
  if (!inViteBrowser()) return request({ op: 'backupExport', profileId });
  const generation = profileGeneration;
  const data = encodeWatchStatsBackup(await readWatchStats(profileId));
  checkActiveProfile(profileId);
  if (profileGeneration !== generation) throw new WatchStatsError('profile', 'Текущий профиль изменился');
  downloadFile(new Blob([data], { type: 'application/json' }), 'anixapp-watch-stats.json');
  return 'done';
}

export type WatchStatsCardAction = 'pngSave' | 'pngCopy' | 'pngShare';

export function watchStatsCardActions(): WatchStatsCardAction[] {
  if (window.electron?.watchStats) return ['pngSave', 'pngCopy'];
  if (isAndroidWatchStats()) return ['pngSave', 'pngShare'];
  return typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function'
    ? ['pngSave', 'pngCopy'] : ['pngSave'];
}

function readPngBase64(png: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(new WatchStatsError('io', 'Не удалось открыть PNG'));
    reader.readAsDataURL(png);
  });
}

export async function transferWatchStatsCard(
  profileId: number, year: number, png: Blob, op: WatchStatsCardAction,
): Promise<WatchStatsTransfer> {
  checkActiveProfile(profileId);
  if (inViteBrowser()) {
    if (op === 'pngSave') downloadFile(png, `anixapp-wrapped-${year}.png`);
    else if (op === 'pngCopy' && watchStatsCardActions().includes(op)) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    } else throw new WatchStatsError('unavailable', 'Это действие недоступно в браузере');
    return 'done';
  }
  const generation = profileGeneration;
  const pngBase64 = await readPngBase64(png);
  if (profileGeneration !== generation) throw new WatchStatsError('profile', 'Текущий профиль изменился');
  return request({ op, profileId, year, pngBase64 });
}

const releaseLookups = new Map<number, Promise<WatchStatsRelease | null>>();

export async function enrichWatchStatsRelease(profileId: number, releaseId: number, launchTitle: string): Promise<void> {
  if (get(activeProfileId) !== profileId || !(releaseId > 0)) return;
  const title = launchTitle.trim();
  try {
    if (title) await saveWatchStatsMetadata(profileId, { releaseId, title, titleUpdatedAtMs: 0 });
    let lookup = releaseLookups.get(releaseId);
    if (!lookup) {
      lookup = Promise.resolve().then(async () => {
        const response = await window.anixApi?.release.info(releaseId);
        const raw = (response?.release ?? response) as Record<string, unknown> | undefined;
        if (!raw) return null;
        const name = String(raw.title_ru || raw.title_original || '').trim();
        const genres = typeof raw.genres === 'string' ? raw.genres.split(',').map((genre) => genre.trim()).filter(Boolean) : [];
        const updated = Date.now();
        return {
          releaseId,
          ...(name && { title: name, titleUpdatedAtMs: updated }),
          ...(genres.length > 0 && { genres, genresUpdatedAtMs: updated }),
        };
      }).catch(() => null);
      releaseLookups.set(releaseId, lookup);
    }
    const metadata = await lookup;
    if (metadata && (metadata.title || metadata.genres?.length)) await saveWatchStatsMetadata(profileId, metadata);
  } catch {
    // Метаданные необязательны для записи времени.
  }
}
