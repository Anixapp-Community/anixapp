<script lang="ts">
  import { openRandomRelease } from '../stores/random-release';
  import ReleaseCardsGrid from '../components/ReleaseCardsGrid.svelte';
  import ReleaseCardsGridSkeleton from '../components/ReleaseCardsGridSkeleton.svelte';
  import UiButton from '../components/uikit-v3/UiButton.svelte';
  import UiEmptyState from '../components/uikit-v3/UiEmptyState.svelte';
  import UiIcon from '../components/uikit-v3/UiIcon.svelte';
  import UiIconButton from '../components/uikit-v3/UiIconButton.svelte';
  import UiRetryOverlay from '../components/uikit-v3/UiRetryOverlay.svelte';
  import ReleaseFilterPanel from '../components/ReleaseFilterPanel.svelte';
  import {
    AGE_RATINGS,
    ALL_GENRES,
    CATEGORIES,
    COUNTRIES,
    FILTER_HINT,
    PROFILE_LIST_EXCLUSIONS,
    SEASONS,
    SORT_OPTIONS,
    STATUSES,
  } from '../data/filterOptions';
  import { popularYearOptions, yearRange } from '../data/popularFilters';
  import HomeTabRenameModal from '../components/HomeTabRenameModal.svelte';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { onMount, onDestroy, untrack } from 'svelte';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import UiTabs, { type UiTabItem as TabItem } from '../components/uikit-v3/UiTabs.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../components/uikit-v3/UiPopupMenu.svelte';
  import {
    iconArrowUpDown,
    iconBookmark,
    iconCalendar,
    iconFilm,
    iconFlag,
    iconGlobe,
    iconRotateCcw,
    iconSun,
    iconTags,
    shellIconEdit,
    shellIconShield,
    shellIconShuffle,
    shellIconSliders,
    shellNavIcon,
  } from '../components/uikit-v3/icons';
  import type { ReleaseCardData } from '../types/release';
  import { mapReleaseRawToCard } from '../utils/release-card';
  import { toIpcArgs } from '../utils/ipc-args';
  import { fetchAnnouncements, type Announcement } from '../services/announcements';
  import AnnouncementBanner from '../components/AnnouncementBanner.svelte';
  import {
    dismissBulletinItem,
    dockBulletinToSidebar,
    homeBulletin,
    refreshBulletins,
    sidebarDockedBulletin,
  } from '../stores/bulletins';
  import HomeBulletinBanner from '../components/HomeBulletinBanner.svelte';
  import HomeContinueWatching from '../components/HomeContinueWatching.svelte';
  import UpdateBottomBar from '../components/UpdateBottomBar.svelte';
  import { isTvMode } from '../platform/tv';
  import { swipeTabs, type TabSwipeState } from '../actions/swipeTabs';
  import { mobileViewport } from '../stores/mobile-viewport';
  import TabPeek from '../components/TabPeek.svelte';
  import { createTabPrefetch, tabNeighbors, TAB_PEEK_ITEMS } from '../utils/tab-prefetch.svelte';
  import { isMobileMode } from '../platform/mobile';
  import { titlebarPageDock } from '../stores/titlebar-page-dock';
  import {
    isHomeCustomTabConfigured,
    getMyTabLabel,
    loadHomeCustomTab,
    renameHomeCustomTab,
    saveHomeCustomTab,
    serializeHomeCustomTabData,
    setDefaultHomeTab,
    toFilterRequest,
    DEFAULT_CUSTOM_FILTER,
    GENRES_MODE_ALL,
    GENRES_MODE_ANY,
    GENRES_MODE_EXCLUDE,
    type CustomFilterStorage,
    type GenresMode,
    type HomeCustomTabData,
  } from '../utils/homeCustomTab';

  import {
    DEFAULT_HOME_TAB,
    getHomeTabFilterArgs,
    HOME_TAB_DEFS,
    HOME_TAB_IDS,
    resolveHomeTab,
    type HomeTabId,
  } from '../data/homeTabs';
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
    logViewStateRestore,
    logViewStateMiss,
    removeViewState,
    isViewStatePersistBlocked,
    type ViewStateEntry,
  } from '../stores/view-state';

  interface HomeViewState {
    activeTab: HomeTabId;
    items: ReleaseCardData[];
    page: number;
    hasMore: boolean;
    loadState: 'loading' | 'error' | 'empty' | 'ready' | 'unconfigured';
    errorMsg: string;
    customTabData: HomeCustomTabData;
  }

  const HOME_VIEW_KEY = (tab: HomeTabId = activeTab) => buildViewStateKey('/', { htab: tab });

  function findBestHomeCache(): ViewStateEntry<HomeViewState> | null {
    let best: ViewStateEntry<HomeViewState> | null = null;
    for (const tabId of HOME_TAB_IDS) {
      const entry = getViewState<HomeViewState>(HOME_VIEW_KEY(tabId));
      if (!entry?.data || entry.data.items.length === 0) continue;
      if (!best || entry.savedAt >= best.savedAt) best = entry;
    }
    return best;
  }

  function homeSnapshot(): HomeViewState {
    return {
      activeTab,
      items,
      page,
      hasMore,
      loadState,
      errorMsg,
      customTabData,
    };
  }

  function applyHomeSnapshot(s: HomeViewState) {
    items = s.items;
    page = s.page;
    hasMore = s.hasMore;
    loadState = s.loadState;
    errorMsg = s.errorMsg;
  }

  async function restoreHomeScroll(scrollTop: number) {
    if (scrollTop > 0) beginScrollRestore();
    requestAnimationFrame(() => {
      attachScroll();
      void restoreScrollTop(scrollTop, { maxWaitMs: 8000 });
    });
  }

  function onBeforeNavigate() {
    if (items.length > 0 || loadState === 'ready' || loadState === 'empty') {
      flushActiveViewState(homeSnapshot());
    }
  }

  let customTabData = $state<HomeCustomTabData>({ tabName: '', filter: null, activeTab: null });
  let customTabConfigured = $derived(isHomeCustomTabConfigured(customTabData));

  const homeTabs = $derived(
    HOME_TAB_DEFS.map((tab) => ({
      id: tab.id,
      label: tab.id === 'my'
        ? (customTabData.tabName.trim() || tab.label)
        : tab.label,
    })),
  );

  function resolveInitialTab(data: HomeCustomTabData): HomeTabId {
    return resolveHomeTab(data.activeTab);
  }

  let activeTab = $state<HomeTabId>(DEFAULT_HOME_TAB);
  let items = $state<ReleaseCardData[]>([]);
  let page = $state(0);
  let hasMore = $state(true);
  let isLoading = $state(false);
  let loadState = $state<'loading' | 'error' | 'empty' | 'ready' | 'unconfigured'>('loading');
  let errorMsg = $state('');
  let randomLoading = $state(false);
  let filterModalOpen = $state(false);
  let renameTabModalOpen = $state(false);
  let tabMenuOpen = $state(false);
  let tabMenuX = $state(0);
  let tabMenuY = $state(0);
  let tabMenuPlacement = $state<'point' | 'anchor'>('point');
  let tabMenuAnchor = $state<HTMLElement | null>(null);
  let tabMenuDropdown = $state(false);
  let tabMenuKind = $state<'my-tab' | 'tab-default' | 'settings' | 'my-filters' | null>(null);
  let tabMenuTabId = $state<string | null>(null);

  const yearOptions = popularYearOptions().map((option) => {
    const { start_year, end_year } = yearRange(option.value);
    return { ...option, start: start_year ?? null, end: end_year ?? null };
  });
  const sortedGenres = [...ALL_GENRES].sort((a, b) => a.localeCompare(b, 'ru'));

  const myFilter = $derived<CustomFilterStorage>(customTabData.filter ?? DEFAULT_CUSTOM_FILTER);

  const myTabActiveFilterCount = $derived.by(() => {
    const f = customTabData.filter;
    if (!f) return 0;
    let n = 0;
    if (f.selected_category_id != null) n += 1;
    if (f.selected_status_id != null) n += 1;
    if (f.selected_start_year != null || f.selected_end_year != null) n += 1;
    if (f.selected_season != null) n += 1;
    if (f.selected_genres.length > 0) n += 1;
    if (f.selected_country.trim()) n += 1;
    if (f.selected_age_ratings.length > 0) n += 1;
    if (f.selected_profile_list_exclusions.length > 0) n += 1;
    if (f.selected_sort !== 0) n += 1;
    return n;
  });

  let myFilterSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let suppressOwnCustomTabEvent = false;

  function updateCustomTab(data: HomeCustomTabData) {
    // Снимок списка и превью соседней вкладки относятся к старому фильтру.
    tabPrefetch.clear();
    removeViewState(HOME_VIEW_KEY('my'));
    customTabData = data;
  }

  async function persistCustomTab(data: HomeCustomTabData) {
    suppressOwnCustomTabEvent = true;
    try {
      await saveHomeCustomTab(data);
    } finally {
      suppressOwnCustomTabEvent = false;
    }
  }

  function patchMyTabFilter(patch: Partial<CustomFilterStorage>) {
    const base = customTabData.filter ?? { ...DEFAULT_CUSTOM_FILTER };
    const nextFilter: CustomFilterStorage = {
      ...base,
      ...patch,
      is_genres_exclude_mode_enabled:
        (patch.selected_genres_mode ?? base.selected_genres_mode) === GENRES_MODE_EXCLUDE,
    };
    const nextData = serializeHomeCustomTabData({ ...customTabData, filter: nextFilter });
    updateCustomTab(nextData);

    if (myFilterSaveTimer) clearTimeout(myFilterSaveTimer);
    myFilterSaveTimer = setTimeout(() => {
      myFilterSaveTimer = null;
      void persistCustomTab(nextData);
      if (activeTab === 'my') {
        resetList();
        loadState = 'loading';
        loadPage();
      }
    }, 200);
  }

  function resetMyTabFilter() {
    patchMyTabFilter({ ...DEFAULT_CUSTOM_FILTER });
  }

  const myTabFilterMenuItems = $derived.by((): UiPopupMenuItem[] => {
    const f = myFilter;
    const sortLabel = SORT_OPTIONS.find((s) => s.value === f.selected_sort)?.label ?? 'По дате ↓';
    const catLabel = f.selected_category_id == null
      ? 'Любая'
      : (CATEGORIES.find((c) => c.id === f.selected_category_id)?.label ?? 'Любая');
    const statusLabel = f.selected_status_id == null
      ? 'Любой'
      : (STATUSES.find((s) => s.id === f.selected_status_id)?.label ?? 'Любой');
    const activeYear = yearOptions.find((o) => o.start === f.selected_start_year && o.end === f.selected_end_year);
    const seasonLabel = f.selected_season == null
      ? 'Любой сезон'
      : (SEASONS.find((s) => s.id === f.selected_season)?.label ?? 'Любой сезон');
    const genresLabel = f.selected_genres.length === 0
      ? 'Любой жанр'
      : f.selected_genres.length === 1
        ? f.selected_genres[0].charAt(0).toUpperCase() + f.selected_genres[0].slice(1)
        : `${f.selected_genres.length} выбр.`;
    const countryLabel = f.selected_country.trim() || 'Любая';
    const ageLabel = f.selected_age_ratings.length === 0
      ? 'Любой'
      : f.selected_age_ratings
          .map((id) => AGE_RATINGS.find((a) => String(a.id) === id)?.label ?? id)
          .join(', ');
    const exclLabel = f.selected_profile_list_exclusions.length === 0
      ? 'Нет'
      : f.selected_profile_list_exclusions.length === 1
        ? (PROFILE_LIST_EXCLUSIONS.find((e) => String(e.id) === f.selected_profile_list_exclusions[0])?.label ?? '1')
        : `${f.selected_profile_list_exclusions.length} выбр.`;

    const menu: UiPopupMenuItem[] = [
      {
        id: 'mf:sort',
        label: 'Сортировка',
        icon: iconArrowUpDown(18),
        valueText: sortLabel,
        children: SORT_OPTIONS.map((opt) => ({
          id: `mf-sort:${opt.value}`,
          label: opt.label,
          type: 'radio' as const,
          checked: f.selected_sort === opt.value,
          keepOpen: true,
        })),
      },
      {
        id: 'mf:category',
        label: 'Категория',
        icon: iconFilm(18),
        valueText: catLabel,
        children: [
          { id: 'mf-category:any', label: 'Любая', type: 'radio', checked: f.selected_category_id == null, keepOpen: true },
          ...CATEGORIES.map((c) => ({
            id: `mf-category:${c.id}`,
            label: c.label,
            type: 'radio' as const,
            checked: f.selected_category_id === c.id,
            keepOpen: true,
          })),
        ],
      },
      {
        id: 'mf:status',
        label: 'Статус',
        icon: iconFlag(18),
        valueText: statusLabel,
        children: [
          { id: 'mf-status:any', label: 'Любой', type: 'radio', checked: f.selected_status_id == null, keepOpen: true },
          ...STATUSES.map((s) => ({
            id: `mf-status:${s.id}`,
            label: s.label,
            type: 'radio' as const,
            checked: f.selected_status_id === s.id,
            keepOpen: true,
          })),
        ],
      },
      {
        id: 'mf:year',
        label: 'Год',
        icon: iconCalendar(18),
        valueText: activeYear?.label ?? 'Любой год',
        children: yearOptions.map((opt) => ({
          id: `mf-year:${opt.value}`,
          label: opt.label,
          type: 'radio' as const,
          checked: (activeYear?.value ?? 'any') === opt.value,
          keepOpen: true,
        })),
      },
      {
        id: 'mf:season',
        label: 'Сезон',
        icon: iconSun(18),
        valueText: seasonLabel,
        children: [
          { id: 'mf-season:any', label: 'Любой сезон', type: 'radio', checked: f.selected_season == null, keepOpen: true },
          ...SEASONS.map((s) => ({
            id: `mf-season:${s.id}`,
            label: s.label,
            type: 'radio' as const,
            checked: f.selected_season === s.id,
            keepOpen: true,
          })),
        ],
      },
      {
        id: 'mf:genre',
        label: 'Жанры',
        icon: iconTags(18),
        valueText: genresLabel,
        children: [
          {
            id: 'mf-genre:any',
            label: 'Сбросить жанры',
            type: 'radio',
            checked: f.selected_genres.length === 0,
            keepOpen: true,
          },
          {
            id: `mf-gmode:${GENRES_MODE_ALL}`,
            label: 'Режим: все выбранные',
            type: 'radio',
            checked: f.selected_genres_mode === GENRES_MODE_ALL,
            dividerBefore: true,
            keepOpen: true,
          },
          {
            id: `mf-gmode:${GENRES_MODE_ANY}`,
            label: 'Режим: хотя бы один',
            type: 'radio',
            checked: f.selected_genres_mode === GENRES_MODE_ANY,
            keepOpen: true,
          },
          {
            id: `mf-gmode:${GENRES_MODE_EXCLUDE}`,
            label: 'Режим: исключить',
            type: 'radio',
            checked: f.selected_genres_mode === GENRES_MODE_EXCLUDE,
            keepOpen: true,
          },
          ...sortedGenres.map((g, idx) => ({
            id: `mf-genre:${g}`,
            label: g.charAt(0).toUpperCase() + g.slice(1),
            type: 'toggle' as const,
            checked: f.selected_genres.includes(g),
            dividerBefore: idx === 0,
            keepOpen: true,
          })),
        ],
      },
      {
        id: 'mf:country',
        label: 'Страна',
        icon: iconGlobe(18),
        valueText: countryLabel,
        children: [
          { id: 'mf-country:any', label: 'Любая', type: 'radio', checked: !f.selected_country.trim(), keepOpen: true },
          ...COUNTRIES.map((c) => ({
            id: `mf-country:${c}`,
            label: c,
            type: 'radio' as const,
            checked: f.selected_country === c,
            keepOpen: true,
          })),
        ],
      },
      {
        id: 'mf:age',
        label: 'Возраст',
        icon: shellIconShield(18),
        valueText: ageLabel,
        children: [
          { id: 'mf-age:any', label: 'Любой', type: 'radio', checked: f.selected_age_ratings.length === 0, keepOpen: true },
          ...AGE_RATINGS.map((a) => ({
            id: `mf-age:${a.id}`,
            label: a.label,
            type: 'toggle' as const,
            checked: f.selected_age_ratings.includes(String(a.id)),
            keepOpen: true,
          })),
        ],
      },
      {
        id: 'mf:excl',
        label: 'Исключить списки',
        icon: iconBookmark(18),
        valueText: exclLabel,
        children: [
          { id: 'mf-excl:any', label: 'Не исключать', type: 'radio', checked: f.selected_profile_list_exclusions.length === 0, keepOpen: true },
          ...PROFILE_LIST_EXCLUSIONS.map((e) => ({
            id: `mf-excl:${e.id}`,
            label: e.label,
            type: 'toggle' as const,
            checked: f.selected_profile_list_exclusions.includes(String(e.id)),
            keepOpen: true,
          })),
        ],
      },
    ];

    if (myTabActiveFilterCount > 0) {
      menu.push({
        id: 'mf-reset',
        label: 'Сбросить фильтры',
        icon: iconRotateCcw(18),
        dividerBefore: true,
        keepOpen: true,
      });
    }
    menu.push({
      id: 'mf-rename',
      label: 'Переименовать вкладку',
      icon: shellIconEdit(17),
      dividerBefore: myTabActiveFilterCount === 0,
    });
    return menu;
  });

  const tabMenuItems = $derived.by((): UiPopupMenuItem[] => {
    const currentDefaultTab = resolveHomeTab(customTabData.activeTab ?? activeTab);

    switch (tabMenuKind) {
      case 'my-tab':
        return [
          { id: 'rename', label: 'Переименовать', icon: shellIconEdit(17) },
          {
            id: 'configure',
            label: 'Настроить вкладку',
            icon: shellIconSliders(17),
            children: !isMobileMode() ? myTabFilterMenuItems : undefined,
          },
          { id: 'set-default', label: 'Назначить по умолчанию', icon: shellNavIcon('home', false, 17) },
        ];
      case 'tab-default':
        return [{ id: 'set-default', label: 'Назначить по умолчанию', icon: shellNavIcon('home', false, 17) }];
      case 'settings':
        return [
          {
            id: 'default-tab',
            label: 'Вкладка по умолчанию',
            icon: shellNavIcon('home', false, 17),
            children: HOME_TAB_DEFS.map((tab) => ({
              id: `home-default-${tab.id}`,
              label: tab.id === 'my' ? getMyTabLabel(customTabData) : tab.label,
              type: 'radio' as const,
              checked: currentDefaultTab === tab.id,
              keepOpen: true,
            })),
          },
          {
            id: 'configure-my',
            label: 'Настроить мою вкладку',
            icon: shellIconSliders(17),
            children: !isMobileMode() ? myTabFilterMenuItems : undefined,
          },
        ];
      case 'my-filters':
        return myTabFilterMenuItems;
      default:
        return [];
    }
  });

  function openTabMenu(opts: {
    x: number;
    y: number;
    kind: NonNullable<typeof tabMenuKind>;
    tabId?: string;
    placement?: 'point' | 'anchor';
    anchor?: HTMLElement | null;
    dropdown?: boolean;
  }) {
    tabMenuX = opts.x;
    tabMenuY = opts.y;
    tabMenuKind = opts.kind;
    tabMenuTabId = opts.tabId ?? null;
    tabMenuPlacement = opts.placement ?? 'point';
    tabMenuAnchor = opts.anchor ?? null;
    tabMenuDropdown = opts.dropdown ?? false;
    tabMenuOpen = true;
  }

  function closeTabMenu() {
    tabMenuOpen = false;
    tabMenuKind = null;
    tabMenuTabId = null;
    tabMenuAnchor = null;
    tabMenuDropdown = false;
  }

  function handleMyFilterAction(id: string) {
    if (id === 'mf-reset') {
      resetMyTabFilter();
      return true;
    }
    if (id === 'mf-rename') {
      closeTabMenu();
      openRenameTabModal();
      return true;
    }
    const colon = id.indexOf(':');
    if (colon < 0) return false;
    const kind = id.slice(0, colon);
    const val = id.slice(colon + 1);
    const f = myFilter;
    if (kind === 'mf-sort') {
      patchMyTabFilter({ selected_sort: Number(val) || 0 });
    } else if (kind === 'mf-category') {
      patchMyTabFilter({ selected_category_id: val === 'any' ? null : Number(val) });
    } else if (kind === 'mf-status') {
      patchMyTabFilter({ selected_status_id: val === 'any' ? null : Number(val) });
    } else if (kind === 'mf-year') {
      const option = yearOptions.find((o) => o.value === val);
      if (option) patchMyTabFilter({ selected_start_year: option.start, selected_end_year: option.end });
    } else if (kind === 'mf-season') {
      patchMyTabFilter({ selected_season: val === 'any' ? null : Number(val) });
    } else if (kind === 'mf-gmode') {
      patchMyTabFilter({ selected_genres_mode: Number(val) as GenresMode });
    } else if (kind === 'mf-genre') {
      if (val === 'any') {
        patchMyTabFilter({ selected_genres: [] });
      } else {
        const exists = f.selected_genres.includes(val);
        patchMyTabFilter({
          selected_genres: exists
            ? f.selected_genres.filter((g) => g !== val)
            : [...f.selected_genres, val],
        });
      }
    } else if (kind === 'mf-country') {
      patchMyTabFilter({ selected_country: val === 'any' ? '' : val });
    } else if (kind === 'mf-age') {
      if (val === 'any') {
        patchMyTabFilter({ selected_age_ratings: [] });
      } else {
        const exists = f.selected_age_ratings.includes(val);
        patchMyTabFilter({
          selected_age_ratings: exists
            ? f.selected_age_ratings.filter((a) => a !== val)
            : [...f.selected_age_ratings, val],
        });
      }
    } else if (kind === 'mf-excl') {
      if (val === 'any') {
        patchMyTabFilter({ selected_profile_list_exclusions: [] });
      } else {
        const exists = f.selected_profile_list_exclusions.includes(val);
        patchMyTabFilter({
          selected_profile_list_exclusions: exists
            ? f.selected_profile_list_exclusions.filter((x) => x !== val)
            : [...f.selected_profile_list_exclusions, val],
        });
      }
    } else {
      return false;
    }
    return true;
  }

  function handleTabMenuSelect(id: string) {
    if (id.startsWith('home-default-')) return;
    if (id.startsWith('mf-') || id.startsWith('mf:')) {
      handleMyFilterAction(id);
      return;
    }

    if (tabMenuKind === 'my-tab') {
      if (id === 'rename') openRenameTabModal();
      else if (id === 'configure') openFilterModal();
      else if (id === 'set-default') void applyDefaultHomeTab('my');
    } else if (tabMenuKind === 'tab-default' && tabMenuTabId) {
      if (id === 'set-default') void applyDefaultHomeTab(tabMenuTabId);
    } else if (tabMenuKind === 'settings') {
      if (id === 'configure-my') openFilterModal();
    }
    closeTabMenu();
  }

  function handleTabMenuCheckedChange(id: string, checked: boolean) {
    if (id.startsWith('mf-') || id.startsWith('mf:')) {
      handleMyFilterAction(id);
      return;
    }
    if (!checked || !id.startsWith('home-default-')) return;
    void applyDefaultHomeTab(id.slice('home-default-'.length));
  }

  async function applyDefaultHomeTab(tabId: string) {
    await setDefaultHomeTab(tabId);
    customTabData = { ...customTabData, activeTab: tabId };
  }

  let unregisterScrollKey: (() => void) | null = null;

  let scrollEl: HTMLElement | null = null;
  let scrollListener: (() => void) | null = null;
  let wrapEl: HTMLElement | undefined = $state();
  let announcements = $state<Announcement[]>([]);
  let lastBulletinAuth: boolean | null = null;

  const isMyTab = $derived(activeTab === 'my');
  const showMyTabEmpty = $derived(isMyTab && !customTabConfigured);

  function getFilterArgs(tab: HomeTabId): Record<string, unknown> {
    if (tab === 'my' && customTabData.filter) return toFilterRequest(customTabData.filter);
    return getHomeTabFilterArgs(tab);
  }

  // A slow request for the previous tab must not block or overwrite the new one.
  let listGeneration = 0;
  function invalidateListRequest() {
    listGeneration++;
    isLoading = false;
  }

  async function loadPage() {
    if (!window.anixApi || isLoading || !hasMore) return;
    if (activeTab === 'my' && !customTabConfigured) {
      loadState = 'unconfigured';
      return;
    }

    isLoading = true;
    const generation = listGeneration;
    const nextPage = page;
    if (nextPage === 0 && loadState !== 'error') loadState = 'loading';

    try {
      const requestedTab = activeTab;
      const data = await window.anixApi.release.filter(nextPage, toIpcArgs(getFilterArgs(activeTab)), true) as any;
      // Пока шёл запрос, перелистнули на другую вкладку
      if (generation !== listGeneration || requestedTab !== activeTab) return;
      const content = (data?.content ?? []) as Record<string, unknown>[];
      if (!content.length) {
        hasMore = false;
        if (nextPage === 0) loadState = 'empty';
        return;
      }
      items = [...items, ...content.map((raw) => mapReleaseRawToCard(raw))];
      page = nextPage + 1;
      loadState = 'ready';
      requestAnimationFrame(checkIfNeedsMore);
    } catch (err) {
      if (generation !== listGeneration) return;
      if (nextPage === 0) {
        errorMsg = headlineFromLoadError(err);
        loadState = 'error';
      }
    } finally {
      if (generation === listGeneration) isLoading = false;
    }
  }

  function checkIfNeedsMore() {
    if (!scrollEl || !hasMore || isLoading) return;
    const distance = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
    if (distance < 300) loadPage();
  }

  function attachScroll() {
    const el = wrapEl?.closest('.page__scroll') as HTMLElement | null
      ?? document.getElementById('content');
    if (!el || el === scrollEl) return;
    detachScroll();
    scrollEl = el;
    scrollListener = () => {
      if (!hasMore || isLoading) return;
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distance < 300) loadPage();
    };
    el.addEventListener('scroll', scrollListener);
  }

  function detachScroll() {
    if (scrollEl && scrollListener) {
      scrollEl.removeEventListener('scroll', scrollListener);
    }
    scrollEl = null;
    scrollListener = null;
  }

  function resetList() {
    invalidateListRequest();
    page = 0;
    hasMore = true;
    items = [];
  }

  /** Первая страница соседних вкладок: при свайпе рядом едет уже настоящий список. */
  const tabPrefetch = createTabPrefetch<ReleaseCardData[]>(async (id) => {
    if (id === 'my' && (!customTabConfigured || !$isAuthenticated)) return [];
    const data = await window.anixApi?.release.filter(0, toIpcArgs(getFilterArgs(id as HomeTabId)), true) as { content?: Record<string, unknown>[] };
    return (data?.content ?? []).map((raw) => mapReleaseRawToCard(raw));
  });
  const tvMode = isTvMode();
  let isCompactViewport = $state(
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false,
  );
  $effect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const sync = () => {
      isCompactViewport = mq.matches;
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  });
  const hideBulletinClose = $derived(tvMode || isCompactViewport || isMobileMode());
  const activeBulletin = $derived($homeBulletin ?? (hideBulletinClose ? $sidebarDockedBulletin : null));
  const showHomeContinueWatching = $derived(tvMode || isCompactViewport || isMobileMode());

  const peekTabs = $derived(tabNeighbors(homeTabs.map((t) => t.id), activeTab));

  $effect(() => {
    if (loadState === 'loading') return;
    if (tvMode) {
      // Only warm one public tab after navigation settles. Never prefetch user filters.
      const id = peekTabs.next;
      if (!id || id === 'my' || loadState !== 'ready') return;
      const timer = window.setTimeout(() => {
        if (!getViewState<HomeViewState>(HOME_VIEW_KEY(id as HomeTabId))?.data?.items.length) tabPrefetch.ensure(id);
      }, 700);
      return () => window.clearTimeout(timer);
    }
    if (!$mobileViewport) return;
    const { prev, next } = peekTabs;
    untrack(() => {
      if (prev) tabPrefetch.ensure(prev);
      if (next) tabPrefetch.ensure(next);
    });
  });

  /** Ход свайпа содержимого — для планки и подписей вкладок */
  let tabSwipe = $state<TabSwipeState>(null);

  /** Свайп по списку (телефон): соседняя вкладка; «Моя вкладка» без входа пропускается как обычно. */
  function swipeToTab(dir: 1 | -1): boolean {
    const i = homeTabs.findIndex((t) => t.id === activeTab);
    const next = homeTabs[i + dir];
    if (!next) return false;
    setActiveTab(next.id as HomeTabId);
    return activeTab === next.id;
  }

  function setActiveTab(tabId: HomeTabId) {
    if (tabId === activeTab) return;
    if (tabId === 'my' && !requireAuth()) return;
    if (activeTab !== 'my' || !myFilterSaveTimer) {
      saveViewStateWithScroll(HOME_VIEW_KEY(activeTab), homeSnapshot());
    }
    invalidateListRequest();
    activeTab = tabId;
    // Другая вкладка всегда открывается с начала страницы
    resetScrollTop();

    const prefetched = $mobileViewport ? tabPrefetch.get(tabId) : undefined;
    if (prefetched?.length) {
      isLoading = false;
      items = prefetched;
      page = 1;
      hasMore = true;
      loadState = 'ready';
      requestAnimationFrame(checkIfNeedsMore);
      return;
    }

    const cached = getViewState<HomeViewState>(HOME_VIEW_KEY(tabId));
    if (cached?.data && cached.data.items.length > 0) {
      applyHomeSnapshot(cached.data);
      void restoreHomeScroll(0);
      return;
    }

    const warm = tvMode && tabId !== 'my' ? tabPrefetch.takeFresh(tabId) : undefined;
    if (warm?.length) {
      items = warm;
      page = 1;
      hasMore = true;
      loadState = 'ready';
      requestAnimationFrame(checkIfNeedsMore);
      return;
    }
    resetList();
    if (tabId === 'my' && !customTabConfigured) {
      loadState = 'unconfigured';
      return;
    }
    loadState = 'loading';
    loadPage();
  }

  function openFilterModal(e?: MouseEvent) {
    if (!requireAuth()) return;
    if (!isMobileMode()) {
      const target = (e?.currentTarget as HTMLElement | null) ?? null;
      const rect = target?.getBoundingClientRect();
      openTabMenu({
        x: rect ? rect.left : Math.round(window.innerWidth / 2 - 140),
        y: rect ? rect.bottom + 8 : 64,
        kind: 'my-filters',
        placement: rect ? 'anchor' : 'point',
        anchor: target,
        dropdown: !!rect,
      });
      return;
    }
    filterModalOpen = true;
  }

  function openRenameTabModal() {
    if (!requireAuth()) return;
    renameTabModalOpen = true;
  }

  function handleTabsSettingsClick(e: MouseEvent, anchorEl?: HTMLButtonElement) {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth()) return;
    const btn = anchorEl ?? e.currentTarget;
    if (!(btn instanceof HTMLButtonElement)) return;
    const rect = btn.getBoundingClientRect();
    openTabMenu({
      x: rect.left,
      y: rect.bottom,
      kind: 'settings',
      placement: 'anchor',
      anchor: btn,
      dropdown: true,
    });
  }

  function handleTabContextMenu(tab: TabItem, e: MouseEvent) {
    if (tab.id === 'my') {
      if (!requireAuth()) return;
      openTabMenu({
        x: e.clientX,
        y: e.clientY,
        kind: 'my-tab',
      });
      return;
    }

    openTabMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'tab-default',
      tabId: tab.id,
    });
  }

  async function onRenameTabSave(name: string) {
    if (!name) return;
    await renameHomeCustomTab(name);
    renameTabModalOpen = false;
  }

  async function onFilterSave(data: HomeCustomTabData) {
    const saved = serializeHomeCustomTabData(data);
    await persistCustomTab(saved);
    updateCustomTab(saved);
    filterModalOpen = false;
    if (activeTab === 'my') {
      resetList();
      loadState = 'loading';
      loadPage();
    }
  }

  async function onCustomTabChanged() {
    if (suppressOwnCustomTabEvent) return;
    updateCustomTab(await loadHomeCustomTab());
    if (activeTab === 'my') {
      resetList();
      if (!isHomeCustomTabConfigured(customTabData)) {
        loadState = 'unconfigured';
      } else {
        loadState = 'loading';
        loadPage();
      }
    }
  }

  async function loadAnnouncements() {
    const list = await fetchAnnouncements();
    announcements = list;
  }

  async function loadBulletins(force = false) {
    await refreshBulletins({
      force,
      authKey: $isAuthenticated ? 'auth' : 'guest',
    });
  }

  async function handleRandom() {
    if (!window.anixApi || randomLoading) return;
    randomLoading = true;
    try {
      await openRandomRelease(async () => {
        const data = await window.anixApi!.release.random(true) as any;
        return (data?.release as { id?: number } | undefined)?.id;
      });
    } catch { /* ignore */ }
    finally {
      randomLoading = false;
    }
  }

  function forceRefreshHome() {
    tabPrefetch.clear();
    for (const tabId of HOME_TAB_IDS) {
      removeViewState(HOME_VIEW_KEY(tabId));
    }
    resetList();
    errorMsg = '';
    void loadAnnouncements();
    void loadBulletins(true);
    if (activeTab === 'my' && !isHomeCustomTabConfigured(customTabData)) {
      loadState = 'unconfigured';
      return;
    }
    loadState = 'loading';
    void loadPage();
  }

  function onLayoutChanged() {
    items = [...items];
  }

  function onHomeCustomTabChangedEvent() {
    void onCustomTabChanged();
  }

  onMount(() => {
    window.addEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.addEventListener('anix:cardLayoutChanged', onLayoutChanged);
    window.addEventListener('anix:homeCustomTabChanged', onHomeCustomTabChangedEvent);
    window.addEventListener('anix:refresh-page', forceRefreshHome);
    void loadAnnouncements();

    // Soft refresh remount: не поднимать stale snapshot из кэша.
    const cached = isViewStatePersistBlocked() ? null : findBestHomeCache();
    if (cached?.data && cached.data.items.length > 0) {
      activeTab = cached.data.activeTab;
      customTabData = cached.data.customTabData;
      applyHomeSnapshot(cached.data);
      unregisterScrollKey = registerActiveScrollKey(() => HOME_VIEW_KEY());
      logViewStateRestore(HOME_VIEW_KEY(cached.data.activeTab), cached.scrollTop, cached.data);
      void restoreHomeScroll(cached.scrollTop);
      void loadHomeCustomTab().then((data) => {
        customTabData = data;
      });
      return;
    }

    unregisterScrollKey = registerActiveScrollKey(() => HOME_VIEW_KEY());

    void (async () => {
      customTabData = await loadHomeCustomTab();
      activeTab = resolveInitialTab(customTabData);
      logViewStateMiss(HOME_VIEW_KEY(activeTab), 'no-cached-items');
      requestAnimationFrame(attachScroll);
      if (activeTab === 'my' && !isHomeCustomTabConfigured(customTabData)) {
        loadState = 'unconfigured';
      } else {
        loadPage();
      }
    })();
  });

  $effect(() => {
    const authed = $isAuthenticated;
    const authChanged = lastBulletinAuth !== null && lastBulletinAuth !== authed;
    lastBulletinAuth = authed;
    untrack(() => {
      void loadBulletins(authChanged);
    });
  });

  // Верхняя капсула главной страницы на ПК: название страницы + вкладки + настройки вкладок и случайный релиз
  $effect(() => {
    if (isMobileMode()) return;
    const tabs = homeTabs;
    const current = activeTab;
    const loadingRand = randomLoading;
    titlebarPageDock.set({
      pageTitle: 'Главная',
      tabs: tabs.map((t) => ({ id: t.id, label: t.label })),
      activeTabId: current,
      onSelectTab: (id) => setActiveTab(id as HomeTabId),
      onTabContextMenu: (id, e) => {
        const found = tabs.find((t) => t.id === id);
        if (found) handleTabContextMenu(found, e);
      },
      actions: [
        {
          id: 'tabs-settings',
          label: 'Настройки вкладок',
          icon: shellIconSliders(16),
          position: 'left',
          onClick: (e, el) => handleTabsSettingsClick(e, el),
        },
        {
          id: 'random',
          label: 'Случайный релиз',
          icon: shellIconShuffle(16),
          position: 'right',
          disabled: loadingRand,
          onClick: () => void handleRandom(),
        },
      ],
    });
  });

  onDestroy(() => {
    if (myFilterSaveTimer) clearTimeout(myFilterSaveTimer);
    titlebarPageDock.set(null);
    window.removeEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.removeEventListener('anix:refresh-page', forceRefreshHome);
    unregisterScrollKey?.();
    unregisterScrollKey = null;
    saveViewStateData(HOME_VIEW_KEY(activeTab), homeSnapshot());
    detachScroll();
    window.removeEventListener('anix:cardLayoutChanged', onLayoutChanged);
    window.removeEventListener('anix:homeCustomTabChanged', onHomeCustomTabChangedEvent);
  });
</script>

<div class="view view-home" bind:this={wrapEl}>
  {#if tvMode}
    <UpdateBottomBar tvHome />
  {/if}
  {#if announcements.length > 0}
    <div class="ann-list">
      {#each announcements as ann (ann.id)}
        <AnnouncementBanner announcement={ann} />
      {/each}
    </div>
  {/if}
  {#if isMobileMode()}
    <UiTabs
      tabs={homeTabs}
      activeId={activeTab} swipe={tabSwipe}
      onChange={(id) => setActiveTab(id as HomeTabId)}
      onTabContextMenu={handleTabContextMenu}
      class="bookmarks__tabs releases-type"
    >
      {#snippet leftActions()}
        <UiIconButton
          class="ui-tabs__tool-btn bookmarks__tabs-settings"
          title="Настройки вкладок"
          label="Настройки вкладок"
          ariaHaspopup="menu"
          ariaExpanded={tabMenuOpen && tabMenuKind === 'settings'}
          onclick={handleTabsSettingsClick}
        >
          <UiIcon name="sliders-horizontal" size={18} />
        </UiIconButton>
      {/snippet}
      {#snippet rightActions()}
        <div class="bookmarks-toolbar">
          <UiIconButton
            class="ui-tabs__tool-btn"
            title="Случайный релиз"
            label="Случайный релиз"
            disabled={randomLoading}
            onclick={handleRandom}
          >
            <UiIcon name="shuffle" size={18} />
          </UiIconButton>
        </div>
      {/snippet}
    </UiTabs>
  {/if}

  {#if activeBulletin}
    <div class="home-bulletins">
      <HomeBulletinBanner
        bulletin={activeBulletin}
        variant="home"
        canDock={!hideBulletinClose}
        allowDismiss={!hideBulletinClose}
        onDock={dockBulletinToSidebar}
        onDismiss={dismissBulletinItem}
      />
    </div>
  {/if}

  {#if showHomeContinueWatching}
    <HomeContinueWatching />
  {/if}

  <div class="home-content" use:swipeTabs={{
    onSwipe: swipeToTab,
    enabled: $mobileViewport,
    activeId: activeTab,
    onSwipeProgress: (dir, progress, ms) => (tabSwipe = dir ? { dir, progress, ms } : null),
  }}>
    <div class="home-list">
      {#if loadState === 'unconfigured' || showMyTabEmpty}
        {@render myTabEmpty()}
      {:else if loadState === 'loading'}
        <div class="bookmarks__grid">
          <ReleaseCardsGridSkeleton />
        </div>
      {:else if loadState === 'error'}
        <UiRetryOverlay message={errorMsg} onRetry={() => void loadPage()} />
      {:else if loadState === 'empty'}
        <UiEmptyState class="home-list__empty" title="Здесь пока ничего нет." />
      {:else}
        <div class="bookmarks__grid">
          <ReleaseCardsGrid items={items} />
        </div>
      {/if}
    </div>
    {#if peekTabs.prev}<TabPeek dir={-1}>{@render homePeek(peekTabs.prev)}</TabPeek>{/if}
    {#if peekTabs.next}<TabPeek dir={1}>{@render homePeek(peekTabs.next)}</TabPeek>{/if}
  </div>
</div>

{#snippet myTabEmpty()}
  <div class="home-my-tab-empty">
    <div class="home-my-tab-empty__icon" aria-hidden="true">👋</div>
    <h2 class="home-my-tab-empty__title">Это ваша вкладка</h2>
    <p class="home-my-tab-empty__text">
      Настройте её под себя и укажите, что хотели бы здесь видеть
    </p>
    <UiButton label="Настроить" class="home-my-tab-empty__btn" onclick={openFilterModal} />
  </div>
{/snippet}

{#snippet homePeek(id: string)}
  {@const cards = tabPrefetch.get(id)}
  {#if id === 'my' && (!customTabConfigured || !$isAuthenticated)}
    {@render myTabEmpty()}
  {:else if cards?.length}
    <div class="bookmarks__grid"><ReleaseCardsGrid items={cards.slice(0, TAB_PEEK_ITEMS)} /></div>
  {:else if !cards}
    <div class="bookmarks__grid"><ReleaseCardsGridSkeleton /></div>
  {:else}
    <UiEmptyState class="home-list__empty" title="Здесь пока ничего нет." />
  {/if}
{/snippet}

{#if filterModalOpen}
  <ReleaseFilterPanel
    title="Настройки вкладки"
    notice={FILTER_HINT}
    initial={customTabData.filter ?? DEFAULT_CUSTOM_FILTER}
    onApply={(filter) => void onFilterSave({ ...customTabData, filter })}
    onClose={() => { filterModalOpen = false; }}
  />
{/if}

{#if renameTabModalOpen}
  <HomeTabRenameModal
    initialName={customTabData.tabName.trim() || 'Моя вкладка'}
    onSave={onRenameTabSave}
    onClose={() => { renameTabModalOpen = false; }}
  />
{/if}

<UiPopupMenu
  open={tabMenuOpen}
  x={tabMenuX}
  y={tabMenuY}
  placement={tabMenuPlacement}
  anchor={tabMenuAnchor}
  dropdown={tabMenuDropdown}
  title={tabMenuKind === 'my-filters' ? getMyTabLabel(customTabData) : undefined}
  items={tabMenuItems}
  onClose={closeTabMenu}
  onSelect={handleTabMenuSelect}
  onCheckedChange={handleTabMenuCheckedChange}
/>
