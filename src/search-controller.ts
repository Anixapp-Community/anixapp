import { isCurrentAppRoute, navigate, replacePath } from './stores/navigation';
import { addSearchHistory } from './utils/search-history';
import { RELEASE_SEARCH_BY } from './views/Release/_metaInfo';

const TITLEBAR_INPUT_ID = 'titlebar-search-input';

export type SearchTab = 'releases' | 'collections' | 'profiles';

export const SEARCH_TABS: { id: SearchTab; label: string }[] = [
  { id: 'releases', label: 'Тайтлы' },
  { id: 'collections', label: 'Коллекции' },
  { id: 'profiles', label: 'Пользователи' },
];

/** Подпись поля: по чему идёт поиск. */
export const SEARCH_PLACEHOLDERS: Record<SearchTab, string> = {
  releases: 'Поиск тайтлов',
  collections: 'Поиск коллекций',
  profiles: 'Поиск пользователей',
};

/** Поле поиска тайтлов (search_by в API). */
export const RELEASE_SEARCH_BY_OPTIONS: { value: string; label: string }[] = [
  { value: String(RELEASE_SEARCH_BY.title), label: 'Название' },
  { value: String(RELEASE_SEARCH_BY.studio), label: 'Студия' },
  { value: String(RELEASE_SEARCH_BY.director), label: 'Режиссёр' },
  { value: String(RELEASE_SEARCH_BY.author), label: 'Автор' },
  { value: String(RELEASE_SEARCH_BY.genre), label: 'Жанр' },
  { value: String(RELEASE_SEARCH_BY.source), label: 'Первоисточник' },
];

export function isSearchTab(value: string | null | undefined): value is SearchTab {
  return value === 'releases' || value === 'collections' || value === 'profiles';
}

export function buildSearchRoute(
  query: string,
  tab: SearchTab = 'releases',
  searchBy = 0,
): string {
  const params = new URLSearchParams();
  const trimmed = query.trim();
  if (trimmed) params.set('q', trimmed);
  if (tab !== 'releases') params.set('tab', tab);
  if (tab === 'releases' && searchBy > 0) params.set('by', String(searchBy));
  const qs = params.toString();
  return qs ? `/search?${qs}` : '/search';
}

/** Открыть страницу результатов. */
export const LIVE_SEARCH_DELAY = 350;
export const LIVE_SEARCH_HISTORY_DELAY = 1800;

export function updateLiveSearch(query: string, tab: SearchTab = 'releases', searchBy = 0): void {
  const q = query.trim();
  const route = q ? buildSearchRoute(q, tab, searchBy) : '/search';
  if (!isCurrentAppRoute(route)) replacePath(route);
}

export function openSearchPage(query: string, tab: SearchTab = 'releases', searchBy = 0): void {
  const q = query.trim();
  if (q) addSearchHistory(q, tab);
  const route = q ? buildSearchRoute(q, tab, searchBy) : '/search';
  // Тот же запрос — уже на странице (navigate прислал бы маршрут без query)
  if (isCurrentAppRoute(route)) return;
  navigate(route);
}

/** Фокус в поле поиска в тайтлбаре (опционально с текстом). */
export function openSearch(query?: string): void {
  window.dispatchEvent(new CustomEvent('anix:openSearchIsland', { detail: { q: query } }));
  requestAnimationFrame(() => focusSearch());
}

export function focusSearch(): void {
  const input = (
    document.getElementById(TITLEBAR_INPUT_ID)
    ?? document.querySelector<HTMLInputElement>('.search-page input[type="search"], .search-page input[type="text"], input.search-input')
  ) as HTMLInputElement | null;
  if (input) {
    input.readOnly = false;
    delete input.dataset.tvBrowse;
    input.dataset.tvEditing = 'true';
    input.blur();
    input.focus();
    input.click();
    try { input.setSelectionRange(0, input.value.length); } catch { /* ignore */ }
    try {
      (window as unknown as { AnixDevice?: { showKeyboard?: () => void } }).AnixDevice?.showKeyboard?.();
    } catch { /* ignore */ }
  }
}

let hotkeysBound = false;

export function bindSearchHotkeys(): void {
  if (hotkeysBound) return;
  hotkeysBound = true;

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'KeyK' || e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      openSearch();
      return;
    }

    // Ctrl+/ занят списком страниц (App.svelte)
    if (
      ((e.code === 'Slash' && !e.shiftKey) || e.key === '/')
      && !e.ctrlKey
      && !e.metaKey
      && !e.altKey
      && !isInputFocused()
    ) {
      e.preventDefault();
      openSearch();
    }
  });
}

function isInputFocused(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
}
