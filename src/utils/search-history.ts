import type { CustomFilterStorage } from './homeCustomTab';

/** История поиска: у тайтлов, коллекций, пользователей своя, у всех вкладок закладок общая. */
const STORAGE_KEY = 'anix-search-history';
const RICH_STORAGE_KEY = 'anix-search-history-v2';
const MAX_ITEMS = 25;

export type SearchHistoryScope = 'releases' | 'collections' | 'profiles' | 'bookmarks';

export interface SearchHistoryEntry {
  query: string;
  filterSummary?: string;
  filter?: CustomFilterStorage;
  searchBy?: number;
  savedAt?: number;
}

/** У тайтлов прежний ключ: накопленная история не пропадает. */
function storageKey(scope: SearchHistoryScope): string {
  return scope === 'releases' ? STORAGE_KEY : `${STORAGE_KEY}:${scope}`;
}

function richStorageKey(scope: SearchHistoryScope): string {
  return `${RICH_STORAGE_KEY}:${scope}`;
}

export function getSearchHistory(scope: SearchHistoryScope = 'releases'): string[] {
  try {
    const raw = localStorage.getItem(storageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function getRichSearchHistory(scope: SearchHistoryScope = 'releases'): SearchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(richStorageKey(scope));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (x): x is SearchHistoryEntry =>
            !!x && typeof x === 'object' && typeof (x as SearchHistoryEntry).query === 'string',
        );
      }
    }
  } catch {
    // fallback to legacy
  }
  return getSearchHistory(scope).map((query) => ({ query }));
}

function entryKey(e: SearchHistoryEntry): string {
  return `${e.query.toLocaleLowerCase('ru-RU')}|${e.searchBy ?? 0}|${e.filterSummary ?? ''}`;
}

export function addRichSearchHistory(
  entry: SearchHistoryEntry,
  scope: SearchHistoryScope = 'releases',
): void {
  const trimmed = entry.query.trim();
  if (!trimmed && !entry.filterSummary) return;

  const clean: SearchHistoryEntry = {
    query: trimmed,
    ...(entry.filterSummary ? { filterSummary: entry.filterSummary } : {}),
    ...(entry.filter ? { filter: entry.filter } : {}),
    ...(entry.searchBy && entry.searchBy > 0 ? { searchBy: entry.searchBy } : {}),
    savedAt: Date.now(),
  };

  let rich = getRichSearchHistory(scope);
  const k = entryKey(clean);
  rich = rich.filter((item) => entryKey(item) !== k);
  rich.unshift(clean);
  rich = rich.slice(0, MAX_ITEMS);
  try {
    localStorage.setItem(richStorageKey(scope), JSON.stringify(rich));
  } catch {
    // ignore
  }
  if (trimmed) {
    addSearchHistory(trimmed, scope);
  }
}

export function removeRichSearchHistory(
  entry: SearchHistoryEntry,
  scope: SearchHistoryScope = 'releases',
): void {
  const k = entryKey(entry);
  const rich = getRichSearchHistory(scope).filter((item) => entryKey(item) !== k);
  try {
    localStorage.setItem(richStorageKey(scope), JSON.stringify(rich));
  } catch {
    // ignore
  }
  if (entry.query && !rich.some((item) => item.query === entry.query)) {
    removeSearchHistory(entry.query, scope);
  }
}

export function addSearchHistory(query: string, scope: SearchHistoryScope = 'releases'): void {
  const trimmed = query.trim();
  if (!trimmed) return;
  let list = getSearchHistory(scope);
  list = list.filter((q) => q !== trimmed);
  list.unshift(trimmed);
  list = list.slice(0, MAX_ITEMS);
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function removeSearchHistory(query: string, scope: SearchHistoryScope = 'releases'): void {
  const list = getSearchHistory(scope).filter((q) => q !== query);
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function clearSearchHistory(scope: SearchHistoryScope = 'releases'): void {
  try {
    localStorage.removeItem(storageKey(scope));
    localStorage.removeItem(richStorageKey(scope));
  } catch {
    // ignore
  }
}
