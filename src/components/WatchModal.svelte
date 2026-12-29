<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { getCurrentRoomId, getCurrentParticipants, proposeAnimeChange, getLastPlayback, getLobbyHostPeerId, getLobbyMyPeerId } from '../services/lobby-state';
  import { getFluoRoomSettings } from '../fluo/sync';
  import { fluoAnimeSelectModeOf, fluoPlaybackControlMode, isFluoAnimeVoteEnabled } from '../fluo/types';
  import { isDubberBlacklisted } from '../views/Watch/_utils';
  import { MediaQuery } from 'svelte/reactivity';
  import { isMobileMode } from '../platform/mobile';
  import { mediaIdentity } from '../views/Watch/core/room-playback';
  import { selectLobbyMedia } from '../utils/lobby-player';
  import { showToast } from '../stores/toast';
  import { resolveOfficialHistorySourceId } from '../utils/official-history-source';
  import {
    episodeMetaMatchesQuery,
    episodeMetaTitle,
    fetchReleaseEpisodeMeta,
    formatEpisodeDate,
    formatEpisodeDuration,
    peekReleaseEpisodeMeta,
    type EpisodeMeta,
  } from '../services/episode-metadata';
  import EpisodeInfoPopover from './EpisodeInfoPopover.svelte';
  import SidebarPanelResizeHandle from './SidebarPanelResizeHandle.svelte';
  import {
    clampWatchPanelWidthPx,
    getWatchPanelWidthPx,
    setWatchPanelWidthPx,
    SIDEBAR_PANEL_WIDTH_MIN_PX,
    WATCH_PANEL_WIDTH_MAX_PX,
  } from '../prefs';
  import DesktopPlayerChooser from './DesktopPlayerChooser.svelte';
  import ExternalPlaylistRangeSheet from './ExternalPlaylistRangeSheet.svelte';
  import ExternalPlaylistProgressOverlay from './ExternalPlaylistProgressOverlay.svelte';
  import {
    canChoosePlayer,
    getMobilePlayerPrefs,
    setMobilePlayerPrefs,
    launchWithKind,
    needsExternalPlaylistRange,
    type ExternalPlaylistWindow,
    type MobilePlayerKind,
  } from '../utils/mobile-player';
  import {
    externalPlayerUsesPlaylist,
    getPreferredExternalPlayerId,
    setPreferredExternalPlayerId,
    type ExternalPlayerId,
  } from '../utils/player-integration';
  import Page from './Page.svelte';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { infiniteScroll } from '../actions/infiniteScroll';
  import { cachedCover } from '../actions/cachedCover';
  import {
    getWatchModalState,
    saveWatchModalState,
    takeWatchModalTarget,
  } from '../stores/modals';
  import {
    iconMic,
    iconSearch,
    iconDownload,
    iconCircleCheck,
    iconCheck,
    iconRefreshCw,
    iconChevronLeft,
    iconChevronRight,
    iconArrowUpDown,
    iconEye,
    iconX,
    iconPin,
    iconMoreHorizontal,
    iconPlay,
    iconEyeOff,
  } from './uikit-v3/icons';
  import {
    episodeDisplayNumber,
    episodeListDisplayNumbers,
    episodeListDisplayTotal,
    episodeListDisplayTotalLabel,
    epWordRu,
  } from '../utils/episode-display';
  import { isFillerEpisode } from '../utils/episode-filler';
  import { formatQualityHeight, qualityHeight, isDubberNovelty, readLastEpisodeTypeUpdateId, sortDubbersPinnedFirst } from '../utils/dubber-meta';
  import { listPlayableDubberSources, NO_EPISODE_PICK_OTHER_DUB, peekDubberSourcesCache, primeDubberSourcesCache, sourcePlayerLabel } from '../utils/dubber-sources';
  import { isCustomSourceId, supportsSourceWebPlayer } from '../../electron/lib/custom-sources.mjs';
  import { checkEpisodeAvailability, sourceAvailabilityLabels, type SourceAvailability } from '../views/Watch/source-availability';
  import { isTvMode, uiScrollBehavior } from '../platform/tv';
  import { releaseMedia, watchReleaseMedia } from '../services/release-media';
  import { fetchWatchProgress, isResumable, type WatchProgress } from '../services/watch-progress';
  import { fmtTime } from '../views/Watch/_utils';
  import { touchLongPress } from '../actions/touchLongPress';
  import UiButton from './uikit-v3/UiButton.svelte';
  import UiIconButton from './uikit-v3/UiIconButton.svelte';
  import UiTooltip from './uikit-v3/UiTooltip.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from './uikit-v3/UiPopupMenu.svelte';
  import { canDownloadTitles } from '../platform/downloads';
  import { downloadsAvailable, episodeKey, listDownloads, onDownloadEvent, playOffline, type DownloadItem } from '../native/anix-downloads';
  import DesktopDownloadModal from './DesktopDownloadModal.svelte';

  interface Props {
    releaseId: number;
    releaseTitle: string;
    onClose: () => void;
    /** Внутри правой выдвижной панели UiSidePanel (как CommentsPanel). */
    drawer?: boolean;
  }

  const { releaseId, releaseTitle, onClose, drawer = false }: Props = $props();

  interface Dubber {
    id: number;
    name: string;
    icon?: string;
    view_count?: number;
    viewCount?: number;
    episode_count?: number;
    episodeCount?: number;
    episodes_count?: number;
    episodesCount?: number;
    is_sub?: boolean;
    isSub?: boolean;
    pinned?: boolean;
    is_external?: boolean;
    quality?: number;
    [key: string]: unknown;
  }

  interface Source {
    id: number;
    name: string;
    episode_count?: number;
    episodeCount?: number;
    episodes_count?: number;
    episodesCount?: number;
    [key: string]: unknown;
  }

  interface Episode {
    position: number;
    name: string;
    url: string;
    iframe: boolean;
    downloadHeaders?: Record<string, string>;
    is_filler?: boolean;
    isFiller?: boolean;
    is_watched?: boolean;
    isWatched?: boolean;
    created_at?: string;
    createdAt?: string;
    added_at?: string;
    addedAt?: string;
    updated_at?: string;
    updatedAt?: string;
    [key: string]: unknown;
  }

  interface EpisodeUpdate {
    last_episode_update_date?: number;
    last_episode_update_name?: string;
    last_episode_source_update_id?: number;
    last_episode_source_update_name?: string;
    last_episode_type_update_id?: number;
    lastEpisodeTypeUpdateName?: string;
    [key: string]: unknown;
  }

  type ModalView = 'variants' | 'sources' | 'episodes' | 'updates';
  type VariantFilter = 'all' | 'voice' | 'sub';

  let modalView = $state<ModalView>('variants');
  let variantFilter = $state<VariantFilter>('voice');
  let sourcesLoading = $state(true);
  let sourcesError = $state('');
  let dubbers = $state<Dubber[]>([]);
  let fullDubbersLoaded = $state(false);
  const countsComplete = new Set<number>();
  let sourceCounts = $state<Record<number, Record<string, number>>>({});
  let catalogQualities = $state<Record<number, number>>({});
  let checkedQualities = $state<Record<string, Record<number, number>>>({});
  let episodeRequest = 0;
  let sourceListRequest = 0;
  const episodeLists = new Map<string, { task: Promise<Episode[]>; expires: number }>();

  function sourceCatalog(source: Source) {
    return !isCustomSourceId(source.id) ? 'Anixart'
        : source.name.includes('(YummyAnime)') ? 'YummyAnime'
        : source.name === 'AnimeLib' || source.name.includes('(AnimeLib)') ? 'AnimeLib'
        : source.name;
  }

  function countSources(rows: Source[]) {
    const counts: Record<string, number> = {};
    for (const source of rows) {
      const label = sourceCatalog(source);
      counts[label] = (counts[label] ?? 0) + 1;
    }
    return counts;
  }

  $effect(() => {
    if (modalView !== 'variants' || !fullDubbersLoaded) return;
    const id = releaseId;
    const rows = dubbers.map((d) => d.id).filter((dubberId) => !countsComplete.has(dubberId));
    if (!id || rows.length === 0) return;
    let active = true;
    let index = 0;
    async function loadCounts() {
      while (active && index < rows.length) {
        const dubberId = rows[index++];
        function display(result: Source[]) {
          sourceCounts[dubberId] = countSources(result);
          catalogQualities[dubberId] = Math.max(0, ...result.map((source) =>
            Math.max(qualityHeight(source.max_quality), qualityHeight(source.quality))));
        }
        const stopPreview = previewWhileLoading(async () => {
          const rows = await listPlayableDubberSources(id, dubberId, undefined, 'preview');
          if (active && !countsComplete.has(dubberId) && rows.length) display(rows);
        }, () => active && !countsComplete.has(dubberId));
        try {
          const result = await listPlayableDubberSources(id, dubberId);
          if (active) {
            countsComplete.add(dubberId);
            display(result);
          }
        } catch { /* A failed request does not hide the translation. */ }
        finally { stopPreview(); }
      }
    }
    if (id) for (let worker = 0; worker < Math.min(5, rows.length); worker++) void loadCounts();
    return () => { active = false; };
  });
  let updates = $state<EpisodeUpdate[]>([]);
  let updatesLoading = $state(false);
  let updatesLoadingMore = $state(false);
  let updatesError = $state('');
  let updatesLoaded = $state(false);
  let updatesPage = $state(0);
  let updatesHasMore = $state(false);
  let updatesScrollRoot = $state<HTMLElement | null>(null);
  let selectedDubber = $state<Dubber | null>(null);
  let sources = $state<Source[]>([]);
  let sourceAvailability = $state<Record<number, SourceAvailability>>({});
  let sourceCheckGeneration = 0;
  const verifiedSources = new Map<string, { status: SourceAvailability; expires: number }>();
  let selectedSourceId = $state<number | null>(null);
  let episodes = $state<Episode[]>([]);
  let episodesLoading = $state(false);
  let episodesError = $state('');
  let searchInput = $state('');
  let selectedEpisodePos = $state<number | null>(null);
  let actionBusy = $state('');
  let lastEpisodeTypeUpdateId = $state<number | null>(null);

  let confirmTitle = $state('');
  let confirmText = $state('');
  let confirmYesLabel = $state('Да');
  let confirmSkipLabel = $state('');
  let showConfirm = $state(false);
  let confirmCallback = $state<(() => void) | null>(null);
  let confirmSkipCallback = $state<(() => void) | null>(null);
  let confirmHideCancel = $state(false);

  let episodesListEl = $state<HTMLElement | null>(null);

  const micIconSvg = iconMic(18);
  const searchIconSvg = iconSearch(15);
  const downloadIconSvg = iconDownload(15);
  const downloadedIconSvg = iconCircleCheck(15);
  const checkIconSvg = iconCheck(14);
  const refreshIconSvg = iconRefreshCw(18);
  const backIconSvg = iconChevronLeft(20);
  const eyeIconSvg = iconEye(15);
  const closeIconSvg = iconX(16);
  const moreIconSvg = iconMoreHorizontal(16);
  let episodeMetaByNum = $state<Map<number, EpisodeMeta>>(new Map());
  let infoEpisode = $state<Episode | null>(null);

  $effect(() => {
    const id = releaseId;
    if (!Number.isFinite(id) || id <= 0) {
      episodeMetaByNum = new Map();
      return;
    }
    const warm = peekReleaseEpisodeMeta(id);
    if (warm) episodeMetaByNum = warm;
    let alive = true;
    void fetchReleaseEpisodeMeta(id).then((map) => {
      if (alive && releaseId === id) episodeMetaByNum = map;
    });
    return () => { alive = false; };
  });

  const EPISODE_PAGE_SIZE = 24;
  let reverseOrder = $state(false);
  let episodePage = $state(0);
  let episodesMenuAnchor = $state<HTMLElement | null>(null);
  let lastAutoPageKey = '';

  const selectedSource = $derived(sources.find((s) => s.id === selectedSourceId) ?? null);
  const orderedEpisodes = $derived(reverseOrder ? [...episodes].reverse() : episodes);
  const episodePages = $derived.by(() => {
    const pages: Array<{ index: number; label: string; startPos: number; endPos: number; items: Episode[] }> = [];
    for (let i = 0; i < orderedEpisodes.length; i += EPISODE_PAGE_SIZE) {
      const items = orderedEpisodes.slice(i, i + EPISODE_PAGE_SIZE);
      const first = items[0];
      const last = items[items.length - 1];
      const firstLabel = String(episodeDisplayNumber(first, episodes) ?? first.position);
      const lastLabel = String(episodeDisplayNumber(last, episodes) ?? last.position);
      pages.push({
        index: pages.length,
        label: firstLabel === lastLabel ? firstLabel : `${firstLabel}–${lastLabel}`,
        startPos: first.position,
        endPos: last.position,
        items,
      });
    }
    return pages;
  });

  const filteredEpisodes = $derived.by(() => {
    const q = searchInput.trim();
    if (!q) {
      if (orderedEpisodes.length <= EPISODE_PAGE_SIZE) return orderedEpisodes;
      const safePage = Math.min(episodePage, Math.max(0, episodePages.length - 1));
      return episodePages[safePage]?.items ?? orderedEpisodes;
    }
    const ql = q.toLowerCase();
    return orderedEpisodes.filter((ep) => {
      const display = episodeDisplayNumber(ep, episodes);
      const displayStr = display == null ? '' : String(display);
      return (
        (displayStr && displayStr.includes(q))
        || String(ep.position).includes(q)
        || ep.name?.toLowerCase().includes(ql)
        || episodeMetaMatchesQuery(episodeMetaByNum.get(ep.position), q)
      );
    });
  });

  function goToEpisodePage(nextPage: number) {
    const clamped = Math.min(Math.max(0, episodePages.length - 1), Math.max(0, nextPage));
    episodePage = clamped;
    const scroller = episodesListEl?.closest<HTMLElement>('[data-page-scroll]');
    if (scroller) scroller.scrollTo({ top: 0, behavior: uiScrollBehavior() });
  }
  /** TV: пульт и разметка «под 10 футов» (сетки, крупные плитки, без мелких кнопок). */
  const isTv = isTvMode();
  const canQueueDownloads = canDownloadTitles();
  const nativeDownloads = canQueueDownloads && downloadsAvailable();
  /** The modal asks for covers itself: it also opens from the home page. */
  const coversEnabled = true;
  $effect(() => {
    if (!coversEnabled || !Number.isFinite(releaseId) || releaseId <= 0) return;
    return watchReleaseMedia(releaseId);
  });
  /** Episode position → cover frame (anixmedia). */
  const episodeCovers = $derived(coversEnabled ? ($releaseMedia[releaseId]?.episodes ?? {}) : {});
  const hasCovers = $derived(Object.keys(episodeCovers).length > 0);
  /** The server is still grabbing frames for this release. */
  const coversBusy = $derived.by(() => {
    if (!coversEnabled) return false;
    const state = $releaseMedia[releaseId]?.state;
    return state === 'planning' || state === 'working';
  });
  /** Episodes the players don't have: a stub card instead of a frame. */
  const coversMissing = $derived(new Set(coversEnabled ? ($releaseMedia[releaseId]?.missing ?? []) : []));
  const coversReady = $derived(
    episodes.filter((ep) => episodeCovers[String(ep.position)] || coversMissing.has(ep.position)).length,
  );
  const coversWaiting = $derived(coversBusy && coversReady < episodes.length);

  const COVER_BLUR_KEY = 'anix:episodeCoverBlur';
  function readCoverBlur(): boolean {
    try { return localStorage.getItem(COVER_BLUR_KEY) !== '0'; } catch { return true; }
  }
  /** Unwatched frames stay blurred until this is turned off. One setting for every release. */
  let coverBlur = $state(readCoverBlur());
  function toggleCoverBlur() {
    coverBlur = !coverBlur;
    try { localStorage.setItem(COVER_BLUR_KEY, coverBlur ? '1' : '0'); } catch { /* ignore */ }
  }
  /** The big number is gone from the card, so a title without one keeps it here. */
  function episodeLabel(ep: Episode, num: number | string): string {
    const name = ep.name?.trim();
    if (!name) return `Серия ${num}`;
    return name.includes(String(num)) ? name : `${num}. ${name}`;
  }
  const watchedCount = $derived(episodes.filter(isEpisodeWatched).length);
  const remainingCount = $derived(Math.max(0, episodes.length - watchedCount));
  const lastWatchedEpisode = $derived.by(() => {
    let last: Episode | null = null;
    for (const ep of episodes) {
      if (isEpisodeWatched(ep) && (!last || ep.position > last.position)) last = ep;
    }
    return last;
  });
  /** Где пользователь остановился: позиция серии → таймкод, только незавершённые. */
  let watchProgress = $state<WatchProgress[]>([]);
  const progressByEpisode = $derived(
    new Map(watchProgress.filter(isResumable).map((p) => [p.episode_position, p])),
  );
  /** Последняя брошенная на середине серия, если дальше неё пользователь ещё не ушёл. */
  const resumeEpisode = $derived.by(() => {
    const latest = watchProgress[0];
    if (!latest || !isResumable(latest)) return null;
    if (!episodes.some((ep) => ep.position === latest.episode_position)) return null;
    const last = lastWatchedEpisode;
    return last && last.position > latest.episode_position ? null : latest;
  });

  function loadWatchProgress() {
    if (!Number.isFinite(releaseId) || releaseId <= 0) return;
    void fetchWatchProgress(releaseId).then((items) => {
      if (items) watchProgress = items;
    });
  }

  /** Серия, с которой продолжать: брошенная на середине, иначе следующая после последней отмеченной (или первая). */
  const nextEpisodePos = $derived.by(() => {
    if (episodes.length === 0) return null;
    if (resumeEpisode) return resumeEpisode.episode_position;
    const last = lastWatchedEpisode;
    if (!last) return episodes[0].position;
    const next = episodes
      .filter((ep) => ep.position > last.position)
      .sort((a, b) => a.position - b.position)[0];
    return (next ?? last).position;
  });
  const nextEpisode = $derived(episodes.find((ep) => ep.position === nextEpisodePos) ?? null);

  $effect(() => {
    const key = `${selectedSourceId ?? 0}:${episodes.length}:${reverseOrder ? 1 : 0}`;
    if (key === lastAutoPageKey) return;
    lastAutoPageKey = key;
    if (orderedEpisodes.length <= EPISODE_PAGE_SIZE) {
      episodePage = 0;
      return;
    }
    const targetPos = resumeEpisode?.position ?? nextEpisode?.position ?? episodes[0]?.position;
    const idx = targetPos == null ? 0 : orderedEpisodes.findIndex((ep) => ep.position === targetPos);
    episodePage = idx >= 0 ? Math.floor(idx / EPISODE_PAGE_SIZE) : 0;
  });
  const filteredDubbers = $derived.by(() => {
    const list =
      variantFilter === 'voice' ? dubbers.filter((d) => !isSubDubber(d))
      : variantFilter === 'sub' ? dubbers.filter(isSubDubber)
      : dubbers;
    return sortDubbersPinnedFirst(list);
  });

  function ensureHttps(url: string): string {
    if (!url || typeof url !== 'string') return url;
    return url.replace(/^http:\/\//i, 'https://');
  }

  function normalizeEpisodeCount(d: Record<string, unknown>): number | null {
    const raw = d.episode_count ?? d.episodeCount ?? d.episodes_count ?? d.episodesCount;
    if (typeof raw === 'number' && !Number.isNaN(raw)) return raw;
    if (typeof raw === 'string') {
      const n = parseInt(raw, 10);
      if (!Number.isNaN(n)) return n;
    }
    return null;
  }

  function formatNum(n: number): string {
    return n.toLocaleString('ru-RU');
  }

  function fmtViewsShort(n?: number): string {
    if (n == null || n === 0) return '0';
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.0', '')}M`;
    if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
    return String(n);
  }

  function isSubDubber(d: Dubber): boolean {
    return d.is_sub === true || d.isSub === true || /субтитр/i.test(d.name);
  }

  function epWord(n: number): string {
    return epWordRu(n);
  }

  /** Живой итог по загруженному списку (последний номер), иначе поле API. */
  const liveEpisodeTotal = $derived(episodeListDisplayTotal(episodes));
  const liveEpisodeTotalLabel = $derived(episodeListDisplayTotalLabel(episodes));

  function dubberEpisodeLabel(d: Dubber): string {
    if (selectedDubber?.id === d.id && liveEpisodeTotalLabel) return liveEpisodeTotalLabel;
    const count = normalizeEpisodeCount(d as Record<string, unknown>);
    return count != null ? `${count} ${epWord(count)}` : '';
  }

  let pinningId = $state<number | null>(null);

  async function togglePinDubber(d: Dubber, e?: Event) {
    e?.stopPropagation();
    e?.preventDefault();
    const api = window.anixApi?.type;
    if (d.is_external || !api?.pin || !api?.unpin || pinningId != null) return;
    const nextPinned = !d.pinned;
    pinningId = d.id;
    try {
      const res = nextPinned
        ? await api.pin(releaseId, d.id)
        : await api.unpin(releaseId, d.id);
      if (res && typeof res.code === 'number' && res.code !== 0) return;
      dubbers = sortDubbersPinnedFirst(
        dubbers.map((item) => (item.id === d.id ? { ...item, pinned: nextPinned } : item)),
      );
    } catch {
      /* ignore */
    } finally {
      pinningId = null;
    }
  }

  function openConfirm(opts: {
    title: string;
    text: string;
    yesLabel?: string;
    onYes: () => void;
    skipLabel?: string;
    onSkip?: () => void;
    hideCancel?: boolean;
  }) {
    confirmTitle = opts.title;
    confirmText = opts.text;
    confirmYesLabel = opts.yesLabel ?? 'Да';
    confirmCallback = opts.onYes;
    confirmSkipLabel = opts.skipLabel ?? '';
    confirmSkipCallback = opts.onSkip ?? null;
    confirmHideCancel = opts.hideCancel === true;
    showConfirm = true;
  }

  function roomAction(id: number) {
    if (!getCurrentRoomId()) return 'play';
    const settings = getFluoRoomSettings();
    const host = !!getLobbyMyPeerId() && getLobbyMyPeerId() === getLobbyHostPeerId();
    if (String(getLastPlayback()?.releaseId ?? '') === String(id)) {
      return !host && fluoPlaybackControlMode(settings) === 'host' ? 'locked' : 'play';
    }
    if (isFluoAnimeVoteEnabled(settings, getCurrentParticipants().length)) return 'vote';
    return !host && fluoAnimeSelectModeOf(settings) === 'host' ? 'locked' : 'play';
  }

  let permissionRevision = $state(0);
  const roomPermission = $derived.by(() => {
    void permissionRevision;
    return roomAction(releaseId);
  });
  onMount(() => {
    const refresh = () => { permissionRevision++; };
    const handleResize = () => { panelWidthPx = clampWatchPanelWidthPx(panelWidthPx); };
    const events = ['fluo:session', 'fluo:joined', 'lobby:barrierSync', 'lobby:syncResume'];
    for (const event of events) window.addEventListener(event, refresh);
    window.addEventListener('resize', handleResize);
    return () => {
      for (const event of events) window.removeEventListener(event, refresh);
      window.removeEventListener('resize', handleResize);
    };
  });

  let panelWidthPx = $state(getWatchPanelWidthPx());

  function isEpisodeWatched(ep: Episode): boolean {
    return ep.is_watched === true || ep.isWatched === true;
  }

  function setEpisodeWatchedLocal(position: number, watched: boolean) {
    episodeLists.clear();
    episodes = episodes.map((ep) => (
      ep.position === position ? { ...ep, is_watched: watched, isWatched: watched } : ep
    ));
  }

  function formatUpdateTimestamp(timestamp?: number): string {
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return 'дата неизвестна';
    const ms = timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp;
    return new Date(ms).toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function updateEpisodeLabel(update: EpisodeUpdate): string {
    return update.last_episode_update_name || '— серия';
  }

  function updateVariantLabel(update: EpisodeUpdate): string {
    return update.lastEpisodeTypeUpdateName || '—';
  }

  function updateSourceLabel(update: EpisodeUpdate): string {
    return update.last_episode_source_update_name || '—';
  }

  async function loadUpdatesPage(page: number, append = false) {
    if (page === 0) {
      updatesLoading = true;
      updatesError = '';
    } else {
      updatesLoadingMore = true;
    }

    try {
      const res = await window.anixApi?.release?.getEpisodeUpdates?.(releaseId, page);
      const content = res?.content ?? [];
      updates = append ? [...updates, ...content] : content;

      const currentPage = typeof res?.current_page === 'number' ? res.current_page : page;
      const totalPages = typeof res?.total_page_count === 'number' ? res.total_page_count : 0;
      updatesPage = currentPage;
      updatesHasMore = totalPages > 0 && currentPage + 1 < totalPages;
      updatesLoaded = true;

      if (!append && updates.length === 0) updatesError = 'Статистика добавлений пустая';
    } catch {
      if (!append) updatesError = 'Не удалось загрузить статистику';
    } finally {
      updatesLoading = false;
      updatesLoadingMore = false;
    }
  }

  async function openUpdatesView(force = false) {
    modalView = 'updates';
    if (updatesLoaded && !force) return;
    updates = [];
    updatesPage = 0;
    updatesHasMore = false;
    await loadUpdatesPage(0, false);
  }

  function loadMoreUpdates() {
    if (!updatesHasMore || updatesLoadingMore || updatesLoading) return;
    loadUpdatesPage(updatesPage + 1, true);
  }

  function focusTvModalContent() {
    // TV focus helper removed with TV UI
  }

  // ── Телефон: «Выберите вариант» → «Выберите серию» → «Выберите плеер» ──────────────────────────
  const isMobile = isMobileMode();
  const compactControls = new MediaQuery('(max-width: 760px)');
  const showPlayerChoice = canChoosePlayer();
  function playerKindLabel(k: MobilePlayerKind): string {
    return k === 'web' ? 'Веб-плеер' : k === 'external' ? 'Сторонний' : 'Встроенный';
  }
  let stopDlWatch: (() => void) | null = null;
  let chooserEp = $state<number | null>(null);
  /** ПК: серия, ожидающая выбора плеера в диалоге. */
  let desktopChooserEp = $state<number | null>(null);
  /** ПК: серия ждёт выбора размера плейлиста для VLC/mpv. */
  let externalRangeEp = $state<number | null>(null);
  let externalProgress = $state<{ done: number; total: number } | null>(null);
  let externalAbort: AbortController | null = null;
  /** Выбранный сторонний плеер для текущего запуска (vlc / mpv). */
  let pendingExternalPlayerId = $state<ExternalPlayerId | null>(null);
  /** Окно «Выберите плеер» открыто только для смены плеера по умолчанию (без запуска серии). */
  let chooserSettings = $state(false);
  /** ПК: окно «Выберите плеер» открыто вручную (без запуска серии). */
  let desktopChooserSettings = $state(false);
  let playerLabel = $state(playerKindLabel(getMobilePlayerPrefs().kind));
  function cancelExternalPlaylistPrep() {
    externalAbort?.abort();
    externalAbort = null;
    externalProgress = null;
    externalRangeEp = null;
  }

  function watchLaunchParams(epPosition: number) {
    return {
      releaseId,
      sourceId: selectedSource!.id,
      currentTime: !getCurrentRoomId() ? progressByEpisode.get(epPosition)?.position_sec : undefined,
      ep: epPosition,
      title: releaseTitle,
      sourceName: selectedSource!.name,
      dubberId: selectedDubber?.id,
      dubberName: selectedDubber?.name,
    };
  }

  async function runExternalWithWindow(epPosition: number, playlistWindow: ExternalPlaylistWindow) {
    if (!selectedSource) return;
    cancelExternalPlaylistPrep();
    const ac = new AbortController();
    externalAbort = ac;
    externalProgress = { done: 0, total: 0 };
    const playerId = pendingExternalPlayerId || getPreferredExternalPlayerId() || undefined;
    try {
      const r = await launchWithKind('external', watchLaunchParams(epPosition), {
        playlistWindow,
        signal: ac.signal,
        playerId,
        onProgress: (p) => {
          if (externalAbort === ac) externalProgress = { done: p.done, total: p.total };
        },
        episodeMeta: episodes.map((ep) => ({
          position: Number(ep.position),
          name: typeof ep.name === 'string' ? ep.name : '',
          url: typeof ep.url === 'string' ? ep.url : '',
        })),
      });
      if (r.cancelled) return;
      if (r.started) {
        void markEpisodeWatched(epPosition);
        close();
      } else if (r.message) {
        showToast(r.message);
      }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      showToast(e instanceof Error ? e.message : 'Не удалось запустить плеер');
    } finally {
      if (externalAbort === ac) {
        externalAbort = null;
        externalProgress = null;
      }
    }
  }

  async function startWithKind(kind: MobilePlayerKind, epPosition: number) {
    if (!selectedSource) return;
    // На телефоне сторонний плеер выбирается системным окном со всеми приложениями устройства
    try {
      const r = await launchWithKind(kind, watchLaunchParams(epPosition));
      if (r.started) {
        void markEpisodeWatched(epPosition);
        close();
      } else if (r.message) {
        showToast(r.message);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось запустить плеер');
    }
  }

  function startMobileEpisode(epPosition: number) {
    const prefs = getMobilePlayerPrefs();
    if (prefs.ask) chooserEp = epPosition;
    else void startWithKind(prefs.kind, epPosition);
  }

  /** ПК: запуск серии выбранным плеером (web / builtin / external). */
  async function startDesktopEpisode(kind: MobilePlayerKind, epPosition: number, playerId?: ExternalPlayerId) {
    if (!selectedSource) return;
    if (kind === 'external') {
      pendingExternalPlayerId = playerId || getPreferredExternalPlayerId();
      if (needsExternalPlaylistRange(episodes.length) && await externalPlayerUsesPlaylist(pendingExternalPlayerId)) {
        externalRangeEp = epPosition;
        return;
      }
      await runExternalWithWindow(epPosition, 'all');
      return;
    }
    pendingExternalPlayerId = null;
    try {
      const r = await launchWithKind(kind, watchLaunchParams(epPosition));
      if (r.started) {
        void markEpisodeWatched(epPosition);
        close();
      } else if (r.message) {
        showToast(r.message);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось запустить плеер');
    }
  }

  function onDesktopChooserDone(kind: MobilePlayerKind, remember: boolean, playerId?: ExternalPlayerId) {
    const ep = desktopChooserEp;
    const settingsMode = desktopChooserSettings;
    desktopChooserEp = null;
    desktopChooserSettings = false;
    playerLabel = playerKindLabel(kind);
    if (settingsMode) {
      // Ручной выбор из настроек плеера: способ сохраняем всегда, «спрашивать» — по тумблеру.
      setMobilePlayerPrefs({ kind, ask: !remember });
      if (kind === 'external' && playerId) setPreferredExternalPlayerId(playerId);
    } else if (remember) {
      setMobilePlayerPrefs({ kind, ask: false });
      if (kind === 'external' && playerId) setPreferredExternalPlayerId(playerId);
    }
    if (ep != null) void startDesktopEpisode(kind, ep, playerId);
  }

  function onExternalRangeChosen(window: ExternalPlaylistWindow) {
    const ep = externalRangeEp;
    externalRangeEp = null;
    if (ep != null) void runExternalWithWindow(ep, window);
  }

  function onChooserDone(kind: MobilePlayerKind, ask: boolean) {
    const ep = chooserEp;
    chooserEp = null;
    setMobilePlayerPrefs({ kind, ask });
    chooserSettings = false;
    playerLabel = playerKindLabel(kind);
    if (ep != null) void startWithKind(kind, ep);
  }

  /** Редкие действия с сериями в меню. */
  let episodesMenuOpen = $state(false);
  const episodesMenuItems = $derived.by((): UiPopupMenuItem[] => {
    const items: UiPopupMenuItem[] = [
      {
        id: 'sort',
        label: reverseOrder ? 'Сначала первые серии' : 'Сначала новые серии',
        icon: iconArrowUpDown(18),
      },
    ];
    if (showPlayerChoice) {
      items.push({ id: 'player', label: 'Плеер', icon: iconPlay(20), valueText: playerLabel });
    }
    if (canQueueDownloads) {
      items.push({ id: 'desktop-download', label: 'Скачать', icon: downloadIconSvg, disabled: !selectedSource || !episodes.length });
    }
    if (hasCovers || coversWaiting) {
      items.push({ id: 'blur', label: 'Скрывать кадры серий', icon: iconEyeOff(20), type: 'toggle', checked: coverBlur });
    }
    items.push(
      { id: 'mark', label: 'Отметить все', icon: checkIconSvg, dividerBefore: true, disabled: actionBusy !== '' || remainingCount === 0 },
      { id: 'unmark', label: 'Снять отметки', icon: closeIconSvg, disabled: actionBusy !== '' || watchedCount === 0 },
    );
    return items;
  });

  function onEpisodesMenu(id: string) {
    episodesMenuOpen = false;
    episodesMenuAnchor = null;
    if (id === 'sort') {
      reverseOrder = !reverseOrder;
      episodePage = 0;
    } else if (id === 'player') {
      if (isMobile) chooserSettings = true;
      else desktopChooserSettings = true;
    } else if (id === 'blur') toggleCoverBlur();
    else if (id === 'mark') confirmSetAllWatched(true);
    else if (id === 'unmark') confirmSetAllWatched(false);
    else if (id === 'desktop-download' && canQueueDownloads) desktopDlOpen = true;
  }

  function backFromNestedView() {
    if (modalView === 'variants') { close(); return; }
    if (modalView === 'episodes') {
      episodeRequest++;
      modalView = 'sources';
      episodesLoading = false;
      episodesError = '';
      focusTvModalContent();
      return;
    }
    if (modalView === 'sources' || modalView === 'updates') {
      episodeRequest++;
      sourceListRequest++;
      sourceCheckGeneration++;
      modalView = 'variants';
      focusTvModalContent();
    }
  }

  function sourceReady(status?: SourceAvailability): boolean {
    return status === 'available' || status === 'proxy';
  }

  function retrySourceChecks() {
    if (!selectedDubber) return;
    const pending = sources.filter(({ id }) => !sourceReady(sourceAvailability[id]));
    const generation = ++sourceCheckGeneration;
    for (const { id } of pending) sourceAvailability[id] = 'checking';
    createSourceQueue(selectedDubber.id, generation, undefined, true)(pending);
  }

  function loadEpisodeList(id: number, dubberId: number, sourceId: number, refresh = false): Promise<Episode[]> {
    const key = `${id}:${dubberId}:${sourceId}`;
    const hit = episodeLists.get(key);
    if (!refresh && hit && hit.expires > Date.now()) return hit.task;
    if (episodeLists.size >= 16) episodeLists.delete(episodeLists.keys().next().value!);
    const task = Promise.resolve().then(async () => {
      const result = await window.anixApi?.release?.getEpisodes(id, dubberId, sourceId);
      const rows = result?.episodes ?? [];
      if (rows.length === 0 && episodeLists.get(key)?.task === task) episodeLists.delete(key);
      return rows;
    }).catch((error) => {
      if (episodeLists.get(key)?.task === task) episodeLists.delete(key);
      throw error;
    });
    episodeLists.set(key, { task, expires: Date.now() + 60_000 });
    return task;
  }

  function scrollToEpisode(position: number) {
    if (!episodesListEl) return;
    const target = episodesListEl.querySelector<HTMLElement>(`.watch-modal__episode-card[data-position="${position}"]`);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: uiScrollBehavior() });
    target.classList.add('watch-modal__episode-card--highlight');
    window.setTimeout(() => target.classList.remove('watch-modal__episode-card--highlight'), 1200);
  }

  function handleSearchEpisode() {
    const num = Number(searchInput.trim());
    if (Number.isFinite(num) && num > 0) scrollToEpisode(num);
  }

  // Read only completed providers while the full lookup continues in the bridge.
  function previewWhileLoading(load: () => Promise<void>, active: () => boolean) {
    let loading = false;
    const timers = [350, 1200, 3000].map((delay) => window.setTimeout(() => {
      if (!active() || loading) return;
      loading = true;
      void load().catch(() => {}).finally(() => { loading = false; });
    }, delay));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }

  function createSourceQueue(dubberId: number, generation: number, preferredEpisode?: number, refresh = false) {
    const api = window.anixApi?.release;
    const id = releaseId;
    const isCurrent = () => generation === sourceCheckGeneration && (modalView === 'sources' || modalView === 'episodes')
      && selectedDubber?.id === dubberId && releaseId === id;
    const queue: Source[] = [];
    let running = 0;
    function enqueue(rows: Source[]) {
      queue.push(...rows);
      while (running < 5 && queue.length && isCurrent()) {
        running++;
        void check(queue.shift()!).finally(() => { running--; enqueue([]); });
      }
    }
    async function check(source: Source) {
      if (!api) return;
      const key = `${id}:${dubberId}:${source.id}:${preferredEpisode ?? 'first'}`;
      const hit = verifiedSources.get(key);
      if (!refresh && hit && hit.expires > Date.now()) {
        sourceAvailability[source.id] = hit.status;
        return;
      }
      let status: SourceAvailability = 'unknown';
      try {
        const list = await loadEpisodeList(id, dubberId, source.id, refresh);
        const candidates = list.filter((ep) => Number.isFinite(ep.position)
          && (ep.url || isCustomSourceId(source.id)));
        const first = candidates.find((ep) => ep.position === preferredEpisode) ?? candidates[0];
        const second = candidates.find((ep) => ep.position !== first?.position);
        status = 'unavailable';
        const recordQuality = (height: number) => {
          if (!height || !isCurrent()) return;
          const key = `${id}:${dubberId}`;
          const known = checkedQualities[key] ?? {};
          if (height > (known[source.id] ?? 0)) checkedQualities[key] = { ...known, [source.id]: height };
        };
        for (const candidate of [first, second]) {
          if (!candidate || !isCurrent()) break;
          let sample: SourceAvailability = 'unknown';
          try {
            const result = await api.getEpisode(id, source.id, candidate.position);
            if (!isCurrent()) break;
            if (result?.episode) {
              recordQuality(Math.max(qualityHeight(result.episode.currentQuality),
                ...Object.keys(result.episode.qualityMap ?? {}).map(qualityHeight)));
            }
            const checkedEpisode = result?.episode ?? candidate;
            const isAlloha = source.name.trim().toLowerCase().startsWith('alloha');
            sample = await checkEpisodeAvailability(isAlloha
              ? { ...checkedEpisode, requireMediaBytes: true }
              : checkedEpisode, refresh, recordQuality);
          } catch { /* try the second sample */ }
          if (sample === 'available' || sample === 'proxy') {
            status = sample;
            break;
          }
          if (sample === 'rateLimited') {
            status = sample;
            break;
          }
          if (sample === 'manifest' || status === 'unavailable') status = sample;
        }
      } catch { /* keep the source selectable */ }
      if (isCurrent()) {
        if (sourceReady(status)) verifiedSources.set(key, { status, expires: Date.now() + 10 * 60_000 });
        const firstReady = sourceReady(status) && !Object.values(sourceAvailability).some(sourceReady);
        sourceAvailability[source.id] = status;
        if (firstReady && modalView === 'sources') focusTvModalContent();
      }
    }
    return enqueue;
  }

  let publishSources: ((rows: Source[]) => Promise<void>) | undefined;
  async function openDubber(dubber: Dubber, preferredSourceId?: number, focusEpisode?: number) {
    const initialEpisodeRequest = ++episodeRequest;
    const request = ++sourceListRequest;
    ++sourceCheckGeneration;
    sourceAvailability = {};
    modalView = 'sources';
    selectedDubber = dubber;
    selectedSourceId = null;
    selectedEpisodePos = null;
    episodes = [];
    searchInput = '';
    episodesError = '';

    const id = releaseId;
    const preloaded = peekDubberSourcesCache(id, dubber.id) as Source[];
    sources = preloaded.length ? [...preloaded] : [];
    episodesLoading = preloaded.length === 0;

    const api = window.anixApi;
    if (!api) {
      episodesLoading = false;
      episodesError = 'API недоступно';
      return;
    }

    const isCurrent = () => request === sourceListRequest && id === releaseId
      && (modalView === 'sources' || modalView === 'episodes');
    let complete = false;
    let enqueue = createSourceQueue(dubber.id, sourceCheckGeneration, focusEpisode);
    let queueGeneration = sourceCheckGeneration;
    const showSources = async (rows: Source[]) => {
      if (!isCurrent() || rows.length === 0) return;
      const alreadyShown = new Set(sources.map(({ id }) => id));
      const added = rows.filter(({ id }) => !alreadyShown.has(id));
      const merged = new Map(sources.map((source) => [source.id, source]));
      for (const source of rows) merged.set(source.id, source);
      sources = [...merged.values()];
      for (const { id } of added) sourceAvailability[id] = 'checking';
      if (modalView === 'sources') episodesLoading = false;
      if (queueGeneration !== sourceCheckGeneration) {
        queueGeneration = sourceCheckGeneration;
        enqueue = createSourceQueue(dubber.id, queueGeneration, focusEpisode);
      }
      // Run availability checks strictly AFTER the source cards have rendered.
      if (added.length) queueMicrotask(() => { if (isCurrent()) enqueue(added); });
      const preferred = rows.find((source) => source.id === preferredSourceId);
      if (preferred && modalView === 'sources' && episodeRequest === initialEpisodeRequest) {
        preferredSourceId = undefined;
        await selectSource(preferred, false, focusEpisode);
        return;
      }
      if (!alreadyShown.size && modalView === 'sources') {
        await tick();
        if (isCurrent()) focusTvModalContent();
      }
    };

    publishSources = showSources;

    // If sources were already preloaded from backend sources_map, paint them immediately (0ms)
    // and kick off background availability checks right after display.
    if (preloaded.length > 0) {
      for (const s of preloaded) sourceAvailability[s.id] = 'checking';
      queueMicrotask(() => { if (isCurrent()) enqueue(preloaded); });
      const preferred = preloaded.find((source) => source.id === preferredSourceId);
      if (preferred && modalView === 'sources' && episodeRequest === initialEpisodeRequest) {
        preferredSourceId = undefined;
        await selectSource(preferred, false, focusEpisode);
        return;
      }
      return;
    }

    const full = listPlayableDubberSources(id, dubber.id);
    const stopPreview = previewWhileLoading(async () => {
      const rows = await listPlayableDubberSources(id, dubber.id, api.release, 'preview');
      if (!complete) await showSources(rows);
    }, () => isCurrent() && !complete);
    if (dubber.id < 1_000_000_000) {
      void listPlayableDubberSources(id, dubber.id, api.release, true)
        .then((rows) => !complete ? showSources(rows) : undefined).catch(() => {});
    }
    try {
      const rows = await full;
      complete = true;
      await showSources(rows);
      if (!isCurrent() || modalView !== 'sources' || sources.length) return;
      episodesLoading = false;
      episodesError = NO_EPISODE_PICK_OTHER_DUB;
    } catch {
      complete = true;
      if (!isCurrent() || modalView !== 'sources' || sources.length) return;
      episodesLoading = false;
      episodesError = 'Ошибка загрузки источников';
    } finally {
      stopPreview();
    }
  }

  /** true, если у источника есть серии. focusEpisode — серия по таймкоду, а не последняя с галочкой. */
  async function selectSource(source: Source, resetSearch = true, focusEpisode?: number): Promise<boolean> {
    if (!selectedDubber) return false;
    const request = ++episodeRequest;
    const dubberId = selectedDubber.id;
    modalView = 'episodes';
    selectedSourceId = source.id;
    selectedEpisodePos = null;
    if (resetSearch) searchInput = '';
    episodesLoading = true;
    episodesError = '';
    episodes = [];

    try {
      const rows = await loadEpisodeList(releaseId, dubberId, source.id);
      if (request !== episodeRequest || modalView !== 'episodes') return false;
      episodes = rows.filter((ep) => !!ep?.url || (isCustomSourceId(source.id) && Number.isFinite(ep?.position)));
      episodesLoading = false;
      if (episodes.length === 0) {
        episodesError = NO_EPISODE_PICK_OTHER_DUB;
        return false;
      }
      const focus = focusEpisode != null && episodes.some((ep) => ep.position === focusEpisode)
        ? focusEpisode
        : null;
      if (focus != null) selectedEpisodePos = focus;
      await tick();
      focusTvModalContent();
      const scrollPos = focus ?? lastWatchedEpisode?.position;
      if (scrollPos != null) window.setTimeout(() => scrollToEpisode(scrollPos), 80);
      return true;
    } catch {
      if (request !== episodeRequest || modalView !== 'episodes') return false;
      episodesLoading = false;
      episodesError = 'Ошибка загрузки серий';
      return false;
    }
  }

  function handleEpisodePlay(epPosition: number) {
    if (!selectedSource) return;
    selectedEpisodePos = epPosition;
    const row = episodes.find((entry) => entry.position === epPosition);
    const params = {
      ...mediaIdentity(selectedSource.id, selectedSource.name),
      episodeNumber: row ? episodeDisplayNumber(row, episodes) ?? undefined : undefined,
      dubberName: selectedDubber?.name,
      releaseId: String(releaseId),
      sourceId: String(selectedSource.id),
      ep: String(epPosition),
      title: releaseTitle,
      sourceName: selectedSource.name,
      ...(selectedDubber ? { dubberId: String(selectedDubber.id) } : {}),
    };

    const doOpenPlayer = () => {
      if (isMobile) { startMobileEpisode(epPosition); return; }
      // На TV — только встроенный плеер: выбор VLC/веб-плеера с пульта не нужен.
      if (isTv) { void startDesktopEpisode('builtin', epPosition); return; }
      const prefs = getMobilePlayerPrefs();
      if (prefs.ask) desktopChooserEp = epPosition;
      else void startDesktopEpisode(prefs.kind, epPosition);
    };

    const action = roomAction(releaseId);
    if (action === 'locked') return;
    if (action === 'vote') {
      openConfirm({
        title: `Предложить «${releaseTitle}»?`,
        text: 'Все участники увидят предложение сменить аниме. Продолжить?',
        yesLabel: 'Предложить',
        onYes: () => {
          if (roomAction(releaseId) !== 'vote') return;
          proposeAnimeChange(params);
          const waiting = { type: 'waiting' as const, newPlayback: { title: releaseTitle, ep: params.ep } };
          window.electron?.sendProposalToPlayer?.(waiting);
          if (!window.electron) {
            window.dispatchEvent(new CustomEvent('lobby:proposal', { detail: waiting }));
          }
          close();
        },
      });
      return;
    }
    if (getCurrentRoomId()) {
      // A third-party iframe or an external application cannot follow the room clock.
      void selectLobbyMedia({ ...params, paused: false, currentTime: 0 })
        .catch((err) => showToast(err instanceof Error ? err.message : 'Не удалось переключить серию'));
      close();
      return;
    }
    doOpenPlayer();
  }

  async function markEpisodeWatched(position: number) {
    if (!selectedSource) return;
    const prev = episodes.find((ep) => ep.position === position);
    if (!prev || isEpisodeWatched(prev)) return;
    setEpisodeWatchedLocal(position, true);
    try {
      const targetSourceId = await resolveOfficialHistorySourceId(releaseId, selectedSource.id, {
        dubberName: selectedDubber?.name,
        ep: position,
      });
      if (targetSourceId == null) return;
      await window.anixApi?.history?.markWatched?.(releaseId, targetSourceId, position);
    } catch {
      setEpisodeWatchedLocal(position, false);
    }
  }

  async function toggleEpisodeWatched(ep: Episode, event?: Event) {
    event?.stopPropagation();
    if (!selectedSource || actionBusy) return;
    const next = !isEpisodeWatched(ep);
    const key = `ep-${ep.position}`;
    actionBusy = key;
    setEpisodeWatchedLocal(ep.position, next);
    try {
      const targetSourceId = await resolveOfficialHistorySourceId(releaseId, selectedSource.id, {
        dubberName: selectedDubber?.name,
        ep: ep.position,
      });
      if (targetSourceId == null) return;
      if (next) await window.anixApi?.history?.markWatched?.(releaseId, targetSourceId, ep.position);
      else await window.anixApi?.history?.unmarkWatched?.(releaseId, targetSourceId, ep.position);
    } catch {
      setEpisodeWatchedLocal(ep.position, !next);
    } finally {
      actionBusy = '';
    }
  }

  async function setAllWatched(watched: boolean) {
    if (!selectedSource || episodes.length === 0 || actionBusy) return;
    episodeLists.clear();
    const previous = episodes;
    actionBusy = watched ? 'mark-all' : 'unmark-all';
    episodes = episodes.map((ep) => ({ ...ep, is_watched: watched, isWatched: watched }));

    try {
      const maxEp = previous.reduce((max, ep) => Math.max(max, Number(ep.position) || 0), 0);
      const targetSourceId = await resolveOfficialHistorySourceId(releaseId, selectedSource.id, {
        dubberName: selectedDubber?.name,
        ep: maxEp,
      });
      if (targetSourceId == null) return;
      const apiCall = watched ? window.anixApi?.history?.markWatched : window.anixApi?.history?.unmarkWatched;
      for (const ep of previous) {
        await apiCall?.(releaseId, targetSourceId, ep.position);
      }
    } catch {
      episodes = previous;
    } finally {
      actionBusy = '';
    }
  }

  /** TV: массовые отметки только через подтверждение — с пульта легко промахнуться. */
  function confirmSetAllWatched(watched: boolean) {
    openConfirm({
      title: watched ? 'Отметить все серии?' : 'Снять все отметки?',
      text: watched
        ? `Все ${episodes.length} ${epWord(episodes.length)} будут отмечены просмотренными.`
        : `Отметки просмотра будут сняты с ${watchedCount} ${epWord(watchedCount)}.`,
      yesLabel: watched ? 'Отметить' : 'Снять',
      onYes: () => { void setAllWatched(watched); },
    });
  }

  // ── Телефон: нативные загрузки (Media3) ────────────────────────────────────────────────────
  /** Одна серия или диапазон — через общий выбор качества на ПК и телефоне. */
  let downloadPosition = $state<number | undefined>();
  let desktopDlOpen = $state(false);

  let nativeFiles = $state<Record<string, DownloadItem>>({});
  async function refreshNativeFiles() {
    const list = await listDownloads();
    const files: Record<string, DownloadItem> = {};
    for (const file of list) {
      const m = file.meta;
      if (!m || m.releaseId !== releaseId) continue;
      const key = episodeKey(releaseId, m.sourceId, m.dubberId, m.episodePosition);
      if (files[key]?.state !== 'completed') files[key] = file;
    }
    nativeFiles = files;
  }
  async function downloadEpisode(ep: Episode, file: DownloadItem | undefined, event: MouseEvent) {
    event.stopPropagation();
    if (!nativeDownloads || !selectedSource || !selectedDubber) return;
    try {
      if (file?.state === 'completed') {
        await playOffline(releaseTitle, [{ downloadId: file.id, id: String(ep.position), name: ep.name }], file.id);
        return;
      }
      downloadPosition = ep.position;
      desktopDlOpen = true;
    } catch { showToast('Не удалось открыть скачанную серию', 'err'); }
  }

  function handleConfirmYes() {
    showConfirm = false;
    confirmCallback?.();
    confirmCallback = null;
    confirmSkipCallback = null;
  }

  function handleConfirmNo() {
    showConfirm = false;
    confirmCallback = null;
    confirmSkipCallback = null;
  }

  function handleConfirmSkip() {
    showConfirm = false;
    confirmSkipCallback?.();
    confirmCallback = null;
    confirmSkipCallback = null;
  }

  function close() {
    if (!drawer) document.body.style.overflow = '';
    onClose();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.defaultPrevented) return;
    if (modalView === 'episodes' && !searchInput.trim() && episodePages.length > 1) {
      const target = e.target as HTMLElement | null;
      const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (!inField) {
        if (e.key === 'PageDown' || e.key === 'ChannelDown' || e.key === ']') {
          e.preventDefault();
          goToEpisodePage(episodePage + 1);
          return;
        }
        if (e.key === 'PageUp' || e.key === 'ChannelUp' || e.key === '[') {
          e.preventDefault();
          goToEpisodePage(episodePage - 1);
          return;
        }
      }
    }
    if (e.key !== 'Escape') return;
    // Let the player chooser or a nested menu consume the first Escape.
    if (document.querySelector('dialog[open], .ui-popup-menu, .ui-menu-sheet__panel, .ui-select__panel')) return;
    if (drawer) e.preventDefault();
    close();
  }

  onMount(() => {
    loadWatchProgress();
    if (nativeDownloads) {
      const update = () => { void refreshNativeFiles().catch(() => {}); };
      let disposed = false;
      stopDlWatch = () => { disposed = true; };
      void onDownloadEvent(update).then(stop => { if (disposed) stop(); else stopDlWatch = stop; }).catch(() => {});
      update();
    }
    if (!drawer) document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeydown);
    focusTvModalContent();

    const cached = getWatchModalState(releaseId);
    const target = takeWatchModalTarget();

    const api = window.anixApi;
    if (!Number.isFinite(releaseId) || releaseId <= 0 || !api?.release?.getDubbers) {
      sourcesLoading = false;
      sourcesError = !Number.isFinite(releaseId) || releaseId <= 0 ? 'Неверный релиз' : 'API недоступно';
    } else {
      void api.release.info?.(releaseId).then((infoRes: { release?: unknown }) => {
        lastEpisodeTypeUpdateId = readLastEpisodeTypeUpdateId(infoRes?.release ?? infoRes);
      }).catch(() => {});

      const id = releaseId;
      const initialRequest = episodeRequest;
      let active = true;
      let complete = false;
      let restorePending = true;
      if (cached) variantFilter = cached.variantFilter;

      const showDubbers = async (rows: Dubber[], sourcesMap?: Record<string, Source[]>) => {
        if (!active || id !== releaseId) return;
        const types = rows.filter((d) => !isDubberBlacklisted(String(d.name ?? '')));
        if (!types.length) return;
        if (sourcesMap && typeof sourcesMap === 'object') {
          primeDubberSourcesCache(id, sourcesMap as unknown as Record<string, Array<Record<string, unknown>>>);
          for (const [rawDubId, srcRows] of Object.entries(sourcesMap)) {
            const dubberId = Number(rawDubId);
            if (!Number.isFinite(dubberId) || !Array.isArray(srcRows) || srcRows.length === 0) continue;
            sourceCounts[dubberId] = countSources(srcRows);
            catalogQualities[dubberId] = Math.max(
              0,
              ...srcRows.map((source) => Math.max(qualityHeight(source.max_quality), qualityHeight(source.quality))),
            );
            countsComplete.add(dubberId);
          }
        }
        if (selectedDubber && modalView === 'sources' && sourcesMap?.[selectedDubber.id]?.length) {
          void publishSources?.(peekDubberSourcesCache(id, selectedDubber.id) as Source[]);
        }
        const firstPaint = dubbers.length === 0;
        const pinned = new Map(dubbers.map((d) => [d.id, d.pinned]));
        dubbers = sortDubbersPinnedFirst(types.map((d) => pinned.has(d.id) ? { ...d, pinned: pinned.get(d.id) } : d));
        sourcesLoading = false;
        if (firstPaint) {
          await tick();
          if (active && modalView === 'variants') focusTvModalContent();
        }
        if (!active || !restorePending || episodeRequest !== initialRequest || modalView !== 'variants') return;
        const targetDubber = target && types.find((d) => d.id === target.dubberId);
        if (targetDubber && target) {
          restorePending = false;
          await openDubber(targetDubber, target.sourceId, target.episode);
          return;
        }
        if (target && !complete) return;
        if (cached?.modalView === 'updates') {
          restorePending = false;
          void openUpdatesView();
          return;
        }
        if (!cached || (cached.modalView !== 'sources' && cached.modalView !== 'episodes')) return;
        const dubber = types.find((d) => d.id === cached.selectedDubberId);
        if (!dubber) return;
        restorePending = false;
        await openDubber(dubber, cached.modalView === 'episodes' ? cached.selectedSourceId ?? undefined : undefined);
        if (active && selectedSourceId != null && selectedSourceId === cached.selectedSourceId && selectedDubber?.id === dubber.id) {
          searchInput = cached.searchInput;
          selectedEpisodePos = cached.selectedEpisodePos;
        }
      };

      let previewShown = false;
      const preview = async () => {
        const res = await api.release.getDubbers(id, 'preview');
        if (complete || !active || !res?.types?.length || (previewShown && res.types.length <= dubbers.length)) return;
        previewShown = true;
        await showDubbers(res.types, res.sources_map);
      };
      const stopPreview = previewWhileLoading(preview, () => active && !complete);
      // A warm RAM snapshot needs no competing official request.
      const official = preview().catch(() => {}).then(async () => {
        if (!active || complete || previewShown) return;
        const res = await api.release.getDubbers(id, true);
        if (!complete && !previewShown && res?.types?.length) await showDubbers(res.types);
      }).catch(() => {});
      void api.release.getDubbers(id).then(async (res) => {
        if (!active || id !== releaseId) return;
        complete = !res?.partial;
        await showDubbers(res?.types ?? [], res?.sources_map);
        if (!active || id !== releaseId) return;
        fullDubbersLoaded = !res?.partial;
        sourcesLoading = false;
        if (dubbers.length === 0) sourcesError = 'Нет озвучек';
        if (res?.partial) {
          const full = await api.release.getDubbers(id, 'wait');
          if (!active || id !== releaseId) return;
          complete = true;
          if (full?.types?.length) await showDubbers(full.types, full.sources_map);
          fullDubbersLoaded = true;
        }
      }).catch(async () => {
        await official;
        if (!active || id !== releaseId) return;
        fullDubbersLoaded = true;
        sourcesLoading = false;
        if (dubbers.length === 0) sourcesError = 'Ошибка загрузки';
      }).finally(stopPreview);
      return () => { active = false; stopPreview(); };
    }
  });

  onDestroy(() => {
    episodeRequest++;
    sourceListRequest++;
    sourceCheckGeneration++;
    // отписка от загрузок выполняется ниже вместе с остальной очисткой
    stopDlWatch?.();
    cancelExternalPlaylistPrep();
    saveWatchModalState({
      releaseId,
      modalView,
      variantFilter,
      selectedDubberId: selectedDubber?.id ?? null,
      selectedSourceId,
      searchInput,
      selectedEpisodePos,
    });
    if (!drawer) document.body.style.overflow = '';
    document.removeEventListener('keydown', handleKeydown);
  });

</script>

{#snippet watchSurface()}
  <div class="watch-modal__surface">
    <div class="watch-modal__head">
      {#if modalView !== 'variants' || isMobile}
        <button type="button" class="watch-modal__head-back" aria-label="Назад" onclick={backFromNestedView}>
          {@html backIconSvg}
        </button>
      {/if}
      <div class="watch-modal__head-text">
        <h2 class="watch-modal__title">
          {#if modalView === 'updates'}
            Статистика добавления
          {:else if modalView === 'sources'}
            Выберите источник
          {:else if modalView === 'episodes' && selectedDubber}
            {selectedDubber.name}
          {:else}
            Смотреть
          {/if}
        </h2>
        {#if modalView === 'variants'}
          <p class="watch-modal__subtitle">
            {releaseTitle}
          </p>
        {:else if modalView === 'sources' && selectedDubber}
          <p class="watch-modal__subtitle">{selectedDubber.name}</p>
        {:else if modalView === 'episodes' && selectedDubber}
          {@const viewCountRaw = selectedDubber.view_count ?? selectedDubber.viewCount ?? 0}
          {@const viewCount = typeof viewCountRaw === 'number' ? viewCountRaw : parseInt(String(viewCountRaw), 10) || 0}
          <p class="watch-modal__subtitle">
            {#if selectedSource}{sourcePlayerLabel(selectedSource.name, selectedDubber.name)} · {/if}{#if !selectedDubber.is_external}{formatNum(viewCount)} просмотров · {/if}{isSubDubber(selectedDubber) ? 'субтитры' : 'озвучка'} · {liveEpisodeTotalLabel || dubberEpisodeLabel(selectedDubber)}
          </p>
        {/if}
      </div>
      <div class="watch-modal__head-actions">
        {#if modalView === 'variants'}
          <button type="button" class="watch-modal__head-icon" aria-label="Статистика добавления" title="Статистика добавления" onclick={() => openUpdatesView()}>
            {@html refreshIconSvg}
          </button>
        {:else if modalView === 'sources' && sources.some(({ id }) => !sourceReady(sourceAvailability[id]))}
          <button type="button" class="watch-modal__head-icon"
            aria-label="Проверить источники заново" title="Проверить источники заново"
            disabled={sources.some(({ id }) => sourceAvailability[id] === 'checking')}
            onclick={retrySourceChecks}>
            {@html refreshIconSvg}
          </button>
        {:else if modalView === 'updates'}
          <button
            type="button"
            class="watch-modal__head-icon"
            class:watch-modal__head-icon--spinning={updatesLoading || updatesLoadingMore}
            aria-label="Обновить статистику"
            title="Обновить"
            onclick={() => openUpdatesView(true)}
            disabled={updatesLoading}
          >
            {@html refreshIconSvg}
          </button>
        {/if}
        <button type="button" class="watch-modal__close" aria-label="Закрыть" onclick={close}>
          {@html closeIconSvg}
        </button>
      </div>
    </div>

    {#if roomPermission === 'locked' && modalView !== 'updates'}
      <p class="watch-modal__subtitle" role="status">В этой комнате выбор доступен только ведущему</p>
    {/if}
    <div class="watch-modal__body">
      {#if modalView === 'updates'}
        <div class="watch-modal__updates-scroll" bind:this={updatesScrollRoot}>
          <div class="watch-modal__updates-list">
            {#if updatesLoading && updates.length === 0}
              <div class="watch-modal__loading watch-modal__loading--center">Загрузка статистики…</div>
            {:else if updatesError && updates.length === 0}
              <div class="watch-modal__loading watch-modal__loading--center">{updatesError}</div>
            {:else}
              {#each updates as update, i (`${update.last_episode_update_name}-${update.last_episode_source_update_id}-${update.last_episode_update_date}-${i}`)}
                <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                <article class="watch-modal__update-row" tabindex={isTv ? 0 : undefined}>
                  <div class="watch-modal__update-top">
                    <span class="watch-modal__update-ep">{updateEpisodeLabel(update)}</span>
                    <time class="watch-modal__update-time">{formatUpdateTimestamp(update.last_episode_update_date)}</time>
                  </div>
                  <div class="watch-modal__update-pills">
                    <span class="watch-modal__update-pill">{updateVariantLabel(update)}</span>
                    <span class="watch-modal__update-pill watch-modal__update-pill--source">{updateSourceLabel(update)}</span>
                  </div>
                </article>
              {/each}

              {#if updatesLoadingMore}
                <div class="watch-modal__load-more-indicator" aria-live="polite">
                  <span class="watch-modal__load-status">Загрузка…</span>
                </div>
              {/if}

              {#if updatesHasMore || updatesLoadingMore}
                <div
                  class="watch-modal__load-sentinel"
                  aria-hidden="true"
                  use:infiniteScroll={{
                    onLoad: loadMoreUpdates,
                    enabled: () => updatesHasMore && !updatesLoadingMore && !updatesLoading,
                    root: updatesScrollRoot,
                  }}
                ></div>
              {/if}
            {/if}
          </div>
        </div>
      {:else if modalView === 'sources'}
        {#if episodesLoading}
          <div class="watch-modal__loading watch-modal__loading--center">Загрузка источников…</div>
        {:else if episodesError}
          <div class="watch-modal__loading watch-modal__loading--center">{episodesError}</div>
        {:else}
          <div class="watch-modal__source-scroll" data-ui-scroll>
          <div class="watch-modal__variant-list watch-modal__source-grid" aria-label="Источники">
            {#each sources as source (source.id)}
              {@const status = sourceAvailability[source.id] ?? 'checking'}
              {@const catalog = sourceCatalog(source)}
              {@const playerName = sourcePlayerLabel(source.name.replace(` (${catalog})`, ''), selectedDubber?.name)}
              {@const count = normalizeEpisodeCount(source as Record<string, unknown>)}
              {@const warned = catalog === 'YummyAnime' && playerName === 'Alloha'}
              {@const qualityLabel = formatQualityHeight(Math.max(qualityHeight(source.max_quality), qualityHeight(source.quality),
                checkedQualities[`${releaseId}:${selectedDubber?.id}`]?.[source.id] ?? 0))}
              <div class="watch-modal__source-entry">
              <button
                type="button"
                class="watch-modal__variant-row watch-modal__source-card"
                class:watch-modal__source-card--selected={source.id === selectedSourceId}
                class:watch-modal__source-card--unavailable={!sourceReady(status) && status !== 'checking'}
                class:watch-modal__source-card--warned={warned}
                onclick={() => void selectSource(source)}
              >
                <span class="watch-modal__variant-info">
                  <span class="watch-modal__source-catalog">{catalog}</span>
                  <span class="watch-modal__variant-name">{playerName}</span>
                  <span class="watch-modal__source-meta">
                    {#if count != null}<span class="watch-modal__variant-ep">{count} эп. ·</span>{/if}
                    <span class="watch-modal__source-status" data-status={status}>{sourceAvailabilityLabels[status]}</span>
                    {#if qualityLabel}<span class="watch-modal__quality-badge">{warned ? '≥' : ''}{qualityLabel}</span>{/if}
                  </span>
                </span>
                <span class="watch-modal__source-card-next" aria-hidden="true">{@html backIconSvg}</span>
              </button>
              {#if warned}
                <span class="watch-modal__source-warning">
                  <UiTooltip text="Alloha ограничивает частоту запросов. Из-за этого возможны сбои воспроизведения.">
                    <button type="button" aria-label="Alloha ограничивает частоту запросов. Возможны сбои воспроизведения.">!</button>
                  </UiTooltip>
                </span>
              {/if}
              </div>
            {/each}
          </div>
          </div>
        {/if}
      {:else if modalView === 'episodes'}
        {#if episodesLoading && episodes.length === 0}
          <div class="watch-modal__loading watch-modal__loading--center">Загрузка серий…</div>
        {:else if episodesError}
          <div class="watch-modal__loading watch-modal__loading--center">{episodesError}</div>
        {:else}
          <Page noPadding extraClass="watch-modal__page page--scroll-area">
            <div class="watch-modal__episodes-view">
              <div class="watch-modal__episodes-bar">
                {#if isTv}
                  <div class="watch-modal__tv-actions">
                    {#if nextEpisode && roomPermission !== 'locked'}
                      {@const nextNum = episodeDisplayNumber(nextEpisode, episodes)}
                      <button
                        type="button"
                        class="watch-modal__tv-action watch-modal__tv-action--primary"
                        onclick={() => handleEpisodePlay(nextEpisode.position)}
                      >
                        {lastWatchedEpisode || resumeEpisode ? 'Продолжить' : 'Начать'} · {nextNum != null ? `${nextNum} серия` : (nextEpisode.name || 'серия')}{resumeEpisode ? ` · ${fmtTime(resumeEpisode.position_sec)}` : ''}
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="watch-modal__tv-action"
                      aria-haspopup="menu"
                      aria-expanded={episodesMenuOpen}
                      onclick={() => { episodesMenuOpen = true; }}
                    >
                      Ещё
                    </button>
                    <span class="watch-modal__tv-progress">
                      Просмотрено {watchedCount} из {episodes.length}
                      <span class="watch-modal__tv-hint">{#if episodePages.length > 1}Стр. {episodePage + 1} из {episodePages.length} · {/if}Удерживайте OK — отметить</span>
                    </span>
                  </div>
                  <UiPopupMenu
                    sheet
                    open={episodesMenuOpen}
                    x={0}
                    y={0}
                    items={episodesMenuItems}
                    onClose={() => { episodesMenuOpen = false; }}
                    onSelect={onEpisodesMenu}
                  />
                {:else}
                  <div class="watch-modal__ep-primary-row">
                    {#if nextEpisode && roomPermission !== 'locked'}
                      {@const nextNum = episodeDisplayNumber(nextEpisode, episodes)}
                      <UiButton
                        variant="primary"
                        class="watch-modal__ep-continue"
                        label="{lastWatchedEpisode || resumeEpisode ? 'Продолжить' : 'Начать'} · {nextNum != null ? `${nextNum} серия` : (nextEpisode.name || 'серия')}{resumeEpisode ? ` · ${fmtTime(resumeEpisode.position_sec)}` : ''}"
                        onclick={() => handleEpisodePlay(nextEpisode.position)}
                      />
                    {/if}
                    <div class="watch-modal__ep-quick">
                      <UiIconButton
                        label={reverseOrder ? 'Сначала первые серии' : 'Сначала новые серии'}
                        title={reverseOrder ? 'Сначала первые серии' : 'Сначала новые серии'}
                        ariaPressed={reverseOrder}
                        onclick={() => { reverseOrder = !reverseOrder; episodePage = 0; }}
                      >
                        {@html iconArrowUpDown(17)}
                      </UiIconButton>
                      <UiIconButton
                        label="Действия с сериями"
                        title="Ещё"
                        ariaHaspopup="menu"
                        ariaExpanded={episodesMenuOpen}
                        onclick={(e) => {
                          episodesMenuAnchor = e.currentTarget as HTMLElement;
                          episodesMenuOpen = !episodesMenuOpen;
                        }}
                      >
                        {@html iconMoreHorizontal(18)}
                      </UiIconButton>
                    </div>
                  </div>
                  <div class="watch-modal__ep-search-row">
                    <label class="watch-modal__desk-search">
                      <span class="watch-modal__episodes-search-icon" aria-hidden="true">{@html searchIconSvg}</span>
                      <input
                        type="search"
                        class="watch-modal__episodes-search-input"
                        placeholder="Номер или название серии"
                        bind:value={searchInput}
                        onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSearchEpisode(); } }}
                      />
                    </label>
                    <span class="watch-modal__ep-progress">{watchedCount} / {episodes.length}</span>
                  </div>
                  <UiPopupMenu
                    sheet={isMobile}
                    dropdown={!isMobile}
                    anchor={episodesMenuAnchor}
                    open={episodesMenuOpen}
                    x={0}
                    y={0}
                    items={episodesMenuItems}
                    onClose={() => { episodesMenuOpen = false; episodesMenuAnchor = null; }}
                    onSelect={onEpisodesMenu}
                  />
                {/if}

                {#if !searchInput.trim() && episodePages.length > 1}
                  <div class="watch-modal__pager" role="navigation" aria-label="Страницы серий">
                    <button
                      type="button"
                      class="watch-modal__pager-btn"
                      aria-label="Предыдущая страница серий"
                      disabled={episodePage <= 0}
                      onclick={() => goToEpisodePage(episodePage - 1)}
                    >
                      {@html iconChevronLeft(16)}
                    </button>
                    <div class="watch-modal__pager-pills">
                      {#each episodePages as p (p.index)}
                        <button
                          type="button"
                          class="watch-modal__pager-pill"
                          class:watch-modal__pager-pill--active={p.index === episodePage}
                          aria-current={p.index === episodePage ? 'page' : undefined}
                          onclick={() => goToEpisodePage(p.index)}
                        >
                          {p.label}
                        </button>
                      {/each}
                    </div>
                    <button
                      type="button"
                      class="watch-modal__pager-btn"
                      aria-label="Следующая страница серий"
                      disabled={episodePage >= episodePages.length - 1}
                      onclick={() => goToEpisodePage(episodePage + 1)}
                    >
                      {@html iconChevronRight(16)}
                    </button>
                  </div>
                {/if}
              </div>

              {#if coversWaiting}
                <p class="watch-modal__covers-note" role="status">
                  <span class="watch-modal__covers-spinner" aria-hidden="true"></span>
                  <span>
                    Обложки серий добавляет сервер — готово {coversReady} из {episodes.length}.
                    Спасибо, что помогаете их собирать!
                  </span>
                </p>
              {/if}

              <div
                class="watch-modal__episodes"
                class:watch-modal__episodes--covers={hasCovers || coversWaiting}
                bind:this={episodesListEl}
              >
                {#each filteredEpisodes as ep (ep.position)}
                  {@const watched = isEpisodeWatched(ep)}
                  {@const dlItem = nativeDownloads && selectedDubber && selectedSource
                    ? nativeFiles[episodeKey(releaseId, selectedSource.id, selectedDubber.id, ep.position)] : undefined}
                  {@const downloaded = dlItem?.state === 'completed'}
                  {@const displayNum = episodeDisplayNumber(ep, episodes)}
                  {@const unnumbered = displayNum == null}
                  {@const frame = episodeCovers[String(ep.position)]}
                  {@const cover = frame?.url}
                  {@const coverMissing = !cover && coversMissing.has(ep.position)}
                  {@const coverPending = !cover && !coverMissing && coversWaiting}
                  {@const progress = progressByEpisode.get(ep.position)}
                  {@const epMeta = episodeMetaByNum.get(ep.position)}
                  {@const metaTitle = episodeMetaTitle(epMeta)}
                  {@const metaDur = formatEpisodeDuration(epMeta?.duration_sec)}
                  {@const metaDate = formatEpisodeDate(epMeta?.aired_at)}
                  {@const epIsFiller = isFillerEpisode(releaseTitle, ep) || epMeta?.is_filler === true}
                  <article
                    class="watch-modal__episode-card"
                    class:watch-modal__episode-card--watched={watched}
                    class:watch-modal__episode-card--active={selectedEpisodePos === ep.position}
                    class:watch-modal__episode-card--unnumbered={unnumbered}
                    class:watch-modal__episode-card--next={nextEpisodePos === ep.position}
                    class:watch-modal__episode-card--cover={!!cover}
                    class:watch-modal__episode-card--spoiler={coverBlur && !watched && !!cover}
                    class:watch-modal__episode-card--cover-pending={coverPending}
                    class:watch-modal__episode-card--cover-missing={coverMissing}
                    data-position={ep.position}
                  >
                    {#if cover && !(isTv && coverBlur && !watched)}
                      <span class="watch-modal__episode-frame" aria-hidden="true">
                        <img
                          class="watch-modal__episode-cover"
                          alt=""
                          decoding="async"
                          use:cachedCover={cover}
                        />
                        {#if !isTv && frame?.alt && !(coverBlur && !watched)}
                          <img
                            class="watch-modal__episode-cover watch-modal__episode-cover--alt"
                            alt=""
                            decoding="async"
                            fetchpriority="low"
                            use:cachedCover={frame.alt}
                          />
                        {/if}
                      </span>
                    {/if}
                    <button
                      type="button"
                      class="watch-modal__episode-main"
                      disabled={roomPermission === 'locked'}
                      use:touchLongPress={isMobile ? () => void toggleEpisodeWatched(ep) : null}
                      onclick={() => handleEpisodePlay(ep.position)}
                    >
                      {#if roomPermission !== 'locked' && (nextEpisodePos === ep.position || cover)}
                        <span class="watch-modal__episode-play" aria-hidden="true">{@html iconPlay(16)}</span>
                      {/if}
                      {#if epIsFiller}
                        <span class="watch-modal__episode-filler">Филлер</span>
                      {/if}
                      {#if unnumbered}
                        <span class="watch-modal__episode-headrow">
                          <span class="watch-modal__episode-name watch-modal__episode-name--solo">
                            {metaTitle?.text || ep.name?.trim() || 'Смотреть онлайн'}
                          </span>
                          {#if progress}
                            <span class="watch-modal__episode-time">{fmtTime(progress.position_sec)} / {fmtTime(progress.duration_sec)}</span>
                          {/if}
                        </span>
                      {:else}
                        <span class="watch-modal__episode-headrow">
                          <span class="watch-modal__episode-name">{episodeLabel(ep, displayNum)}</span>
                          {#if progress}
                            <span class="watch-modal__episode-time">{fmtTime(progress.position_sec)} / {fmtTime(progress.duration_sec)}</span>
                          {/if}
                        </span>
                      {/if}
                      {#if metaTitle && !unnumbered}
                        <span class="watch-modal__episode-title">
                          {metaTitle.text}{#if metaTitle.lang === 'en'} <span class="watch-modal__episode-lang">EN</span>{/if}
                        </span>
                      {/if}
                      {#if !cover && (metaDur || metaDate)}
                        <span class="watch-modal__episode-submeta">{[metaDur, metaDate].filter(Boolean).join(' · ')}</span>
                      {/if}
                      {#if coverPending}
                        <span class="watch-modal__episode-pending">обложка добавляется…</span>
                      {:else if coverMissing}
                        <span class="watch-modal__episode-pending">кадра нет</span>
                      {/if}
                      {#if isTv && watched}
                        <span class="watch-modal__episode-check" aria-label="Просмотрено">{@html checkIconSvg}</span>
                      {/if}
                    </button>
                    {#if progress}
                      <span class="watch-modal__episode-progress" aria-hidden="true">
                        <span style:width="{(progress.position_sec / progress.duration_sec) * 100}%"></span>
                      </span>
                    {/if}
                    {#if !isTv || nativeDownloads}
                      <div class="watch-modal__episode-tools">
                        {#if nativeDownloads}
                          <span class="watch-modal__episode-actions">
                            <button
                              type="button"
                              class="watch-modal__episode-mini"
                              class:watch-modal__episode-mini--downloaded={downloaded}
                              title={downloaded ? 'Смотреть офлайн' : 'Скачать серию'}
                              disabled={!!dlItem && !downloaded && dlItem.state !== 'failed'}
                              onclick={(e) => void downloadEpisode(ep, dlItem, e)}
                            >
                              {#if downloaded}
                                {@html downloadedIconSvg}
                              {:else if dlItem && (dlItem.state === 'downloading' || dlItem.state === 'queued' || dlItem.state === 'restarting')}
                                <span class="watch-modal__dl-ring" style="--p:{Math.round(dlItem.percent)}" title={dlItem.state === 'queued' ? 'В очереди' : `${Math.round(dlItem.percent)}%`}></span>
                              {:else if dlItem?.state === 'failed'}
                                <span class="watch-modal__dl-fail" title="Ошибка — нажмите, чтобы повторить">!</span>
                              {:else}
                                {@html downloadIconSvg}
                              {/if}
                            </button>
                          </span>
                        {/if}
                        {#if !isTv}
                          <button
                            type="button"
                            class="watch-modal__episode-more"
                            class:watch-modal__episode-more--has-meta={!!epMeta}
                            aria-label={`Информация о серии ${ep.position}`}
                            title="Подробнее о серии"
                            onclick={(e) => {
                              e.stopPropagation();
                              infoEpisode = ep;
                            }}
                          >
                            {@html moreIconSvg}
                          </button>
                          <button
                            type="button"
                            class="watch-modal__episode-watch"
                            class:watch-modal__episode-watch--on={watched}
                            aria-pressed={watched}
                            aria-label={watched ? 'Снять отметку' : 'Отметить просмотренной'}
                            onclick={(e) => toggleEpisodeWatched(ep, e)}
                          >
                            {@html checkIconSvg}
                          </button>
                        {/if}
                      </div>
                    {/if}
                  </article>
                {/each}
              </div>
              {#if !searchInput.trim() && episodePages.length > 1}
                <div class="watch-modal__pager-foot" role="navigation" aria-label="Перелистывание серий">
                  <button
                    type="button"
                    class="watch-modal__pager-foot-btn"
                    disabled={episodePage <= 0}
                    onclick={() => goToEpisodePage(episodePage - 1)}
                  >
                    {@html iconChevronLeft(16)}
                    <span>Предыдущие</span>
                  </button>
                  <span class="watch-modal__pager-foot-label">
                    Страница {episodePage + 1} из {episodePages.length}
                  </span>
                  <button
                    type="button"
                    class="watch-modal__pager-foot-btn"
                    disabled={episodePage >= episodePages.length - 1}
                    onclick={() => goToEpisodePage(episodePage + 1)}
                  >
                    <span>Следующие</span>
                    {@html iconChevronRight(16)}
                  </button>
                </div>
              {/if}
            </div>
          </Page>
        {/if}
      {:else if sourcesLoading}
        <div class="watch-modal__loading watch-modal__loading--center">Загрузка озвучек…</div>
      {:else if sourcesError}
        <div class="watch-modal__loading watch-modal__loading--center">{sourcesError}</div>
      {:else}
        <Page noPadding extraClass="watch-modal__page page--scroll-area">
          <div class="watch-modal__variants">
            <div class="watch-modal__filters" role="tablist" aria-label="Фильтр вариантов">
              <button
                type="button"
                role="tab"
                class="watch-modal__filter"
                class:watch-modal__filter--active={variantFilter === 'all'}
                aria-selected={variantFilter === 'all'}
                onclick={() => variantFilter = 'all'}
              >Все</button>
              <button
                type="button"
                role="tab"
                class="watch-modal__filter"
                class:watch-modal__filter--active={variantFilter === 'voice'}
                aria-selected={variantFilter === 'voice'}
                onclick={() => variantFilter = 'voice'}
              >Озвучки</button>
              <button
                type="button"
                role="tab"
                class="watch-modal__filter"
                class:watch-modal__filter--active={variantFilter === 'sub'}
                aria-selected={variantFilter === 'sub'}
                onclick={() => variantFilter = 'sub'}
              >Субтитры</button>
              {#if isTv}
                <span class="watch-modal__tv-hint watch-modal__tv-hint--end">Удерживайте OK — закрепить озвучку</span>
              {:else}
                <span class="watch-modal__desk-hint">{isMobile ? 'Удерживайте, чтобы закрепить' : 'Наведите на озвучку, чтобы закрепить'}</span>
              {/if}
            </div>

            <div class="watch-modal__variant-list">
              {#if filteredDubbers.length === 0}
                <div class="watch-modal__loading watch-modal__loading--center">Нет вариантов</div>
              {:else}
                {#each filteredDubbers as d (d.id)}
                  {@const viewCountRaw = d.view_count ?? d.viewCount ?? 0}
                  {@const viewCount = typeof viewCountRaw === 'number' ? viewCountRaw : parseInt(String(viewCountRaw), 10) || 0}
                  {@const iconUrl = d.icon ? resolveCdnAssetUrl(ensureHttps(String(d.icon))) : ''}
                  {@const epLabel = dubberEpisodeLabel(d)}
                  {@const qualityLabel = formatQualityHeight(Math.max(qualityHeight(d.quality), catalogQualities[d.id] ?? 0,
                    ...Object.values(checkedQualities[`${releaseId}:${d.id}`] ?? {})))}
                  {@const pinned = d.pinned === true}
                  {@const pinLabel = `${pinned ? 'Открепить' : 'Закрепить'} ${isSubDubber(d) ? 'субтитры' : 'озвучку'}`}
                  {@const isNew = isDubberNovelty(d.id, lastEpisodeTypeUpdateId)}
                  <div
                    class="watch-modal__variant-row"
                    class:watch-modal__variant-row--pinned={pinned}
                    role="button"
                    tabindex="0"
                    data-dubber-id={d.id}
                    use:touchLongPress={isMobile && !d.is_external ? () => void togglePinDubber(d) : null}
                    onclick={() => openDubber(d)}
                    onkeydown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openDubber(d);
                      }
                    }}
                  >
                    {#if isTv || isMobile}
                      {#if pinned}
                        <span class="watch-modal__variant-pinmark" aria-label="Закреплено">{@html iconPin(15)}</span>
                      {/if}
                    {/if}

                    {#if iconUrl}
                      <span class="watch-modal__variant-avatar" style="background-image:url({iconUrl})"></span>
                    {:else}
                      <span class="watch-modal__variant-avatar watch-modal__variant-avatar--mic">{@html micIconSvg}</span>
                    {/if}

                    <span class="watch-modal__variant-info">
                      <span class="watch-modal__variant-name">{d.name}</span>
                      <span class="watch-modal__variant-meta">
                        {#if epLabel}
                          <span class="watch-modal__variant-ep">{epLabel}</span>
                        {/if}
                        {#if qualityLabel}
                          <span class="watch-modal__quality-badge">{qualityLabel}</span>
                        {/if}
                      </span>
                      {#if sourceCounts[d.id]}
                        <span class="watch-modal__variant-source-counts">
                          {#each Object.entries(sourceCounts[d.id]) as [catalog, count] (catalog)}
                            <span class:watch-modal__variant-source-count--extra={catalog !== 'Anixart'}>{catalog} · {count}</span>
                          {/each}
                        </span>
                      {/if}
                    </span>

                    {#if !d.is_external}
                      <span class="watch-modal__variant-stats">
                        {#if isNew}
                          <span class="watch-modal__new-badge">Новинка</span>
                        {/if}
                        <span class="watch-modal__variant-views-badge">
                          {@html eyeIconSvg}
                          {fmtViewsShort(viewCount)}
                        </span>
                        {#if !isTv && !isMobile}
                          <button
                            type="button"
                            class="watch-modal__variant-pin"
                            class:watch-modal__variant-pin--active={pinned}
                            aria-label={pinLabel}
                            title={pinLabel}
                            disabled={pinningId === d.id}
                            onclick={(e) => void togglePinDubber(d, e)}
                          >
                            {@html iconPin(15)}
                          </button>
                        {/if}
                      </span>
                    {/if}
                  </div>
                {/each}
              {/if}
            </div>
          </div>
        </Page>
      {/if}
    </div>

    {#if canQueueDownloads && desktopDlOpen && selectedDubber && selectedSource}
      <DesktopDownloadModal
        {releaseId}
        {releaseTitle}
        dubberId={selectedDubber.id}
        dubberName={selectedDubber.name}
        sourceId={selectedSource.id}
        sourceName={selectedSource.name}
        {episodes}
        initialPosition={downloadPosition}
        onQueued={close}
        onClose={() => { desktopDlOpen = false; downloadPosition = undefined; }}
      />
    {/if}

    {#if showPlayerChoice && (desktopChooserEp !== null || desktopChooserSettings)}
      <DesktopPlayerChooser
        allowWeb={desktopChooserEp === null || supportsSourceWebPlayer(selectedSource?.id)}
        onChoose={onDesktopChooserDone}
        onClose={() => { desktopChooserEp = null; desktopChooserSettings = false; }}
      />
    {/if}

    {#if externalRangeEp !== null && externalProgress === null}
      {@const rangeEp = episodes.find((ep) => ep.position === externalRangeEp)}
      {@const rangeCurrent = (rangeEp ? episodeDisplayNumber(rangeEp, episodes) : null) ?? externalRangeEp}
      <ExternalPlaylistRangeSheet
        currentEp={rangeCurrent}
        positions={episodeListDisplayNumbers(episodes)}
        onChoose={onExternalRangeChosen}
        onClose={() => {
          const ep = externalRangeEp;
          externalRangeEp = null;
          // Назад к выбору плеера / источника
          if (ep != null && !isMobile) desktopChooserEp = ep;
        }}
      />
    {/if}

    {#if externalProgress}
      <ExternalPlaylistProgressOverlay
        done={externalProgress.done}
        total={externalProgress.total}
        onCancel={cancelExternalPlaylistPrep}
      />
    {/if}

    {#if showConfirm}
      <div class="watch-modal__confirm" role="dialog" aria-modal="true" aria-label={confirmTitle}>
        <div class="watch-modal__confirm-inner">
          <div class="watch-modal__confirm-title">{confirmTitle}</div>
          <div class="watch-modal__confirm-text">{confirmText}</div>
          <div class="watch-modal__confirm-actions">
            {#if !confirmHideCancel}
              <button type="button" class="watch-modal__confirm-btn watch-modal__confirm-btn--secondary" onclick={handleConfirmNo}>
                Отмена
              </button>
            {/if}
            {#if confirmSkipLabel && confirmSkipCallback}
              <button type="button" class="watch-modal__confirm-btn watch-modal__confirm-btn--secondary" onclick={handleConfirmSkip}>
                {confirmSkipLabel}
              </button>
            {/if}
            <button type="button" class="watch-modal__confirm-btn watch-modal__confirm-btn--primary" onclick={handleConfirmYes}>
              {confirmYesLabel}
            </button>
          </div>
        </div>
      </div>
    {/if}
    {#if infoEpisode}
      <EpisodeInfoPopover
        open={true}
        episodePosition={infoEpisode.position}
        fallbackTitle={infoEpisode.name}
        meta={episodeMetaByNum.get(infoEpisode.position)}
        isFiller={isFillerEpisode(releaseTitle, infoEpisode)}
        onPlay={() => {
          const pos = infoEpisode?.position;
          infoEpisode = null;
          if (pos != null) handleEpisodePlay(pos);
        }}
        onClose={() => { infoEpisode = null; }}
      />
    {/if}
  </div>
{/snippet}

{#if drawer}
  <div class="watch-modal watch-modal--desktop watch-modal--drawer" data-ukv3="WatchModal" role="dialog" aria-label="Смотреть">
    {@render watchSurface()}
  </div>
{:else}
  <div class="watch-modal watch-modal--desktop" data-ukv3="WatchModal" class:watch-modal--tv={isTv} role="dialog" aria-modal="true">
    <button type="button" class="watch-modal__backdrop" aria-label="Закрыть" onclick={close}></button>
    <div
      class="watch-modal__panel"
      style={!isTv && !isMobile ? `width: min(${panelWidthPx}px, calc(100vw - 1rem))` : undefined}
    >
      {@render watchSurface()}
      {#if !isTv && !isMobile}
        <SidebarPanelResizeHandle
          side="left"
          widthPx={panelWidthPx}
          minWidthPx={SIDEBAR_PANEL_WIDTH_MIN_PX}
          maxWidthPx={WATCH_PANEL_WIDTH_MAX_PX}
          label="Ширина панели просмотра"
          onWidthChange={(w) => { panelWidthPx = w; }}
          onWidthCommit={(w) => { panelWidthPx = setWatchPanelWidthPx(w); }}
        />
      {/if}
    </div>
  </div>
{/if}
