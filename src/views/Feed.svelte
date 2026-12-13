<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte';
  import { fly, slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import UiV2Card from '../components/uikit-v2/UiV2Card.svelte';
  import UiV2Button from '../components/uikit-v2/UiV2Button.svelte';
  import AppBadges from '../components/AppBadges.svelte';
  import UiV2Select, { type UiV2SelectOption } from '../components/uikit-v2/UiV2Select.svelte';
  import UiV2ScrollArea from '../components/uikit-v2/UiV2ScrollArea.svelte';
  import ReleaseCarouselNav from './Release/components/ReleaseCarouselNav.svelte';
  import type { DirectoryChannel } from '../utils/feed-directory';
  import FeedArticleCard from '../components/feed/FeedArticleCard.svelte';
  import UiV2FeedPostSkeleton from '../components/uikit-v2/UiV2FeedPostSkeleton.svelte';
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import UserAvatar from '../components/UserAvatar.svelte';
  import { get } from 'svelte/store';
  import { isAuthenticated, authReady, requireAuth } from '../stores/auth';
  import { feedArticleFocusId, feedChannelFocusId, takeFeedArticleFocus, takeFeedChannelFocus } from '../stores/feed-focus';
  import { showToast } from '../stores/toast';
  import { handleBanError } from '../stores/ban-alert';
  import {
    beginScrollRestore,
    buildViewStateKey,
    getScrollContainer,
    getViewState,
    isScrollRestorePending,
    logViewStateMiss,
    logViewStateRestore,
    readScrollTop,
    registerActiveScrollKey,
    resetScrollTop,
    restoreScrollTop,
    saveViewStateData,
    saveViewStateWithScroll,
  } from '../stores/view-state';
  import {
    FEED_DATE_OPTIONS,
    type FeedArticle,
    type FeedChannel,
    type FeedDateFilter,
  } from '../types/feed';
  import {
    applyArticleVote,
    applyChannelSubscribe,
    articleHeadline,
    articlePreviewText,
    articleTags,
    channelAvatarUrl,
    channelSubscriberCount,
    formatFeedRelativeTime,
    normalizeArticleVote,
  } from '../utils/feed-article';
  import { getPath, getSearchParams } from '../router';
  import {
    goBack,
    pushFeedHistory,
    replaceFeedHistory,
    readFeedHistoryView,
    feedHistoryViewEquals,
    type FeedHistoryView,
  } from '../stores/navigation';
  import {
    channelHasNewArticles,
    markChannelArticlesSeen,
    normalizeLastArticleDate,
  } from '../utils/channel-last-seen';
  import { sortSubscriptionsSmart } from '../utils/subscription-order';
  import {
    getSubscriptionPins,
    toggleSubscriptionPin,
  } from '../utils/subscription-pins';
  import {
    getFeedBrowseHistory,
    pushFeedBrowseChannel,
    pushFeedBrowsePost,
    type FeedBrowseHistoryItem,
  } from '../utils/feed-browse-history';
  import FeedComposePrompt from '../components/feed/FeedComposePrompt.svelte';
  import FeedArticleComposer from '../components/feed/FeedArticleComposer.svelte';
  import FeedSuggestionsNav from '../components/feed/FeedSuggestionsNav.svelte';
  import FeedSuggestionsModal from '../components/feed/FeedSuggestionsModal.svelte';
  import { openFeedComposerWindow, resolveFeedArticleForEdit } from '../utils/feed-composer-open';
  import {
    deleteFeedDraft,
    formatDraftTime,
    getFeedDraft,
    loadFeedDrafts,
    type FeedArticleDraft,
  } from '../utils/feed-article-drafts';
  import FeedSubsStrip from '../components/feed/FeedSubsStrip.svelte';
  import FeedHistoryMoment from '../components/feed/FeedHistoryMoment.svelte';
  import FeedChannelPanel from '../components/feed/FeedChannelPanel.svelte';
  import FeedUserPanel from '../components/feed/FeedUserPanel.svelte';
  import FeedManagedPopover from '../components/feed/FeedManagedPopover.svelte';
  import FeedDirectoryModal from '../components/feed/FeedDirectoryModal.svelte';
  import {
    findSelfBlogChannelId,
  } from '../utils/blog-create-gate';
  import BlogCreateModal from '../components/feed/BlogCreateModal.svelte';
  import ChannelCreateModal from '../components/feed/ChannelCreateModal.svelte';
  import { openProfilePanel } from '../stores/profile-panel';
  import {
    iconArrowLeft,
    iconArrowUp,
    iconArrowUpDown,
    iconCheck,
    iconChevronDown,
    iconChevronRight,
    iconClock,
    iconClipboardList,
    iconFlame,
    iconLayoutGrid,
    iconLayoutList,
    iconNewspaper,
    iconPencil,
    iconPin,
    iconPlus,
    iconPopular,
    iconSearch,
    iconUsers,
    iconVerifiedSeal,
    iconX,
  } from '../components/icons';
  import { shellIconBack, shellIconSearch } from '../components/shell-icons';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../components/uikit-v2/UiV2PopupMenu.svelte';
  import { isMobileMode } from '../platform/mobile';
  import { shortcutLabel } from '../utils/platform';
  import { titlebarPageDock, type TitleBarPageDockAction } from '../stores/titlebar-page-dock';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { infiniteScroll } from '../actions/infiniteScroll';
  import { trackArticleEvent, type ArticleEntryPoint } from '../utils/feed-article-events';

  type FeedTab = 'my' | 'latest' | 'managed' | 'history' | 'drafts' | 'search';
  type FeedSearchFilter = 'all' | 'articles' | 'channels' | 'blogs';
  type FeedPostDensity = 'card' | 'compact';
  type LoadState = 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'need-auth';

  const FEED_POST_DENSITY_KEY = 'anix:feed-post-density';
  const FEED_SEARCH_HISTORY_KEY = 'anix:feed-search-history';
  const FEED_SEARCH_HISTORY_MAX = 10;

  function loadFeedPostDensity(): FeedPostDensity {
    try {
      return localStorage.getItem(FEED_POST_DENSITY_KEY) === 'compact' ? 'compact' : 'card';
    } catch {
      return 'card';
    }
  }

  function saveFeedPostDensity(val: FeedPostDensity) {
    try {
      localStorage.setItem(FEED_POST_DENSITY_KEY, val);
    } catch { /* ignore */ }
  }

  function loadFeedSearchHistory(): string[] {
    try {
      const raw = localStorage.getItem(FEED_SEARCH_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((s) => String(s ?? '').trim())
        .filter(Boolean)
        .slice(0, FEED_SEARCH_HISTORY_MAX);
    } catch {
      return [];
    }
  }

  function saveFeedSearchHistory(list: string[]) {
    try {
      localStorage.setItem(FEED_SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, FEED_SEARCH_HISTORY_MAX)));
    } catch { /* ignore */ }
  }

  function dedupeArticles(list: FeedArticle[]): FeedArticle[] {
    const seen = new Set<number>();
    const out: FeedArticle[] = [];
    for (const a of list) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
    }
    return out;
  }

  type FeedPostViewSnapshot = {
    article: FeedArticle;
    channel: FeedChannel | null;
    moreArticles: FeedArticle[];
    morePage: number;
    moreHasMore: boolean;
    selectedArticleId: number | null;
    listScrollBeforePost: number;
  };

  type FeedListSnapshot = {
    tab: FeedTab;
    dateFilter: FeedDateFilter;
    channelFilterId: number | null;
    articles: FeedArticle[];
    page: number;
    hasMore: boolean;
    loadState: LoadState;
    errorMsg: string;
    managed: EditorChannel[];
    /** Открытый пост — восстановить при возврате на /feed. */
    postView?: FeedPostViewSnapshot | null;
  };

  /** Тихое автообновление ленты: только новые посты сверху, без reload. */
  const FEED_AUTO_REFRESH_MS = 45_000;

  function FEED_VIEW_KEY() {
    return buildViewStateKey('/feed');
  }

  interface EditorChannel {
    id: number;
    title: string;
    avatar?: string | null;
    subscriber_count?: number;
    is_blog?: boolean;
  }

  /** По умолчанию открывается «Свежее». */
  let tab = $state<FeedTab>('latest');
  let dateFilter = $state<FeedDateFilter>(0);
  let channelFilterId = $state<number | null>(null);
  let subscriptions = $state<FeedChannel[]>([]);
  let articles = $state<FeedArticle[]>([]);
  let page = $state(0);
  let hasMore = $state(false);
  let loadState = $state<LoadState>('idle');
  let feedInitialized = $state(false);
  let loadingMore = $state(false);
  let errorMsg = $state('');
  let authed = $state(false);
  let managed = $state<EditorChannel[]>([]);
  let managedBusy = $state(false);
  let createBusy = $state(false);
  let blogCreateOpen = $state(false);
  let channelCreateOpen = $state(false);
  let autoRefreshBusy = false;
  let autoRefreshTimer: ReturnType<typeof setInterval> | null = null;
  /** Новые записи из тихого обновления: копим и показываем плашку, а не вставляем сразу. */
  let pendingNewArticles = $state<FeedArticle[]>([]);
  let pendingNewTab = $state<'latest' | 'my' | null>(null);
  let composerOpen = $state(false);
  let composerChannelId = $state<number | null>(null);
  let composerRepost = $state<FeedArticle | null>(null);
  let composerEdit = $state<FeedArticle | null>(null);
  let composerDraftId = $state<string | null>(null);
  let composerDraft = $state<FeedArticleDraft | null>(null);
  let composerIsSuggestion = $state(false);
  let drafts = $state<FeedArticleDraft[]>([]);
  let selfAvatarUrl = $state('');
  let sidebarChannel = $state<FeedChannel | null>(null);
  let sidebarSuggestionCount = $state(0);
  let suggestionsModalOpen = $state(false);
  let searchQuery = $state('');
  let listFilterQuery = $state('');
  let searchInputEl = $state<HTMLInputElement | null>(null);
  let searchArticles = $state<FeedArticle[]>([]);
  let searchChannels = $state<FeedChannel[]>([]);
  let searchBlogs = $state<FeedChannel[]>([]);
  let searchTags = $state<string[]>([]);
  let searchPage = $state(0);
  let searchHasMore = $state(false);
  let searchBusy = $state(false);
  let searchLoadState = $state<LoadState>('idle');
  let searchError = $state('');
  let searchFilter = $state<FeedSearchFilter>('all');
  let searchHistory = $state<string[]>(loadFeedSearchHistory());
  let searchHistoryTimer: ReturnType<typeof setTimeout> | null = null;
  let searchRequestId = 0;
  let lastSearchFetchedQuery = '';
  /** Десктопный динамический островок, плотность постов и адаптивная сетка */
  const desktopLayout = $derived(!isMobileMode());
  let postDensity = $state<FeedPostDensity>(loadFeedPostDensity());
  let feedRootEl = $state<HTMLDivElement | null>(null);
  let feedContainerWidth = $state(0);
  let feedPageWidth = $state(0);
  let channelsRailQuery = $state('');
  let peerArticles = $state<FeedArticle[]>([]);
  let peerPage = $state(0);
  let peerHasMore = $state(false);
  let peerLoadState = $state<LoadState>('idle');
  let peerLoadingMore = $state(false);
  let peerErrorMsg = $state('');
  let peerLoadedKey = '';
  let peerRequestId = 0;
  let dockSearchOpen = $state(false);
  let tabBeforeSearch = $state<FeedTab>('latest');
  let dockDateMenuOpen = $state(false);
  let dockDateMenuX = $state(0);
  let dockDateMenuY = $state(0);
  let dockManagedOpen = $state(false);
  let dockManagedX = $state(0);
  let dockManagedY = $state(0);
  let dockManagedAnchor = $state<HTMLElement | null>(null);
  let revealedBadgeTab = $state<FeedTab | null>('latest');
  let badgeRevealTimer: ReturnType<typeof setTimeout> | null = null;

  function togglePostDensity() {
    postDensity = postDensity === 'card' ? 'compact' : 'card';
    saveFeedPostDensity(postDensity);
  }
  /** Инкремент после mark-seen — чтобы точки обновились. */
  let lastSeenTick = $state(0);
  /** Инкремент после pin/unpin. */
  let pinTick = $state(0);
  /** Инкремент после записи в историю сайдбара. */
  let historyTick = $state(0);
  const HISTORY_PAGE_SIZE = 15;
  let historyVisibleCount = $state(HISTORY_PAGE_SIZE);
  /** Модалка всех подписок. */
  let allSubsOpen = $state(false);
  let historyArticles = $state<Record<number, FeedArticle>>({});
  let historyArticleBusy = $state<Record<number, boolean>>({});
  let subscribeBusyId = $state<number | null>(null);
  let selectedArticleId = $state<number | null>(null);
  let focusArticle = $state<FeedArticle | null>(null);
  let focusChannel = $state<FeedChannel | null>(null);
  let moreArticles = $state<FeedArticle[]>([]);
  let moreBusy = $state(false);
  let morePage = $state(0);
  let moreHasMore = $state(false);
  let spotlightArticle = $state<FeedArticle | null>(null);
  let moreRequestId = 0;
  /** Скролл ленты до открытия поста — восстанавливаем по «назад». */
  let listScrollBeforePost = 0;
  let feedHistoryApplying = false;
  let feedScrollStampTimer: ReturnType<typeof setTimeout> | null = null;
  let unregisterScrollKey: (() => void) | null = null;

  function currentFeedView(): FeedHistoryView {
    return {
      tab,
      channelId: channelFilterId,
      postId: focusArticle?.id ?? null,
      searchQuery: tab === 'search' ? searchQuery.trim() : '',
      scrollTop: readScrollTop(),
    };
  }

  /** Запомнить скролл текущего шага, прежде чем уйти на вкладку/канал/запись. */
  function stampCurrentFeedScroll() {
    if (feedHistoryApplying || isScrollRestorePending()) return;
    const existing = readFeedHistoryView();
    replaceFeedHistory({
      ...(existing ?? currentFeedView()),
      scrollTop: readScrollTop(),
    });
  }

  function scheduleFeedScrollStamp() {
    if (feedHistoryApplying || isScrollRestorePending()) return;
    if (feedScrollStampTimer) return;
    feedScrollStampTimer = setTimeout(() => {
      feedScrollStampTimer = null;
      stampCurrentFeedScroll();
    }, 120);
  }

  function restoreFeedScroll(top: number | null | undefined) {
    const scroll = Number(top ?? 0);
    if (scroll > 0) beginScrollRestore();
    void tick().then(() => {
      if (scroll > 0) {
        void restoreScrollTop(scroll, { maxWaitMs: 5000 });
      } else {
        scrollFeedToTop();
      }
    });
  }

  function commitFeedHistory(mode: 'push' | 'replace') {
    if (feedHistoryApplying) return;
    const view = currentFeedView();
    if (mode === 'replace') {
      replaceFeedHistory(view);
      return;
    }
    const existing = readFeedHistoryView();
    const next = { ...view, scrollTop: 0 };
    if (existing && feedHistoryViewEquals(existing, next)) return;
    pushFeedHistory(next);
  }

  function feedListSnapshot(): FeedListSnapshot {
    const postView: FeedPostViewSnapshot | null =
      focusArticle && focusChannel
        ? {
            article: focusArticle,
            channel: focusChannel,
            moreArticles,
            morePage,
            moreHasMore,
            selectedArticleId,
            listScrollBeforePost,
          }
        : null;
    return {
      tab,
      dateFilter,
      channelFilterId,
      articles,
      page,
      hasMore,
      loadState,
      errorMsg,
      managed,
      postView,
    };
  }

  function isFeedTab(value: unknown): value is FeedTab {
    return (
      value === 'my'
      || value === 'latest'
      || value === 'managed'
      || value === 'history'
      || value === 'drafts'
      || value === 'search'
    );
  }

  function historyMomentMs(at: number): number {
    return at > 1e12 ? at : at * 1000;
  }

  function historyDayKey(at: number): string {
    const d = new Date(historyMomentMs(at));
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  function historyDayLabel(at: number): string {
    const d = new Date(historyMomentMs(at));
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startThat = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startToday - startThat) / 86_400_000);
    if (diffDays === 0) return 'Сегодня';
    if (diffDays === 1) return 'Вчера';
    return d.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    });
  }

  function applyFeedListSnapshot(s: FeedListSnapshot) {
    tab = isFeedTab(s.tab) ? s.tab : 'latest';
    dateFilter = s.dateFilter;
    channelFilterId = s.channelFilterId;
    articles = s.articles;
    page = s.page;
    hasMore = s.hasMore;
    loadState = s.loadState;
    errorMsg = s.errorMsg;
    managed = s.managed;
  }

  /** Восстановить открытый пост. Если в истории ещё нет записи поста — push, чтобы «назад» вернул к списку. */
  function restorePostViewFromSnapshot(post: FeedPostViewSnapshot) {
    focusArticle = post.article;
    focusChannel = post.channel;
    moreArticles = post.moreArticles ?? [];
    morePage = post.morePage ?? 0;
    moreHasMore = !!post.moreHasMore;
    selectedArticleId = post.selectedArticleId ?? post.article.id;
    listScrollBeforePost = post.listScrollBeforePost ?? 0;
    spotlightArticle = null;
    moreBusy = false;
    const existingId = readFeedPostIdFromHistory();
    if (existingId === post.article.id) {
      return;
    }
    commitFeedHistory('push');
  }

  function readFeedPostIdFromHistory(): number | null {
    const id = readFeedHistoryView()?.postId;
    return id != null && id > 0 ? id : null;
  }

  function scrollFeedToTop() {
    resetScrollTop();
  }

  const popularIconHtml = `<span class="feed-popular-icon">${iconPopular(20)}</span>`;
  const dateOptions = $derived.by((): UiV2SelectOption[] =>
    FEED_DATE_OPTIONS.map((o) => ({
      value: String(o.id),
      label: o.label,
      icon: o.popular ? popularIconHtml : undefined,
    })),
  );
  const dateFilterAria = $derived.by(() => {
    const opt = FEED_DATE_OPTIONS.find((o) => o.id === dateFilter);
    if (!opt || !opt.popular) return 'Сортировка: последнее';
    return `Сортировка: популярно за ${opt.label.toLowerCase()}`;
  });

  const asideChannel = $derived(
    sidebarChannel
    ?? (channelFilterId != null
      ? (subscriptions.find((c) => c.id === channelFilterId) ?? null)
      : null),
  );

  /** Просмотр поста: выбранная запись + остальные посты канала/блога ниже. */
  const postViewActive = $derived(!!focusArticle && !!focusChannel);
  const moreFromTitle = $derived(
    focusChannel?.is_blog ? 'Ещё от пользователя' : 'Ещё от сообщества',
  );

  const mainTitle = $derived(
    postViewActive
      ? (focusChannel?.title?.trim()
        || (focusChannel?.is_blog ? 'Блог' : 'Канал'))
      : tab === 'search'
        ? 'Поиск'
        : tab === 'my'
          ? (channelFilterId != null
            ? (asideChannel?.title ?? subscriptions.find((c) => c.id === channelFilterId)?.title ?? 'Канал')
            : 'Моя лента')
          : tab === 'latest'
            ? 'Свежее'
          : tab === 'history'
            ? 'История'
            : tab === 'drafts'
              ? 'Черновики'
              : 'Управляемые каналы',
  );

  const searchNeedle = $derived(searchQuery.trim().toLowerCase());
  const viewEntryPoint = $derived.by((): ArticleEntryPoint => {
    if (postViewActive) return 'article';
    if (tab === 'search') return 'search';
    if (tab === 'latest') return 'latest';
    if (tab === 'my') return channelFilterId != null ? 'channel' : 'feed';
    return 'unknown';
  });
  const listFilterNeedle = $derived(listFilterQuery.trim().toLowerCase());
  /** Вкладка «Поиск» — API-поиск; на managed/history — локальный фильтр. */
  const searchMode = $derived(tab === 'search');
  const showDateFilter = $derived(
    tab === 'my' && !searchMode && !postViewActive,
  );

  const groupAsideChannel = $derived.by((): FeedChannel | null => {
    if (searchMode) return null;
    if (postViewActive && focusChannel && !focusChannel.is_blog) return focusChannel;
    if (
      tab === 'my'
      && !postViewActive
      && channelFilterId != null
      && asideChannel
      && !asideChannel.is_blog
    ) {
      return asideChannel;
    }
    return null;
  });
  const showGroupAside = $derived(groupAsideChannel != null);
  const userAsideChannel = $derived.by((): FeedChannel | null => {
    if (searchMode) return null;
    if (postViewActive && focusChannel?.is_blog) return focusChannel;
    return null;
  });
  const userAsideProfileId = $derived(
    Number(userAsideChannel?.blog_profile_id ?? focusArticle?.author?.id ?? 0),
  );
  const showUserAside = $derived(userAsideChannel != null);
  const showRightAside = $derived(showGroupAside || showUserAside);
  const hidePostSubscribe = $derived(showRightAside);

  function pageableContent(raw: unknown): unknown[] {
    if (!raw || typeof raw !== 'object') return [];
    const content = (raw as { content?: unknown }).content;
    return Array.isArray(content) ? content : [];
  }

  function pageableTotalPages(raw: unknown): number {
    if (!raw || typeof raw !== 'object') return 0;
    return Number((raw as { total_page_count?: number }).total_page_count ?? 0);
  }

  function normalizeTags(raw: unknown): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of pageableContent(raw)) {
      const tag = String(item ?? '').replace(/^#/, '').trim();
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tag);
    }
    return out;
  }

  function recordSearchHistory(raw: string) {
    const q = raw.trim();
    if (q.length < 2) return;
    const lower = q.toLowerCase();
    const next = [q, ...searchHistory.filter((item) => item.toLowerCase() !== lower)]
      .slice(0, FEED_SEARCH_HISTORY_MAX);
    searchHistory = next;
    saveFeedSearchHistory(next);
  }

  function removeSearchHistoryItem(item: string) {
    const lower = item.toLowerCase();
    const next = searchHistory.filter((q) => q.toLowerCase() !== lower);
    searchHistory = next;
    saveFeedSearchHistory(next);
  }

  function clearSearchHistory() {
    searchHistory = [];
    saveFeedSearchHistory([]);
  }

  function scheduleRecordSearchHistory(raw: string) {
    if (searchHistoryTimer) clearTimeout(searchHistoryTimer);
    const q = raw.trim();
    if (q.length < 2) return;
    searchHistoryTimer = setTimeout(() => {
      searchHistoryTimer = null;
      if (tab === 'search' && searchQuery.trim() === q && searchLoadState === 'ready') {
        recordSearchHistory(q);
      }
    }, 1100);
  }

  function formatCompactSubs(n: number): string {
    const val = Math.max(0, Math.floor(Number(n) || 0));
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
    if (val >= 10_000) return `${Math.round(val / 1_000)}K`;
    if (val >= 1_000) return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
    return String(val);
  }

  async function fetchSearch(query: string, nextPage: number, append: boolean): Promise<void> {
    const api = window.anixApi?.search?.feed;
    if (!api) {
      searchLoadState = 'error';
      searchError = 'API недоступно';
      return;
    }

    const requestId = ++searchRequestId;
    if (append) searchBusy = true;
    else {
      if (searchLoadState !== 'error') searchLoadState = 'loading';
      searchError = searchLoadState === 'error' ? searchError : '';
      searchFilter = 'all';
    }

    const apiQuery = query.replace(/^#+/, '').trim() || query;
    try {
      const res = await api(apiQuery, nextPage, 0);
      if (requestId !== searchRequestId) return;
      const list = withLocalSubscribeFlags(normalizeArticles(pageableContent(res?.articles)));
      if (!append) lastSearchFetchedQuery = query;
      searchArticles = append ? dedupeArticles([...searchArticles, ...list]) : dedupeArticles(list);
      searchChannels = nextPage === 0 ? normalizeChannels(pageableContent(res?.channels)) : searchChannels;
      searchBlogs = nextPage === 0 ? normalizeChannels(pageableContent(res?.blogs)) : searchBlogs;
      searchTags = nextPage === 0 ? normalizeTags(res?.tags) : searchTags;
      searchPage = nextPage;
      const totalPages = pageableTotalPages(res?.articles);
      searchHasMore = totalPages > 0 ? nextPage + 1 < totalPages : list.length >= 10;
      const empty =
        searchArticles.length === 0
        && searchChannels.length === 0
        && searchBlogs.length === 0
        && searchTags.length === 0;
      searchLoadState = empty ? 'empty' : 'ready';
      if (!empty && !append) {
        scheduleRecordSearchHistory(query);
      }
    } catch (err) {
      if (requestId !== searchRequestId) return;
      searchError = headlineFromLoadError(err);
      if (!append) {
        searchArticles = [];
        searchChannels = [];
        searchBlogs = [];
        searchTags = [];
        searchLoadState = 'error';
      }
    } finally {
      if (requestId === searchRequestId) searchBusy = false;
    }
  }

  function clearSearchResults() {
    searchRequestId += 1;
    if (searchHistoryTimer) {
      clearTimeout(searchHistoryTimer);
      searchHistoryTimer = null;
    }
    searchArticles = [];
    searchChannels = [];
    searchBlogs = [];
    searchTags = [];
    searchPage = 0;
    searchHasMore = false;
    searchBusy = false;
    searchLoadState = 'idle';
    searchError = '';
    searchFilter = 'all';
    lastSearchFetchedQuery = '';
  }

  const visibleArticles = $derived.by(() => {
    const base = searchMode ? searchArticles : articles;
    if (spotlightArticle && !base.some((a) => a.id === spotlightArticle!.id)) {
      return [spotlightArticle, ...base];
    }
    return base;
  });
  const visibleManaged = $derived(
    listFilterNeedle
      ? managed.filter((ch) => (ch.title || '').toLowerCase().includes(listFilterNeedle))
      : managed,
  );
  const visibleDrafts = $derived(
    listFilterNeedle
      ? drafts.filter((d) => {
          const hay = `${d.preview} ${d.channelId ?? ''}`.toLowerCase();
          return hay.includes(listFilterNeedle);
        })
      : drafts,
  );

  const pendingNewCount = $derived(pendingNewArticles.length);

  function draftDestinationTitle(draft: FeedArticleDraft): string {
    if (draft.channelId == null) return 'Канал не выбран';
    const ch = managed.find((c) => c.id === draft.channelId)
      ?? subscriptions.find((c) => c.id === draft.channelId);
    if (ch) return `${ch.is_blog ? 'Блог' : 'Канал'} · ${ch.title}`;
    return `Канал #${draft.channelId}`;
  }

  function normalizeArticles(raw: unknown): FeedArticle[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => {
        const a = item as FeedArticle;
        if (!a || typeof a !== 'object' || !(Number(a.id) > 0)) return null;
        if (!a.channel || typeof a.channel !== 'object') return a;
        return {
          ...a,
          channel: {
            ...a.channel,
            subscriber_count: channelSubscriberCount(a.channel),
          },
        };
      })
      .filter((a): a is FeedArticle => a != null);
  }

  function normalizeChannels(raw: unknown): FeedChannel[] {
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => {
        const c = item as FeedChannel & { lastArticleDate?: unknown };
        if (!c || typeof c !== 'object' || !(Number(c.id) > 0)) return null;
        return {
          ...c,
          is_subscribed: c.is_subscribed !== false,
          subscriber_count: channelSubscriberCount(c),
          last_article_date: normalizeLastArticleDate(
            c.last_article_date ?? c.lastArticleDate,
          ),
        };
      })
      .filter((c): c is FeedChannel => c != null);
  }

  function subscriptionIsFresh(ch: FeedChannel): boolean {
    void lastSeenTick;
    return channelHasNewArticles(ch.id, ch.last_article_date);
  }

  /** Непрочитанные с пином, непрочитанные, пины, остальные. */
  const displaySubscriptions = $derived.by(() => {
    void lastSeenTick;
    void pinTick;
    const pins = getSubscriptionPins();
    return sortSubscriptionsSmart(
      subscriptions,
      (ch) => channelHasNewArticles(ch.id, ch.last_article_date),
      pins,
    );
  });

  function isLocalSubscription(channelId: number): boolean {
    return subscriptions.some((c) => c.id === channelId);
  }

  const browseHistory = $derived.by(() => {
    void historyTick;
    return getFeedBrowseHistory();
  });

  type SidePreviewAvatar = {
    key: string;
    avatar?: string | null;
    is_blog?: boolean;
    title: string;
    fresh?: boolean;
  };

  const feedNavAvatars = $derived.by((): SidePreviewAvatar[] => {
    void lastSeenTick;
    return displaySubscriptions
      .filter((ch) => channelHasNewArticles(ch.id, ch.last_article_date))
      .slice(0, 3)
      .map((ch) => ({
        key: `sub-${ch.id}`,
        avatar: ch.avatar,
        is_blog: ch.is_blog,
        title: ch.title || `Канал #${ch.id}`,
        fresh: true,
      }));
  });

  const historyNavAvatars = $derived.by((): SidePreviewAvatar[] => {
    const seen = new Set<string>();
    const out: SidePreviewAvatar[] = [];
    for (const item of browseHistory) {
      const key =
        item.kind === 'channel'
          ? `ch-${item.id}`
          : item.channelId
            ? `ch-${item.channelId}`
            : `post-${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        avatar: item.avatar,
        is_blog: item.is_blog,
        title: item.title,
      });
      if (out.length >= 3) break;
    }
    return out;
  });

  function historyArticleSearchText(article: FeedArticle): string {
    const parts: string[] = [];
    if (article.channel?.title) parts.push(article.channel.title);
    if (article.author?.login) parts.push(article.author.login);
    const h = articleHeadline(article);
    if (h) parts.push(h);
    const preview = articlePreviewText(article, 1200);
    if (preview) parts.push(preview);
    const tags = articleTags(article, 20);
    for (const t of tags) {
      parts.push(t, `#${t}`);
    }
    const rp = article.repost_article;
    if (rp) {
      if (rp.channel?.title) parts.push(rp.channel.title);
      const rph = articleHeadline(rp);
      if (rph) parts.push(rph);
      const rpp = articlePreviewText(rp, 600);
      if (rpp) parts.push(rpp);
    }
    return parts.join(' ').toLowerCase();
  }

  function historyItemMatches(item: FeedBrowseHistoryItem, tokens: string[]): boolean {
    let haystack = (item.title ?? '').toLowerCase();
    if (item.kind === 'post') {
      const article = historyArticles[item.id];
      if (article) {
        haystack = `${haystack} ${historyArticleSearchText(article)}`;
      }
    }
    return tokens.every((tok) => haystack.includes(tok));
  }

  const historyItems = $derived.by(() => {
    const q = listFilterNeedle;
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const list = tokens.length > 0
      ? browseHistory.filter((item) => historyItemMatches(item, tokens))
      : browseHistory;
    return [...list].sort((a, b) => (b.at || 0) - (a.at || 0));
  });

  const shownHistory = $derived(historyItems.slice(0, historyVisibleCount));
  const historyHasMore = $derived(historyItems.length > historyVisibleCount);
  const historyGroups = $derived.by(() => {
    const groups: { key: string; label: string; items: FeedBrowseHistoryItem[] }[] = [];
    for (const item of shownHistory) {
      const key = historyDayKey(item.at);
      const last = groups[groups.length - 1];
      if (last && last.key === key) {
        last.items.push(item);
      } else {
        groups.push({ key, label: historyDayLabel(item.at), items: [item] });
      }
    }
    return groups;
  });

  const pinnedIdSet = $derived.by(() => {
    void pinTick;
    return new Set(getSubscriptionPins());
  });

  const canWriteChannel = $derived(
    channelFilterId != null && (
      managed.some((c) => c.id === channelFilterId)
      || !!asideChannel?.is_administrator_or_higher
    ),
  );

  const canSuggestChannel = $derived.by(() => {
    if (channelFilterId == null || !asideChannel || asideChannel.is_blog) return false;
    if (canWriteChannel) return false;
    return !!asideChannel.is_article_suggestion_enabled;
  });

  const showChannelSuggestUi = $derived(
    tab === 'my'
    && channelFilterId != null
    && !postViewActive
    && !searchMode
    && asideChannel != null
    && !asideChannel.is_blog
    && (canWriteChannel || canSuggestChannel),
  );

  const composePromptPlaceholder = $derived(
    canSuggestChannel
      ? 'Предложите запись…'
      : canWriteChannel
        ? 'Добавить запись…'
        : 'Расскажите о чём-нибудь…',
  );

  const showComposePrompt = $derived(
    authed
    && !postViewActive
    && !searchMode
    && (
      ((tab === 'my' || tab === 'latest') && channelFilterId == null)
      || (showChannelSuggestUi && (canSuggestChannel || canWriteChannel))
    ),
  );

  const showSuggestionsNav = $derived(
    showChannelSuggestUi
    && sidebarSuggestionCount > 0
    && (canWriteChannel || canSuggestChannel),
  );

  const isMainFeed = $derived(
    (tab === 'latest' || tab === 'my')
    && channelFilterId == null
    && !postViewActive
    && !searchMode,
  );

  const outerRightSpace = $derived(Math.max(0, (feedPageWidth - feedContainerWidth) / 2));

  /** Хватает ли ширины контейнера показывать «Свежее» + «Моя лента» вместе на одном экране. */
  const canTriMode = $derived(
    desktopLayout && authed && feedContainerWidth >= 780,
  );

  /** Главная ширина показывает «Свежее» + «Моя лента» рядом, если контейнер >= 780px. */
  const isTriMode = $derived(canTriMode && isMainFeed);

  /** «Каналы» вынесены за пределы основного контейнера справа, только когда хватает места вместе с обоими колёсами скролла. */
  const showChannelsRail = $derived(
    desktopLayout && isMainFeed && authed && outerRightSpace >= 324,
  );

  const isGroupPage = $derived(
    desktopLayout
    && tab === 'my'
    && channelFilterId != null
    && !postViewActive
    && !searchMode
    && asideChannel != null
    && !asideChannel.is_blog,
  );

  const showFeedSubs = $derived(
    tab === 'my'
    && !postViewActive
    && !searchMode
    && !(desktopLayout && (showChannelsRail || isGroupPage)),
  );

  const feedSubsItems = $derived.by(() =>
    displaySubscriptions.map((ch) => ({
      id: ch.id,
      title: ch.title || `Канал #${ch.id}`,
      avatar: channelAvatarUrl(ch.avatar),
      isBlog: !!ch.is_blog,
      fresh: subscriptionIsFresh(ch),
      pinned: pinnedIdSet.has(ch.id),
    })),
  );

  const filteredRailSubs = $derived.by(() => {
    const q = channelsRailQuery.trim().toLowerCase();
    if (!q) return feedSubsItems;
    return feedSubsItems.filter((item) => item.title.toLowerCase().includes(q));
  });

  const peerFeedKind = $derived<'my' | 'latest'>(tab === 'latest' ? 'my' : 'latest');

  const latestColArticles = $derived(tab === 'latest' ? visibleArticles : peerArticles);
  const latestColState = $derived(tab === 'latest' ? loadState : peerLoadState);
  const latestColError = $derived(tab === 'latest' ? errorMsg : peerErrorMsg);
  const latestColHasMore = $derived(tab === 'latest' ? hasMore : peerHasMore);
  const latestColLoadingMore = $derived(tab === 'latest' ? loadingMore : peerLoadingMore);

  const myColArticles = $derived(tab === 'my' ? visibleArticles : peerArticles);
  const myColState = $derived(tab === 'my' ? loadState : peerLoadState);
  const myColError = $derived(tab === 'my' ? errorMsg : peerErrorMsg);
  const myColHasMore = $derived(tab === 'my' ? hasMore : peerHasMore);
  const myColLoadingMore = $derived(tab === 'my' ? loadingMore : peerLoadingMore);

  const currentDateLabel = $derived(
    FEED_DATE_OPTIONS.find((o) => o.id === dateFilter)?.label ?? 'Последнее',
  );

  const subsLoading = $derived(
    authed && displaySubscriptions.length === 0 && loadState === 'loading',
  );

  const composerChannels = $derived(
    managed.map((ch) => ({
      id: ch.id,
      title: ch.title || (ch.is_blog ? `Блог #${ch.id}` : `Канал #${ch.id}`),
      avatar: ch.avatar,
      is_blog: ch.is_blog,
    })),
  );

  function rememberBrowseChannel(channel: FeedChannel | null | undefined) {
    const id = Number(channel?.id ?? 0);
    if (!(id > 0)) return;
    pushFeedBrowseChannel(channel);
    historyTick += 1;
  }

  function rememberBrowsePost(article: FeedArticle | null | undefined) {
    if (!article?.id) return;
    pushFeedBrowsePost(article);
    historyTick += 1;
  }

  function onHistoryItemClick(item: FeedBrowseHistoryItem) {
    if (item.kind === 'channel') {
      openChannelFeed(item.id);
      return;
    }
    void selectArticleById(item.id);
  }

  async function loadHistoryArticles(ids: number[]): Promise<void> {
    const unique = [...new Set(ids.filter((id) => id > 0))];
    const missing = unique.filter((id) => !historyArticles[id] && !historyArticleBusy[id]);
    if (missing.length === 0) return;
    const nextBusy: Record<number, boolean> = { ...historyArticleBusy };
    for (const id of missing) nextBusy[id] = true;
    historyArticleBusy = nextBusy;

    await Promise.all(missing.map(async (id) => {
      try {
        const res = await window.anixApi?.article?.info?.(id);
        const full = (res?.article ?? null) as FeedArticle | null;
        if (full?.id) {
          historyArticles = { ...historyArticles, [id]: full };
        }
      } catch {
        /* запись могла быть удалена */
      } finally {
        const busy = { ...historyArticleBusy };
        delete busy[id];
        historyArticleBusy = busy;
      }
    }));
  }

  function loadMoreHistory() {
    historyVisibleCount = Math.min(historyItems.length, historyVisibleCount + HISTORY_PAGE_SIZE);
  }

  function markSubscriptionSeen(ch: FeedChannel | undefined | null) {
    if (!ch?.id) return;
    markChannelArticlesSeen(ch.id, ch.last_article_date ?? 0);
    lastSeenTick += 1;
  }

  function channelIsSubscribed(channelId: number, flag?: boolean | null): boolean {
    if (!(channelId > 0)) return flag === true;
    if (subscriptions.some((c) => c.id === channelId)) return true;
    return flag === true;
  }

  function mergeChannelSubscribeFlag(ch: FeedChannel): FeedChannel {
    return {
      ...ch,
      is_subscribed: channelIsSubscribed(ch.id, ch.is_subscribed),
    };
  }

  function withLocalSubscribeFlags(list: FeedArticle[]): FeedArticle[] {
    return list.map((a) => {
      const ch = a.channel;
      if (!ch?.id) return a;
      const subscribed = channelIsSubscribed(ch.id, ch.is_subscribed);
      if (subscribed === !!ch.is_subscribed) return a;
      return { ...a, channel: { ...ch, is_subscribed: subscribed } };
    });
  }

  function withFocusChannel(list: FeedArticle[]): FeedArticle[] {
    const ch = focusChannel;
    if (!ch?.id) return list;
    const subscribed = channelIsSubscribed(ch.id, ch.is_subscribed);
    return list.map((a) => ({
      ...a,
      channel: a.channel
        ? {
            ...ch,
            ...a.channel,
            is_subscribed: channelIsSubscribed(a.channel.id, a.channel.is_subscribed ?? subscribed),
          }
        : { ...ch, is_subscribed: subscribed },
    }));
  }

  async function loadFocusChannel(channelId: number, fallback?: FeedChannel | null): Promise<void> {
    if (!(channelId > 0)) {
      focusChannel = fallback ? mergeChannelSubscribeFlag(fallback) : null;
      return;
    }
    focusChannel = fallback?.id === channelId
      ? mergeChannelSubscribeFlag(fallback)
      : focusChannel?.id === channelId
        ? mergeChannelSubscribeFlag(focusChannel)
        : (fallback ? mergeChannelSubscribeFlag(fallback) : null);
    try {
      const res = await window.anixApi?.channel?.info?.(channelId);
      const ch = (res?.channel ?? null) as FeedChannel | null;
      if (ch?.id) focusChannel = mergeChannelSubscribeFlag(ch);
      else if (fallback?.id) focusChannel = mergeChannelSubscribeFlag(fallback);
    } catch {
      if (fallback?.id) focusChannel = mergeChannelSubscribeFlag(fallback);
    }
  }

  async function loadMoreFromChannel(
    channelId: number,
    excludeId: number,
    page = 0,
    append = false,
  ): Promise<void> {
    const req = ++moreRequestId;
    moreBusy = true;
    try {
      const res = await window.anixApi?.channel?.articles?.(channelId, page);
      if (req !== moreRequestId) return;
      const raw = withFocusChannel(
        normalizeArticles(res?.content).filter((a) => a.id !== excludeId),
      );
      const seen = new Set(append ? moreArticles.map((a) => a.id) : []);
      const list = raw.filter((a) => {
        if (seen.has(a.id)) return false;
        seen.add(a.id);
        return true;
      });
      moreArticles = append ? [...moreArticles, ...list] : list;
      morePage = page;
      const totalPages = Number(res?.total_page_count ?? 0);
      moreHasMore = totalPages > 0 ? page + 1 < totalPages : list.length >= 10;
    } catch {
      if (req !== moreRequestId) return;
      if (!append) moreArticles = [];
      moreHasMore = false;
    } finally {
      if (req === moreRequestId) moreBusy = false;
    }
  }

  function discardPostView() {
    moreRequestId += 1;
    selectedArticleId = null;
    focusArticle = null;
    focusChannel = null;
    moreArticles = [];
    moreBusy = false;
    morePage = 0;
    moreHasMore = false;
    spotlightArticle = null;
  }

  function persistFeedSnapshot() {
    saveViewStateWithScroll(FEED_VIEW_KEY(), feedListSnapshot());
  }

  function restoreListScrollAfterPost() {
    restoreFeedScroll(listScrollBeforePost);
  }

  /** Выход из поста — те же кнопки «Назад»/«Вперёд», что и для страниц. */
  function exitPostViewToFeed() {
    goBack();
  }

  async function applyFeedHistoryView(view: FeedHistoryView) {
    feedHistoryApplying = true;
    try {
      const nextTab = isFeedTab(view.tab) ? view.tab : 'latest';
      const nextChannel = nextTab === 'my' && view.channelId != null && view.channelId > 0
        ? view.channelId
        : null;
      const nextPost = view.postId != null && view.postId > 0 ? view.postId : null;
      const nextSearch = nextTab === 'search' ? String(view.searchQuery ?? '').trim() : '';
      const tabChanged = tab !== nextTab;
      const channelChanged = (channelFilterId ?? null) !== nextChannel;
      const searchChanged = (tab === 'search' ? searchQuery.trim() : '') !== nextSearch;
      const storedScroll = Number(view.scrollTop ?? 0);
      const closingPost = !nextPost && postViewActive && !tabChanged && !channelChanged && !searchChanged;
      const targetScroll = storedScroll > 0
        ? storedScroll
        : (closingPost ? listScrollBeforePost : 0);

      if (tabChanged || channelChanged || searchChanged) {
        allSubsOpen = false;
        if (!nextPost) discardPostView();
        tab = nextTab;
        channelFilterId = nextChannel;
        if (nextTab === 'history') historyVisibleCount = HISTORY_PAGE_SIZE;
        if (nextTab === 'search') {
          searchQuery = nextSearch;
        } else {
          searchQuery = '';
          clearSearchResults();
        }
        if (nextTab !== 'managed' && nextTab !== 'history' && nextTab !== 'drafts') {
          listFilterQuery = '';
        }
        void loadSidebarChannel(nextChannel);
        await reload();
      } else if (!nextPost && postViewActive) {
        discardPostView();
        persistFeedSnapshot();
      }

      if (nextPost && focusArticle?.id !== nextPost) {
        await selectArticleById(nextPost, 'none');
      }
      restoreFeedScroll(nextPost ? (view.scrollTop ?? 0) : targetScroll);
    } finally {
      feedHistoryApplying = false;
    }
  }

  function onFeedPopState() {
    if (getPath() !== '/feed') return;
    const view = readFeedHistoryView();
    if (!view) {
      if (postViewActive) {
        discardPostView();
        persistFeedSnapshot();
        restoreListScrollAfterPost();
      }
      return;
    }
    void applyFeedHistoryView(view);
  }

  function clearArticleFocus() {
    if (!postViewActive) return;
    discardPostView();
    persistFeedSnapshot();
    replaceFeedHistory(currentFeedView());
  }

  function onHistoryBack(e: Event) {
    if (!postViewActive) return;
    if (readFeedHistoryView()?.postId) return;
    e.preventDefault();
    discardPostView();
    persistFeedSnapshot();
    restoreListScrollAfterPost();
  }

  /** Повторный клик по «Лента» в сайдбаре: «Свежее», без открытого поста. */
  function resetFeedToHome() {
    allSubsOpen = false;
    stampCurrentFeedScroll();
    if (postViewActive) {
      discardPostView();
      persistFeedSnapshot();
    }
    const needReload = tab !== 'latest' || channelFilterId != null || (loadState === 'idle' && articles.length === 0);
    tab = 'latest';
    channelFilterId = null;
    listFilterQuery = '';
    if (searchQuery) {
      searchQuery = '';
      clearSearchResults();
    }
    void loadSidebarChannel(null);
    scrollFeedToTop();
    if (needReload) void reload();
    commitFeedHistory('push');
  }

  function collapseSelectedComments() {
    selectedArticleId = null;
  }

  async function selectArticle(article: FeedArticle, historyMode?: 'push' | 'replace' | 'none') {
    const id = Number(article.id);
    if (!(id > 0)) return;

    const entering = !postViewActive;
    const samePost = focusArticle?.id === id;
    const mode = historyMode ?? (entering ? 'push' : (samePost ? 'none' : 'replace'));

    if (entering && mode !== 'none') {
      stampCurrentFeedScroll();
      listScrollBeforePost = readScrollTop();
      saveViewStateWithScroll(FEED_VIEW_KEY(), feedListSnapshot());
    }

    if (!samePost) trackArticleEvent('open', id, entering ? viewEntryPoint : 'article');
    focusArticle = article;
    selectedArticleId = id;

    const inList =
      articles.some((a) => a.id === id)
      || searchArticles.some((a) => a.id === id);
    spotlightArticle = inList ? null : article;

    const ch = article.channel ?? focusChannel;
    const channelId = Number(ch?.id ?? 0);
    rememberBrowsePost(article);
    if (!samePost) {
      focusChannel = ch;
      moreArticles = [];
      morePage = 0;
      moreHasMore = false;
      if (channelId > 0) {
        void loadFocusChannel(channelId, ch);
        void loadMoreFromChannel(channelId, id, 0, false);
      } else {
        moreBusy = false;
      }
    } else if (channelId > 0 && moreArticles.length === 0 && !moreBusy) {
      void loadMoreFromChannel(channelId, id, 0, false);
    }

    if (mode === 'push') {
      commitFeedHistory(entering && !readFeedHistoryView()?.postId ? 'push' : 'replace');
    } else if (mode === 'replace') {
      commitFeedHistory('replace');
    }

    await tick();
    scrollFeedToTop();
  }

  async function selectArticleById(articleId: number, historyMode?: 'push' | 'replace' | 'none') {
    const id = Number(articleId);
    if (!(id > 0)) return;
    const existing =
      focusArticle?.id === id
        ? focusArticle
        : moreArticles.find((a) => a.id === id)
          ?? articles.find((a) => a.id === id)
          ?? searchArticles.find((a) => a.id === id)
          ?? historyArticles[id]
          ?? (spotlightArticle?.id === id ? spotlightArticle : null);
    if (existing) {
      await selectArticle(existing, historyMode);
      return;
    }
    try {
      const res = await window.anixApi?.article?.info?.(id);
      const full = (res?.article ?? null) as FeedArticle | null;
      if (full?.id) await selectArticle(full, historyMode);
    } catch {
      /* deep link без записи — игнор */
    }
  }

  function loadMoreFocusChannel() {
    const channelId = Number(focusChannel?.id ?? 0);
    const excludeId = Number(focusArticle?.id ?? 0);
    if (!(channelId > 0) || !moreHasMore || moreBusy) return;
    void loadMoreFromChannel(channelId, excludeId, morePage + 1, true);
  }

  async function loadSidebarChannel(channelId: number | null): Promise<void> {
    if (channelId == null || channelId <= 0) {
      sidebarChannel = null;
      sidebarSuggestionCount = 0;
      suggestionsModalOpen = false;
      return;
    }
    try {
      const res = await window.anixApi?.channel?.info?.(channelId);
      const ch = (res?.channel ?? null) as FeedChannel | null;
      sidebarSuggestionCount = Math.max(0, Number(res?.suggestion_count ?? 0));
      sidebarChannel = ch?.id
        ? mergeChannelSubscribeFlag(ch)
        : (subscriptions.find((c) => c.id === channelId) ?? null);
      if (desktopLayout && sidebarChannel?.is_blog && channelFilterId === channelId) {
        const blogTarget = sidebarChannel;
        channelFilterId = null;
        sidebarChannel = null;
        void openChannelDestination(blogTarget);
        void reload();
      }
    } catch {
      sidebarSuggestionCount = 0;
      sidebarChannel = subscriptions.find((c) => c.id === channelId) ?? null;
    }
  }

  async function loadSubscriptions(): Promise<void> {
    if (!authed || !window.anixApi?.channel?.subscriptions) {
      subscriptions = [];
      return;
    }
    try {
      const res = await window.anixApi.channel.subscriptions(0, { sort: 1 });
      subscriptions = normalizeChannels(res?.content);
    } catch {
      subscriptions = [];
    }
  }

  function patchChannelSubscribe(list: FeedChannel[], channelId: number, next: boolean): FeedChannel[] {
    return list.map((ch) => (
      ch.id === channelId ? { ...ch, is_subscribed: next } : ch
    ));
  }

  function patchChannelMuted(channelId: number, muted: boolean) {
    const patchCh = (ch: FeedChannel | null): FeedChannel | null => (
      ch && ch.id === channelId ? { ...ch, is_muted: muted } : ch
    );
    sidebarChannel = patchCh(sidebarChannel);
    if (focusChannel?.id === channelId) {
      focusChannel = { ...focusChannel, is_muted: muted };
    }
    subscriptions = subscriptions.map((ch) => (
      ch.id === channelId ? { ...ch, is_muted: muted } : ch
    ));
    if (muted) {
      articles = articles.filter((a) => a.channel?.id !== channelId);
      searchArticles = searchArticles.filter((a) => a.channel?.id !== channelId);
      moreArticles = moreArticles.filter((a) => a.channel?.id !== channelId);
    }
  }

  /** Канал отредактирован в настройках — обновить везде, где он показан. */
  function patchChannelInfo(channelId: number, patch: Partial<FeedChannel>) {
    const merge = <T extends FeedChannel | null | undefined>(ch: T): T => (
      ch && ch.id === channelId ? { ...ch, ...patch } : ch
    );
    sidebarChannel = merge(sidebarChannel);
    focusChannel = merge(focusChannel);
    subscriptions = subscriptions.map((ch) => merge(ch));
    const patchArticle = (a: FeedArticle): FeedArticle => (
      a.channel?.id === channelId ? { ...a, channel: { ...a.channel, ...patch } } : a
    );
    articles = articles.map(patchArticle);
    moreArticles = moreArticles.map(patchArticle);
    if (focusArticle) focusArticle = patchArticle(focusArticle);
    managed = managed.map((ch) => (
      ch.id === channelId
        ? {
            ...ch,
            ...(patch.title != null ? { title: patch.title } : {}),
            ...(patch.avatar != null ? { avatar: patch.avatar } : {}),
          }
        : ch
    ));
  }

  async function fetchPage(nextPage: number, append: boolean): Promise<void> {
    if (tab === 'search') {
      const q = searchQuery.trim();
      if (!q) {
        clearSearchResults();
        loadState = 'idle';
        hasMore = false;
        articles = [];
        return;
      }
      await fetchSearch(q, nextPage, append);
      return;
    }

    if (tab === 'history') {
      loadState = historyItems.length === 0 ? 'empty' : 'ready';
      hasMore = false;
      articles = [];
      return;
    }

    if (tab === 'drafts') {
      drafts = loadFeedDrafts();
      loadState = drafts.length === 0 ? 'empty' : 'ready';
      hasMore = false;
      articles = [];
      return;
    }

    const api = window.anixApi?.feed;
    if (!api) {
      loadState = 'error';
      errorMsg = 'API недоступно';
      return;
    }

    if (tab === 'managed') {
      if (!get(authReady)) {
        loadState = 'loading';
        return;
      }
      if (!authed) {
        loadState = 'need-auth';
        managed = [];
        return;
      }
      if (append) return;
      if (loadState !== 'error') loadState = 'loading';
      errorMsg = loadState === 'error' ? errorMsg : '';
      managedBusy = true;
      try {
        const res = await window.anixApi?.channel?.editorAll?.();
        const list = Array.isArray(res?.channels) ? res.channels : [];
        managed = list.filter((c): c is EditorChannel => !!c && Number(c.id) > 0);
        loadState = managed.length === 0 ? 'empty' : 'ready';
      } catch (err) {
        errorMsg = headlineFromLoadError(err);
        managed = [];
        loadState = 'error';
      } finally {
        managedBusy = false;
      }
      return;
    }

    if (tab === 'my' && channelFilterId == null) {
      if (!get(authReady)) {
        loadState = 'loading';
        return;
      }
      if (!authed) {
        loadState = 'need-auth';
        articles = [];
        hasMore = false;
        return;
      }
    }

    if (append) loadingMore = true;
    else if (loadState !== 'error') {
      loadState = 'loading';
      errorMsg = '';
    }

    try {
      let res: { content?: unknown; total_page_count?: number } | null | undefined;
      res = tab === 'my'
        ? await api.my(nextPage, {
            date: dateFilter,
            ...(channelFilterId != null ? { channelId: channelFilterId } : {}),
          })
        : await api.latest(nextPage);
      const list = withLocalSubscribeFlags(normalizeArticles(res?.content)).map((a) => (
        channelFilterId != null
          ? {
              ...a,
              channel: a.channel
                ? { ...a.channel, id: a.channel.id || channelFilterId }
                : a.channel,
            }
          : a
      ));
      articles = append ? dedupeArticles([...articles, ...list]) : dedupeArticles(list);
      page = nextPage;
      const totalPages = Number(res?.total_page_count ?? 0);
      hasMore = totalPages > 0
        ? nextPage + 1 < totalPages
        : list.length >= 10;
      loadState = articles.length === 0 ? 'empty' : 'ready';
    } catch (err) {
      errorMsg = headlineFromLoadError(err);
      if (!append) {
        articles = [];
        loadState = 'error';
      }
    } finally {
      loadingMore = false;
    }
  }

  async function fetchPeerPage(kind: 'my' | 'latest', nextPage: number, append: boolean): Promise<void> {
    const api = window.anixApi?.feed;
    if (!api) {
      peerLoadState = 'error';
      peerErrorMsg = 'API недоступно';
      return;
    }
    const reqId = ++peerRequestId;
    if (append) peerLoadingMore = true;
    else {
      peerLoadState = 'loading';
      peerErrorMsg = '';
    }
    try {
      const res = kind === 'my'
        ? await api.my(nextPage, { date: dateFilter })
        : await api.latest(nextPage);
      if (reqId !== peerRequestId) return;
      const list = withLocalSubscribeFlags(normalizeArticles(res?.content));
      peerArticles = append ? dedupeArticles([...peerArticles, ...list]) : dedupeArticles(list);
      peerPage = nextPage;
      const totalPages = Number(res?.total_page_count ?? 0);
      peerHasMore = totalPages > 0 ? nextPage + 1 < totalPages : list.length >= 10;
      peerLoadState = peerArticles.length === 0 ? 'empty' : 'ready';
      peerLoadedKey = `${kind}|${kind === 'my' ? dateFilter : 0}`;
    } catch (err) {
      if (reqId !== peerRequestId) return;
      peerErrorMsg = headlineFromLoadError(err);
      if (!append) {
        peerArticles = [];
        peerLoadState = 'error';
      }
    } finally {
      if (reqId === peerRequestId) peerLoadingMore = false;
    }
  }

  function loadMorePeer() {
    if (!peerHasMore || peerLoadingMore || peerLoadState === 'loading') return;
    void fetchPeerPage(peerFeedKind, peerPage + 1, true);
  }

  function loadMoreLatestCol() {
    if (tab === 'latest') loadMore();
    else loadMorePeer();
  }

  function loadMoreMyCol() {
    if (tab === 'my') loadMore();
    else loadMorePeer();
  }

  $effect(() => {
    if (!feedInitialized || postViewActive) return;
    if (tab !== 'latest' && tab !== 'my') return;
    if (tab === 'my' && channelFilterId == null && !authed) return;
    if (loadState === 'idle' && articles.length === 0) {
      void fetchPage(0, false);
    }
  });

  $effect(() => {
    if (!isTriMode || !authed) return;
    const kind = peerFeedKind;
    const key = `${kind}|${kind === 'my' ? dateFilter : 0}`;
    if (peerLoadedKey === key && (peerLoadState === 'ready' || peerLoadState === 'empty' || peerLoadState === 'loading')) {
      return;
    }
    peerLoadedKey = key;
    void fetchPeerPage(kind, 0, false);
  });

  function loadMore() {
    if (searchMode) {
      if (!searchHasMore || searchBusy || searchLoadState === 'loading') return;
      void fetchSearch(searchQuery.trim(), searchPage + 1, true);
      return;
    }
    if (!hasMore || loadingMore || loadState === 'loading') return;
    void fetchPage(page + 1, true);
  }

  async function reload() {
    clearPendingNew();
    if (postViewActive && focusChannel?.id && focusArticle?.id) {
      scrollFeedToTop();
      void loadFocusChannel(focusChannel.id, focusChannel);
      void loadMoreFromChannel(focusChannel.id, focusArticle.id, 0, false);
      return;
    }
    if (tab === 'search') {
      scrollFeedToTop();
      const q = searchQuery.trim();
      if (!q) {
        clearSearchResults();
        loadState = 'idle';
        return;
      }
      await fetchSearch(q, 0, false);
      return;
    }
    if (tab === 'history') {
      historyVisibleCount = HISTORY_PAGE_SIZE;
      scrollFeedToTop();
      loadState = historyItems.length === 0 ? 'empty' : 'ready';
      return;
    }
    if (tab === 'drafts') {
      drafts = loadFeedDrafts();
      scrollFeedToTop();
      loadState = drafts.length === 0 ? 'empty' : 'ready';
      return;
    }
    scrollFeedToTop();
    page = 0;
    await fetchPage(0, false);
  }

  function canSoftRefreshFeed(): boolean {
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (postViewActive) return false;
    if (tab !== 'my' && tab !== 'latest') return false;
    if (loadState !== 'ready' && loadState !== 'empty') return false;
    if (loadingMore || autoRefreshBusy) return false;
    if (tab === 'my' && channelFilterId == null && !authed) return false;
    return !!window.anixApi?.feed;
  }

  /** Подтянуть первую страницу и вставить только новые записи сверху — без сброса списка/скролла. */
  async function softRefreshFeed(): Promise<void> {
    if (!canSoftRefreshFeed()) return;
    const api = window.anixApi?.feed;
    if (!api) return;

    const refreshTab = tab;
    const refreshChannelId = channelFilterId;
    const refreshDate = dateFilter;
    autoRefreshBusy = true;
    try {
      const res = refreshTab === 'my'
        ? await api.my(0, {
            date: refreshDate,
            ...(refreshChannelId != null ? { channelId: refreshChannelId } : {}),
          })
        : await api.latest(0);

      if (tab !== refreshTab || channelFilterId !== refreshChannelId || dateFilter !== refreshDate) {
        return;
      }
      if (postViewActive || (loadState !== 'ready' && loadState !== 'empty')) return;

      const list = withLocalSubscribeFlags(normalizeArticles(res?.content)).map((a) => (
        refreshChannelId != null
          ? {
              ...a,
              channel: a.channel
                ? { ...a.channel, id: a.channel.id || refreshChannelId }
                : a.channel,
            }
          : a
      ));

      if (articles.length === 0) {
        if (list.length === 0) return;
        articles = list;
        page = 0;
        const totalPages = Number(res?.total_page_count ?? 0);
        hasMore = totalPages > 0 ? 1 < totalPages : list.length >= 10;
        loadState = 'ready';
        return;
      }

      const known = new Set(articles.map((a) => a.id));
      const fresh = list.filter((a) => !known.has(a.id));
      if (fresh.length === 0) return;

      // Не двигаем список под пользователем: копим и показываем плашку «Новые записи».
      queueNewArticles(fresh, refreshTab);
    } catch {
      /* тихо: автообновление не должно шуметь ошибками */
    } finally {
      autoRefreshBusy = false;
    }
  }

  /** Запомнить новые записи для плашки (без вставки в список и без сдвига скролла). */
  function queueNewArticles(list: FeedArticle[], sourceTab: 'latest' | 'my'): void {
    const known = new Set([...articles.map((a) => a.id), ...pendingNewArticles.map((a) => a.id)]);
    const fresh = list.filter((a) => !known.has(a.id));
    if (fresh.length === 0) return;
    pendingNewTab = sourceTab;
    pendingNewArticles = [...fresh, ...pendingNewArticles];
  }

  function clearPendingNew(): void {
    if (pendingNewArticles.length > 0) pendingNewArticles = [];
    pendingNewTab = null;
  }

  /** Клик по плашке: вставить накопленные записи сверху и вернуться к началу ленты. */
  function showPendingNew(): void {
    const fresh = pendingNewArticles;
    const sourceTab = pendingNewTab;
    pendingNewArticles = [];
    pendingNewTab = null;
    if (fresh.length === 0) return;
    if (sourceTab && sourceTab !== tab) return;
    const known = new Set(articles.map((a) => a.id));
    const next = fresh.filter((a) => !known.has(a.id));
    if (next.length === 0) return;
    articles = [...next, ...articles];
    if (loadState === 'empty') loadState = 'ready';
    scrollFeedToTop();
  }

  function startFeedAutoRefresh() {
    stopFeedAutoRefresh();
    autoRefreshTimer = setInterval(() => {
      void softRefreshFeed();
    }, FEED_AUTO_REFRESH_MS);
  }

  function stopFeedAutoRefresh() {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
  }

  function onTabChange(id: FeedTab) {
    if (id === 'my' && !authed && !requireAuth()) return;
    if (id === 'managed' && !authed && !requireAuth()) return;
    if (allSubsOpen) allSubsOpen = false;
    dockDateMenuOpen = false;
    dockManagedOpen = false;
    if (id !== 'search') {
      tabBeforeSearch = id;
      dockSearchOpen = false;
    }
    if (id === tab && postViewActive) {
      exitPostViewToFeed();
      return;
    }
    if (id === tab && !postViewActive && (id !== 'my' || channelFilterId == null)) {
      if ((id === 'latest' || id === 'my') && pendingNewCount > 0) {
        showPendingNew();
        return;
      }
      scrollFeedToTop();
      if (id === 'search') focusSearchInput();
      return;
    }
    stampCurrentFeedScroll();
    if (postViewActive) {
      discardPostView();
      persistFeedSnapshot();
    }
    const leavingSearch = tab === 'search' && id !== 'search';
    tab = id;
    channelFilterId = null;
    if (id === 'history') historyVisibleCount = HISTORY_PAGE_SIZE;
    if (leavingSearch) {
      searchQuery = '';
      clearSearchResults();
    }
    if (id !== 'managed' && id !== 'history' && id !== 'drafts') {
      listFilterQuery = '';
    }
    void loadSidebarChannel(null);
    scrollFeedToTop();
    void reload();
    if (id === 'search') {
      if (desktopLayout) dockSearchOpen = true;
      void tick().then(() => focusSearchInput());
    }
    commitFeedHistory('push');
  }

  function focusSearchInput() {
    searchInputEl?.focus();
  }

  function enterSearchTab(initialQuery?: string) {
    dockDateMenuOpen = false;
    dockManagedOpen = false;
    if (tab !== 'search') {
      tabBeforeSearch = tab;
    }
    if (typeof initialQuery === 'string') {
      searchQuery = initialQuery;
    }
    if (tab === 'search') {
      if (desktopLayout) dockSearchOpen = true;
      focusSearchInput();
      return;
    }
    stampCurrentFeedScroll();
    if (postViewActive) {
      discardPostView();
      persistFeedSnapshot();
    }
    tab = 'search';
    channelFilterId = null;
    if (desktopLayout) dockSearchOpen = true;
    void loadSidebarChannel(null);
    scrollFeedToTop();
    void tick().then(() => focusSearchInput());
    commitFeedHistory('push');
  }

  function openDockDateMenu(e: MouseEvent, anchorEl: HTMLButtonElement) {
    e.stopPropagation();
    dockManagedOpen = false;
    if (dockDateMenuOpen) {
      dockDateMenuOpen = false;
      return;
    }
    const r = anchorEl.getBoundingClientRect();
    dockDateMenuX = r.left + r.width / 2;
    dockDateMenuY = r.bottom + 8;
    dockDateMenuOpen = true;
  }

  function toggleDockManagedMenu(e: MouseEvent, anchorEl: HTMLButtonElement) {
    e.stopPropagation();
    if (!authed && !requireAuth()) return;
    dockDateMenuOpen = false;
    if (dockManagedOpen) {
      dockManagedOpen = false;
      return;
    }
    const r = anchorEl.getBoundingClientRect();
    dockManagedX = r.left + r.width / 2;
    dockManagedY = r.bottom + 8;
    dockManagedAnchor = anchorEl;
    dockManagedOpen = true;
    void ensureManagedLoaded();
  }

  const dockDateMenuItems = $derived<UiV2PopupMenuItem[]>(
    FEED_DATE_OPTIONS.map((o) => ({
      id: String(o.id),
      label: o.label,
      icon: o.popular ? popularIconHtml : undefined,
      type: 'radio',
      checked: dateFilter === o.id,
    })),
  );

  function handleFeedKeydown(e: KeyboardEvent) {
    if (!desktopLayout) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyF') {
      if (composerOpen || allSubsOpen || suggestionsModalOpen || blogCreateOpen || channelCreateOpen) return;
      e.preventDefault();
      dockDateMenuOpen = false;
      if ((tab === 'managed' || tab === 'history' || tab === 'drafts') && !postViewActive) {
        dockSearchOpen = true;
      } else {
        enterSearchTab();
      }
    }
  }

  function onDateChange(value: string) {
    const n = Number(value) as FeedDateFilter;
    if (!Number.isFinite(n)) return;
    clearArticleFocus();
    allSubsOpen = false;
    dateFilter = n;
    if (tab === 'my') {
      scrollFeedToTop();
      void reload();
    } else if (isTriMode) {
      peerLoadedKey = '';
      void fetchPeerPage('my', 0, false);
    }
  }

  function exitGroupView() {
    if (channelFilterId == null) return;
    stampCurrentFeedScroll();
    channelFilterId = null;
    void loadSidebarChannel(null);
    scrollFeedToTop();
    void reload();
    commitFeedHistory('push');
  }

  function openAllSubscriptions() {
    if (!authed && !requireAuth()) return;
    allSubsOpen = true;
  }

  function closeAllSubscriptions() {
    allSubsOpen = false;
  }

  async function selectSubscription(
    channelId: number | null,
    toggle = true,
    hint?: DirectoryChannel,
  ) {
    if (!authed && !requireAuth()) return;
    allSubsOpen = false;
    if (channelId != null) {
      let known: FeedChannel | null =
        subscriptions.find((c) => c.id === channelId)
        ?? (sidebarChannel?.id === channelId ? sidebarChannel : null)
        ?? searchBlogs.find((c) => c.id === channelId)
        ?? searchChannels.find((c) => c.id === channelId)
        ?? (managed.find((c) => c.id === channelId) as FeedChannel | undefined)
        ?? null;
      if (!known && hint) {
        known = {
          id: hint.id,
          title: hint.title,
          avatar: hint.avatar ?? undefined,
          is_blog: !!hint.isBlog,
          blog_profile_id: hint.blogProfileId ?? undefined,
        };
      }
      if (!known) {
        try {
          const res = await window.anixApi?.channel?.info?.(channelId);
          const info = (res?.channel ?? null) as FeedChannel | null;
          if (info?.id) known = mergeChannelSubscribeFlag(info);
        } catch {
          /* ignore */
        }
      }
      if (known?.is_blog) {
        markSubscriptionSeen(known);
        rememberBrowseChannel(known);
        void openChannelDestination(known);
        return;
      }
    }
    stampCurrentFeedScroll();
    if (postViewActive) {
      discardPostView();
      persistFeedSnapshot();
    }
    tab = 'my';
    if (channelId == null) {
      channelFilterId = null;
      void loadSidebarChannel(null);
      scrollFeedToTop();
      void reload();
      commitFeedHistory('push');
      return;
    }
    const nextId = toggle && channelFilterId === channelId ? null : channelId;
    channelFilterId = nextId;
    if (nextId != null) {
      const ch = subscriptions.find((c) => c.id === nextId) ?? null;
      markSubscriptionSeen(ch);
      if (ch) {
        rememberBrowseChannel(ch);
        if (!subscriptions.some((c) => c.id === ch.id)) {
          subscriptions = [...subscriptions, { ...ch, is_subscribed: true }];
        }
      }
    }
    void loadSidebarChannel(nextId);
    scrollFeedToTop();
    void reload();
    commitFeedHistory('push');
  }

  /** Открыть ленту канала/блога на этой же странице (блог пользователя — сразу профиль на первом посте). */
  async function openChannelFeed(channelId: number, forceInline = false) {
    if (!(channelId > 0)) return;
    if (!forceInline) {
      let known: FeedChannel | null =
        subscriptions.find((c) => c.id === channelId)
        ?? (sidebarChannel?.id === channelId ? sidebarChannel : null)
        ?? searchBlogs.find((c) => c.id === channelId)
        ?? searchChannels.find((c) => c.id === channelId)
        ?? (managed.find((c) => c.id === channelId) as FeedChannel | undefined)
        ?? null;
      if (!known) {
        try {
          const res = await window.anixApi?.channel?.info?.(channelId);
          const info = (res?.channel ?? null) as FeedChannel | null;
          if (info?.id) known = mergeChannelSubscribeFlag(info);
        } catch {
          /* ignore */
        }
      }
      if (known?.is_blog) {
        markSubscriptionSeen(known);
        rememberBrowseChannel(known);
        void openChannelDestination(known);
        return;
      }
    }
    if (!feedHistoryApplying) stampCurrentFeedScroll();
    if (postViewActive) {
      discardPostView();
      persistFeedSnapshot();
    }
    tab = 'my';
    channelFilterId = channelId;
    markSubscriptionSeen(subscriptions.find((c) => c.id === channelId));
    void loadSidebarChannel(channelId).then(() => {
      const ch =
        sidebarChannel?.id === channelId
          ? sidebarChannel
          : subscriptions.find((c) => c.id === channelId)
            ?? null;
      rememberBrowseChannel(
        ch ?? { id: channelId, title: `Канал #${channelId}` },
      );
    });
    scrollFeedToTop();
    void reload();
    commitFeedHistory('push');
  }

  async function openChannelDestination(ch: FeedChannel) {
    const channelId = Number(ch.id ?? 0);
    if (!(channelId > 0)) return;

    if (ch.is_blog) {
      let profileId = Number(ch.blog_profile_id ?? 0);
      if (!(profileId > 0)) {
        try {
          const res = await window.anixApi?.channel?.info?.(channelId);
          const info = (res?.channel ?? null) as FeedChannel | null;
          profileId = Number(info?.blog_profile_id ?? 0);
          if (info?.id && sidebarChannel?.id === channelId) {
            sidebarChannel = { ...sidebarChannel, ...info };
          }
        } catch {
          /* ignore */
        }
      }
      if (profileId > 0) {
        openProfilePanel(profileId, { login: ch.title, scrollToPosts: true });
        return;
      }
      showToast('Профиль блога недоступен', 'err');
      return;
    }

    openChannelFeed(channelId);
  }

  function onOpenArticle(article: FeedArticle) {
    void selectArticle(article);
  }

  function onOpenChannel(channelId: number) {
    const fromArticles =
      articles.find((a) => a.channel?.id === channelId)?.channel
      ?? peerArticles.find((a) => a.channel?.id === channelId)?.channel
      ?? searchArticles.find((a) => a.channel?.id === channelId)?.channel
      ?? moreArticles.find((a) => a.channel?.id === channelId)?.channel
      ?? null;
    const ch =
      fromArticles
      ?? (focusChannel?.id === channelId ? focusChannel : null)
      ?? (sidebarChannel?.id === channelId ? sidebarChannel : null)
      ?? subscriptions.find((c) => c.id === channelId)
      ?? searchChannels.find((c) => c.id === channelId)
      ?? searchBlogs.find((c) => c.id === channelId)
      ?? null;
    if (ch) {
      void openChannelDestination(ch);
      return;
    }
    openChannelFeed(channelId);
  }

  async function onVoteArticle(article: FeedArticle, nextVote: 0 | 1 | 2) {
    if (!window.anixApi?.article?.vote) return;
    const prevVote = normalizeArticleVote(article.vote);
    if (prevVote === nextVote) return;
    const patch = (list: FeedArticle[]) =>
      list.map((a) => (a.id === article.id ? applyArticleVote(a, nextVote) : a));
    const unpatch = (list: FeedArticle[]) =>
      list.map((a) => (a.id === article.id ? applyArticleVote(a, prevVote) : a));
    articles = patch(articles);
    peerArticles = patch(peerArticles);
    searchArticles = patch(searchArticles);
    moreArticles = patch(moreArticles);
    if (focusArticle?.id === article.id) focusArticle = applyArticleVote(focusArticle, nextVote);
    if (spotlightArticle?.id === article.id) spotlightArticle = applyArticleVote(spotlightArticle, nextVote);
    try {
      await window.anixApi.article.vote(article.id, nextVote);
    } catch (err) {
      articles = unpatch(articles);
      peerArticles = unpatch(peerArticles);
      searchArticles = unpatch(searchArticles);
      moreArticles = unpatch(moreArticles);
      if (focusArticle?.id === article.id) focusArticle = applyArticleVote(focusArticle, prevVote);
      if (spotlightArticle?.id === article.id) spotlightArticle = applyArticleVote(spotlightArticle, prevVote);
      if (handleBanError(err, 'votes')) return;
      errorMsg = String(err);
    }
  }

  async function onSubscribeChannel(channelId: number, nextSubscribed: boolean) {
    if (!authed && !requireAuth()) return;
    const api = window.anixApi?.channel;
    if (!api?.subscribe || !api.unsubscribe) return;

    const prevArticles = articles;
    const prevPeerArticles = peerArticles;
    const prevSearch = searchArticles;
    const prevSearchChannels = searchChannels;
    const prevSearchBlogs = searchBlogs;
    const prevSubs = subscriptions;
    const prevFocus = focusChannel;
    const prevSidebar = sidebarChannel;
    const prevMore = moreArticles;
    const prevFocusArticle = focusArticle;
    const prevSpotlight = spotlightArticle;
    subscribeBusyId = channelId;

    const patchArticleChannel = (a: FeedArticle): FeedArticle => {
      if (a.channel?.id !== channelId) return a;
      return { ...a, channel: applyChannelSubscribe(a.channel, nextSubscribed) };
    };

    const prevSubEntry = subscriptions.find((c) => c.id === channelId) ?? null;

    articles = articles.map(patchArticleChannel);
    peerArticles = peerArticles.map(patchArticleChannel);
    searchArticles = searchArticles.map(patchArticleChannel);
    moreArticles = moreArticles.map(patchArticleChannel);
    if (focusArticle?.channel?.id === channelId) {
      focusArticle = {
        ...focusArticle,
        channel: applyChannelSubscribe(focusArticle.channel!, nextSubscribed),
      };
    }
    if (spotlightArticle) spotlightArticle = patchArticleChannel(spotlightArticle);
    searchChannels = searchChannels.map((c) => (c.id === channelId ? applyChannelSubscribe(c, nextSubscribed) : c));
    searchBlogs = searchBlogs.map((c) => (c.id === channelId ? applyChannelSubscribe(c, nextSubscribed) : c));
    if (sidebarChannel?.id === channelId) {
      sidebarChannel = applyChannelSubscribe(sidebarChannel, nextSubscribed);
    } else if (channelFilterId === channelId && prevSubEntry) {
      sidebarChannel = applyChannelSubscribe(prevSubEntry, nextSubscribed);
    }
    if (focusChannel?.id === channelId) {
      focusChannel = applyChannelSubscribe(focusChannel, nextSubscribed);
    }
    if (nextSubscribed) {
      const fromArticle =
        (sidebarChannel?.id === channelId ? sidebarChannel : null)
        ?? (focusChannel?.id === channelId ? focusChannel : null)
        ?? articles.find((a) => a.channel?.id === channelId)?.channel
        ?? peerArticles.find((a) => a.channel?.id === channelId)?.channel
        ?? searchArticles.find((a) => a.channel?.id === channelId)?.channel
        ?? moreArticles.find((a) => a.channel?.id === channelId)?.channel
        ?? searchChannels.find((c) => c.id === channelId)
        ?? searchBlogs.find((c) => c.id === channelId);
      if (fromArticle && !subscriptions.some((c) => c.id === channelId)) {
        subscriptions = [...subscriptions, { ...fromArticle, is_subscribed: true }];
      } else {
        subscriptions = subscriptions.map((c) =>
          c.id === channelId ? applyChannelSubscribe(c, true) : c,
        );
      }
    } else {
      subscriptions = subscriptions.filter((c) => c.id !== channelId);
      const fromContext =
        sidebarChannel?.id === channelId
          ? sidebarChannel
          : focusChannel?.id === channelId
            ? focusChannel
            : null;
      if (fromContext) rememberBrowseChannel({ ...fromContext, is_subscribed: false });
    }

    try {
      const res = nextSubscribed
        ? await api.subscribe(channelId)
        : await api.unsubscribe(channelId);
      const code = Number((res as { code?: number } | undefined)?.code ?? 0);
      // 0 = ok; subscribe: 2 = уже подписан; unsubscribe: 2 = уже не подписан
      const ok = code === 0 || code === 2;
      if (!ok) {
        const target =
          articles.find((a) => a.channel?.id === channelId)?.channel
          ?? moreArticles.find((a) => a.channel?.id === channelId)?.channel
          ?? focusChannel
          ?? subscriptions.find((c) => c.id === channelId);
        const isBlog = !!target?.is_blog;
        let msg: string;
        if (nextSubscribed) {
          if (code === 3) msg = 'Достигнут лимит подписок';
          else if (isBlog && code === 1) {
            msg = 'Anixart сейчас не принимает подписки на блоги (ошибка API)';
          } else {
            msg = `Не удалось подписаться (код ${code})`;
          }
        } else if (isBlog && code === 1) {
          msg = 'Anixart сейчас не принимает отписки от блогов (ошибка API)';
        } else {
          msg = `Не удалось отписаться (код ${code})`;
        }
        throw new Error(msg);
      }
      if (nextSubscribed) {
        void loadSubscriptions();
      }
    } catch (err) {
      articles = prevArticles;
      peerArticles = prevPeerArticles;
      searchArticles = prevSearch;
      searchChannels = prevSearchChannels;
      searchBlogs = prevSearchBlogs;
      subscriptions = prevSubs;
      focusChannel = prevFocus;
      sidebarChannel = prevSidebar;
      moreArticles = prevMore;
      focusArticle = prevFocusArticle;
      spotlightArticle = prevSpotlight;
      const msg = err instanceof Error ? err.message : String(err);
      showToast(msg || 'Ошибка подписки', 'err');
      errorMsg = msg;
    } finally {
      subscribeBusyId = null;
    }
  }

  function onArticleRemove(articleId: number) {
    articles = articles.filter((a) => a.id !== articleId);
    peerArticles = peerArticles.filter((a) => a.id !== articleId);
    searchArticles = searchArticles.filter((a) => a.id !== articleId);
    moreArticles = moreArticles.filter((a) => a.id !== articleId);
    if (spotlightArticle?.id === articleId) spotlightArticle = null;
    if (focusArticle?.id === articleId) {
      const next = moreArticles[0] ?? null;
      if (next) void selectArticle(next);
      else clearArticleFocus();
    }
  }

  function onArticleChange(next: FeedArticle) {
    articles = articles.map((a) => (a.id === next.id ? next : a));
    peerArticles = peerArticles.map((a) => (a.id === next.id ? next : a));
    searchArticles = searchArticles.map((a) => (a.id === next.id ? next : a));
    moreArticles = moreArticles.map((a) => (a.id === next.id ? next : a));
    if (spotlightArticle?.id === next.id) spotlightArticle = next;
    if (focusArticle?.id === next.id) focusArticle = next;
  }

  async function ensureManagedLoaded(): Promise<void> {
    if (!authed || managed.length > 0 || managedBusy) return;
    managedBusy = true;
    try {
      const res = await window.anixApi?.channel?.editorAll?.();
      const list = Array.isArray(res?.channels) ? res.channels : [];
      managed = list.filter((c): c is EditorChannel => !!c && Number(c.id) > 0);
    } catch {
      /* ignore — композер покажет empty */
    } finally {
      managedBusy = false;
    }
  }

  async function loadSelfAvatar(): Promise<void> {
    if (!authed || !window.anixApi?.profile?.self) {
      selfAvatarUrl = '';
      return;
    }
    try {
      const res = await window.anixApi.profile.self();
      const avatar = String(res?.profile?.avatar ?? '').trim();
      selfAvatarUrl = avatar ? (resolveCdnAssetUrl(avatar) || avatar) : '';
    } catch {
      selfAvatarUrl = '';
    }
  }

  function refreshDrafts() {
    drafts = loadFeedDrafts();
    if (tab === 'drafts') {
      loadState = drafts.length === 0 ? 'empty' : 'ready';
    }
  }

  async function openComposer(
    preferredChannelId?: number | null,
    repost?: FeedArticle | null,
    draftId?: string | null,
    opts?: { isSuggestion?: boolean; editArticle?: FeedArticle | null },
  ) {
    if (!authed && !requireAuth()) return;
    const suggestion = !!opts?.isSuggestion;
    let editArticle = opts?.editArticle ?? null;
    if (editArticle) {
      editArticle = await resolveFeedArticleForEdit(editArticle);
    }
    composerIsSuggestion = suggestion;
    if (!suggestion && !editArticle) await ensureManagedLoaded();

    let targetId = preferredChannelId
      ?? (editArticle ? Number(editArticle.channel?.id ?? 0) || null : null)
      ?? channelFilterId
      ?? (managed[0]?.id ?? null);

    let channelsForComposer = composerChannels;
    if (suggestion) {
      const ch = asideChannel
        ?? subscriptions.find((c) => c.id === targetId)
        ?? null;
      const id = Number(ch?.id ?? targetId ?? 0);
      if (!(id > 0) || !ch || ch.is_blog || !ch.is_article_suggestion_enabled) {
        showToast('Предложения записей недоступны в этом канале', 'err');
        composerIsSuggestion = false;
        return;
      }
      targetId = id;
      channelsForComposer = [{
        id,
        title: ch.title || `Канал #${id}`,
        avatar: ch.avatar,
        is_blog: false,
      }];
    } else if (editArticle?.channel?.id) {
      const chId = Number(editArticle.channel.id);
      const existing = channelsForComposer.find((c) => c.id === chId);
      if (!existing) {
        channelsForComposer = [
          {
            id: chId,
            title: editArticle.channel.title || `Канал #${chId}`,
            avatar: editArticle.channel.avatar,
            is_blog: !!editArticle.channel.is_blog,
          },
          ...channelsForComposer,
        ];
      }
      targetId = chId;
    }

    composerChannelId = targetId;
    composerEdit = suggestion ? null : editArticle;
    composerRepost = suggestion || editArticle ? null : (repost ?? null);
    composerDraftId = editArticle ? null : (draftId ?? null);
    composerDraft = editArticle ? null : (draftId ? getFeedDraft(draftId) : null);
    if (composerDraft && composerChannelId == null) {
      composerChannelId = composerDraft.channelId;
    }
    const opened = await openFeedComposerWindow({
      channelId: composerChannelId,
      draftId: composerDraftId,
      repostArticle: composerRepost,
      editArticle: composerEdit,
      channels: channelsForComposer,
      isSuggestion: suggestion,
    });
    if (opened) {
      composerOpen = false;
      return;
    }
    // В Electron всегда отдельное окно; overlay — только без IPC (веб).
    if (window.electron?.openComposerWindow) {
      showToast('Не удалось открыть окно редактора', 'err');
      return;
    }
    composerOpen = true;
  }

  function closeComposer() {
    composerOpen = false;
    composerRepost = null;
    composerEdit = null;
    composerDraftId = null;
    composerDraft = null;
    composerIsSuggestion = false;
  }

  async function resumeDraft(id: string) {
    const draft = getFeedDraft(id);
    if (!draft) {
      refreshDrafts();
      return;
    }
    await openComposer(draft.channelId, draft.repostArticle, draft.id);
  }

  function removeDraft(id: string) {
    deleteFeedDraft(id);
    refreshDrafts();
  }

  async function onArticlePublished(articleId: number, channelId: number) {
    const wasSuggestion = composerIsSuggestion;
    composerIsSuggestion = false;
    if (wasSuggestion) {
      if (channelId > 0) void loadSidebarChannel(channelId);
      if (channelFilterId === channelId) {
        void reload();
      } else {
        openChannelFeed(channelId);
      }
      return;
    }
    if (articleId > 0) {
      await selectArticleById(articleId);
      return;
    }
    openChannelFeed(channelId);
  }

  const managedBlog = $derived(managed.find((c) => !!c.is_blog) ?? null);

  function openBlogCreate() {
    void openBlogCreateAsync();
  }

  async function openBlogCreateAsync() {
    if (!authed && !requireAuth()) return;
    createBusy = true;
    try {
      await ensureManagedLoaded();
      const existingId = await findSelfBlogChannelId(managed);
      if (existingId != null) {
        showToast('Профиль уже улучшен', 'ok');
        if (!managed.some((c) => c.id === existingId)) {
          await ensureManagedLoaded();
        }
        openChannelFeed(existingId);
        return;
      }
      blogCreateOpen = true;
    } finally {
      createBusy = false;
    }
  }

  function openChannelCreate() {
    if (!authed && !requireAuth()) return;
    if (!managedBlog) {
      openBlogCreate();
      return;
    }
    channelCreateOpen = true;
  }

  async function onChannelCreated(newId: number) {
    createBusy = true;
    try {
      await ensureManagedLoaded();
      if (tab === 'managed') await reload();
      else {
        const resAll = await window.anixApi?.channel?.editorAll?.();
        const list = Array.isArray(resAll?.channels) ? resAll.channels : [];
        managed = list.filter((c): c is EditorChannel => !!c && Number(c.id) > 0);
      }
      if (newId > 0) {
        openChannelFeed(newId);
        void openComposer(newId);
      }
    } finally {
      createBusy = false;
    }
  }

  async function onBlogCreated(newId: number) {
    createBusy = true;
    errorMsg = '';
    try {
      await ensureManagedLoaded();
      if (tab === 'managed') await reload();
      else {
        const resAll = await window.anixApi?.channel?.editorAll?.();
        const list = Array.isArray(resAll?.channels) ? resAll.channels : [];
        managed = list.filter((c): c is EditorChannel => !!c && Number(c.id) > 0);
      }
      if (newId > 0) {
        openChannelFeed(newId);
        void openComposer(newId);
      }
    } catch (err) {
      errorMsg = String(err);
    } finally {
      createBusy = false;
    }
  }

  function applySearchTag(tag: string) {
    const q = tag.replace(/^#/, '').trim();
    if (!q) return;
    stampCurrentFeedScroll();
    recordSearchHistory(q);
    searchQuery = q;
    if (desktopLayout) dockSearchOpen = true;
    if (tab !== 'search') enterSearchTab(q);
    else commitFeedHistory('push');
  }

  function applySearchHistoryQuery(q: string) {
    const clean = q.trim();
    if (!clean) return;
    recordSearchHistory(clean);
    searchQuery = clean;
    if (desktopLayout) dockSearchOpen = true;
    if (tab !== 'search') enterSearchTab(clean);
    else commitFeedHistory('push');
  }

  function applyFeedSearchFromRoute(detailQ?: string) {
    const q = String(detailQ ?? getSearchParams().get('q') ?? '').trim();
    if (!q) return;
    const wasSearch = tab === 'search';
    const sameQuery = searchQuery.trim() === q;
    if (wasSearch && sameQuery) {
      if (desktopLayout) dockSearchOpen = true;
      return;
    }
    stampCurrentFeedScroll();
    if (postViewActive) {
      discardPostView();
      persistFeedSnapshot();
    }
    if (tab !== 'search') tabBeforeSearch = tab;
    tab = 'search';
    channelFilterId = null;
    searchQuery = q;
    if (desktopLayout) dockSearchOpen = true;
    void loadSidebarChannel(null);
    scrollFeedToTop();
    const urlQ = String(getSearchParams().get('q') ?? '').trim();
    commitFeedHistory(urlQ === q ? 'replace' : 'push');
  }

  const quickSearchChannels = $derived.by((): Array<{
    id: number;
    title: string;
    avatar: string;
    is_blog: boolean;
  }> => {
    const seen = new Set<number>();
    const out: Array<{ id: number; title: string; avatar: string; is_blog: boolean }> = [];
    for (const ch of displaySubscriptions) {
      if (out.length >= 8) break;
      if (seen.has(ch.id)) continue;
      seen.add(ch.id);
      out.push({
        id: ch.id,
        title: ch.title || (ch.is_blog ? `Блог #${ch.id}` : `Канал #${ch.id}`),
        avatar: channelAvatarUrl(ch.avatar),
        is_blog: !!ch.is_blog,
      });
    }
    if (out.length < 8) {
      void historyTick;
      for (const h of getFeedBrowseHistory()) {
        if (out.length >= 8) break;
        if (h.kind !== 'channel' || seen.has(h.id)) continue;
        seen.add(h.id);
        out.push({
          id: h.id,
          title: h.title,
          avatar: channelAvatarUrl(h.avatar),
          is_blog: !!h.is_blog,
        });
      }
    }
    return out;
  });

  const searchFilterCounts = $derived({
    all: searchArticles.length + searchChannels.length + searchBlogs.length,
    articles: searchArticles.length,
    channels: searchChannels.length,
    blogs: searchBlogs.length,
  });

  $effect(() => {
    const cur = tab;
    if (badgeRevealTimer) {
      clearTimeout(badgeRevealTimer);
      badgeRevealTimer = null;
    }
    if (revealedBadgeTab === cur) return;
    revealedBadgeTab = null;
    badgeRevealTimer = setTimeout(() => {
      revealedBadgeTab = cur;
      badgeRevealTimer = null;
    }, 240);
  });

  $effect(() => {
    if (!desktopLayout) {
      titlebarPageDock.set(null);
      return;
    }
    const currentTab = tab;
    const inPost = postViewActive;
    const inGroup = isGroupPage;
    const tri = isTriMode;
    const unifiedFeedTab = canTriMode;
    const channelsRailOn = showChannelsRail;
    const density = postDensity;
    const isAuthed = authed;
    const isLocalFilter = (currentTab === 'managed' || currentTab === 'history' || currentTab === 'drafts') && !inPost;
    const searchOpen = dockSearchOpen;
    const curQuery = isLocalFilter ? listFilterQuery : searchQuery;
    const hasQuery = !!curQuery.trim();
    const curDateFilter = dateFilter;
    const curDateAria = dateFilterAria;
    const dateMenuOpen = dockDateMenuOpen;
    const managedMenuOpen = dockManagedOpen;
    const draftsCount = drafts.length;
    const showDraftsBadge = revealedBadgeTab === 'drafts' && draftsCount > 0;

    if (currentTab === 'managed') {
      tab = 'latest';
      return;
    }

    const dockTabs: Array<{
      id: string;
      label: string;
      badge?: number;
      dividerBefore?: boolean;
    }> = unifiedFeedTab
      ? [
          { id: 'feed', label: 'Лента' },
          { id: 'history', label: 'История', dividerBefore: true },
          { id: 'drafts', label: 'Черновики', badge: showDraftsBadge ? draftsCount : undefined },
        ]
      : [
          { id: 'latest', label: 'Свежее' },
          { id: 'my', label: 'Моя лента' },
          { id: 'history', label: 'История', dividerBefore: true },
          { id: 'drafts', label: 'Черновики', badge: showDraftsBadge ? draftsCount : undefined },
        ];

    const searchShortcut = shortcutLabel('F');
    const searchPlaceholder = isLocalFilter
      ? (currentTab === 'managed'
        ? 'Поиск среди управляемых каналов…'
        : currentTab === 'drafts'
          ? 'Поиск среди черновиков…'
          : 'Поиск в истории просмотров…')
      : 'Поиск записей, каналов, блогов и #тегов…';

    const actions: TitleBarPageDockAction[] = [];

    if (inPost) {
      actions.push({
        id: 'back',
        label: 'Назад к ленте',
        icon: shellIconBack(16),
        position: 'left',
        onClick: () => exitPostViewToFeed(),
      });
    } else if (inGroup) {
      actions.push({
        id: 'back-group',
        label: 'Назад к ленте',
        icon: shellIconBack(16),
        position: 'left',
        onClick: () => exitGroupView(),
      });
    }

    actions.push({
      id: 'search',
      label: isLocalFilter
        ? `Фильтр списка (${searchShortcut})`
        : `Поиск по ленте (${searchShortcut})`,
      icon: shellIconSearch(15),
      position: 'left',
      active: currentTab === 'search' || hasQuery,
      accentDot: hasQuery || currentTab === 'search',
      onClick: () => {
        dockDateMenuOpen = false;
        dockManagedOpen = false;
        if (isLocalFilter) {
          dockSearchOpen = true;
        } else {
          enterSearchTab();
        }
      },
    });

    if (isLocalFilter && hasQuery) {
      actions.push({
        id: 'search-global',
        label: `Искать «${curQuery.trim()}» по всей ленте`,
        icon: iconFlame(15),
        position: 'right',
        keepInSearch: true,
        onClick: () => {
          const q = listFilterQuery.trim();
          listFilterQuery = '';
          enterSearchTab(q);
        },
      });
    }

    const canToggleDensity = !inPost && (
      currentTab === 'latest'
      || currentTab === 'my'
      || currentTab === 'search'
      || currentTab === 'history'
    );
    if (canToggleDensity) {
      actions.push({
        id: 'density',
        label: density === 'compact' ? 'Обычный вид' : 'Компактный вид',
        icon: density === 'compact' ? iconLayoutGrid(15) : iconLayoutList(15),
        position: 'right',
        active: density === 'compact',
        onClick: () => togglePostDensity(),
      });
    }

    if (currentTab === 'my' && !tri && !inPost && !inGroup) {
      actions.push({
        id: 'date-filter',
        label: curDateAria,
        icon: iconArrowUpDown(15),
        position: 'right',
        active: dateMenuOpen || curDateFilter !== 0,
        accentDot: curDateFilter !== 0,
        ariaHaspopup: 'menu',
        ariaExpanded: dateMenuOpen,
        onClick: (e, el) => openDockDateMenu(e, el),
      });
    }

    if (isAuthed) {
      actions.push({
        id: 'managed',
        label: 'Мои каналы и блоги',
        icon: iconUsers(15),
        position: 'right',
        active: managedMenuOpen,
        ariaHaspopup: 'menu',
        ariaExpanded: managedMenuOpen,
        onClick: (e, el) => toggleDockManagedMenu(e, el),
      });
    }

    if (isAuthed && !inPost && !inGroup && (currentTab === 'latest' || currentTab === 'my')) {
      actions.push({
        id: 'compose',
        label: canSuggestChannel ? 'Предложить запись' : 'Написать запись',
        icon: iconPencil(15),
        position: 'right',
        onClick: () => void openComposer(
          channelFilterId,
          null,
          null,
          { isSuggestion: canSuggestChannel },
        ),
      });
    }

    // Стрелка вверх в доке: есть накопленные новые записи — показываем их.
    if (
      pendingNewCount > 0
      && !inPost
      && !inGroup
      && (currentTab === 'latest' || currentTab === 'my')
    ) {
      actions.push({
        id: 'new-posts',
        label: `Новые записи: ${pendingNewCount}`,
        icon: iconArrowUp(15),
        position: 'right',
        badge: pendingNewCount,
        onClick: () => showPendingNew(),
      });
    }

    const activeDockTab = currentTab === 'search'
      ? undefined
      : unifiedFeedTab && (currentTab === 'latest' || currentTab === 'my')
        ? 'feed'
        : currentTab;

    titlebarPageDock.set({
      pageTitle: 'Лента',
      search: {
        open: searchOpen,
        value: curQuery,
        placeholder: searchPlaceholder,
        onOpenChange: (open) => {
          dockSearchOpen = open;
          if (!open && tab === 'search' && !searchQuery.trim()) {
            const target = tabBeforeSearch === 'search' ? 'latest' : tabBeforeSearch;
            onTabChange(target);
          }
        },
        onInput: (val) => {
          if (isLocalFilter) {
            listFilterQuery = val;
          } else {
            searchQuery = val;
            if (tab !== 'search') enterSearchTab(val);
          }
        },
        onClear: () => {
          if (isLocalFilter) {
            listFilterQuery = '';
          } else {
            searchQuery = '';
            clearSearchResults();
          }
        },
      },
      tabs: dockTabs,
      activeTabId: activeDockTab,
      onSelectTab: (id) => {
        dockDateMenuOpen = false;
        dockManagedOpen = false;
        // Клик по «Ленте» в верхнем доке: сначала показать накопленные новые записи.
        if ((id === 'feed' || id === 'latest') && pendingNewCount > 0) {
          showPendingNew();
          return;
        }
        if (id === 'feed') {
          if (postViewActive) exitPostViewToFeed();
          else if (tab !== 'latest' && tab !== 'my') onTabChange('latest');
          else if (channelFilterId != null) exitGroupView();
          else scrollFeedToTop();
          return;
        }
        onTabChange(id as FeedTab);
      },
      actions,
    });
  });

  $effect(() => {
    const q = searchQuery.trim();
    const currentTab = tab;
    if (currentTab !== 'search') {
      clearSearchResults();
      return;
    }
    if (!q) {
      clearSearchResults();
      loadState = 'idle';
      return;
    }
    if (q === lastSearchFetchedQuery && (searchLoadState === 'ready' || searchLoadState === 'empty')) {
      return;
    }
    const handle = setTimeout(() => {
      if (q === lastSearchFetchedQuery && (searchLoadState === 'ready' || searchLoadState === 'empty')) {
        return;
      }
      void fetchSearch(q, 0, false);
    }, 320);
    return () => clearTimeout(handle);
  });

  $effect(() => {
    if (tab !== 'history') return;
    const source = listFilterNeedle ? browseHistory : shownHistory;
    const ids = source
      .filter((item) => item.kind === 'post')
      .map((item) => item.id);
    void loadHistoryArticles(ids);
  });

  onMount(() => {
    refreshDrafts();
    unregisterScrollKey = registerActiveScrollKey(() => FEED_VIEW_KEY());

    const scrollEl = getScrollContainer();
    const onFeedScroll = () => scheduleFeedScrollStamp();
    scrollEl?.addEventListener('scroll', onFeedScroll, { passive: true });

    const onRefreshPage = () => {
      void reload();
    };
    const onFeedSearch = ((e: CustomEvent<{ q?: string }>) => {
      applyFeedSearchFromRoute(e.detail?.q);
      scrollFeedToTop();
    }) as EventListener;
    const onNavigate = ((e: CustomEvent<string>) => {
      const route = String(e.detail ?? '');
      if (!route.startsWith('/feed') || !route.includes('?')) return;
      const q = new URLSearchParams(route.slice(route.indexOf('?') + 1)).get('q');
      applyFeedSearchFromRoute(q ?? undefined);
    }) as EventListener;
    const onBeforeNavigate = ((e: Event) => {
      const to = String((e as CustomEvent<{ to?: string }>).detail?.to ?? '');
      if (to.startsWith('/feed')) return;
      saveViewStateWithScroll(FEED_VIEW_KEY(), feedListSnapshot());
      // Пока URL ещё /feed — записываем вкладку/канал/пост и скролл в текущий слот истории.
      if (getPath() === '/feed') replaceFeedHistory(currentFeedView());
    }) as EventListener;
    const onBeforeHistoryTravel = () => {
      stampCurrentFeedScroll();
    };

    window.addEventListener('anix:refresh-page', onRefreshPage);
    window.addEventListener('anix:feed-search', onFeedSearch);
    window.addEventListener('anix:navigate', onNavigate);
    window.addEventListener('anix:beforeNavigate', onBeforeNavigate);
    window.addEventListener('anix:beforeHistoryTravel', onBeforeHistoryTravel);
    window.addEventListener('popstate', onFeedPopState);
    window.addEventListener('anix:feed-drafts-changed', refreshDrafts);
    const onComposerPublished = ((e: Event) => {
      refreshDrafts();
      const detail = (e as CustomEvent<{ articleId?: number; channelId?: number } | null>).detail;
      const articleId = Number(detail?.articleId ?? 0);
      const publishedChannelId = Number(detail?.channelId ?? 0);
      const wasSuggestion = composerIsSuggestion;
      composerIsSuggestion = false;
      if (wasSuggestion) {
        if (publishedChannelId > 0) {
          void loadSidebarChannel(publishedChannelId);
          if (channelFilterId === publishedChannelId) void reload();
          else openChannelFeed(publishedChannelId);
        }
        return;
      }
      if (articleId > 0) void selectArticleById(articleId);
      else if (publishedChannelId > 0) openChannelFeed(publishedChannelId);
    }) as EventListener;
    window.addEventListener('anix:composer-published', onComposerPublished);
    window.addEventListener('storage', refreshDrafts);

    const onVisibility = () => {
      if (!document.hidden) void softRefreshFeed();
    };
    document.addEventListener('visibilitychange', onVisibility);
    startFeedAutoRefresh();


    const unsub = isAuthenticated.subscribe((v) => {
      const wasAuthed = authed;
      authed = v;
      if (v) {
        void loadSubscriptions();
        void loadSelfAvatar();
        void ensureManagedLoaded();
        if (!wasAuthed && (loadState === 'need-auth' || tab === 'my' || tab === 'managed')) {
          void reload();
        }
      } else {
        subscriptions = [];
        managed = [];
        selfAvatarUrl = '';
        composerOpen = false;
        composerRepost = null;
        composerEdit = null;
        composerDraftId = null;
        composerDraft = null;
        composerIsSuggestion = false;
      }
    });
    const pendingArticle = takeFeedArticleFocus();
    const pendingChannel = takeFeedChannelFocus();
    const historyView = (!pendingArticle && !pendingChannel) ? readFeedHistoryView() : null;
    const historyPostId = historyView?.postId ?? (
      (!pendingArticle && !pendingChannel) ? readFeedPostIdFromHistory() : null
    );

    const unsubFocus = feedArticleFocusId.subscribe((id) => {
      if (id == null || !(id > 0)) return;
      takeFeedArticleFocus();
      void selectArticleById(id);
    });
    const unsubChannelFocus = feedChannelFocusId.subscribe((id) => {
      if (id == null || !(id > 0)) return;
      takeFeedChannelFocus();
      openChannelFeed(id);
    });

    const onSidebarTabReset = ((e: Event) => {
      const tabId = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tabId !== 'feed') return;
      resetFeedToHome();
    }) as EventListener;
    window.addEventListener('anix:sidebarTabReset', onSidebarTabReset);
    window.addEventListener('anix:historyBack', onHistoryBack);
    window.addEventListener('keydown', handleFeedKeydown);

    const cached = getViewState<FeedListSnapshot>(FEED_VIEW_KEY());
    const cachedData = cached?.data;
    const cachedPost = cachedData?.postView;
    if (cachedPost?.listScrollBeforePost) {
      listScrollBeforePost = cachedPost.listScrollBeforePost;
    }
    const canRestore =
      !!cachedData
      && (cachedData.loadState === 'ready' || cachedData.loadState === 'empty')
      && (
        cachedData.tab === 'history'
        || cachedData.tab === 'managed'
        || cachedData.tab === 'drafts'
        || (Array.isArray(cachedData.articles) && cachedData.articles.length > 0)
      );

    const applyHistorySelection = (): boolean => {
      if (!historyView) return false;
      const histTab = isFeedTab(historyView.tab) ? historyView.tab : 'latest';
      const histChannel = histTab === 'my' && historyView.channelId != null && historyView.channelId > 0
        ? historyView.channelId
        : null;
      const histSearch = histTab === 'search' ? String(historyView.searchQuery ?? '').trim() : '';
      const mismatch = tab !== histTab
        || (channelFilterId ?? null) !== histChannel
        || (tab === 'search' ? searchQuery.trim() : '') !== histSearch;
      tab = histTab;
      channelFilterId = histChannel;
      if (histTab === 'history') historyVisibleCount = HISTORY_PAGE_SIZE;
      if (histTab === 'search') {
        searchQuery = histSearch;
      } else {
        searchQuery = '';
        clearSearchResults();
      }
      if (histChannel != null) void loadSidebarChannel(histChannel);
      else void loadSidebarChannel(null);
      return mismatch;
    };

    const openPendingOrHistoryPost = (): boolean => {
      if (pendingArticle) {
        void selectArticleById(pendingArticle);
        return true;
      }
      if (pendingChannel) {
        openChannelFeed(pendingChannel);
        return true;
      }
      const wantPost = historyView?.postId ?? historyPostId;
      if (wantPost) {
        if (cachedPost?.article?.id === wantPost) {
          restorePostViewFromSnapshot(cachedPost);
        } else {
          void selectArticleById(wantPost, 'none');
        }
        return true;
      }
      return false;
    };

    const histScroll = Number(historyView?.scrollTop ?? 0);
    const fallbackScroll = Number(cached?.scrollTop ?? 0);
    if ((historyView ? histScroll : fallbackScroll) > 0) beginScrollRestore();

    if (canRestore && cached?.data) {
      applyFeedListSnapshot(cached.data);
      logViewStateRestore(FEED_VIEW_KEY(), cached.scrollTop, cached.data);
      const needReload = applyHistorySelection();
      if (!historyView && cached.data.channelFilterId != null && !pendingChannel) {
        void loadSidebarChannel(cached.data.channelFilterId);
      }

      const openedPost = openPendingOrHistoryPost();
      const scrollTo = historyView ? histScroll : fallbackScroll;
      if (openedPost) {
        restoreFeedScroll(historyView?.postId && !pendingArticle ? scrollTo : 0);
      } else if (needReload) {
        void reload().then(() => restoreFeedScroll(scrollTo));
      } else {
        if (!historyView) replaceFeedHistory(currentFeedView());
        restoreFeedScroll(scrollTo);
      }
    } else {
      logViewStateMiss(FEED_VIEW_KEY(), 'empty-or-missing');
      applyHistorySelection();
      const openedPost = openPendingOrHistoryPost();
      if (openedPost) {
        restoreFeedScroll(historyView?.postId && !pendingArticle ? histScroll : 0);
      } else {
        void reload().then(() => {
          if (!historyView) replaceFeedHistory(currentFeedView());
          restoreFeedScroll(histScroll);
        });
      }
    }

    applyFeedSearchFromRoute();
    feedInitialized = true;

    return () => {
      unsub();
      unsubFocus();
      unsubChannelFocus();
      scrollEl?.removeEventListener('scroll', onFeedScroll);
      if (feedScrollStampTimer) {
        clearTimeout(feedScrollStampTimer);
        feedScrollStampTimer = null;
      }
    window.removeEventListener('anix:refresh-page', onRefreshPage);
    window.removeEventListener('anix:feed-search', onFeedSearch);
    window.removeEventListener('anix:navigate', onNavigate);
      window.removeEventListener('anix:beforeNavigate', onBeforeNavigate);
      window.removeEventListener('anix:beforeHistoryTravel', onBeforeHistoryTravel);
      window.removeEventListener('popstate', onFeedPopState);
      window.removeEventListener('anix:sidebarTabReset', onSidebarTabReset);
      window.removeEventListener('anix:historyBack', onHistoryBack);
      window.removeEventListener('keydown', handleFeedKeydown);
      window.removeEventListener('anix:feed-drafts-changed', refreshDrafts);
      window.removeEventListener('anix:composer-published', onComposerPublished);
      window.removeEventListener('storage', refreshDrafts);
      document.removeEventListener('visibilitychange', onVisibility);
      stopFeedAutoRefresh();
      unregisterScrollKey?.();
      unregisterScrollKey = null;
      if (searchHistoryTimer) {
        clearTimeout(searchHistoryTimer);
        searchHistoryTimer = null;
      }
      if (badgeRevealTimer) {
        clearTimeout(badgeRevealTimer);
        badgeRevealTimer = null;
      }
    };
  });

  $effect(() => {
    const el = feedRootEl;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const pageEl = (el.closest('.page__scroll') as HTMLElement | null) ?? el.parentElement;
    const sync = () => {
      feedContainerWidth = el.clientWidth;
      feedPageWidth = pageEl?.clientWidth ?? window.innerWidth;
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    if (pageEl) ro.observe(pageEl);
    window.addEventListener('resize', sync);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', sync);
    };
  });

  onDestroy(() => {
    if (desktopLayout) titlebarPageDock.set(null);
    saveViewStateData(FEED_VIEW_KEY(), feedListSnapshot());
  });
</script>

{#snippet newPostsPill(col: 'latest' | 'my')}
  {#if pendingNewCount > 0 && pendingNewTab === col}
    <div class="feed-new-posts" transition:fly={{ y: -6, duration: 180, easing: cubicOut }}>
      <button type="button" class="feed-new-posts__btn" onclick={showPendingNew}>
        <span class="feed-new-posts__ico" aria-hidden="true">{@html iconArrowUp(14)}</span>
        <span class="feed-new-posts__label">Новые записи</span>
        <span class="feed-new-posts__count">{pendingNewCount}</span>
      </button>
    </div>
  {/if}
{/snippet}

{#snippet channelsRail()}
  <section class="feed-channels-rail" aria-label="Каналы и блоги">
    <div class="feed-channels-rail__head">
      <h2 class="feed-channels-rail__title">
        <span>Каналы</span>
        {#if displaySubscriptions.length > 0}
          <span class="feed-channels-rail__count">{displaySubscriptions.length}</span>
        {/if}
      </h2>
      <button
        type="button"
        class="feed-channels-rail__all"
        onclick={openAllSubscriptions}
      >
        Все
      </button>
    </div>

    {#if displaySubscriptions.length > 6}
      <label class="feed-channels-rail__search">
        <span class="feed-channels-rail__search-ico" aria-hidden="true">{@html iconSearch(13)}</span>
        <input
          type="search"
          class="feed-channels-rail__search-input"
          placeholder="Фильтр каналов…"
          aria-label="Фильтр каналов"
          autocomplete="off"
          spellcheck="false"
          bind:value={channelsRailQuery}
        />
        {#if channelsRailQuery}
          <button
            type="button"
            class="feed-channels-rail__search-clear"
            aria-label="Очистить"
            onclick={() => { channelsRailQuery = ''; }}
          >
            {@html iconX(12)}
          </button>
        {/if}
      </label>
    {/if}

    {#if subsLoading}
      <div class="feed-channels-rail__list" aria-busy="true">
        {#each Array.from({ length: 6 }) as _, i (i)}
          <div class="feed-channels-rail__skel">
            <span class="feed-channels-rail__skel-av"></span>
            <span class="feed-channels-rail__skel-line"></span>
          </div>
        {/each}
      </div>
    {:else if filteredRailSubs.length === 0}
      <p class="feed-channels-rail__empty">
        {channelsRailQuery.trim() ? 'Ничего не найдено' : 'Подписок пока нет'}
      </p>
    {:else}
      <UiV2ScrollArea
        class="feed-channels-rail__scroll"
        viewportClass="feed-channels-rail__viewport"
        axis="y"
        fade
      >
      <ul class="feed-channels-rail__list">
        {#each filteredRailSubs as item (item.id)}
          <li class="feed-channels-rail__row">
            <button
              type="button"
              class="feed-channels-rail__item"
              class:feed-channels-rail__item--active={channelFilterId === item.id}
              onclick={() => void selectSubscription(item.id, false)}
            >
              <span class="feed-channels-rail__av-wrap" aria-hidden="true">
                <span
                  class="feed-channels-rail__av"
                  class:feed-channels-rail__av--channel={!item.isBlog}
                >
                  <UserAvatar
                    src={item.avatar}
                    label={item.title}
                    shape={item.isBlog ? 'circle' : 'channel'}
                  />
                </span>
                {#if item.fresh}
                  <span class="feed-channels-rail__dot"></span>
                {/if}
              </span>
              <span class="feed-channels-rail__name">{item.title}</span>
            </button>
            <button
              type="button"
              class="feed-channels-rail__pin"
              class:feed-channels-rail__pin--on={item.pinned}
              aria-label={item.pinned ? 'Открепить' : 'Закрепить'}
              title={item.pinned ? 'Открепить' : 'Закрепить'}
              onclick={(e) => {
                e.stopPropagation();
                toggleSubscriptionPin(item.id);
                pinTick += 1;
              }}
            >
              {@html iconPin(12)}
            </button>
          </li>
        {/each}
      </ul>
      </UiV2ScrollArea>
    {/if}
  </section>
{/snippet}

{#snippet channelsStrip()}
  <section class="feed-channels-strip" aria-label="Каналы и блоги">
    <div class="feed-channels-strip__head">
      <h2 class="feed-channels-strip__title">
        <span>Каналы</span>
        {#if displaySubscriptions.length > 0}
          <span class="feed-channels-strip__count">{displaySubscriptions.length}</span>
        {/if}
      </h2>
      <button
        type="button"
        class="feed-channels-rail__all"
        onclick={openAllSubscriptions}
      >
        Все
      </button>
    </div>

    {#if subsLoading}
      <div class="feed-channels-strip__skel-row" aria-busy="true">
        {#each Array.from({ length: 6 }) as _, i (i)}
          <div class="feed-channels-strip__skel-tile">
            <span class="feed-channels-strip__skel-av"></span>
            <span class="feed-channels-strip__skel-lbl"></span>
          </div>
        {/each}
      </div>
    {:else if feedSubsItems.length === 0}
      <p class="feed-channels-rail__empty">Подписок пока нет</p>
    {:else}
      <ReleaseCarouselNav
        measureKey={feedSubsItems.length}
        navClass="feed-channels-strip__nav"
        scrollClass="feed-channels-strip__scroll"
      >
        {#each feedSubsItems as item (item.id)}
          <button
            type="button"
            class="feed-channels-strip__tile"
            class:feed-channels-strip__tile--active={channelFilterId === item.id}
            onclick={() => void selectSubscription(item.id, false)}
          >
            <span
              class="feed-channels-strip__av-wrap"
              class:feed-channels-strip__av-wrap--channel={!item.isBlog}
              aria-hidden="true"
            >
              <span
                class="feed-channels-strip__av"
                class:feed-channels-strip__av--channel={!item.isBlog}
              >
                <UserAvatar
                  src={item.avatar}
                  label={item.title}
                  shape={item.isBlog ? 'circle' : 'channel'}
                />
              </span>
              {#if item.fresh}
                <span class="feed-channels-strip__dot"></span>
              {/if}
            </span>
            <span class="feed-channels-strip__name">{item.title}</span>
          </button>
        {/each}
      </ReleaseCarouselNav>
    {/if}
  </section>
{/snippet}

<div
  bind:this={feedRootEl}
  class="view view-feed"
  class:view-feed--desktop={desktopLayout}
  class:view-feed--tri={isTriMode}
  class:view-feed--group={isGroupPage}
  class:view-feed--compact={desktopLayout && postDensity === 'compact'}
>
  {#if showChannelsRail}
    <div
      class="feed-outer-rail-track"
      in:fly={{ x: 24, duration: 240, easing: cubicOut }}
      out:fly={{ x: 24, duration: 190, easing: cubicOut }}
    >
      <aside class="feed-outer-rail feed-channels-rail-host" aria-label="Каналы">
        {@render channelsRail()}
      </aside>
    </div>
  {/if}
  {#if isGroupPage && asideChannel}
    <div class="feed-group-hero-wrap">
      <FeedChannelPanel
        mode="hero"
        channel={asideChannel}
        canWrite={canWriteChannel}
        canSuggest={canSuggestChannel}
        subscribeBusy={subscribeBusyId === asideChannel.id}
        onSubscribe={onSubscribeChannel}
        onWrite={() => void openComposer(asideChannel.id)}
        onSuggest={() => void openComposer(asideChannel.id, null, null, { isSuggestion: true })}
        onMuted={(channelId) => patchChannelMuted(channelId, true)}
        onUnmuted={(channelId) => patchChannelMuted(channelId, false)}
        onUpdated={patchChannelInfo}
      />
    </div>
  {/if}

  {#if isTriMode}
    <div class="feed-tri">
      {#if authed}
        <div class="feed-tri__compose">
          <FeedComposePrompt
            avatarUrl={selfAvatarUrl}
            placeholder="Расскажите о чём-нибудь…"
            onOpen={() => void openComposer(null)}
          />
        </div>
      {/if}

      <section class="feed-tri__col feed-tri__col--latest" aria-label="Свежее">
        <div class="feed-tri__col-head">
          <span class="feed-tri__col-icon" aria-hidden="true">{@html iconFlame(15)}</span>
          <h2 class="feed-tri__col-title">Свежее</h2>
        </div>

        {#if tab === 'latest'}{@render newPostsPill('latest')}{/if}

        {#if latestColState === 'loading' && latestColArticles.length === 0}
          <div class="feed-page__list" aria-busy="true">
            <UiV2FeedPostSkeleton count={3} />
          </div>
        {:else if latestColState === 'error' && latestColArticles.length === 0}
          <UiV2ContentRetryOverlay
            message={latestColError}
            onRetry={() => {
              if (tab === 'latest') void reload();
              else void fetchPeerPage('latest', 0, false);
            }}
          />
        {:else if latestColState === 'empty'}
          <UiV2Card title="Похоже, нет ни одной записи">
            <p class="feed-page__hint">В свежей ленте пока пусто. Загляните позже.</p>
          </UiV2Card>
        {:else}
          <div class="feed-page__list">
            {#each latestColArticles as article (article.id)}
              <FeedArticleCard
                {article}
                density={postDensity}
                selected={selectedArticleId === article.id}
                onOpen={onOpenArticle}
                onDeselect={collapseSelectedComments}
                onChannel={onOpenChannel}
                onVote={onVoteArticle}
                onSubscribe={onSubscribeChannel}
                onArticleRemove={onArticleRemove}
                onArticleChange={onArticleChange}
                entryPoint="latest"
                onRepost={(a) => void openComposer(null, a)}
                onEdit={(a) => void openComposer(null, null, null, { editArticle: a })}
              />
            {/each}
          </div>
          {#if latestColHasMore}
            {#if latestColLoadingMore}
              <div class="feed-page__list" aria-busy="true">
                <UiV2FeedPostSkeleton count={1} />
              </div>
            {/if}
            <div
              class="feed-page__sentinel"
              aria-hidden="true"
              use:infiniteScroll={{
                onLoad: loadMoreLatestCol,
                enabled: () => latestColHasMore && !latestColLoadingMore && latestColState === 'ready',
                rootMargin: '600px',
              }}
            ></div>
          {/if}
        {/if}
      </section>

      <section class="feed-tri__col feed-tri__col--my" aria-label="Моя лента">
        <div class="feed-tri__col-head">
          <span class="feed-tri__col-icon" aria-hidden="true">{@html iconNewspaper(15)}</span>
          <h2 class="feed-tri__col-title">Моя лента</h2>
          <button
            type="button"
            class="feed-tri__col-filter"
            class:feed-tri__col-filter--active={dateFilter !== 0}
            aria-haspopup="menu"
            aria-expanded={dockDateMenuOpen}
            onclick={(e) => openDockDateMenu(e, e.currentTarget as HTMLButtonElement)}
          >
            <span>{currentDateLabel}</span>
            <span class="feed-tri__col-filter-chev" aria-hidden="true">{@html iconChevronDown(13)}</span>
          </button>
        </div>

        {#if tab === 'my'}{@render newPostsPill('my')}{/if}

        {#if !showChannelsRail}
          <div class="feed-channels-strip-wrap" transition:slide={{ duration: 240, easing: cubicOut }}>
            {@render channelsStrip()}
          </div>
        {/if}

        {#if myColState === 'loading' && myColArticles.length === 0}
          <div class="feed-page__list" aria-busy="true">
            <UiV2FeedPostSkeleton count={3} />
          </div>
        {:else if myColState === 'error' && myColArticles.length === 0}
          <UiV2ContentRetryOverlay
            message={myColError}
            onRetry={() => {
              if (tab === 'my') void reload();
              else void fetchPeerPage('my', 0, false);
            }}
          />
        {:else if myColState === 'empty'}
          <UiV2Card title="Ой, а подписок-то нет!">
            <p class="feed-page__hint">
              Подпишитесь на каналы в Anixart — тогда их записи появятся здесь.
            </p>
          </UiV2Card>
        {:else}
          <div class="feed-page__list">
            {#each myColArticles as article (article.id)}
              <FeedArticleCard
                {article}
                density={postDensity}
                selected={selectedArticleId === article.id}
                onOpen={onOpenArticle}
                onDeselect={collapseSelectedComments}
                onChannel={onOpenChannel}
                onVote={onVoteArticle}
                onSubscribe={onSubscribeChannel}
                onArticleRemove={onArticleRemove}
                onArticleChange={onArticleChange}
                entryPoint="feed"
                onRepost={(a) => void openComposer(null, a)}
                onEdit={(a) => void openComposer(null, null, null, { editArticle: a })}
              />
            {/each}
          </div>
          {#if myColHasMore}
            {#if myColLoadingMore}
              <div class="feed-page__list" aria-busy="true">
                <UiV2FeedPostSkeleton count={1} />
              </div>
            {/if}
            <div
              class="feed-page__sentinel"
              aria-hidden="true"
              use:infiniteScroll={{
                onLoad: loadMoreMyCol,
                enabled: () => myColHasMore && !myColLoadingMore && myColState === 'ready',
                rootMargin: '600px',
              }}
            ></div>
          {/if}
        {/if}
      </section>
    </div>
  {:else}
  <div
    class="view-feed__layout"
    class:view-feed__layout--no-aside={!showRightAside}
  >
  <aside class="feed-side" aria-label="Навигация ленты">
    <nav class="feed-side__nav" aria-label="Разделы ленты">
      <button
        type="button"
        class="feed-side__item"
        class:feed-side__item--active={tab === 'latest'}
        aria-current={tab === 'latest' ? 'page' : undefined}
        onclick={() => onTabChange('latest')}
      >
        <span class="feed-side__item-icon" aria-hidden="true">{@html iconFlame(18)}</span>
        <span class="feed-side__item-label">Свежее</span>
      </button>
      <button
        type="button"
        class="feed-side__item"
        class:feed-side__item--active={tab === 'my'}
        aria-current={tab === 'my' ? 'page' : undefined}
        aria-label={feedNavAvatars.length > 0
          ? `Моя лента, новые записи: ${feedNavAvatars.map((av) => av.title).join(', ')}`
          : 'Моя лента'}
        onclick={() => onTabChange('my')}
      >
        <span class="feed-side__item-icon" aria-hidden="true">{@html iconNewspaper(18)}</span>
        <span class="feed-side__item-label">Моя лента</span>
        {#if feedNavAvatars.length > 0}
          <span class="feed-side__avatar-stack" aria-hidden="true">
            {#each feedNavAvatars as av (av.key)}
              <span
                class="feed-side__avatar-stack-item"
                class:feed-side__avatar-stack-item--channel={!av.is_blog}
                class:feed-side__avatar-stack-item--empty={!channelAvatarUrl(av.avatar)}
                class:feed-side__avatar-stack-item--fresh={!!av.fresh}
                style={channelAvatarUrl(av.avatar)
                  ? `background-image:url('${channelAvatarUrl(av.avatar)}')`
                  : undefined}
                title={av.title}
              ></span>
            {/each}
          </span>
        {/if}
      </button>
      <button
        type="button"
        class="feed-side__item"
        class:feed-side__item--active={tab === 'managed'}
        aria-current={tab === 'managed' ? 'page' : undefined}
        onclick={() => onTabChange('managed')}
      >
        <span class="feed-side__item-icon" aria-hidden="true">{@html iconUsers(18)}</span>
        <span class="feed-side__item-label">Управляемые</span>
      </button>
      <button
        type="button"
        class="feed-side__item"
        class:feed-side__item--active={tab === 'history'}
        aria-current={tab === 'history' ? 'page' : undefined}
        aria-label={historyNavAvatars.length > 0
          ? `История, недавно: ${historyNavAvatars.map((av) => av.title).join(', ')}`
          : 'История'}
        onclick={() => onTabChange('history')}
      >
        <span class="feed-side__item-icon" aria-hidden="true">{@html iconClock(18)}</span>
        <span class="feed-side__item-label">История</span>
        {#if historyNavAvatars.length > 0}
          <span class="feed-side__avatar-stack" aria-hidden="true">
            {#each historyNavAvatars as av (av.key)}
              <span
                class="feed-side__avatar-stack-item"
                class:feed-side__avatar-stack-item--channel={!av.is_blog}
                class:feed-side__avatar-stack-item--empty={!channelAvatarUrl(av.avatar)}
                style={channelAvatarUrl(av.avatar)
                  ? `background-image:url('${channelAvatarUrl(av.avatar)}')`
                  : undefined}
                title={av.title}
              ></span>
            {/each}
          </span>
        {/if}
      </button>
      <button
        type="button"
        class="feed-side__item"
        class:feed-side__item--active={tab === 'drafts'}
        aria-current={tab === 'drafts' ? 'page' : undefined}
        onclick={() => onTabChange('drafts')}
      >
        <span class="feed-side__item-icon" aria-hidden="true">{@html iconClipboardList(18)}</span>
        <span class="feed-side__item-label">Черновики</span>
        {#if drafts.length > 0}
          <span class="feed-side__item-count">{drafts.length}</span>
        {/if}
      </button>
      <button
        type="button"
        class="feed-side__item"
        class:feed-side__item--active={tab === 'search'}
        aria-current={tab === 'search' ? 'page' : undefined}
        onclick={() => onTabChange('search')}
      >
        <span class="feed-side__item-icon" aria-hidden="true">{@html iconSearch(18)}</span>
        <span class="feed-side__item-label">Поиск</span>
      </button>
    </nav>
  </aside>

  <div class="feed-main">
    <header class="feed-page__header">
      <div class="feed-page__title-row">
        {#if postViewActive}
          <button
            type="button"
            class="feed-page__back"
            aria-label="Назад"
            onclick={exitPostViewToFeed}
          >
            {@html iconArrowLeft(18)}
          </button>
        {/if}
        {#if showDateFilter}
          <h1 class="feed-page__title feed-page__title--sr">Моя лента</h1>
          <span class="beta-badge" title="Функция в бета-тесте">beta</span>
          <div class="feed-page__date">
            <UiV2Select
              appearance="title"
              ariaLabel={dateFilterAria}
              options={dateOptions}
              value={String(dateFilter)}
              onChange={onDateChange}
            />
          </div>
          {#if authed}
            <button
              type="button"
              class="feed-page__all"
              onclick={openAllSubscriptions}
              aria-label="Все подписки"
            >
              Все
            </button>
          {/if}
        {:else}
          <h1 class="feed-page__title">{mainTitle}</h1>
          {#if !postViewActive}
            <span class="beta-badge" title="Функция в бета-тесте">beta</span>
          {/if}
        {/if}
      </div>
      {#if (tab === 'managed' || tab === 'history' || tab === 'drafts') && !postViewActive}
        <div class="feed-page__toolbar">
          <label class="feed-page__search-field feed-page__search-field--compact">
            <span class="feed-page__search-icon" aria-hidden="true">{@html iconSearch(16)}</span>
            <input
              class="feed-page__search-input"
              type="search"
              autocomplete="off"
              spellcheck="false"
              placeholder={tab === 'managed' ? 'Поиск каналов…' : tab === 'drafts' ? 'Поиск черновиков…' : 'Поиск в истории…'}
              aria-label={tab === 'managed' ? 'Поиск каналов' : tab === 'drafts' ? 'Поиск черновиков' : 'Поиск в истории'}
              bind:value={listFilterQuery}
            />
            {#if listFilterQuery}
              <button
                type="button"
                class="feed-page__search-clear"
                aria-label="Очистить фильтр"
                onclick={() => { listFilterQuery = ''; }}
              >
                {@html iconX(14)}
              </button>
            {/if}
          </label>
        </div>
      {/if}
    </header>

    {#if searchMode && !postViewActive}
      <div class="feed-page__search-inline">
        <label class="feed-page__search-field">
          <span class="feed-page__search-icon" aria-hidden="true">{@html iconSearch(18)}</span>
          <input
            class="feed-page__search-input"
            type="search"
            name="feed-search"
            autocomplete="off"
            spellcheck="false"
            placeholder="Поиск записей, каналов и блогов…"
            aria-label="Поиск записей, каналов и блогов"
            bind:this={searchInputEl}
            bind:value={searchQuery}
          />
          {#if searchQuery}
            <button
              type="button"
              class="feed-page__search-clear"
              aria-label="Очистить поиск"
              onclick={() => { searchQuery = ''; }}
            >
              {@html iconX(14)}
            </button>
          {/if}
        </label>
      </div>
    {/if}

    {#if showFeedSubs}
      {#if desktopLayout}
        <div class="feed-channels-strip-wrap" transition:slide={{ duration: 240, easing: cubicOut }}>
          {@render channelsStrip()}
        </div>
      {:else}
        <FeedSubsStrip
          items={feedSubsItems}
          selectedId={channelFilterId}
          loading={subsLoading}
          onSelect={selectSubscription}
          onPin={(id) => {
            toggleSubscriptionPin(id);
            pinTick += 1;
          }}
        />
      {/if}
    {/if}

    {#if channelFilterId != null && tab === 'my' && !postViewActive && !searchMode && asideChannel && !isGroupPage}
      <div class="feed-channel-bar">
        <div class="feed-channel-bar__info">
          <span
            class="feed-channel-bar__avatar"
            class:feed-channel-bar__avatar--channel={!asideChannel.is_blog}
            class:feed-channel-bar__avatar--empty={!channelAvatarUrl(asideChannel.avatar)}
            style={channelAvatarUrl(asideChannel.avatar)
              ? `background-image:url('${channelAvatarUrl(asideChannel.avatar)}')`
              : undefined}
            aria-hidden="true"
          ></span>
          <span class="feed-channel-bar__meta">
            <span class="feed-channel-bar__title">
              {asideChannel.title || (asideChannel.is_blog ? 'Блог' : 'Группа')}
              {#if asideChannel.is_blog && asideChannel.blog_profile_id}
                <AppBadges userId={asideChannel.blog_profile_id} size="sm" />
              {/if}
            </span>
            <span class="feed-channel-bar__sub">
              {channelSubscriberCount(asideChannel)} подп.
            </span>
          </span>
        </div>
        {#if asideChannel.is_blog || canWriteChannel}
        <div class="feed-channel-bar__actions">
          {#if asideChannel.is_blog}
            <UiV2Button
              variant="chrome"
              size="sm"
              label="Открыть профиль"
              onclick={() => void openChannelDestination(asideChannel)}
            />
          {/if}
          {#if canWriteChannel}
            <UiV2Button
              variant="primary"
              size="sm"
              label="Написать"
              onclick={() => void openComposer(channelFilterId)}
            >
              {#snippet icon()}{@html iconPencil(16)}{/snippet}
            </UiV2Button>
          {/if}
        </div>
        {/if}
      </div>
    {/if}

    {#if showComposePrompt}
      <FeedComposePrompt
        avatarUrl={selfAvatarUrl}
        placeholder={composePromptPlaceholder}
        onOpen={() => void openComposer(
          channelFilterId,
          null,
          null,
          { isSuggestion: canSuggestChannel },
        )}
      />
    {/if}

    {#if showSuggestionsNav}
      <FeedSuggestionsNav
        count={sidebarSuggestionCount}
        onOpen={() => { suggestionsModalOpen = true; }}
      />
    {/if}

    <div class="feed-page__body">
      {#if tab === 'drafts'}
        {#if visibleDrafts.length === 0}
          <UiV2Card title={listFilterNeedle ? 'Ничего не найдено' : 'Нет черновиков'}>
            <p class="feed-page__hint">
              {#if listFilterNeedle}
                По запросу «{listFilterQuery.trim()}» черновиков нет.
              {:else}
                Если закрыть редактор с незаконченным текстом, запись появится здесь.
              {/if}
            </p>
          </UiV2Card>
        {:else}
          <ul class="feed-drafts__list">
            {#each visibleDrafts as draft (draft.id)}
              <li class="feed-drafts__item">
                <div class="feed-drafts__body">
                  <p class="feed-drafts__title">{draft.preview || 'Черновик'}</p>
                  <p class="feed-drafts__meta">
                    {formatDraftTime(draft.updatedAt)}
                    {#if draft.repostArticle} · репост #{draft.repostArticle.id}{/if}
                    · {draftDestinationTitle(draft)}
                  </p>
                </div>
                <div class="feed-drafts__actions">
                  <UiV2Button
                    variant="primary"
                    size="sm"
                    label="Продолжить"
                    onclick={() => void resumeDraft(draft.id)}
                  />
                  <UiV2Button
                    variant="ghost"
                    size="sm"
                    label="Удалить"
                    onclick={() => removeDraft(draft.id)}
                  />
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      {:else if tab === 'managed'}
        {#if loadState === 'need-auth'}
          <UiV2Card title="Нужен вход">
            <p class="feed-page__hint">
              Войдите, чтобы видеть каналы, которыми вы управляете.
            </p>
            <UiV2Button variant="primary" label="Войти" onclick={() => requireAuth()} />
          </UiV2Card>
        {:else if loadState === 'loading'}
          <div class="feed-page__list" aria-busy="true">
            {#each Array.from({ length: 3 }) as _, i (i)}
              <UiV2FeedPostSkeleton count={3} />
            {/each}
          </div>
        {:else if loadState === 'error'}
          <UiV2ContentRetryOverlay message={errorMsg} onRetry={() => void reload()} />
        {:else}
          <div class="feed-managed">
            <div class="feed-managed__intro">
              <div class="feed-managed__intro-text">
                <p class="feed-managed__lead">Каналы и блоги под вашим управлением</p>
                <p class="feed-page__hint feed-managed__hint">
                  Нажмите на канал, чтобы открыть ленту. Кнопка с карандашом — сразу написать запись.
                </p>
              </div>
              <div class="feed-managed__actions">
                {#if managedBlog}
                  <UiV2Button
                    variant="primary"
                    label={createBusy ? 'Создание…' : 'Создать канал'}
                    disabled={createBusy}
                    onclick={openChannelCreate}
                  >
                    {#snippet icon()}{@html iconPlus(16)}{/snippet}
                  </UiV2Button>
                {:else}
                  <UiV2Button
                    variant="primary"
                    label={createBusy ? 'Проверка…' : 'Создать блог'}
                    disabled={createBusy}
                    onclick={openBlogCreate}
                  >
                    {#snippet icon()}{@html iconPlus(16)}{/snippet}
                  </UiV2Button>
                {/if}
              </div>
            </div>
            {#if visibleManaged.length === 0}
              <UiV2Card title={listFilterNeedle ? 'Ничего не найдено' : 'Нет управляемых каналов'}>
                <p class="feed-page__hint">
                  {#if listFilterNeedle}
                    По запросу «{listFilterQuery.trim()}» каналов нет. Попробуйте другое слово.
                  {:else}
                    Создайте свой первый блог — он появится в этом списке.
                  {/if}
                </p>
                {#if !listFilterNeedle && !managedBlog}
                  <UiV2Button
                    variant="primary"
                    label={createBusy ? 'Проверка…' : 'Создать блог'}
                    disabled={createBusy}
                    onclick={openBlogCreate}
                  />
                {/if}
              </UiV2Card>
            {:else}
              <ul class="feed-managed__list">
                {#each visibleManaged as ch (ch.id)}
                  <li class="feed-managed__row">
                    <button
                      type="button"
                      class="feed-managed__item"
                      onclick={() => openChannelFeed(ch.id)}
                    >
                      <span
                        class="feed-managed__avatar"
                        class:feed-managed__avatar--channel={!ch.is_blog}
                        aria-hidden="true"
                      >
                        <UserAvatar
                          src={channelAvatarUrl(ch.avatar)}
                          label={ch.title || `Канал #${ch.id}`}
                          shape={ch.is_blog ? 'circle' : 'channel'}
                        />
                      </span>
                      <span class="feed-managed__meta">
                        <span class="feed-managed__title">{ch.title || `Канал #${ch.id}`}</span>
                        <span class="feed-managed__sub">
                          {ch.is_blog ? 'Блог' : 'Канал'} · {ch.subscriber_count ?? 0} подп.
                        </span>
                      </span>
                      <span class="feed-managed__chevron" aria-hidden="true">{@html iconChevronRight(16)}</span>
                    </button>
                    <button
                      type="button"
                      class="feed-managed__write"
                      title={`Написать в «${ch.title || `Канал #${ch.id}`}»`}
                      aria-label={`Написать в «${ch.title || `Канал #${ch.id}`}»`}
                      onclick={() => void openComposer(ch.id)}
                    >
                      {@html iconPencil(16)}
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {/if}
      {:else if postViewActive && focusArticle}
        <div class="feed-page__list feed-page__list--post-view">
          <FeedArticleCard
            article={focusArticle}
            readingMode={desktopLayout}
            selected={selectedArticleId === focusArticle.id}
            onOpen={onOpenArticle}
            onDeselect={collapseSelectedComments}
            onChannel={onOpenChannel}
            onVote={onVoteArticle}
            onSubscribe={onSubscribeChannel}
            hideSubscribe={hidePostSubscribe}
            onArticleRemove={onArticleRemove}
            onArticleChange={onArticleChange}
            entryPoint={viewEntryPoint}
            onRepost={(article) => void openComposer(null, article)}
            onEdit={(article) => void openComposer(null, null, null, { editArticle: article })}
          />
          {#if moreBusy && moreArticles.length === 0}
            <UiV2FeedPostSkeleton count={2} />
          {:else if moreArticles.length > 0}
            <h2 class="feed-post-view__more-title">{moreFromTitle}</h2>
            {#each moreArticles as article (article.id)}
              <FeedArticleCard
                {article}
                selected={selectedArticleId === article.id}
                onOpen={onOpenArticle}
                onDeselect={collapseSelectedComments}
                onChannel={onOpenChannel}
                onVote={onVoteArticle}
                onSubscribe={onSubscribeChannel}
            hideSubscribe={hidePostSubscribe}
                onArticleRemove={onArticleRemove}
                onArticleChange={onArticleChange}
              entryPoint={viewEntryPoint}
                onRepost={(article) => void openComposer(null, article)}
            onEdit={(article) => void openComposer(null, null, null, { editArticle: article })}
              />
            {/each}
          {/if}
        </div>
        {#if moreHasMore}
          {#if moreBusy && moreArticles.length > 0}
            <UiV2FeedPostSkeleton count={1} />
          {/if}
          <div
            class="feed-page__sentinel"
            aria-hidden="true"
            use:infiniteScroll={{
              onLoad: loadMoreFocusChannel,
              enabled: () => moreHasMore && !moreBusy,
              rootMargin: '600px',
            }}
          ></div>
        {/if}
      {:else if searchMode}
        {#if !searchNeedle}
          <div class="feed-search-hub">
            {#if searchHistory.length > 0}
              <section class="feed-search-panel" aria-label="Недавние запросы">
                <div class="feed-search-panel__head">
                  <h2 class="feed-search-panel__title">Недавние запросы</h2>
                  <button
                    type="button"
                    class="feed-search-panel__action"
                    onclick={clearSearchHistory}
                  >
                    Очистить
                  </button>
                </div>
                <div class="feed-search-chips">
                  {#each searchHistory as item (item)}
                    <span class="feed-search-chip">
                      <button
                        type="button"
                        class="feed-search-chip__btn"
                        onclick={() => applySearchHistoryQuery(item)}
                      >
                        <span class="feed-search-chip__ico" aria-hidden="true">{@html iconClock(13)}</span>
                        <span>{item}</span>
                      </button>
                      <button
                        type="button"
                        class="feed-search-chip__rm"
                        aria-label={`Убрать «${item}»`}
                        onclick={() => removeSearchHistoryItem(item)}
                      >
                        {@html iconX(12)}
                      </button>
                    </span>
                  {/each}
                </div>
              </section>
            {/if}

            {#if quickSearchChannels.length > 0}
              <section class="feed-search-panel" aria-label="Быстрый переход">
                <div class="feed-search-panel__head">
                  <h2 class="feed-search-panel__title">Быстрый переход</h2>
                </div>
                <div class="feed-search-quick-grid">
                  {#each quickSearchChannels as ch (ch.id)}
                    <button
                      type="button"
                      class="feed-search-quick"
                      onclick={() => openChannelFeed(ch.id)}
                    >
                      <span
                        class="feed-search-quick__avatar"
                        class:feed-search-quick__avatar--channel={!ch.is_blog}
                        aria-hidden="true"
                      >
                        <UserAvatar
                          src={ch.avatar}
                          label={ch.title}
                          shape={ch.is_blog ? 'circle' : 'channel'}
                        />
                      </span>
                      <span class="feed-search-quick__name">{ch.title}</span>
                    </button>
                  {/each}
                </div>
              </section>
            {/if}

            <div class="feed-search-panel feed-search-panel--hint">
              <span class="feed-search-panel__hint-ico" aria-hidden="true">{@html iconSearch(16)}</span>
              <p class="feed-search-panel__hint-text">
                Введите запрос сверху — найдём записи, каналы, блоги и #хештеги.
              </p>
            </div>
          </div>
        {:else if searchLoadState === 'error' && searchArticles.length === 0 && searchChannels.length === 0}
          <UiV2ContentRetryOverlay message={searchError} onRetry={() => void reload()} />
        {:else if (searchLoadState === 'loading' || searchLoadState === 'idle') && searchArticles.length === 0 && searchChannels.length === 0 && searchBlogs.length === 0 && searchTags.length === 0}
          <div class="feed-page__list" aria-busy="true">
            <UiV2FeedPostSkeleton count={4} />
          </div>
        {:else if searchLoadState === 'empty'}
          <div class="feed-search-panel feed-search-panel--empty">
            <h2 class="feed-search-panel__empty-title">Ничего не найдено</h2>
            <p class="feed-search-panel__empty-text">
              По запросу «{searchQuery.trim()}» нет записей, каналов и блогов.
            </p>
          </div>
        {:else}
          {@const activeGroups =
            (searchArticles.length > 0 ? 1 : 0)
            + (searchChannels.length > 0 ? 1 : 0)
            + (searchBlogs.length > 0 ? 1 : 0)}
          {#if activeGroups > 1}
            <div class="feed-search-filters" role="tablist" aria-label="Категории результатов">
              <button
                type="button"
                role="tab"
                class="feed-search-filter"
                class:feed-search-filter--active={searchFilter === 'all'}
                aria-selected={searchFilter === 'all'}
                onclick={() => { searchFilter = 'all'; }}
              >
                <span>Всё</span>
                <span class="feed-search-filter__count">{searchFilterCounts.all}</span>
              </button>
              {#if searchArticles.length > 0}
                <button
                  type="button"
                  role="tab"
                  class="feed-search-filter"
                  class:feed-search-filter--active={searchFilter === 'articles'}
                  aria-selected={searchFilter === 'articles'}
                  onclick={() => { searchFilter = 'articles'; }}
                >
                  <span>Записи</span>
                  <span class="feed-search-filter__count">{searchFilterCounts.articles}</span>
                </button>
              {/if}
              {#if searchChannels.length > 0}
                <button
                  type="button"
                  role="tab"
                  class="feed-search-filter"
                  class:feed-search-filter--active={searchFilter === 'channels'}
                  aria-selected={searchFilter === 'channels'}
                  onclick={() => { searchFilter = 'channels'; }}
                >
                  <span>Каналы</span>
                  <span class="feed-search-filter__count">{searchFilterCounts.channels}</span>
                </button>
              {/if}
              {#if searchBlogs.length > 0}
                <button
                  type="button"
                  role="tab"
                  class="feed-search-filter"
                  class:feed-search-filter--active={searchFilter === 'blogs'}
                  aria-selected={searchFilter === 'blogs'}
                  onclick={() => { searchFilter = 'blogs'; }}
                >
                  <span>Блоги</span>
                  <span class="feed-search-filter__count">{searchFilterCounts.blogs}</span>
                </button>
              {/if}
            </div>
          {/if}

          {#if searchTags.length > 0 && (searchFilter === 'all' || searchFilter === 'articles')}
            <section class="feed-search-panel" aria-label="Актуальное">
              <div class="feed-search-panel__head">
                <h2 class="feed-search-panel__title">Теги</h2>
              </div>
              <div class="feed-search-tags">
                {#each searchTags as tag (tag)}
                  <button
                    type="button"
                    class="feed-search-tag"
                    onclick={() => applySearchTag(tag)}
                  >
                    #{tag}
                  </button>
                {/each}
              </div>
            </section>
          {/if}

          {#if searchChannels.length > 0 && (searchFilter === 'all' || searchFilter === 'channels')}
            {@const shownChannels = searchFilter === 'all' ? searchChannels.slice(0, 4) : searchChannels}
            <section class="feed-search-panel" aria-label="Каналы">
              <div class="feed-search-panel__head">
                <h2 class="feed-search-panel__title">
                  Каналы
                  <span class="feed-search-panel__count">{searchChannels.length}</span>
                </h2>
                {#if searchFilter === 'all' && searchChannels.length > 4}
                  <button
                    type="button"
                    class="feed-search-panel__action"
                    onclick={() => { searchFilter = 'channels'; }}
                  >
                    Показать все
                  </button>
                {/if}
              </div>
              <div class="feed-search-channels-grid">
                {#each shownChannels as ch (ch.id)}
                  <div class="feed-search-channel">
                    <button
                      type="button"
                      class="feed-search-channel__main"
                      onclick={() => {
                        recordSearchHistory(searchQuery);
                        onOpenChannel(ch.id);
                      }}
                    >
                      <span class="feed-search-channel__avatar feed-search-channel__avatar--channel" aria-hidden="true">
                        <UserAvatar
                          src={channelAvatarUrl(ch.avatar)}
                          label={ch.title || `Канал #${ch.id}`}
                          shape="channel"
                        />
                      </span>
                      <span class="feed-search-channel__meta">
                        <span class="feed-search-channel__name">
                          <span class="feed-search-channel__name-text">{ch.title || `Канал #${ch.id}`}</span>
                          {#if ch.is_verified}
                            <span class="feed-search-channel__verified" title="Подтверждён" aria-hidden="true">{@html iconVerifiedSeal(15)}</span>
                          {/if}
                        </span>
                        <span class="feed-search-channel__subs">{formatCompactSubs(channelSubscriberCount(ch))} подп.</span>
                      </span>
                    </button>
                    {#if authed}
                      <button
                        type="button"
                        class="feed-search-channel__sub"
                        class:feed-search-channel__sub--on={!!ch.is_subscribed}
                        disabled={subscribeBusyId === ch.id}
                        aria-label={ch.is_subscribed ? 'Отписаться' : 'Подписаться'}
                        onclick={() => void onSubscribeChannel(ch.id, !ch.is_subscribed)}
                      >
                        {#if ch.is_subscribed}
                          {@html iconCheck(13)}
                        {:else}
                          {@html iconPlus(13)}
                        {/if}
                      </button>
                    {/if}
                  </div>
                {/each}
              </div>
            </section>
          {/if}

          {#if searchBlogs.length > 0 && (searchFilter === 'all' || searchFilter === 'blogs')}
            {@const shownBlogs = searchFilter === 'all' ? searchBlogs.slice(0, 4) : searchBlogs}
            <section class="feed-search-panel" aria-label="Блоги">
              <div class="feed-search-panel__head">
                <h2 class="feed-search-panel__title">
                  Блоги
                  <span class="feed-search-panel__count">{searchBlogs.length}</span>
                </h2>
                {#if searchFilter === 'all' && searchBlogs.length > 4}
                  <button
                    type="button"
                    class="feed-search-panel__action"
                    onclick={() => { searchFilter = 'blogs'; }}
                  >
                    Показать все
                  </button>
                {/if}
              </div>
              <div class="feed-search-channels-grid">
                {#each shownBlogs as ch (ch.id)}
                  <div class="feed-search-channel">
                    <button
                      type="button"
                      class="feed-search-channel__main"
                      onclick={() => {
                        recordSearchHistory(searchQuery);
                        onOpenChannel(ch.id);
                      }}
                    >
                      <span class="feed-search-channel__avatar" aria-hidden="true">
                        <UserAvatar
                          src={channelAvatarUrl(ch.avatar)}
                          label={ch.title || `Блог #${ch.id}`}
                          shape="circle"
                        />
                      </span>
                      <span class="feed-search-channel__meta">
                        <span class="feed-search-channel__name">
                          <span class="feed-search-channel__name-text">{ch.title || `Блог #${ch.id}`}</span>
                          {#if ch.is_verified}
                            <span class="feed-search-channel__verified" title="Подтверждён" aria-hidden="true">{@html iconVerifiedSeal(15)}</span>
                          {/if}
                        </span>
                        <span class="feed-search-channel__subs">{formatCompactSubs(channelSubscriberCount(ch))} подп.</span>
                      </span>
                    </button>
                    {#if authed}
                      <button
                        type="button"
                        class="feed-search-channel__sub"
                        class:feed-search-channel__sub--on={!!ch.is_subscribed}
                        disabled={subscribeBusyId === ch.id}
                        aria-label={ch.is_subscribed ? 'Отписаться' : 'Подписаться'}
                        onclick={() => void onSubscribeChannel(ch.id, !ch.is_subscribed)}
                      >
                        {#if ch.is_subscribed}
                          {@html iconCheck(13)}
                        {:else}
                          {@html iconPlus(13)}
                        {/if}
                      </button>
                    {/if}
                  </div>
                {/each}
              </div>
            </section>
          {/if}

          {#if searchArticles.length > 0 && (searchFilter === 'all' || searchFilter === 'articles')}
            <section class="feed-search-section" aria-label="Записи">
              <div class="feed-page__list">
                {#each visibleArticles as article (article.id)}
                  <FeedArticleCard
                    {article}
                    density={desktopLayout ? postDensity : 'card'}
                    selected={selectedArticleId === article.id}
                    onOpen={(a) => {
                      recordSearchHistory(searchQuery);
                      onOpenArticle(a);
                    }}
                    onDeselect={collapseSelectedComments}
                    onChannel={(cid) => {
                      recordSearchHistory(searchQuery);
                      onOpenChannel(cid);
                    }}
                    onVote={onVoteArticle}
                    onSubscribe={onSubscribeChannel}
                    hideSubscribe={hidePostSubscribe}
                    onArticleRemove={onArticleRemove}
                    onArticleChange={onArticleChange}
                    entryPoint={viewEntryPoint}
                    onRepost={(article) => void openComposer(null, article)}
                    onEdit={(article) => void openComposer(null, null, null, { editArticle: article })}
                  />
                {/each}
              </div>
            </section>
          {/if}

          {#if searchHasMore && (searchFilter === 'all' || searchFilter === 'articles')}
            {#if searchBusy}
              <div class="feed-page__list" aria-busy="true">
                <UiV2FeedPostSkeleton count={1} />
              </div>
            {/if}
            <div
              class="feed-page__sentinel"
              aria-hidden="true"
              use:infiniteScroll={{
                onLoad: loadMore,
                enabled: () => searchHasMore && !searchBusy && searchLoadState === 'ready',
                rootMargin: '600px',
              }}
            ></div>
          {/if}
        {/if}
      {:else if tab === 'history'}
        {#if historyItems.length === 0}
          <UiV2Card title={listFilterNeedle ? 'Ничего не найдено' : 'История пуста'}>
            <p class="feed-page__hint">
              {#if listFilterNeedle}
                По запросу «{listFilterQuery.trim()}» в истории нет записей.
              {:else}
                Открывайте каналы и записи — они появятся здесь.
              {/if}
            </p>
          </UiV2Card>
        {:else}
          <div class="feed-history">
            {#each historyGroups as group (group.key)}
              <section class="feed-history__day-group">
                <h2 class="feed-history__day">{group.label}</h2>
                {#each group.items as item (`${item.kind}-${item.id}-${item.at}`)}
                  {@const article = item.kind === 'post' ? historyArticles[item.id] : null}
                  {@const busy = item.kind === 'post' && !!historyArticleBusy[item.id]}
                  <article class="feed-history__item">
                    <p class="feed-history__when">
                      {item.kind === 'post' ? 'Просмотрено' : 'Открыто'}
                      {formatFeedRelativeTime(item.at)}
                    </p>
                    {#if article}
                      <FeedArticleCard
                        {article}
                        density={desktopLayout ? postDensity : 'card'}
                        selected={selectedArticleId === article.id}
                        onOpen={onOpenArticle}
                        onDeselect={collapseSelectedComments}
                        onChannel={onOpenChannel}
                        onVote={onVoteArticle}
                        onSubscribe={onSubscribeChannel}
            hideSubscribe={hidePostSubscribe}
                        onArticleRemove={onArticleRemove}
                        onArticleChange={onArticleChange}
              entryPoint={viewEntryPoint}
                        onRepost={(article) => void openComposer(null, article)}
            onEdit={(article) => void openComposer(null, null, null, { editArticle: article })}
                      />
                    {:else if busy}
                      <UiV2FeedPostSkeleton count={1} />
                    {:else}
                      <FeedHistoryMoment
                        title={item.title}
                        subtitle={item.kind === 'post'
                          ? 'Запись'
                          : (item.is_blog ? 'Блог' : 'Канал')}
                        avatar={item.avatar}
                        isBlog={!!item.is_blog}
                        isPost={item.kind === 'post'}
                        onOpen={() => onHistoryItemClick(item)}
                      />
                    {/if}
                  </article>
                {/each}
              </section>
            {/each}
          </div>
          {#if historyHasMore}
            <div
              class="feed-page__sentinel"
              aria-hidden="true"
              use:infiniteScroll={{
                onLoad: loadMoreHistory,
                enabled: () => historyHasMore,
                rootMargin: '500px',
              }}
            ></div>
          {/if}
        {/if}
      {:else if loadState === 'need-auth'}
        <UiV2Card title="Нужен вход">
          <p class="feed-page__hint">
            Войдите в аккаунт Anixart, чтобы видеть статьи каналов, на которые вы подписаны.
          </p>
          <UiV2Button variant="primary" label="Войти" onclick={() => requireAuth()} />
        </UiV2Card>
      {:else if loadState === 'loading'}
        <div class="feed-page__list" aria-busy="true">
          <UiV2FeedPostSkeleton count={4} />
        </div>
      {:else if loadState === 'error'}
        <UiV2ContentRetryOverlay message={errorMsg} onRetry={() => void reload()} />
      {:else if loadState === 'empty'}
        <UiV2Card title={tab === 'my' ? 'Ой, а подписок-то нет!' : 'Похоже, нет ни одной записи'}>
          <p class="feed-page__hint">
            {#if tab === 'my'}
              Подпишитесь на каналы в Anixart — тогда их записи появятся здесь.
            {:else if tab === 'history'}
              Открывайте каналы и записи — они появятся здесь.
            {:else if tab === 'drafts'}
              Если закрыть редактор с незаконченным текстом, запись появится здесь.
            {:else}
              В свежей ленте пока пусто. Загляните позже.
            {/if}
          </p>
        </UiV2Card>
      {:else}
        {@render newPostsPill(tab === 'my' ? 'my' : 'latest')}
        <div class="feed-page__list">
          {#each visibleArticles as article (article.id)}
            <FeedArticleCard
              {article}
              density={desktopLayout ? postDensity : 'card'}
              selected={selectedArticleId === article.id}
              onOpen={onOpenArticle}
              onDeselect={collapseSelectedComments}
              onChannel={onOpenChannel}
              onVote={onVoteArticle}
              onSubscribe={onSubscribeChannel}
              hideSubscribe={hidePostSubscribe}
              onArticleRemove={onArticleRemove}
              onArticleChange={onArticleChange}
              entryPoint={viewEntryPoint}
              onRepost={(article) => void openComposer(null, article)}
              onEdit={(article) => void openComposer(null, null, null, { editArticle: article })}
            />
          {/each}
        </div>
        {#if hasMore}
          {#if loadingMore}
            <div class="feed-page__list" aria-busy="true">
              <UiV2FeedPostSkeleton count={1} />
            </div>
          {/if}
          <div
            class="feed-page__sentinel"
            aria-hidden="true"
            use:infiniteScroll={{
              onLoad: loadMore,
              enabled: () => hasMore && !loadingMore && loadState === 'ready',
              rootMargin: '600px',
            }}
          ></div>
        {/if}
      {/if}
    </div>
  </div>

  {#if showGroupAside && groupAsideChannel}
    <aside class="feed-aside" aria-label="О группе">
      <FeedChannelPanel
        mode={isGroupPage ? 'aside' : 'full'}
        channel={groupAsideChannel}
        canWrite={managed.some((c) => c.id === groupAsideChannel.id)}
        canSuggest={canSuggestChannel}
        subscribeBusy={subscribeBusyId === groupAsideChannel.id}
        onSubscribe={onSubscribeChannel}
        onWrite={() => void openComposer(groupAsideChannel.id)}
        onSuggest={() => void openComposer(groupAsideChannel.id, null, null, { isSuggestion: true })}
        onMuted={(channelId) => patchChannelMuted(channelId, true)}
        onUnmuted={(channelId) => patchChannelMuted(channelId, false)}
        onUpdated={patchChannelInfo}
      />
    </aside>
  {:else if showUserAside && userAsideChannel}
    <aside class="feed-aside" aria-label="О пользователе">
      <FeedUserPanel
        channel={userAsideChannel}
        profileId={userAsideProfileId}
        authorHint={focusArticle?.author ?? null}
        onMuted={(channelId) => patchChannelMuted(channelId, true)}
        onUnmuted={(channelId) => patchChannelMuted(channelId, false)}
      />
    </aside>
  {/if}

  </div>
  {/if}

  <FeedDirectoryModal
    open={allSubsOpen}
    kind="subscriptions"
    onClose={closeAllSubscriptions}
    onSelectChannel={(id, ch) => void selectSubscription(id, false, ch)}
  />

  {#if channelFilterId != null && asideChannel}
    <FeedSuggestionsModal
      open={suggestionsModalOpen}
      channelId={channelFilterId}
      channelTitle={asideChannel.title || ''}
      onClose={() => { suggestionsModalOpen = false; }}
      onDeleted={() => {
        sidebarSuggestionCount = Math.max(0, sidebarSuggestionCount - 1);
        if (sidebarSuggestionCount === 0) suggestionsModalOpen = false;
      }}
    />
  {/if}

  <FeedArticleComposer
    open={composerOpen}
    channels={composerIsSuggestion && composerChannelId != null
      ? [{
          id: composerChannelId,
          title: asideChannel?.id === composerChannelId
            ? (asideChannel.title || `Канал #${composerChannelId}`)
            : (subscriptions.find((c) => c.id === composerChannelId)?.title || `Канал #${composerChannelId}`),
          avatar: asideChannel?.id === composerChannelId
            ? asideChannel.avatar
            : subscriptions.find((c) => c.id === composerChannelId)?.avatar,
          is_blog: false,
        }]
      : composerChannels}
    initialChannelId={composerChannelId}
    createBusy={createBusy}
    repostArticle={composerRepost}
    editArticle={composerEdit}
    draftId={composerDraftId}
    initialDraft={composerDraft}
    isSuggestion={composerIsSuggestion}
    onClose={closeComposer}
    onPublished={onArticlePublished}
    onCreateBlog={openBlogCreate}
  />

  <BlogCreateModal
    open={blogCreateOpen}
    knownManaged={managed}
    onClose={() => { blogCreateOpen = false; }}
    onCreated={onBlogCreated}
  />

  <ChannelCreateModal
    open={channelCreateOpen}
    onClose={() => { channelCreateOpen = false; }}
    onCreated={onChannelCreated}
  />

  <FeedManagedPopover
    open={dockManagedOpen}
    x={dockManagedX}
    y={dockManagedY}
    anchorEl={dockManagedAnchor}
    channels={managed}
    loading={managedBusy}
    hasBlog={!!managedBlog}
    createBusy={createBusy}
    onClose={() => { dockManagedOpen = false; }}
    onOpenChannel={(id) => openChannelFeed(id)}
    onWriteChannel={(id) => void openComposer(id)}
    onCreateChannel={openChannelCreate}
    onCreateBlog={openBlogCreate}
  />

  <UiV2PopupMenu
    open={dockDateMenuOpen}
    x={dockDateMenuX}
    y={dockDateMenuY}
    placement="anchor"
    dropdown={true}
    items={dockDateMenuItems}
    onClose={() => { dockDateMenuOpen = false; }}
    onCheckedChange={(id) => {
      dockDateMenuOpen = false;
      onDateChange(id);
    }}
  />
</div>
