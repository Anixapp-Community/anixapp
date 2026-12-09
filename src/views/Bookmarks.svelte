<script lang="ts">
  import ReleaseCardsGrid from '../components/ReleaseCardsGrid.svelte';
  import ReleaseCardsGridSkeleton from '../components/ReleaseCardsGridSkeleton.svelte';
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { swipeTabs, type TabSwipeState } from '../actions/swipeTabs';
  import TabPeek from '../components/TabPeek.svelte';
  import { createTabPrefetch, tabNeighbors, TAB_PEEK_ITEMS } from '../utils/tab-prefetch.svelte';
  import { isMobileMode } from '../platform/mobile';
  import UiV2CollectionCardSkeleton from '../components/uikit-v2/UiV2CollectionCardSkeleton.svelte';
  import CollectionCard from '../components/CollectionCard.svelte';
  import { segmentedGrid } from '../utils/segmented-grid';
  import { onMount, onDestroy, untrack } from 'svelte';
  import Tabs, { type TabItem } from '../components/Tabs.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../components/uikit-v2/UiV2PopupMenu.svelte';
  import UiV2Card from '../components/uikit-v2/UiV2Card.svelte';
  import UiV2Button from '../components/uikit-v2/UiV2Button.svelte';
  import { requireAuth } from '../stores/auth';
  import { handleBanCode, handleBanError } from '../stores/ban-alert';
  import { notifyVotesChanged } from '../utils/favorites-events';
  import { handleUserProfileClick } from '../stores/user-profile';
  import { getSearchParams } from '../router';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { mapCollectionCard } from '../utils/collection';
  import {
    BOOKMARK_SORT_OPTIONS,
    getBookmarksSort,
    setBookmarksSort,
    VOTE_SORT_OPTIONS,
    type BookmarkSortOption,
  } from '../constants/bookmarkSort';
  import {
    BOOKMARK_ANNOUNCE_FILTERS,
    bookmarkAnnounceFilterLabel,
    getBookmarksAnnounceFilter,
    setBookmarksAnnounceFilter,
  } from '../constants/bookmarkFilter';
  import BookmarksDesktopHead from '../components/bookmarks/BookmarksDesktopHead.svelte';
  import BookmarksDesktopTools from '../components/bookmarks/BookmarksDesktopTools.svelte';
  import BookmarksExportSheet from '../components/bookmarks/BookmarksExportSheet.svelte';
  import BookmarksImportSheet from '../components/bookmarks/BookmarksImportSheet.svelte';
  import type { ReleaseCardData } from '../types/release';
  import { mapReleaseRawToCard } from '../utils/release-card';
  import { mapHistoryRawToReleaseCard } from '../utils/historyCard';
  import {
    iconArrowLeft,
    iconArrowRight,
    iconArrowUpDown,
    iconDownload,
    iconFolder,
    iconHome,
    iconStar,
  } from '../components/icons';
  import {
    shellIconMore,
    shellIconSearch,
    shellIconShuffle,
    shellIconSliders,
  } from '../components/shell-icons';
  import { shortcutLabel } from '../utils/platform';
  import { titlebarPageDock, type TitleBarPageDockAction } from '../stores/titlebar-page-dock';
  import { openRandomRelease } from '../stores/random-release';
  import { bookmarksForeign, bookmarksSearchLabel, bookmarksSearchQuery, closeBookmarksSearch } from '../stores/mobile-bookmarks-search';
  import {
    getDefaultBookmarksTab,
    resolveBookmarksTab,
    setDefaultBookmarksTab,
    type BookmarksTabId,
  } from '../prefs';
  import type { CollectionCardData } from '../components/CollectionCard.svelte';
  import {
    getViewState,
    saveViewStateWithScroll,
    restoreScrollTop,
    resetScrollTop,
    invalidateViewStatePrefix,
    registerActiveScrollKey,
    flushActiveViewState,
    saveViewStateData,
    beginScrollRestore,
    isViewStatePersistBlocked,
    type ViewStateEntry,
  } from '../stores/view-state';

  type TabId = BookmarksTabId;

  interface Props {
    /** Чужой профиль — списки/оценки этого пользователя */
    id?: number;
    /** Стартовая вкладка (например votes с /profile/:id/votes) */
    initialTab?: TabId;
    /** Только оценки + статусы (страница /profile/lists) */
    listsOnly?: boolean;
  }

  let { id: routeProfileId, initialTab, listsOnly = false }: Props = $props();

  function readUserFromRoute(route?: string): number | undefined {
    const q = route
      ? (route.includes('?') ? route.slice(route.indexOf('?') + 1) : '')
      : getSearchParams().toString();
    const user = Number.parseInt(new URLSearchParams(q).get('user') || '', 10);
    return Number.isFinite(user) && user > 0 ? user : undefined;
  }

  function navigateDetailToPath(detail: unknown): string {
    if (typeof detail === 'string') return detail;
    if (detail && typeof detail === 'object' && 'to' in detail) {
      return String((detail as { to: unknown }).to ?? '');
    }
    return '';
  }

  /** Активный «чей список»: prop, ?user= или переключение по navigate */
  let listUserId = $state<number | undefined>(readUserFromRoute());
  $effect.pre(() => {
    if (typeof routeProfileId === 'number' && routeProfileId > 0) {
      listUserId = routeProfileId;
    }
  });

  interface BookmarksViewState {
    activeTab: TabId;
    items: ReleaseCardData[];
    collectionItems: CollectionCardData[];
    nextPage: number;
    hasMore: boolean;
    loadState: 'loading' | 'error' | 'empty' | 'ready';
    showEnd: boolean;
    errorMsg: string;
    selectedSort: number;
    announceFilter?: number;
    voteSort?: number;
    votesMode?: VotesMode;
    searchQuery?: string;
    totalCount: number;
    cachedProfileId: number | null;
    profileLogin: string;
    profileAvatar: string;
  }

  /** Вкладка «Оценки»: оценённые или просмотренные без оценки (как «Оцените релизы» в Anixart) */
  type VotesMode = 'voted' | 'unvoted';

  const STATUS_TO_TAB: Record<string, TabId> = {
    '1': 'watching',
    '2': 'planned',
    '3': 'completed',
    '4': 'on_hold',
    '5': 'dropped',
  };

  const SELF_TABS: { id: TabId; label: string; desc: string; type: number | null }[] = [
    { id: 'favorites',   label: 'Избранное',   desc: 'Релизы в избранном', type: null },
    { id: 'watching',    label: 'Смотрю',      desc: 'Сейчас в просмотре', type: 1 },
    { id: 'planned',     label: 'В планах',    desc: 'Запланированные релизы', type: 2 },
    { id: 'completed',   label: 'Просмотрено', desc: 'Завершённые релизы', type: 3 },
    { id: 'on_hold',     label: 'Отложено',    desc: 'Отложенные релизы', type: 4 },
    { id: 'dropped',     label: 'Брошено',     desc: 'Брошенные релизы', type: 5 },
    { id: 'collections', label: 'Коллекции',   desc: 'Избранные коллекции', type: null },
    { id: 'history',     label: 'История',     desc: 'Недавно просмотренные релизы', type: null },
    { id: 'votes',       label: 'Оценки',      desc: 'Релизы с вашей оценкой', type: null },
  ];

  const OTHER_TABS = SELF_TABS.filter((t) =>
    t.id === 'votes' || t.type != null,
  );

  const isOtherProfile = $derived(typeof listUserId === 'number' && listUserId > 0);
  /** Страница списков профиля: оценки + статусы (без коллекций/истории/избранного) */
  const isListsPage = $derived(listsOnly || isOtherProfile);
  const TABS = $derived(isListsPage ? OTHER_TABS : SELF_TABS);

  const BOOKMARKS_VIEW_KEY = (tab: TabId = activeTab) => {
    const base = isOtherProfile
      ? `/bookmarks?user=${listUserId}`
      : listsOnly
        ? '/profile/lists'
        : '/bookmarks';
    return `${base}|btab=${tab}`;
  };

  function findBestBookmarksCache(): ViewStateEntry<BookmarksViewState> | null {
    let best: ViewStateEntry<BookmarksViewState> | null = null;
    for (const tab of TABS) {
      const entry = getViewState<BookmarksViewState>(BOOKMARKS_VIEW_KEY(tab.id));
      if (!entry?.data || !hasBookmarkItems(entry.data) || !snapshotMatchesCurrentSort(entry.data, true)) continue;
      if (!best || entry.savedAt >= best.savedAt) best = entry;
    }
    return best;
  }

  function bookmarksSnapshot(): BookmarksViewState {
    return {
      activeTab,
      items,
      collectionItems,
      nextPage,
      hasMore,
      loadState,
      showEnd,
      errorMsg,
      selectedSort,
      announceFilter,
      voteSort,
      votesMode,
      searchQuery,
      totalCount,
      cachedProfileId,
      profileLogin,
      profileAvatar,
    };
  }

  function tabUsesSort(tabId: TabId): boolean {
    return tabId === 'favorites'
      || tabId === 'watching'
      || tabId === 'planned'
      || tabId === 'completed'
      || tabId === 'on_hold'
      || tabId === 'dropped';
  }

  function snapshotMatchesCurrentSort(s: BookmarksViewState, fromMount = false): boolean {
    if (s.activeTab === 'votes') {
      if (fromMount) return true;
      return (s.voteSort ?? 1) === voteSort && (s.votesMode ?? 'voted') === votesMode;
    }
    if (!tabUsesSort(s.activeTab)) return true;
    return s.selectedSort === getBookmarksSort()
      && (s.announceFilter ?? 0) === getBookmarksAnnounceFilter();
  }

  function applyBookmarksSnapshot(s: BookmarksViewState) {
    activeTab = s.activeTab;
    items = s.items;
    collectionItems = s.collectionItems;
    nextPage = s.nextPage;
    hasMore = s.hasMore;
    loadState = s.loadState;
    showEnd = s.showEnd;
    errorMsg = s.errorMsg;
    selectedSort = tabUsesSort(s.activeTab) ? getBookmarksSort() : s.selectedSort;
    announceFilter = getBookmarksAnnounceFilter();
    if (typeof s.voteSort === 'number') voteSort = s.voteSort;
    if (s.votesMode === 'voted' || s.votesMode === 'unvoted') votesMode = s.votesMode;
    searchQuery = s.searchQuery ?? '';
    searchInput = s.searchQuery ?? '';
    totalCount = s.totalCount;
    cachedProfileId = s.cachedProfileId;
    profileLogin = s.profileLogin;
    profileAvatar = s.profileAvatar;
  }

  function hasBookmarkItems(s: BookmarksViewState): boolean {
    // Снимок посреди загрузки восстановится как вечный скелетон — не берём его.
    return s.loadState === 'ready' && (s.items.length > 0 || s.collectionItems.length > 0);
  }

  function restoreBookmarksScroll(scrollTop: number) {
    if (scrollTop > 0) beginScrollRestore();
    requestAnimationFrame(() => {
      attachScroll();
      void restoreScrollTop(scrollTop, { maxWaitMs: 8000 });
    });
  }

  function onBeforeNavigate() {
    if (items.length > 0 || collectionItems.length > 0) {
      flushActiveViewState(bookmarksSnapshot());
    }
  }

  function mapReleaseToCardData(raw: Record<string, unknown>): ReleaseCardData {
    const releaseRaw =
      raw.release && typeof raw.release === 'object'
        ? (raw.release as Record<string, unknown>)
        : raw;
    const voteRaw =
      typeof raw.my_vote === 'number'
        ? raw.my_vote
        : typeof raw.vote === 'number'
          ? raw.vote
          : typeof releaseRaw.my_vote === 'number'
            ? releaseRaw.my_vote
            : undefined;
    const myVote = typeof voteRaw === 'number' && voteRaw > 0 ? voteRaw : undefined;
    const votedAtRaw =
      typeof raw.voted_at === 'number'
        ? raw.voted_at
        : typeof releaseRaw.voted_at === 'number'
          ? releaseRaw.voted_at
          : undefined;
    const votedAt = typeof votedAtRaw === 'number' && votedAtRaw > 0 ? votedAtRaw : undefined;
    return {
      ...mapReleaseRawToCard(releaseRaw),
      myVote,
      votedAt,
    };
  }

  function mapHistoryToReleaseCard(raw: Record<string, unknown>): ReleaseCardData {
    return mapHistoryRawToReleaseCard(raw);
  }

  function extractTotalCount(data: Record<string, unknown> | null | undefined, fallback: number): number {
    if (typeof data?.total_count === 'number') return data.total_count;
    if (typeof data?.total === 'number') return data.total as number;
    return fallback;
  }

  function releaseRawHaystack(raw: Record<string, unknown>): string {
    const release =
      raw.release && typeof raw.release === 'object'
        ? (raw.release as Record<string, unknown>)
        : raw;
    const lastEp = raw.last_view_episode as Record<string, unknown> | undefined;
    const lastSource = lastEp?.source as Record<string, unknown> | undefined;
    const lastType = lastSource?.type as { name?: string } | undefined;
    return [
      release.title_ru,
      release.title_original,
      release.title_alt,
      release.title,
      release.titleRu,
      release.titleEn,
      raw.title,
      raw.name,
      lastType?.name,
      lastSource?.name,
    ]
      .filter((v) => typeof v === 'string' && v.trim())
      .join(' ')
      .toLowerCase();
  }

  function matchesSearchQuery(raw: Record<string, unknown>, q: string): boolean {
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    return releaseRawHaystack(raw).includes(needle);
  }

  type FetchPageResult = {
    content: Record<string, unknown>[];
    total: number;
    /** Все совпадения уже собраны — больше страниц нет */
    exhaustive?: boolean;
  };

  /** Обход всех страниц источника и фильтр по query (поиск по всему списку). */
  async function scanAllPagesForQuery(
    q: string,
    fetchSourcePage: (page: number) => Promise<{ content: Record<string, unknown>[]; total: number }>,
    pageSizeHint = 20,
  ): Promise<FetchPageResult> {
    const matches: Record<string, unknown>[] = [];
    const needle = q.trim().toLowerCase();
    let sourceTotal = 0;
    const maxPages = 300;

    for (let page = 0; page < maxPages; page++) {
      const { content, total } = await fetchSourcePage(page);
      if (total > 0) sourceTotal = total;
      if (!content.length) break;
      for (const raw of content) {
        if (matchesSearchQuery(raw, needle)) matches.push(raw);
      }
      if (content.length < pageSizeHint) break;
      if (sourceTotal > 0 && (page + 1) * pageSizeHint >= sourceTotal) break;
    }

    return { content: matches, total: matches.length, exhaustive: true };
  }

  let activeTab = $state<TabId>('collections');
  let items = $state<ReleaseCardData[]>([]);
  let collectionItems = $state<CollectionCardData[]>([]);
  let nextPage = $state(0);
  let hasMore = $state(true);
  let isLoadingMore = $state(false);
  /** Растёт при каждом loadTab: ответы старых запросов (другой вкладки) отбрасываются. */
  let loadGen = 0;
  let loadState = $state<'loading' | 'error' | 'empty' | 'ready'>('loading');
  let showEnd = $state(false);
  let errorMsg = $state('');
  let cachedProfileId = $state<number | null>(null);
  let totalCount = $state(0);
  let selectedSort = $state(getBookmarksSort());
  /** sort для оценок: 1 последние, 2 старые, 3–7 — только 5…1 звёзд */
  let voteSort = $state(1);
  let votesMode = $state<VotesMode>('voted');
  let voteBusyIds = $state<ReadonlySet<number>>(new Set());
  /** filter_announce: 0 все, 1 только анонсы, 2 без анонсов (статусные списки и избранное) */
  let announceFilter = $state(getBookmarksAnnounceFilter());
  let exportOpen = $state(false);
  let importOpen = $state(false);
  const desktopLayout = !isMobileMode();
  let randomLoading = $state(false);
  let wrapEl: HTMLElement | undefined = $state();
  let unregisterScrollKey: (() => void) | null = null;
  let defaultBookmarksTab = $state(getDefaultBookmarksTab());
  let tabMenuOpen = $state(false);
  let tabMenuX = $state(0);
  let tabMenuY = $state(0);
  let tabMenuPlacement = $state<'point' | 'anchor'>('point');
  let tabMenuKind = $state<'context' | null>(null);
  let tabMenuTabId = $state<TabId | null>(null);
  let profileLogin = $state('');
  let profileAvatar = $state('');
  let searchInput = $state('');
  let searchQuery = $state('');
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let dockSearchOpen = $state(false);
  type DockMenuKind = 'sort' | 'filter' | 'more';
  let dockMenuKind = $state<DockMenuKind | null>(null);
  let dockMenuAnchor = $state<HTMLElement | null>(null);
  let dockMenuX = $state(0);
  let dockMenuY = $state(0);
  let badgeReadyTab = $state<TabId | null>(null);
  let badgeRevealTimer: ReturnType<typeof setTimeout> | null = null;
  let lastBadgeTab: TabId | null = null;

  function scheduleBadgeReveal(tabId: TabId, delayMs = 230) {
    if (badgeRevealTimer) {
      clearTimeout(badgeRevealTimer);
      badgeRevealTimer = null;
    }
    badgeReadyTab = null;
    badgeRevealTimer = setTimeout(() => {
      badgeRevealTimer = null;
      if (activeTab === tabId) badgeReadyTab = tabId;
    }, delayMs);
  }

  $effect(() => {
    const current = activeTab;
    if (current === lastBadgeTab) return;
    const isInitial = lastBadgeTab === null;
    lastBadgeTab = current;
    if (!desktopLayout) return;
    scheduleBadgeReveal(current, isInitial ? 140 : 240);
  });

  const SORT_SHORT: Record<number, string> = {
    1: 'новые',
    2: 'старые',
    3: 'новые',
    4: 'старые',
    5: 'А–Я',
    6: 'Я–А',
    7: 'высокий',
    8: 'низкий',
  };

  const dockSortOptions = $derived<readonly BookmarkSortOption[]>(
    isVotesTab ? VOTE_SORT_OPTIONS : BOOKMARK_SORT_OPTIONS,
  );
  const dockSortValue = $derived(isVotesTab ? voteSort : selectedSort);
  const dockSortLabel = $derived.by(() => {
    const meta = dockSortOptions.find((o) => o.value === dockSortValue) ?? dockSortOptions[0];
    return isVotesTab ? meta.desc : `${meta.label} · ${SORT_SHORT[meta.value] ?? ''}`;
  });

  const dockMenuItems = $derived.by((): UiV2PopupMenuItem[] => {
    if (dockMenuKind === 'sort') {
      const out: UiV2PopupMenuItem[] = [];
      let prev = '';
      for (const o of dockSortOptions) {
        if (o.label !== prev) {
          out.push({ id: `label:${o.label}`, label: o.label, type: 'label', dividerBefore: out.length > 0 });
          prev = o.label;
        }
        out.push({
          id: `sort:${o.value}`,
          label: o.desc,
          type: 'radio',
          checked: o.value === dockSortValue,
          keepOpen: false,
        });
      }
      return out;
    }

    if (dockMenuKind === 'filter') {
      return BOOKMARK_ANNOUNCE_FILTERS.map((o) => ({
        id: `filter:${o.value}`,
        label: o.label,
        type: 'radio' as const,
        checked: o.value === announceFilter,
        keepOpen: false,
      }));
    }

    if (dockMenuKind === 'more') {
      return [
        { id: 'export', label: 'Экспорт закладок', icon: iconDownload(18) },
        { id: 'import', label: 'Импорт из Shikimori', icon: iconFolder(18) },
        {
          id: 'default-tab',
          label: 'Вкладка по умолчанию',
          icon: iconHome(18),
          dividerBefore: true,
          children: SELF_TABS.map((t) => ({
            id: `default:${t.id}`,
            label: t.label,
            type: 'radio' as const,
            checked: t.id === defaultBookmarksTab,
            keepOpen: false,
          })),
        },
      ];
    }

    return [];
  });

  function openDockMenu(kind: DockMenuKind, e: MouseEvent, anchorEl: HTMLButtonElement) {
    e.preventDefault();
    e.stopPropagation();
    if (dockMenuKind === kind) {
      dockMenuKind = null;
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    dockMenuX = (rect.left + rect.right) / 2;
    dockMenuY = rect.bottom;
    dockMenuAnchor = anchorEl;
    dockMenuKind = kind;
  }

  function handleDockMenuSelect(id: string) {
    if (id.startsWith('sort:')) {
      const value = Number(id.slice('sort:'.length));
      if (isVotesTab) onVoteSortChange(value);
      else onSortChange(value);
    } else if (id.startsWith('filter:')) {
      onFilterChange(Number(id.slice('filter:'.length)));
    } else if (id === 'export') {
      exportOpen = true;
    } else if (id === 'import') {
      importOpen = true;
    } else if (id.startsWith('default:')) {
      onSetDefaultTab(id.slice('default:'.length));
    }
    dockMenuKind = null;
  }

  function onDockSearchInput(value: string) {
    searchInput = value;
    clearSearchTimer();
    searchTimer = setTimeout(() => {
      searchTimer = null;
      applySearchQuery(value, true);
    }, 320);
  }

  const searchShortcut = shortcutLabel('Ctrl+F');

  function handleBookmarksKeydown(e: KeyboardEvent) {
    if (!desktopLayout || e.defaultPrevented) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'KeyF' || e.key.toLowerCase() === 'f')) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[role="dialog"], .settings-modal')) return;
      e.preventDefault();
      dockMenuKind = null;
      dockSearchOpen = true;
    }
  }

  const tabMenuItems = $derived.by((): UiV2PopupMenuItem[] => {
    if (tabMenuKind === 'context' && tabMenuTabId) {
      return [{ id: 'set-default', label: 'Назначить по умолчанию', icon: iconHome(18) }];
    }

    return [];
  });

  function closeTabMenu() {
    tabMenuOpen = false;
    tabMenuKind = null;
    tabMenuTabId = null;
  }

  function handleTabMenuSelect(id: string) {
    if (id.startsWith('bookmark-default-')) return;

    if (id === 'set-default' && tabMenuTabId) {
      defaultBookmarksTab = setDefaultBookmarksTab(tabMenuTabId);
    }
    closeTabMenu();
  }

  function handleTabMenuCheckedChange(id: string, checked: boolean) {
    if (!checked || !id.startsWith('bookmark-default-')) return;
    defaultBookmarksTab = setDefaultBookmarksTab(id.slice('bookmark-default-'.length));
  }
  let selfProfileId = $state<number | null>(null);

  const isCollectionsTab = $derived(activeTab === 'collections');
  const isHistoryTab = $derived(activeTab === 'history');
  const isVotesTab = $derived(activeTab === 'votes');
  const isFavoritesTab = $derived(activeTab === 'favorites');
  const isReleaseListTab = $derived(!isCollectionsTab && !isHistoryTab && !isVotesTab);
  const activeTabMeta = $derived(TABS.find((t) => t.id === activeTab) ?? TABS[0]);
  const searchPlaceholderBase = $derived(`Поиск в «${activeTabMeta?.label ?? 'списке'}»`);
  /** Чужие списки: «Поиск в «Смотрю» у strannow» */
  const searchPlaceholder = $derived(isOtherProfile && profileLogin ? `${searchPlaceholderBase} у ${profileLogin}` : searchPlaceholderBase);
  const headerAvatarUrl = $derived(profileAvatar ? resolveCdnAssetUrl(profileAvatar) : '');
  const profileIdForPanel = $derived(
    isOtherProfile
      ? listUserId!
      : (cachedProfileId ?? selfProfileId ?? 0),
  );

  // Мобильная версия: поле в верхней панели (MobileLayout), здесь подпись для него и применение запроса
  $effect(() => {
    if (!desktopLayout) bookmarksSearchLabel.set(searchPlaceholder);
  });
  $effect(() => {
    bookmarksForeign.set(isOtherProfile);
    return () => bookmarksForeign.set(false);
  });
  $effect(() => {
    if (desktopLayout) return;
    const query = $bookmarksSearchQuery;
    untrack(() => {
      searchInput = query;
      applySearchQuery(query);
    });
  });

  function clearSearchTimer() {
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
  }

  function applySearchQuery(next: string, reload = true) {
    const normalized = next.trim();
    if (normalized === searchQuery) return;
    searchQuery = normalized;
    if (reload) void loadTab(activeTab, false, true);
  }

  function onSearchInput(e: Event) {
    const value = (e.currentTarget as HTMLInputElement).value;
    searchInput = value;
    clearSearchTimer();
    searchTimer = setTimeout(() => {
      searchTimer = null;
      applySearchQuery(value, true);
    }, 320);
  }

  function clearSearch() {
    clearSearchTimer();
    searchInput = '';
    if (searchQuery) {
      searchQuery = '';
      void loadTab(activeTab, false, true);
    }
  }

  let scrollEl: HTMLElement | null = null;
  let scrollListener: (() => void) | null = null;

  function getScrollEl(): HTMLElement | null {
    return (wrapEl?.closest('.page__scroll') ?? document.getElementById('content')) as HTMLElement | null;
  }

  function tryLoadMoreIfNeeded() {
    const el = getScrollEl();
    if (!el || !hasMore || isLoadingMore) return;
    requestAnimationFrame(() => {
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distance < 300 || el.scrollHeight <= el.clientHeight + 150) loadMore();
    });
  }

  function attachScroll() {
    const el = getScrollEl();
    if (!el) return;
    scrollEl = el;
    scrollListener = () => {
      if (!hasMore || isLoadingMore) return;
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distance < 300) loadMore();
    };
    el.addEventListener('scroll', scrollListener);
  }

  function detachScroll() {
    if (scrollEl && scrollListener) scrollEl.removeEventListener('scroll', scrollListener);
    scrollEl = null;
    scrollListener = null;
  }

  async function ensureProfileId(): Promise<number | null> {
    if (isOtherProfile && typeof listUserId === 'number') return listUserId;
    if (typeof cachedProfileId === 'number') return cachedProfileId;
    if (!window.anixApi) return null;
    const selfRes = await window.anixApi.profile.self() as Record<string, unknown>;
    const profile = (selfRes?.profile ?? selfRes) as Record<string, unknown>;
    const profileId = profile?.id ?? profile?.['@id'];
    if (typeof profileId === 'number') {
      cachedProfileId = profileId;
      selfProfileId = profileId;
      if (!profileLogin && typeof profile.login === 'string') profileLogin = profile.login;
      if (!profileAvatar && typeof profile.avatar === 'string') profileAvatar = profile.avatar;
    }
    return typeof profileId === 'number' ? profileId : null;
  }

  async function loadProfileHeader() {
    if (!window.anixApi) return;
    try {
      if (isOtherProfile && typeof listUserId === 'number') {
        const info = await window.anixApi.profile.info(listUserId) as {
          profile?: { id?: number; login?: string; avatar?: string };
          is_my_profile?: boolean;
        };
        const p = info?.profile;
        cachedProfileId = p?.id ?? listUserId;
        profileLogin = p?.login ?? '';
        profileAvatar = p?.avatar ?? '';
        return;
      }
      const self = await window.anixApi.profile.self() as {
        profile?: { id?: number; login?: string; avatar?: string };
      };
      const p = self?.profile;
      if (typeof p?.id === 'number') {
        cachedProfileId = p.id;
        selfProfileId = p.id;
      }
      profileLogin = p?.login ?? '';
      profileAvatar = p?.avatar ?? '';
    } catch {
      /* ignore */
    }
  }

  async function fetchPage(page: number, tabId: TabId = activeTab): Promise<FetchPageResult> {
    const listSort = tabId === activeTab ? selectedSort : getBookmarksSort();
    const listAnnounce = tabId === activeTab ? announceFilter : getBookmarksAnnounceFilter();
    if (!window.anixApi) return { content: [], total: 0, exhaustive: true };

    const q = searchQuery.trim();
    const api = window.anixApi;

    if (tabId === 'collections') {
      if (q) {
        if (page > 0) return { content: [], total: 0, exhaustive: true };
        return scanAllPagesForQuery(q, async (p) => {
          const data = await api.collection.favorites(p) as Record<string, unknown>;
          const content = (data?.content ?? []) as Record<string, unknown>[];
          return { content, total: extractTotalCount(data, content.length) };
        });
      }
      const data = await api.collection.favorites(page) as Record<string, unknown>;
      const content = (data?.content ?? []) as Record<string, unknown>[];
      return { content, total: extractTotalCount(data, content.length) };
    }

    if (tabId === 'history') {
      if (q) {
        if (page > 0) return { content: [], total: 0, exhaustive: true };
        return scanAllPagesForQuery(q, async (p) => {
          const data = await api.history.all(p) as Record<string, unknown>;
          const content = (data?.content ?? data?.releases ?? []) as Record<string, unknown>[];
          return { content, total: extractTotalCount(data, content.length) };
        });
      }
      const data = await api.history.all(page) as Record<string, unknown>;
      const content = (data?.content ?? data?.releases ?? []) as Record<string, unknown>[];
      return { content, total: extractTotalCount(data, content.length) };
    }

    if (tabId === 'votes' && votesMode === 'unvoted') {
      const fetchUnvoted = async (p: number) => {
        const data = await api.profile.getUnvotedReleases?.(p) as Record<string, unknown> | null;
        const content = (data?.content ?? []) as Record<string, unknown>[];
        return { content, total: extractTotalCount(data ?? {}, content.length) };
      };
      if (q) {
        if (page > 0) return { content: [], total: 0, exhaustive: true };
        return scanAllPagesForQuery(q, fetchUnvoted, 25);
      }
      return fetchUnvoted(page);
    }

    if (tabId === 'votes') {
      const profileId = await ensureProfileId();
      if (typeof profileId !== 'number') return { content: [], total: 0, exhaustive: true };
      if (q) {
        if (page > 0) return { content: [], total: 0, exhaustive: true };
        return scanAllPagesForQuery(
          q,
          async (p) => {
            const data = await api.profile.getVotedReleases(profileId, p, voteSort) as Record<string, unknown>;
            const content = (data?.content ?? []) as Record<string, unknown>[];
            return { content, total: extractTotalCount(data, content.length) };
          },
          25,
        );
      }
      const data = await api.profile.getVotedReleases(profileId, page, voteSort) as Record<string, unknown>;
      const content = (data?.content ?? []) as Record<string, unknown>[];
      return { content, total: extractTotalCount(data, content.length) };
    }

    if (tabId === 'favorites') {
      if (q) {
        if (page > 0) return { content: [], total: 0, exhaustive: true };
        return scanAllPagesForQuery(q, async (p) => {
          const data = await api.favorites.all(p, listSort, listAnnounce, 0) as Record<string, unknown>;
          const content = (data?.content ?? data?.releases ?? []) as Record<string, unknown>[];
          return { content, total: extractTotalCount(data, content.length) };
        });
      }
      const data = await api.favorites.all(page, listSort, listAnnounce, 0) as Record<string, unknown>;
      const content = (data?.content ?? data?.releases ?? []) as Record<string, unknown>[];
      return { content, total: extractTotalCount(data, content.length) };
    }

    const tab = TABS.find((t) => t.id === tabId)!;
    const profileId = await ensureProfileId();
    if (typeof profileId !== 'number' || tab.type == null) {
      return { content: [], total: 0, exhaustive: true };
    }

    // Свои статусные списки — серверный поиск по всему списку
    if (q && !isOtherProfile && typeof api.search?.profileList === 'function') {
      try {
        const data = await api.search.profileList(tab.type, q, page, 0) as Record<string, unknown>;
        const content = (data?.content ?? data?.releases ?? []) as Record<string, unknown>[];
        return { content, total: extractTotalCount(data, content.length) };
      } catch {
        /* fallback ниже */
      }
    }

    // Поиск: обходим все страницы списка, а не только загруженные
    if (q) {
      if (page > 0) return { content: [], total: 0, exhaustive: true };
      return scanAllPagesForQuery(q, async (p) => {
        const data = await api.profile.getBookmarks(
          profileId,
          tab.type!,
          p,
          listSort,
          listAnnounce,
          0,
        ) as Record<string, unknown>;
        const content = (data?.content ?? data?.releases ?? []) as Record<string, unknown>[];
        return { content, total: extractTotalCount(data, content.length) };
      });
    }

    const data = await api.profile.getBookmarks(
      profileId,
      tab.type,
      page,
      listSort,
      listAnnounce,
      0,
    ) as Record<string, unknown>;
    const content = (data?.content ?? data?.releases ?? []) as Record<string, unknown>[];
    return { content, total: extractTotalCount(data, content.length) };
  }

  function dedupeById<T extends { id?: number }>(list: T[]): T[] {
    const seen = new Set<number>();
    const out: T[] = [];
    for (const entry of list) {
      if (typeof entry.id === 'number') {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
      }
      out.push(entry);
    }
    return out;
  }

  async function loadMore() {
    if (!window.anixApi || !hasMore || isLoadingMore) return;
    isLoadingMore = true;
    const gen = loadGen;

    try {
      const { content, total, exhaustive } = await fetchPage(nextPage);
      if (gen !== loadGen) return;
      let addedCount = 0;
      if (isCollectionsTab) {
        const next = dedupeById([...collectionItems, ...content.map(mapCollectionCard)]);
        addedCount = next.length - collectionItems.length;
        collectionItems = next;
      } else if (isHistoryTab) {
        const next = dedupeById([...items, ...content.map(mapHistoryToReleaseCard)]);
        addedCount = next.length - items.length;
        items = next;
      } else {
        const next = dedupeById([...items, ...content.map(mapReleaseToCardData)]);
        addedCount = next.length - items.length;
        items = next;
      }
      if (typeof total === 'number' && total > 0) totalCount = total;
      hasMore = exhaustive || addedCount === 0
        ? false
        : isVotesTab
          ? content.length >= 25 && !(total > 0 && (nextPage + 1) * 25 >= total)
          : content.length > 0;
      nextPage += 1;
      showEnd = !hasMore;
      isLoadingMore = false;
      tryLoadMoreIfNeeded();
    } catch {
      if (gen === loadGen) isLoadingMore = false;
    }
  }

  function listsBasePath(): string {
    if (listsOnly) return '/profile/lists';
    return '/bookmarks';
  }

  function syncTabToUrl(tabId: TabId) {
    let path: string;
    if (listsOnly) {
      path = `/profile/lists?tab=${encodeURIComponent(tabId)}`;
    } else if (isOtherProfile && typeof listUserId === 'number') {
      path = `/bookmarks?tab=${encodeURIComponent(tabId)}&user=${listUserId}`;
    } else {
      const qs = tabId === 'collections' ? '' : `?tab=${encodeURIComponent(tabId)}`;
      path = `/bookmarks${qs}`;
    }
    if (window.location.protocol === 'file:') {
      const hash = `#${path}`;
      if (window.location.hash !== hash) {
        window.history.replaceState(null, '', hash);
      }
      return;
    }
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== path) {
      window.history.replaceState(null, '', path);
    }
  }

  function tabFromLocationOrNav(detail?: string): TabId | null {
    let tabParam: string | null = null;
    if (detail) {
      const q = detail.includes('?') ? detail.slice(detail.indexOf('?') + 1) : '';
      tabParam = new URLSearchParams(q).get('tab');
    } else {
      tabParam = getSearchParams().get('tab');
    }
    if (tabParam && TABS.some((t) => t.id === tabParam)) return tabParam as TabId;
    return null;
  }

  async function switchListUser(nextUserId: number | undefined, tab: TabId | null) {
    const sameUser = nextUserId === listUserId;
    if (sameUser) {
      if (tab && tab !== activeTab) void loadTab(tab);
      return;
    }

    if (items.length > 0 || collectionItems.length > 0) {
      saveViewStateWithScroll(BOOKMARKS_VIEW_KEY(), bookmarksSnapshot());
    }

    listUserId = nextUserId;
    cachedProfileId = typeof nextUserId === 'number' ? nextUserId : null;
    profileLogin = '';
    profileAvatar = '';
    await loadProfileHeader();

    const nextTab = tab
      ?? (nextUserId != null ? 'votes' : resolveBookmarksTab(getDefaultBookmarksTab()));
    void loadTab(nextTab, true, true);
  }

  function onExternalNavigate(e: Event) {
    const to = navigateDetailToPath((e as CustomEvent).detail);
    // Списки через Закладки (свои и чужие по ?user=)
    if (to === '/bookmarks' || to.startsWith('/bookmarks?')) {
      const nextUserId = readUserFromRoute(to);
      const tab = tabFromLocationOrNav(to);
      void switchListUser(
        nextUserId,
        tab ?? (nextUserId != null ? 'votes' : resolveBookmarksTab(getDefaultBookmarksTab())),
      );
      return;
    }
    // Legacy: /profile/:id/lists и /profile/lists
    if (listsOnly && to.startsWith('/profile/lists')) {
      const tab = tabFromLocationOrNav(to);
      if (tab && tab !== activeTab) void loadTab(tab);
      return;
    }
    const legacy = to.match(/^\/profile\/(\d+)\/lists/);
    if (legacy) {
      const uid = Number.parseInt(legacy[1], 10);
      void switchListUser(
        Number.isFinite(uid) && uid > 0 ? uid : undefined,
        tabFromLocationOrNav(to) ?? 'votes',
      );
    }
  }

  type TabSeed = {
    items: ReleaseCardData[];
    collectionItems: CollectionCardData[];
    total: number;
    hasMore: boolean;
    nextPage: number;
  };

  /** Первая страница соседних вкладок: при свайпе рядом едет уже настоящий список. */
  const tabPrefetch = createTabPrefetch<TabSeed>(async (id) => {
    const tabId = id as TabId;
    const { content, total, exhaustive } = await fetchPage(0, tabId);
    return {
      items: tabId === 'collections' ? [] : content.map(tabId === 'history' ? mapHistoryToReleaseCard : mapReleaseToCardData),
      collectionItems: tabId === 'collections' ? content.map(mapCollectionCard) : [],
      total,
      hasMore: !exhaustive && (tabId === 'votes' ? content.length >= 25 && !(total > 0 && 25 >= total) : content.length > 0),
      nextPage: 1,
    };
  });
  const peekTabs = $derived(tabNeighbors(TABS.map((t) => t.id), activeTab));

  $effect(() => {
    if (!isMobileMode() || loadState === 'loading' || searchQuery) return;
    const { prev, next } = peekTabs;
    untrack(() => {
      if (prev) tabPrefetch.ensure(prev);
      if (next) tabPrefetch.ensure(next);
    });
  });

  /** Ход свайпа содержимого — для планки и подписей вкладок */
  let tabSwipe = $state<TabSwipeState>(null);

  function swipeToTab(dir: 1 | -1): boolean {
    const i = TABS.findIndex((t) => t.id === activeTab);
    const next = TABS[i + dir];
    if (!next) return false;
    void loadTab(next.id as TabId);
    return true;
  }

  async function loadTab(tabId: TabId, resetSort = false, force = false) {
    if (!TABS.some((t) => t.id === tabId)) {
      tabId = TABS[0]?.id ?? 'watching';
    }

    const gen = ++loadGen;
    isLoadingMore = false;

    const prevTab = activeTab;
    const tabChanged = tabId !== prevTab;
    if (tabChanged && (items.length > 0 || collectionItems.length > 0)) {
      saveViewStateWithScroll(BOOKMARKS_VIEW_KEY(prevTab), bookmarksSnapshot());
    }

    const keepErrorOverlay = tabId === prevTab && loadState === 'error';
    if (tabChanged) votesMode = 'voted';
    activeTab = tabId;
    syncTabToUrl(tabId);

    // На телефоне запрос остаётся при смене вкладки: ищем в каждой, куда перешли
    if (!force && desktopLayout) {
      clearSearchTimer();
      searchInput = '';
      searchQuery = '';
      dockSearchOpen = false;
    }

    const seed = !resetSort && !force && isMobileMode() && !searchQuery ? tabPrefetch.get(tabId) : undefined;
    if (seed && (seed.items.length > 0 || seed.collectionItems.length > 0)) {
      if (tabChanged) resetScrollTop();
      if (tabUsesSort(tabId)) {
        selectedSort = getBookmarksSort();
        announceFilter = getBookmarksAnnounceFilter();
      }
      items = seed.items;
      collectionItems = seed.collectionItems;
      totalCount = seed.total;
      hasMore = seed.hasMore;
      nextPage = seed.nextPage;
      showEnd = !seed.hasMore;
      errorMsg = '';
      loadState = 'ready';
      tryLoadMoreIfNeeded();
      return;
    }

    if (!resetSort && !force && !isViewStatePersistBlocked()) {
      const cached = getViewState<BookmarksViewState>(BOOKMARKS_VIEW_KEY(tabId));
      if (
        cached?.data
        && hasBookmarkItems(cached.data)
        && cached.data.activeTab === tabId
        && !cached.data.searchQuery
        && snapshotMatchesCurrentSort(cached.data, true)
      ) {
        applyBookmarksSnapshot(cached.data);
        restoreBookmarksScroll(cached.scrollTop);
        return;
      }
    }

    if (tabChanged) resetScrollTop();

    if (force) {
      invalidateViewStatePrefix(listsBasePath());
      tabPrefetch.clear();
    }
    if (tabUsesSort(tabId)) {
      selectedSort = getBookmarksSort();
      announceFilter = getBookmarksAnnounceFilter();
    }
    nextPage = 0;
    hasMore = true;
    items = [];
    collectionItems = [];
    showEnd = false;
    totalCount = 0;
    if (!keepErrorOverlay) {
      loadState = 'loading';
      errorMsg = '';
    }

    if (!window.anixApi) {
      errorMsg = 'API недоступно (только в Electron).';
      loadState = 'error';
      return;
    }

    try {
      const { content, total, exhaustive } = await fetchPage(0);
      if (gen !== loadGen) return;
      if (!content.length) {
        loadState = 'empty';
        totalCount = total;
        return;
      }

      if (tabId === 'collections') {
        collectionItems = dedupeById(content.map(mapCollectionCard));
      } else if (tabId === 'history') {
        items = dedupeById(content.map(mapHistoryToReleaseCard));
      } else {
        items = dedupeById(content.map(mapReleaseToCardData));
      }
      totalCount = total;
      hasMore = exhaustive
        ? false
        : isVotesTab
          ? content.length >= 25 && !(total > 0 && 25 >= total)
          : content.length > 0;
      nextPage = 1;
      showEnd = !hasMore;
      loadState = 'ready';
      tryLoadMoreIfNeeded();
    } catch (err) {
      if (gen !== loadGen) return;
      errorMsg = headlineFromLoadError(err);
      loadState = 'error';
    }
  }

  function applyListChangeToCurrentTab(releaseId: number, statusId: string | null) {
    tabPrefetch.clear();
    // Вкладки-статусы (смотрю, в планах…) теряют тайтл при смене статуса;
    // в избранном, истории и оценках он остаётся, меняется только подпись.
    const isStatusTab = isReleaseListTab && Object.values(STATUS_TO_TAB).includes(activeTab);
    const belongsHere = !isStatusTab || statusId === activeTab;
    if (belongsHere) {
      if (!items.some((item) => item.id === releaseId)) return;
      items = items.map((item) => (
        item.id === releaseId ? { ...item, listStatus: statusId as ReleaseCardData['listStatus'] } : item
      ));
    } else {
      const next = items.filter((item) => item.id !== releaseId);
      if (next.length === items.length) return;
      items = next;
      totalCount = Math.max(0, totalCount - 1);
      if (!items.length) loadState = 'empty';
    }
    saveViewStateData(BOOKMARKS_VIEW_KEY(), bookmarksSnapshot());
  }

  /** Есть просмотренные, но не оценённые релизы (баннер «Оценить» во вкладке «Оценки») */
  let hasUnvoted = $state(false);
  let unvotedCount = $state(0);
  const inlineVoteIds = new Set<number>();

  async function checkUnvoted() {
    const api = window.anixApi?.profile;
    if (isOtherProfile || !api?.getUnvotedReleases) return;
    try {
      const data = await api.getUnvotedReleases(-1) as Record<string, unknown> | null;
      const list = Array.isArray(data?.content) ? data.content : [];
      unvotedCount = extractTotalCount(data, list.length);
      hasUnvoted = list.length > 0 || unvotedCount > 0;
    } catch {
      hasUnvoted = false;
      unvotedCount = 0;
    }
  }

  function onBookmarksChanged(e: Event) {
    if (isOtherProfile) return;
    const detail = (e as CustomEvent<{
      kind?: 'favorites' | 'list' | 'collections' | 'history' | 'votes';
      releaseId?: number;
      statusId?: number | string | null;
    }>).detail ?? {};

    if (detail.kind === 'list' && typeof detail.releaseId === 'number') {
      const statusId = typeof detail.statusId === 'string' ? detail.statusId : null;
      applyListChangeToCurrentTab(detail.releaseId, statusId);
      return;
    }

    if (!detail.kind || detail.kind === 'votes' || detail.kind === 'history') void checkUnvoted();
    // Локальное изменение/удаление оценки из карточки уже применено — без перезагрузки списка.
    if (
      detail.kind === 'votes'
      && typeof detail.releaseId === 'number'
      && inlineVoteIds.has(detail.releaseId)
    ) {
      inlineVoteIds.delete(detail.releaseId);
      return;
    }
    if (
      detail.kind === 'votes'
      && votesMode === 'unvoted'
      && typeof detail.releaseId === 'number'
      && !items.some((i) => i.id === detail.releaseId)
    ) return;
    if (detail.kind && detail.kind !== activeTab) return;
    void loadTab(activeTab, false, true);
  }

  function onSortChange(sort: number) {
    if (sort === selectedSort) return;
    selectedSort = setBookmarksSort(sort);
    void loadTab(activeTab, false, true);
  }

  function onVoteSortChange(sort: number) {
    if (sort === voteSort) return;
    voteSort = sort;
    void loadTab(activeTab, false, true);
  }

  function setVotesMode(mode: VotesMode) {
    if (mode === votesMode) return;
    votesMode = mode;
    void loadTab('votes', false, true);
  }

  async function onVote(id: number, stars: number) {
    if (!requireAuth() || voteBusyIds.has(id) || !window.anixApi) return;
    voteBusyIds = new Set([...voteBusyIds, id]);
    try {
      const existing = items.find((i) => i.id === id);
      if (votesMode === 'voted' && existing?.myVote && window.anixApi.release.deleteVote) {
        const delRes = (await window.anixApi.release.deleteVote(id)) as { code?: number } | undefined;
        const delCode = Number(delRes?.code ?? 0);
        if (delCode !== 0 && handleBanCode(delCode, 'votes')) return;
      }
      const res = (await window.anixApi.release.vote(id, stars)) as { code?: number } | undefined;
      const code = Number(res?.code ?? 0);
      if (code !== 0 && handleBanCode(code, 'votes')) return;

      inlineVoteIds.add(id);
      if (votesMode === 'unvoted') {
        items = items.filter((i) => i.id !== id);
        totalCount = Math.max(0, totalCount - 1);
        unvotedCount = Math.max(0, unvotedCount - 1);
        hasUnvoted = unvotedCount > 0 || items.length > 0;
        if (!items.length) {
          if (hasMore) void loadTab('votes', false, true);
          else loadState = 'empty';
        }
      } else {
        // Фильтр по конкретной оценке (sort 3..7 соответствует 5..1 звёзд)
        const expectedStar = voteSort >= 3 && voteSort <= 7 ? 8 - voteSort : null;
        if (expectedStar != null && stars !== expectedStar) {
          items = items.filter((i) => i.id !== id);
          totalCount = Math.max(0, totalCount - 1);
          if (!items.length) loadState = 'empty';
        } else {
          const nowSec = Math.floor(Date.now() / 1000);
          items = items.map((i) => (i.id === id ? { ...i, myVote: stars, votedAt: nowSec } : i));
        }
        saveViewStateData(BOOKMARKS_VIEW_KEY(), bookmarksSnapshot());
      }
      notifyVotesChanged({ releaseId: id });
    } catch (err) {
      handleBanError(err, 'votes');
      /* оценка не сохранилась — звёзды остаются */
    } finally {
      const next = new Set(voteBusyIds);
      next.delete(id);
      voteBusyIds = next;
    }
  }

  async function onDeleteVote(id: number) {
    if (!requireAuth() || voteBusyIds.has(id) || !window.anixApi?.release?.deleteVote) return;
    voteBusyIds = new Set([...voteBusyIds, id]);
    try {
      const delRes = (await window.anixApi.release.deleteVote(id)) as { code?: number } | undefined;
      const delCode = Number(delRes?.code ?? 0);
      if (delCode !== 0 && handleBanCode(delCode, 'votes')) return;
      inlineVoteIds.add(id);
      items = items.filter((i) => i.id !== id);
      totalCount = Math.max(0, totalCount - 1);
      if (!items.length) {
        if (hasMore) void loadTab('votes', false, true);
        else loadState = 'empty';
      }
      saveViewStateData(BOOKMARKS_VIEW_KEY(), bookmarksSnapshot());
      notifyVotesChanged({ releaseId: id });
    } catch (err) {
      handleBanError(err, 'votes');
    } finally {
      const next = new Set(voteBusyIds);
      next.delete(id);
      voteBusyIds = next;
    }
  }

  function onFilterChange(filter: number) {
    if (filter === announceFilter) return;
    announceFilter = setBookmarksAnnounceFilter(filter);
    void loadTab(activeTab, false, true);
  }

  function onSetDefaultTab(tabId: string) {
    defaultBookmarksTab = setDefaultBookmarksTab(tabId);
  }

  function pluralRu(n: number, one: string, few: string, many: string): string {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  /** «Смотрю · 3 тайтла» — сколько в открытой вкладке */
  const listControlsShown = $derived(isReleaseListTab || (isVotesTab && votesMode === 'voted'));
  const countLabel = $derived.by(() => {
    if (loadState !== 'ready' || totalCount <= 0) return '';
    const noun = isCollectionsTab
      ? pluralRu(totalCount, 'коллекция', 'коллекции', 'коллекций')
      : pluralRu(totalCount, 'тайтл', 'тайтла', 'тайтлов');
    return `${totalCount} ${noun}`;
  });
  const headSummary = $derived.by(() => {
    if (!countLabel) return '';
    const tab = activeTabMeta?.label ?? 'Список';
    // На телефоне у вкладок без кнопок число стоит в строке инструментов
    return !desktopLayout && !listControlsShown ? tab : `${tab} · ${countLabel}`;
  });

  async function onRandom() {
    if (!window.anixApi || randomLoading || totalCount === 0 || isVotesTab) return;
    randomLoading = true;
    try {
      // Вкладка запоминается: кнопка повтора на странице тайтла выбирает из того же списка
      const tabId = activeTab;
      await openRandomRelease(async () => {
        let res: Record<string, unknown> | undefined;
        if (tabId === 'favorites') {
          res = await window.anixApi!.release.randomFavorite(true) as Record<string, unknown>;
        } else {
          const tab = TABS.find((t) => t.id === tabId);
          const profileId = await ensureProfileId();
          if (!tab?.type || typeof profileId !== 'number') return null;
          res = await window.anixApi!.release.randomProfileList(profileId, tab.type, true) as Record<string, unknown>;
        }
        const release = (res?.release ?? res) as Record<string, unknown> | undefined;
        const rid = release?.id ?? release?.['@id'];
        return typeof rid === 'number' ? rid : null;
      });
    } catch {
      /* ignore */
    } finally {
      randomLoading = false;
    }
  }

  async function onDeleteFromHistory(releaseId: number) {
    if (!window.anixApi || isOtherProfile) return;
    try {
      await window.anixApi.history.delete(releaseId);
      items = items.filter((item) => item.id !== releaseId);
      totalCount = Math.max(0, totalCount - 1);
      if (!items.length) loadState = 'empty';
      invalidateViewStatePrefix('/bookmarks');
    } catch {
      /* ignore */
    }
  }

  function onLayoutChanged() {
    if (!wrapEl) return;
    tryLoadMoreIfNeeded();
  }

  function handleTabContextMenu(tab: TabItem, e: MouseEvent) {
    if (isOtherProfile) return;
    tabMenuKind = 'context';
    tabMenuTabId = tab.id as TabId;
    tabMenuX = e.clientX;
    tabMenuY = e.clientY;
    tabMenuPlacement = 'point';
    tabMenuOpen = true;
  }

  function resolveInitialBookmarksTab(): TabId {
    if (initialTab && TABS.some((t) => t.id === initialTab)) return initialTab;
    const params = getSearchParams();
    const tabParam = params.get('tab');
    if (tabParam && TABS.some((t) => t.id === tabParam)) return tabParam as TabId;
    const statusParam = params.get('status');
    if (statusParam && STATUS_TO_TAB[statusParam] && TABS.some((t) => t.id === STATUS_TO_TAB[statusParam])) {
      return STATUS_TO_TAB[statusParam];
    }
    if (isListsPage) return 'votes';
    return resolveBookmarksTab(getDefaultBookmarksTab());
  }

  $effect(() => {
    if (!desktopLayout) return;
    const tabsList = TABS;
    const currentTab = activeTab;
    const count =
      loadState === 'ready' && totalCount > 0 && badgeReadyTab === currentTab
        ? totalCount
        : undefined;
    const showControls = listControlsShown;
    const releaseList = isReleaseListTab;
    const isSelfBookmarks = !isListsPage;
    const otherProfile = isOtherProfile;
    const login = profileLogin;
    const avatar = headerAvatarUrl;
    const query = searchQuery;
    const inputVal = searchInput;
    const placeholder = searchPlaceholder;
    const searchOpen = dockSearchOpen;
    const sortLbl = dockSortLabel;
    const filterVal = announceFilter;
    const menuKind = dockMenuKind;
    const randDisabled = randomLoading || totalCount === 0 || loadState !== 'ready';
    const votesTab = isVotesTab;
    const curVotesMode = votesMode;
    const showUnvotedToggle = votesTab && !otherProfile && (hasUnvoted || curVotesMode === 'unvoted');
    const unvotedCnt = unvotedCount;

    const actions: TitleBarPageDockAction[] = [
      {
        id: 'search',
        label: query ? `Поиск: «${query}» (${searchShortcut})` : `${placeholder} (${searchShortcut})`,
        icon: shellIconSearch(15),
        position: 'left',
        active: !!query,
        accentDot: !!query,
        onClick: () => {
          dockMenuKind = null;
          dockSearchOpen = true;
        },
      },
    ];

    if (showUnvotedToggle) {
      actions.push({
        id: 'unvoted-toggle',
        label:
          curVotesMode === 'unvoted'
            ? 'Вернуться к оценкам'
            : unvotedCnt > 0
              ? `Оценить просмотренные (${unvotedCnt})`
              : 'Оценить просмотренные',
        icon: iconStar(15, curVotesMode === 'unvoted'),
        position: 'right',
        active: curVotesMode === 'unvoted',
        accentDot: curVotesMode === 'voted' && hasUnvoted,
        onClick: () => {
          dockMenuKind = null;
          setVotesMode(curVotesMode === 'unvoted' ? 'voted' : 'unvoted');
        },
      });
    }

    if (showControls) {
      actions.push({
        id: 'sort',
        label: `Сортировка: ${sortLbl}`,
        icon: iconArrowUpDown(15),
        position: 'right',
        active: menuKind === 'sort',
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'sort',
        keepInSearch: true,
        onClick: (e, el) => openDockMenu('sort', e, el),
      });
    }

    if (releaseList) {
      actions.push({
        id: 'filter',
        label: `Фильтр: ${bookmarkAnnounceFilterLabel(filterVal)}`,
        icon: shellIconSliders(16),
        position: 'right',
        active: menuKind === 'filter' || filterVal !== 0,
        accentDot: filterVal !== 0,
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'filter',
        keepInSearch: true,
        onClick: (e, el) => openDockMenu('filter', e, el),
      });
      actions.push({
        id: 'random',
        label: 'Случайный тайтл из списка',
        icon: shellIconShuffle(16),
        position: 'right',
        disabled: randDisabled,
        onClick: () => void onRandom(),
      });
    }

    if (isSelfBookmarks) {
      actions.push({
        id: 'more',
        label: 'Ещё',
        icon: shellIconMore(16),
        position: 'right',
        active: menuKind === 'more',
        ariaHaspopup: 'menu',
        ariaExpanded: menuKind === 'more',
        onClick: (e, el) => openDockMenu('more', e, el),
      });
    }

    titlebarPageDock.set({
      pageTitle: otherProfile ? (login ? `Списки · ${login}` : 'Списки') : listsOnly ? 'Мои списки' : 'Закладки',
      profile: otherProfile && login
        ? {
            label: login,
            avatarUrl: avatar || undefined,
            title: `Открыть профиль ${login}`,
            onClick: (e) => handleUserProfileClick(profileIdForPanel, e),
          }
        : undefined,
      search: {
        open: searchOpen,
        value: inputVal,
        placeholder,
        onOpenChange: (open) => {
          dockSearchOpen = open;
        },
        onInput: onDockSearchInput,
        onClear: clearSearch,
      },
      tabs: tabsList.map((t) => ({
        id: t.id,
        label: t.label,
        dividerBefore: isListsPage ? t.id === 'votes' : t.id === 'collections',
        badge: t.id === currentTab ? count : undefined,
      })),
      activeTabId: currentTab,
      onSelectTab: (id) => {
        dockMenuKind = null;
        void loadTab(id as TabId);
      },
      onTabContextMenu: isListsPage
        ? undefined
        : (id, e) => {
            const found = tabsList.find((t) => t.id === id);
            if (found) handleTabContextMenu({ id: found.id, label: found.label }, e);
          },
      actions,
    });
  });

  onMount(() => {
    unregisterScrollKey = registerActiveScrollKey(() => BOOKMARKS_VIEW_KEY());
    window.addEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.addEventListener('anix:bookmarksChanged', onBookmarksChanged);
    window.addEventListener('anix:navigate', onExternalNavigate);
    window.addEventListener('keydown', handleBookmarksKeydown);
    defaultBookmarksTab = getDefaultBookmarksTab();

    void loadProfileHeader();
    void checkUnvoted();

    const params = getSearchParams();
    const tabParam = params.get('tab');
    const statusParam = params.get('status');
    const hasExplicitTab = !!(
      initialTab
      || (tabParam && TABS.some((t) => t.id === tabParam))
      || (statusParam && STATUS_TO_TAB[statusParam])
    );
    const targetTab = resolveInitialBookmarksTab();
    const cached = isViewStatePersistBlocked()
      ? null
      : hasExplicitTab
        ? getViewState<BookmarksViewState>(BOOKMARKS_VIEW_KEY(targetTab))
        : (!isListsPage ? findBestBookmarksCache() : null)
          ?? getViewState<BookmarksViewState>(BOOKMARKS_VIEW_KEY(targetTab));

    if (cached?.data && hasBookmarkItems(cached.data) && snapshotMatchesCurrentSort(cached.data, true)) {
      applyBookmarksSnapshot(cached.data);
      syncTabToUrl(cached.data.activeTab);
      restoreBookmarksScroll(cached.scrollTop);
      window.addEventListener('anix:cardLayoutChanged', onLayoutChanged);
      return;
    }

    requestAnimationFrame(attachScroll);
    void loadTab(targetTab);
    window.addEventListener('anix:cardLayoutChanged', onLayoutChanged);
  });

  onDestroy(() => {
    if (desktopLayout) titlebarPageDock.set(null);
    closeBookmarksSearch();
    window.removeEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.removeEventListener('anix:bookmarksChanged', onBookmarksChanged);
    window.removeEventListener('anix:navigate', onExternalNavigate);
    window.removeEventListener('keydown', handleBookmarksKeydown);
    unregisterScrollKey?.();
    unregisterScrollKey = null;
    if (items.length > 0 || collectionItems.length > 0) {
      saveViewStateData(BOOKMARKS_VIEW_KEY(activeTab), bookmarksSnapshot());
    }
    detachScroll();
    window.removeEventListener('anix:cardLayoutChanged', onLayoutChanged);
    clearSearchTimer();
    if (badgeRevealTimer) {
      clearTimeout(badgeRevealTimer);
      badgeRevealTimer = null;
    }
  });
</script>

<div class="view view-bookmarks" bind:this={wrapEl}>
  {#if !desktopLayout}
    <BookmarksDesktopHead
      title={isOtherProfile ? 'Списки' : listsOnly ? 'Мои списки' : 'Закладки'}
      login={profileLogin}
      avatarUrl={headerAvatarUrl}
      summary={headSummary}
      isSelf={!isListsPage}
      tabs={SELF_TABS}
      defaultTab={defaultBookmarksTab}
      onProfileClick={(e) => handleUserProfileClick(profileIdForPanel, e)}
      {onSetDefaultTab}
      onExport={() => (exportOpen = true)}
      onImport={() => (importOpen = true)}
    />

    <Tabs
      tabs={TABS.map((t) => ({
        id: t.id,
        label: t.label,
        dividerBefore: isListsPage ? t.id === 'votes' : t.id === 'collections',
      }))}
      activeId={activeTab} swipe={tabSwipe}
      onChange={(tabId) => loadTab(tabId as TabId)}
      onTabContextMenu={isListsPage ? undefined : handleTabContextMenu}
    />

    <BookmarksDesktopTools
      hideSearch={!desktopLayout}
      {searchPlaceholder}
      searchValue={searchInput}
      {onSearchInput}
      onSearchClear={clearSearch}
      showListControls={listControlsShown}
      note={countLabel}
      showFilter={isReleaseListTab}
      showRandom={isReleaseListTab}
      sortOptions={isVotesTab ? VOTE_SORT_OPTIONS : undefined}
      sort={isVotesTab ? voteSort : selectedSort}
      filter={announceFilter}
      randomDisabled={randomLoading || totalCount === 0 || loadState !== 'ready'}
      onSortChange={isVotesTab ? onVoteSortChange : onSortChange}
      {onFilterChange}
      {onRandom}
    />
  {/if}

  <div class="bookmarks__content" use:swipeTabs={{ onSwipe: swipeToTab, enabled: isMobileMode(), activeId: activeTab, onSwipeProgress: (dir, progress, ms) => (tabSwipe = dir ? { dir, progress, ms } : null) }}>
    <!-- Подсказка про оценки — часть вкладки: меняется вместе со списком и не сдвигает его скачком -->
    {#if isVotesTab && !isOtherProfile}
      {#if votesMode === 'unvoted'}
        <div class="bookmarks__votes-banner bookmarks__votes-banner--unvoted" role="region" aria-label="Оцените релизы">
          <div class="bookmarks__votes-banner-lead">
            <span class="bookmarks__votes-banner-icon" aria-hidden="true">{@html iconStar(16, true)}</span>
            <div class="bookmarks__votes-banner-copy">
              <div class="bookmarks__votes-banner-title">
                <span>Оцените просмотренные релизы</span>
                {#if totalCount > 0}
                  <span class="bookmarks__votes-banner-count">{totalCount}</span>
                {/if}
              </div>
              <p class="bookmarks__votes-banner-sub">Нажмите на звёзды на карточке — оценка сохранится сразу</p>
            </div>
          </div>
          <button
            type="button"
            class="bookmarks__votes-banner-btn"
            onclick={() => setVotesMode('voted')}
          >
            <span class="bookmarks__votes-banner-btn-ico" aria-hidden="true">{@html iconArrowLeft(14)}</span>
            <span>К оценкам</span>
          </button>
        </div>
      {:else if hasUnvoted && !searchQuery}
        <div class="bookmarks__votes-banner" role="region" aria-label="Неоценённые релизы">
          <div class="bookmarks__votes-banner-lead">
            <span class="bookmarks__votes-banner-icon" aria-hidden="true">{@html iconStar(16, true)}</span>
            <div class="bookmarks__votes-banner-copy">
              <div class="bookmarks__votes-banner-title">
                <span>Есть неоценённые релизы</span>
                {#if unvotedCount > 0}
                  <span class="bookmarks__votes-banner-count">{unvotedCount}</span>
                {/if}
              </div>
              <p class="bookmarks__votes-banner-sub">Просмотренные тайтлы, которым ещё не поставлена оценка</p>
            </div>
          </div>
          <button
            type="button"
            class="bookmarks__votes-banner-btn bookmarks__votes-banner-btn--accent"
            onclick={() => setVotesMode('unvoted')}
          >
            <span>Оценить</span>
            <span class="bookmarks__votes-banner-btn-ico" aria-hidden="true">{@html iconArrowRight(14)}</span>
          </button>
        </div>
      {/if}
    {/if}
    <div class="bookmarks__grid">
      {#if loadState === 'loading'}
        {#if isCollectionsTab}
          <div class="bookmarks__collections" use:segmentedGrid={{ active: true, centerFew: false }}>
            <UiV2CollectionCardSkeleton count={6} />
          </div>
        {:else}
          <ReleaseCardsGridSkeleton />
        {/if}
      {:else if loadState === 'error'}
        <UiV2ContentRetryOverlay message={errorMsg} onRetry={() => void loadTab(activeTab)} />
      {:else if loadState === 'empty'}
        <div class="bookmarks__empty-wrap">
          <p class="bookmarks__empty">
            {searchQuery
              ? 'Ничего не найдено.'
              : isReleaseListTab && announceFilter !== 0
                ? 'Под выбранный фильтр ничего не подходит.'
                : isVotesTab
                  ? (votesMode === 'unvoted' ? 'Все релизы оценены.' : 'Оценённых релизов нет.')
                  : 'Здесь пока ничего нет.'}
          </p>
          {#if searchQuery}
            <UiV2Button label="Сбросить поиск" variant="light" size="sm" onclick={clearSearch} />
          {:else if isReleaseListTab && announceFilter !== 0}
            <UiV2Button label="Сбросить фильтр" variant="light" size="sm" onclick={() => onFilterChange(0)} />
          {/if}
        </div>
      {:else if isHistoryTab}
        <ReleaseCardsGrid items={items} variant="history" onDeleteFromHistory={onDeleteFromHistory} />
      {:else if isCollectionsTab}
        <div class="bookmarks__collections" use:segmentedGrid>
          {#each collectionItems as c (c.id)}
            <CollectionCard data={c} />
          {/each}
        </div>
      {:else}
        <ReleaseCardsGrid
          {items}
          onVote={isVotesTab && !isOtherProfile ? onVote : undefined}
          onDeleteVote={isVotesTab && !isOtherProfile && votesMode === 'voted' ? onDeleteVote : undefined}
          {voteBusyIds}
        />
      {/if}
    </div>
    {#if isLoadingMore}
      {#if isCollectionsTab}
        <div class="bookmarks__collections" use:segmentedGrid={{ active: true, centerFew: false }}>
          <UiV2CollectionCardSkeleton count={3} />
        </div>
      {:else}
        <ReleaseCardsGridSkeleton count={4} />
      {/if}
    {/if}
    {#if peekTabs.prev}<TabPeek dir={-1}>{@render bookmarksPeek(peekTabs.prev)}</TabPeek>{/if}
    {#if peekTabs.next}<TabPeek dir={1}>{@render bookmarksPeek(peekTabs.next)}</TabPeek>{/if}
  </div>
</div>

{#snippet bookmarksPeek(id: string)}
  {@const seed = tabPrefetch.get(id)}
  <div class="bookmarks__grid">
    {#if !seed}
      {#if id === 'collections'}
        <div class="bookmarks__collections"><UiV2CollectionCardSkeleton count={6} /></div>
      {:else}
        <ReleaseCardsGridSkeleton />
      {/if}
    {:else if id === 'collections'}
      <div class="bookmarks__collections">
        {#each seed.collectionItems.slice(0, TAB_PEEK_ITEMS) as c (c.id)}
          <CollectionCard data={c} />
        {/each}
      </div>
    {:else if seed.items.length}
      <ReleaseCardsGrid items={seed.items.slice(0, TAB_PEEK_ITEMS)} variant={id === 'history' ? 'history' : undefined} />
    {:else}
      <p class="bookmarks__empty">Здесь пока ничего нет.</p>
    {/if}
  </div>
{/snippet}

<UiV2PopupMenu
  open={tabMenuOpen}
  x={tabMenuX}
  y={tabMenuY}
  placement={tabMenuPlacement}
  items={tabMenuItems}
  onClose={closeTabMenu}
  onSelect={handleTabMenuSelect}
  onCheckedChange={handleTabMenuCheckedChange}
/>

<UiV2PopupMenu
  open={dockMenuKind !== null}
  x={dockMenuX}
  y={dockMenuY}
  placement="anchor"
  dropdown
  anchor={dockMenuAnchor}
  items={dockMenuItems}
  onClose={() => { dockMenuKind = null; }}
  onSelect={handleDockMenuSelect}
/>

{#if exportOpen}
  <BookmarksExportSheet onClose={() => (exportOpen = false)} />
{/if}
{#if importOpen}
  <BookmarksImportSheet
    onClose={() => (importOpen = false)}
    onImported={() => void loadTab(activeTab, false, true)}
  />
{/if}
