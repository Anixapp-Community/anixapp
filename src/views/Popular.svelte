<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { prepareTabFade, swipeTabs, type TabSwipeState } from '../actions/swipeTabs';
  import { isMobileMode } from '../platform/mobile';
  import { mobileViewport } from '../stores/mobile-viewport';
  import { getCardLayout, type CardLayout } from '../prefs';
  import { titlebarPageDock, type TitleBarPageDockAction } from '../stores/titlebar-page-dock';
  import { segmentedGrid } from '../utils/segmented-grid';
  import TabPeek from '../components/TabPeek.svelte';
  import { createTabPrefetch, tabNeighbors, TAB_PEEK_ITEMS } from '../utils/tab-prefetch.svelte';
  import UiTabs from '../components/uikit-v3/UiTabs.svelte';
  import PopularFiltersButton, { type PopularFilterRow } from '../components/PopularFilters.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../components/uikit-v3/UiPopupMenu.svelte';
  import UiButton from '../components/uikit-v3/UiButton.svelte';
  import ReleaseCard from '../components/anime/ReleaseCard.svelte';
  import ReleaseCardsGridSkeleton from '../components/ReleaseCardsGridSkeleton.svelte';
  import DiscoverHero from '../components/DiscoverHero.svelte';
  import {
    iconArrowUpDown,
    iconCalendar,
    iconFlag,
    iconFlame,
    iconRotateCcw,
    iconSun,
    iconTags,
    iconX,
  } from '../components/uikit-v3/icons';
  import { shellIconSliders } from '../components/uikit-v3/icons';
  import { browseCatalog } from '../services/catalog-search';
  import UiRetryOverlay from '../components/uikit-v3/UiRetryOverlay.svelte';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { mapCardData } from './Release/_utils';
  import type { ReleaseCardData } from '../types/release';
  import { toIpcArgs } from '../utils/ipc-args';
  import { DEFAULT_POPULAR_TAB } from '../data/popularTabs';
  import {
    DEFAULT_POPULAR_FILTERS,
    countPopularFilters,
    POPULAR_GENRE_OPTIONS,
    POPULAR_SEASON_OPTIONS,
    POPULAR_SOURCE_TABS,
    POPULAR_STATUS_OPTIONS,
    describePopularFilters,
    effectivePopularFilters,
    isAnixappOnlyTab,
    isDefaultPopularFilters,
    loadPopularFilters,
    popularBrowseParams,
    popularFilterArgs,
    popularSortOptions,
    popularFiltersKey,
    popularTabStatus,
    popularViewTabs,
    popularYearOptions,
    savePopularFilters,
    withSource,
    type PopularFilters,
    type PopularSource,
    type PopularViewTab,
  } from '../data/popularFilters';
  import {
    buildViewStateKey,
    getViewState,
    saveViewStateWithScroll,
    restoreScrollTop,
    resetScrollTop,
    registerActiveScrollKey,
    flushActiveViewState,
    saveViewStateData,
    beginScrollRestore,
    type ViewStateEntry,
  } from '../stores/view-state';

  interface PopularViewState {
    activeTab: PopularViewTab;
    items: ReleaseCardData[];
    page: number;
    hasMore: boolean;
    loadState: 'loading' | 'error' | 'empty' | 'ready';
    errorMsg: string;
  }

  type DockMenuKind = 'source' | 'sort' | 'filters';

  const desktopLayout = !isMobileMode();

  const POPULAR_VIEW_KEY = (tab: PopularViewTab = activeTab, f: PopularFilters = effectivePopularFilters(filters)) =>
    buildViewStateKey('/overview/popular', { ptab: tab, pf: popularFiltersKey(f) });

  function findBestPopularCache(): ViewStateEntry<PopularViewState> | null {
    let best: ViewStateEntry<PopularViewState> | null = null;
    for (const tab of popularViewTabs(filters.source)) {
      const entry = getViewState<PopularViewState>(POPULAR_VIEW_KEY(tab.id));
      if (!entry?.data || entry.data.items.length === 0) continue;
      if (!best || entry.savedAt >= best.savedAt) best = entry;
    }
    return best;
  }

  function popularSnapshot(): PopularViewState {
    return { activeTab, items, page, hasMore, loadState, errorMsg };
  }

  function applyPopularSnapshot(s: PopularViewState) {
    items = s.items;
    page = s.page;
    hasMore = s.hasMore;
    loadState = s.loadState;
    errorMsg = s.errorMsg;
  }

  async function restorePopularScroll(scrollTop: number) {
    if (scrollTop > 0) beginScrollRestore();
    requestAnimationFrame(() => {
      attachScroll();
      void restoreScrollTop(scrollTop, { maxWaitMs: 8000 });
    });
  }

  function onBeforeNavigate() {
    if (items.length > 0) flushActiveViewState(popularSnapshot());
  }

  let activeTab = $state<PopularViewTab>(DEFAULT_POPULAR_TAB);
  let filters = $state<PopularFilters>(loadPopularFilters());
  let cardLayout = $state<CardLayout>(getCardLayout());
  let items = $state<ReleaseCardData[]>([]);
  let page = $state(0);
  let hasMore = $state(true);
  let isLoading = $state(false);
  let loadState = $state<'loading' | 'error' | 'empty' | 'ready'>('loading');
  let errorMsg = $state('');

  let dockMenuKind = $state<DockMenuKind | null>(null);
  let dockMenuAnchor = $state<HTMLButtonElement | null>(null);
  let dockMenuX = $state(0);
  let dockMenuY = $state(0);

  let wrapEl: HTMLElement | undefined = $state();
  let scrollEl: HTMLElement | null = null;
  let scrollListener: (() => void) | null = null;
  let unregisterScrollKey: (() => void) | null = null;

  const tabs = $derived(popularViewTabs(filters.source).map((t) => ({ id: t.id, label: t.label })));
  const yearOptions = popularYearOptions();
  /** Фильтры, с которыми идёт запрос (у Anixart — всегда по умолчанию). */
  const applied = $derived(effectivePopularFilters(filters));
  const filtersSummary = $derived(describePopularFilters(applied));
  const filtersDirty = $derived(!isDefaultPopularFilters(applied));
  /** Онгоинги и Завершённые задают статус сами: чип показывает его, смена уводит на «Всё». */
  const tabStatus = $derived(popularTabStatus(activeTab));
  const statusValue = $derived(tabStatus ?? filters.status);
  const sortOptions = popularSortOptions('anixapp');
  const activeSortLabel = $derived(sortOptions.find((o) => o.value === filters.sort)?.label ?? 'Популярные');

  const nonSortFilterCount = $derived.by(() => {
    if (applied.source !== 'anixapp') return 0;
    let n = 0;
    if (applied.year !== 'any') n += 1;
    if (applied.season !== 'any') n += 1;
    if (applied.genre !== 'any') n += 1;
    if (applied.status !== 'any') n += 1;
    return n;
  });

  const filterRows = $derived<PopularFilterRow[]>([
    { id: 'sort', label: 'Сортировка', options: sortOptions, value: filters.sort, onChange: (v) => patchFilters({ sort: v as PopularFilters['sort'] }) },
    { id: 'year', label: 'Год', options: yearOptions, value: filters.year, onChange: (v) => patchFilters({ year: v }) },
    { id: 'season', label: 'Сезон', options: POPULAR_SEASON_OPTIONS, value: filters.season, onChange: (v) => patchFilters({ season: v }) },
    { id: 'genre', label: 'Жанр', options: POPULAR_GENRE_OPTIONS, value: filters.genre, onChange: (v) => patchFilters({ genre: v }) },
    { id: 'status', label: 'Статус', options: POPULAR_STATUS_OPTIONS, value: statusValue, onChange: onStatusChange },
  ]);

  const activeFilterChips = $derived.by(() => {
    if (applied.source !== 'anixapp') return [];
    const chips: { id: string; label: string; onClear: () => void }[] = [];
    if (applied.sort !== 'popular') {
      chips.push({ id: 'sort', label: activeSortLabel, onClear: () => patchFilters({ sort: 'popular' }) });
    }
    if (applied.year !== 'any') {
      const lbl = yearOptions.find((o) => o.value === applied.year)?.label ?? applied.year;
      chips.push({ id: 'year', label: lbl, onClear: () => patchFilters({ year: 'any' }) });
    }
    if (applied.season !== 'any') {
      const lbl = POPULAR_SEASON_OPTIONS.find((o) => o.value === applied.season)?.label ?? applied.season;
      chips.push({ id: 'season', label: lbl, onClear: () => patchFilters({ season: 'any' }) });
    }
    if (applied.genre !== 'any') {
      const lbl = POPULAR_GENRE_OPTIONS.find((o) => o.value === applied.genre)?.label ?? applied.genre;
      chips.push({ id: 'genre', label: lbl, onClear: () => patchFilters({ genre: 'any' }) });
    }
    if (applied.status !== 'any') {
      const lbl = POPULAR_STATUS_OPTIONS.find((o) => o.value === applied.status)?.label ?? applied.status;
      chips.push({ id: 'status', label: lbl, onClear: () => patchFilters({ status: 'any' }) });
    }
    return chips;
  });

  const sourceTabs = POPULAR_SOURCE_TABS.map((t) => ({ id: t.id, label: t.label }));
  /** Страница каталога AnixApp: меньше 25 в ответе — дальше нет. */
  const BROWSE_PAGE = 25;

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

  const dockMenuItems = $derived.by((): UiPopupMenuItem[] => {
    if (dockMenuKind === 'source') {
      return [
        {
          id: 'source:anixart',
          label: 'Anixart',
          type: 'radio',
          checked: filters.source === 'anixart',
        },
        {
          id: 'source:anixapp',
          label: 'AnixApp',
          type: 'radio',
          checked: filters.source === 'anixapp',
        },
      ];
    }
    if (dockMenuKind === 'sort') {
      return sortOptions.map((opt) => ({
        id: `sort:${opt.value}`,
        label: opt.label,
        type: 'radio' as const,
        checked: opt.value === filters.sort,
      }));
    }
    if (dockMenuKind === 'filters') {
      const rowsMeta: { id: 'year' | 'season' | 'genre' | 'status'; icon: string }[] = [
        { id: 'year', icon: iconCalendar(18) },
        { id: 'season', icon: iconSun(18) },
        { id: 'genre', icon: iconTags(18) },
        { id: 'status', icon: iconFlag(18) },
      ];
      const menu: UiPopupMenuItem[] = rowsMeta.map(({ id, icon }) => {
        const row = filterRows.find((r) => r.id === id)!;
        return {
          id: row.id,
          label: row.label,
          icon,
          valueText: row.options.find((o) => o.value === row.value)?.label,
          children: row.options.map((opt) => ({
            id: `${row.id}:${opt.value}`,
            label: opt.label,
            type: 'radio' as const,
            checked: opt.value === row.value,
          })),
        };
      });
      if (nonSortFilterCount > 0 || filtersDirty) {
        menu.push({ id: 'reset', label: 'Сбросить фильтры', icon: iconRotateCcw(18), dividerBefore: true });
      }
      return menu;
    }
    return [];
  });

  function handleDockMenuSelect(id: string) {
    if (id === 'reset') {
      resetFilters();
      return;
    }
    const colon = id.indexOf(':');
    if (colon < 0) return;
    const kind = id.slice(0, colon);
    const val = id.slice(colon + 1);
    if (kind === 'source') {
      onSourceChange(val);
    } else if (kind === 'sort') {
      patchFilters({ sort: val as PopularFilters['sort'] });
    } else {
      filterRows.find((r) => r.id === kind)?.onChange(val);
    }
  }

  function handleCardLayoutChanged(e: Event) {
    const detail = (e as CustomEvent<{ layout: CardLayout }>).detail;
    cardLayout = detail?.layout ?? getCardLayout();
  }

  /** Верхний островок на ПК: источник, категории, сортировка и фильтры. */
  $effect(() => {
    if (!desktopLayout) return;
    const currentTabs = tabs;
    const currentTab = activeTab;
    const src = filters.source;
    const menuKind = dockMenuKind;
    const sortLbl = activeSortLabel;
    const sortDirty = src === 'anixapp' && filters.sort !== 'popular';
    const filterCount = nonSortFilterCount;

    const actions: TitleBarPageDockAction[] = [
      {
        id: 'source',
        label: `Источник рейтинга: ${src === 'anixapp' ? 'AnixApp' : 'Anixart'}`,
        icon: iconFlame(15),
        text: src === 'anixapp' ? 'AnixApp' : 'Anixart',
        position: 'left',
        active: menuKind === 'source',
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'source',
        onClick: (e, el) => openDockMenu('source', e, el),
      },
    ];

    if (src === 'anixapp') {
      actions.push({
        id: 'sort',
        label: `Сортировка: ${sortLbl}`,
        icon: iconArrowUpDown(15),
        position: 'right',
        active: menuKind === 'sort' || sortDirty,
        accentDot: sortDirty,
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'sort',
        onClick: (e, el) => openDockMenu('sort', e, el),
      });
      actions.push({
        id: 'filters',
        label: filterCount > 0 ? `Фильтры (${filterCount})` : 'Фильтры',
        icon: shellIconSliders(16),
        position: 'right',
        active: menuKind === 'filters' || filterCount > 0,
        badge: filterCount > 0 ? filterCount : undefined,
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'filters',
        onClick: (e, el) => openDockMenu('filters', e, el),
      });
    }

    titlebarPageDock.set({
      pageTitle: 'Популярное',
      tabs: currentTabs,
      activeTabId: currentTab,
      onSelectTab: (id) => {
        dockMenuKind = null;
        onTabChange(id);
      },
      actions,
    });
  });

  /** Фильтры, с которыми откроется вкладка: Онгоинги и Завершённые сбрасывают статус (см. onTabChange). */
  function filtersForTab(tab: PopularViewTab): PopularFilters {
    return effectivePopularFilters(popularTabStatus(tab) == null ? filters : { ...filters, status: 'any' });
  }

  /** Первая страница соседних вкладок: при свайпе рядом едет уже настоящий список. */
  const tabPrefetch = createTabPrefetch<ReleaseCardData[]>(async (id) => {
    const tab = id as PopularViewTab;
    const f = filtersForTab(tab);
    if (f.source === 'anixapp') {
      return (await browseCatalog({ ...popularBrowseParams(tab, f), offset: 0, limit: BROWSE_PAGE })).items;
    }
    const data = await window.anixApi?.release.filter(0, toIpcArgs(popularFilterArgs(tab, f)), true) as { content?: unknown[] };
    return ((data?.content ?? []) as Record<string, unknown>[]).map(mapCardData);
  });
  const peekTabs = $derived(tabNeighbors(tabs.map((t) => t.id), activeTab));

  $effect(() => {
    if (!$mobileViewport || loadState === 'loading') return;
    void popularFiltersKey(applied);
    const { prev, next } = peekTabs;
    untrack(() => {
      if (prev) tabPrefetch.ensure(prev);
      if (next) tabPrefetch.ensure(next);
    });
  });

  /** Ход свайпа содержимого — для планки и подписей вкладок */
  let tabSwipe = $state<TabSwipeState>(null);

  function swipeToTab(dir: 1 | -1): boolean {
    const nextTab = tabs[tabs.findIndex((t) => t.id === activeTab) + dir];
    if (!nextTab) return false;
    onTabChange(nextTab.id);
    return true;
  }

  /** Растёт при смене вкладки или фильтров: ответ на старый запрос отбрасываем. */
  let loadGen = 0;

  async function loadPage() {
    if (!window.anixApi || isLoading || !hasMore) return;

    const gen = loadGen;
    isLoading = true;
    const nextPage = page;
    if (nextPage === 0 && loadState !== 'error') loadState = 'loading';

    try {
      let cards: ReleaseCardData[];
      if (applied.source === 'anixapp') {
        const res = await browseCatalog({
          ...popularBrowseParams(activeTab, applied),
          offset: nextPage * BROWSE_PAGE,
          limit: BROWSE_PAGE,
        });
        if (gen !== loadGen) return;
        cards = res.items;
        if (cards.length < BROWSE_PAGE) hasMore = false;
      } else {
        const data = await window.anixApi.release.filter(
          nextPage,
          toIpcArgs(popularFilterArgs(activeTab, applied)),
          true,
        ) as { content?: unknown[] };
        if (gen !== loadGen) return;
        cards = ((data?.content ?? []) as Record<string, unknown>[]).map(mapCardData);
      }
      if (!cards.length) {
        hasMore = false;
        if (nextPage === 0) loadState = 'empty';
        return;
      }
      const seen = new Set(items.map((i) => i.id));
      items = [...items, ...cards.filter((c) => !seen.has(c.id))];
      page = nextPage + 1;
      loadState = 'ready';
      requestAnimationFrame(checkIfNeedsMore);
    } catch (err) {
      if (gen !== loadGen) return;
      if (nextPage === 0) {
        errorMsg = headlineFromLoadError(err);
        loadState = 'error';
      }
    } finally {
      if (gen === loadGen) isLoading = false;
    }
  }

  function checkIfNeedsMore() {
    if (!scrollEl || !hasMore || isLoading) return;
    const distance = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
    if (distance < 320) void loadPage();
  }

  function attachScroll() {
    const el = wrapEl?.closest('.page__scroll') as HTMLElement | null
      ?? document.getElementById('content');
    if (!el) return;
    detachScroll();
    scrollEl = el;
    scrollListener = () => checkIfNeedsMore();
    el.addEventListener('scroll', scrollListener);
  }

  function detachScroll() {
    if (scrollEl && scrollListener) scrollEl.removeEventListener('scroll', scrollListener);
    scrollEl = null;
    scrollListener = null;
  }

  function resetAndLoad() {
    loadGen += 1;
    isLoading = false;
    items = [];
    page = 0;
    hasMore = true;
    void loadPage();
  }

  /** Показать список для текущих вкладки и фильтров: из кеша или заново. */
  function showCurrent() {
    resetScrollTop();
    const prefetched = $mobileViewport ? tabPrefetch.get(activeTab) : undefined;
    if (prefetched?.length) {
      loadGen += 1;
      isLoading = false;
      items = prefetched;
      page = 1;
      hasMore = applied.source !== 'anixapp' || prefetched.length >= BROWSE_PAGE;
      loadState = 'ready';
      errorMsg = '';
      requestAnimationFrame(checkIfNeedsMore);
      return;
    }

    const cached = getViewState<PopularViewState>(POPULAR_VIEW_KEY(activeTab));
    if (cached?.data && cached.data.items.length > 0) {
      loadGen += 1;
      isLoading = false;
      applyPopularSnapshot(cached.data);
      void restorePopularScroll(0);
      return;
    }

    resetAndLoad();
  }

  function setView(tab: PopularViewTab, next: PopularFilters) {
    saveViewStateWithScroll(POPULAR_VIEW_KEY(), popularSnapshot());
    activeTab = tab;
    filters = next;
    savePopularFilters(next);
    showCurrent();
  }

  function onTabChange(id: string) {
    if (id === activeTab) return;
    const tab = id as PopularViewTab;
    setView(tab, popularTabStatus(tab) == null ? filters : { ...filters, status: 'any' });
  }

  function setFilters(next: PopularFilters) {
    if (popularFiltersKey(next) === popularFiltersKey(filters)) return;
    const sameList =
      popularFiltersKey(effectivePopularFilters(next)) === popularFiltersKey(effectivePopularFilters(filters));
    if (!sameList) prepareTabFade(1);
    saveViewStateWithScroll(POPULAR_VIEW_KEY(), popularSnapshot());
    filters = next;
    savePopularFilters(next);
    if (!sameList) {
      tabPrefetch.clear();
      showCurrent();
    }
  }

  function patchFilters(patch: Partial<PopularFilters>) {
    setFilters({ ...filters, ...patch });
  }

  function resetFilters() {
    setFilters({ ...DEFAULT_POPULAR_FILTERS, source: filters.source });
  }

  function onStatusChange(status: string) {
    if (tabStatus == null) patchFilters({ status });
    else {
      prepareTabFade(-1);
      setView('all', { ...filters, status });
    }
  }

  function onSourceChange(id: string) {
    const next = withSource(filters, id as PopularSource);
    if (next.source === 'anixart' && isAnixappOnlyTab(activeTab)) setView('all', next);
    else setFilters(next);
  }

  onMount(() => {
    unregisterScrollKey = registerActiveScrollKey(() => POPULAR_VIEW_KEY());
    window.addEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.addEventListener('anix:cardLayoutChanged', handleCardLayoutChanged);

    const cached = findBestPopularCache();
    if (cached?.data && cached.data.items.length > 0) {
      activeTab = cached.data.activeTab;
      applyPopularSnapshot(cached.data);
      void restorePopularScroll(cached.scrollTop);
      return;
    }

    requestAnimationFrame(attachScroll);
    void loadPage();
  });

  onDestroy(() => {
    if (desktopLayout) titlebarPageDock.set(null);
    window.removeEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.removeEventListener('anix:cardLayoutChanged', handleCardLayoutChanged);
    unregisterScrollKey?.();
    unregisterScrollKey = null;
    saveViewStateData(POPULAR_VIEW_KEY(), popularSnapshot());
    detachScroll();
  });
</script>

<!-- Фильтры есть только у AnixApp: кнопка всегда в разметке на мобильной версии -->
{#snippet filtersButton()}
  {@const shown = filters.source === 'anixapp'}
  <div class="popular-filters-slot" class:popular-filters-slot--hidden={!shown} inert={!shown}>
    <PopularFiltersButton rows={filterRows} count={countPopularFilters(applied)} onReset={resetFilters} />
  </div>
{/snippet}

<div class="view view-popular discover-page" bind:this={wrapEl}>
  {#if !desktopLayout}
    <DiscoverHero title="Популярное" subtitle={filtersSummary || 'Топ релизов по категориям'}>
      {#snippet actions()}
        <div role="group" aria-label="Чья статистика">
          <UiTabs
            tabs={sourceTabs}
            activeId={filters.source}
            onChange={onSourceChange}
            class="ui-tabs--static popular-source__tabs"
          />
        </div>
      {/snippet}

      <UiTabs
        {tabs}
        activeId={activeTab} swipe={tabSwipe}
        onChange={onTabChange}
        class="ui-tabs--static popular-main-tabs"
        leftActions={filtersButton}
      />
    </DiscoverHero>
  {:else if activeFilterChips.length > 0}
    <div class="popular-active-filters" role="region" aria-label="Активные фильтры">
      {#each activeFilterChips as chip (chip.id)}
        <button type="button" class="popular-active-filters__chip" onclick={chip.onClear}>
          <span>{chip.label}</span>
          <span class="popular-active-filters__x" aria-hidden="true">{@html iconX(12)}</span>
        </button>
      {/each}
      {#if activeFilterChips.length > 1}
        <button type="button" class="popular-active-filters__reset" onclick={resetFilters}>
          Сбросить всё
        </button>
      {/if}
    </div>
  {/if}

  <div use:swipeTabs={{ onSwipe: swipeToTab, enabled: $mobileViewport, activeId: `${activeTab}|${popularFiltersKey(applied)}`, onSwipeProgress: (dir, progress, ms) => (tabSwipe = dir ? { dir, progress, ms } : null) }}>
    {#if loadState === 'loading' && items.length === 0}
      <ReleaseCardsGridSkeleton count={cardLayout === 'mini' ? 18 : 6} />
    {:else if loadState === 'error'}
      <UiRetryOverlay message={errorMsg} onRetry={() => void loadPage()} />
    {:else if loadState === 'empty'}
      <div class="discover-empty">
        <span class="discover-empty__icon" aria-hidden="true">{@html iconFlame(26)}</span>
        <p class="discover-empty__title">Ничего не найдено</p>
        {#if filtersDirty}
          <UiButton label="Сбросить фильтры" size="sm" onclick={resetFilters} />
        {/if}
      </div>
    {:else}
      {@render popularList(items)}
      {#if peekTabs.prev}<TabPeek dir={-1}>{@render popularPeek(peekTabs.prev)}</TabPeek>{/if}
      {#if peekTabs.next}<TabPeek dir={1}>{@render popularPeek(peekTabs.next)}</TabPeek>{/if}
      {#if isLoading}
        <ReleaseCardsGridSkeleton count={cardLayout === 'mini' ? 6 : 2} className="popular-grid-more" />
      {/if}
    {/if}
  </div>
</div>

{#snippet popularList(list: ReleaseCardData[])}
  {#if cardLayout === 'mini'}
    <div class="release-cards-grid-root release-cards-grid" use:segmentedGrid={true}>
      {#each list as item, index (item.id)}
        <ReleaseCard
          data={item}
          variant="vertical"
          rank={index + 1}
        />
      {/each}
    </div>
  {:else}
    <div class="release-cards-grid-root release-cards-grid-root--wide">
      {#each list as item, index (item.id)}
        <ReleaseCard
          data={item}
          variant="horizontal"
          compact
          rank={index + 1}
        />
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet popularPeek(id: string)}
  {@const cards = tabPrefetch.get(id)}
  {#if cards?.length}
    {@render popularList(cards.slice(0, TAB_PEEK_ITEMS))}
  {:else if !cards}
    <ReleaseCardsGridSkeleton count={cardLayout === 'mini' ? 6 : 3} />
  {/if}
{/snippet}

{#if desktopLayout}
  <UiPopupMenu
    open={dockMenuKind !== null}
    x={dockMenuX}
    y={dockMenuY}
    placement="anchor"
    dropdown
    wide={dockMenuKind === 'filters'}
    anchor={dockMenuAnchor}
    title={dockMenuKind === 'source' ? 'Источник' : dockMenuKind === 'sort' ? 'Сортировка' : 'Фильтры'}
    items={dockMenuItems}
    onClose={() => { dockMenuKind = null; }}
    onSelect={handleDockMenuSelect}
  />
{/if}
