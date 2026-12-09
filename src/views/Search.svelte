<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import ReleaseCardsGrid from '../components/ReleaseCardsGrid.svelte';
  import CollectionCard, { type CollectionCardData } from '../components/CollectionCard.svelte';
  import UiV2SearchFranchise, { type UiV2SearchFranchiseData } from '../components/uikit-v2/UiV2SearchFranchise.svelte';
  import UiV2FeedPersonTile from '../components/uikit-v2/UiV2FeedPersonTile.svelte';
  import UiV2AnimeCardSkeleton from '../components/uikit-v2/UiV2AnimeCardSkeleton.svelte';
  import UiV2CollectionCardSkeleton from '../components/uikit-v2/UiV2CollectionCardSkeleton.svelte';
  import { segmentedGrid } from '../utils/segmented-grid';
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import UiV2Tabs from '../components/uikit-v2/UiV2Tabs.svelte';
  import ReleaseFilterPanel from '../components/ReleaseFilterPanel.svelte';
  import { DEFAULT_CUSTOM_FILTER, toFilterRequest, type CustomFilterStorage } from '../utils/homeCustomTab';
  import { describeFilter, loadSearchFilter, matchesSearchRelease, saveSearchFilter } from '../utils/searchFilter';
  import FilteredReleases from './FilteredReleases.svelte';
  import { replacePath } from '../stores/navigation';
  import { isMobileMode } from '../platform/mobile';
  import { swipeTabs, type TabSwipeState } from '../actions/swipeTabs';
  import TabPeek from '../components/TabPeek.svelte';
  import { createTabPrefetch, tabNeighbors, TAB_PEEK_ITEMS } from '../utils/tab-prefetch.svelte';
  import { iconX } from '../components/icons';
  import { shellIconSliders } from '../components/shell-icons';
  import { titlebarPageDock, titlebarSearchFilterAction, type TitleBarPageDockAction } from '../stores/titlebar-page-dock';
  import { handleUserProfileClick } from '../stores/user-profile';
  import { resolveBadgeName, resolveProfileBadgeUrl } from '../utils/badge';
  import { mapReleaseRawToCard } from '../utils/release-card';
  import { mapCollectionCard } from '../utils/collection';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { searchCatalog, type CatalogHit } from '../services/catalog-search';
  import {
    SEARCH_TABS,
    RELEASE_SEARCH_BY_OPTIONS,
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
  // Вкладка меняется без перемонтирования страницы — иначе у вкладок не играет анимация
  // svelte-ignore state_referenced_locally
  let activeTab = $state<SearchTab>(tab);

  const desktopLayout = $derived(!isMobileMode());
  let filterDrawerOpen = $state(false);
  let appliedFilter = $state(loadSearchFilter());
  const filterArgs = $derived(toFilterRequest(appliedFilter));
  const filtering = $derived(Object.keys(filterArgs).length > 1 || appliedFilter.selected_sort !== 0);
  const filterSummary = $derived(describeFilter(appliedFilter));
  const addedDates = new Map<number, number>();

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

  const byLabel = $derived(
    RELEASE_SEARCH_BY_OPTIONS.find((o) => Number(o.value) === searchBy)?.label ?? '',
  );
  const showByFilter = $derived(activeTab === 'releases' && searchBy > 0);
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

  /**
   * Гибрид: выдача Anixart как есть + сверху тайтлы, скрытые из его поиска (найдены каталогом anixback).
   * Если Anixart не нашёл ничего (опечатка, другая раскладка) — вся выдача каталога.
   */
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

  function applySearchFilter(filter: CustomFilterStorage) {
    saveSearchFilter(filter);
    appliedFilter = filter;
    tabCache.delete('releases');
    requestSeq += 1;
    isLoading = false;
    releases = [];
    franchise = null;
    addedDates.clear();
    retry();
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
        // Anixart недоступен — хотя бы то, что знает каталог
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
    if (loadState === 'ready') tabCache.set(activeTab, snapshot());
    requestSeq += 1;
    isLoading = false;
    errorMsg = '';
    activeTab = next;
    resetScrollTop();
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
    if (query) void loadPage();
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

  /** Ход свайпа содержимого — для планки и подписей вкладок */
  let tabSwipe = $state<TabSwipeState>(null);

  function swipeToTab(dir: 1 | -1): boolean {
    const nextTab = SEARCH_TABS[SEARCH_TABS.findIndex((t) => t.id === activeTab) + dir];
    if (!nextTab) return false;
    switchTab(nextTab.id);
    return true;
  }

  function switchTab(id: string) {
    if (id === activeTab) return;
    // Сначала URL (beforeNavigate сохранит текущую вкладку под её ключом), потом смена вкладки
    replacePath(buildSearchRoute(query, id as SearchTab, id === 'releases' ? searchBy : 0));
    showTab(id as SearchTab);
  }

  // Назад/вперёд или внешний переход на другую вкладку того же запроса
  $effect(() => {
    const next = tab;
    untrack(() => showTab(next));
  });

  function switchSearchBy(value: string) {
    const by = Number(value) || 0;
    if (by === searchBy) return;
    replacePath(buildSearchRoute(query, 'releases', by));
  }

  onMount(() => {
    unregisterScrollKey = registerActiveScrollKey(viewKey);
    window.addEventListener('anix:beforeNavigate', onBeforeNavigate);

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
    const curTab = activeTab;
    const isFiltering = filtering;
    const drawerOpen = filterDrawerOpen;
    if (!qVal) {
      titlebarPageDock.set(null);
      filterDrawerOpen = false;
      return;
    }
    titlebarSearchFilterAction.set(null);
    const actions: TitleBarPageDockAction[] = [];
    if (curTab === 'releases') {
      actions.push({
        id: 'search-filters',
        label: isFiltering && filterSummary ? `Фильтры · ${filterSummary}` : 'Фильтры',
        icon: shellIconSliders(15),
        position: 'right',
        active: drawerOpen,
        accentDot: isFiltering,
        onClick: () => {
          filterDrawerOpen = !filterDrawerOpen;
        },
      });
    }
    titlebarPageDock.set({
      pageTitle: qVal,
      tabs: SEARCH_TABS.map((t) => ({ id: t.id, label: t.label })),
      activeTabId: curTab,
      onSelectTab: (id) => {
        filterDrawerOpen = false;
        switchTab(id);
      },
      actions,
    });
  });

  onDestroy(() => {
    if (desktopLayout) {
      titlebarPageDock.set(null);
      titlebarSearchFilterAction.set(null);
    }
    window.removeEventListener('anix:beforeNavigate', onBeforeNavigate);
    unregisterScrollKey?.();
    if (loadState === 'ready') saveViewStateData(viewKey(), snapshot());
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
  {:else if query && (showByFilter || (activeTab === 'releases' && filtering && filterSummary))}
    <div class="search-v2__desktop-chips">
      {#if showByFilter}
        <button
          type="button"
          class="search-v2__chip"
          aria-label="Сбросить поиск по полю"
          onclick={() => switchSearchBy('0')}
        >
          <span>по полю «{byLabel.toLowerCase()}»</span>
          <span aria-hidden="true">{@html iconX(12)}</span>
        </button>
      {/if}
      {#if activeTab === 'releases' && filtering && filterSummary}
        <button
          type="button"
          class="search-v2__chip"
          onclick={() => { filterDrawerOpen = true; }}
        >
          <span class="search-v2__chip-ic" aria-hidden="true">{@html shellIconSliders(13)}</span>
          <span>{filterSummary}</span>
        </button>
        <button
          type="button"
          class="search-v2__chip search-v2__chip--muted"
          aria-label="Сбросить фильтры"
          onclick={() => applySearchFilter({ ...DEFAULT_CUSTOM_FILTER })}
        >
          {@html iconX(12)}
          <span>Сбросить</span>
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
  {:else}
    <FilteredReleases embedded />
  {/if}

  {#if desktopLayout && query && activeTab === 'releases' && filterDrawerOpen}
    <ReleaseFilterPanel
      title="Фильтры"
      presentation="sheet"
      initial={appliedFilter}
      onApply={(next) => {
        applySearchFilter(next);
        filterDrawerOpen = false;
      }}
      onClose={() => { filterDrawerOpen = false; }}
    />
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
        <div class="search-v2__skeleton-grid" aria-busy="true">
          {#each Array.from({ length: 8 }) as _, i (i)}
            <UiV2AnimeCardSkeleton />
          {/each}
        </div>
      {/if}
    {:else if loadState === 'error'}
      <UiV2ContentRetryOverlay message={errorMsg} onRetry={retry} />
    {:else if loadState === 'empty'}
      <div class="discover-page__empty">
        Ничего не найдено — попробуйте другой запрос или вкладку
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
      <div class="search-v2__skeleton-grid">
        {#each Array.from({ length: 6 }) as _, i (i)}<UiV2AnimeCardSkeleton />{/each}
      </div>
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

<style>
  .search-filter-spacing { margin-block-end: 1.25rem; }
  :global(html.mobile-mode) .search-filter-spacing {
    margin-block: 0.7rem 0.9rem;
    padding-inline: var(--m-gutter);
  }
  .search-v2__desktop-chips {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-block-end: 0.85rem;
  }
  .search-v2__chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    height: 1.9rem;
    padding: 0 0.65rem;
    border: 0;
    border-radius: 8px;
    background: var(--uiv2-surface-subtle);
    color: var(--uikit-v2-text);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 550;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }
  .search-v2__chip:hover {
    background: var(--uiv2-hover-bg);
  }
  .search-v2__chip--muted {
    color: var(--uiv2-fg-muted);
  }
  .search-v2__chip-ic {
    display: inline-flex;
    color: var(--uikit-v2-accent);
  }
  .view-search-v2 :global(.search-v2__franchise + .release-cards-grid-root) { margin-block-start: 0.85rem; }
</style>
