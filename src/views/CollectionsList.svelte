<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import CollectionCard from '../components/CollectionCard.svelte';
  import type { CollectionCardData } from '../components/CollectionCard.svelte';
  import CollectionsSpotlight from '../components/collections/CollectionsSpotlight.svelte';
  import UiV2CollectionCardSkeleton from '../components/uikit-v2/UiV2CollectionCardSkeleton.svelte';
  import { segmentedGrid } from '../utils/segmented-grid';
  import DiscoverHero from '../components/DiscoverHero.svelte';
  import UiV2Button from '../components/uikit-v2/UiV2Button.svelte';
  import UiV2SectionHeader from '../components/uikit-v2/UiV2SectionHeader.svelte';
  import UiV2ReleaseCarousel from '../components/uikit-v2/UiV2ReleaseCarousel.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../components/uikit-v2/UiV2PopupMenu.svelte';
  import UiV2PillField from '../components/uikit-v2/UiV2PillField.svelte';
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import {
    iconArrowUpDown,
    iconChevronDown,
    iconLayoutGrid,
    iconPlus,
    iconSearch,
    iconSparkles,
    iconX,
  } from '../components/icons';
  import { shellIconSearch } from '../components/shell-icons';
  import { navigate } from '../stores/navigation';
  import { isAuthenticated, requireAuth } from '../stores/auth';
  import { ensureProfileId } from '../utils/profile';
  import { resolveJacksonRefs } from '../utils/jackson-refs';
  import { buildPosterUrl } from '../utils/posterUrl';
  import { openProfilePanel } from '../stores/profile-panel';
  import { closeLocalSearch, localSearchLabel, localSearchQuery } from '../stores/mobile-local-search';
  import { isMobileMode } from '../platform/mobile';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import {
    titlebarPageDock,
    type TitleBarPageDockAction,
    type TitleBarPageDockTab,
  } from '../stores/titlebar-page-dock';
  import {
    COLLECTION_HUB_SORT_OPTIONS,
    collectionHubSortLabel,
    defaultCollectionHubSort,
    initialCollectionListPage,
    initialCollectionPreviousPage,
    clearCollectionEditorDraft,
    mapCollectionCard,
  } from '../utils/collection';
  import {
    buildViewStateKey,
    getViewState,
    saveViewStateData,
    restoreScrollTop,
    resetScrollTop,
    registerActiveScrollKey,
  } from '../stores/view-state';

  type HubTab = 'overview' | 'recommended' | 'mine';

  interface CollectionsViewState {
    items: CollectionCardData[];
    page: number;
    previousPage: number;
    hasMore: boolean;
    loadState: 'loading' | 'error' | 'empty' | 'ready';
    errorMsg: string;
    selectedSort: number;
    totalCount: number | null;
    hubTab?: HubTab;
    spotlightIndex?: number;
  }

  interface Props {
    week?: boolean;
    /** Режим «Мои» (/collections/my) — коллекции своего профиля */
    mine?: boolean;
    /** Коллекции другого пользователя (/profile/:id/collections) */
    userId?: number | null;
  }

  let { week = false, mine = false, userId = null }: Props = $props();

  const desktopLayout = !isMobileMode();

  /** Чужой профиль: шапка с аватаром и ником, без «Создать» */
  const foreign = $derived(userId != null && userId > 0);
  type Mode = 'hub' | 'week' | 'mine' | 'foreign';
  const mode = $derived<Mode>(week ? 'week' : foreign ? 'foreign' : mine ? 'mine' : 'hub');

  let ownerLogin = $state('');
  let ownerAvatar = $state('');
  let ownerTotal = $state<number | null>(null);

  let items = $state<CollectionCardData[]>([]);
  let page = $state(0);
  let previousPage = $state(-1);
  let hasMore = $state(true);
  let isLoading = $state(false);
  let loadState = $state<'loading' | 'error' | 'empty' | 'ready'>('loading');
  let errorMsg = $state('');
  let totalCount = $state<number | null>(null);
  let selectedSort = $state(defaultCollectionHubSort());
  let profileId: number | null = null;
  /** Растёт при каждом сбросе списка — ответы устаревших запросов отбрасываются */
  let loadToken = 0;

  // ——— Хаб: подборки недели, «созданные вами», «под ваш вкус» ———
  let hubTab = $state<HubTab>('overview');
  let spotlightIndex = $state(0);
  let hubWeekly = $state<CollectionCardData[]>([]);
  let hubMine = $state<CollectionCardData[]>([]);
  let hubRecommended = $state<CollectionCardData[]>([]);
  let hubState = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
  let hubToken = 0;

  // Полный список «Мои» внутри вкладки хаба
  let myFullLoaded = $state(false);
  let myFullLoading = $state(false);
  let myTotalCount = $state<number | null>(null);

  // Сортировка (инлайн кнопка и кнопка в динамическом островке)
  let sortOpen = $state(false);
  let sortBtn = $state<HTMLButtonElement | null>(null);
  let dockSortOpen = $state(false);
  let dockSortAnchor = $state<HTMLButtonElement | null>(null);
  let dockSortX = $state(0);
  let dockSortY = $state(0);

  // Поиск в динамическом островке
  let dockSearchOpen = $state(false);
  let deskQuery = $state('');

  const sortItems = $derived<UiV2PopupMenuItem[]>(
    COLLECTION_HUB_SORT_OPTIONS.map((o) => ({
      id: String(o.value),
      label: o.label,
      type: 'radio',
      checked: selectedSort === o.value,
    })),
  );

  const isHub = $derived(mode === 'hub');
  const showHubSections = $derived(isHub && $isAuthenticated);
  const sortLabel = $derived(collectionHubSortLabel(selectedSort));
  const defaultSort = defaultCollectionHubSort();

  const listSort = $derived(week ? 4 : selectedSort);
  const listWhere = $derived(week ? 2 : 1);

  const pageTitle = $derived(
    week ? 'Коллекции недели' : mode === 'mine' ? 'Мои коллекции' : 'Коллекции',
  );
  const pageSubtitle = $derived(
    week
      ? 'Лучшие подборки за неделю'
      : foreign
        ? (ownerTotal != null ? collectionsCountLabel(ownerTotal) : '')
        : mode === 'mine' && totalCount != null
          ? collectionsCountLabel(totalCount)
          : '',
  );

  const totalLabel = $derived(totalCount != null ? `${formatTotal(totalCount)} всего` : '');

  const skeletonCount = $derived(mode === 'foreign' || mode === 'mine' ? 4 : 6);

  const searchQuery = $derived((isMobileMode() ? $localSearchQuery : deskQuery).trim().toLowerCase());

  function matchesQuery(it: CollectionCardData, q: string): boolean {
    if (!q) return true;
    const hay = `${it.title ?? ''} ${it.description ?? ''} ${it.creatorLogin ?? ''}`.toLowerCase();
    return hay.includes(q);
  }

  const visibleItems = $derived(
    searchQuery
      ? items.filter((it) => matchesQuery(it, searchQuery))
      : items,
  );

  const visibleRecommended = $derived(
    searchQuery
      ? hubRecommended.filter((it) => matchesQuery(it, searchQuery))
      : hubRecommended,
  );

  const visibleMine = $derived(
    searchQuery
      ? hubMine.filter((it) => matchesQuery(it, searchQuery))
      : hubMine,
  );

  const myBadgeCount = $derived(myTotalCount ?? (hubMine.length > 0 ? hubMine.length : null));

  function collectionsCountLabel(n: number): string {
    const m10 = n % 10;
    const m100 = n % 100;
    const word = m10 === 1 && m100 !== 11 ? 'коллекция'
      : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? 'коллекции'
        : 'коллекций';
    return `${formatTotal(n)} ${word}`;
  }

  /** 2 462 — как в приложении: разряды через пробел */
  function formatTotal(n: number): string {
    return new Intl.NumberFormat('ru-RU').format(Math.max(0, Math.floor(n))).replace(/\u00a0/g, ' ');
  }

  let wrapEl: HTMLElement | undefined = $state();
  let scrollEl: HTMLElement | null = null;
  let scrollListener: (() => void) | null = null;
  let unregisterScrollKey: (() => void) | null = null;

  function viewKey(): string {
    if (mode === 'foreign') return buildViewStateKey(`/profile/${userId}/collections`);
    if (mode === 'mine') return buildViewStateKey('/collections/my');
    return buildViewStateKey('/collections');
  }

  function openDockSort(e: MouseEvent, anchorEl: HTMLButtonElement) {
    e.stopPropagation();
    if (dockSortOpen) {
      dockSortOpen = false;
      return;
    }
    const r = anchorEl.getBoundingClientRect();
    dockSortAnchor = anchorEl;
    dockSortX = r.right;
    dockSortY = r.bottom + 8;
    dockSortOpen = true;
  }

  function selectHubTab(next: HubTab) {
    if (hubTab === next) return;
    hubTab = next;
    dockSortOpen = false;
    sortOpen = false;
    resetScrollTop();
    if (next === 'mine' && !myFullLoaded && !myFullLoading) {
      void loadAllMineForTab();
    }
  }

  async function loadAllMineForTab() {
    if (myFullLoading || myFullLoaded) return;
    const api = window.anixApi;
    if (!api?.collection?.profileCollections) return;
    myFullLoading = true;
    try {
      if (profileId == null) profileId = await ensureProfileId();
      if (!profileId) return;
      const merged: CollectionCardData[] = [];
      const seen = new Set<number>();
      let p = 0;
      while (p < 8) {
        const data = (await api.collection.profileCollections(profileId, p)) as {
          content?: unknown[];
          last?: boolean;
          total_count?: number;
        };
        if (p === 0 && typeof data?.total_count === 'number') {
          myTotalCount = data.total_count;
        }
        const batch = (data?.content ?? []) as Record<string, unknown>[];
        for (const raw of batch) {
          const card = mapCollectionCard(raw);
          if (!seen.has(card.id)) {
            seen.add(card.id);
            merged.push(card);
          }
        }
        if (data?.last === true || batch.length < 25) break;
        p += 1;
      }
      hubMine = merged;
      myFullLoaded = true;
    } catch {
      /* оставляем данные из hub */
    } finally {
      myFullLoading = false;
    }
  }

  /** Верхний динамический островок на ПК */
  $effect(() => {
    if (!desktopLayout) return;
    const curMode = mode;
    const auth = $isAuthenticated;
    const curHubTab = hubTab;
    const recCount = hubRecommended.length;
    const myBadge = myBadgeCount;
    const curSort = selectedSort;
    const curSortLabel = sortLabel;
    const sortDirty = curSort !== defaultSort;
    const isDockSortOpen = dockSortOpen;
    const isSearchOpen = dockSearchOpen;
    const q = deskQuery;
    const hasSearch = q.trim().length > 0;
    const oLogin = ownerLogin;
    const oAvatar = ownerAvatar;
    const sub = pageSubtitle;
    const title = pageTitle;

    if (curMode === 'hub') {
      const tabs: TitleBarPageDockTab[] = [
        { id: 'overview', label: 'Обзор' },
      ];
      if (auth && recCount > 0) {
        tabs.push({ id: 'recommended', label: 'Под ваш вкус', badge: recCount });
      }
      if (auth) {
        tabs.push({
          id: 'mine',
          label: 'Мои',
          badge: myBadge != null && myBadge > 0 ? myBadge : undefined,
        });
      }

      const actions: TitleBarPageDockAction[] = [
        {
          id: 'create',
          label: 'Создать коллекцию',
          icon: iconPlus(15),
          text: 'Создать',
          position: 'left',
          onClick: () => createCollection(),
        },
      ];

      if (curHubTab === 'overview') {
        actions.push({
          id: 'sort',
          label: `Сортировка: ${curSortLabel}`,
          icon: iconArrowUpDown(15),
          position: 'right',
          active: isDockSortOpen || sortDirty,
          accentDot: sortDirty,
          ariaHaspopup: 'menu',
          ariaExpanded: isDockSortOpen,
          onClick: (e, el) => openDockSort(e, el),
        });
      }

      actions.push({
        id: 'search',
        label: hasSearch ? `Поиск: ${q.trim()}` : 'Поиск коллекций',
        icon: shellIconSearch(15),
        position: 'right',
        active: hasSearch,
        accentDot: hasSearch,
        onClick: () => {
          dockSearchOpen = true;
        },
      });

      titlebarPageDock.set({
        pageTitle: 'Коллекции',
        tabs,
        activeTabId: curHubTab,
        onSelectTab: (id) => {
          if (id === 'overview' || id === 'recommended' || id === 'mine') {
            selectHubTab(id);
          }
        },
        search: {
          open: isSearchOpen,
          value: q,
          placeholder: curHubTab === 'overview'
            ? 'Фильтр или Enter для глобального поиска…'
            : 'Поиск по коллекциям…',
          onOpenChange: (next) => {
            dockSearchOpen = next;
          },
          onInput: (val) => {
            deskQuery = val;
          },
          onClear: () => {
            deskQuery = '';
          },
          onKeydown: (e) => {
            if (e.key === 'Enter' && !e.isComposing && curHubTab === 'overview') {
              const trimmed = deskQuery.trim();
              if (trimmed) {
                e.preventDefault();
                dockSearchOpen = false;
                navigate(`/search?tab=collections&q=${encodeURIComponent(trimmed)}`);
              }
            }
          },
        },
        actions,
      });
      return;
    }

    if (curMode === 'foreign') {
      const actions: TitleBarPageDockAction[] = [
        {
          id: 'search',
          label: hasSearch ? `Поиск: ${q.trim()}` : 'Поиск в коллекциях',
          icon: shellIconSearch(15),
          position: 'right',
          active: hasSearch,
          accentDot: hasSearch,
          onClick: () => {
            dockSearchOpen = true;
          },
        },
      ];
      titlebarPageDock.set({
        pageTitle: 'Коллекции',
        subtitle: sub || undefined,
        profile: oLogin
          ? {
              label: oLogin,
              avatarUrl: oAvatar || undefined,
              title: `Профиль ${oLogin}`,
              onClick: () => {
                if (userId) openProfilePanel(userId, { login: oLogin });
              },
            }
          : undefined,
        search: {
          open: isSearchOpen,
          value: q,
          placeholder: oLogin ? `Поиск в коллекциях у ${oLogin}…` : 'Поиск в коллекциях…',
          onOpenChange: (next) => {
            dockSearchOpen = next;
          },
          onInput: (val) => {
            deskQuery = val;
          },
          onClear: () => {
            deskQuery = '';
          },
        },
        actions,
      });
      return;
    }

    // mode === 'mine' | 'week'
    const actions: TitleBarPageDockAction[] = [
      {
        id: 'create',
        label: 'Создать коллекцию',
        icon: iconPlus(15),
        text: 'Создать',
        position: 'left',
        onClick: () => createCollection(),
      },
    ];
    if (curMode === 'mine') {
      actions.push({
        id: 'search',
        label: hasSearch ? `Поиск: ${q.trim()}` : 'Поиск в моих коллекциях',
        icon: shellIconSearch(15),
        position: 'right',
        active: hasSearch,
        accentDot: hasSearch,
        onClick: () => {
          dockSearchOpen = true;
        },
      });
    }
    titlebarPageDock.set({
      pageTitle: title,
      subtitle: sub || undefined,
      search: curMode === 'mine'
        ? {
            open: isSearchOpen,
            value: q,
            placeholder: 'Поиск в моих коллекциях…',
            onOpenChange: (next) => {
              dockSearchOpen = next;
            },
            onInput: (val) => {
              deskQuery = val;
            },
            onClear: () => {
              deskQuery = '';
            },
          }
        : undefined,
      actions,
    });
  });

  $effect(() => {
    if (!foreign) return;
    localSearchLabel.set(ownerLogin ? `Поиск в коллекциях у ${ownerLogin}` : 'Поиск в коллекциях');
  });
  $effect(() => {
    // Ищем по всем коллекциям, а не по первой странице
    if ((foreign || mode === 'mine') && searchQuery && hasMore && !isLoading && loadState === 'ready') {
      void untrack(() => loadPage());
    }
  });

  /** Хаб грузим один раз (даже без авторизации можно подгрузить недельные подборки) */
  $effect(() => {
    if (mode !== 'hub') return;
    if (hubState !== 'idle') return;
    const auth = $isAuthenticated;
    untrack(() => void loadHub(auth));
  });

  async function loadHub(authenticated: boolean) {
    if (hubState === 'loading' || hubState === 'ready') return;
    hubState = 'loading';
    const token = ++hubToken;
    const api = window.anixApi;
    if (!api) {
      hubState = 'error';
      return;
    }
    if (!authenticated || typeof api.collection?.hub !== 'function') {
      await loadHubFallback(authenticated);
      if (token === hubToken) hubState = 'ready';
      return;
    }
    try {
      const data = await api.collection.hub();
      if (token !== hubToken) return;
      if (data?.code != null && data.code !== 0) {
        await loadHubFallback(authenticated);
        if (token === hubToken) hubState = 'ready';
        return;
      }
      const toCards = (list: unknown[] | undefined) =>
        (list ?? []).map((raw) => mapCollectionCard(raw as Record<string, unknown>));
      hubWeekly = toCards(data.weekly);
      hubMine = toCards(data.my);
      hubRecommended = toCards(data.recommended);
      hubState = 'ready';
    } catch {
      if (token !== hubToken) return;
      await loadHubFallback(authenticated);
      if (token === hubToken) hubState = 'ready';
    }
  }

  /**
   * Запасной путь для сборок, где GET collection/hub ещё нет (или без авторизации):
   * «Популярные за неделю» — discover/collectionsWeek, «Созданные вами» — коллекции профиля.
   */
  async function loadHubFallback(authenticated: boolean) {
    const api = window.anixApi;
    if (!api) return;
    const toCards = (list: unknown[] | undefined) =>
      (list ?? []).map((raw) => mapCollectionCard(raw as Record<string, unknown>));
    await Promise.all([
      (async () => {
        if (!api.discover?.collectionsWeek) return;
        try {
          const data = await api.discover.collectionsWeek(-1, 0);
          hubWeekly = toCards(data?.content);
        } catch {
          /* секция просто не покажется */
        }
      })(),
      (async () => {
        if (!authenticated || !api.collection?.profileCollections) return;
        try {
          if (profileId == null) profileId = await ensureProfileId();
          if (!profileId) return;
          const data = await api.collection.profileCollections(profileId, 0);
          hubMine = toCards(data?.content);
          if (typeof (data as { total_count?: number })?.total_count === 'number') {
            myTotalCount = (data as { total_count?: number }).total_count ?? null;
          }
        } catch {
          /* секция просто не покажется */
        }
      })(),
    ]);
  }

  async function loadOwner(id: number) {
    try {
      const info = resolveJacksonRefs(await window.anixApi?.profile.info(id) as Record<string, unknown>);
      const p = info?.profile as { login?: string; avatar?: string } | undefined;
      ownerLogin = p?.login ?? '';
      ownerAvatar = p?.avatar ? buildPosterUrl(p.avatar) : '';
    } catch {
      /* шапка без ника — не критично */
    }
  }

  function snapshot(): CollectionsViewState {
    return {
      items,
      page,
      previousPage,
      hasMore,
      loadState,
      errorMsg,
      selectedSort,
      totalCount,
      hubTab,
      spotlightIndex,
    };
  }

  function applySnapshot(s: CollectionsViewState) {
    selectedSort = s.selectedSort;
    items = s.items;
    page = s.page;
    previousPage = s.previousPage;
    hasMore = s.hasMore;
    loadState = s.loadState;
    errorMsg = s.errorMsg;
    totalCount = s.totalCount ?? null;
    if (s.hubTab) hubTab = s.hubTab;
    if (typeof s.spotlightIndex === 'number') spotlightIndex = s.spotlightIndex;
  }

  function resetList() {
    loadToken += 1;
    isLoading = false;
    items = [];
    page = mode === 'mine' || mode === 'foreign' ? 0 : initialCollectionListPage(listSort);
    previousPage = initialCollectionPreviousPage();
    hasMore = true;
    loadState = 'loading';
  }

  function onSortChange(sort: number) {
    if (sort === selectedSort) return;
    selectedSort = sort;
    resetScrollTop();
    resetList();
    void loadPage();
  }

  /** Повтор после ошибки: сбрасываем «конец списка», иначе loadPage сразу выйдет */
  function retryLoad() {
    if (isLoading) return;
    hasMore = true;
    loadState = 'loading';
    void loadPage();
  }

  function createCollection() {
    if (!requireAuth()) return;
    clearCollectionEditorDraft();
    navigate('/collections/create');
  }

  function showAllMine() {
    if (!requireAuth()) return;
    if (desktopLayout && isHub) {
      selectHubTab('mine');
      return;
    }
    navigate('/collections/my');
  }

  async function loadMinePage(token: number) {
    if (!window.anixApi?.collection?.profileCollections) return;
    if (foreign) profileId = userId;
    else if (profileId == null) profileId = await ensureProfileId();
    if (token !== loadToken) return;
    if (profileId == null) {
      errorMsg = 'Не удалось определить профиль';
      loadState = 'error';
      return;
    }
    const nextPage = page;
    const data = (await window.anixApi.collection.profileCollections(profileId, nextPage)) as {
      content?: unknown[];
      last?: boolean;
      total_count?: number;
    };
    if (token !== loadToken) return;
    if (nextPage === 0 && typeof data?.total_count === 'number') {
      ownerTotal = data.total_count;
      totalCount = data.total_count;
    }
    const content = (data?.content ?? []) as Record<string, unknown>[];
    if (!content.length) {
      hasMore = false;
      if (items.length === 0) loadState = 'empty';
      return;
    }
    const known = new Set(items.map((c) => c.id));
    items = [...items, ...content.map(mapCollectionCard).filter((c) => {
      if (known.has(c.id)) return false;
      known.add(c.id);
      return true;
    })];
    page = nextPage + 1;
    if (data.last === true || content.length < 25) hasMore = false;
    loadState = 'ready';
    requestAnimationFrame(checkIfNeedsMore);
  }

  async function loadPage() {
    if (isLoading || !hasMore) return;
    if (mode === 'mine' || mode === 'foreign') {
      const token = loadToken;
      isLoading = true;
      try {
        await loadMinePage(token);
      } catch (err) {
        if (token === loadToken && items.length === 0) {
          errorMsg = headlineFromLoadError(err);
          loadState = 'error';
        }
      } finally {
        if (token === loadToken) isLoading = false;
      }
      return;
    }
    if (!window.anixApi?.collection?.all) return;

    const token = loadToken;
    isLoading = true;
    const nextPage = page;
    if (
      nextPage === initialCollectionListPage(listSort)
      && previousPage === initialCollectionPreviousPage()
      && items.length === 0
      && loadState !== 'error'
    ) {
      loadState = 'loading';
    }

    try {
      const requestPage = page;
      const requestPreviousPage = previousPage;
      const data = (await window.anixApi.collection.all(requestPage, {
        sort: listSort,
        where: listWhere,
        previousPage: requestPreviousPage,
      })) as {
        content?: unknown[];
        last?: boolean;
        total_page_count?: number;
        current_page?: number;
        total_count?: number;
        code?: number;
      };
      if (token !== loadToken) return;
      const content = (data?.content ?? []) as Record<string, unknown>[];
      if (data?.code != null && data.code !== 0) {
        hasMore = false;
        if (items.length === 0) {
          errorMsg = `Ошибка API (код ${data.code})`;
          loadState = 'error';
        }
        return;
      }
      if (typeof data.total_count === 'number') totalCount = data.total_count;
      if (!content.length) {
        hasMore = false;
        if (items.length === 0) loadState = 'empty';
        return;
      }
      const known = new Set(items.map((c) => c.id));
      items = [...items, ...content.map(mapCollectionCard).filter((c) => {
        if (known.has(c.id)) return false;
        known.add(c.id);
        return true;
      })];
      previousPage = requestPage;
      page = requestPage + 1;
      const totalPages = typeof data.total_page_count === 'number' ? data.total_page_count : null;
      const currentPage = typeof data.current_page === 'number' ? data.current_page : requestPage;
      if (data.last === true) {
        hasMore = false;
      } else if (totalPages != null) {
        hasMore = currentPage + 1 < totalPages;
      } else {
        hasMore = content.length >= 25;
      }
      loadState = 'ready';
      requestAnimationFrame(checkIfNeedsMore);
    } catch (err) {
      if (token === loadToken && items.length === 0) {
        errorMsg = headlineFromLoadError(err);
        loadState = 'error';
      }
    } finally {
      if (token === loadToken) isLoading = false;
    }
  }

  function checkIfNeedsMore() {
    if (!scrollEl || !hasMore || isLoading) return;
    if (desktopLayout && isHub && hubTab !== 'overview') return;
    const distance = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
    if (distance < 300) void loadPage();
  }

  function attachScroll() {
    const el = (wrapEl?.closest('.page__scroll') as HTMLElement | null)
      ?? document.getElementById('content');
    if (!el) return;
    scrollEl = el;
    scrollListener = () => checkIfNeedsMore();
    el.addEventListener('scroll', scrollListener);
  }

  function detachScroll() {
    if (scrollEl && scrollListener) scrollEl.removeEventListener('scroll', scrollListener);
    scrollEl = null;
    scrollListener = null;
  }

  onMount(() => {
    unregisterScrollKey = registerActiveScrollKey(() => viewKey());
    if (foreign && userId) void loadOwner(userId);
    if (foreign) closeLocalSearch();

    const cached = mode === 'hub' || mode === 'week' ? getViewState<CollectionsViewState>(viewKey()) : null;
    if (cached?.data && cached.data.items.length > 0) {
      applySnapshot(cached.data);
      requestAnimationFrame(() => {
        attachScroll();
        void restoreScrollTop(cached.scrollTop, { maxWaitMs: 5000 });
      });
      return;
    }

    selectedSort = mode === 'week' ? 4 : defaultCollectionHubSort();
    page = mode === 'mine' || mode === 'foreign' ? 0 : initialCollectionListPage(listSort);
    previousPage = initialCollectionPreviousPage();
    requestAnimationFrame(attachScroll);
    void loadPage();
  });

  onDestroy(() => {
    if (foreign) closeLocalSearch();
    unregisterScrollKey?.();
    unregisterScrollKey = null;
    if (mode === 'hub' || mode === 'week') saveViewStateData(viewKey(), snapshot());
    detachScroll();
    if (desktopLayout) titlebarPageDock.set(null);
  });

  function onSortMenuChange(id: string) {
    sortOpen = false;
    dockSortOpen = false;
    onSortChange(Number(id));
  }

  function clearSearch() {
    deskQuery = '';
    dockSearchOpen = false;
  }
</script>

{#snippet userSearch()}
  <div class="bm-tools" role="search">
    <div class="bm-tools__search">
      <UiV2PillField
        size="md"
        type="search"
        label={ownerLogin ? `Поиск в коллекциях у ${ownerLogin}` : 'Поиск в коллекциях'}
        value={deskQuery}
        autocomplete="off"
        spellcheck={false}
        oninput={(e) => (deskQuery = (e.currentTarget as HTMLInputElement).value)}
      >
        {#snippet icon()}{@html iconSearch(16)}{/snippet}
      </UiV2PillField>
      {#if deskQuery}
        <button type="button" class="bm-tools__clear" aria-label="Очистить поиск" onclick={() => (deskQuery = '')}>
          {@html iconX(14)}
        </button>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet weekHeaderActions()}
  <UiV2Button
    label="Создать"
    size="sm"
    variant="chrome"
    class="collections-create"
    onclick={createCollection}
  >
    {#snippet icon()}{@html iconPlus(16)}{/snippet}
  </UiV2Button>
{/snippet}

{#snippet createTile()}
  <div class="uiv2-collection uiv2-collection--poster collections-hub__create-card">
    <span class="uiv2-collection__deck" aria-hidden="true">
      <span class="uiv2-collection__sheet uiv2-collection__sheet--back"></span>
      <span class="uiv2-collection__sheet uiv2-collection__sheet--mid"></span>
    </span>
    <UiV2Button
      label="Создать коллекцию"
      class="uiv2-collection__media uiv2-collection__media--poster collections-hub__create-tile"
      onclick={createCollection}
    >
      {#snippet icon()}{@html iconPlus(18)}{/snippet}
    </UiV2Button>
  </div>
{/snippet}

<div
  class="view view-collections-list discover-page collections-page"
  class:collections-page--mine={mode === 'mine'}
  class:collections-page--desktop={desktopLayout}
  bind:this={wrapEl}
>
  {#if !desktopLayout}
    {#if mode === 'mine'}
      <UiV2SectionHeader title="Все созданные вами" />
    {:else if !isHub}
      <DiscoverHero
        title={pageTitle}
        subtitle={pageSubtitle}
        avatarUrl={foreign ? ownerAvatar : undefined}
        login={foreign ? ownerLogin : undefined}
        onTitleClick={foreign && userId ? () => openProfilePanel(userId!, { login: ownerLogin }) : undefined}
        actions={week ? weekHeaderActions : undefined}
      />
    {/if}

    {#if showHubSections}
      <section class="collections-hub__section">
        <UiV2SectionHeader
          title="Созданные вами"
          moreLabel={hubMine.length > 0 ? 'Показать все' : undefined}
          onShowAll={hubMine.length > 0 ? showAllMine : undefined}
        />
        <UiV2ReleaseCarousel scrollbar={false} measureKey={hubMine.length}>
          <div class="collections-hub__rail-item collections-hub__rail-item--wide">
            {@render createTile()}
          </div>
          {#each hubMine as item (item.id)}
            <div class="collections-hub__rail-item collections-hub__rail-item--wide">
              <CollectionCard data={item} layout="poster" variant="wide" />
            </div>
          {/each}
        </UiV2ReleaseCarousel>
      </section>
    {/if}

    {#if showHubSections && hubState === 'ready'}
      {#if hubWeekly.length > 0}
        <section class="collections-hub__section">
          <UiV2SectionHeader title="Популярные за неделю" />
          <UiV2ReleaseCarousel scrollbar={false} measureKey={hubWeekly.length}>
            {#each hubWeekly as item (item.id)}
              <div class="collections-hub__rail-item collections-hub__rail-item--wide">
                <CollectionCard data={item} layout="poster" variant="wide" />
              </div>
            {/each}
          </UiV2ReleaseCarousel>
        </section>
      {/if}

      {#if hubRecommended.length > 0}
        <section class="collections-hub__section">
          <UiV2SectionHeader title="Под ваш вкус" />
          <UiV2ReleaseCarousel scrollbar={false} measureKey={hubRecommended.length}>
            {#each hubRecommended as item (item.id)}
              <div class="collections-hub__rail-item collections-hub__rail-item--wide">
                <CollectionCard data={item} layout="poster" variant="wide" />
              </div>
            {/each}
          </UiV2ReleaseCarousel>
        </section>
      {/if}
    {/if}
  {/if}

  {#if desktopLayout && isHub && hubTab === 'recommended'}
    <!-- ── Вкладка «Под ваш вкус» ── -->
    {#if visibleRecommended.length === 0}
      <div class="search-state-stage" in:fade={{ duration: 160 }}>
        <div class="search-state-card">
          <span class="search-state-card__icon" aria-hidden="true">
            {@html searchQuery ? shellIconSearch(22) : iconSparkles(22)}
          </span>
          <p class="search-state-card__title">Ничего не найдено</p>
          <p class="search-state-card__text">
            {#if searchQuery}
              По запросу «{deskQuery.trim()}» среди рекомендаций пусто
            {:else}
              Персональные рекомендации появятся после просмотра и оценок аниме
            {/if}
          </p>
          <div class="search-state-card__actions">
            {#if searchQuery}
              <button type="button" class="search-state-card__pill" onclick={clearSearch}>Сбросить поиск</button>
            {/if}
            <button
              type="button"
              class="search-state-card__pill search-state-card__pill--muted"
              onclick={() => selectHubTab('overview')}
            >К обзору</button>
          </div>
        </div>
      </div>
    {:else}
      <div class="collections-hub__grid" use:segmentedGrid>
        {#each visibleRecommended as item (item.id)}
          <CollectionCard data={item} layout="poster" variant="wide" />
        {/each}
      </div>
    {/if}
  {:else if desktopLayout && isHub && hubTab === 'mine'}
    <!-- ── Вкладка «Мои коллекции» ── -->
    {#if myFullLoading && hubMine.length === 0}
      <div class="collections-hub__grid" aria-busy="true" use:segmentedGrid={{ active: true, centerFew: false }}>
        <UiV2CollectionCardSkeleton layout="poster" bare count={4} />
      </div>
    {:else if visibleMine.length === 0}
      <div class="search-state-stage" in:fade={{ duration: 160 }}>
        <div class="search-state-card">
          <span class="search-state-card__icon" aria-hidden="true">
            {@html searchQuery ? shellIconSearch(22) : iconLayoutGrid(22)}
          </span>
          <p class="search-state-card__title">
            {searchQuery ? 'Ничего не найдено' : 'У вас пока нет коллекций'}
          </p>
          <p class="search-state-card__text">
            {#if searchQuery}
              По запросу «{deskQuery.trim()}» среди ваших коллекций пусто
            {:else}
              Соберите любимые тайтлы в подборку и поделитесь с другими
            {/if}
          </p>
          <div class="search-state-card__actions">
            {#if searchQuery}
              <button type="button" class="search-state-card__pill" onclick={clearSearch}>Сбросить поиск</button>
            {:else}
              <button type="button" class="search-state-card__pill" onclick={createCollection}>Создать коллекцию</button>
            {/if}
            <button
              type="button"
              class="search-state-card__pill search-state-card__pill--muted"
              onclick={() => selectHubTab('overview')}
            >К обзору</button>
          </div>
        </div>
      </div>
    {:else}
      <div class="collections-hub__grid" use:segmentedGrid>
        {#each visibleMine as item (item.id)}
          <CollectionCard data={item} layout="poster" variant="wide" />
        {/each}
      </div>
    {/if}
  {:else}
    <!-- ── Вкладка «Обзор» (ПК) или стандартные режимы (week / mine / foreign / mobile) ── -->
    {#if desktopLayout && isHub && !searchQuery}
      {#if hubWeekly.length > 0}
        <div class="collections-hub__spotlight-wrap">
          <CollectionsSpotlight
            items={hubWeekly}
            badgeLabel="Популярное за неделю"
            initialActiveIndex={spotlightIndex}
            onActiveIndexChange={(idx) => { spotlightIndex = idx; }}
          />
        </div>
      {:else if hubState === 'loading'}
        <div class="collections-hub__spotlight-wrap" aria-hidden="true">
          <div class="collections-spotlight-skel">
            <div class="collections-spotlight-skel__main">
              <div class="collections-spotlight-skel__media"></div>
              <div class="collections-spotlight-skel__bar"></div>
            </div>
            <div class="collections-spotlight-skel__rail">
              <div class="collections-spotlight-skel__head"></div>
              {#each [1, 2, 3, 4, 5] as n (n)}
                <div class="collections-spotlight-skel__row"></div>
              {/each}
            </div>
          </div>
        </div>
      {/if}

      {#if showHubSections && hubState === 'ready' && hubRecommended.length > 0}
        <section class="collections-hub__section">
          <UiV2SectionHeader
            title="Под ваш вкус"
            moreLabel="Показать все"
            onShowAll={() => selectHubTab('recommended')}
          />
          <UiV2ReleaseCarousel scrollbar={false} measureKey={hubRecommended.length}>
            {#each hubRecommended as item (item.id)}
              <div class="collections-hub__rail-item collections-hub__rail-item--wide">
                <CollectionCard data={item} layout="poster" variant="wide" />
              </div>
            {/each}
          </UiV2ReleaseCarousel>
        </section>
      {/if}
    {/if}

    {#if isHub}
      <div class="collections-hub__toolbar">
        <div class="collections-hub__toolbar-left">
          {#if desktopLayout}
            <h2 class="collections-hub__heading">
              {searchQuery ? `Фильтр: «${deskQuery.trim()}»` : 'Все коллекции'}
            </h2>
          {/if}
          {#if totalLabel && !searchQuery}
            <span class="collections-hub__total" aria-live="polite">{totalLabel}</span>
          {/if}
        </div>
        <button
          bind:this={sortBtn}
          type="button"
          class="collections-hub__sort"
          aria-haspopup="menu"
          aria-expanded={sortOpen}
          aria-label={`Сортировка: ${sortLabel}`}
          onclick={() => (sortOpen = !sortOpen)}
        >
          <span class="collections-hub__sort-icon" aria-hidden="true">{@html iconArrowUpDown(15)}</span>
          <span class="collections-hub__sort-label">{sortLabel}</span>
          <span class="collections-hub__sort-chevron" aria-hidden="true">{@html iconChevronDown(14)}</span>
        </button>
      </div>
      <UiV2PopupMenu
        open={sortOpen}
        dropdown
        anchor={sortBtn}
        title={isMobileMode() ? 'Сортировка' : ''}
        items={sortItems}
        onClose={() => (sortOpen = false)}
        onCheckedChange={(id) => onSortMenuChange(id)}
      />
    {/if}

    {#if loadState === 'loading' && items.length === 0}
      <div class="collections-hub__grid" aria-busy="true" use:segmentedGrid={{ active: true, centerFew: false }}>
        {#if mode === 'mine' && !desktopLayout}{@render createTile()}{/if}
        <UiV2CollectionCardSkeleton layout="poster" bare count={skeletonCount} />
      </div>
    {:else if loadState === 'error'}
      <UiV2ContentRetryOverlay message={errorMsg} onRetry={retryLoad} />
    {:else if loadState === 'empty'}
      <div class="search-state-stage" in:fade={{ duration: 160 }}>
        <div class="search-state-card">
          <span class="search-state-card__icon" aria-hidden="true">{@html iconLayoutGrid(22)}</span>
          <p class="search-state-card__title">
            {mode === 'mine' ? 'У вас пока нет коллекций' : 'Коллекций пока нет'}
          </p>
          {#if mode === 'mine'}
            <p class="search-state-card__text">Соберите любимые тайтлы в подборку и поделитесь с другими</p>
            <div class="search-state-card__actions">
              <button type="button" class="search-state-card__pill" onclick={createCollection}>Создать коллекцию</button>
            </div>
          {/if}
        </div>
      </div>
    {:else if searchQuery && visibleItems.length === 0 && !isLoading}
      <div class="search-state-stage" in:fade={{ duration: 160 }}>
        <div class="search-state-card">
          <span class="search-state-card__icon" aria-hidden="true">{@html shellIconSearch(22)}</span>
          <p class="search-state-card__title">Ничего не найдено</p>
          <p class="search-state-card__text">
            По запросу «{deskQuery.trim()}» среди загруженных коллекций пусто
          </p>
          <div class="search-state-card__actions">
            {#if isHub}
              <button
                type="button"
                class="search-state-card__pill"
                onclick={() => navigate(`/search?tab=collections&q=${encodeURIComponent(deskQuery.trim())}`)}
              >Искать во всём каталоге</button>
            {/if}
            <button type="button" class="search-state-card__pill search-state-card__pill--muted" onclick={clearSearch}>Сбросить</button>
          </div>
        </div>
      </div>
    {:else}
      <div class="collections-hub__grid" use:segmentedGrid>
        {#if mode === 'mine' && !desktopLayout}{@render createTile()}{/if}
        {#each visibleItems as item (item.id)}
          <CollectionCard data={item} layout="poster" variant="wide" />
        {/each}
      </div>
      {#if isLoading}
        <div class="collections-hub__grid" aria-busy="true" use:segmentedGrid={{ active: true, centerFew: false }}>
          <UiV2CollectionCardSkeleton layout="poster" bare count={3} />
        </div>
      {/if}
    {/if}
  {/if}
</div>

<UiV2PopupMenu
  open={dockSortOpen}
  x={dockSortX}
  y={dockSortY}
  align="right"
  anchorEl={dockSortAnchor}
  items={sortItems}
  onClose={() => { dockSortOpen = false; }}
  onCheckedChange={(id) => onSortMenuChange(id)}
/>
