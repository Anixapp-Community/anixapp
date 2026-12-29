<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { flip } from 'svelte/animate';
  import { fly, fade } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { uiDuration } from '../../utils/ui-motion';
  import { listFluoRooms, type FluoRoomListItem } from '../../fluo/rooms-api';
  import { subscribeFluoCatalog } from '../../fluo/catalog-ws';
  import type {
    FluoControlMode,
    FluoCreateRoomOptions,
    FluoRoomVisibility,
  } from '../../fluo/types';
  import { fluoPlaybackControlMode, fluoAnimeSelectModeOf } from '../../fluo/types';
  import {
    createLobbyRoomAndOpenPlayer,
    joinLobbyRoomAndOpenPlayer,
    FluoJoinError,
  } from '../../utils/lobby-player';
  import { resolveCdnAssetUrl } from '../../utils/posterUrl';
  import { fmtTime } from '../Watch/_utils';
  import { handleUserProfileClick } from '../../stores/user-profile';
  import { getSearchParams } from '../../router';
  import { navigate } from '../../stores/navigation';
  import { showToast } from '../../stores/toast';
  import { isMobileMode } from '../../platform/mobile';
  import { getCardLayout, type CardLayout } from '../../prefs';
  import {
    titlebarPageDock,
    type TitleBarPageDockAction,
    type TitleBarPageDockTab,
  } from '../../stores/titlebar-page-dock';
  import { segmentedGrid } from '../../utils/segmented-grid';
  import {
    iconArrowUpDown,
    iconCopy,
    iconExternalLink,
    iconKeyRound,
    iconLock,
    iconMessageCircle,
    iconPause,
    iconPlay,
    iconPlus,
    iconSignal,
    iconUsers,
    iconVote,
    iconX,
  } from '../../components/uikit-v3/icons';
  import { shellIconSearch } from '../../components/uikit-v3/icons';
  import UiButton from '../../components/uikit-v3/UiButton.svelte';
  import DiscoverHero from '../../components/DiscoverHero.svelte';
  import UiInput from '../../components/uikit-v3/UiInput.svelte';
  import UiSearchField from '../../components/uikit-v3/UiSearchField.svelte';
  import UiTooltip from '../../components/uikit-v3/UiTooltip.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../../components/uikit-v3/UiPopupMenu.svelte';
  import FluoCreateRoomModal from '../../components/FluoCreateRoomModal.svelte';
  import UiRetryOverlay from '../../components/uikit-v3/UiRetryOverlay.svelte';

  type FluoFilterTab = 'all' | 'public' | 'closed';
  type FluoSortMode = 'viewers' | 'playing' | 'newest';

  const desktopLayout = !isMobileMode();

  let rooms = $state<FluoRoomListItem[]>([]);
  let loadState = $state<'loading' | 'ready' | 'error'>('loading');
  let errorMsg = $state('');
  let cardLayout = $state<CardLayout>(getCardLayout());

  let activeTab = $state<FluoFilterTab>('all');
  let sortMode = $state<FluoSortMode>('viewers');
  let searchOpen = $state(false);
  let searchQuery = $state('');

  let joinCode = $state('');
  let joinBusy = $state(false);
  let joinHint = $state('');
  let joinHintError = $state(false);
  let joinModalOpen = $state(false);

  let createOpen = $state(false);
  let createBusy = $state(false);
  let createHint = $state('');

  let passwordOpen = $state(false);
  let passwordRoom: FluoRoomListItem | null = $state(null);
  let passwordValue = $state('');
  let passwordBusy = $state(false);
  let passwordHint = $state('');

  let sortMenuOpen = $state(false);
  let sortMenuAnchor = $state<HTMLButtonElement | null>(null);
  let sortMenuX = $state(0);
  let sortMenuY = $state(0);

  let ctxRoom = $state<FluoRoomListItem | null>(null);
  let ctxX = $state(0);
  let ctxY = $state(0);

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let unsubCatalog: (() => void) | null = null;

  const publicCount = $derived(rooms.filter((r) => r.visibility === 'public').length);
  const closedCount = $derived(rooms.filter((r) => r.visibility === 'closed').length);

  const normalizedQuery = $derived(searchQuery.trim().toLocaleLowerCase('ru-RU'));
  const looksLikeCode = $derived(/^[A-Za-z0-9_-]{3,16}$/.test(searchQuery.trim()));

  const filteredRooms = $derived.by(() => {
    let list = rooms;
    if (activeTab === 'public') {
      list = list.filter((r) => r.visibility === 'public');
    } else if (activeTab === 'closed') {
      list = list.filter((r) => r.visibility === 'closed');
    }

    if (normalizedQuery) {
      list = list.filter((r) => {
        const hay = [
          displayName(r),
          r.code,
          r.content?.title,
          r.content?.dubberName,
          r.content?.sourceName,
          r.hostLogin,
          ...r.participants.map((p) => p.login),
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('ru-RU');
        return hay.includes(normalizedQuery);
      });
    }

    const sorted = [...list];
    if (sortMode === 'viewers') {
      sorted.sort((a, b) => (b.participantCount - a.participantCount) || (b.createdAt - a.createdAt));
    } else if (sortMode === 'playing') {
      sorted.sort((a, b) => {
        const score = (r: FluoRoomListItem) => (r.content ? (r.content.paused ? 1 : 2) : 0);
        return (score(b) - score(a)) || (b.participantCount - a.participantCount) || (b.createdAt - a.createdAt);
      });
    } else {
      sorted.sort((a, b) => b.createdAt - a.createdAt);
    }
    return sorted;
  });

  const sortMenuItems = $derived<UiPopupMenuItem[]>([
    {
      id: 'viewers',
      label: 'По числу зрителей',
      type: 'radio',
      checked: sortMode === 'viewers',
    },
    {
      id: 'playing',
      label: 'Сначала идёт просмотр',
      type: 'radio',
      checked: sortMode === 'playing',
    },
    {
      id: 'newest',
      label: 'Сначала новые',
      type: 'radio',
      checked: sortMode === 'newest',
    },
  ]);

  const ctxMenuItems = $derived.by((): UiPopupMenuItem[] => {
    if (!ctxRoom) return [];
    const items: UiPopupMenuItem[] = [
      {
        id: 'join',
        label: ctxRoom.visibility === 'closed' ? 'Войти по паролю' : 'Войти в комнату',
        icon: ctxRoom.visibility === 'closed' ? iconLock(16) : iconPlay(16),
      },
    ];
    if (ctxRoom.code) {
      items.push({
        id: 'copy-code',
        label: `Копировать код (${ctxRoom.code})`,
        icon: iconCopy(16),
      });
    }
    if (ctxRoom.content?.releaseId) {
      items.push({
        id: 'open-release',
        label: 'Открыть страницу аниме',
        icon: iconExternalLink(16),
        dividerBefore: true,
      });
    }
    return items;
  });

  function sortLabel(mode: FluoSortMode): string {
    if (mode === 'playing') return 'Сначала идёт просмотр';
    if (mode === 'newest') return 'Сначала новые';
    return 'По числу зрителей';
  }

  function applyRooms(next: FluoRoomListItem[], source: 'ws' | 'http' = 'http'): void {
    // Закешированный пустой GET не должен затирать живой каталог с WS
    if (source === 'http' && next.length === 0 && rooms.length > 0) return;
    rooms = next;
    loadState = 'ready';
    errorMsg = '';
  }

  async function refreshRooms(silent = false) {
    if (!silent && rooms.length === 0 && loadState !== 'error') loadState = 'loading';
    try {
      applyRooms(await listFluoRooms(), 'http');
    } catch {
      if (!rooms.length) {
        loadState = 'error';
        errorMsg = 'Не удалось загрузить комнаты';
      }
    }
  }

  function onFocus() {
    void refreshRooms(true);
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') void refreshRooms(true);
  }

  function onLobbySession() {
    void refreshRooms(true);
  }

  function handleCardLayoutChanged(e: Event) {
    const detail = (e as CustomEvent<{ layout: CardLayout }>).detail;
    cardLayout = detail?.layout ?? getCardLayout();
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    if (passwordOpen) {
      passwordOpen = false;
    } else if (joinModalOpen) {
      joinModalOpen = false;
    } else if (createOpen) {
      createOpen = false;
    }
  }

  function openSortMenu(e: MouseEvent, anchorEl: HTMLButtonElement) {
    e.stopPropagation();
    if (sortMenuOpen) {
      sortMenuOpen = false;
      return;
    }
    const r = anchorEl.getBoundingClientRect();
    sortMenuAnchor = anchorEl;
    sortMenuX = r.right;
    sortMenuY = r.bottom + 8;
    sortMenuOpen = true;
  }

  function handleSortSelect(id: string) {
    if (id === 'viewers' || id === 'playing' || id === 'newest') {
      sortMode = id;
    }
    sortMenuOpen = false;
  }

  function openRoomContextMenu(e: MouseEvent, room: FluoRoomListItem) {
    e.preventDefault();
    e.stopPropagation();
    ctxRoom = room;
    ctxX = e.clientX;
    ctxY = e.clientY;
  }

  async function handleRoomContextSelect(id: string) {
    const room = ctxRoom;
    ctxRoom = null;
    if (!room) return;
    if (id === 'join') {
      onRoomActivate(room);
    } else if (id === 'copy-code' && room.code) {
      try {
        await navigator.clipboard.writeText(room.code);
        showToast(`Код ${room.code} скопирован`, 'ok', 2200);
      } catch {
        showToast('Не удалось скопировать код', 'err', 2200);
      }
    } else if (id === 'open-release' && room.content?.releaseId) {
      navigate(`/release/${room.content.releaseId}`);
    }
  }

  /** Верхний динамический островок на ПК: создать, вкладки, вход по коду, сортировка и поиск. */
  $effect(() => {
    if (!desktopLayout) return;
    const total = rooms.length;
    const pub = publicCount;
    const cls = closedCount;
    const curTab = activeTab;
    const curSort = sortMode;
    const isSortOpen = sortMenuOpen;
    const isSearchOpen = searchOpen;
    const q = searchQuery;
    const hasSearch = q.trim().length > 0;
    const isCreateOpen = createOpen;
    const isJoinOpen = joinModalOpen;

    const tabs: TitleBarPageDockTab[] = [
      { id: 'all', label: 'Все', badge: total > 0 ? total : undefined },
      { id: 'public', label: 'Открытые', badge: pub > 0 ? pub : undefined },
      { id: 'closed', label: 'По паролю', badge: cls > 0 ? cls : undefined },
    ];

    const actions: TitleBarPageDockAction[] = [
      {
        id: 'create',
        label: 'Создать комнату',
        icon: iconPlus(15),
        text: 'Создать',
        position: 'left',
        active: isCreateOpen,
        onClick: () => openCreate(),
      },
      {
        id: 'join-code',
        label: 'Войти по коду комнаты',
        icon: iconKeyRound(15),
        text: 'По коду',
        position: 'right',
        active: isJoinOpen,
        keepInSearch: true,
        onClick: () => openJoinModal(),
      },
      {
        id: 'sort',
        label: `Сортировка: ${sortLabel(curSort)}`,
        icon: iconArrowUpDown(15),
        position: 'right',
        active: isSortOpen || curSort !== 'viewers',
        accentDot: curSort !== 'viewers',
        ariaHaspopup: 'menu',
        ariaExpanded: isSortOpen,
        onClick: (e, el) => openSortMenu(e, el),
      },
      {
        id: 'search',
        label: hasSearch ? `Поиск: ${q.trim()}` : 'Поиск комнат',
        icon: shellIconSearch(15),
        position: 'right',
        active: hasSearch,
        accentDot: hasSearch,
        onClick: () => {
          searchOpen = true;
        },
      },
    ];

    titlebarPageDock.set({
      pageTitle: 'Fluo',
      tabs,
      activeTabId: curTab,
      onSelectTab: (id) => {
        if (id === 'all' || id === 'public' || id === 'closed') {
          activeTab = id;
        }
      },
      search: {
        open: isSearchOpen,
        value: q,
        placeholder: 'Поиск комнаты, аниме или кода…',
        onOpenChange: (next) => {
          searchOpen = next;
        },
        onInput: (val) => {
          searchQuery = val;
        },
        onClear: () => {
          searchQuery = '';
        },
        onKeydown: (e) => {
          if (e.key === 'Enter' && !e.isComposing) {
            const raw = searchQuery.trim();
            if (raw && filteredRooms.length === 0 && /^[A-Za-z0-9_-]{3,16}$/.test(raw)) {
              e.preventDefault();
              joinCode = raw.toUpperCase();
              void handleQuickJoin();
            }
          }
        },
      },
      actions,
    });
  });

  onMount(() => {
    const invite = getSearchParams().get('join')?.trim() ?? '';
    if (/^[A-Za-z0-9_-]{3,16}$/.test(invite)) {
      // A link preselects the room, but only a user action shares the profile.
      joinCode = invite.toUpperCase();
      openJoinModal();
    }
    void refreshRooms();
    unsubCatalog = subscribeFluoCatalog((next) => applyRooms(next, 'ws'));
    // Backup, если WS каталога недоступен
    pollTimer = setInterval(() => void refreshRooms(true), 4000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('lobby:session', onLobbySession);
    window.addEventListener('lobby:left', onLobbySession);
    window.addEventListener('fluo:session', onLobbySession);
    window.addEventListener('fluo:left', onLobbySession);
    window.addEventListener('anix:cardLayoutChanged', handleCardLayoutChanged);
    window.addEventListener('keydown', handleGlobalKeydown);
    return () => {
      unsubCatalog?.();
      unsubCatalog = null;
      if (pollTimer) clearInterval(pollTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('lobby:session', onLobbySession);
      window.removeEventListener('lobby:left', onLobbySession);
      window.removeEventListener('fluo:session', onLobbySession);
      window.removeEventListener('fluo:left', onLobbySession);
      window.removeEventListener('anix:cardLayoutChanged', handleCardLayoutChanged);
      window.removeEventListener('keydown', handleGlobalKeydown);
    };
  });

  onDestroy(() => {
    unsubCatalog?.();
    if (pollTimer) clearInterval(pollTimer);
    if (desktopLayout) titlebarPageDock.set(null);
  });

  function controlLabel(mode: FluoControlMode | undefined): string {
    return fluoPlaybackControlMode({ controlMode: mode }) === 'host' ? 'Хост' : 'Все';
  }

  function animeSelectLabel(room: FluoRoomListItem): string {
    const mode = fluoAnimeSelectModeOf(room.settings);
    if (mode === 'host') return 'Тайтл: хост';
    if (mode === 'vote') return 'Голосование';
    return 'Тайтл: все';
  }

  function visibilityLabel(vis: FluoRoomVisibility | undefined): string {
    if (vis === 'closed') return 'По паролю';
    if (vis === 'private') return 'Приватная';
    return 'Публичная';
  }

  function displayName(room: FluoRoomListItem): string {
    const name = (room.name || '').trim();
    if (!name) return 'Новая комната';
    if (name.toUpperCase() === String(room.code || '').toUpperCase()) return 'Новая комната';
    if (/^комната\s+[A-Z0-9]{4,12}$/i.test(name)) return 'Новая комната';
    return name;
  }

  function frameOf(room: FluoRoomListItem): string | null {
    const preview = room.content?.previewUrl;
    if (preview) return preview.startsWith('data:') ? preview : (resolveCdnAssetUrl(preview) || preview);
    const poster = room.content?.posterUrl;
    if (!poster) return null;
    return resolveCdnAssetUrl(poster) || poster;
  }

  function episodeLabel(ep?: string): string {
    if (ep == null || String(ep).trim() === '') return '';
    const n = Number(ep);
    return Number.isFinite(n) ? `Серия ${n}` : `Серия ${ep}`;
  }

  function progressRatio(room: FluoRoomListItem): number {
    const dur = room.content?.duration ?? 0;
    const t = room.content?.currentTime ?? 0;
    if (!(dur > 0)) return 0;
    return Math.max(0, Math.min(1, t / dur));
  }

  function onProfileClick(e: MouseEvent, profileId?: number | null) {
    e.preventDefault();
    e.stopPropagation();
    handleUserProfileClick(profileId, e);
  }

  function onCardKeydown(e: KeyboardEvent, room: FluoRoomListItem) {
    if (!e.isComposing && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onRoomActivate(room);
    }
  }

  function openJoinModal() {
    joinHint = '';
    joinHintError = false;
    joinModalOpen = true;
  }

  async function handleQuickJoin(codeOverride?: string) {
    if (joinBusy || createBusy || passwordBusy) return;
    const code = (codeOverride ?? joinCode).trim().toUpperCase();
    if (!code) {
      joinHint = 'Введите код комнаты';
      joinHintError = true;
      return;
    }
    joinBusy = true;
    joinHint = '';
    joinHintError = false;
    try {
      await joinLobbyRoomAndOpenPlayer(code);
      joinModalOpen = false;
      joinCode = '';
    } catch (err: unknown) {
      if (err instanceof FluoJoinError) {
        if (err.code === 'password_required') {
          joinModalOpen = false;
          passwordRoom = {
            roomId: '',
            code,
            name: 'Закрытая комната',
            visibility: 'closed',
            settings: { controlMode: 'everyone', animeSelectMode: 'everyone', chatEnabled: true },
            participantCount: 0,
            participants: [],
            hostPeerId: null,
            hostLogin: null,
            content: null,
            createdAt: Date.now(),
            activity: [],
          };
          passwordValue = '';
          passwordHint = '';
          passwordOpen = true;
        } else if (err.code === 'banned') {
          joinHint = 'Вас выгнали из этой комнаты';
          joinHintError = true;
        } else {
          joinHint = err.message || 'Не удалось войти';
          joinHintError = true;
        }
      } else {
        joinHint = 'Неверный код или комната не найдена';
        joinHintError = true;
      }
    } finally {
      joinBusy = false;
    }
  }

  function openCreate() {
    createHint = '';
    createOpen = true;
  }

  async function submitCreate(options: FluoCreateRoomOptions) {
    if (joinBusy || createBusy || passwordBusy) return;
    createBusy = true;
    createHint = '';
    try {
      await createLobbyRoomAndOpenPlayer(null, options);
      createOpen = false;
      await refreshRooms(true);
    } catch (err: unknown) {
      createHint = err instanceof Error ? err.message : 'Не удалось создать комнату';
    } finally {
      createBusy = false;
    }
  }

  function onRoomActivate(room: FluoRoomListItem) {
    if (joinBusy || createBusy || passwordBusy) return;
    if (room.visibility === 'closed') {
      passwordRoom = room;
      passwordValue = '';
      passwordHint = '';
      passwordOpen = true;
      return;
    }
    joinBusy = true;
    void joinRoom(room.code).finally(() => { joinBusy = false; });
  }

  async function joinRoom(code: string, password?: string) {
    try {
      await joinLobbyRoomAndOpenPlayer(code, password);
      passwordOpen = false;
      void refreshRooms(true);
    } catch (err: unknown) {
      if (err instanceof FluoJoinError) {
        if (err.code === 'password_required' || err.code === 'password_invalid') {
          passwordHint = err.message;
          passwordOpen = true;
          return;
        }
        if (err.code === 'banned') {
          joinHint = 'Вас выгнали из этой комнаты';
          joinHintError = true;
          passwordOpen = false;
          return;
        }
      }
      joinHint = 'Не удалось войти в комнату';
      joinHintError = true;
      passwordOpen = false;
    }
  }

  async function submitPassword() {
    if (!passwordRoom || passwordBusy || !passwordValue.trim()) return;
    passwordBusy = true;
    passwordHint = '';
    try {
      await joinRoom(passwordRoom.code, passwordValue);
    } finally {
      passwordBusy = false;
    }
  }

  function resetFilters() {
    activeTab = 'all';
    searchQuery = '';
    searchOpen = false;
  }
</script>

<div class="view view-fluo fluo-page" class:fluo-page--desktop={desktopLayout}>
  {#if !desktopLayout}
    <DiscoverHero title="Fluo" subtitle="Комнаты совместного просмотра">
      <div class="fluo-page__toolbar" role="group" aria-label="Вход по коду комнаты">
        <UiSearchField
          label="Код комнаты"
          bind:value={joinCode}
          maxlength={12}
          autocomplete="off"
          spellcheck={false}
          error={joinHintError}
          class="fluo-page__code"
          oninput={() => { joinHint = ''; joinHintError = false; }}
          onkeydown={(e) => {
            if (!e.isComposing && e.key === 'Enter') {
              e.preventDefault();
              void handleQuickJoin();
            }
          }}
        />
        <UiButton
          label={joinBusy ? 'Вход…' : 'Войти'}
          variant="chrome"
          disabled={joinBusy || !joinCode.trim()}
          onclick={() => void handleQuickJoin()}
        />
        <UiButton
          label="Создать комнату"
          variant="chrome"
          class="fluo-page__create"
          onclick={openCreate}
        >
          {#snippet icon()}{@html iconPlus(16)}{/snippet}
        </UiButton>
      </div>
    </DiscoverHero>
  {/if}

  {#if joinHint && !joinModalOpen}
    <div
      class="fluo-page__banner"
      class:fluo-page__banner--error={joinHintError}
      role="status"
      transition:fly={{ y: -8, duration: uiDuration(180), easing: cubicOut }}
    >
      <span class="fluo-page__banner-text">{joinHint}</span>
      <button
        type="button"
        class="fluo-page__banner-close"
        aria-label="Скрыть уведомление"
        onclick={() => { joinHint = ''; joinHintError = false; }}
      >
        {@html iconX(15)}
      </button>
    </div>
  {/if}

  {#if loadState === 'loading'}
    <div class="fluo-page__state fluo-page__state--loading" aria-busy="true" aria-live="polite" in:fade={{ duration: uiDuration(140) }}>
      <div
        class="fluo-page__skeleton-grid"
        class:fluo-page__skeleton-grid--list={cardLayout === 'wide'}
        use:segmentedGrid={{ active: true, centerFew: false }}
        aria-hidden="true"
      >
        {#each [1, 2, 3, 4] as n (n)}
          <div class="fluo-skel" class:fluo-skel--list={cardLayout === 'wide'}>
            <div class="fluo-skel__frame"></div>
            <div class="fluo-skel__body">
              <div class="fluo-skel__line fluo-skel__line--lg"></div>
              <div class="fluo-skel__line"></div>
              <div class="fluo-skel__line fluo-skel__line--sm"></div>
            </div>
          </div>
        {/each}
      </div>
    </div>
  {:else if loadState === 'error'}
    <UiRetryOverlay message={errorMsg} onRetry={() => void refreshRooms(true)} />
  {:else if rooms.length === 0}
    <div class="search-state-stage" in:fade={{ duration: uiDuration(160) }}>
      <div class="search-state-card">
        <span class="search-state-card__icon" aria-hidden="true">{@html iconSignal(22)}</span>
        <p class="search-state-card__title">Пока нет активных комнат</p>
        <p class="search-state-card__text">Создайте комнату для совместного просмотра или подключитесь по коду</p>
        <div class="search-state-card__actions">
          <button type="button" class="search-state-card__pill" onclick={openCreate}>Создать комнату</button>
          <button type="button" class="search-state-card__pill search-state-card__pill--muted" onclick={openJoinModal}>Войти по коду</button>
        </div>
      </div>
    </div>
  {:else if filteredRooms.length === 0}
    <div class="search-state-stage" in:fade={{ duration: uiDuration(160) }}>
      <div class="search-state-card">
        <span class="search-state-card__icon" aria-hidden="true">{@html shellIconSearch(22)}</span>
        <p class="search-state-card__title">Ничего не найдено</p>
        <p class="search-state-card__text">
          {#if searchQuery.trim()}
            По запросу «{searchQuery.trim()}» активных комнат нет
          {:else if activeTab === 'closed'}
            Сейчас нет комнат по паролю — попробуйте другой раздел
          {:else}
            Сейчас нет открытых комнат — попробуйте другой раздел
          {/if}
        </p>
        <div class="search-state-card__actions">
          {#if looksLikeCode}
            <button
              type="button"
              class="search-state-card__pill"
              disabled={joinBusy}
              onclick={() => void handleQuickJoin(searchQuery.trim())}
            >Войти по коду «{searchQuery.trim().toUpperCase()}»</button>
          {/if}
          <button type="button" class="search-state-card__pill" onclick={resetFilters}>Все комнаты</button>
          <button type="button" class="search-state-card__pill search-state-card__pill--muted" onclick={openCreate}>Создать</button>
        </div>
      </div>
    </div>
  {:else}
    <ul
      class="fluo-page__grid"
      class:fluo-page__grid--list={cardLayout === 'wide'}
      use:segmentedGrid={{ active: true, centerFew: cardLayout === 'mini' }}
      role="list"
    >
      {#each filteredRooms as room (room.roomId || room.code)}
        <li
          class="fluo-room-slot"
          animate:flip={{ duration: uiDuration(320), easing: cubicOut }}
          in:fly={{ y: 14, duration: uiDuration(260), easing: cubicOut }}
          out:fade={{ duration: uiDuration(150) }}
        >
          <div
            class="fluo-room"
            data-ukv3="FluoRoom"
            class:fluo-room--list={cardLayout === 'wide'}
            role="button"
            tabindex="0"
            aria-label={`Войти в ${displayName(room)}`}
            onclick={() => onRoomActivate(room)}
            onkeydown={(e) => onCardKeydown(e, room)}
            oncontextmenu={(e) => openRoomContextMenu(e, room)}
          >
            <div class="fluo-room__frame" aria-hidden="true">
              {#if frameOf(room)}
                <img src={frameOf(room)!} alt="" loading="lazy" />
              {:else}
                <span class="fluo-room__frame-fallback">{@html iconSignal(28)}</span>
              {/if}

              {#if room.content}
                <span class="fluo-room__live" data-paused={room.content.paused ? '1' : '0'}>
                  {#if room.content.paused}
                    {@html iconPause(12)}
                    <span>Пауза</span>
                  {:else}
                    <span class="fluo-room__live-dot"></span>
                    <span>В эфире</span>
                  {/if}
                </span>
              {/if}

              {#if room.visibility === 'closed'}
                <span class="fluo-room__lock" title="Комната по паролю">{@html iconLock(13)}</span>
              {/if}

              {#if (room.content?.duration ?? 0) > 0}
                <span class="fluo-room__time-pill">
                  {fmtTime(room.content?.currentTime ?? 0)} / {fmtTime(room.content?.duration ?? 0)}
                </span>
                <div class="fluo-room__progress">
                  <span class="fluo-room__progress-fill" style:transform={`scaleX(${progressRatio(room)})`}></span>
                </div>
              {/if}
            </div>

            <div class="fluo-room__body">
              <div class="fluo-room__head">
                <div class="fluo-room__name-row">
                  <span class="fluo-room__name">{displayName(room)}</span>
                  <span class="fluo-room__badge" data-vis={room.visibility}>
                    {visibilityLabel(room.visibility)}
                  </span>
                </div>
                <span class="fluo-room__count" title={`${room.participantCount} в комнате`}>
                  {@html iconUsers(13)}
                  <span>{room.participantCount}</span>
                </span>
              </div>

              <div class="fluo-room__content">
                {#if room.content?.title}
                  <p class="fluo-room__title">{room.content.title}</p>
                  {#if room.content.dubberName || room.content.sourceName || episodeLabel(room.content.ep)}
                    <p class="fluo-room__meta">
                      {#if room.content.dubberName || room.content.sourceName}
                        {room.content.dubberName || room.content.sourceName}
                      {/if}
                      {#if episodeLabel(room.content.ep)}
                        {#if room.content.dubberName || room.content.sourceName} · {/if}{episodeLabel(room.content.ep)}
                      {/if}
                    </p>
                  {/if}
                {:else}
                  <p class="fluo-room__meta fluo-room__meta--idle">Ожидание выбора аниме</p>
                {/if}
              </div>

              <div class="fluo-room__foot">
                {#if room.participants.length > 0}
                  <div class="fluo-room__avatars">
                    {#each room.participants.slice(0, 5) as p, i (p.peerId ?? `${p.login}-${i}`)}
                      {@const pid = typeof p.profileId === 'number' ? p.profileId : null}
                      <UiTooltip text={p.login || 'Участник'} placement="top" showDelay={80}>
                        {#if pid && pid > 0}
                          <button
                            type="button"
                            class="fluo-room__avatar-btn"
                            aria-label={`Профиль ${p.login || 'участника'}`}
                            onclick={(e) => onProfileClick(e, pid)}
                          >
                            {#if p.avatar}
                              <img class="fluo-room__avatar" src={resolveCdnAssetUrl(p.avatar) || p.avatar} alt="" />
                            {:else}
                              <span class="fluo-room__avatar fluo-room__avatar--fallback">{(p.login || '?').slice(0, 1)}</span>
                            {/if}
                          </button>
                        {:else if p.avatar}
                          <img class="fluo-room__avatar" src={resolveCdnAssetUrl(p.avatar) || p.avatar} alt="" />
                        {:else}
                          <span class="fluo-room__avatar fluo-room__avatar--fallback">{(p.login || '?').slice(0, 1)}</span>
                        {/if}
                      </UiTooltip>
                    {/each}
                    {#if room.participantCount > 5}
                      <span class="fluo-room__avatar fluo-room__avatar--more">+{room.participantCount - 5}</span>
                    {/if}
                  </div>
                {/if}

                <div class="fluo-room__flags">
                  <span class="fluo-room__chip">
                    {#if fluoPlaybackControlMode(room.settings) === 'host'}
                      {@html iconLock(12)}
                    {:else}
                      {@html iconPlay(12)}
                    {/if}
                    Плеер: {controlLabel(room.settings?.controlMode)}
                  </span>
                  <span class="fluo-room__chip">
                    {#if fluoAnimeSelectModeOf(room.settings) === 'vote'}
                      {@html iconVote(12)}
                    {:else if fluoAnimeSelectModeOf(room.settings) === 'host'}
                      {@html iconLock(12)}
                    {:else}
                      {@html iconUsers(12)}
                    {/if}
                    {animeSelectLabel(room)}
                  </span>
                  {#if room.settings && !room.settings.chatEnabled}
                    <span class="fluo-room__chip">{@html iconMessageCircle(12)} Без чата</span>
                  {/if}
                </div>
              </div>
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<UiPopupMenu
  open={sortMenuOpen}
  x={sortMenuX}
  y={sortMenuY}
  dropdown
  anchor={sortMenuAnchor}
  items={sortMenuItems}
  onSelect={handleSortSelect}
  onClose={() => { sortMenuOpen = false; }}
/>

<UiPopupMenu
  open={!!ctxRoom}
  x={ctxX}
  y={ctxY}
  items={ctxMenuItems}
  onSelect={(id) => void handleRoomContextSelect(id)}
  onClose={() => { ctxRoom = null; }}
/>

{#if createOpen}
  <FluoCreateRoomModal
    busy={createBusy}
    hint={createHint}
    onClose={() => { createOpen = false; }}
    onSubmit={submitCreate}
  />
{/if}

{#if joinModalOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="fluo-modal-overlay"
    role="dialog"
    aria-modal="true"
    aria-label="Войти по коду комнаты"
    tabindex="-1"
    transition:fade={{ duration: uiDuration(150) }}
    onclick={(e) => { if (e.target === e.currentTarget) joinModalOpen = false; }}
  >
    <div class="fluo-modal fluo-modal--sm" data-ukv3="FluoJoinModal" transition:fly={{ y: 12, duration: uiDuration(200), easing: cubicOut }}>
      <div class="fluo-modal__head">
        <h2>Войти по коду</h2>
        <button type="button" class="fluo-modal__close" aria-label="Закрыть" onclick={() => { joinModalOpen = false; }}>
          {@html iconX(18)}
        </button>
      </div>
      <div class="fluo-modal__body">
        <p class="fluo-modal__lead">Введите код приглашения для подключения к приватной или открытой комнате</p>
        <UiInput
          label="Код комнаты"
          bind:value={joinCode}
          maxlength={16}
          autocomplete="off"
          spellcheck={false}
          error={joinHintError}
          oninput={() => { joinHint = ''; joinHintError = false; }}
          onkeydown={(e) => {
            if (!e.isComposing && e.key === 'Enter') {
              e.preventDefault();
              void handleQuickJoin();
            }
          }}
        />
        {#if joinHint}
          <p class="fluo-page__hint" class:fluo-page__hint--error={joinHintError} role="alert">{joinHint}</p>
        {/if}
      </div>
      <div class="fluo-modal__foot">
        <UiButton label="Отмена" variant="ghost" disabled={joinBusy} onclick={() => { joinModalOpen = false; }} />
        <UiButton
          label={joinBusy ? 'Вход…' : 'Войти'}
          variant="primary"
          disabled={joinBusy || !joinCode.trim()}
          onclick={() => void handleQuickJoin()}
        />
      </div>
    </div>
  </div>
{/if}

{#if passwordOpen && passwordRoom}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="fluo-modal-overlay"
    role="dialog"
    aria-modal="true"
    aria-label="Пароль комнаты"
    tabindex="-1"
    transition:fade={{ duration: uiDuration(150) }}
    onclick={(e) => { if (e.target === e.currentTarget) passwordOpen = false; }}
  >
    <div class="fluo-modal fluo-modal--sm" data-ukv3="FluoPasswordModal" transition:fly={{ y: 12, duration: uiDuration(200), easing: cubicOut }}>
      <div class="fluo-modal__head">
        <h2>{displayName(passwordRoom)}</h2>
        <button type="button" class="fluo-modal__close" aria-label="Закрыть" onclick={() => { passwordOpen = false; }}>
          {@html iconX(18)}
        </button>
      </div>
      <div class="fluo-modal__body">
        <p class="fluo-modal__lead">Комната защищена паролем — введите его для входа</p>
        <UiInput
          label="Пароль"
          type="password"
          revealable
          bind:value={passwordValue}
          maxlength={64}
          onkeydown={(e) => {
            if (!e.isComposing && e.key === 'Enter' && passwordValue.trim() && !passwordBusy) {
              e.preventDefault();
              void submitPassword();
            }
          }}
        />
        {#if passwordHint}
          <p class="fluo-page__hint fluo-page__hint--error" role="alert">{passwordHint}</p>
        {/if}
      </div>
      <div class="fluo-modal__foot">
        <UiButton label="Отмена" variant="ghost" disabled={passwordBusy} onclick={() => { passwordOpen = false; }} />
        <UiButton
          label={passwordBusy ? 'Вход…' : 'Войти'}
          variant="primary"
          disabled={passwordBusy || !passwordValue.trim()}
          onclick={() => void submitPassword()}
        />
      </div>
    </div>
  </div>
{/if}

<style>
  .fluo-page {
    width: 100%;
    max-width: var(--page-max-width, 56rem);
    margin: 0 auto;
    min-width: 0;
    box-sizing: border-box;
    padding: 0.35rem 0 2.5rem;
    container-type: inline-size;
  }

  .fluo-page__toolbar {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    flex-wrap: wrap;
  }

  .fluo-page :global(.fluo-page__create) {
    margin-left: auto;
  }

  .fluo-page :global(.fluo-page__code) {
    flex: 1 1 12rem;
    max-width: 22rem;
  }

  .fluo-page__banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.7rem 0.95rem;
    margin-bottom: 0.85rem;
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.05));
    color: var(--ui-fg-strong, var(--color-text, #fff));
    font-size: 0.85rem;
  }

  .fluo-page__banner--error {
    background: var(--ui-danger-bg);
    color: var(--ui-danger-fg);
  }

  .fluo-page__banner-close {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: inherit;
    opacity: 0.75;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color var(--ui-duration) var(--ui-ease), opacity var(--ui-duration) var(--ui-ease);
  }

  .fluo-page__banner-close:hover {
    background: var(--ui-hover-bg);
    opacity: 1;
  }

  .fluo-page__hint {
    margin: 0;
    font-size: 0.82rem;
    color: var(--ui-fg-muted, rgba(255, 255, 255, 0.58));
  }

  .fluo-page__hint--error {
    color: var(--ui-danger, var(--color-error, #f07178));
  }

  /* ── Loading Skeleton ── */
  .fluo-page__state--loading {
    padding: 0;
  }

  .fluo-page__skeleton-grid {
    --grid-cols: 2;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 3px;
  }

  .fluo-page__skeleton-grid--list {
    --grid-cols: 1;
    grid-template-columns: 1fr;
  }

  .fluo-skel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.75rem;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.04));
  }

  .fluo-skel--list {
    flex-direction: row;
    align-items: center;
  }

  :global(.layout--custom-bg-active) .fluo-skel {
    background: var(--ui-surface-1);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
  }

  .fluo-skel:global([data-seg-tl]) { border-top-left-radius: var(--ui-radius-xl); }
  .fluo-skel:global([data-seg-tr]) { border-top-right-radius: var(--ui-radius-xl); }
  .fluo-skel:global([data-seg-br]) { border-bottom-right-radius: var(--ui-radius-xl); }
  .fluo-skel:global([data-seg-bl]) { border-bottom-left-radius: var(--ui-radius-xl); }

  .fluo-skel__frame,
  .fluo-skel__line {
    border-radius: var(--ui-radius-md);
    background: linear-gradient(
      90deg,
      var(--ui-skeleton-base, rgba(255, 255, 255, 0.06)) 0%,
      var(--ui-skeleton-highlight, rgba(255, 255, 255, 0.11)) 50%,
      var(--ui-skeleton-base, rgba(255, 255, 255, 0.06)) 100%
    );
    background-size: 200% 100%;
  }

  :global(:root[data-ui-motion='1']) :is(.fluo-skel__frame, .fluo-skel__line) {
    animation: fluo-skel-shine 1.2s ease-in-out infinite;
  }

  .fluo-skel__frame {
    aspect-ratio: 16 / 9;
    width: 100%;
    border-radius: var(--ui-radius-md);
  }

  .fluo-skel--list .fluo-skel__frame {
    width: 14.5rem;
    flex-shrink: 0;
  }

  .fluo-skel__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .fluo-skel__line {
    height: 0.72rem;
    width: 68%;
    border-radius: var(--ui-radius-xs);
  }

  .fluo-skel__line--lg {
    width: 82%;
    height: 0.92rem;
  }

  .fluo-skel__line--sm {
    width: 44%;
  }

  @keyframes fluo-skel-shine {
    0% { background-position: 100% 0; }
    100% { background-position: -100% 0; }
  }

  /* ── Segmented Room Grid / List ── */
  .fluo-page__grid {
    --grid-cols: 2;
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 3px;
  }

  .fluo-page__grid:global([data-seg-centered]) {
    grid-template-columns: repeat(var(--seg-center-cols), var(--seg-center-track));
    justify-content: center;
  }

  .fluo-page__grid--list {
    --grid-cols: 1;
    grid-template-columns: 1fr;
  }

  .fluo-room-slot {
    min-width: 0;
    border-radius: var(--ui-radius-xs);
    overflow: hidden;
  }

  .fluo-room-slot:global([data-seg-tl]) { border-top-left-radius: var(--ui-radius-xl); }
  .fluo-room-slot:global([data-seg-tr]) { border-top-right-radius: var(--ui-radius-xl); }
  .fluo-room-slot:global([data-seg-br]) { border-bottom-right-radius: var(--ui-radius-xl); }
  .fluo-room-slot:global([data-seg-bl]) { border-bottom-left-radius: var(--ui-radius-xl); }

  .fluo-room {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    text-align: left;
    padding: 0.75rem;
    border: 0;
    border-radius: inherit;
    background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.04));
    color: inherit;
    font: inherit;
    cursor: pointer;
    transition: background-color var(--ui-duration) var(--ui-ease);
  }

  .fluo-room--list {
    flex-direction: row;
    align-items: stretch;
    gap: 1rem;
    padding: 0.75rem 0.9rem 0.75rem 0.75rem;
  }

  :global(.layout--custom-bg-active) .fluo-room {
    background: var(--ui-surface-1);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
  }

  .fluo-room:hover,
  .fluo-room:focus-visible {
    background: var(--ui-hover-bg, rgba(255, 255, 255, 0.075));
    outline: none;
  }

  :global(.layout--custom-bg-active) .fluo-room:hover,
  :global(.layout--custom-bg-active) .fluo-room:focus-visible {
    background: var(--ui-surface-2);
  }

  .fluo-room:focus-visible {
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--ui-accent, var(--color-accent)) 65%, transparent);
  }

  /* ── 16:9 Live Preview Frame ── */
  .fluo-room__frame {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: var(--ui-radius-md);
    overflow: hidden;
    background: rgba(0, 0, 0, 0.42);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .fluo-room--list .fluo-room__frame {
    width: 15.25rem;
    align-self: center;
  }

  .fluo-room__frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform var(--ui-duration) var(--ui-ease);
  }

  :global(:root[data-ui-motion='1']) .fluo-room:hover .fluo-room__frame img {
    transform: scale(1.03);
  }

  .fluo-room__frame-fallback {
    opacity: 0.38;
    color: var(--ui-fg-muted, rgba(255, 255, 255, 0.55));
  }

  .fluo-room__live,
  .fluo-room__lock,
  .fluo-room__time-pill {
    position: absolute;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-media-control-bg);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
    color: var(--ui-on-image-fg);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1;
    pointer-events: none;
  }

  .fluo-room__live {
    left: 8px;
    bottom: 10px;
    padding: 0.32rem 0.5rem;
  }

  .fluo-room__live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ui-accent, var(--color-accent));
    box-shadow: 0 0 8px var(--ui-accent, var(--color-accent));
  }

  .fluo-room__lock {
    top: 8px;
    right: 8px;
    width: 26px;
    height: 26px;
    justify-content: center;
  }

  .fluo-room__time-pill {
    right: 8px;
    bottom: 10px;
    padding: 0.32rem 0.48rem;
    font-variant-numeric: tabular-nums;
    font-weight: 550;
    color: rgba(255, 255, 255, 0.86);
  }

  .fluo-room__progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 3px;
    background: rgba(255, 255, 255, 0.14);
    pointer-events: none;
  }

  .fluo-room__progress-fill {
    display: block;
    height: 100%;
    background: var(--ui-accent, var(--color-accent));
    box-shadow: 0 0 8px color-mix(in srgb, var(--ui-accent, var(--color-accent)) 65%, transparent);
    transform-origin: left center;
    transition: transform var(--ui-duration) linear;
  }

  /* ── Card Body ── */
  .fluo-room__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.75rem 0.15rem 0.1rem;
  }

  .fluo-room--list .fluo-room__body {
    padding: 0.15rem 0;
    justify-content: space-between;
  }

  .fluo-room__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    min-width: 0;
  }

  .fluo-room__name-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .fluo-room__name {
    font-weight: 650;
    font-size: 0.98rem;
    line-height: 1.25;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ui-fg-strong, var(--color-text, #fff));
  }

  .fluo-room__badge {
    flex-shrink: 0;
    font-size: 0.68rem;
    font-weight: 600;
    padding: 0.18rem 0.45rem;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-surface-raised);
    color: var(--ui-fg-muted, rgba(255, 255, 255, 0.68));
  }

  .fluo-room__badge[data-vis='closed'] {
    background: color-mix(in srgb, var(--ui-accent, var(--color-accent)) 20%, transparent);
    color: color-mix(in srgb, var(--ui-accent) 65%, var(--ui-text));
  }

  .fluo-room__count {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    padding: 0.2rem 0.48rem;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-surface-raised);
    color: var(--ui-fg-strong, rgba(255, 255, 255, 0.88));
    font-size: 0.74rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .fluo-room__content {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
  }

  .fluo-room__title {
    margin: 0;
    font-size: 0.88rem;
    font-weight: 550;
    line-height: 1.35;
    color: var(--ui-text);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .fluo-room__meta {
    margin: 0;
    font-size: 0.78rem;
    color: var(--ui-fg-muted, rgba(255, 255, 255, 0.54));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fluo-room__meta--idle {
    font-style: italic;
    opacity: 0.8;
  }

  .fluo-room__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.65rem;
    margin-top: auto;
    padding-top: 0.35rem;
  }

  .fluo-room__avatars {
    display: flex;
    align-items: center;
  }

  .fluo-room__avatar {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    object-fit: cover;
    margin-left: -6px;
    background: var(--ui-tone-2);
    color: var(--ui-fg-strong, #fff);
    font-size: 0.66rem;
    font-weight: 600;
    display: inline-grid;
    place-items: center;
  }

  .fluo-room__avatars > :first-child .fluo-room__avatar,
  .fluo-room__avatar:first-child {
    margin-left: 0;
  }

  .fluo-room__avatar--more {
    font-size: 0.64rem;
    background: var(--ui-tone-3);
  }

  .fluo-room__avatar-btn {
    display: inline-flex;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    border-radius: 50%;
    transition: transform var(--ui-duration) var(--ui-ease);
  }

  :global(:root[data-ui-motion='1']) .fluo-room__avatar-btn:hover {
    transform: translateY(-1px) scale(1.06);
    z-index: 1;
  }

  .fluo-room__avatar-btn:focus-visible {
    outline: 2px solid var(--ui-accent, var(--color-accent));
    outline-offset: 1px;
  }

  .fluo-room__flags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.32rem;
    min-width: 0;
  }

  .fluo-room__chip {
    display: inline-flex;
    align-items: center;
    gap: 0.26rem;
    padding: 0.18rem 0.45rem;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-surface-subtle);
    color: var(--ui-fg-muted, rgba(255, 255, 255, 0.62));
    font-size: 0.72rem;
    line-height: 1.2;
    white-space: nowrap;
  }

  /* ── Вход в комнату ── */
  .fluo-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 1rem;
    background: var(--ui-overlay);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
  }

  .fluo-modal {
    width: min(460px, 100%);
    max-height: min(88vh, 720px);
    overflow: auto;
    border-radius: var(--ui-radius-xl);
    border: 0;
    background: var(--ui-panel-bg);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
    box-shadow: var(--ui-panel-shadow);
  }

  .fluo-modal--sm {
    width: min(390px, 100%);
  }

  .fluo-modal__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1.15rem 1.2rem 0.55rem;
  }

  .fluo-modal__head h2 {
    margin: 0;
    font-size: 1.08rem;
    font-weight: 650;
    color: var(--ui-fg-strong, var(--color-text, #fff));
  }

  .fluo-modal__close {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface-subtle);
    color: var(--ui-fg-muted, rgba(255, 255, 255, 0.72));
    cursor: pointer;
    transition: background-color var(--ui-duration) var(--ui-ease), color var(--ui-duration) var(--ui-ease);
  }

  .fluo-modal__close:hover {
    background: var(--ui-hover-bg);
    color: var(--ui-fg-strong, #fff);
  }

  .fluo-modal__close:focus-visible {
    outline: 2px solid var(--ui-accent, var(--color-accent));
    outline-offset: 1px;
  }

  .fluo-modal__body {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding: 0.45rem 1.2rem 1.1rem;
  }

  .fluo-modal__lead {
    margin: 0;
    font-size: 0.86rem;
    line-height: 1.45;
    color: var(--ui-fg-muted, rgba(255, 255, 255, 0.58));
  }

  .fluo-modal__foot {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0 1.2rem 1.15rem;
  }

  @container (max-width: 620px) {
    .fluo-page__grid,
    .fluo-page__skeleton-grid {
      --grid-cols: 1;
      grid-template-columns: 1fr;
    }

    .fluo-room--list,
    .fluo-skel--list {
      flex-direction: column;
    }

    .fluo-room--list .fluo-room__frame,
    .fluo-skel--list .fluo-skel__frame {
      width: 100%;
    }

    .fluo-page__toolbar {
      flex-direction: column;
      align-items: stretch;
    }

    .fluo-page :global(.fluo-page__code) {
      max-width: none;
    }
  }

  @media (max-width: 640px) {
    .fluo-page__grid,
    .fluo-page__skeleton-grid {
      --grid-cols: 1;
      grid-template-columns: 1fr;
    }

    .fluo-room--list,
    .fluo-skel--list {
      flex-direction: column;
    }

    .fluo-room--list .fluo-room__frame,
    .fluo-skel--list .fluo-skel__frame {
      width: 100%;
    }

    .fluo-page__toolbar {
      flex-direction: column;
      align-items: stretch;
    }

    .fluo-page :global(.fluo-page__code) {
      max-width: none;
    }
  }
</style>
