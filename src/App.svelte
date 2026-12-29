<script lang="ts">
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { isMac } from './utils/platform';
  import {
    appScreen,
    syncAuthStatus,
    resolveAuth,
    authReady,
    isAuthenticated,
    loginPromptOpen,
    closeLoginPrompt,
    openLoginPrompt,
    pathRequiresAuth,
    notifyAuthChanged,
    applyAccountSessionChange,
  } from './stores/auth';
  import {
    setConnectionChecking,
    setConnectionOk,
    setConnectionProblem,
  } from './stores/connection';
  import { currentPath, navigate, replacePath, seedAnixHistory } from './stores/navigation';
  import { focusFeedArticle, focusFeedChannel, openFeedArticle, openFeedChannel } from './stores/feed-focus';
  import { settingsModalOpen, notificationsModalOpen, watchModalOpen, watchModalReleaseId, watchModalReleaseTitle, lobbyCurrentPlayback, isPlayerWindowOpen, lobbyWatchingPeerIds } from './stores/modals';
  import {
    getFluoBarrierPayload, getFluoChatHistory, getFluoMediaVersion,
    restoreFluoSession, sendFluoPresence, sendFluoTyping,
  } from './fluo/sync';
  import { getPath, getSearchParams } from './router';
  import { captureActiveScroll, hasActiveScrollKey, resetScrollAfterRouteChange } from './stores/view-state';
  import { getSidebarDefaultNavHref } from './prefs';
  import { initTabNavigation, recordTabNavigation } from './stores/tab-navigation';
  import { initTheme, applyThemeById } from './services/themes';
  import { initAnixbackEndpoint } from './services/anixback-endpoint';
  import { reportFluoSource } from './fluo/sync/client';
  import { getCurrentRoomId, getCurrentRoomCode, getCurrentParticipants, getLastPlayback, pushCommand, voteOnProposal, notifyLobbyBufferingStart, notifyLobbyBufferingEnd, catchUpLobbyPlayback, sendLobbyChat, deleteLobbyChatMessage, reactLobbyChatMessage, setLobbyModerator, muteLobbyParticipant, updateLobbyRoomSettings, notifyFluoPlayerSynced, kickLobbyParticipant, transferLobbyHost, pushLobbyPreview } from './services/lobby-state';
  import {
    createLobbyRoomAndOpenPlayer,
    joinLobbyRoomAndOpenPlayer,
    leaveLobbyRoomFromUi,
    pushLobbySessionToPlayer,
  } from './utils/lobby-player';
  import { initTooltipSystem } from './utils/body-tooltip';
  import { initBookmarksChangeSync } from './utils/favorites-events';
  import { stepZoom } from './utils/zoom';
  import {
    clearDiscordContext,
    scheduleDiscordPresenceSync,
  } from './services/discord-presence';
  import { openProfilePanel, openProfileBadgePanel } from './stores/profile-panel';
  import { openCommentsPanel } from './stores/comments-panel';
  import { isProfilePagePath, openProfileFromPath } from './stores/user-profile';
  import { initTvViewportScaling, isTvMode } from './platform/tv';
  import { initSpatialNavigation, handleBackAction } from './utils/spatial-nav';
  import { initGamepadInput } from './utils/gamepad-input';

  import Layout from './layout/Layout.svelte';
  import Login from './views/Login.svelte';
  import Home from './views/Home.svelte';
  import Overview from './views/Overview.svelte';
  import FluoPage from './views/Fluo/page.svelte';
  import AniAiPage from './views/AniAI/page.svelte';
  import Feed from './views/Feed.svelte';
  import FeedComposerWindow from './views/FeedComposerWindow.svelte';
  import Popular from './views/Popular.svelte';
  import FilteredReleases from './views/FilteredReleases.svelte';
  import CollectionsList from './views/CollectionsList.svelte';
  import CollectionEditor from './views/CollectionEditor.svelte';
  import Catalog from './views/Catalog.svelte';
  import ReleaseCommentReplies from './views/ReleaseCommentReplies.svelte';
  import ReleaseCommentsPage from './views/ReleaseComments.svelte';
  import Release from './views/Release/page.svelte';
  import Related from './views/Related.svelte';
  import WatchingNow from './views/WatchingNow.svelte';
  import ReleaseCollections from './views/ReleaseCollections.svelte';
  import Bookmarks from './views/Bookmarks.svelte';
  import ProfileFriends from './views/ProfileFriends.svelte';
  import ProfileComments from './views/ProfileComments.svelte';
  import ProfileVideos from './views/ProfileVideos.svelte';
  import Collection from './views/Collection.svelte';
  import CollectionCommentsPage from './views/CollectionComments.svelte';
  import Search from './views/Search.svelte';
  import { isSearchTab, type SearchTab } from './search-controller';
  import AnnouncementChat from './views/AnnouncementChat/page.svelte';
  import { downloadsAvailable } from './native/anix-downloads';
  import { canDownloadTitles } from './platform/downloads';
  import { isEmbeddedWebPlayer, playerWindowOpener } from './utils/watch-nav';
  import { startAppPresence } from './services/app-presence';
  import { startWebProxyAssignment } from './stores/proxy-status';
  import { pullUserSyncSettings, fetchSharedThemePreview, applyAppearancePreset } from './services/user-sync';
  import SupportModal from './components/SupportModal.svelte';
  import SupportPromo from './components/SupportPromo.svelte';

  import SettingsModal from './components/SettingsModal.svelte';
  import NotificationsModal from './components/NotificationsModal.svelte';
  import WatchModal from './components/WatchModal.svelte';
  import BulletinWebModal from './components/BulletinWebModal.svelte';
  import { bulletinWebModal, closeBulletinWeb } from './stores/bulletins';
  import ExternalLinkConfirm from './components/dialogs/ExternalLinkConfirm.svelte';
  import Toast from './components/Toast.svelte';
  import BanAlertDialog from './components/BanAlertDialog.svelte';
  import ConfirmDialog from './components/ConfirmDialog.svelte';
  import UpdateBottomBar from './components/UpdateBottomBar.svelte';
  import { startAppUpdates } from './stores/app-updates';
  import { feedMediaLightbox } from './utils/feed-media-lightbox';
  import ControllerHintsBar from './components/ControllerHintsBar.svelte';

  initTheme();
  $effect(() => {
    if ($isAuthenticated) {
      void pullUserSyncSettings();
    }
  });

  // Live theme preview when opened via https://app.anixapp.com/?theme=<code>
  $effect(() => {
    if (typeof window === 'undefined') return;
    const rawCode = new URLSearchParams(window.location.search).get('theme')?.trim() ?? '';
    if (!rawCode || !/^[a-zA-Z0-9_-]{4,24}$/.test(rawCode)) return;
    void fetchSharedThemePreview(rawCode).then((preview) => {
      if (preview?.preset) {
        void applyAppearancePreset(preview.preset);
      }
    });
  });

  // ── Routing state ─────────────────────────────────────────────────────────
  let path = $state(getPath());
  /** Ctrl+/ — список всех страниц (разметка на удаление). */
  let collectionsWeek = $state(false);
  let searchQ = $state('');
  let searchTab = $state<SearchTab>('releases');
  let searchBy = $state(0);

  // Local reactive mirror of isPlayerWindowOpen store (used in event handlers inside onMount)
  let _isPlayerOpen = false;
  isPlayerWindowOpen.subscribe(v => { _isPlayerOpen = v; });

  let bookmarksUserId = $state<number | undefined>(undefined);
  /** Soft refresh: remount route content without reloading the Electron window. */
  let pageRefreshKey = $state(0);

  function bookmarksUserFromRoute(route: string): number | undefined {
    const pathOnly = route.split('?')[0] || '';
    if (pathOnly !== '/bookmarks') return undefined;
    const q = route.includes('?') ? route.slice(route.indexOf('?') + 1) : '';
    const user = Number.parseInt(new URLSearchParams(q).get('user') || '', 10);
    return Number.isFinite(user) && user > 0 ? user : undefined;
  }

  function syncSearchParams(route?: string) {
    // anix:navigate приходит до pushState/hash — парсим целевой URL из detail
    const fromRoute = typeof route === 'string';
    const p = fromRoute
      ? new URLSearchParams(route.includes('?') ? route.slice(route.indexOf('?') + 1) : '')
      : getSearchParams();
    collectionsWeek = p.get('week') === '1' || p.get('sort') === '4';
    searchQ = p.get('q') || '';
    const tab = p.get('tab');
    searchTab = isSearchTab(tab) ? tab : 'releases';
    searchBy = Number.parseInt(p.get('by') || '0', 10) || 0;
    if (fromRoute) {
      bookmarksUserId = bookmarksUserFromRoute(route);
    } else {
      const user = Number.parseInt(p.get('user') || '', 10);
      bookmarksUserId = Number.isFinite(user) && user > 0 ? user : undefined;
    }
  }

  // Keep path in sync with the store (critical for HTTP mode where pushState
  // does not fire popstate, so onNav never runs after navigate())
  $effect(() => {
    const storePath = $currentPath;
    if (storePath !== path) {
      window.dispatchEvent(new CustomEvent('anix:beforeNavigate', { detail: { to: storePath } }));
      captureActiveScroll();
      path = storePath;
      syncSearchParams();
      resetScrollAfterRouteChange();
    }
  });

  // Legacy bookmarks and back/forward entries must not expose a native queue on Web or TV.
  $effect(() => {
    if (!/^\/downloads(?:\/|$)/.test(path) || canDownloadTitles()) return;
    queueMicrotask(() => { if (/^\/downloads(?:\/|$)/.test(getPath())) replacePath('/'); });
  });

  // На холодном старте Layout подписывается на открытие панели только после авторизации.
  $effect(() => {
    const route = path;
    if (!isProfilePagePath(route) || !$authReady || $appScreen !== 'main' || $loginPromptOpen) return;
    queueMicrotask(() => {
      if (getPath() === route && openProfileFromPath(route)) replacePath('/');
    });
  });

  // /article/:id больше нет — открываем запись в ленте
  $effect(() => {
    const m = articleMatch;
    if (!m) return;
    const id = parseInt(m[1], 10);
    if (!(id > 0)) return;
    focusFeedArticle(id);
    queueMicrotask(() => replacePath('/feed'));
  });

  // /channel/:id — группа в правом блоке ленты, без отдельной страницы
  $effect(() => {
    const m = channelMatch;
    if (!m) return;
    const id = parseInt(m[1], 10);
    if (!(id > 0)) return;
    focusFeedChannel(id);
    queueMicrotask(() => replacePath('/feed'));
  });

  $effect(() => {
    if ($appScreen !== 'main') return;
    const routePath = path;
    const week = collectionsWeek;
    clearDiscordContext();
    scheduleDiscordPresenceSync({
      path: routePath,
      collectionsWeek: week,
    });
  });

  // Гость открыл раздел, которому нужен аккаунт
  $effect(() => {
    if (!$authReady) return;
    if ($appScreen !== 'main') return;
    if ($isAuthenticated) return;
    if (!pathRequiresAuth(path)) return;
    openLoginPrompt();
    navigate('/');
  });

  // Окно плеера без WS: список участников шлётся по IPC. События до открытия плеера терялись — при открытии и при смене плейбека лобби повторяем push.
  $effect(() => {
    if (!$isPlayerWindowOpen) return;
    if (!getCurrentRoomId()) return;
    void $lobbyCurrentPlayback;
    queueMicrotask(() => {
      window.electron?.sendParticipantsToPlayer?.(getCurrentParticipants());
    });
  });

  const releaseCommentRepliesMatch = $derived(path.match(/^\/release\/(\d+)\/comment\/(\d+)\/replies$/));
  const releaseCommentsMatch = $derived(path.match(/^\/release\/(\d+)\/comments$/));
  const releaseMatch          = $derived(path.match(/^\/release\/(\d+)$/));
  const relatedMatch          = $derived(path.match(/^\/release\/(\d+)\/related$/));
  const releaseCollectionsMatch = $derived(path.match(/^\/release\/(\d+)\/collections$/));
  const profileVotesMatch     = $derived(path.match(/^\/profile\/(\d+)\/votes$/));
  const profileFriendsMatch   = $derived(path.match(/^\/profile\/(\d+)\/friends$/));
  const profileCollectionsMatch = $derived(path.match(/^\/profile\/(\d+)\/collections$/));
  const profileListsMatch     = $derived(path.match(/^\/profile\/(\d+)\/lists$/));
  const profileCommentsMatch  = $derived(path.match(/^\/profile\/(\d+)\/comments$/));
  const profileVideosMatch    = $derived(path.match(/^\/profile\/(\d+)\/videos$/));
  const profileListsId        = $derived(profileListsMatch?.[1] ? parseInt(profileListsMatch[1], 10) : null);
  const profileVotesId        = $derived(profileVotesMatch?.[1] ? parseInt(profileVotesMatch[1], 10) : null);
  const profileFriendsId      = $derived(profileFriendsMatch?.[1] ? parseInt(profileFriendsMatch[1], 10) : null);
  const profileCollectionsId  = $derived(profileCollectionsMatch?.[1] ? parseInt(profileCollectionsMatch[1], 10) : null);
  const profileCommentsId     = $derived(profileCommentsMatch?.[1] ? parseInt(profileCommentsMatch[1], 10) : null);
  const profileVideosId       = $derived(profileVideosMatch?.[1] ? parseInt(profileVideosMatch[1], 10) : null);
  const collectionMatch       = $derived(path.match(/^\/collection\/(\d+)$/));
  const collectionCommentsMatch = $derived(path.match(/^\/collection\/(\d+)\/comments$/));
  const articleMatch          = $derived(path.match(/^\/article\/(\d+)$/));
  const channelMatch          = $derived(path.match(/^\/channel\/(\d+)$/));
  const collectionEditMatch   = $derived(path.match(/^\/collections\/edit\/(\d+)$/));
  const announcementChatMatch = $derived(path.match(/^\/announcement\/([^/]+)\/chat$/));
  /** Страница тайтла/коллекции: сюда же ведёт маршрут комментариев — на ПК их открывает правая панель. */
  const releaseRouteId = $derived(
    releaseMatch?.[1]
      ? parseInt(releaseMatch[1], 10)
      : releaseCommentsMatch?.[1]
        ? parseInt(releaseCommentsMatch[1], 10)
        : null,
  );
  const collectionRouteId = $derived(
    collectionMatch?.[1]
      ? parseInt(collectionMatch[1], 10)
      : collectionCommentsMatch?.[1]
        ? parseInt(collectionCommentsMatch[1], 10)
        : null,
  );
  const isWatchRoute = $derived(path === '/watch');
  const isComposerWindow = $derived(path === '/feed/composer');

  // Комментарии — правая панель поверх тайтла/коллекции.
  // Прямой адрес /release/:id/comments открывает панель и нормализуется до страницы тайтла.
  $effect(() => {
    const releaseComments = releaseCommentsMatch;
    if (releaseComments) {
      const id = parseInt(releaseComments[1], 10);
      if (!(id > 0)) return;
      const replyRaw = Number(getSearchParams().get('reply') ?? '');
      openCommentsPanel({
        kind: 'release',
        id,
        replyId: Number.isFinite(replyRaw) ? replyRaw : null,
      });
      queueMicrotask(() => replacePath(`/release/${id}`));
      return;
    }

    const collectionComments = collectionCommentsMatch;
    if (!collectionComments) return;
    const collectionId = parseInt(collectionComments[1], 10);
    if (!(collectionId > 0)) return;
    openCommentsPanel({ kind: 'collection', id: collectionId });
    queueMicrotask(() => replacePath(`/collection/${collectionId}`));
  });

  // ── App screen state machine ───────────────────────────────────────────────
  let offlineRetryTimer: number | null = null;
  let pendingDeepLink: { type: string; id: number } | null = null;

  function clearRetry() {
    if (offlineRetryTimer !== null) { window.clearInterval(offlineRetryTimer); offlineRetryTimer = null; }
  }

  function applyDeepLink(d: { type: string; id: number }) {
    if (d.type === 'profile-badge') openProfileBadgePanel();
    else if (d.type === 'profile') openProfilePanel(d.id);
    else if (d.type === 'release') navigate(`/release/${d.id}`);
    else if (d.type === 'collection') navigate(`/collection/${d.id}`);
    else if (d.type === 'article') openFeedArticle(d.id);
    else if (d.type === 'channel') openFeedChannel(d.id);
  }

  async function checkAndShow() {
    if (!window.anixApi) return;
    setConnectionChecking();
    try {
      const auth = await resolveAuth();
      await window.anixApi.client.checkConnection();
      clearRetry();
      setConnectionOk();
      notifyAuthChanged();
      appScreen.set('main');
      if (auth.known && !auth.hasToken) openLoginPrompt();
    } catch {
      setConnectionProblem();
      // Плохое соединение — без окна входа; сессию читаем локально
      try {
        const auth = await resolveAuth();
        if (auth.hasToken) notifyAuthChanged();
      } catch {
        /* ignore */
      }
    }
  }

  async function onLoginSuccess() {
    await syncAuthStatus();
    closeLoginPrompt();
    await applyAccountSessionChange();
  }

  function dismissLoginPrompt() {
    closeLoginPrompt();
    if (pathRequiresAuth(path)) navigate('/');
  }

  onMount(() => getPath() === '/feed/composer' ? undefined : startAppUpdates());

  onMount(() => {
    if (getPath() === '/feed/composer') {
      initTooltipSystem();
      appScreen.set('main');
      void resolveAuth().then((auth) => {
        if (auth.hasToken) notifyAuthChanged();
      });
      return;
    }

    initTooltipSystem();
    const stopTvScaling = initTvViewportScaling();
    const stopSpatialNav = initSpatialNavigation();
    const stopGamepadInput = initGamepadInput();
    let stopCapBack: (() => void) | null = null;
    if (typeof (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform === 'function'
      && (window as unknown as { Capacitor?: { isNativePlatform: () => boolean } }).Capacitor!.isNativePlatform()) {
      void import('@capacitor/app')
        .then(({ App: CapApp }) => CapApp.addListener('backButton', () => {
          handleBackAction('remote');
        }))
        .then((handle) => {
          stopCapBack = () => { void handle.remove(); };
        })
        .catch(() => {});
    }
    seedAnixHistory();
    const stopBookmarksSync = initBookmarksChangeSync();
    let mounted = true;
    const endpointReady = initAnixbackEndpoint().catch(() => undefined);

    // Стартовый раздел из настроек навигации (только если открыли «корень»).
    {
      const bootPath = getPath();
      const defaultHref = getSidebarDefaultNavHref();
      if ((bootPath === '/' || bootPath === '') && defaultHref !== '/') {
        replacePath(defaultHref);
        path = getPath();
        currentPath.set(path);
      }
    }

    if (!window.anixApi) {
      authReady.set(true);
      appScreen.set('login');
      return () => {
        stopCapBack?.();
        stopGamepadInput();
        stopSpatialNav();
        stopTvScaling();
        stopBookmarksSync();
      };
    }

    // Launch/heartbeat → «В AnixApp» badge + analytics (not from embedded player windows).
    if (!isEmbeddedWebPlayer()) startAppPresence();
    const stopProxyAssignment = startWebProxyAssignment(endpointReady);

    // Routing listeners
    const onNav = () => {
      const nextPath = getPath();
      const pathChanged = nextPath !== path;
      if (pathChanged) {
        window.dispatchEvent(new CustomEvent('anix:beforeNavigate', { detail: { to: nextPath } }));
        // URL уже сменился на целевой: без ключа уходящего экрана capture записал бы его scroll
        // (например 0 у страницы релиза) в кэш целевого списка и затёр сохранённую позицию.
        if (hasActiveScrollKey()) captureActiveScroll();
      }
      path = nextPath;
      recordTabNavigation(path);
      currentPath.set(path);
      syncSearchParams();
      if (pathChanged) resetScrollAfterRouteChange();
      // «Назад/вперёд» (в т.ч. Mouse4): передаём путь вместе с query (?tab=…), иначе экраны со
      // вкладками в URL (Закладки) принимают это за переход на корень и открывают вкладку по умолчанию.
      const query = getSearchParams().toString();
      window.dispatchEvent(new CustomEvent('anix:navigate', { detail: query ? `${path}?${query}` : path }));
    };
    const onAnixNavigate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const to = typeof detail === 'string'
        ? detail
        : (detail && typeof detail === 'object' && 'to' in detail
          ? String((detail as { to: unknown }).to ?? '')
          : '');
      syncSearchParams(to || undefined);
    };
    window.addEventListener('hashchange', onNav);
    window.addEventListener('popstate', onNav);
    window.addEventListener('anix:navigate', onAnixNavigate);
    initTabNavigation(getPath());
    syncSearchParams();

    // ── Player window state tracking ────────────────────────────────────────
    // Initialise flag from main process (in case app was reloaded while player was open)
    window.electron?.isPlayerOpen?.().then(open => {
      if (!mounted) return;
      isPlayerWindowOpen.set(open);
      if (open) replayRoomToPlayer();
    }).catch(() => {});

    // ── Lobby IPC forwarding ─────────────────────────────────────────────────
    function discordUpdate(d: Record<string, unknown>) {
      (window.electron as any)?.discordUpdate?.(d);
    }

    /** Последний proposal для плеера — повторно шлём, если окно открылось после события. */
    let lastProposalPlayerPayload: Record<string, unknown> | null = null;
    function forwardProposalToPlayer(payload: Record<string, unknown>) {
      const t = String(payload.type ?? '');
      if (t === 'vote' || t === 'waiting') {
        lastProposalPlayerPayload = payload;
      } else if (t === 'accepted' || t === 'rejected') {
        lastProposalPlayerPayload = null;
      }
      window.electron?.sendProposalToPlayer?.(payload);
      if (!window.electron) window.dispatchEvent(new CustomEvent('lobby:proposal', { detail: payload }));
    }

    function flushPendingProposalToPlayer() {
      if (!lastProposalPlayerPayload) return;
      window.electron?.sendProposalToPlayer?.(lastProposalPlayerPayload);
      if (!window.electron) {
        window.dispatchEvent(new CustomEvent('lobby:proposal', { detail: lastProposalPlayerPayload }));
      }
    }

    let checkingSavedRoom = true;
    function replayRoomToPlayer() {
      // Do not push an empty session into Watch while endpoint discovery is still in flight.
      if (checkingSavedRoom && !getCurrentRoomId()) return;
      pushLobbySessionToPlayer();
      if (!getCurrentRoomId()) return;
      const messages = getFluoChatHistory();
      const barrier = getFluoBarrierPayload();
      const playback = getLastPlayback();
      if (playerWindowOpener()) {
        window.electron?.sendLobbyChatHistoryToPlayer?.(messages);
        if (barrier) window.electron?.sendLobbyBarrierSyncToPlayer?.(barrier);
        else if (playback) window.electron?.syncPlayerState?.(playback);
      } else {
        window.dispatchEvent(new CustomEvent('lobby:chatHistory', { detail: { messages } }));
        if (barrier) window.dispatchEvent(new CustomEvent('lobby:barrierSync', { detail: barrier }));
        else if (playback) window.dispatchEvent(new CustomEvent('player:applySync', { detail: playback }));
      }
      flushPendingProposalToPlayer();
    }

    const handlers: [string, EventListener][] = [
      ['anix:offline', (() => {
        setConnectionProblem();
        appScreen.set('main');
        if (offlineRetryTimer === null) {
          offlineRetryTimer = window.setInterval(checkAndShow, 7000);
        }
      }) as EventListener],

      ['lobby:proposalSentLocal', ((e: CustomEvent) => {
        forwardProposalToPlayer({ type: 'waiting', newPlayback: e.detail?.newPlayback ?? null });
      }) as EventListener],

      ['lobby:proposalNew', ((e: CustomEvent) => {
        forwardProposalToPlayer({
          type: 'vote',
          proposalId: e.detail?.proposalId,
          proposerLogin: e.detail?.proposerLogin ?? 'Участник',
          playback: e.detail?.playback ?? null,
          expiresAt: typeof e.detail?.expiresAt === 'number' ? e.detail.expiresAt : undefined,
        });
      }) as EventListener],

      ['lobby:proposalAccepted', ((e: CustomEvent) => {
        forwardProposalToPlayer({
          type: 'accepted',
          proposalId: e.detail?.proposalId,
          playback: e.detail?.playback ?? null,
        });
      }) as EventListener],

      ['lobby:proposalRejected', ((e: CustomEvent) => {
        forwardProposalToPlayer({
          type: 'rejected',
          proposalId: e.detail?.proposalId,
          reason: e.detail?.reason ?? '',
        });
      }) as EventListener],

      ['lobby:voteFromPlayer', ((e: CustomEvent) => {
        const { proposalId, accept } = e.detail ?? {};
        if (proposalId) voteOnProposal(proposalId, accept === true);
      }) as EventListener],

      ['lobby:remotePlayback', ((e: CustomEvent) => {
        const raw = (e.detail as any);
        const rp = raw?.playback ?? raw;
        if (!rp || !getCurrentRoomId() || (rp.roomId && rp.roomId !== getCurrentRoomId())) return;
        const pb = { ...rp, action: raw.action ?? rp.action ?? null };
        lobbyCurrentPlayback.set(pb);
        if (playerWindowOpener() && window.electron?.syncPlayerState) {
          if (_isPlayerOpen) window.electron.syncPlayerState(pb);
        } else if (isEmbeddedWebPlayer()) {
          window.dispatchEvent(new CustomEvent('player:applySync', { detail: pb }));
        }
        // partyInfo — только при смене участников, не на каждый snapshot
      }) as EventListener],

      ['fluo:session', ((e: CustomEvent) => {
        if (playerWindowOpener()) pushLobbySessionToPlayer(e.detail?.joined === true);
      }) as EventListener],

      ['lobby:participantsChanged', ((e: CustomEvent) => {
        const detail = e.detail as { participants?: unknown[]; hostPeerId?: string | null } | null;
        window.electron?.sendParticipantsToPlayer?.(detail?.participants ?? []);
        if (!playerWindowOpener()) {
          window.dispatchEvent(new CustomEvent('lobby:participantsList', { detail }));
        }
        if (e.detail?.latencyOnly) return;
        const parts = getCurrentParticipants();
        discordUpdate({ type: 'partyInfo', partyId: getCurrentRoomId() ?? undefined, partySize: parts.length, partyMax: Math.max(parts.length, 10), joinSecret: getCurrentRoomCode() ?? undefined });
      }) as EventListener],

      ['lobby:chat', ((e: CustomEvent) => {
        const msg = e.detail;
        if (msg && window.electron?.sendLobbyChatToPlayer) {
          window.electron.sendLobbyChatToPlayer(msg);
        }
      }) as EventListener],

      ['lobby:chatHistory', ((e: CustomEvent) => {
        const messages = Array.isArray(e.detail?.messages) ? e.detail.messages : [];
        if (window.electron?.sendLobbyChatHistoryToPlayer) {
          window.electron.sendLobbyChatHistoryToPlayer(messages);
        }
      }) as EventListener],

      ['lobby:createFromPlayer', ((e: CustomEvent) => {
        const detail = e.detail && typeof e.detail === 'object' ? e.detail as Record<string, unknown> : null;
        let seed: Record<string, unknown> | null = null;
        let options = {};
        if (detail) {
          if ('playback' in detail || 'options' in detail) {
            seed = (detail.playback && typeof detail.playback === 'object'
              ? detail.playback
              : null) as Record<string, unknown> | null;
            options = (detail.options && typeof detail.options === 'object'
              ? detail.options
              : {}) as Record<string, unknown>;
          } else {
            seed = detail;
          }
        }
        void createLobbyRoomAndOpenPlayer(seed as any, options as any).catch((err: unknown) => {
          window.electron?.sendLobbyChooserErrorToPlayer?.(
            err instanceof Error ? err.message : 'Не удалось создать комнату. Попробуйте ещё раз.',
          );
        });
      }) as EventListener],

      ['lobby:joinFromPlayer', ((e: CustomEvent) => {
        const code = String(e.detail ?? '').trim();
        if (!code) {
          window.electron?.sendLobbyChooserErrorToPlayer?.('Введите код комнаты');
          return;
        }
  void joinLobbyRoomAndOpenPlayer(code).catch((err: unknown) => {
          const banned = err && typeof err === 'object' && (err as { code?: string }).code === 'banned';
          window.electron?.sendLobbyChooserErrorToPlayer?.(
            banned
              ? 'Вас выгнали из этой комнаты — повторный вход недоступен'
              : 'Неверный код или комната не найдена',
          );
        });
      }) as EventListener],

      ['lobby:leaveFromPlayer', (() => {
        void leaveLobbyRoomFromUi();
      }) as EventListener],

      ['lobby:chatFromPlayer', ((e: CustomEvent) => {
        const payload = typeof e.detail === 'string' ? { text: e.detail } : e.detail;
        if (typeof payload?.text === 'string' || typeof payload?.gifUrl === 'string') {
          sendLobbyChat({ text: payload.text ?? 'GIF', replyTo: payload.replyTo, color: payload.color, gifUrl: payload.gifUrl });
        }
      }) as EventListener],

      ['lobby:chatDeleteFromPlayer', ((e: CustomEvent) => {
        const messageId = String((e.detail as { messageId?: string } | null)?.messageId ?? '');
        if (messageId) deleteLobbyChatMessage(messageId);
      }) as EventListener],

      ['lobby:chatReactFromPlayer', ((e: CustomEvent) => {
        const d = e.detail as { messageId?: string; emoji?: string } | null;
        if (d?.messageId && d?.emoji) reactLobbyChatMessage(String(d.messageId), String(d.emoji));
      }) as EventListener],

      ['lobby:setModeratorFromPlayer', ((e: CustomEvent) => {
        const d = e.detail as { peerId?: string; enabled?: boolean } | null;
        if (d?.peerId) setLobbyModerator(String(d.peerId), d.enabled === true);
      }) as EventListener],

      ['lobby:muteFromPlayer', ((e: CustomEvent) => {
        const d = e.detail as { peerId?: string; durationMs?: number } | null;
        if (d?.peerId) muteLobbyParticipant(String(d.peerId), Number(d.durationMs ?? 0));
      }) as EventListener],

      ['lobby:updateSettingsFromPlayer', ((e: CustomEvent) => {
        const settings = e.detail && typeof e.detail === 'object' ? e.detail as Record<string, unknown> : null;
        if (settings) updateLobbyRoomSettings(settings as any);
      }) as EventListener],

      ['lobby:chatDeleted', ((e: CustomEvent) => {
        window.electron?.sendLobbyChatDeletedToPlayer?.(e.detail);
      }) as EventListener],

      ['lobby:chatReaction', ((e: CustomEvent) => {
        window.electron?.sendLobbyChatReactionToPlayer?.(e.detail);
      }) as EventListener],

      ['lobby:chatError', ((e: CustomEvent) => {
        window.electron?.sendLobbyChatErrorToPlayer?.(e.detail);
      }) as EventListener],

      ['lobby:kickFromPlayer', ((e: CustomEvent) => {
        const peerId = String((e.detail as { peerId?: string } | null)?.peerId ?? '');
        if (peerId) kickLobbyParticipant(peerId);
      }) as EventListener],

      ['lobby:transferHostFromPlayer', ((e: CustomEvent) => {
        const peerId = String((e.detail as { peerId?: string } | null)?.peerId ?? '');
        if (peerId) transferLobbyHost(peerId);
      }) as EventListener],

      ['lobby:kicked', (() => {
        pushLobbySessionToPlayer();
        window.electron?.sendLobbyChooserErrorToPlayer?.('Вас выгнали из комнаты');
      }) as EventListener],

      ['lobby:requestSession', replayRoomToPlayer],
      ['lobby:typingFromPlayer', ((e: CustomEvent) => {
        if (getCurrentRoomId() && typeof e.detail === 'boolean') sendFluoTyping(e.detail);
      }) as EventListener],
      ['lobby:presenceFromPlayer', ((e: CustomEvent) => {
        const d = e.detail;
        if (!getCurrentRoomId() || d?.roomId !== getCurrentRoomId() || typeof d.inPlayer !== 'boolean') return;
        sendFluoPresence({ inPlayer: d.inPlayer, ready: d.ready, buffering: d.buffering,
          currentTime: d.currentTime, mediaVersion: d.mediaVersion });
      }) as EventListener],

      ['lobby:activityEvent', ((e: CustomEvent) => {
        window.electron?.sendActivityToPlayer?.(e.detail ?? {});
        if (!window.electron) {
          window.dispatchEvent(new CustomEvent('lobby:activityFeed', { detail: e.detail ?? {} }));
        }
      }) as EventListener],

      ['lobby:playerStateChanged', ((e: CustomEvent) => {
        if (!getCurrentRoomId()) return;
        const d = e.detail as any;
        // Presence-only (loadedmetadata и т.п.) приходит без action — нельзя трогать часы комнаты,
        // иначе rejoiner с currentTime≈0 откатывает серию в начало у всех.
        if (!d || typeof d !== 'object' || typeof d.action !== 'string') return;
        const action = d.action as 'play' | 'pause' | 'seek' | 'changeEpisode';
        if (!['play', 'pause', 'seek', 'changeEpisode'].includes(action)) return;
        const rp = d.playback && typeof d.playback === 'object' ? d.playback : null;
        if (!rp || !('releaseId' in rp) || rp.roomId !== getCurrentRoomId()) return;
        if (rp.mediaVersion != null && rp.mediaVersion !== getFluoMediaVersion()) return;
        const playback = {
          mediaVersion: rp.mediaVersion, episodeNumber: rp.episodeNumber,
          provider: rp.provider, sourceKey: rp.sourceKey,
          releaseId: String(rp.releaseId ?? ''),
          sourceId: String(rp.sourceId ?? ''),
          ep: String(rp.ep ?? ''),
          dubberId: rp.dubberId != null ? String(rp.dubberId) : undefined,
          title: String(rp.title ?? ''),
          sourceName: String(rp.sourceName ?? ''),
          dubberName: typeof rp.dubberName === 'string' ? rp.dubberName : undefined,
          posterUrl: typeof rp.posterUrl === 'string' ? rp.posterUrl : undefined,
          paused: action === 'pause' ? true : action === 'play' ? false : Boolean(rp.paused),
          currentTime: typeof rp.currentTime === 'number' && Number.isFinite(rp.currentTime)
            ? rp.currentTime
            : 0,
          duration: typeof rp.duration === 'number' && Number.isFinite(rp.duration) && rp.duration > 0
            ? rp.duration
            : undefined,
        };
        pushCommand(action, playback);
      }) as EventListener],

      ['lobby:left', (() => {
        lastProposalPlayerPayload = null;
        window.electron?.sendParticipantsToPlayer?.([]);
        pushLobbySessionToPlayer();
        discordUpdate({ type: 'partyInfo', partyId: null });
        lobbyCurrentPlayback.set(null);
        lobbyWatchingPeerIds.set([]);
      }) as EventListener],

      ['lobby:viewerState', ((e: CustomEvent) => {
        const ids = (e.detail as { watchingPeerIds?: string[] })?.watchingPeerIds;
        lobbyWatchingPeerIds.set(Array.isArray(ids) ? ids : []);
      }) as EventListener],

      ['lobby:sourceStatus', ((e: CustomEvent) => reportFluoSource(e.detail)) as EventListener],
      ['lobby:bufferingStartFromPlayer', (() => {
        notifyLobbyBufferingStart();
      }) as EventListener],

      ['lobby:requestCatchUpFromPlayer', (() => {
        // После смены качества клиент на savedTime — догоняем живые часы комнаты.
        notifyLobbyBufferingEnd();
        catchUpLobbyPlayback();
      }) as EventListener],

      ['lobby:playerSyncedFromPlayer', ((e: CustomEvent) => {
        const { roomId, currentTime, mediaVersion } = e.detail ?? {};
        if (!roomId || roomId !== getCurrentRoomId() || mediaVersion !== getFluoMediaVersion()) return;
        notifyFluoPlayerSynced(typeof currentTime === 'number' ? currentTime : undefined, mediaVersion);
      }) as EventListener],

      ['fluo:previewFromPlayer', ((e: CustomEvent) => {
        if (!getCurrentRoomId()) return;
        const d = e.detail as { dataUrl?: string; duration?: number } | null;
        if (!d?.dataUrl) return;
        pushLobbyPreview(d.dataUrl, d.duration);
      }) as EventListener],

      ['lobby:barrierSync', ((e: CustomEvent) => {
        // fluo.sync на main → окно плеера (иначе смена серии не доходит)
        window.electron?.sendLobbyBarrierSyncToPlayer?.(e.detail ?? null);
      }) as EventListener],

      ['lobby:syncPause', ((e: CustomEvent) => {
        const detail = (e.detail ?? {}) as {
          waitingLogin?: string;
          waitingAvatar?: string | null;
          reason?: string;
        };
        if (window.electron?.sendLobbyWaitingOverlayToPlayer) {
          window.electron.sendLobbyWaitingOverlayToPlayer(
            detail.waitingLogin
              ? { mode: 'peer', login: detail.waitingLogin, avatar: detail.waitingAvatar ?? null }
              : { mode: 'localBuffering' },
          );
        }
      }) as EventListener],

      ['lobby:syncResume', (() => {
        window.electron?.sendLobbySyncResumeToPlayer?.();
        window.electron?.sendLobbyWaitingOverlayToPlayer?.(null);
      }) as EventListener],

      ['lobby:playerWaitingOverlay', ((e: CustomEvent) => {
        if (window.electron?.sendLobbyWaitingOverlayToPlayer) {
          window.electron.sendLobbyWaitingOverlayToPlayer(e.detail ?? null);
        }
      }) as EventListener],

      ['player:windowClosed', (() => {
        isPlayerWindowOpen.set(false);
        _isPlayerOpen = false;
      }) as EventListener],

      ['anix:deepLink', ((e: CustomEvent) => {
        window.electron?.consumePendingDeepLink?.();
        const d = e.detail as { type?: string; id?: number } | null;
        if (!d?.type) return;
        const id = Number(d.id);
        // profile-badge: id может быть 0 (как на Android)
        if (d.type !== 'profile-badge' && (!Number.isFinite(id) || id <= 0)) return;
        const payload = { type: d.type, id: Number.isFinite(id) ? id : 0 };
        if (get(appScreen) !== 'main') {
          pendingDeepLink = payload;
          return;
        }
        applyDeepLink(payload);
      }) as EventListener],

      ['discord:joinLobby', ((e: CustomEvent) => {
        const roomCode = String(e.detail?.roomCode ?? '').trim();
        if (!roomCode) return;
        void joinLobbyRoomAndOpenPlayer(roomCode).catch(() => {});
      }) as EventListener],
    ];

    handlers.forEach(([evt, fn]) => window.addEventListener(evt, fn));

    // Deep link could arrive before listeners are attached (cold start).
    const earlyDeepLink = window.electron?.consumePendingDeepLink?.();
    if (earlyDeepLink) {
      window.dispatchEvent(new CustomEvent('anix:deepLink', { detail: earlyDeepLink }));
    }

    const unsubAppScreen = appScreen.subscribe((screen) => {
      if (screen !== 'main' || !pendingDeepLink) return;
      const next = pendingDeepLink;
      pendingDeepLink = null;
      applyDeepLink(next);
    });

    const unsubPlayerView = isPlayerWindowOpen.subscribe((open) => {
      if (getCurrentRoomId() && playerWindowOpener()) sendFluoPresence({ inPlayer: open });
    });
    const onWsJoined = () => {
      if (!getCurrentRoomId()) return;
      const active = playerWindowOpener() ? get(isPlayerWindowOpen) : isEmbeddedWebPlayer();
      sendFluoPresence({ inPlayer: active });
      // joined already emits the session, complete history, clock and active barrier.
    };
    window.addEventListener('fluo:joined', onWsJoined);
    // The standalone Electron renderer mounts Watch directly, never App.
    const query = getSearchParams();
    if (!query.has('join') && !query.has('lobby') && !query.has('lobbyCode') && !getCurrentRoomId()) {
      void endpointReady.then(() => {
        checkingSavedRoom = false;
        if (!mounted || getCurrentRoomId() || restoreFluoSession()) return;
        if (get(isPlayerWindowOpen) || isEmbeddedWebPlayer()) pushLobbySessionToPlayer();
      });
    } else checkingSavedRoom = false;

    async function adjustUiZoom(direction: 1 | -1 | 0) {
      if (!window.electron?.getSettings || !window.electron?.saveSettings) return;
      const settings = await window.electron.getSettings();
      const next = direction === 0 ? 100 : stepZoom(settings.uiZoom ?? 100, direction);
      await window.electron.saveSettings({ uiZoom: next });
      window.dispatchEvent(new CustomEvent('anix:uiZoomChanged', { detail: { uiZoom: next } }));
    }

    function handleZoomKeydown(e: KeyboardEvent) {
      // На macOS масштаб меняется по ⌘ + / ⌘ −, как принято в системе.
      const mod = e.ctrlKey || (isMac && e.metaKey);
      if (!mod || e.altKey || !window.electron?.saveSettings) return;

      if (e.key === '=' || e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd') {
        e.preventDefault();
        void adjustUiZoom(1);
      } else if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        void adjustUiZoom(-1);
      } else if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') {
        e.preventDefault();
        void adjustUiZoom(0);
      }
    }

    window.addEventListener('keydown', handleZoomKeydown);

    // Auth сначала (локальный токен), потом сеть — страницы ждут authReady
    setConnectionChecking();
    void (async () => {
      const auth = await resolveAuth();
      if (auth.hasToken) notifyAuthChanged();

      try {
        await window.anixApi!.client.checkConnection();
        setConnectionOk();
        if (auth.known && !auth.hasToken) openLoginPrompt();
      } catch {
        setConnectionProblem();
        if (offlineRetryTimer === null) {
          offlineRetryTimer = window.setInterval(checkAndShow, 7000);
        }
      }
    })();

    const onBrowserOffline = () => setConnectionProblem();
    const onBrowserOnline = () => {
      setConnectionChecking();
      void checkAndShow();
    };
    window.addEventListener('offline', onBrowserOffline);
    window.addEventListener('online', onBrowserOnline);

    const onSoftRefresh = () => {
      pageRefreshKey += 1;
    };
    window.addEventListener('anix:refresh-page', onSoftRefresh);

    return () => {
      mounted = false;
      stopProxyAssignment();
      window.removeEventListener('hashchange', onNav);
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('anix:navigate', onAnixNavigate);
      handlers.forEach(([evt, fn]) => window.removeEventListener(evt, fn));
      window.removeEventListener('fluo:joined', onWsJoined);
      window.removeEventListener('keydown', handleZoomKeydown);
      window.removeEventListener('offline', onBrowserOffline);
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('anix:refresh-page', onSoftRefresh);
      unsubAppScreen();
      unsubPlayerView();
      clearRetry();
      stopCapBack?.();
      stopGamepadInput();
      stopSpatialNav();
      stopTvScaling();
      stopBookmarksSync();
    };
  });
</script>

{#snippet deferredView(load: () => Promise<{ default: import('svelte').Component }>)}
  {#await load()}
    <div class="app-auth-boot" aria-busy="true">Загрузка…</div>
  {:then view}
    <view.default />
  {:catch}
    <div class="app-auth-boot">
      <button type="button" onclick={() => window.location.reload()}>Не удалось открыть страницу. Повторить</button>
    </div>
  {/await}
{/snippet}

{#snippet appRoutes()}
    {#if announcementChatMatch}
      {#key announcementChatMatch[1]}
        <AnnouncementChat id={announcementChatMatch[1]} />
      {/key}
    {:else if relatedMatch}
      {#key relatedMatch[1]}
        <Related id={parseInt(relatedMatch[1], 10)} />
      {/key}
    {:else if releaseCollectionsMatch}
      {#key releaseCollectionsMatch[1]}
        <ReleaseCollections releaseId={parseInt(releaseCollectionsMatch[1], 10)} />
      {/key}
    {:else if releaseCommentRepliesMatch}
      {#key `${releaseCommentRepliesMatch[1]}-${releaseCommentRepliesMatch[2]}`}
        <ReleaseCommentReplies
          releaseId={parseInt(releaseCommentRepliesMatch[1], 10)}
          commentId={parseInt(releaseCommentRepliesMatch[2], 10)}
        />
      {/key}
    {:else if releaseRouteId != null}
      {#key releaseRouteId}
        <Release id={releaseRouteId} />
      {/key}
    {:else if profileListsId != null}
      {#key profileListsId}
        <Bookmarks id={profileListsId} />
      {/key}
    {:else if profileCommentsId != null}
      {#key profileCommentsId}
        <ProfileComments id={profileCommentsId} />
      {/key}
    {:else if profileVideosId != null}
      {#key profileVideosId}
        <ProfileVideos id={profileVideosId} />
      {/key}
    {:else if profileVotesId != null}
      {#key profileVotesId}
        <Bookmarks id={profileVotesId} initialTab="votes" />
      {/key}
    {:else if profileFriendsId != null}
      {#key profileFriendsId}
        <ProfileFriends id={profileFriendsId} />
      {/key}
    {:else if profileCollectionsId != null}
      {#key profileCollectionsId}
        <!-- Коллекции пользователя — та же страница, что «Мои коллекции» -->
        <CollectionsList mine userId={profileCollectionsId} />
      {/key}
    {:else if collectionEditMatch}
      {#key collectionEditMatch[1]}
        <CollectionEditor editId={parseInt(collectionEditMatch[1], 10)} />
      {/key}
    {:else if path === '/collections/create'}
      <CollectionEditor />
    {:else if collectionRouteId != null}
      {#key collectionRouteId}
        <Collection id={collectionRouteId} />
      {/key}
    {:else if path === '/overview'}
      <Overview />
    {:else if path === '/fluo'}
      <FluoPage />
    {:else if path === '/aniai'}
      <AniAiPage />
    {:else if path === '/feed/write' || path === '/feed' || articleMatch || channelMatch}
      <Feed />
    {:else if path === '/overview/popular'}
      <Popular />
    {:else if path === '/overview/watching'}
      <WatchingNow />
    {:else if path === '/schedule'}
      <Overview />
    {:else if path === '/collections/my'}
      <CollectionsList mine />
    {:else if path === '/collections'}
      <CollectionsList week={collectionsWeek} />
    {:else if path === '/catalog'}
      <Catalog />
    {:else if path === '/bookmarks'}
      {#key bookmarksUserId ?? 'self'}
        <Bookmarks id={bookmarksUserId} />
      {/key}
    {:else if path === '/profile/votes'}
      <Bookmarks initialTab="votes" />
    {:else if path === '/profile/lists'}
      <Bookmarks listsOnly />
    {:else if path === '/filtered'}
      <FilteredReleases />
    {:else if path === '/search'}
      <Search q={searchQ} tab={searchTab} {searchBy} />
    {:else if path === '/notifications'}
      <NotificationsModal page />
    {:else if path === '/downloads' && canDownloadTitles()}
      {#if downloadsAvailable()}
        {@render deferredView(() => import('./views/AndroidDownloads.svelte'))}
      {:else}
        {@render deferredView(() => import('./views/Downloads.svelte'))}
      {/if}
    {:else if path === '/uikit-v3'}
      {@render deferredView(() => import('./views/uikit-v3/page.svelte'))}
    {:else}
      <Home />
    {/if}
{/snippet}

{#if isComposerWindow}
  <FeedComposerWindow />

{:else if !$authReady}
  <div class="app-auth-boot" aria-busy="true" aria-live="polite">
    <p class="app-auth-boot__label">Загрузка…</p>
  </div>

{:else if $appScreen === 'login' || $loginPromptOpen}
  <Login
    onSuccess={() => { void onLoginSuccess(); appScreen.set('main'); }}
    allowGuest
    onDismiss={$loginPromptOpen ? dismissLoginPrompt : () => appScreen.set('main')}
    onConnectionRetry={checkAndShow}
  />
  <ControllerHintsBar />
  {#if $settingsModalOpen}
    <SettingsModal onClose={() => settingsModalOpen.set(false)} standalone flushTop />
  {/if}

{:else if isWatchRoute}
  {#if !pathRequiresAuth(path) || ($authReady && $isAuthenticated)}
    {@render deferredView(() => import('./components/WebPlayerShell.svelte'))}
  {/if}

{:else}
  <Layout currentPath={path} onConnectionRetry={checkAndShow}>
    {#key pageRefreshKey}
      {@render appRoutes()}
    {/key}
  </Layout>

  {#if $watchModalOpen && isTvMode()}
    <WatchModal
      releaseId={$watchModalReleaseId}
      releaseTitle={$watchModalReleaseTitle}
      onClose={() => watchModalOpen.set(false)}
    />
  {/if}
  <ExternalLinkConfirm />
  <BulletinWebModal
    open={$bulletinWebModal.open}
    url={$bulletinWebModal.url}
    title={$bulletinWebModal.title}
    source={$bulletinWebModal.source}
    onClose={closeBulletinWeb}
  />
{/if}

{#if !isTvMode() && $authReady && !isComposerWindow && !isWatchRoute && !$watchModalOpen && !$feedMediaLightbox}
  <UpdateBottomBar />
{/if}

<Toast />
<BanAlertDialog />
<ConfirmDialog />
<!-- Supporter+: одноразовое уведомление после входа -->
{#if !isEmbeddedWebPlayer() && path !== '/feed/composer'}
  <SupportModal />
  <SupportPromo />
{/if}

<style>
  .app-auth-boot {
    display: grid;
    place-items: center;
    min-height: 100vh;
    min-height: 100dvh;
    background: #0a0a0a;
    color: #9a9a9a;
    font: 500 0.95rem/1.4 system-ui, sans-serif;
  }

  .app-auth-boot__label {
    margin: 0;
  }
</style>
