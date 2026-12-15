<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import ReleaseCardsGrid from '../components/ReleaseCardsGrid.svelte';
  import ReleaseCardsGridSkeleton from '../components/ReleaseCardsGridSkeleton.svelte';
  import CollectionCard, { type CollectionCardData } from '../components/CollectionCard.svelte';
  import UiV2SearchFranchise, { type UiV2SearchFranchiseData } from '../components/uikit-v2/UiV2SearchFranchise.svelte';
  import UiV2FeedPersonTile from '../components/uikit-v2/UiV2FeedPersonTile.svelte';
  import UiV2CollectionCardSkeleton from '../components/uikit-v2/UiV2CollectionCardSkeleton.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../components/uikit-v2/UiV2PopupMenu.svelte';
  import SearchSmartDropdown from '../components/SearchSmartDropdown.svelte';
  import { segmentedGrid } from '../utils/segmented-grid';
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import UiV2Tabs from '../components/uikit-v2/UiV2Tabs.svelte';
  import ReleaseFilterPanel from '../components/ReleaseFilterPanel.svelte';
  import { DEFAULT_CUSTOM_FILTER, toFilterRequest, type CustomFilterStorage } from '../utils/homeCustomTab';
  import { describeFilter, loadSearchFilter, matchesSearchRelease, saveSearchFilter } from '../utils/searchFilter';
  import { rememberRelatedHeroInfo } from '../utils/related-hero-cache';
  import {
    AGE_RATINGS,
    ALL_GENRES,
    CATEGORIES,
    COUNTRIES,
    SEASONS,
    SORT_OPTIONS,
    STATUSES,
  } from '../data/filterOptions';
  import { popularYearOptions } from '../data/popularFilters';
  import FilteredReleases from './FilteredReleases.svelte';
  import { replacePath } from '../stores/navigation';
  import { isMobileMode } from '../platform/mobile';
  import { swipeTabs, type TabSwipeState } from '../actions/swipeTabs';
  import TabPeek from '../components/TabPeek.svelte';
  import { createTabPrefetch, tabNeighbors, TAB_PEEK_ITEMS } from '../utils/tab-prefetch.svelte';
  import {
    iconArrowUpDown,
    iconCalendar,
    iconFilm,
    iconFlag,
    iconGlobe,
    iconLayoutGrid,
    iconRotateCcw,
    iconSun,
    iconTags,
    iconUsers,
    iconX,
  } from '../components/icons';
  import { shellIconSearch, shellIconShield, shellIconSliders } from '../components/shell-icons';
  import { titlebarPageDock, titlebarSearchFilterAction, type TitleBarPageDockAction } from '../stores/titlebar-page-dock';
  import { handleUserProfileClick } from '../stores/user-profile';
  import { resolveBadgeName, resolveProfileBadgeUrl } from '../utils/badge';
  import { mapReleaseRawToCard } from '../utils/release-card';
  import { mapCollectionCard } from '../utils/collection';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { searchCatalog, type CatalogHit } from '../services/catalog-search';
  import {
    addRichSearchHistory,
    clearSearchHistory,
    getRichSearchHistory,
    getSearchHistory,
    removeRichSearchHistory,
    type SearchHistoryEntry,
  } from '../utils/search-history';
  import {
    SEARCH_TABS,
    SEARCH_PLACEHOLDERS,
    RELEASE_SEARCH_BY_OPTIONS,
    LIVE_SEARCH_DELAY,
    buildSearchRoute,
    type SearchTab,
  } from '../search-controller';
  import type { ReleaseCardData } from '../types/release';
  import {
    buildViewStateKey,
    getViewState,
    saveViewStateData,
    restoreScrollTop,
    resetScrollTop,
    registerActiveScrollKey,
    flushActiveViewState,
    beginScrollRestore,
  } from '../stores/view-state';

  type ProfileHit = {
    id: number;
    login: string;
    avatar: string | null;
    isOnline: boolean;
    badgeUrl: string | null;
    badgeName: string | null;
  };

  type LoadState = 'loading' | 'error' | 'empty' | 'ready';
  type DockMenuKind = 'sort' | 'filters';

  interface SearchViewState {
    page: number;
    hasMore: boolean;
    loadState: LoadState;
    releases: ReleaseCardData[];
    collections: CollectionCardData[];
    profiles: ProfileHit[];
    franchise: UiV2SearchFranchiseData | null;
  }

  interface Props {
    q?: string;
    tab?: SearchTab;
    searchBy?: number;
  }

  let { q = '', tab = 'releases', searchBy = 0 }: Props = $props();

  const query = $derived(q.trim());
  // svelte-ignore state_referenced_locally
  let activeTab = $state<SearchTab>(tab);
  // svelte-ignore state_referenced_locally
  let searchInput = $state(q);
  let dockSearchOpen = $state(false);
  let dockSearchFocused = $state(false);
  let ghostSuggestion = $state('');
  let ghostTag = $state('');
  let historyRev = $state(0);
  let smartDropRef = $state<{ moveSelection: (dir: 1 | -1) => void; activateSelection: (e?: MouseEvent) => boolean } | null>(null);
  let searchInputTimer: ReturnType<typeof setTimeout> | null = null;

  let dockMenuKind = $state<DockMenuKind | null>(null);
  let dockMenuAnchor = $state<HTMLButtonElement | null>(null);
  let dockMenuX = $state(0);
  let dockMenuY = $state(0);

  const desktopLayout = $derived(!isMobileMode());
  let appliedFilter = $state(loadSearchFilter());
  const filterArgs = $derived(toFilterRequest(appliedFilter));
  const filtering = $derived(Object.keys(filterArgs).length > 1 || appliedFilter.selected_sort !== 0);
  const filterSummary = $derived(describeFilter(appliedFilter));
  const addedDates = new Map<number, number>();

  const yearOptions = popularYearOptions();
  const sortedGenres = [...ALL_GENRES].sort((a, b) => a.localeCompare(b, 'ru'));
  const recentQueries = $derived.by(() => {
    void query;
    void historyRev;
    return getSearchHistory(activeTab).slice(0, 6);
  });
  const richHistory = $derived.by(() => {
    void query;
    void historyRev;
    return getRichSearchHistory(activeTab);
  });

  const activeSortLabel = $derived(
    SORT_OPTIONS.find((o) => o.value === appliedFilter.selected_sort)?.label ?? 'По дате добавления ↓',
  );

  function yearKeyFromFilter(f: CustomFilterStorage): string {
    const start = f.selected_start_year;
    const end = f.selected_end_year;
    if (start == null && end == null) return 'any';
    if (start === 2010 && end === 2019) return '2010s';
    if (start === 2000 && end === 2009) return '2000s';
    if (start === 1990 && end === 1999) return '1990s';
    if (start == null && end === 1989) return 'old';
    if (start != null && start === end) return String(start);
    return 'custom';
  }

  function yearRangeFromKey(key: string): { selected_start_year: number | null; selected_end_year: number | null } {
    if (key === 'any') return { selected_start_year: null, selected_end_year: null };
    if (key === '2010s') return { selected_start_year: 2010, selected_end_year: 2019 };
    if (key === '2000s') return { selected_start_year: 2000, selected_end_year: 2009 };
    if (key === '1990s') return { selected_start_year: 1990, selected_end_year: 1999 };
    if (key === 'old') return { selected_start_year: null, selected_end_year: 1989 };
    const y = Number(key);
    return Number.isFinite(y) ? { selected_start_year: y, selected_end_year: y } : { selected_start_year: null, selected_end_year: null };
  }

  const activeYearKey = $derived(yearKeyFromFilter(appliedFilter));
  const activeYearLabel = $derived.by(() => {
    if (activeYearKey === 'any') return 'Любой год';
    const opt = yearOptions.find((o) => o.value === activeYearKey);
    if (opt) return opt.label;
    const { selected_start_year: s, selected_end_year: e } = appliedFilter;
    if (s != null && e != null) return `${s}–${e}`;
    if (s != null) return `от ${s}`;
    if (e != null) return `до ${e}`;
    return 'Любой год';
  });

  const nonSortFilterCount = $derived.by(() => {
    let n = 0;
    if (appliedFilter.selected_category_id != null) n += 1;
    if (appliedFilter.selected_status_id != null) n += 1;
    if (appliedFilter.selected_start_year != null || appliedFilter.selected_end_year != null) n += 1;
    if (appliedFilter.selected_season != null) n += 1;
    if (appliedFilter.selected_genres.length > 0) n += 1;
    if (appliedFilter.selected_country.trim()) n += 1;
    if (appliedFilter.selected_age_ratings.length > 0) n += 1;
    if (query && searchBy > 0) n += 1;
    return n;
  });

  const viewKey = () => buildViewStateKey('/search', { q: query, tab: activeTab, by: searchBy, ...(activeTab === 'releases' && filtering ? { filter: JSON.stringify(filterArgs) } : {}) });
  /** Уже загруженные вкладки этого запроса. */
  const tabCache = new Map<SearchTab, SearchViewState>();

  let page = $state(0);
  let hasMore = $state(true);
  let isLoading = $state(false);
  let loadState = $state<LoadState>('loading');
  let errorMsg = $state('');
  let releases = $state<ReleaseCardData[]>([]);
  let collections = $state<CollectionCardData[]>([]);
  let profiles = $state<ProfileHit[]>([]);
  let franchise = $state<UiV2SearchFranchiseData | null>(null);
  let wrapEl = $state<HTMLElement | undefined>();
  let scrollEl: HTMLElement | null = null;
  let scrollListener: (() => void) | null = null;
  let unregisterScrollKey: (() => void) | null = null;
  let requestSeq = 0;
  let mounted = false;
  let lastLoadedQueryKey = '';

  const byLabel = $derived(
    RELEASE_SEARCH_BY_OPTIONS.find((o) => Number(o.value) === searchBy)?.label ?? '',
  );
  const showByFilter = $derived(activeTab === 'releases' && !!query && searchBy > 0);
  const itemCount = $derived(
    activeTab === 'releases' ? releases.length : activeTab === 'collections' ? collections.length : profiles.length,
  );

  function extractContent(data: unknown): unknown[] {
    const rec = data as { content?: unknown } | null;
    let source: unknown = rec?.content ?? data;
    if (source && !Array.isArray(source) && typeof source === 'object') {
      const obj = source as Record<string, unknown>;
      if (Array.isArray(obj.releases)) source = obj.releases;
      else if (Array.isArray(obj.collections)) source = obj.collections;
    }
    return Array.isArray(source) ? source : [];
  }

  function mapProfile(raw: Record<string, unknown>, root: unknown): ProfileHit | null {
    const id = Number(raw.id ?? 0);
    if (!(id > 0)) return null;
    return {
      id,
      login: typeof raw.login === 'string' && raw.login.trim() ? raw.login.trim() : `id${id}`,
      avatar: typeof raw.avatar === 'string' ? raw.avatar : null,
      isOnline: !!raw.is_online,
      badgeUrl: resolveProfileBadgeUrl(raw, root) ?? null,
      badgeName: resolveBadgeName(raw.badge) ?? null,
    };
  }

  function mapFranchise(data: unknown, content: unknown[]): UiV2SearchFranchiseData | null {
    const related = (data as { related?: Record<string, unknown> } | null)?.related;
    if (!related) return null;
    rememberRelatedHeroInfo(related);
    const first = content[0] as { id?: unknown } | undefined;
    const value: UiV2SearchFranchiseData = {
      images: Array.isArray(related.images) ? related.images.map(String) : [],
      name: String(related.name_ru ?? related.name ?? ''),
      releaseCount: typeof related.release_count === 'number' ? related.release_count : undefined,
      relatedId: typeof related.id === 'number' ? related.id : undefined,
      firstReleaseId: typeof first?.id === 'number' ? first.id : undefined,
    };
    return value.images.length || value.name ? value : null;
  }

  async function fetchPage(p: number): Promise<{ data: unknown; content: unknown[] }> {
    const api = window.anixApi?.search;
    if (!api) throw new Error('API поиска недоступно');
    const data = activeTab === 'releases'
      ? await api.releases(query, p, searchBy)
      : activeTab === 'collections'
        ? await api.collections(query, p)
        : await api.profiles(query, p);
    return { data, content: extractContent(data) };
  }

  function mergeCatalog(hits: CatalogHit[]) {
    const shown = new Set(releases.map((r) => r.id));
    const fresh = hits.map((h) => h.card).filter((c) => !shown.has(c.id));
    releases = releases.length
      ? [...fresh.filter((c) => c.hiddenInAnixart), ...releases]
      : fresh;
  }

  async function filterReleaseRows(rows: Record<string, unknown>[], seq: number) {
    const matches = rows.filter((row) => matchesSearchRelease(row, appliedFilter));
    const types = appliedFilter.selected_types;
    if (!types.length) return matches;
    const result: Record<string, unknown>[] = [];
    for (let index = 0; index < matches.length && seq === requestSeq; index += 4) {
      const batch = await Promise.all(matches.slice(index, index + 4).map(async (row) => {
        const data = await window.anixApi.release.getDubbers(Number(row.id));
        return data.types?.some(({ id }) => types.includes(String(id))) ? row : null;
      }));
      result.push(...batch.filter((row) => row !== null));
    }
    return result;
  }

  function sortFilteredReleases() {
    const sort = appliedFilter.selected_sort;
    function score(card: ReleaseCardData) {
      if (sort === 1 || sort === 5) return card.rating ?? 0;
      if (sort === 2 || sort === 6) return Number(card.year) || 0;
      if (sort === 3 || sort === 7) return card.favoritesCount ?? 0;
      return addedDates.get(card.id ?? 0) ?? 0;
    }
    releases = [...releases].sort((a, b) => sort >= 4 ? score(a) - score(b) : score(b) - score(a));
  }

  function saveToHistory(qStr: string, filterOverride?: CustomFilterStorage, byOverride?: number) {
    const trimmedQ = qStr.trim();
    const f = filterOverride ?? appliedFilter;
    const fArgs = toFilterRequest(f);
    const hasFilter = activeTab === 'releases' && (Object.keys(fArgs).length > 1 || f.selected_sort !== 0);
    const summary = hasFilter ? describeFilter(f) : '';
    const by = byOverride ?? (activeTab === 'releases' ? searchBy : 0);
    if (!trimmedQ && !summary) return;
    addRichSearchHistory(
      {
        query: trimmedQ,
        filterSummary: summary || undefined,
        filter: hasFilter ? f : undefined,
        searchBy: by > 0 ? by : undefined,
      },
      activeTab,
    );
    historyRev += 1;
  }

  function applySearchFilter(filter: CustomFilterStorage) {
    saveSearchFilter(filter);
    appliedFilter = filter;
    tabCache.delete('releases');
    const fArgs = toFilterRequest(filter);
    const hasFilter = Object.keys(fArgs).length > 1 || filter.selected_sort !== 0;
    if (activeTab === 'releases' && (query || hasFilter)) {
      saveToHistory(query, filter, searchBy);
    }
    if (query && activeTab === 'releases') {
      requestSeq += 1;
      isLoading = false;
      releases = [];
      franchise = null;
      addedDates.clear();
      retry();
    }
  }

  function patchSearchFilter(patch: Partial<CustomFilterStorage>) {
    applySearchFilter({ ...appliedFilter, ...patch });
  }

  function resetAllFilters() {
    applySearchFilter({ ...DEFAULT_CUSTOM_FILTER });
    if (searchBy > 0) switchSearchBy('0');
  }

  async function loadPage() {
    if (!query || isLoading || !hasMore) return;
    const seq = ++requestSeq;
    const first = page === 0;
    isLoading = true;
    if (first) loadState = 'loading';
    const catalog = first && activeTab === 'releases'
      ? searchCatalog(query, { by: searchBy }).then((res) => res?.hits ?? [])
      : null;
    try {
      const { data, content } = await fetchPage(page);
      const hits = catalog ? await catalog : null;
      if (seq !== requestSeq) return;

      if (activeTab === 'releases') {
        if (first && searchBy === 0 && !filtering) franchise = mapFranchise(data, content);
        const seen = new Set(releases.map((r) => r.id));
        const raw = content as Record<string, unknown>[];
        const rows = filtering ? await filterReleaseRows(raw, seq) : raw;
        if (seq !== requestSeq) return;
        const catalogRows = filtering && hits ? await filterReleaseRows(hits.map((hit) => hit.raw), seq) : null;
        if (seq !== requestSeq) return;
        for (const row of [...rows, ...(catalogRows ?? [])]) {
          addedDates.set(Number(row.id), Number(row.last_update_date ?? row.creation_date ?? row.id) || 0);
        }
        const next = rows
          .map((row) => mapReleaseRawToCard(row))
          .filter((r) => !seen.has(r.id));
        releases = [...releases, ...next];
        if (hits) mergeCatalog(catalogRows ? hits.filter((hit) => catalogRows.includes(hit.raw)) : hits);
        if (filtering) sortFilteredReleases();
      } else if (activeTab === 'collections') {
        const seen = new Set(collections.map((c) => c.id));
        const next = content
          .map((row) => mapCollectionCard(row as Record<string, unknown>))
          .filter((c) => c.id > 0 && !seen.has(c.id));
        collections = [...collections, ...next];
      } else {
        const seen = new Set(profiles.map((p) => p.id));
        const next = content
          .map((row) => mapProfile(row as Record<string, unknown>, data))
          .filter((p): p is ProfileHit => !!p && !seen.has(p.id));
        profiles = [...profiles, ...next];
      }

      page += 1;
      hasMore = content.length > 0;
      const searchingMore = filtering && activeTab === 'releases' && !releases.length && hasMore;
      loadState = searchingMore ? 'loading' : itemCount > 0 || franchise ? 'ready' : 'empty';
      requestAnimationFrame(() => {
        if (seq !== requestSeq) return;
        if (searchingMore) void loadPage();
        else checkIfNeedsMore();
      });
    } catch (err) {
      const hits = catalog ? await catalog : [];
      if (seq !== requestSeq) return;
      if (first && hits.length && !(filtering && activeTab === 'releases')) {
        releases = hits.map((h) => h.card);
        hasMore = false;
        loadState = 'ready';
      } else if (first || loadState === 'loading') {
        errorMsg = headlineFromLoadError(err);
        loadState = 'error';
      } else {
        hasMore = false;
      }
    } finally {
      if (seq === requestSeq) isLoading = false;
    }
  }

  function retry() {
    page = 0;
    hasMore = true;
    void loadPage();
  }

  function checkIfNeedsMore() {
    if (!scrollEl || !hasMore || isLoading || loadState !== 'ready') return;
    const distance = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
    if (distance < 400) void loadPage();
  }

  function attachScroll() {
    if (scrollEl) return;
    const el = (wrapEl?.closest('.page__scroll') as HTMLElement | null)
      ?? document.getElementById('content');
    if (!el) return;
    scrollEl = el;
    scrollListener = () => checkIfNeedsMore();
    el.addEventListener('scroll', scrollListener, { passive: true });
  }

  function detachScroll() {
    if (scrollEl && scrollListener) scrollEl.removeEventListener('scroll', scrollListener);
    scrollEl = null;
    scrollListener = null;
  }

  function snapshot(): SearchViewState {
    return { page, hasMore, loadState, releases, collections, profiles, franchise };
  }

  function onBeforeNavigate() {
    if (loadState === 'ready') flushActiveViewState(snapshot());
  }

  function applySnapshot(snap: SearchViewState) {
    page = snap.page;
    hasMore = snap.hasMore;
    loadState = snap.loadState;
    releases = snap.releases;
    collections = snap.collections;
    profiles = snap.profiles;
    franchise = snap.franchise;
  }

  function showTab(next: SearchTab) {
    if (next === activeTab) return;
    if (query && loadState === 'ready') tabCache.set(activeTab, snapshot());
    requestSeq += 1;
    isLoading = false;
    errorMsg = '';
    activeTab = next;
    resetScrollTop();
    if (!query) {
      applySnapshot({
        page: 0,
        hasMore: false,
        loadState: 'empty',
        releases: [],
        collections: [],
        profiles: [],
        franchise: null,
      });
      return;
    }
    const cached = next === 'releases' && filtering ? undefined : tabCache.get(next) ?? getViewState<SearchViewState>(viewKey())?.data;
    if (cached && cached.loadState === 'ready') {
      applySnapshot(cached);
      return;
    }
    applySnapshot({
      page: 0,
      hasMore: true,
      loadState: 'loading',
      releases: [],
      collections: [],
      profiles: [],
      franchise: null,
    });
    void loadPage();
  }

  function reloadForQueryChange() {
    tabCache.clear();
    addedDates.clear();
    requestSeq += 1;
    isLoading = false;
    errorMsg = '';
    resetScrollTop();
    if (!query) {
      applySnapshot({
        page: 0,
        hasMore: false,
        loadState: 'empty',
        releases: [],
        collections: [],
        profiles: [],
        franchise: null,
      });
      return;
    }
    const cached = activeTab === 'releases' && filtering ? undefined : getViewState<SearchViewState>(viewKey())?.data;
    if (cached && cached.loadState === 'ready') {
      applySnapshot(cached);
      return;
    }
    applySnapshot({
      page: 0,
      hasMore: true,
      loadState: 'loading',
      releases: [],
      collections: [],
      profiles: [],
      franchise: null,
    });
    void loadPage();
  }

  function onDockSearchInput(val: string) {
    searchInput = val;
    if (searchInputTimer) clearTimeout(searchInputTimer);
    const trimmed = val.trim();
    if (!trimmed) {
      replacePath(buildSearchRoute('', activeTab, 0));
      return;
    }
    searchInputTimer = setTimeout(() => {
      searchInputTimer = null;
      const cur = searchInput.trim();
      replacePath(buildSearchRoute(cur, activeTab, activeTab === 'releases' ? searchBy : 0));
    }, LIVE_SEARCH_DELAY);
  }

  function clearDockSearch() {
    if (searchInputTimer) {
      clearTimeout(searchInputTimer);
      searchInputTimer = null;
    }
    searchInput = '';
    ghostSuggestion = '';
    ghostTag = '';
    replacePath(buildSearchRoute('', activeTab, 0));
  }

  function handleDockSearchKeydown(e: KeyboardEvent) {
    if (e.key === 'Tab' && ghostSuggestion && ghostSuggestion.toLocaleLowerCase('ru-RU') !== searchInput.trim().toLocaleLowerCase('ru-RU')) {
      e.preventDefault();
      if (!smartDropRef?.activateSelection()) {
        acceptGhostSuggestion();
      }
      return;
    }
    if (e.key === 'ArrowRight' && ghostSuggestion) {
      const input = e.currentTarget as HTMLInputElement | null;
      if (input && input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
        if (ghostSuggestion.toLocaleLowerCase('ru-RU').startsWith(searchInput.trim().toLocaleLowerCase('ru-RU'))) {
          e.preventDefault();
          acceptGhostSuggestion();
          return;
        }
      }
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      smartDropRef?.moveSelection(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      smartDropRef?.moveSelection(-1);
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (smartDropRef?.activateSelection()) {
        dockSearchFocused = false;
        if (typeof window !== 'undefined' && window.innerWidth <= 640) dockSearchOpen = false;
        return;
      }
      const cur = searchInput.trim();
      if (cur) {
        saveToHistory(cur);
        replacePath(buildSearchRoute(cur, activeTab, activeTab === 'releases' ? searchBy : 0));
      }
      dockSearchFocused = false;
      if (typeof window !== 'undefined' && window.innerWidth <= 640) {
        dockSearchOpen = false;
        (e.currentTarget as HTMLInputElement | null)?.blur?.();
      }
    }
  }

  function acceptGhostSuggestion() {
    const next = ghostSuggestion.trim();
    if (!next) return;
    if (searchInputTimer) {
      clearTimeout(searchInputTimer);
      searchInputTimer = null;
    }
    searchInput = next;
    ghostSuggestion = '';
    ghostTag = '';
    saveToHistory(next, appliedFilter, searchBy);
    replacePath(buildSearchRoute(next, activeTab, activeTab === 'releases' ? searchBy : 0));
  }

  function handleSelectHistoryEntry(entry: SearchHistoryEntry) {
    if (activeTab === 'releases') {
      const nextFilter = entry.filter ? { ...DEFAULT_CUSTOM_FILTER, ...entry.filter } : { ...DEFAULT_CUSTOM_FILTER };
      saveSearchFilter(nextFilter);
      appliedFilter = nextFilter;
      tabCache.delete('releases');
    }
    searchInput = entry.query;
    const nextBy = activeTab === 'releases' ? (entry.searchBy ?? 0) : 0;
    replacePath(buildSearchRoute(entry.query, activeTab, nextBy));
    dockSearchFocused = false;
    if (typeof window !== 'undefined' && window.innerWidth <= 640) dockSearchOpen = false;
    if (entry.query) {
      lastLoadedQueryKey = `${entry.query.trim()}|${nextBy}`;
      reloadForQueryChange();
    }
  }

  function handleRemoveHistoryEntry(entry: SearchHistoryEntry) {
    removeRichSearchHistory(entry, activeTab);
    historyRev += 1;
  }

  function handleClearHistory() {
    clearSearchHistory(activeTab);
    historyRev += 1;
  }

  function handleSelectSmartQuery(qStr: string, by = 0) {
    searchInput = qStr;
    saveToHistory(qStr, appliedFilter, by);
    replacePath(buildSearchRoute(qStr, activeTab, activeTab === 'releases' ? by : 0));
    dockSearchFocused = false;
    if (typeof window !== 'undefined' && window.innerWidth <= 640) dockSearchOpen = false;
  }

  function handleSelectSmartGenre(genre: string) {
    const exists = appliedFilter.selected_genres.includes(genre);
    const nextGenres = exists ? appliedFilter.selected_genres : [...appliedFilter.selected_genres, genre];
    applySearchFilter({ ...appliedFilter, selected_genres: nextGenres });
    dockSearchFocused = false;
    if (typeof window !== 'undefined' && window.innerWidth <= 640) dockSearchOpen = false;
  }

  function openDockMenu(kind: DockMenuKind, event: MouseEvent, anchor: HTMLButtonElement) {
    if (dockMenuKind === kind) {
      dockMenuKind = null;
      return;
    }
    dockMenuAnchor = anchor;
    dockMenuX = event.clientX;
    dockMenuY = event.clientY;
    dockMenuKind = kind;
  }

  const dockMenuItems = $derived.by((): UiV2PopupMenuItem[] => {
    if (dockMenuKind === 'sort') {
      return SORT_OPTIONS.map((opt) => ({
        id: `sort:${opt.value}`,
        label: opt.label,
        type: 'radio' as const,
        checked: opt.value === appliedFilter.selected_sort,
      }));
    }
    if (dockMenuKind === 'filters') {
      const catLabel = appliedFilter.selected_category_id == null
        ? 'Любая'
        : (CATEGORIES.find((c) => c.id === appliedFilter.selected_category_id)?.label ?? 'Любая');
      const statusLabel = appliedFilter.selected_status_id == null
        ? 'Любой'
        : (STATUSES.find((s) => s.id === appliedFilter.selected_status_id)?.label ?? 'Любой');
      const seasonLabel = appliedFilter.selected_season == null
        ? 'Любой сезон'
        : (SEASONS.find((s) => s.id === appliedFilter.selected_season)?.label ?? 'Любой сезон');
      const genresLabel = appliedFilter.selected_genres.length === 0
        ? 'Любой жанр'
        : appliedFilter.selected_genres.length === 1
          ? appliedFilter.selected_genres[0]
          : `Выбрано: ${appliedFilter.selected_genres.length}`;
      const countryLabel = appliedFilter.selected_country.trim() || 'Любая';
      const ageLabel = appliedFilter.selected_age_ratings.length === 0
        ? 'Любой'
        : appliedFilter.selected_age_ratings
            .map((id) => AGE_RATINGS.find((a) => String(a.id) === id)?.label ?? id)
            .join(', ');

      const menu: UiV2PopupMenuItem[] = [
        {
          id: 'category',
          label: 'Категория',
          icon: iconFilm(18),
          valueText: catLabel,
          children: [
            { id: 'category:any', label: 'Любая', type: 'radio', checked: appliedFilter.selected_category_id == null },
            ...CATEGORIES.map((c) => ({
              id: `category:${c.id}`,
              label: c.label,
              type: 'radio' as const,
              checked: appliedFilter.selected_category_id === c.id,
            })),
          ],
        },
        {
          id: 'status',
          label: 'Статус',
          icon: iconFlag(18),
          valueText: statusLabel,
          children: [
            { id: 'status:any', label: 'Любой', type: 'radio', checked: appliedFilter.selected_status_id == null },
            ...STATUSES.map((s) => ({
              id: `status:${s.id}`,
              label: s.label,
              type: 'radio' as const,
              checked: appliedFilter.selected_status_id === s.id,
            })),
          ],
        },
        {
          id: 'year',
          label: 'Год',
          icon: iconCalendar(18),
          valueText: activeYearLabel,
          children: yearOptions.map((opt) => ({
            id: `year:${opt.value}`,
            label: opt.label,
            type: 'radio' as const,
            checked: activeYearKey === opt.value,
          })),
        },
        {
          id: 'season',
          label: 'Сезон',
          icon: iconSun(18),
          valueText: seasonLabel,
          children: [
            { id: 'season:any', label: 'Любой сезон', type: 'radio', checked: appliedFilter.selected_season == null },
            ...SEASONS.map((s) => ({
              id: `season:${s.id}`,
              label: s.label,
              type: 'radio' as const,
              checked: appliedFilter.selected_season === s.id,
            })),
          ],
        },
        {
          id: 'genre',
          label: 'Жанры',
          icon: iconTags(18),
          valueText: genresLabel,
          children: [
            {
              id: 'genre:any',
              label: 'Сбросить жанры',
              type: 'radio',
              checked: appliedFilter.selected_genres.length === 0,
            },
            ...sortedGenres.map((g) => ({
              id: `genre:${g}`,
              label: g.charAt(0).toUpperCase() + g.slice(1),
              type: 'toggle' as const,
              checked: appliedFilter.selected_genres.includes(g),
            })),
          ],
        },
        {
          id: 'country',
          label: 'Страна',
          icon: iconGlobe(18),
          valueText: countryLabel,
          children: [
            { id: 'country:any', label: 'Любая', type: 'radio', checked: !appliedFilter.selected_country.trim() },
            ...COUNTRIES.map((c) => ({
              id: `country:${c}`,
              label: c,
              type: 'radio' as const,
              checked: appliedFilter.selected_country === c,
            })),
          ],
        },
        {
          id: 'age',
          label: 'Возраст',
          icon: shellIconShield(18),
          valueText: ageLabel,
          children: [
            { id: 'age:any', label: 'Любой', type: 'radio', checked: appliedFilter.selected_age_ratings.length === 0 },
            ...AGE_RATINGS.map((a) => ({
              id: `age:${a.id}`,
              label: a.label,
              type: 'toggle' as const,
              checked: appliedFilter.selected_age_ratings.includes(String(a.id)),
            })),
          ],
        },
      ];

      if (query) {
        menu.push({
          id: 'by',
          label: 'Поле поиска',
          icon: shellIconSearch(17),
          valueText: byLabel || 'Название',
          dividerBefore: true,
          children: RELEASE_SEARCH_BY_OPTIONS.map((opt) => ({
            id: `by:${opt.value}`,
            label: opt.label,
            type: 'radio' as const,
            checked: Number(opt.value) === searchBy,
          })),
        });
      }

      if (filtering || showByFilter) {
        menu.push({
          id: 'reset',
          label: 'Сбросить фильтры',
          icon: iconRotateCcw(18),
          dividerBefore: true,
        });
      }
      return menu;
    }
    return [];
  });

  function handleDockMenuSelect(id: string) {
    if (id === 'reset') {
      resetAllFilters();
      return;
    }
    const colon = id.indexOf(':');
    if (colon < 0) return;
    const kind = id.slice(0, colon);
    const val = id.slice(colon + 1);
    if (kind === 'sort') {
      patchSearchFilter({ selected_sort: Number(val) || 0 });
    } else if (kind === 'category') {
      patchSearchFilter({ selected_category_id: val === 'any' ? null : Number(val) });
    } else if (kind === 'status') {
      patchSearchFilter({ selected_status_id: val === 'any' ? null : Number(val) });
    } else if (kind === 'year') {
      patchSearchFilter(yearRangeFromKey(val));
    } else if (kind === 'season') {
      patchSearchFilter({ selected_season: val === 'any' ? null : Number(val) });
    } else if (kind === 'genre') {
      if (val === 'any') {
        patchSearchFilter({ selected_genres: [] });
      } else {
        const exists = appliedFilter.selected_genres.includes(val);
        const next = exists
          ? appliedFilter.selected_genres.filter((g) => g !== val)
          : [...appliedFilter.selected_genres, val];
        patchSearchFilter({ selected_genres: next });
      }
    } else if (kind === 'country') {
      patchSearchFilter({ selected_country: val === 'any' ? '' : val });
    } else if (kind === 'age') {
      if (val === 'any') {
        patchSearchFilter({ selected_age_ratings: [] });
      } else {
        const exists = appliedFilter.selected_age_ratings.includes(val);
        const next = exists
          ? appliedFilter.selected_age_ratings.filter((a) => a !== val)
          : [...appliedFilter.selected_age_ratings, val];
        patchSearchFilter({ selected_age_ratings: next });
      }
    } else if (kind === 'by') {
      switchSearchBy(val);
    }
  }

  /** Первая страница соседних вкладок: при свайпе рядом едут уже настоящие результаты. */
  const tabPrefetch = createTabPrefetch<SearchViewState>(async (id) => {
    const tabId = id as SearchTab;
    const cached = tabCache.get(tabId);
    if (cached) return cached;
    const api = window.anixApi?.search;
    if (!api) throw new Error('API поиска недоступно');
    const seed: SearchViewState = { page: 1, hasMore: true, loadState: 'ready', releases: [], collections: [], profiles: [], franchise: null };
    if (tabId === 'releases') {
      const [data, catalog] = await Promise.all([
        api.releases(query, 0, searchBy),
        searchCatalog(query, { by: searchBy }).then((res) => res?.hits ?? []).catch(() => [] as CatalogHit[]),
      ]);
      const content = extractContent(data);
      const found = content.map((row) => mapReleaseRawToCard(row as Record<string, unknown>));
      const shown = new Set(found.map((r) => r.id));
      const fresh = catalog.map((h) => h.card).filter((card) => !shown.has(card.id));
      seed.releases = found.length ? [...fresh.filter((card) => card.hiddenInAnixart), ...found] : fresh;
      if (searchBy === 0) seed.franchise = mapFranchise(data, content);
      seed.hasMore = content.length > 0;
      seed.loadState = seed.releases.length || seed.franchise ? 'ready' : 'empty';
    } else if (tabId === 'collections') {
      const content = extractContent(await api.collections(query, 0));
      seed.collections = content.map((row) => mapCollectionCard(row as Record<string, unknown>)).filter((card) => card.id > 0);
      seed.hasMore = content.length > 0;
      seed.loadState = seed.collections.length ? 'ready' : 'empty';
    } else {
      const data = await api.profiles(query, 0);
      const content = extractContent(data);
      seed.profiles = content
        .map((row) => mapProfile(row as Record<string, unknown>, data))
        .filter((p): p is ProfileHit => !!p);
      seed.hasMore = content.length > 0;
      seed.loadState = seed.profiles.length ? 'ready' : 'empty';
    }
    if (seed.loadState === 'ready' && !tabCache.has(tabId)) tabCache.set(tabId, seed);
    return seed;
  });
  const peekTabs = $derived(tabNeighbors(SEARCH_TABS.map((t) => t.id), activeTab));

  $effect(() => {
    if (!isMobileMode() || !query || loadState === 'loading') return;
    const { prev, next } = peekTabs;
    untrack(() => {
      if (prev) tabPrefetch.ensure(prev);
      if (next) tabPrefetch.ensure(next);
    });
  });

  let tabSwipe = $state<TabSwipeState>(null);

  function swipeToTab(dir: 1 | -1): boolean {
    const nextTab = SEARCH_TABS[SEARCH_TABS.findIndex((t) => t.id === activeTab) + dir];
    if (!nextTab) return false;
    switchTab(nextTab.id);
    return true;
  }

  function switchTab(id: string) {
    if (id === activeTab) return;
    replacePath(buildSearchRoute(query, id as SearchTab, id === 'releases' ? searchBy : 0));
    showTab(id as SearchTab);
  }

  // Назад/вперёд или внешний переход на другую вкладку того же запроса
  $effect(() => {
    const next = tab;
    untrack(() => showTab(next));
  });

  // Обновление запроса или поля поиска без перемонтирования страницы
  $effect(() => {
    const key = `${query}|${searchBy}`;
    if (!mounted) return;
    if (key === lastLoadedQueryKey) return;
    lastLoadedQueryKey = key;
    if (!dockSearchOpen && searchInput.trim() !== query) searchInput = q;
    untrack(() => reloadForQueryChange());
  });

  function switchSearchBy(value: string) {
    const by = Number(value) || 0;
    if (by === searchBy) return;
    replacePath(buildSearchRoute(query, 'releases', by));
  }

  function handleSearchKeydown(e: KeyboardEvent) {
    if (!desktopLayout || e.defaultPrevented) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'KeyF' || e.code === 'KeyK')) {
      e.preventDefault();
      dockMenuKind = null;
      dockSearchOpen = true;
    }
  }

  onMount(() => {
    mounted = true;
    lastLoadedQueryKey = `${query}|${searchBy}`;
    const win = window as unknown as { __anixOpenSearchDock?: boolean };
    if (desktopLayout && win.__anixOpenSearchDock) {
      delete win.__anixOpenSearchDock;
      dockSearchOpen = true;
    }
    unregisterScrollKey = registerActiveScrollKey(viewKey);
    window.addEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.addEventListener('keydown', handleSearchKeydown);

    const cached = activeTab === 'releases' && filtering ? undefined : getViewState<SearchViewState>(viewKey());
    if (cached?.data && cached.data.loadState === 'ready') {
      applySnapshot(cached.data);
      if (cached.scrollTop > 0) beginScrollRestore();
      requestAnimationFrame(() => {
        attachScroll();
        void restoreScrollTop(cached.scrollTop, { maxWaitMs: 5000 });
      });
      return;
    }

    requestAnimationFrame(attachScroll);
    if (query) void loadPage();
    else loadState = 'empty';
  });

  $effect(() => {
    if (!desktopLayout) {
      titlebarPageDock.set(null);
      return;
    }
    const qVal = query;
    const inputVal = searchInput;
    const ghostVal = dockSearchFocused ? ghostSuggestion : '';
    const ghostTagVal = dockSearchFocused && ghostVal ? ghostTag : '';
    const curTab = activeTab;
    const searchOpen = dockSearchOpen;
    const menuKind = dockMenuKind;
    const sortDirty = curTab === 'releases' && appliedFilter.selected_sort !== 0;
    const filterCount = curTab === 'releases' ? nonSortFilterCount : 0;
    const sortLbl = activeSortLabel;
    const placeholder = SEARCH_PLACEHOLDERS[curTab] ?? 'Поиск…';

    titlebarSearchFilterAction.set(null);

    const shortQuery = qVal.length > 22 ? `${qVal.slice(0, 22)}…` : qVal;
    const actions: TitleBarPageDockAction[] = [
      {
        id: 'search-trigger',
        label: qVal ? `Запрос: «${qVal}» (нажмите для изменения)` : placeholder,
        icon: shellIconSearch(15),
        text: qVal ? shortQuery : undefined,
        position: 'left',
        active: !!qVal,
        onClick: () => {
          dockMenuKind = null;
          dockSearchOpen = true;
        },
      },
    ];

    if (curTab === 'releases') {
      actions.push({
        id: 'search-sort',
        label: `Сортировка: ${sortLbl}`,
        icon: iconArrowUpDown(15),
        position: 'right',
        active: menuKind === 'sort' || sortDirty,
        accentDot: sortDirty,
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'sort',
        keepInSearch: true,
        onClick: (e, el) => openDockMenu('sort', e, el),
      });
      actions.push({
        id: 'search-filters',
        label: filterCount > 0 ? `Фильтры (${filterCount})` : 'Фильтры',
        icon: shellIconSliders(16),
        position: 'right',
        active: menuKind === 'filters' || filterCount > 0,
        badge: filterCount > 0 ? filterCount : undefined,
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'filters',
        keepInSearch: true,
        onClick: (e, el) => openDockMenu('filters', e, el),
      });
    }

    titlebarPageDock.set({
      pageTitle: qVal || 'Поиск',
      hideCompactSearch: true,
      search: {
        open: searchOpen,
        value: inputVal,
        placeholder,
        ghostText: ghostVal,
        ghostTag: ghostTagVal,
        onOpenChange: (open) => {
          dockSearchOpen = open;
          if (!open) {
            if (searchInput.trim()) saveToHistory(searchInput.trim());
            dockSearchFocused = false;
          }
        },
        onInput: onDockSearchInput,
        onClear: clearDockSearch,
        onFocusChange: (focused) => {
          if (!focused && dockSearchFocused && searchInput.trim()) {
            saveToHistory(searchInput.trim());
          }
          dockSearchFocused = focused;
        },
        onKeydown: handleDockSearchKeydown,
      },
      tabs: SEARCH_TABS.map((t) => ({ id: t.id, label: t.label })),
      activeTabId: curTab,
      onSelectTab: (id) => {
        dockMenuKind = null;
        switchTab(id);
      },
      actions,
    });
  });

  onDestroy(() => {
    if (searchInputTimer) {
      clearTimeout(searchInputTimer);
      searchInputTimer = null;
    }
    if (desktopLayout) {
      titlebarPageDock.set(null);
      titlebarSearchFilterAction.set(null);
    }
    window.removeEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.removeEventListener('keydown', handleSearchKeydown);
    unregisterScrollKey?.();
    if (query && loadState === 'ready') saveViewStateData(viewKey(), snapshot());
    detachScroll();
    requestSeq += 1;
  });
</script>

{#snippet releaseActions()}
  <div class="search-v2__actions">
    {#if showByFilter}
      <button
        type="button"
        class="search-v2__filter"
        aria-label="Сбросить поиск по полю"
        onclick={() => switchSearchBy('0')}
      >
        по полю «{byLabel.toLowerCase()}»
        <span aria-hidden="true">{@html iconX(12)}</span>
      </button>
    {/if}
  </div>
{/snippet}

<div class="view view-search-v2 discover-page" bind:this={wrapEl}>
  {#if isMobileMode()}
    {#if query}
      <UiV2Tabs
        class="uiv2-tabs--static search-v2__tabs"
        tabs={SEARCH_TABS}
        activeId={activeTab} swipe={tabSwipe}
        onChange={switchTab}
      />
      {#if showByFilter}{@render releaseActions()}{/if}
    {/if}
  {:else if activeTab === 'releases' && (showByFilter || (filtering && filterSummary))}
    <div class="popular-active-filters" role="region" aria-label="Активные фильтры поиска">
      {#if showByFilter}
        <button
          type="button"
          class="popular-active-filters__chip"
          aria-label="Сбросить поиск по полю"
          onclick={() => switchSearchBy('0')}
        >
          <span>по полю «{byLabel.toLowerCase()}»</span>
          <span class="popular-active-filters__x" aria-hidden="true">{@html iconX(12)}</span>
        </button>
      {/if}
      {#if filtering && filterSummary}
        <button
          type="button"
          class="popular-active-filters__chip"
          onclick={resetAllFilters}
        >
          <span>{filterSummary}</span>
          <span class="popular-active-filters__x" aria-hidden="true">{@html iconX(12)}</span>
        </button>
      {/if}
    </div>
  {/if}

  {#if query && activeTab === 'releases' && isMobileMode()}
    <div class="search-filter-spacing">
      <ReleaseFilterPanel title="Фильтры" presentation="inline" gridLayout initial={appliedFilter} onApply={applySearchFilter} />
    </div>
  {/if}

  {#if query}
    <div use:swipeTabs={{ onSwipe: swipeToTab, enabled: isMobileMode(), activeId: activeTab, onSwipeProgress: (dir, progress, ms) => (tabSwipe = dir ? { dir, progress, ms } : null) }}>
      {@render searchResults()}
      {#if peekTabs.prev}<TabPeek dir={-1}>{@render searchPeek(peekTabs.prev as SearchTab)}</TabPeek>{/if}
      {#if peekTabs.next}<TabPeek dir={1}>{@render searchPeek(peekTabs.next as SearchTab)}</TabPeek>{/if}
    </div>
  {:else if activeTab === 'releases'}
    <FilteredReleases embedded externalFilter={appliedFilter} />
  {:else if activeTab === 'collections'}
    <div class="search-state-stage">
      <div class="search-state-card">
        <span class="search-state-card__icon" aria-hidden="true">{@html iconLayoutGrid(22)}</span>
        <p class="search-state-card__title">Поиск коллекций</p>
        <p class="search-state-card__text">Найдите подборки по названию, жанру или теме</p>
        {#if desktopLayout}
          <button
            type="button"
            class="search-state-card__cta"
            onclick={() => { dockSearchOpen = true; }}
          >
            <span class="search-state-card__cta-ic" aria-hidden="true">{@html shellIconSearch(14)}</span>
            <span>Найти коллекцию</span>
          </button>
        {/if}
        {#if recentQueries.length > 0}
          <div class="search-state-card__recent" aria-label="Недавние запросы">
            {#each recentQueries as term (term)}
              <button
                type="button"
                class="search-state-card__pill"
                onclick={() => {
                  searchInput = term;
                  replacePath(buildSearchRoute(term, 'collections', 0));
                }}
              >{term}</button>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  {:else}
    <div class="search-state-stage">
      <div class="search-state-card">
        <span class="search-state-card__icon" aria-hidden="true">{@html iconUsers(22)}</span>
        <p class="search-state-card__title">Поиск пользователей</p>
        <p class="search-state-card__text">Введите никнейм, чтобы найти профиль</p>
        {#if desktopLayout}
          <button
            type="button"
            class="search-state-card__cta"
            onclick={() => { dockSearchOpen = true; }}
          >
            <span class="search-state-card__cta-ic" aria-hidden="true">{@html shellIconSearch(14)}</span>
            <span>Найти пользователя</span>
          </button>
        {/if}
        {#if recentQueries.length > 0}
          <div class="search-state-card__recent" aria-label="Недавние запросы">
            {#each recentQueries as term (term)}
              <button
                type="button"
                class="search-state-card__pill"
                onclick={() => {
                  searchInput = term;
                  replacePath(buildSearchRoute(term, 'profiles', 0));
                }}
              >{term}</button>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

{#snippet searchResults()}
  {#if query}
    {#if loadState === 'loading'}
      {#if activeTab === 'collections'}
        <div class="collections-feed" aria-busy="true" use:segmentedGrid={{ active: true, centerFew: false }}>
          <UiV2CollectionCardSkeleton count={6} />
        </div>
      {:else if activeTab === 'profiles'}
        <div class="search-v2__people" aria-busy="true">
          {#each Array.from({ length: 12 }) as _, i (i)}
            <div class="search-v2__person-skeleton"></div>
          {/each}
        </div>
      {:else}
        <ReleaseCardsGridSkeleton />
      {/if}
    {:else if loadState === 'error'}
      <UiV2ContentRetryOverlay message={errorMsg} onRetry={retry} />
    {:else if loadState === 'empty'}
      <div class="search-state-stage">
        <div class="search-state-card">
          <span class="search-state-card__icon" aria-hidden="true">{@html shellIconSearch(22)}</span>
          <p class="search-state-card__title">Ничего не найдено</p>
          <p class="search-state-card__text">По запросу «{query}» здесь пусто — попробуйте другой раздел</p>
          <div class="search-state-card__actions">
            {#each SEARCH_TABS.filter((t) => t.id !== activeTab) as altTab (altTab.id)}
              <button
                type="button"
                class="search-state-card__pill"
                onclick={() => switchTab(altTab.id)}
              >{altTab.label}</button>
            {/each}
            <button
              type="button"
              class="search-state-card__pill search-state-card__pill--muted"
              onclick={clearDockSearch}
            >Сбросить</button>
          </div>
        </div>
      </div>
    {:else if activeTab === 'releases'}
      {#if franchise}
        <UiV2SearchFranchise class="search-v2__franchise" data={franchise} />
      {/if}
      {#if releases.length}
        <ReleaseCardsGrid items={releases} />
      {/if}
    {:else if activeTab === 'collections'}
      <div class="collections-feed" use:segmentedGrid>
        {#each collections as item (item.id)}
          <CollectionCard data={item} />
        {/each}
      </div>
    {:else}
      <div class="search-v2__people">
        {#each profiles as p (p.id)}
          <UiV2FeedPersonTile
            class="search-v2__person"
            title={p.login}
            avatar={p.avatar}
            showDot={p.isOnline}
            badgeUrl={p.badgeUrl}
            badgeName={p.badgeName}
            profileId={p.id}
            onclick={(e) => handleUserProfileClick(p.id, e)}
          />
        {/each}
      </div>
    {/if}

    {#if isLoading && loadState === 'ready'}
      <div class="discover-page__loading discover-page__loading--inline">Загрузка…</div>
    {/if}
  {/if}
{/snippet}

{#snippet searchPeek(id: SearchTab)}
  {@const seed = tabPrefetch.get(id)}
  {#if !seed}
    {#if id === 'collections'}
      <div class="collections-feed"><UiV2CollectionCardSkeleton count={6} /></div>
    {:else if id === 'profiles'}
      <div class="search-v2__people">
        {#each Array.from({ length: 12 }) as _, i (i)}<div class="search-v2__person-skeleton"></div>{/each}
      </div>
    {:else}
      <ReleaseCardsGridSkeleton count={6} />
    {/if}
  {:else if seed.loadState === 'empty'}
    <div class="discover-page__empty">Ничего не найдено — попробуйте другой запрос или вкладку</div>
  {:else if id === 'releases'}
    {#if seed.franchise}<UiV2SearchFranchise class="search-v2__franchise" data={seed.franchise} />{/if}
    <ReleaseCardsGrid items={seed.releases.slice(0, TAB_PEEK_ITEMS)} />
  {:else if id === 'collections'}
    <div class="collections-feed">
      {#each seed.collections.slice(0, TAB_PEEK_ITEMS) as item (item.id)}
        <CollectionCard data={item} />
      {/each}
    </div>
  {:else}
    <div class="search-v2__people">
      {#each seed.profiles as p (p.id)}
        <UiV2FeedPersonTile class="search-v2__person" title={p.login} avatar={p.avatar} showDot={p.isOnline} badgeUrl={p.badgeUrl} badgeName={p.badgeName} profileId={p.id} />
      {/each}
    </div>
  {/if}
{/snippet}

{#if desktopLayout}
  <SearchSmartDropdown
    bind:this={smartDropRef}
    open={dockSearchOpen && dockSearchFocused && dockMenuKind === null}
    query={searchInput}
    {activeTab}
    {searchBy}
    history={richHistory}
    onSelectHistory={handleSelectHistoryEntry}
    onRemoveHistory={handleRemoveHistoryEntry}
    onClearHistory={handleClearHistory}
    onSelectQuery={handleSelectSmartQuery}
    onSelectGenre={handleSelectSmartGenre}
    onSuggestionChange={(ghost, tag) => {
      ghostSuggestion = ghost;
      ghostTag = tag ?? '';
    }}
  />

  <UiV2PopupMenu
    open={dockMenuKind !== null}
    x={dockMenuX}
    y={dockMenuY}
    placement="anchor"
    dropdown
    wide={dockMenuKind === 'filters'}
    anchor={dockMenuAnchor}
    title={dockMenuKind === 'sort' ? 'Сортировка' : 'Фильтры'}
    items={dockMenuItems}
    onClose={() => { dockMenuKind = null; }}
    onSelect={handleDockMenuSelect}
  />
{/if}
