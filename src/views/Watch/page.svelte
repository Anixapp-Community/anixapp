<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { get } from 'svelte/store';
  import { isTvMode } from '../../platform/tv';
  import { navActive } from '../../stores/input-mode';
  import { isCustomSourceId } from '../../../electron/lib/custom-sources.mjs';
  import { isAnixAppProxySourcesEnabled, rotateAnixAppProxyNode } from '../../services/anixapp-proxy';
  import { getWatchParams } from '../../router';
  import { getCurrentRoomId, sendLobbyChat, deleteLobbyChatMessage, reactLobbyChatMessage, setLobbyModerator, muteLobbyParticipant, updateLobbyRoomSettings, isLobbyAwaitingPlayerSync, notifyFluoPlayerSynced, canLobbyLocalCommand } from '../../services/lobby-state';
  import { logLobbyAction, snapshotPlayback } from '../../services/lobby-action-log';
  import { getFluoPlayer, installWindowFluo, sendFluoPreviewFrame } from '../../fluo';
  import type { WatchState, EpisodeItem, DubberItem, LobbyActivityEntry, LobbyChatMessage, PopoverType, NextEpAltDub, DownloadedEpisodeItem, PlaybackAlt, SourceItem } from './_types';
  import { fmtTime, isHlsUrl, isDubberBlacklisted, lobbyActionText, allowsIframeFallback, userPlaybackError, toCorsSafePlayUrl } from './_utils';
  import { createClickOrDblclick } from './_clickGate';
  import { checkEpisodeAvailability } from './source-availability';
  import { setEmbedMediaContext } from './core/hls-media-context';
  import { pruneEpisodeUrlCache } from './core/url-cache';
  import { normalizeSkipMarks, mergeSkipMarks, clampSkipMarksToDuration, skipMarkActive, endingIsAtEpisodeEnd, buildTimelineSausages, resolveVerifiedSkipMarks, type SkipMarkKind, type SkipMarks } from './_skipMarks';
  import { getSkipAutoPref, setSkipAutoPref } from './_skipPrefs';
  import { pathToLocalMediaUrl } from '../../utils/local-media-url';
  import { loadAppSettings, saveAppSettings } from '../../utils/app-settings';
  import { episodeHistoryLabel } from '../../utils/episode-display';
  import { rememberVideoCdnFromUrl, syncExtraVideoHostsToMain } from '../../utils/extra-video-hosts';
  import { sortDubbersPinnedFirst, readLastEpisodeTypeUpdateId } from '../../utils/dubber-meta';
  import {
    peekCachedDubbers,
    setCachedDubbers,
    patchCachedDubbers,
    invalidateDubbersCache,
  } from '../../utils/dubbers-cache';
  import {
    listPlayableDubberSources,
    invalidateDubberSourcesCache,
    NO_EPISODE_PICK_OTHER_DUB,
  } from '../../utils/dubber-sources';
  import { PlayerState } from './_usePlayer.svelte';
  import { LobbyState }  from './_useLobby.svelte';
  import { PlayerCore } from './core/PlayerCore';
  import { initWebGpuAvailability, isGpuAvailable } from '../../utils/webgpu-availability.svelte';
  import { episodeMarks } from '../../../electron/lib/episode-marks.mjs';
  import { qualityChoices, currentRendition } from './core/quality';
  import { nativeHlsChoices, preferNativeHls, type StreamQuality } from './core/hls-engine';
  import {
    anime4kTargetHeight,
    mapAnime4kPreset,
    normalizeAnime4kPreset,
    normalizeAnime4kTargetRes,
    type Anime4kIntensity,
    type Anime4kTargetRes,
    type Anime4kType,
  } from './core/anime4k-presets';
  import {
    normalizeSurroundMode,
    surroundModeLabel,
    defaultEqGains,
    normalizeEqGains,
    normalizeEqLevel,
    clampEqGain,
    type SurroundMode,
    type EqBandId,
    type EqGains,
  } from './core/surround-audio';
  import SoloShell from './shells/SoloShell.svelte';
  import LobbyShell from './shells/LobbyShell.svelte';
  import LobbySidebar from './components/LobbySidebar.svelte';
  import LobbyActionLogPanel from './components/LobbyActionLogPanel.svelte';
  import LobbyChooserOverlay from './components/LobbyChooserOverlay.svelte';
  import NextEpisodePreview from './components/NextEpisodePreview.svelte';
  import { WatchResume } from './_useWatchResume.svelte';
  import UiV2Button from '../../components/uikit-v2/UiV2Button.svelte';
  import UiV2RoundButton from '../../components/uikit-v2/UiV2RoundButton.svelte';
  import { iconArrowLeft } from '../../components/icons';
  import { registerPlayerMuteToggle } from './core/player-mute';
  import WindowControls from './components/WindowControls.svelte';
  import type { PlayerChromeProps } from './shells/PlayerChrome.svelte';
  import { mapReleaseRawToCard } from '../../utils/release-card';
  import { episodeDisplayNumber, isUnnumberedEpisodeName, isZeroBasedEpisodeList } from '../../utils/episode-display';
  import { resolveCdnAssetUrl, toPosterDisplayUrl } from '../../utils/posterUrl';
  import {
    DEFAULT_PLAYBACK_RATE,
    DEFAULT_PLAYER_HOTKEYS,
    PLAYBACK_RATE_WARN,
    clampPlaybackRate,
    formatPlaybackRate,
    normalizePlayerHotkeys,
    stepPlaybackRate,
    type PlayerHotkeysSettings,
  } from '../../utils/player-hotkeys';
  import {
    getPlayerViewportWidth,
    pickAdaptiveQuality,
    pickLowestQuality,
  } from '../../utils/adaptive-quality';
  import { leaveLobbyRoomFromUi, joinLobbyRoomAndOpenPlayer } from '../../utils/lobby-player';
  import { resolveFirstAvailableEpisode } from '../../utils/episodeSource';

  let { onback }: { onback?: () => void } = $props();

  // ── URL params ─────────────────────────────────────────────────────────────
  const params          = getWatchParams();
  const releaseId       = params.get('releaseId') || params.get('viewId') || '';
  const initialSourceId = params.get('sourceId') || '';
  const initialEp       = parseInt(params.get('ep') || '1', 10);
  const initialTitle    = params.get('title') || 'Просмотр';
  const initialSrcName  = params.get('sourceName') || '';
  const initialDubName  = params.get('dubberName') || '';
  const initialDubId    = params.get('dubberId') || '';
  const initialLocalFile = params.get('localFile') || '';
  const playbackMode = params.get('playbackMode') || '';
  const initialLobbyCode = (params.get('lobby') || params.get('lobbyCode') || '').trim().toUpperCase();
  const initialLobbyIdle = params.get('lobbyIdle') === '1' || params.get('lobbyIdle') === 'true';
  const initialSeekRaw = Number(params.get('t') || params.get('currentTime') || '');
  const initialSeek = Number.isFinite(initialSeekRaw) && initialSeekRaw > 0.5 ? initialSeekRaw : undefined;
  const initialPausedParam = params.get('paused');
  const initialJoinPaused = initialPausedParam == null ? undefined : initialPausedParam === '1' || initialPausedParam === 'true';

  // ── Reactive state ─────────────────────────────────────────────────────────
  const player = new PlayerState();
  const lobby  = new LobbyState();
  const core   = new PlayerCore();
  const fluo   = getFluoPlayer();
  installWindowFluo();
  let posterUrl = $state('');
  let posterReleaseId = '';
  /** Пустой плеер, открытый специально под комнату (без контента). Не путать с локальным файлом без releaseId. */
  let lobbyIdleMode = $state(initialLobbyIdle);
  /** Пустой плеер после выхода из комнаты без выбранного аниме. */
  let soloEmptyIdle = $state(false);

  let watchState: WatchState = $state({
    releaseId:  releaseId,
    sourceId:   initialSourceId,
    ep:         initialEp,
    title:      initialTitle,
    sourceName: initialSrcName,
    dubberName: initialDubName,
    dubberId:   initialDubId,
  });

  function invalidateDubbersPickerCache() {
    const rId = positiveId(watchState.releaseId);
    invalidateDubbersCache(rId ?? undefined);
    invalidateDubberSourcesCache(rId ?? undefined);
  }

  function positiveId(value: string | number | null | undefined): number | null {
    const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function episodeIndex(value: unknown): number | null {
    const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function applySourceNameFromList(list: SourceItem[]) {
    dubberSources = list;
    const match = list.find((s) => String(s.id) === String(watchState.sourceId));
    if (match?.name) watchState.sourceName = match.name;
  }

  /**
   * Подобрать position на другом источнике по «человеческому» номеру серии
   * (Kodik 1 ↔ Sibnet 0, и т.п.), а не копируя сырой position.
   */
  async function resolveEpisodeOnSource(
    rId: number,
    sourceId: number,
    dubberId: number,
    preferredEp: number,
  ): Promise<number | null> {
    const api = (window as any).anixApi?.release;
    if (!api?.getEpisode) return null;

    const current = episodes.find((e) => e.position === preferredEp);
    const wantDisplay = episodeDisplayNumber(
      current ?? { position: preferredEp, name: null },
      episodes,
    );
    const wantName = current?.name?.trim() ?? '';

    // 1) Список серий целевого источника — ищем ту же «1 серия» / display N
    if (api.getEpisodes) {
      try {
        const list = await api.getEpisodes(rId, dubberId, sourceId);
        const eps = ((list?.episodes ?? []) as Array<{ position: number; name?: string; url?: string }>)
          .filter((e) => !!e.url || isCustomSourceId(sourceId));
        if (eps.length > 0) {
          if (wantName) {
            const byName = eps.find((e) => (e.name?.trim() ?? '') === wantName);
            if (byName) return byName.position;
          }
          if (wantDisplay != null) {
            const byDisplay = eps.find((e) => episodeDisplayNumber(e, eps) === wantDisplay);
            if (byDisplay) return byDisplay.position;
          }
          if (isUnnumberedEpisodeName(wantName)) {
            const unnumbered = eps.filter((e) => isUnnumberedEpisodeName(e.name));
            if (unnumbered.length === 1) return unnumbered[0].position;
          }
          // Фильм: «Смотреть онлайн» ↔ «1 серия» — на цели ровно один слот
          if (eps.length === 1) return eps[0].position;
          const samePos = eps.find((e) => e.position === preferredEp);
          if (samePos && wantDisplay != null) {
            const d = episodeDisplayNumber(samePos, eps);
            if (d === wantDisplay) return samePos.position;
          }
        }
      } catch { /* fallback below */ }
    }

    // 2) Прямые getEpisode, если списка нет: с 1-based → сначала N-1 (Sibnet), с 0-based → сначала N (Kodik)
    const candidates: number[] = [];
    if (wantDisplay != null) {
      const fromZeroBased = isZeroBasedEpisodeList(episodes);
      if (fromZeroBased) {
        candidates.push(wantDisplay);
        if (wantDisplay > 0) candidates.push(wantDisplay - 1);
      } else {
        if (wantDisplay > 0) candidates.push(wantDisplay - 1);
        candidates.push(wantDisplay);
      }
    } else {
      candidates.push(0, 1);
    }
    candidates.push(preferredEp);

    const tried = new Set<number>();
    for (const ep of candidates) {
      if (!Number.isFinite(ep) || tried.has(ep)) continue;
      tried.add(ep);
      try {
        const res = await api.getEpisode(rId, sourceId, ep);
        if (res?.episode?.url) return ep;
      } catch { /* next */ }
    }

    return null;
  }

  // ── Popovers ───────────────────────────────────────────────────────────────
  let popoverType    = $state<PopoverType>(null);
  let popoverLoading = $state(false);
  let episodes       = $state<EpisodeItem[]>([]);
  let dubbers        = $state<DubberItem[]>([]);
  let dubberSources  = $state<SourceItem[]>([]);
  type SourceStatus = NonNullable<SourceItem['availability']>;
  type EpisodeResponse = Awaited<ReturnType<NonNullable<Window['anixApi']>['release']['getEpisode']>>;
  const prefetchedEpisodes = new Map<string, { response: EpisodeResponse; expires: number }>();
  const sourceChecks = new Map<string, { status: SourceStatus; quality: number; expires: number }>();
  let sourceEpisodeQualities = $state<Record<number, number>>({});
  let sourceStatus = $state<Record<number, SourceStatus>>({});
  let sourceStatusScope = $state('');
  const episodeScope = $derived(`${watchState.releaseId}:${watchState.dubberId}:${watchState.sourceId}`);
  const sourceListScope = $derived(`${watchState.releaseId}:${watchState.dubberId}`);
  const currentSourceScope = $derived(
    `${watchState.releaseId}:${watchState.dubberId}:${watchState.sourceId}:${watchState.ep}`,
  );
  let downloadedEpisodes = $state<DownloadedEpisodeItem[]>([]);
  let localPlaybackPath = $state(initialLocalFile);
  let externalPlaybackUrl = $state('');
  let lastExternalOpts: { title?: string; referer?: string; pageUrl?: string; cookies?: string } | undefined;
  let externalCdnRetryCount = 0;
  let externalCdnRetrying = false;
  let reconnectUiTimer: ReturnType<typeof setTimeout> | null = null;
  let lastEpisodeTypeUpdateId = $state<number | null>(null);
  let playbackAlt = $state<PlaybackAlt | null>(null);
  let playbackAltGen = 0;
  let skipMarksRaw = $state<SkipMarks | null>(null);
  const skipMarks = $derived(clampSkipMarksToDuration(skipMarksRaw, player.duration));
  let skipMarksCarry = $state<SkipMarks | null>(null);
  let skipMarksCarryKey = '';
  let skipDismissedKind = $state<SkipMarkKind | null>(null);
  let skipPrefTick = $state(0);
  let skipCountdownPct = $state(0);

  // ── Hotkeys + OSD ──────────────────────────────────────────────────────────
  let hotkeys = $state<PlayerHotkeysSettings>({ ...DEFAULT_PLAYER_HOTKEYS });
  let inLobby = $state(!!getCurrentRoomId());
  let sidebarOpen = $state(!!getCurrentRoomId());
  let actionLogOpen = $state(false);
  let chooserOpen = $state(false);
  let osdText = $state('');
  let osdWarn = $state(false);
  let osdTimer: ReturnType<typeof setTimeout> | null = null;
  /** Cap quality by player window size (settings → playback, default off). */
  let adaptiveQualityByWindow = $state(false);
  /** Manual quality pick from UI — skip auto until next episode / setting toggle. */
  let qualityManualLock = $state(false);
  let streamQuality = $state<StreamQuality | null>(null);
  let decodedHeight = $state(0);
  let splitAudioMaster = '';
  let qualitySwap: AbortController | null = null;

  $effect(() => {
    if (popoverType !== 'settings' || !player.useVideo || streamQuality || !preferNativeHls()) return;
    const url = player.playUrl;
    if (!isHlsUrl(url) || Object.keys(player.availableQualities).length > 1) return;
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 5000);
    void nativeHlsChoices(url, ctrl.signal).then(result => {
      if (!result || ctrl.signal.aborted || player.playUrl !== url) return;
      splitAudioMaster = result.hasSeparateAudio ? url : '';
      player.availableQualities = result.urls;
      player.currentQuality = 'auto';
    }).catch(() => { /* Keep native playback when the playlist cannot be inspected. */ })
      .finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); ctrl.abort(); };
  });
  let adaptiveQualityTimer: ReturnType<typeof setTimeout> | null = null;

  function showOsd(text: string, opts?: { warn?: boolean }) {
    osdText = text;
    osdWarn = opts?.warn === true;
    if (osdTimer) clearTimeout(osdTimer);
    const ms = opts?.warn ? 2600 : 900;
    osdTimer = setTimeout(() => {
      osdText = '';
      osdWarn = false;
      osdTimer = null;
    }, ms);
  }

  function formatSeekDelta(seconds: number): string {
    const sign = seconds >= 0 ? '+' : '−';
    const abs = Math.abs(seconds);
    if (abs < 60) return `${sign}${abs} с`;
    const m = Math.floor(abs / 60);
    const s = abs % 60;
    return s === 0 ? `${sign}${m}:00` : `${sign}${m}:${String(s).padStart(2, '0')}`;
  }

  let seekAccumDelta = 0;
  let seekAccumTarget: number | null = null;
  let seekAccumResetTimer: ReturnType<typeof setTimeout> | null = null;
  let seekCommitTimer: ReturnType<typeof setTimeout> | null = null;

  function formatSeekClock(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
    const ss = String(r).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function seekBySeconds(delta: number, opts?: { showOverlay?: boolean }) {
    if (!canControlRoom()) return;
    if (!videoEl || !player.useVideo || isNaN(videoEl.duration) || videoEl.duration <= 0) return;
    const dur = videoEl.duration;
    const baseTime = seekAccumTarget !== null ? seekAccumTarget : (Number.isFinite(player.currentTime) ? player.currentTime : videoEl.currentTime);
    const next = Math.min(Math.max(0, baseTime + delta), dur);
    const isRepeat = seekAccumResetTimer !== null;

    seekAccumTarget = next;
    seekAccumDelta = isRepeat ? seekAccumDelta + delta : delta;

    // Обновляем визуальное положение на таймлайне и счётчик времени мгновенно (даже на паузе и при зажатии на ТВ)
    player.currentTime = next;

    const keepOrShow = () => {
      if (opts?.showOverlay === false) {
        if (player.overlayVisible) showAndSchedule();
      } else {
        showAndSchedule();
      }
    };

    const osdText = `${formatSeekDelta(seekAccumDelta)} · ${formatSeekClock(next)}`;
    showOsd(osdText);
    keepOrShow();

    if (seekAccumResetTimer) clearTimeout(seekAccumResetTimer);
    seekAccumResetTimer = setTimeout(() => {
      seekAccumResetTimer = null;
      seekAccumDelta = 0;
      seekAccumTarget = null;
    }, 850);

    const commitSeek = (target: number) => {
      if (!videoEl) return;
      videoEl.currentTime = target;
      if (inLobbyRoom()) sendToLobby('seek', target);
      else sendToLobby('seek');
    };

    // Одиночное нажатие — сразу перематываем видео; при быстром удержании на ТВ — плавно двигаем таймлайн
    // и применяем финальный seek без захлёбывания HLS-буфера.
    if (seekCommitTimer) {
      clearTimeout(seekCommitTimer);
      seekCommitTimer = null;
    }
    if (tvMode && isRepeat) {
      seekCommitTimer = setTimeout(() => {
        seekCommitTimer = null;
        if (seekAccumTarget !== null) commitSeek(seekAccumTarget);
      }, 130);
    } else {
      commitSeek(next);
    }
  }

  function isTypingTarget(t: EventTarget | null): boolean {
    const el = t as HTMLElement | null;
    const tag = el?.tagName?.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || !!el?.isContentEditable;
  }

  // ── Episode nav derived ────────────────────────────────────────────────────
  const currentDubLabel = $derived((watchState.dubberName || watchState.sourceName || '').trim());
  const isLocalPlaybackMode = $derived(!!localPlaybackPath);
  const singleHeight = $derived(player.useVideo && !isLocalPlaybackMode && decodedHeight && !streamQuality
    && Object.keys(player.availableQualities).length <= 1 ? String(decodedHeight) : '');

  /** Онлайн-стрим в плеере → пауза фоновых загрузок (в т.ч. при смене озвучки со скачанного). */
  $effect(() => {
    const streaming = !isLocalPlaybackMode;
    void window.electron?.setDownloadStreamingHold?.(streaming);
  });

  const localScopeEpisodes = $derived.by(() => {
    if (!isLocalPlaybackMode) return downloadedEpisodes;
    return downloadedEpisodes.filter((d) => {
      const dubOk = !watchState.dubberName || d.dubberName === watchState.dubberName
        || (!d.dubberName && watchState.dubberName === 'Скачанное');
      const srcOk = !watchState.sourceName || d.sourceName === watchState.sourceName
        || (!d.sourceName && (watchState.sourceName === 'Скачано' || watchState.sourceName === 'Источник'));
      return dubOk && srcOk;
    });
  });
  const downloadedPositions = $derived(
    [...new Set(
      (isLocalPlaybackMode ? localScopeEpisodes : downloadedEpisodes)
        .map((d) => d.episodePosition)
        .filter((p) => p > 0),
    )].sort((a, b) => a - b),
  );

  function stableLocalId(kind: string, name: string): number {
    let h = 2166136261;
    const s = `${kind}:${name}`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return -Math.abs(h || 1);
  }

  function pickLocalEpisode(
    list: DownloadedEpisodeItem[],
    preferredEp = watchState.ep,
  ): DownloadedEpisodeItem | null {
    if (list.length === 0) return null;
    const exact = list.find((item) => item.episodePosition === preferredEp);
    if (exact) return exact;
    return [...list]
      .sort((a, b) => a.episodePosition - b.episodePosition)[0]
      ?? null;
  }

  function inferLocalNamesFromPath(filePath: string): { dub: string; src: string } {
    const parts = filePath.replace(/\\/g, '/').split('/').filter(Boolean);
    if (parts.length >= 4) {
      return {
        dub: parts[parts.length - 3] || '',
        src: parts[parts.length - 2] || '',
      };
    }
    if (parts.length >= 3) {
      return {
        dub: parts[parts.length - 2] || '',
        src: parts[parts.length - 1]?.includes('.') ? '' : (parts[parts.length - 1] || ''),
      };
    }
    return { dub: '', src: '' };
  }

  function fileBaseName(filePath: string): string {
    const base = filePath.replace(/\\/g, '/').split('/').pop() || 'Локальный файл';
    return base.replace(/\.[^.]+$/, '') || base;
  }

  function mapRawDownloadsToItems(
    files: Array<{
      episodePosition?: number | null;
      path?: string;
      filePath?: string;
      name?: string;
      dubberName?: string;
      sourceName?: string;
      dubberId?: number | null;
      sourceId?: number | null;
      folder?: string;
    }>,
  ): DownloadedEpisodeItem[] {
    return files.map((f) => {
      const filePath = String(f.path || f.filePath || '');
      const ep = Number(f.episodePosition);
      const episodePosition = Number.isFinite(ep) && ep >= 0 ? ep : 0;
      const dubberName = (f.dubberName || '').trim();
      const sourceName = (f.sourceName || '').trim();
      const label = [dubberName, sourceName].filter(Boolean).join(' · ') || f.folder || f.name || 'Скачано';
      const niceName = episodePosition > 0
        ? `Серия ${episodePosition}`
        : (f.name?.replace(/\.[^.]+$/, '') || fileBaseName(filePath) || 'Локальный файл');
      return {
        episodePosition,
        filePath,
        label,
        name: niceName,
        dubberName: dubberName || 'Скачанное',
        sourceName: sourceName || 'Скачано',
        dubberId: f.dubberId ?? null,
        sourceId: f.sourceId ?? null,
      };
    }).filter((f) => !!f.filePath);
  }

  /** В локальном режиме селекторы строим только из локальных файлов, без онлайн-списков. */
  function applyLocalSelectionFromDownloads() {
    dubbers = [];
    const dub = watchState.dubberName;
    const src = watchState.sourceName;
    const scoped = downloadedEpisodes.filter((d) => {
      const dubOk = !dub || d.dubberName === dub;
      const srcOk = !src || d.sourceName === src;
      return dubOk && srcOk;
    });
    const pool = scoped.length > 0 ? scoped : downloadedEpisodes;
    const byPos = new Map<number, DownloadedEpisodeItem>();
    for (const d of pool) {
      if (!byPos.has(d.episodePosition)) byPos.set(d.episodePosition, d);
    }
    episodes = [...byPos.values()]
      .sort((a, b) => a.episodePosition - b.episodePosition)
      .map((d) => ({ position: d.episodePosition, name: d.name }));

    const sourceNames = [...new Set(
      downloadedEpisodes
        .filter((d) => !dub || d.dubberName === dub)
        .map((d) => d.sourceName)
        .filter(Boolean),
    )].sort((a, b) => a.localeCompare(b, 'ru'));
    dubberSources = sourceNames.map((name) => ({
      id: stableLocalId('src', name),
      name,
    }));
  }

  /**
   * Подтянуть локальный контекст вокруг файла:
   * — скачано с релиза → мета тайтла;
   * — группа в библиотеке → наследование / вывод из папок;
   * — одиночный dump → имя файла + папки.
   */
  async function loadLocalContextForFile(filePath: string): Promise<void> {
    const rId = positiveId(watchState.releaseId);
    if (rId != null) {
      await loadDownloadedEpisodes();
      if (downloadedEpisodes.some((d) => d.filePath === filePath)) {
        applyLocalSelectionFromDownloads();
        return;
      }
    }

    try {
      const lib = await window.electron?.listDownloadLibrary?.();
      if (Array.isArray(lib)) {
        for (const g of lib as Array<{
          name?: string;
          releaseId?: number | null;
          releaseTitle?: string;
          dubberName?: string;
          sourceName?: string;
          dubberId?: number | null;
          sourceId?: number | null;
          files?: Array<{
            path: string;
            name?: string;
            episodePosition?: number | null;
            dubberName?: string;
            sourceName?: string;
            dubberId?: number | null;
            sourceId?: number | null;
          }>;
        }>) {
          const files = g.files ?? [];
          if (!files.some((f) => f.path === filePath)) continue;

          const linkedId = Number(g.releaseId);
          watchState.releaseId = Number.isFinite(linkedId) && linkedId > 0 ? String(linkedId) : '';
          if (g.releaseTitle?.trim()) watchState.title = g.releaseTitle.trim();

          downloadedEpisodes = mapRawDownloadsToItems(files.map((f) => ({
            ...f,
            dubberName: f.dubberName || g.dubberName || '',
            sourceName: f.sourceName || g.sourceName || '',
            dubberId: f.dubberId ?? g.dubberId ?? null,
            sourceId: f.sourceId ?? g.sourceId ?? null,
            folder: g.name,
          })));
          applyLocalSelectionFromDownloads();
          return;
        }
      }
    } catch { /* fall through */ }

    watchState.releaseId = '';
    const inferred = inferLocalNamesFromPath(filePath);
    const base = fileBaseName(filePath);
    downloadedEpisodes = [{
      episodePosition: episodeIndex(watchState.ep) ?? 0,
      filePath,
      label: base,
      name: base,
      dubberName: (inferred.dub || 'Локальные').trim() || 'Локальные',
      sourceName: (inferred.src || 'Файл').trim() || 'Файл',
    }];
    applyLocalSelectionFromDownloads();
  }

  const prevEpisodePosition = $derived.by(() => {
    if (!isLocalPlaybackMode) {
      const target = watchState.ep - 1;
      if (target < 0 || episodes.length === 0) return null;
      return episodes.some((e) => e.position === target) ? target : null;
    }
    const available = downloadedPositions.filter((position) => position < watchState.ep);
    return available.length > 0 ? available[available.length - 1] : null;
  });
  const nextEpisodePosition = $derived.by(() => {
    if (!isLocalPlaybackMode) {
      const target = watchState.ep + 1;
      // Пустой список ≠ «следующая точно есть» — иначе превью «Следующая N» на последней серии.
      if (episodes.length === 0) return null;
      return episodes.some((e) => e.position === target) ? target : null;
    }
    return downloadedPositions.find((position) => position > watchState.ep) ?? null;
  });
  const hasPrevEp = $derived(prevEpisodePosition != null);
  const hasNextEp = $derived(nextEpisodePosition != null);

  /** Превью следующей серии: прелоад заранее, показ за 20с до конца, с 6:20. */
  const NEXT_PREVIEW_PRELOAD_REMAINING = 90;
  const NEXT_PREVIEW_SHOW_REMAINING = 20;
  const NEXT_PREVIEW_BUFFER_AT = 6 * 60;
  const NEXT_PREVIEW_PLAY_AT = 6 * 60 + 20;

  const tvMode = isTvMode();
  // null while resolving, zero for the first frame, otherwise the requested time.
  let startupTarget = $state<number | null>(null);
  const playerStarting = $derived(player.loadState !== 'error' &&
    (player.loadState === 'loading' || player.switching || startupTarget !== null));

  // Keep retry and source selection accessible if the initial seek never completes.
  $effect(() => {
    const target = startupTarget;
    if (target === null) return;
    const url = player.playUrl;
    const timer = setTimeout(() => {
      if (startupTarget === target && player.playUrl === url) {
        showPlayerError(core.origEpUrl, 'Видео не загрузилось. Повторите попытку или смените источник.');
      }
    }, 25000);
    return () => clearTimeout(timer);
  });

  let nextPreviewUrl = $state('');
  let nextPreviewReady = $state(false);
  let nextPreviewDismissed = $state(false);
  let nextPreviewGen = 0;
  let nextPreviewForEp = 0;

  const episodeRemaining = $derived.by(() => {
    const dur = player.duration;
    const t = player.currentTime;
    if (!(dur > 30) || !Number.isFinite(t)) return Infinity;
    return Math.max(0, dur - t);
  });

  const nextPreviewEp = $derived(nextEpisodePosition);

  function displayNumberForPosition(pos: number | null | undefined): number | null {
    if (pos == null || !Number.isFinite(pos)) return null;
    const hit = episodes.find((e) => e.position === pos);
    return episodeDisplayNumber(hit ?? { position: pos, name: null }, episodes);
  }

  const nextPreviewDisplayEp = $derived(displayNumberForPosition(nextPreviewEp));

  const nextPreviewCanRun = $derived(
    !inLobby
    && player.useVideo
    && !playerStarting
    && player.loadState === 'ready'
    && hasNextEp
    && nextPreviewEp != null
    && episodeRemaining <= NEXT_PREVIEW_PRELOAD_REMAINING,
  );

  // Плашка по таймеру — не ждём HLS превью (иначе её часто нет до конца серии)
  const nextPreviewVisible = $derived(
    !inLobby
    && player.useVideo
    && !playerStarting
    && player.loadState === 'ready'
    && hasNextEp
    && nextPreviewEp != null
    && !nextPreviewDismissed
    && episodeRemaining <= NEXT_PREVIEW_SHOW_REMAINING,
  );

  const nextPreviewCountdownPct = $derived.by(() => {
    if (!nextPreviewVisible) return 0;
    const span = NEXT_PREVIEW_SHOW_REMAINING;
    const rem = episodeRemaining;
    if (!(span > 0)) return 0;
    return Math.min(100, Math.max(0, ((span - rem) / span) * 100));
  });

  let autoNextFired = false;
  /** Серия, с которой уже ушли автопереходом — пока видео «на конце», не каскадить дальше */
  let autoNextFromEp = 0;

  function goToNextEpisodeAuto() {
    if (inLobby || inLobbyRoom()) return;
    if (playerStarting || player.loadState !== 'ready') return;
    if (autoNextFired) return;
    const fromEp = watchState.ep;
    if (autoNextFromEp === fromEp) return;
    // Защита от каскада: только реально у конца текущего ролика
    const dur = player.duration;
    const t = player.currentTime;
    if (!(dur > 30) || !Number.isFinite(t) || t < dur - 1.25) return;

    const target = nextEpisodePosition;
    if (target != null) {
      autoNextFired = true;
      autoNextFromEp = fromEp;
      nextPreviewDismissed = true;
      dismissSkipUiOnly();
      try { videoEl?.pause(); } catch { /* ignore */ }
      player.switching = true;
      goToEpisode(target, { initialPaused: false });
      return;
    }
    if (nextEpAltDub) {
      autoNextFired = true;
      autoNextFromEp = fromEp;
      nextPreviewDismissed = true;
      dismissSkipUiOnly();
      try { videoEl?.pause(); } catch { /* ignore */ }
      player.switching = true;
      goToNextEpisodeInAltDub(nextEpAltDub, false);
    }
  }

  $effect(() => {
    // Таймер превью / конец ролика — ровно +1 серия, без каскада
    if (inLobby || playerStarting) return;
    if (!player.useVideo || player.loadState !== 'ready') return;
    if (player.paused) return;
    if (episodeRemaining > 0.35) return;
    if (nextEpisodePosition == null && !nextEpAltDub) return;
    goToNextEpisodeAuto();
  });

  $effect(() => {
    // Разрешаем следующий автопереход только когда новая серия уже точно не «на конце»
    if (playerStarting || player.loadState !== 'ready') return;
    if (episodeRemaining > 8) {
      autoNextFired = false;
      autoNextFromEp = 0;
    }
  });

  function resetNextPreview() {
    nextPreviewGen++;
    nextPreviewUrl = '';
    nextPreviewReady = false;
    nextPreviewDismissed = false;
    nextPreviewForEp = 0;
    // autoNextFired / autoNextFromEp специально НЕ сбрасываем здесь —
    // иначе при goToEpisode(ep+1) старый currentTime≈duration снова триггерит 8, 9, 10…
  }

  async function ensureNextPreviewPreload() {
    const ep = nextPreviewEp;
    if (ep == null) return;
    if (nextPreviewUrl && nextPreviewForEp === ep) return;
    const rId = positiveId(watchState.releaseId);
    const sId = positiveId(watchState.sourceId);
    const api = (window as any).anixApi?.release;
    const gen = ++nextPreviewGen;
    nextPreviewReady = false;
    nextPreviewUrl = '';
    nextPreviewForEp = ep;

    try {
      if (isLocalPlaybackMode) {
        const dl = localScopeEpisodes.find((d) => d.episodePosition === ep)
          ?? downloadedEpisodes.find((d) =>
            d.episodePosition === ep
            && (!watchState.dubberName || d.dubberName === watchState.dubberName)
            && (!watchState.sourceName || d.sourceName === watchState.sourceName),
          );
        if (!dl?.filePath || gen !== nextPreviewGen) return;
        const url = pathToLocalMediaUrl(dl.filePath);
        if (!url || gen !== nextPreviewGen) return;
        nextPreviewUrl = url;
        return;
      }

      if (!api?.getEpisode || rId == null || sId == null) return;
      const res = await api.getEpisode(rId, sId, ep);
      if (gen !== nextPreviewGen) return;
      const episode = res?.episode;
      if (!episode?.url) return;
      // Как основной плеер: iframe тоже резолвим в прямой поток
      const resolved = await core.resolve(episode.url, !!episode.iframe);
      if (gen !== nextPreviewGen) return;
      if (!resolved.useVideo || !resolved.playUrl) return;
      const map = resolved.qualityMap ?? {};
      const lowest = pickLowestQuality(map);
      const url = (lowest && map[lowest]) || resolved.playUrl;
      if (!url || gen !== nextPreviewGen) return;
      nextPreviewUrl = url;
    } catch {
      if (gen === nextPreviewGen) {
        nextPreviewUrl = '';
        nextPreviewReady = false;
      }
    }
  }

  $effect(() => {
    // Сброс при смене серии
    const ep = watchState.ep;
    void ep;
    resetNextPreview();
  });

  $effect(() => {
    if (tvMode || !nextPreviewCanRun) return;
    void ensureNextPreviewPreload();
  });

  /** Следующая серия недоступна в текущей озвучке, но есть в другой — самая популярная по view_count */
  let nextEpAltDub = $state<NextEpAltDub | null>(null);
  let nextEpAltGen = 0;

  function isVoiceoverDub(d: DubberItem): boolean {
    return !(d.type === 1 || /субтитр/i.test(d.name));
  }

  async function refreshNextEpisodeAlternative() {
    const gen = ++nextEpAltGen;
    if (isLocalPlaybackMode) {
      nextEpAltDub = null;
      return;
    }
    const nextEp = watchState.ep + 1;
    const rId = positiveId(watchState.releaseId);
    const currentDubId = watchState.dubberId;
    const api = (window as any).anixApi?.release;
    if (rId == null || !currentDubId || !api?.getDubbers || !api?.getDubberSources || !api?.getEpisode) {
      if (gen === nextEpAltGen) nextEpAltDub = null;
      return;
    }
    if (episodes.length === 0) {
      if (gen === nextEpAltGen) nextEpAltDub = null;
      return;
    }
    if (episodes.some(e => e.position === nextEp)) {
      if (gen === nextEpAltGen) nextEpAltDub = null;
      return;
    }
    try {
      const res = await api.getDubbers(rId);
      if (gen !== nextEpAltGen) return;
      const all = (res?.types ?? []).filter((d: DubberItem) => isVoiceoverDub(d) && !isDubberBlacklisted(d.name));
      type Cand = { dub: DubberItem; sourceId: number; sourceName: string };
      const candidates: Cand[] = [];
      await Promise.all(
        all
          .filter((d: DubberItem) => String(d.id) !== currentDubId)
          .map(async (dub: DubberItem) => {
            try {
              for (const src of await listPlayableDubberSources(rId, dub.id)) {
                const epRes = await api.getEpisode(rId, src.id, nextEp);
                if (epRes?.episode?.url) {
                  candidates.push({ dub, sourceId: src.id, sourceName: src.name });
                  return;
                }
              }
            } catch {
              /* skip */
            }
          }),
      );
      if (gen !== nextEpAltGen) return;
      if (candidates.length === 0) {
        nextEpAltDub = null;
        return;
      }
      candidates.sort((a, b) => (b.dub.view_count ?? 0) - (a.dub.view_count ?? 0));
      const best = candidates[0];
      nextEpAltDub = {
        targetEp: nextEp,
        dubber: best.dub,
        sourceId: best.sourceId,
        sourceName: best.sourceName,
      };
    } catch {
      if (gen === nextEpAltGen) nextEpAltDub = null;
    }
  }

  $effect(() => {
    const _ = watchState.ep;
    const __ = watchState.dubberId;
    const ___ = watchState.releaseId;
    const ____ = episodes.length;
    const _____ = episodes.map(e => e.position).join(',');
    void refreshNextEpisodeAlternative();
  });

  // ── DOM refs ───────────────────────────────────────────────────────────────
  let playerWrapEl: HTMLElement;
  // svelte-ignore non_reactive_update
  let videoEl: HTMLVideoElement;
  let sourceWaiting = $state(false);
  let sourceWaitTimer: ReturnType<typeof setTimeout> | undefined;
  function clearSourceWait() {
    clearTimeout(sourceWaitTimer);
    sourceWaitTimer = undefined;
    sourceWaiting = false;
  }
  function onSourceWait() {
    if (!inLobby || playerStarting || sourceWaitTimer != null) return;
    sourceWaitTimer = setTimeout(() => {
      sourceWaitTimer = undefined;
      sourceWaiting = !!videoEl && !videoEl.paused && videoEl.readyState < 3;
    }, 500);
  }
  $effect(() => {
    if (!inLobby || playerStarting) clearSourceWait();
    return clearSourceWait;
  });
  let sourceStartedAt = 0;
  let lastSourceKey = '';
  $effect(() => {
    if (!inLobby || !lobby.roomCode) {
      lastSourceKey = '';
      sourceStartedAt = 0;
      return;
    }
    const state = !watchState.releaseId ? 'idle' : player.loadState === 'error' ? 'error'
      : playerStarting ? 'loading' : (player.reconnecting || sourceWaiting) ? 'buffering'
      : player.loadState === 'ready' ? 'ready' : 'idle';
    const key = [lobby.roomCode, watchState.releaseId, watchState.sourceId, watchState.ep, state].join(':');
    if (lastSourceKey === key) return;
    lastSourceKey = key;
    if (state === 'loading') sourceStartedAt = performance.now();
    const ms = state === 'ready' && sourceStartedAt ? Math.round(performance.now() - sourceStartedAt) : undefined;
    if (state !== 'loading') sourceStartedAt = 0;
    if (isElectronStandalone && window.electron?.lobbySourceStatus) window.electron.lobbySourceStatus({ state, ms });
    else window.dispatchEvent(new CustomEvent('lobby:sourceStatus', { detail: { state, ms } }));
  });
  // svelte-ignore non_reactive_update
  let canvasEl: HTMLCanvasElement;
  // svelte-ignore non_reactive_update
  let iframeEl: HTMLIFrameElement;

  // ── Overlay idle-hide ──────────────────────────────────────────────────────
  const IDLE_MS = 3000;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPointerPosition: { x: number; y: number } | null = null;

  function chromeHideBlocked(): boolean {
    if (popoverType != null) return true;
    // Автоскип держит хром, пока висит промпт опенинга/эндинга
    if (skipPromptVisible && skipAutoPref === 'auto') return true;
    return false;
  }

  function showOverlay() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    player.overlayVisible = true;
  }
  let idleTimerArmed = false;
  function scheduleHide() {
    idleTimerArmed = false;
    if (chromeHideBlocked()) {
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      player.overlayVisible = true;
      return;
    }
    if (idleTimer) clearTimeout(idleTimer);
    idleTimerArmed = true;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      idleTimerArmed = false;
      if (chromeHideBlocked()) {
        player.overlayVisible = true;
        return;
      }
      player.overlayVisible = false;
    }, IDLE_MS);
  }

  function onPointerLeaveWindow(e?: Event) {
    if (chromeHideBlocked()) return;
    // В Electron наведение на `-webkit-app-region: drag` в шапке генерирует `mouseleave`
    // с координатами внутри верхней зоны окна — в этот момент интерфейс скрывать нельзя.
    if (e instanceof MouseEvent) {
      const topBar = playerWrapEl?.querySelector('.watch-page__top-bar') as HTMLElement | null;
      const topZoneBottom = topBar ? Math.max(96, topBar.getBoundingClientRect().bottom + 8) : 96;
      const insideDragZone =
        e.clientX > 2
        && e.clientX < window.innerWidth - 2
        && e.clientY > 2
        && e.clientY <= topZoneBottom;
      if (insideDragZone) {
        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
        player.overlayVisible = true;
        return;
      }
    }
    hideNow();
  }
  function hideNow() {
    if (chromeHideBlocked()) return;
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    player.overlayVisible = false;
  }
  function showAndSchedule() { showOverlay(); scheduleHide(); }

  function onPointerActivity(e: Event) {
    if (e instanceof PointerEvent && e.pointerType === 'touch' && e.type === 'pointermove') return;
    if (e instanceof PointerEvent && e.type === 'pointermove') {
      const { clientX: x, clientY: y } = e;
      if (lastPointerPosition?.x === x && lastPointerPosition.y === y) return;
      lastPointerPosition = { x, y };
    }
    showAndSchedule();
  }

  function onPlayerEnter(e: MouseEvent) {
    lastPointerPosition = { x: e.clientX, y: e.clientY };
    showAndSchedule();
  }

  $effect(() => {
    if (popoverType != null) {
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      player.overlayVisible = true;
    }
  });

  /** После смены серии / seek из зоны автоскипа — снова запускаем idle-hide. */
  let wasChromeHideBlocked = true;
  $effect(() => {
    const blocked = chromeHideBlocked() || player.switching || player.loadState !== 'ready';
    const leftBlock = wasChromeHideBlocked && !blocked;
    wasChromeHideBlocked = blocked;
    if (!leftBlock) return;
    if (!player.overlayVisible) return;
    scheduleHide();
  });

  $effect(() => {
    const active = player.overlayVisible
      && !player.paused
      && player.loadState === 'ready'
      && !player.switching
      && !chromeHideBlocked();
    if (!active) return;
    untrack(() => {
      if (!idleTimerArmed) scheduleHide();
    });
  });

  function bindCoreEls() {
    core.video = videoEl ?? null;
    core.canvas = tvMode ? null : canvasEl
      ?? (playerWrapEl?.querySelector('.watch-page__upscale-canvas') as HTMLCanvasElement | null)
      ?? null;
    core.iframe = iframeEl ?? null;
    fluo.bind({ video: videoEl ?? null, core });
    fluo.setContent({
      releaseId: String(watchState.releaseId ?? ''),
      sourceId: String(watchState.sourceId ?? ''),
      ep: String(watchState.ep ?? ''),
      dubberId: watchState.dubberId || undefined,
      title: watchState.title || '',
      sourceName: watchState.sourceName || '',
    }, { origin: 'system' });
    if (videoEl && player.useVideo && needsWebAudio()) {
      // Всегда цепляем Web Audio (хотя бы passthrough), иначе mute/volume на <video> ломаются.
      void core.surround.setEqGains(player.eqGains).then(() =>
        core.surround.setEqLevel(player.eqLevel).then(() =>
          core.surround.setMode(player.surroundMode).then(() =>
            core.surround.attach(videoEl).then(() => applyVolumeToMedia()),
          ),
        ),
      );
    }
  }

  /** Снять постер/«Загрузка…» и показать кадр. Плашку ошибки убираем только если серия реально идёт. */
  function revealPlayerMedia() {
    if (player.useVideo) {
      if (startupTarget === null && player.switching && !isLocalPlaybackMode) return;
      if (startupTarget !== null) {
        const v = videoEl;
        if (!v || v.seeking || v.readyState < 2 || !v.videoWidth) return;
        const target = Number.isFinite(v.duration) ? Math.min(startupTarget, v.duration) : startupTarget;
        if (!inLobbyRoom() && target > 0 && v.currentTime + 0.75 < target) return;
        startupTarget = null;
        seedPlayerTimeFromVideo();
        showOverlay();
        if (!inLobbyRoom() && !isLocalPlaybackMode) void prefetchNearby();
        if (!tvMode && watchState.releaseId && posterReleaseId !== String(watchState.releaseId)) {
          void loadReleasePoster(String(watchState.releaseId));
        }
      }
    }
    player.switching = false;
    if (reconnectUiTimer != null) {
      clearTimeout(reconnectUiTimer);
      reconnectUiTimer = null;
    }
    player.reconnecting = false;
    if (player.loadState === 'error') {
      const v = videoEl;
      const live = !!(player.useVideo && v && (
        mediaHasRenderableFrame(v)
        || (v.readyState >= 2 && (v.currentTime > 0.1 || (Number.isFinite(v.duration) && v.duration > 1)))
      ));
      if (!live) return;
      player.loadState = 'ready';
      player.errorText = '';
      playbackAlt = null;
      scheduleHide();
      return;
    }
    if (player.loadState === 'loading') player.loadState = 'ready';
    applyLobbyJoinSeekIfNeeded();
    scheduleHide();
  }

  function mediaHasRenderableFrame(el: HTMLVideoElement | null | undefined): boolean {
    if (!el) return false;
    return el.readyState >= 2 || (!el.paused && !el.ended && el.readyState >= 1);
  }

  let upscaleStartGen = 0;
  let upscaleHoldForNewFrame = false;
  let upscaleCanvasEpoch = $state(0);
  let upscaleRestartTimer: ReturnType<typeof setTimeout> | 0 = 0;
  let upscaleRestartTries = 0;

  function clearUpscaleRestartTimer() {
    if (upscaleRestartTimer) {
      clearTimeout(upscaleRestartTimer);
      upscaleRestartTimer = 0;
    }
  }

  function holdUpscaleForNewSource(_expectTime = 0) {
    if (!player.upscaleEnabled || !isGpuAvailable()) return;
    upscaleHoldForNewFrame = true;
    clearUpscaleRestartTimer();
    stopUpscale();
  }

  core.upscale.onFailure = () => {
    player.upscaleCanvasOn = false;
  };

  function stopUpscale() {
    upscaleStartGen++;
    bindCoreEls();
    core.stopUpscale();
    player.upscaleCanvasOn = false;
    upscaleCanvasEpoch += 1;
  }

  async function startUpscale() {
    bindCoreEls();
    const gen = ++upscaleStartGen;
    if (!player.upscaleEnabled || !isGpuAvailable()) {
      if (gen === upscaleStartGen) stopUpscale();
      return;
    }
    if (!player.useVideo) return;
    await tick();
    if (gen !== upscaleStartGen) return;
    bindCoreEls();
    const video = core.video;
    const canvas = core.canvas;
    if (!video || !canvas) return;
    // Пока нет стабильных кадров — не трогаем UI (иначе чёрный canvas мигает поверх видео).
    if (video.videoWidth < 2 || video.videoHeight < 2) return;
    if (video.readyState < video.HAVE_CURRENT_DATA) return;

    // Уже активен с тем же mode/target/aspect/буфером — не рестартим (пауза/play).
    const wantH = anime4kTargetHeight(player.upscaleTargetRes);
    const layout = core.upscale.desiredLayout({
      video,
      canvas,
      aspectRatio: player.aspectRatio,
      targetHeight: wantH,
      pixelRatio: 1,
    });
    if (
      core.upscale.active
      && player.upscaleCanvasOn
      && layout
      && core.upscale.matchesConfig(
        video.videoWidth,
        video.videoHeight,
        player.upscaleMode,
        wantH,
        player.aspectRatio,
        layout.bufferW,
        layout.bufferH,
      )
    ) {
      core.upscale.applyCssLayout(layout, canvas, player.aspectRatio);
      return;
    }

    // The native video stays underneath until the first GPU frame has completed.
    player.upscaleCanvasOn = false;
    const ok = await core.startUpscale(
      player.upscaleEnabled,
      player.upscaleMode,
      player.aspectRatio,
      wantH,
    );
    if (gen !== upscaleStartGen) return;
    player.upscaleCanvasOn = ok && core.upscale.active;
  }

  /** После смены src всегда заново поднять Anime4K. Не блокируем start флагом hold. */
  function scheduleUpscaleRestart() {
    if (!player.upscaleEnabled || !isGpuAvailable() || !player.useVideo) {
      upscaleHoldForNewFrame = false;
      revealPlayerMedia();
      return;
    }
    revealPlayerMedia();
    upscaleHoldForNewFrame = false;
    if (upscaleRestartTimer || core.upscale.lastError) return;
    upscaleRestartTries = 0;
    const attempt = () => {
      upscaleRestartTimer = 0;
      if (!player.upscaleEnabled || !isGpuAvailable() || !player.useVideo) return;
      const v = videoEl;
      if (!v || v.seeking || v.videoWidth < 2 || v.readyState < v.HAVE_CURRENT_DATA) {
        if (upscaleRestartTries++ < 50) {
          upscaleRestartTimer = window.setTimeout(attempt, 100);
        }
        return;
      }
      void startUpscale().then(() => {
        if (core.upscale.lastError || (core.upscale.active && player.upscaleCanvasOn)) return;
        if (upscaleRestartTries++ < 12) {
          upscaleRestartTimer = window.setTimeout(attempt, 300);
        }
      });
    };
    // Даем декодеру/HLS стабилизироваться перед тяжёлым WebGPU.
    upscaleRestartTimer = window.setTimeout(attempt, 450);
  }

  function restartUpscaleIfFrameSizeChanged() {
    if (!player.upscaleEnabled || !isGpuAvailable() || !videoEl) return;
    const w = videoEl.videoWidth;
    const h = videoEl.videoHeight;
    if (w < 2 || h < 2) return;
    if (core.upscale.active && core.upscale.inputWidth === w && core.upscale.inputHeight === h) return;
    upscaleHoldForNewFrame = false;
    scheduleUpscaleRestart();
  }

  /** Счётчик тиков rAF, когда canvas апскейла реально показан (прокси «кадров вывода») */
  let debugCanvasRafTicks = 0;

  function buildDebugHud(): string {
    const v = videoEl;
    if (!v) return '';
    const lines: string[] = [];
    const vw = v.videoWidth || 0;
    const vh = v.videoHeight || 0;
    const cw = Math.round(v.clientWidth);
    const ch = Math.round(v.clientHeight);
    lines.push(`Поток: ${vw}×${vh} · окно: ${cw}×${ch}`);
    const hls = (v as any)._hls as { levels?: Array<{ bitrate?: number; width?: number; height?: number }>; currentLevel?: number; loadLevel?: number } | undefined;
    if (hls?.levels?.length) {
      const ci = typeof hls.currentLevel === 'number' ? hls.currentLevel : -1;
      const loadLevel = typeof hls.loadLevel === 'number' ? hls.loadLevel : -1;
      const li = ci >= 0 ? ci : (loadLevel >= 0 ? loadLevel : -1);
      const lv = li >= 0 ? hls.levels[li] : null;
      if (lv) {
        const kbps = Math.round((lv.bitrate || 0) / 1000);
        lines.push(`HLS: ${kbps} kb/s · ${lv.width}×${lv.height} · ур. ${li}/${hls.levels.length - 1}${ci < 0 ? ' (auto)' : ''}`);
      } else {
        lines.push(`HLS: уровни ${hls.levels.length} · auto`);
      }
    }
    try {
      const q = (v as any).getVideoPlaybackQuality?.() as
        | { totalVideoFrames?: number; droppedVideoFrames?: number }
        | undefined;
      if (q && (q.totalVideoFrames != null || q.droppedVideoFrames != null)) {
        lines.push(`Кадры видео (decode): ${q.totalVideoFrames ?? '—'} · потери ${q.droppedVideoFrames ?? 0}`);
      }
    } catch {
      /* optional API */
    }
    if (canvasEl && player.upscaleCanvasOn && core.upscale.active) {
      lines.push(`Кадры вывода (canvas rAF): ${debugCanvasRafTicks}`);
    }
    const buf = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
    const dur = v.duration && isFinite(v.duration) ? v.duration : 0;
    const bufPct = dur > 0 ? Math.round((buf / dur) * 100) : 0;
    lines.push(`Буфер: ~${bufPct}% · ${v.paused ? 'пауза' : 'воспроизведение'} · ×${v.playbackRate.toFixed(2)}`);
    lines.push(`Состояние: readyState ${v.readyState} · network ${v.networkState}`);
    if (tvMode) return lines.join('\n');
    if (player.upscaleEnabled && isGpuAvailable() && canvasEl && player.upscaleCanvasOn && core.upscale.active) {
      lines.push(`Anime4K: активен · ${player.upscaleType} · canvas ${canvasEl.width}×${canvasEl.height}`);
    } else if (player.upscaleEnabled && isGpuAvailable()) {
      const err = core.upscale.lastError.trim();
      lines.push(
        err
          ? `Anime4K: ошибка · ${player.upscaleType} — ${err.slice(0, 120)}`
          : `Anime4K: запуск… · ${player.upscaleType}`,
      );
    } else {
      lines.push(`Anime4K: ${isGpuAvailable() ? 'выкл' : 'нет WebGPU'} · ${player.upscaleType}`);
    }
    lines.push(`WebGPU: ${isGpuAvailable() ? 'да' : 'нет'} · DPR ${typeof window !== 'undefined' ? window.devicePixelRatio : 1}`);
    return lines.join('\n');
  }

  let debugHudText = $state('');
  $effect(() => {
    if (!player.debugOverlay || !player.useVideo) {
      debugHudText = '';
      debugCanvasRafTicks = 0;
      return;
    }
    let rafId = 0;
    let alive = true;
    const rafStep = () => {
      if (!alive) return;
      rafId = requestAnimationFrame(() => {
        if (!alive) return;
        if (canvasEl && !canvasEl.hidden && core.upscale.active) debugCanvasRafTicks++;
        rafStep();
      });
    };
    if (!tvMode) rafStep();
    const id = window.setInterval(() => { debugHudText = buildDebugHud(); }, tvMode ? 1000 : 300);
    debugHudText = buildDebugHud();
    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      window.clearInterval(id);
    };
  });

  // ── Sync state ─────────────────────────────────────────────────────────────
  let isApplyingSync   = false;
  let applySyncTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingSync: any = null;
  let preventAutoPause = false;
  let episodeLoadGen   = 0;
  /** Локальная смена качества/источника: игнорировать remote pause, иначе кадр замирает. */
  let localMediaSwap = false;
  /** Barrier-sync в окне плеера (WS в main — локальный флаг для sync_ready). */
  let lobbyBarrierPending = false;
  /** Зеркало main barrier — приходит по IPC (fluo.sync живёт в main). */
  let lobbySyncAwaiting = false;
  let pendingBarrierPlayback: Record<string, unknown> | null = null;
  /** Позиция комнаты, которую нужно догнать после join (пока видео грузится). */
  let lobbyJoinSeek: number | null = null;
  /** Последнее намерение play/pause в лобби — чтобы video-события не слали эхо. */
  let lastLobbyPausedIntent: boolean | null = null;

  function needsLobbySyncReady(): boolean {
    return lobbyBarrierPending || lobbySyncAwaiting || isLobbyAwaitingPlayerSync();
  }

  function barrierTargetTime(): number | undefined {
    const p = pendingBarrierPlayback;
    return p && typeof p.currentTime === 'number' ? p.currentTime : undefined;
  }

  function maybeArmLobbySyncAfterLoad(playback?: Record<string, unknown> | null): void {
    if (!inLobbyRoom() || !needsLobbySyncReady()) return;
    if (player.loadState === 'error') {
      releaseLobbySyncAfterPlaybackError();
      return;
    }
    const ct = playback && typeof playback.currentTime === 'number'
      ? playback.currentTime
      : barrierTargetTime();
    queueMicrotask(() => armLobbyPlayerSyncedOnce(ct));
  }

  function inLobbyRoom(): boolean {
    return inLobby || !!getCurrentRoomId();
  }

  // ── Where the user stopped (solo only, a room owns the position) ───────────
  const resume = new WatchResume();
  /** The player was told where to start (deep link, room join). */
  let startsElsewhereOnce = initialSeek != null;

  const progressKey = $derived.by(() => {
    if (isLocalPlaybackMode) return '';
    const rId = positiveId(watchState.releaseId);
    const ep = episodeIndex(watchState.ep);
    return rId != null && ep != null ? `${rId}:${ep}` : '';
  });

  function progressContext() {
    return {
      release_id: positiveId(watchState.releaseId) ?? 0,
      episode_position: episodeIndex(watchState.ep) ?? 0,
      source_id: positiveId(watchState.sourceId),
      source_name: watchState.sourceName || null,
      dubber_id: positiveId(watchState.dubberId),
      dubber_name: watchState.dubberName || null,
    };
  }

  $effect(() => {
    const key = progressKey;
    untrack(() => {
      const rId = positiveId(watchState.releaseId) ?? 0;
      const ep = episodeIndex(watchState.ep) ?? 0;
      resume.openEpisode(key, rId, ep, {
        room: inLobbyRoom() || !!initialLobbyCode || initialLobbyIdle || params.get('applyRoomPlayback') === '1',
        startsElsewhere: startsElsewhereOnce,
      });
      startsElsewhereOnce = false;
    });
  });

  $effect(() => {
    if (inLobby) untrack(() => resume.enterRoom());
  });

  async function resolveStartPosition(ep: number, seek?: number) {
    const gen = episodeLoadGen;
    if (inLobbyRoom() || initialLobbyCode || initialLobbyIdle || params.get('applyRoomPlayback') === '1') return seek;
    watchState.ep = ep;
    await tick(); // Start the lookup for the actual episode, including film position 0.
    if (gen !== episodeLoadGen) return;
    if (seek && seek > 0) {
      resume.skipLookup();
      return seek;
    }
    return (await resume.takeStartPosition(progressKey)) ?? seek;
  }

  function trackWatchProgress(v: HTMLVideoElement) {
    if (playerStarting) return;
    resume.track(progressContext(), v.currentTime, v.duration, {
      solid: !inLobbyRoom() && !player.switching && !localMediaSwap && player.useVideo && player.loadState === 'ready',
      playing: !v.paused,
    });
  }

  function rememberLobbyJoinSeek(t: unknown): void {
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 1) return;
    lobbyJoinSeek = t;
  }

  function applyLobbyJoinSeekIfNeeded(): boolean {
    const t = lobbyJoinSeek;
    const v = videoEl;
    if (t == null || !v || v.readyState < 1) return false;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
    const target = dur != null ? Math.min(t, Math.max(0, dur - 0.25)) : t;
    if (Math.abs(v.currentTime - target) <= 1.15) {
      lobbyJoinSeek = null;
      return true;
    }
    isApplyingSync = true;
    preventAutoPause = true;
    fluo.setProgress(target, { origin: 'sync' });
    try { v.currentTime = target; } catch { /* ignore */ }
    if (applySyncTimer) clearTimeout(applySyncTimer);
    applySyncTimer = window.setTimeout(() => {
      isApplyingSync = false;
      preventAutoPause = false;
      applySyncTimer = null;
    }, 900);
    return true;
  }

  /** Снимок комнатного playback до смены озвучки/серии — чтобы игнорировать sync_resume с устаревшим состоянием сервера (до changeEpisode). */
  type LobbyStaleSnap = { releaseId: string; sourceId: string; ep: number; dubberId: string };
  let lobbyStalePlaybackBeforeSwitch: LobbyStaleSnap | null = null;

  function lobbyCaptureStalePlaybackSnapshot(): void {
    if (!inLobbyRoom()) {
      lobbyStalePlaybackBeforeSwitch = null;
      return;
    }
    lobbyStalePlaybackBeforeSwitch = {
      releaseId: String(watchState.releaseId),
      sourceId: String(watchState.sourceId),
      ep: Number(watchState.ep),
      dubberId: String(watchState.dubberId || ''),
    };
  }

  function lobbyPlaybackMatchesStaleSnap(p: Record<string, unknown>, s: LobbyStaleSnap): boolean {
    return (
      String(p.releaseId ?? '') === s.releaseId &&
      String(p.sourceId ?? '') === s.sourceId &&
      Number(p.ep) === s.ep &&
      String(p.dubberId ?? '') === s.dubberId
    );
  }

  type LobbyWaitOverlay = {
    mode: 'peer' | 'localBuffering';
    login?: string;
    avatar?: string | null;
    peerId?: string | null;
  } | null;
  let lobbyWaitOverlay = $state<LobbyWaitOverlay>(null);

  const VOLUME_KEY = 'anixapp_player_volume';
  const RATE_KEY = 'anixapp_player_playback_rate';

  function readStoredPlaybackRate(): number {
    try {
      const raw = localStorage.getItem(RATE_KEY);
      const n = raw != null ? Number(raw) : NaN;
      if (!isNaN(n)) return clampPlaybackRate(n);
    } catch {}
    return DEFAULT_PLAYBACK_RATE;
  }

  function writeStoredPlaybackRate(rate: number) {
    try { localStorage.setItem(RATE_KEY, String(clampPlaybackRate(rate))); } catch {}
  }

  function getPlaybackPayload() {
    return {
      releaseId:   watchState.releaseId,
      sourceId:    watchState.sourceId,
      ep:          String(watchState.ep),
      dubberId:    watchState.dubberId || undefined,
      dubberName:  watchState.dubberName || undefined,
      title:       watchState.title,
      sourceName:  watchState.sourceName,
      posterUrl:   posterUrl || undefined,
      paused:      videoEl ? videoEl.paused : true,
      currentTime: videoEl && !isNaN(videoEl.currentTime) ? videoEl.currentTime : 0,
      duration:    videoEl && isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : undefined,
    };
  }

  // ── Discord: сверка времени ────────────────────────────────────────────────
  // Discord ведёт таймер сам от последней присланной позиции. Если после этого видео
  // буферизуется или играет не на 1×, таймер расходится — тогда позицию шлём заново.
  const PRESENCE_DRIFT_SEC = 2;
  /** Не чаще: Discord принимает около пяти обновлений статуса за 20 с. */
  const PRESENCE_RESYNC_MS = 5000;
  /** Последняя позиция, отправленная в Discord, и когда; null — на паузе (таймера нет). */
  let presenceAnchor: { ct: number; at: number } | null = null;
  let presenceResyncAt = 0;

  function notePresenceSent(p: { paused: boolean; currentTime: number }) {
    presenceAnchor = p.paused ? null : { ct: p.currentTime, at: Date.now() };
  }

  /** Только статус (без action) — главное окно такие сообщения в комнату Fluo не передаёт. */
  function sendPresenceState() {
    const el = (window as any).electron;
    if (!el?.sendPlayerState) return;
    const p = getPlaybackPayload();
    try { el.sendPlayerState(p); } catch { return; }
    notePresenceSent(p);
  }

  function resyncPresenceIfDrifted(v: HTMLVideoElement) {
    if (!presenceAnchor || v.paused || v.seeking || localMediaSwap || player.switching) return;
    const now = Date.now();
    if (now - presenceResyncAt < PRESENCE_RESYNC_MS) return;
    const expected = presenceAnchor.ct + (now - presenceAnchor.at) / 1000;
    if (Math.abs(v.currentTime - expected) < PRESENCE_DRIFT_SEC) return;
    presenceResyncAt = now;
    sendPresenceState();
  }

  /** Ошибка потока: не ждать canplay у скрытого <video>, иначе барьер комнаты стоит до 8–12 с. */
  function releaseLobbySyncAfterPlaybackError() {
    if (!inLobbyRoom()) return;
    pendingSync = null;
    localMediaSwap = false;
    lobbyBarrierPending = false;
    if (applySyncTimer) clearTimeout(applySyncTimer);
    applySyncTimer = window.setTimeout(() => { isApplyingSync = false; applySyncTimer = null; }, 400);
    notifyLobbyPlayerSyncedIfReady();
  }

  /** После seek/load: sync_ready на сервер Fluo (окно плеера без WS — через IPC в главное окно). */
  function notifyLobbyPlayerSyncedIfReady() {
    const ct = videoEl && !isNaN(videoEl.currentTime) ? videoEl.currentTime : undefined;
    const el = (window as any).electron;
    if (el?.lobbyPlayerSynced) {
      logLobbyAction({ origin: 'local', action: 'player.sync_ready', via: 'player' });
      el.lobbyPlayerSynced(ct);
      return;
    }
    if (inLobbyRoom()) {
      logLobbyAction({ origin: 'local', action: 'player.sync_ready', via: 'player' });
      notifyFluoPlayerSynced(ct);
    }
  }

  function armLobbyPlayerSyncedOnce(targetTime?: number) {
    if (player.loadState === 'error' || videoEl?.hidden) {
      releaseLobbySyncAfterPlaybackError();
      return;
    }
    const wantTime = targetTime ?? (videoEl && !isNaN(videoEl.currentTime) ? videoEl.currentTime : undefined);
    const barrierStartedAt = Date.now();

    const markReady = () => {
      if (inLobbyRoom()) {
        localMediaSwap = false;
        lobbyBarrierPending = false;
      }
      if (applySyncTimer) clearTimeout(applySyncTimer);
      applySyncTimer = window.setTimeout(() => { isApplyingSync = false; applySyncTimer = null; }, 400);
      // Catch-up / remote sync, пришедший во время смены качества
      if (pendingSync) applyPendingSync();
      notifyLobbyPlayerSyncedIfReady();
    };

    const attachReadyListeners = (el: HTMLVideoElement) => {
      let fired = false;
      let seekedOk = false;
      let canplayOk = false;
      const tryFire = () => {
        if (fired || !seekedOk || !canplayOk) return;
        if (wantTime != null && Math.abs(el.currentTime - wantTime) > 0.65) return;
        if (Date.now() - barrierStartedAt < 200) return;
        fired = true;
        el.removeEventListener('seeked', onSeeked);
        el.removeEventListener('canplay', onCanplay);
        markReady();
      };
      const onSeeked = () => { seekedOk = true; tryFire(); };
      const onCanplay = () => { canplayOk = true; tryFire(); };
      el.addEventListener('seeked', onSeeked);
      el.addEventListener('canplay', onCanplay);
      if (wantTime != null && Math.abs(el.currentTime - wantTime) <= 0.65) seekedOk = true;
      if (el.readyState >= 3) canplayOk = true;
      window.setTimeout(() => {
        if (!fired) {
          fired = true;
          el.removeEventListener('seeked', onSeeked);
          el.removeEventListener('canplay', onCanplay);
          markReady();
        }
      }, 2500);
    };

    const el = (window as any).electron;
    if (el?.lobbyPlayerSynced && videoEl) {
      attachReadyListeners(videoEl);
      return;
    }
    if (!inLobbyRoom() || !videoEl) return;
    attachReadyListeners(videoEl);
  }

  function notifyLobbyBufferingFromUi() {
    if (!inLobbyRoom()) return;
    const elE = (window as any).electron;
    if (elE?.lobbyNotifyBufferingStart) {
      elE.lobbyNotifyBufferingStart();
      return;
    }
    window.dispatchEvent(new CustomEvent('lobby:bufferingStartFromPlayer'));
  }

  /** После смены качества/источника — догнать живые часы Fluo (не оставаться на savedTime). */
  function requestLobbyCatchUpFromUi() {
    if (!inLobbyRoom()) return;
    const elE = (window as any).electron;
    if (elE?.lobbyRequestCatchUp) {
      elE.lobbyRequestCatchUp();
      return;
    }
    window.dispatchEvent(new CustomEvent('lobby:requestCatchUpFromPlayer'));
  }

  let lobbyLastPlayPauseSentAt = 0;
  let lobbySeekDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lobbyPendingSeekTime: number | null = null;

  function sendToLobby(action: 'play' | 'pause' | 'seek' | 'changeEpisode', ctOverride?: number) {
    const preview = ctOverride !== undefined ? { ...getPlaybackPayload(), currentTime: ctOverride } : getPlaybackPayload();
    if (!String(preview.releaseId ?? '').trim()) return;
    if (action === 'play') lastLobbyPausedIntent = false;
    if (action === 'pause') lastLobbyPausedIntent = true;

    // Анти-спам клавишами в комнате: защищаем всех от дребезга play/pause и шторма seek.
    if (inLobbyRoom()) {
      const now = Date.now();
      if (action === 'play' || action === 'pause') {
        if (now - lobbyLastPlayPauseSentAt < 280) return;
        lobbyLastPlayPauseSentAt = now;
      } else if (action === 'seek') {
        lobbyPendingSeekTime = preview.currentTime;
        if (lobbySeekDebounceTimer) clearTimeout(lobbySeekDebounceTimer);
        lobbySeekDebounceTimer = window.setTimeout(() => {
          lobbySeekDebounceTimer = null;
          const t = lobbyPendingSeekTime;
          lobbyPendingSeekTime = null;
          if (t != null) sendToLobbyImmediate('seek', t);
        }, 220);
        return;
      }
    }
    sendToLobbyImmediate(action, ctOverride);
  }

  function sendToLobbyImmediate(action: 'play' | 'pause' | 'seek' | 'changeEpisode', ctOverride?: number) {
    const preview = ctOverride !== undefined ? { ...getPlaybackPayload(), currentTime: ctOverride } : getPlaybackPayload();
    if (!String(preview.releaseId ?? '').trim()) return;
    const base = preview;
    const p = action === 'play'
      ? { ...base, paused: false }
      : action === 'pause'
        ? { ...base, paused: true }
        : base;

    // Окно плеера Electron не держит Fluo roomId — права проверяет главное окно + сервер.
    const viaElectron = !!(window as any).electron?.sendPlayerState;
    if (!viaElectron && inLobbyRoom()) {
      const allowVotePropose = action === 'changeEpisode'
        && lobby.animeSelectMode === 'vote'
        && lobby.participants.length > 1;
      if (!allowVotePropose && !canLobbyLocalCommand(action, preview)) return;
    }

    if (inLobbyRoom() || viaElectron) {
      logLobbyAction({
        origin: 'local',
        action: `player.${action}`,
        playback: snapshotPlayback(p),
        via: 'player',
      });
    }
    if (viaElectron) {
      (window as any).electron.sendPlayerState({ action, playback: p });
      notePresenceSent(p);
      if (action === 'play' || action === 'pause' || action === 'seek' || action === 'changeEpisode') {
        void publishLobbyPreview(true);
      }
      return;
    }
    if (!inLobbyRoom()) return;
    window.dispatchEvent(new CustomEvent('lobby:playerStateChanged', { detail: { action, playback: p } }));
    if (action === 'play' || action === 'pause' || action === 'seek' || action === 'changeEpisode') {
      void publishLobbyPreview(true);
    }
  }

  let lastLobbyPreviewAt = 0;
  let lobbyPreviewTimer: ReturnType<typeof setInterval> | null = null;

  function captureVideoJpeg(): string | null {
    const v = videoEl;
    if (!v || v.readyState < 2 || v.videoWidth < 16 || v.videoHeight < 16) return null;
    const maxChars = 160_000;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const encode = (width: number, quality: number): string => {
      const height = Math.max(1, Math.round((v.videoHeight / v.videoWidth) * width));
      canvas.width = width;
      canvas.height = height;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(v, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', quality);
    };

    try {
      let w = Math.min(800, v.videoWidth);
      let url = encode(w, 0.78);
      if (url.length > maxChars) url = encode(w, 0.64);
      if (url.length > maxChars) url = encode(Math.round(w * 0.8), 0.7);
      if (url.length > maxChars) return null;
      return url;
    } catch {
      return null;
    }
  }

  async function publishLobbyPreview(force = false): Promise<void> {
    if (tvMode || !inLobbyRoom()) return;
    const now = Date.now();
    if (!force && now - lastLobbyPreviewAt < 4000) return;
    const dataUrl = captureVideoJpeg();
    if (!dataUrl) return;
    lastLobbyPreviewAt = now;
    const duration = videoEl && isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : undefined;
    const el = (window as any).electron;
    if (el?.sendFluoPreview) {
      el.sendFluoPreview({ dataUrl, duration });
      return;
    }
    sendFluoPreviewFrame(dataUrl, duration);
  }

  function startLobbyPreviewLoop(): void {
    stopLobbyPreviewLoop();
    if (tvMode) return;
    lobbyPreviewTimer = setInterval(() => {
      if (!inLobbyRoom()) return;
      if (videoEl && !videoEl.paused) void publishLobbyPreview(false);
    }, 5000);
    void publishLobbyPreview(true);
  }

  function stopLobbyPreviewLoop(): void {
    if (lobbyPreviewTimer) {
      clearInterval(lobbyPreviewTimer);
      lobbyPreviewTimer = null;
    }
  }

  function isSibnetSourceName(name: string): boolean {
    return /sibnet/i.test(name || '');
  }

  async function episodeHasUrl(rId: number, sourceId: number, ep: number): Promise<boolean> {
    const api = (window as any).anixApi?.release;
    if (!api?.getEpisode) return false;
    try {
      const epRes = await api.getEpisode(rId, sourceId, ep);
      return !!epRes?.episode?.url;
    } catch {
      return false;
    }
  }

  async function findPlaybackAlternative(ep: number): Promise<PlaybackAlt | null> {
    const api = (window as any).anixApi?.release;
    const rId = positiveId(watchState.releaseId);
    const currentSourceId = positiveId(watchState.sourceId) ?? 0;
    const currentDubberId = positiveId(watchState.dubberId) ?? 0;
    const skipSibnet = isSibnetSourceName(watchState.sourceName);
    if (!api?.getDubberSources || !api?.getEpisode || rId == null || episodeIndex(ep) == null) return null;

    const pickFromSources = async (
      sources: Array<{ id: number; name: string }>,
      dubberId: number,
      dubberName: string,
      sameDubber: boolean,
    ): Promise<PlaybackAlt | null> => {
      const rest = sources.filter((s) => s.id !== currentSourceId);
      const preferred = skipSibnet ? rest.filter((s) => !isSibnetSourceName(s.name)) : rest;
      const pool = preferred.length ? preferred : rest.filter((s) => !isSibnetSourceName(s.name));
      for (const src of pool) {
        if (await episodeHasUrl(rId, src.id, ep)) {
          return {
            sourceId: src.id,
            sourceName: src.name,
            dubberId,
            dubberName,
            ep,
            sameDubber,
          };
        }
      }
      return null;
    };

    if (currentDubberId) {
      try {
        const srcRes = await api.getDubberSources(rId, currentDubberId);
        const same = await pickFromSources(
          srcRes?.sources ?? [],
          currentDubberId,
          watchState.dubberName || watchState.sourceName,
          true,
        );
        if (same) return same;
      } catch { /* other dubbers below */ }
    }

    if (!api.getDubbers) return null;
    try {
      const dubRes = await api.getDubbers(rId);
      const list = sortDubbersPinnedFirst<DubberItem>(
        (dubRes?.types ?? []).filter((d: DubberItem) => !isDubberBlacklisted(d.name) && d.id !== currentDubberId),
      );
      for (const dub of list) {
        try {
          const srcRes = await api.getDubberSources(rId, dub.id);
          const alt = await pickFromSources(srcRes?.sources ?? [], dub.id, dub.name, false);
          if (alt) return alt;
        } catch { /* next dubber */ }
      }
    } catch { /* ignore */ }
    return null;
  }

  async function loadPlaybackAlternative(gen: number, ep: number) {
    const alt = await findPlaybackAlternative(ep);
    if (gen !== playbackAltGen || player.loadState !== 'error') return;
    playbackAlt = alt;
  }

  function acceptPlaybackAlt() {
    if (!playbackAlt) return;
    const alt = playbackAlt;
    playbackAlt = null;
    switchDubbing(alt.sourceId, alt.sourceName, alt.dubberId, alt.dubberName, alt.ep);
  }

  function playbackAltLabel(alt: PlaybackAlt): string {
    if (inLobbyRoom()) {
      if (alt.sameDubber) return `Переключить всех на ${alt.sourceName}`;
      return `Переключить всех в ${alt.dubberName}`;
    }
    if (alt.sameDubber) return `Смотреть на ${alt.sourceName}`;
    return `Смотреть в ${alt.dubberName}`;
  }

  function showPlayerError(embedUrl: string, text?: string) {
    startupTarget = null;
    playbackAlt = null;
    const gen = ++playbackAltGen;
    player.switching = false;
    if (reconnectUiTimer != null) {
      clearTimeout(reconnectUiTimer);
      reconnectUiTimer = null;
    }
    player.reconnecting = false;
    player.useVideo = false;
    player.playUrl = '';
    player.overlayVisible = true;
    player.loadState = 'error';
    player.errorText = text || userPlaybackError(embedUrl || core.origEpUrl);
    bindCoreEls();
    upscaleHoldForNewFrame = false;
    clearUpscaleRestartTimer();
    core.hideMedia();
    releaseLobbySyncAfterPlaybackError();
    if (text !== 'Не удалось воспроизвести скачанный файл.') {
      void loadPlaybackAlternative(gen, watchState.ep);
    }
  }

  function setPlayerReconnecting(active: boolean) {
    if (player.loadState === 'error') {
      if (reconnectUiTimer != null) {
        clearTimeout(reconnectUiTimer);
        reconnectUiTimer = null;
      }
      player.reconnecting = false;
      return;
    }
    if (!active) {
      if (reconnectUiTimer != null) {
        clearTimeout(reconnectUiTimer);
        reconnectUiTimer = null;
      }
      player.reconnecting = false;
      return;
    }
    // Soft recovery is silent; only show a tiny hint if still reconnecting after a delay.
    if (player.reconnecting || reconnectUiTimer != null) return;
    reconnectUiTimer = setTimeout(() => {
      reconnectUiTimer = null;
      if (player.loadState === 'error' || player.switching || player.loadState === 'loading') return;
      player.reconnecting = true;
    }, 3_500);
  }

  function retryCurrentPlayback() {
    if (player.loadState === 'loading') return;
    const seek =
      Number.isFinite(player.currentTime) && player.currentTime > 0.5
        ? player.currentTime
        : undefined;

    if (localPlaybackPath) {
      void startLocalFilePlayback(
        localPlaybackPath,
        episodeIndex(watchState.ep) ?? undefined,
        watchState.dubberName || undefined,
        watchState.sourceName || undefined,
      );
      return;
    }

    if (externalPlaybackUrl) {
      externalCdnRetryCount = 0;
      void startExternalUrlPlayback(externalPlaybackUrl, lastExternalOpts ?? undefined, true);
      return;
    }

    const rId = positiveId(watchState.releaseId);
    const sId = positiveId(watchState.sourceId);
    if (rId == null || sId == null || episodeIndex(watchState.ep) == null) {
      showOsd('Нечего перезагружать — выберите серию', { warn: true });
      return;
    }

    player.errorText = '';
    void loadEpisode(
      rId,
      sId,
      watchState.ep,
      watchState.title,
      watchState.sourceName,
      watchState.dubberId,
      seek,
      true,
    );
  }

  function applyVideoAndUI(
    pUrl: string, useVid: boolean, ep: number,
    titleStr: string, srcName: string, dubId: string,
    seekTime?: number, initialPaused?: boolean,
    resolveError?: string | null,
    manualHeight?: string,
  ) {
    if (qualitySwap) {
      qualitySwap.abort();
      qualitySwap = null;
      localMediaSwap = false;
      isApplyingSync = false;
    }
    decodedHeight = 0;
    streamQuality = null;
    watchState.ep = ep; watchState.title = titleStr;
    watchState.sourceName = srcName; watchState.dubberId = dubId;

    const qs = new URLSearchParams({ releaseId: watchState.releaseId, sourceId: watchState.sourceId, ep: String(ep), title: titleStr, sourceName: srcName });
    if (dubId) qs.set('dubberId', dubId);
    if (new URLSearchParams(window.location.search).get('webplayer') === '1') qs.set('webplayer', '1');
    if (typeof window.history.replaceState === 'function') {
      window.history.replaceState(null, '', `${window.location.pathname}?${qs}`);
    }

    const explicitWebPlayer = new URLSearchParams(location.search).get('webplayer') === '1';
    if (!useVid && ((!explicitWebPlayer && isCustomSourceId(watchState.sourceId)) || !allowsIframeFallback(core.origEpUrl || pUrl))) {
      showPlayerError(core.origEpUrl || pUrl, userPlaybackError(core.origEpUrl || pUrl, resolveError));
      return;
    }

    player.playUrl  = pUrl;
    player.useVideo = useVid;
    startupTarget = useVid ? Math.max(0, seekTime ?? 0) : null;
    player.switching = false;
    bindCoreEls();
    player.loadState = 'ready';
    holdUpscaleForNewSource(seekTime ?? 0);
    if (!useVid) {
      core.applySource({
        url: pUrl, useVideo: false, ep, title: titleStr, sourceName: srcName, dubberId: dubId,
        volume: player.volume, muted: player.muted, onFallback: () => {}, onReresolve: () => {},
        onWatchdogReresolve: async () => null, onReconnect: setPlayerReconnecting,
        syncPlaybackRate: syncVideoPlaybackRate,
      });
      upscaleHoldForNewFrame = false;
      revealPlayerMedia();
      return;
    }

    core.applySource({
      url: pUrl,
      useVideo: useVid,
      ep,
      title: titleStr,
      sourceName: srcName,
      dubberId: dubId,
      seekTime,
      initialPaused,
      volume: player.volume,
      muted: player.muted,
      releaseId: watchState.releaseId,
      sourceId: watchState.sourceId,
      syncPlaybackRate: syncVideoPlaybackRate,
      onReconnect: setPlayerReconnecting,
      manualHeight,
      onStreamQuality: (quality) => {
        if (quality.heights.length && (manualHeight || Object.keys(player.availableQualities).length <= 1)) {
          streamQuality = quality;
          player.currentQuality = manualHeight && quality.heights.includes(manualHeight)
            ? manualHeight : quality.heights.length > 1 ? 'auto' : quality.heights[0];
        }
      },
      onFallback: () => {
        player.switching = false;
        player.reconnecting = false;
        if (pUrl.startsWith('anix-local:')) {
          showPlayerError('', 'Не удалось воспроизвести скачанный файл.');
          return;
        }
        if (externalPlaybackUrl) {
          void retryExternalPlayback(pUrl).then((ok) => {
            if (!ok) showPlayerError(core.origEpUrl || pUrl);
          });
          return;
        }
        const failedQuality = player.currentQuality;
        const failedUrl = player.availableQualities[failedQuality];
        if (failedUrl && failedUrl === pUrl) {
          const remaining = Object.fromEntries(Object.entries(player.availableQualities)
            .filter(([, url]) => url !== failedUrl));
          const next = Object.keys(remaining).sort((a, b) => Number.parseInt(b, 10) - Number.parseInt(a, 10))[0];
          player.availableQualities = remaining;
          if (next) {
            player.currentQuality = next;
            applyVideoAndUI(remaining[next], true, ep, titleStr, srcName, dubId, startupTarget ?? videoEl?.currentTime, startupTarget !== null ? initialPaused : (videoEl?.paused ?? initialPaused));
            return;
          }
        }
        if (!isCustomSourceId(watchState.sourceId) && core.origEpUrl && allowsIframeFallback(core.origEpUrl)) {
          applyVideoAndUI(core.origEpUrl, false, ep, titleStr, srcName, dubId);
          return;
        }
        showPlayerError(core.origEpUrl || pUrl);
      },
      onReresolve: (savedTime, wasPaused) => {
        if (startupTarget !== null) {
          savedTime = startupTarget;
          wasPaused = !!initialPaused;
        }
        const gen = episodeLoadGen;
        const curEpUrl = core.origEpUrl;
        if (!curEpUrl) return;
        const epKey = `${watchState.releaseId}:${watchState.sourceId}:${ep}`;
        if (reresolveEpKey !== epKey) {
          reresolveEpKey = epKey;
          reresolveAttempts = 0;
        }
        reresolveAttempts += 1;
        if (reresolveAttempts > 2) {
          showPlayerError(curEpUrl);
          return;
        }
        setPlayerReconnecting(true);
        core.invalidateCache(curEpUrl);
        const rotateStep = isAnixAppProxySourcesEnabled()
          ? rotateAnixAppProxyNode('player-reresolve', curEpUrl)
          : Promise.resolve(false);
        void rotateStep.then(() => core.resolve(curEpUrl, false)).then(res => {
          if (gen !== episodeLoadGen) return;
          if (!res.useVideo || !res.playUrl) {
            if (!isCustomSourceId(watchState.sourceId) && allowsIframeFallback(curEpUrl)) {
              applyVideoAndUI(curEpUrl, false, ep, titleStr, srcName, dubId, undefined, undefined, res.error);
            } else {
              showPlayerError(curEpUrl, res.error ?? undefined);
            }
            return;
          }
          const resolved = applyQualityMap(res.qualityMap, res.currentQuality, res.playUrl);
          applyVideoAndUI(resolved.url, true, ep, titleStr, srcName, dubId, savedTime, wasPaused);
        }).catch(() => { if (gen === episodeLoadGen) showPlayerError(curEpUrl); });
      },
      onWatchdogReresolve: async () => {
        const embedUrl = core.origEpUrl;
        if (!embedUrl) return null;
        setPlayerReconnecting(true);
        core.invalidateCache(embedUrl);
        const res = await core.resolve(embedUrl, false, 3);
        if (!res.useVideo || !res.playUrl) return null;
        const resolved = applyQualityMap(res.qualityMap, res.currentQuality, res.playUrl);
        return { url: resolved.url, useVideo: true };
      },
    });
    if (useVid) bindVideoElementListeners(initialPaused);
    scheduleUpscaleRestart();
  }

  let reresolveEpKey = '';
  let reresolveAttempts = 0;

  function setOrigEpisodeUrl(rawUrl: string) {
    reresolveAttempts = 0;
    core.setOrigEpisodeUrl(rawUrl);
  }

  function beginMediaCover(nextReleaseId?: string) {
    player.switching = true;
    player.reconnecting = false;
    try { videoEl?.pause(); } catch { /* ignore */ }
    holdUpscaleForNewSource(0);
    player.upscaleCanvasOn = false;
    const nextId = nextReleaseId != null ? String(nextReleaseId) : '';
    if (nextId && nextId !== posterReleaseId) {
      posterUrl = '';
      posterReleaseId = '';
    }
  }

  type EpisodeMedia = {
    url: string; iframe?: boolean; qualityMap?: Record<string, string>; currentQuality?: string;
    qualities?: unknown; skip?: unknown; downloadHeaders?: Record<string, string>;
  };

  function withEpisodeMetadata(episode: EpisodeMedia, resolved: Awaited<ReturnType<typeof core.resolve>>) {
    const skip = mergeSkipMarks(episodeMarks(episode), resolved.skip);
    if (!resolved.useVideo) return { ...resolved, skip };
    const episodeMap = qualityChoices(episode.qualityMap ?? episode.qualities);
    const safeMap = Object.fromEntries(Object.entries(episodeMap)
      .map(([label, url]) => [label, toCorsSafePlayUrl(url, episode.downloadHeaders?.Referer)]));
    const qualityMap = qualityChoices(safeMap, resolved.qualityMap);
    const currentQuality = currentRendition(qualityMap, resolved.playUrl, episode.currentQuality || resolved.currentQuality);
    return { ...resolved, qualityMap, currentQuality, skip };
  }

  async function resolvePlaybackSource(
    rId: number, sId: number, ep: number, dubId: string | number | null,
    episode: EpisodeMedia, isCurrent: () => boolean,
  ) {
    const explicitWebPlayer = new URLSearchParams(location.search).get('webplayer') === '1';
    const url = episode.url;
    const resolved = explicitWebPlayer && episode.iframe && allowsIframeFallback(url)
      ? { playUrl: url.startsWith('//') ? `https:${url}` : url, useVideo: false, qualityMap: {}, currentQuality: '', skip: null, error: undefined }
      : await core.resolve(url, !!episode.iframe);
    const media = withEpisodeMetadata(episode, resolved);
    const api = window.anixApi?.release;
    const dubber = positiveId(dubId);
    const original = { media, url, source: null };
    if (media.useVideo || isCustomSourceId(sId) || !isCurrent() || explicitWebPlayer || inLobbyRoom() || dubber == null
      || !api?.getDubberSources || !api.getEpisode) return original;

    try {
      const response = await api.getDubberSources(rId, dubber);
      if (!isCurrent()) return original;
      const candidates = ((response?.sources ?? []) as SourceItem[])
        .filter((source) => Number(source.id) !== sId)
        .slice(0, 3);
      return await Promise.any(candidates.map(async (source) => {
        const other = (await api.getEpisode(rId, source.id, ep))?.episode;
        if (!other?.url || other.url === episode.url || !isCurrent()) throw new Error('No alternate episode URL');
        const resolved = await core.resolve(other.url, !!other.iframe, 1);
        if (!resolved.useVideo || !resolved.playUrl) throw new Error('No alternate direct stream');
        return { source, url: other.url, media: withEpisodeMetadata(other, resolved) };
      }));
    } catch {
      return original;
    }
  }

  /** Автоматическая разгрузка памяти при смене серии и долгом просмотре (без перезагрузки страницы). */
  function releasePlayerMemory(opts: { nativeTrim?: boolean } = {}) {
    const now = Date.now();
    for (const [k, v] of prefetchedEpisodes) {
      if (v.expires <= now) prefetchedEpisodes.delete(k);
    }
    const maxPrefetch = tvMode ? 6 : 40;
    while (prefetchedEpisodes.size > maxPrefetch) {
      const oldest = prefetchedEpisodes.keys().next().value;
      if (oldest === undefined) break;
      prefetchedEpisodes.delete(oldest);
    }
    pruneEpisodeUrlCache(tvMode ? 6 : 24);
    if (opts.nativeTrim && tvMode) {
      try {
        (window as unknown as { AnixDevice?: { trimMemory?: () => void } }).AnixDevice?.trimMemory?.();
      } catch { /* ignore */ }
    }
  }

  $effect(() => {
    if (!tvMode) return;
    // Каждые 90 сек во время долгого просмотра на ТВ мягко подчищаем кеши и RAM WebView без прерывания видео
    const timer = setInterval(() => {
      releasePlayerMemory({ nativeTrim: true });
    }, 90_000);
    return () => clearInterval(timer);
  });

  function loadEpisode(rId: number, sId: number, ep: number, titleStr: string, srcName: string, dubId: string, seekTime?: number, initialPaused?: boolean): Promise<boolean> {
    localPlaybackPath = '';
    releasePlayerMemory();
    const api = (window as any).anixApi?.release;
    if (!api?.getEpisode || positiveId(rId) == null || positiveId(sId) == null || episodeIndex(ep) == null) {
      return Promise.resolve(false);
    }
    const myGen = ++episodeLoadGen;
    startupTarget = null;
    watchState.ep = ep;
    // Keep retries and incoming snapshots on the selected dub while its URL resolves.
    watchState.dubberId = dubId;
    watchState.sourceName = srcName;
    watchState.title = titleStr;
    videoListenersAbort?.abort();
    playbackAlt = null;
    skipDismissedKind = null;
    const fromError = player.loadState === 'error';
    if (fromError) player.loadState = 'loading';
    player.switching = player.loadState === 'ready' || fromError || player.loadState === 'loading';
    if (player.switching) {
      try { videoEl?.pause(); } catch { /* ignore */ }
      holdUpscaleForNewSource(seekTime ?? 0);
    }
    if (String(rId) !== posterReleaseId) {
      posterUrl = '';
      posterReleaseId = '';
    }
    const webPlayer = new URLSearchParams(location.search).get('webplayer') === '1';
    const custom = isCustomSourceId(sId);
    const customWebPlayer = webPlayer && custom;
    const prefetched = webPlayer ? undefined : prefetchedEpisodes.get(`${rId}:${sId}:${ep}`);
    const episodeRequest = prefetched && prefetched.expires > Date.now()
      ? Promise.resolve(prefetched.response)
      : api.getEpisode(rId, sId, ep, webPlayer);
    return episodeRequest.then(async (res: any) => {
      if (myGen !== episodeLoadGen) return;
      let episode = res?.episode;
      // Films often use position 0; if target endpoint is empty, fall back to episodes list.
      if (!episode?.url && !custom && api.getEpisodes) {
        try {
          const dubNum = positiveId(dubId) ?? positiveId(watchState.dubberId);
          if (dubNum != null) {
            const list = await api.getEpisodes(rId, dubNum, sId);
            const hit = (list?.episodes ?? []).find((e: { position?: number; url?: string }) =>
              Number(e?.position) === ep && !!e?.url,
            );
            if (hit) episode = hit;
          }
        } catch { /* ignore */ }
      }
      if (myGen !== episodeLoadGen) return;
      if (!episode?.url) {
        showPlayerError('', customWebPlayer
          ? 'У этой серии нет доступной ссылки на оригинальный веб-плеер. Попробуйте встроенный плеер.'
          : custom ? `Источник ${srcName || 'комнаты'} не вернул видео для этой серии. Проверьте подключение и повторите попытку.`
          : 'Нет ссылки на видео');
        return;
      }
      const selection = await resolvePlaybackSource(rId, sId, ep, dubId, episode, () => myGen === episodeLoadGen);
      if (myGen !== episodeLoadGen) return;
      setOrigEpisodeUrl(selection.url);
      if (selection.source) {
        watchState.sourceId = String(selection.source.id);
        srcName = selection.source.name;
        void fetchEpisodesSilently();
      }
      const { playUrl: pUrl, useVideo: uv, qualityMap, currentQuality: cq, skip, error: resolveError } = selection.media;
      if (myGen !== episodeLoadGen) return;
      const resolved = applyQualityMap(qualityMap, cq, pUrl, { resetManualLock: true });
      const start = uv ? await resolveStartPosition(ep, seekTime) : seekTime;
      if (myGen !== episodeLoadGen) return;
      applyVideoAndUI(resolved.url, uv, ep, titleStr, srcName, dubId, start, initialPaused, resolveError);
      setSkipMarks(skip, { carry: true });
      maybeVerifySkipMarksWithKodik(rId, selection.source?.id ?? sId, ep, episode?.name, dubId, skip, !webPlayer && uv, () => myGen === episodeLoadGen);
      applyLobbyJoinSeekIfNeeded();
    }).catch(() => {
      if (myGen !== episodeLoadGen) return;
      player.switching = false;
      showPlayerError('', 'Не удалось загрузить серию');
    }).then(() => myGen === episodeLoadGen);
  }

  async function prefetchNearby() {
    const api = (window as any).anixApi?.release;
    const rId = positiveId(watchState.releaseId);
    const sId = positiveId(watchState.sourceId);
    if (!api?.getEpisode || rId == null || sId == null) return;
    const nextEp = watchState.ep + 1;
    try {
      const gen = episodeLoadGen;
      const res = await api.getEpisode(rId, sId, nextEp);
      if (gen !== episodeLoadGen) return;
      if (res?.episode?.url) {
        prefetchedEpisodes.set([rId, sId, nextEp].join(':'), { response: res, expires: Date.now() + 60_000 });
      }
      if (res?.episode?.url) core.prefetch(res.episode.url, !!res.episode.iframe);
    } catch {}
    const alt = nextEpAltDub;
    if (alt) {
      try {
        const res = await api.getEpisode(rId, alt.sourceId, alt.targetEp);
        if (res?.episode?.url) core.prefetch(res.episode.url, !!res.episode.iframe);
      } catch {}
    }
  }

  function goToEpisode(ep: number, opts?: { initialPaused?: boolean }) {
    if (!canControlRoom()) return;
    popoverType = null;
    if (isLocalPlaybackMode) {
      const dl = localScopeEpisodes.find((d) => d.episodePosition === ep)
        ?? downloadedEpisodes.find((d) =>
          d.episodePosition === ep
          && (!watchState.dubberName || d.dubberName === watchState.dubberName)
          && (!watchState.sourceName || d.sourceName === watchState.sourceName),
        );
      if (dl) {
        void selectDownloadedEpisode(dl);
        return;
      }
      return;
    }
    const inLobby = inLobbyRoom();
    const startPaused = inLobby
      ? true
      : (opts?.initialPaused ?? Boolean(player.paused && !(videoEl?.ended)));
    if (inLobby) {
      lobbyCaptureStalePlaybackSnapshot();
      isApplyingSync = true;
      localMediaSwap = true;
    }
    watchState.ep = ep;
    if (inLobby) sendToLobby('changeEpisode', 0);
    loadEpisode(parseInt(watchState.releaseId, 10), parseInt(watchState.sourceId, 10), ep, watchState.title, watchState.sourceName, watchState.dubberId, 0, startPaused)
      .then((current) => {
        if (!current) return;
        if (!inLobby) return;
        if (player.loadState === 'error') releaseLobbySyncAfterPlaybackError();
        else armLobbyPlayerSyncedOnce(0);
      })
      .catch(() => {
        if (inLobby) releaseLobbySyncAfterPlaybackError();
      });
  }

  /** @param episodeOverride — если задан и отличается от текущей серии, воспроизведение с начала новой серии */
  function switchDubbing(
    newSourceId: number,
    newSourceName: string,
    newDubberId: number,
    newDubberName: string,
    episodeOverride?: number,
    initialPausedOverride?: boolean,
  ) {
    if (!canControlRoom()) return;
    popoverType = null;
    localPlaybackPath = '';
    const inLobby = inLobbyRoom();
    if (inLobby) lobbyCaptureStalePlaybackSnapshot();
    const targetEp = episodeOverride !== undefined ? episodeOverride : watchState.ep;
    const switchingEpisode = episodeOverride !== undefined && episodeOverride !== watchState.ep;
    const fromError = player.loadState === 'error';
    const liveTime = videoEl && !isNaN(videoEl.currentTime) ? videoEl.currentTime : undefined;
    const savedTime = switchingEpisode ? 0 : fromError ? (liveTime && liveTime > 0 ? liveTime : (player.currentTime || 0)) : liveTime;
    const wasPaused = inLobby
      ? (switchingEpisode || fromError ? true : !!(videoEl?.paused))
      : (initialPausedOverride !== undefined
        ? initialPausedOverride
        : fromError
          ? false
          : Boolean(player.paused && !(videoEl?.ended)));
    watchState.sourceId = String(newSourceId);
    watchState.sourceName = newSourceName;
    watchState.dubberId = String(newDubberId);
    watchState.dubberName = newDubberName;
    if (inLobby) {
      isApplyingSync = true;
      localMediaSwap = true;
    }
    loadEpisode(parseInt(watchState.releaseId, 10), newSourceId, targetEp, watchState.title, newSourceName, String(newDubberId), savedTime, wasPaused)
      .then((current) => {
        if (!current || player.loadState === 'error') return;
        fetchEpisodesSilently();
        if (!inLobby || !inLobbyRoom()) return;
        sendToLobby('changeEpisode', switchingEpisode ? 0 : (savedTime ?? 0));
        armLobbyPlayerSyncedOnce(switchingEpisode ? 0 : savedTime);
      })
      .catch(() => {
        if (inLobby) releaseLobbySyncAfterPlaybackError();
      });
  }

  function goToNextEpisodeInAltDub(alt: NonNullable<typeof nextEpAltDub>, initialPausedOverride?: boolean) {
    switchDubbing(alt.sourceId, alt.sourceName, alt.dubber.id, alt.dubber.name, alt.targetEp, initialPausedOverride);
  }

  // ── Popover openers ────────────────────────────────────────────────────────
  async function loadReleasePoster(rIdRaw: string) {
    if (tvMode) return;
    const rId = positiveId(rIdRaw);
    if (rId == null) return;
    const token = String(rId);
    posterReleaseId = token;
    try {
      const infoRes = await (window as any).anixApi?.release?.info?.(rId);
      const raw = (infoRes?.release ?? infoRes) as Record<string, unknown> | undefined;
      if (!raw || posterReleaseId !== token) return;
      const card = mapReleaseRawToCard(raw);
      if (card.poster) posterUrl = toPosterDisplayUrl(card.poster, 'releaseHero');
    } catch { /* ignore */ }
  }

  let menusDisposed = false;
  onDestroy(() => { menusDisposed = true; });

  // One in-flight request per menu. Opening a menu joins its background load.
  function menuLoader(load: (current: () => boolean) => Promise<void>, ready: () => boolean) {
    let key = '';
    let expiry = 0;
    let pending: Promise<void> | undefined;
    return (scope: string) => {
      if (key === scope && (pending || (expiry > Date.now() && ready()))) return pending;
      key = scope;
      expiry = 0;
      const task: Promise<void> = Promise.resolve().then(() => {
        if (pending === task && !menusDisposed && !isLocalPlaybackMode) {
          return load(() => pending === task && !menusDisposed && !isLocalPlaybackMode);
        }
      }).catch(() => {}).finally(() => {
        if (pending === task) {
          pending = undefined;
          expiry = Date.now() + 60_000;
        }
      });
      pending = task;
      return task;
    };
  }

  const preloadEpisodes = menuLoader(async (current) => {
    const scope = episodeScope;
    const rId = positiveId(watchState.releaseId);
    const dubId = positiveId(watchState.dubberId);
    const sId = positiveId(watchState.sourceId);
    if (!rId || !dubId || !sId || isLocalPlaybackMode) return;
    const res = await window.anixApi?.release?.getEpisodes?.(rId, dubId, sId);
    if (current() && scope === episodeScope && res?.episodes) episodes = res.episodes;
  }, () => episodes.length > 0);

  function fetchEpisodesSilently() {
    if (playerStarting) return;
    return preloadEpisodes(episodeScope);
  }

  async function loadDownloadedEpisodes() {
    const rId = positiveId(watchState.releaseId);
    if (rId == null) {
      downloadedEpisodes = [];
      return;
    }
    try {
      const files = await window.electron?.listDownloadsByRelease?.(rId);
      if (rId !== positiveId(watchState.releaseId)) return;
      if (!Array.isArray(files)) {
        downloadedEpisodes = [];
        return;
      }
      downloadedEpisodes = mapRawDownloadsToItems(files);
    } catch {
      downloadedEpisodes = [];
    }
  }

  async function selectDownloadedEpisode(item: DownloadedEpisodeItem) {
    if (inLobbyRoom()) {
      showOsd('В комнате нельзя переключиться на скачанные файлы', { warn: true });
      return;
    }
    localPlaybackPath = item.filePath;
    popoverType = null;
    watchState.ep = episodeIndex(item.episodePosition) ?? watchState.ep;
    const dubName = item.dubberName || 'Скачанное';
    const srcName = item.sourceName || 'Скачано';
    watchState.dubberName = dubName;
    watchState.sourceName = srcName;
    watchState.dubberId = item.dubberId != null && item.dubberId > 0
      ? String(item.dubberId)
      : String(stableLocalId('dub', dubName));
    watchState.sourceId = item.sourceId != null && item.sourceId > 0
      ? String(item.sourceId)
      : String(stableLocalId('src', srcName));
    await startLocalFilePlayback(item.filePath, episodeIndex(item.episodePosition) ?? undefined, dubName, srcName);
  }

  async function selectDownloadedDub(dubberName: string) {
    if (downloadedEpisodes.length === 0) await loadDownloadedEpisodes();
    const inDub = downloadedEpisodes.filter((d) => d.dubberName === dubberName);
    const preferredSource = watchState.sourceName;
    const sameSource = inDub.filter((d) => d.sourceName === preferredSource);
    const pool = sameSource.length > 0 ? sameSource : inDub;
    const target = pickLocalEpisode(pool);
    if (target) await selectDownloadedEpisode(target);
  }

  async function selectDownloadedSource(sourceName: string) {
    if (downloadedEpisodes.length === 0) await loadDownloadedEpisodes();
    const inScope = downloadedEpisodes.filter((d) =>
      d.sourceName === sourceName
      && (!watchState.dubberName || d.dubberName === watchState.dubberName),
    );
    const target = pickLocalEpisode(inScope.length > 0 ? inScope : downloadedEpisodes.filter((d) => d.sourceName === sourceName));
    if (target) await selectDownloadedEpisode(target);
  }

  async function checkSource(
    rId: number, dubId: number, position: number, source: SourceItem, isCurrent: () => boolean,
    onQuality: (height: number) => void,
  ): Promise<SourceStatus> {
    const api = window.anixApi?.release;
    if (!api?.getEpisode) return 'unknown';
    const ep = String(source.id) === String(watchState.sourceId)
      ? position
      : await resolveEpisodeOnSource(rId, source.id, dubId, position);
    if (!isCurrent() || ep == null) return 'unknown';
    const key = `${rId}:${source.id}:${ep}`;
    const cached = prefetchedEpisodes.get(key);
    const response = cached && cached.expires > Date.now()
      ? cached.response
      : await api.getEpisode(rId, source.id, ep);
    const episode = response?.episode;
    if (!episode?.url) return 'unavailable';
    if (!isCurrent()) return 'unknown';
    const status = await checkEpisodeAvailability(episode, false, onQuality);
    if (status === 'available' || status === 'proxy' || status === 'manifest') {
      if (prefetchedEpisodes.size >= 100) prefetchedEpisodes.clear();
      prefetchedEpisodes.set(key, { response, expires: Date.now() + 60_000 });
    }
    return status;
  }

  async function openSourcePopover() {
    if (!canControlRoom()) return;
    if (popoverType === 'source') return;
    popoverType = 'source';
    if (isLocalPlaybackMode) {
      popoverLoading = false;
      if (downloadedEpisodes.length === 0) await loadDownloadedEpisodes();
      const dub = watchState.dubberName;
      const names = [...new Set(
        downloadedEpisodes
          .filter((d) => !dub || d.dubberName === dub)
          .map((d) => d.sourceName)
          .filter(Boolean),
      )].sort((a, b) => a.localeCompare(b, 'ru'));
      dubberSources = names.map((name) => ({
        id: stableLocalId('src', name),
        name,
      }));
      return;
    }
    popoverLoading = !dubberSources.length;
    await preloadSources(currentSourceScope);
    if (popoverType === 'source') popoverLoading = false;
  }

  const preloadSources = menuLoader(async (current) => {
    const scope = currentSourceScope;
    const position = watchState.ep;
    const isCurrent = () => current() && scope === currentSourceScope;
    const rId = positiveId(watchState.releaseId);
    const dubId = positiveId(watchState.dubberId);
    if (rId == null || dubId == null) {
      dubberSources = [];
      return;
    }
    const sources: SourceItem[] = (await listPlayableDubberSources(rId, dubId)).map(s => ({
      ...s,
      quality: typeof s.quality === 'string' || typeof s.quality === 'number' ? s.quality : undefined,
    }));
    if (!isCurrent()) return;
    if (popoverType === 'source') popoverLoading = false;
    sourceStatusScope = scope;
    sourceEpisodeQualities = {};
    applySourceNameFromList(sources);
    sourceStatus = Object.fromEntries(sources.map(({ id }) => {
      const hit = sourceChecks.get(`${scope}:${id}`);
      if (hit && hit.expires > Date.now()) sourceEpisodeQualities[id] = hit.quality;
      return [id, hit && hit.expires > Date.now() ? hit.status : 'checking'];
    }));
    const pending = sources.filter(({ id }) => sourceStatus[id] === 'checking');
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, pending.length) }, async () => {
      while (isCurrent() && next < pending.length) {
        const source = pending[next++];
        let quality = 0;
        const status = await checkSource(rId, dubId, position, source, isCurrent, (height) => {
          quality = height;
        }).catch(() => 'unknown' as const);
        if (!isCurrent()) return;
        if (sourceChecks.size >= 100) sourceChecks.clear();
        sourceChecks.set(`${scope}:${source.id}`, { status, quality, expires: Date.now() + 60_000 });
        sourceStatus[source.id] = status;
        sourceEpisodeQualities[source.id] = quality;
      }
    }));
  }, () => dubberSources.length > 0);

  async function selectSource(src: SourceItem) {
    if (!canControlRoom()) return;
    if (isLocalPlaybackMode) {
      void selectDownloadedSource(src.name);
      return;
    }
    const dubId = parseInt(watchState.dubberId, 10);
    if (!Number.isFinite(dubId)) return;
    if (String(src.id) === String(watchState.sourceId)) return;

    const rId = positiveId(watchState.releaseId);
    if (rId == null) {
      switchDubbing(src.id, src.name, dubId, watchState.dubberName);
      return;
    }

    const mappedEp = await resolveEpisodeOnSource(rId, src.id, dubId, watchState.ep);
    switchDubbing(
      src.id,
      src.name,
      dubId,
      watchState.dubberName,
      mappedEp != null ? mappedEp : watchState.ep,
    );
  }

  async function openSeriesPopover() {
    if (!canControlRoom()) return;
    if (popoverType === 'series') return;
    popoverType = 'series';
    popoverLoading = !episodes.length;
    if (isLocalPlaybackMode) {
      if (localPlaybackPath) await loadLocalContextForFile(localPlaybackPath);
      else await loadDownloadedEpisodes();
      applyLocalSelectionFromDownloads();
    } else {
      void loadDownloadedEpisodes();
      await fetchEpisodesSilently();
    }
    if (popoverType === 'series') popoverLoading = false;
  }

  async function openDubbingPopover() {
    if (!canControlRoom()) return;
    if (popoverType === 'dubbing') return;
    popoverType = 'dubbing';

    if (isLocalPlaybackMode) {
      popoverLoading = !downloadedEpisodes.length;
      if (localPlaybackPath) await loadLocalContextForFile(localPlaybackPath);
      else await loadDownloadedEpisodes();
      dubbers = [];
      popoverLoading = false;
      return;
    }

    void loadDownloadedEpisodes();

    popoverLoading = !dubbers.length;
    await preloadDubbers(watchState.releaseId);
    if (popoverType === 'dubbing') popoverLoading = false;
  }

  const preloadDubbers = menuLoader(async (current) => {
    const rId = positiveId(watchState.releaseId);
    if (rId == null) return;

    const api = window.anixApi?.release;
    if (!api?.getDubbers) return;
    const valid = () => current() && rId === positiveId(watchState.releaseId);
    const cached = peekCachedDubbers(rId);
    const info = api.info?.(rId).catch(() => null);
    const publish = (rows: DubberItem[]) => {
      dubbers = rows;
      if (popoverType === 'dubbing') popoverLoading = false;
    };

    if (cached?.dubbers.length) {
      publish(cached.dubbers);
      lastEpisodeTypeUpdateId = cached.updateId;
    } else {
      // Cold start: the menu does not depend on the slower release metadata.
      const res = await api.getDubbers(rId);
      if (!valid()) return;
      publish(sortDubbersPinnedFirst((res?.types ?? []).filter(d => !isDubberBlacklisted(d.name))));
    }

    const response = await info;
    if (!valid()) return;
    const updateId = readLastEpisodeTypeUpdateId(response?.release ?? response) ?? cached?.updateId ?? null;
    if (cached?.dubbers.length && cached.updateId !== updateId) {
      invalidateDubbersCache(rId);
      const res = await api.getDubbers(rId);
      if (!valid()) return;
      publish(sortDubbersPinnedFirst((res?.types ?? []).filter(d => !isDubberBlacklisted(d.name))));
    }
    lastEpisodeTypeUpdateId = updateId;
    setCachedDubbers(rId, updateId, dubbers);
  }, () => dubbers.length > 0);

  $effect(() => {
    const id = watchState.releaseId;
    if (playerStarting || isLocalPlaybackMode || !positiveId(id)) return;
    dubbers = [];
    lastEpisodeTypeUpdateId = null;
    untrack(() => { void preloadDubbers(id); });
  });

  $effect(() => {
    const match = dubbers.find(d => String(d.id) === watchState.dubberId);
    if (match) watchState.dubberName = match.name;
  });

  $effect(() => {
    if (isLocalPlaybackMode) return;
    if (playerStarting) return;
    const key = episodeScope;
    episodes = [];
    untrack(() => { void preloadEpisodes(key); });
  });

  $effect(() => {
    if (isLocalPlaybackMode) return;
    void sourceListScope;
    dubberSources = [];
  });

  $effect(() => {
    if (isLocalPlaybackMode) return;
    if (playerStarting) return;
    const scope = currentSourceScope;
    untrack(() => { void preloadSources(scope); });
  });

  async function selectDubber(dubber: DubberItem) {
    if (!canControlRoom()) return;
    const wasLocalPlayback = isLocalPlaybackMode;
    if (String(dubber.id) === watchState.dubberId && !wasLocalPlayback) return;
    try {
      const rId = positiveId(watchState.releaseId);
      if (rId == null) return;
      const sources = await listPlayableDubberSources(rId, dubber.id);
      if (sources.length === 0) {
        showOsd(NO_EPISODE_PICK_OTHER_DUB, { warn: true });
        return;
      }

      // Если у новой озвучки есть тот же источник (Sibnet и т.д.) — оставляем его,
      // иначе берём первый источник, где есть текущая серия.
      const preferName = watchState.sourceName;
      const preferred = preferName
        ? sources.find((s) => namesLooselyEqual(s.name, preferName))
        : undefined;
      const ordered = preferred
        ? [preferred, ...sources.filter((s) => s.id !== preferred.id)]
        : sources;

      const preferredEp = watchState.ep;
      for (const src of ordered) {
        const ep = await resolveEpisodeOnSource(rId, src.id, dubber.id, preferredEp);
        if (ep != null) {
          switchDubbing(src.id, src.name, dubber.id, dubber.name, ep);
          return;
        }
      }
      const fallback = ordered[0];
      const resolved = await resolveFirstAvailableEpisode(rId, fallback.id, dubber.id, preferredEp);
      if (resolved) {
        switchDubbing(fallback.id, fallback.name, dubber.id, dubber.name, resolved.position);
        return;
      }
      showOsd(NO_EPISODE_PICK_OTHER_DUB, { warn: true });
    } catch {
      showOsd(NO_EPISODE_PICK_OTHER_DUB, { warn: true });
    }
  }

  async function togglePinDubber(dubber: DubberItem) {
    const api = (window as any).anixApi?.type;
    const rId = positiveId(watchState.releaseId);
    if (!api?.pin || !api?.unpin || rId == null) return;
    const nextPinned = !dubber.pinned;
    try {
      const res = nextPinned ? await api.pin(rId, dubber.id) : await api.unpin(rId, dubber.id);
      if (res && typeof res.code === 'number' && res.code !== 0) return;
      const patch = (list: DubberItem[]) =>
        sortDubbersPinnedFirst(list.map((d) => (d.id === dubber.id ? { ...d, pinned: nextPinned } : d)));
      dubbers = patch(dubbers);
      patchCachedDubbers(rId, patch);
    } catch {
      /* ignore */
    }
  }

  // ── Player controls ────────────────────────────────────────────────────────
  const roomGuest = $derived(inLobby && (!lobby.myPeerId || lobby.myPeerId !== lobby.hostPeerId));
  const playbackLocked = $derived(roomGuest && lobby.controlMode === 'host');

  function canControlRoom() {
    if (!inLobbyRoom()) return true;
    if (lobbyBarrierPending) return false;
    if (lobby.controlMode !== 'host' || (lobby.myPeerId && lobby.myPeerId === lobby.hostPeerId)) return true;
    showOsd('Управление доступно только ведущему', { warn: true });
    return false;
  }

  function togglePlay() {
    if (!canControlRoom()) return;
    if (!videoEl) return;
    const willPlay = videoEl.paused;
    if (inLobbyRoom()) {
      isApplyingSync = true;
      preventAutoPause = true;
      // sendToLobby отправляет команду один раз и для встроенного плеера, и для Electron.
      if (willPlay) fluo.play({ origin: 'sync' });
      else fluo.pause({ origin: 'sync' });
      player.paused = !willPlay;
      // Electron: fluo.sync на main без <video> — команды в комнату только через IPC.
      sendToLobby(willPlay ? 'play' : 'pause');
      window.setTimeout(() => {
        isApplyingSync = false;
        preventAutoPause = false;
      }, 280);
      showAndSchedule();
      return;
    }
    if (willPlay) fluo.play({ origin: 'user' });
    else fluo.pause({ origin: 'user' });
    player.paused = !willPlay;
    showAndSchedule();
  }

  function onSeek(e: MouseEvent) {
    if (!canControlRoom()) return;
    const el = e.currentTarget as HTMLElement;
    const pct = (e.clientX - el.getBoundingClientRect().left) / el.offsetWidth;
    if (videoEl && !isNaN(videoEl.duration)) {
      const targetTime = pct * videoEl.duration;
      player.currentTime = targetTime;
      if (inLobbyRoom()) {
        isApplyingSync = true;
        fluo.setProgress(targetTime, { origin: 'system' });
        sendToLobby('seek', targetTime);
        if (applySyncTimer) clearTimeout(applySyncTimer);
        applySyncTimer = window.setTimeout(() => { isApplyingSync = false; applySyncTimer = null; }, 350);
        showAndSchedule();
        return;
      }
      fluo.setProgress(targetTime, { origin: 'user' });
      sendToLobby('seek', targetTime);
      showAndSchedule();
    }
  }

  let volumeBeforeMute = 50;

  /**
   * Телефон и ТВ: Web Audio (createMediaElementSource) на WebView с MSE даёт писк/тишину/рывки звука
   * (частота AudioContext не совпадает с 44,1 кГц потока, маршрут рвётся при паузе). Без объёмного звука и эквалайзера
   * играем напрямую через <video> — громкость и mute работают штатно.
   */
  function needsWebAudio(): boolean {
    if (!tvMode && !document.documentElement.classList.contains('mobile-mode')) return true;
    return player.surroundMode !== 'off' || player.eqLevel !== 0;
  }

  function applyVolumeToMedia() {
    const muted = player.muted || player.volume <= 0;
    const linear = muted ? 0 : Math.max(0, Math.min(1, player.volume / 100));
    // После createMediaElementSource video.muted/volume в Electron часто no-op — дублируем в GainNode.
    core.surround.setOutputLevel(linear);
    if (!videoEl) return;
    videoEl.muted = muted;
    videoEl.volume = linear;
  }

  /** После жеста — уровень + починить маршрут, если source был оборван. */
  async function applyVolumeToMediaNow() {
    applyVolumeToMedia();
    if (!videoEl || !player.useVideo || !needsWebAudio()) return;
    try {
      if (!core.surround.attached) {
        await core.surround.attach(videoEl);
      } else {
        await core.surround.ensureRouted();
      }
      applyVolumeToMedia();
      await core.surround.resume();
    } catch { /* ignore */ }
  }

  function onVolumeChange(e: Event) {
    const v = Number((e.target as HTMLInputElement).value);
    setVolume(v);
  }

  function setVolume(v: number, opts?: { osd?: boolean }) {
    const next = Math.max(0, Math.min(100, Math.round(v)));
    player.volume = next;
    if (next > 0) {
      volumeBeforeMute = next;
      if (player.muted) player.muted = false;
    }
    if (next === 0) player.muted = true;
    void applyVolumeToMediaNow();
    try { localStorage.setItem(VOLUME_KEY, String(next)); } catch {}
    if (opts?.osd) showOsd(player.muted ? 'Звук выкл' : `${next}%`);
  }

  function adjustVolume(direction: 1 | -1) {
    setVolume(player.volume + direction * 5, { osd: true });
    showAndSchedule();
  }

  function toggleMute() {
    if (player.muted || player.volume <= 0) {
      player.muted = false;
      if (player.volume <= 0) player.volume = volumeBeforeMute > 0 ? volumeBeforeMute : 50;
    } else {
      if (player.volume > 0) volumeBeforeMute = player.volume;
      player.muted = true;
    }
    // Сразу глушим/возвращаем — тот же путь, что у рабочего слайдера громкости.
    applyVolumeToMedia();
    void applyVolumeToMediaNow();
    showOsd(player.muted ? 'Звук выкл' : `${player.volume}%`);
    showAndSchedule();
  }

  // Кнопка mute зовёт registry напрямую (обход SoloShell → PlayerChrome → ActionsBar).
  $effect(() => {
    return registerPlayerMuteToggle(toggleMute);
  });

  let pipActive = $state(false);
  let pipHidden = $state(false);
  let pipWasUpscale = $state(false);
  let pipClosing = $state(false);

  const pipEpisodeLabel = $derived.by(() => {
    const current = episodes.find((item) => item.position === watchState.ep);
    return episodeHistoryLabel(current ?? { position: watchState.ep, name: null }, episodes);
  });

  function syncPlayerWindowTitle() {
    if (!pipActive) return;
    const title = (watchState.title || '').trim();
    const episode = pipEpisodeLabel;
    const label = title && episode ? `${title} · ${episode}` : (title || 'AnixApp');
    document.title = label;
    window.electron?.setPlayerWindowTitle?.({ title, episode });
  }

  $effect(() => {
    const _title = watchState.title;
    const _ep = pipEpisodeLabel;
    if (!pipActive) return;
    syncPlayerWindowTitle();
  });

  let pipLastPlayingAt = 0;

  function setPipChrome(active: boolean) {
    pipActive = active;
    document.body.classList.toggle('player-pip', active);
    if (active && videoEl && !videoEl.paused) {
      pipLastPlayingAt = Date.now();
    }
    if (!active) pipHidden = false;
  }

  function restoreAfterPip() {
    const shouldKeepPlaying = !!(videoEl && (!videoEl.paused || Date.now() - pipLastPlayingAt < 1500));
    setPipChrome(false);
    document.title = 'AnixApp — Просмотр';
    window.electron?.setPlayerWindowTitle?.({ title: '', episode: '' });
    window.electron?.setPlayerWindowHidden?.(false);
    if (pipWasUpscale && player.upscaleEnabled) void startUpscale();
    pipWasUpscale = false;
    // Chromium ставит <video> на паузу при закрытии OS-окна PiP — продолжаем воспроизведение!
    if (shouldKeepPlaying && videoEl) {
      const v = videoEl;
      if (v.paused) void v.play().catch(() => {});
      requestAnimationFrame(() => {
        if (v.paused && !pipActive) void v.play().catch(() => {});
      });
    }
    showAndSchedule();
  }

  async function requestVideoPip() {
    const video = videoEl as (HTMLVideoElement & {
      requestPictureInPicture?: () => Promise<PictureInPictureWindow>;
    }) | undefined;
    if (!video?.requestPictureInPicture || document.pictureInPictureEnabled === false) return false;

    try {
      await video.requestPictureInPicture();
      setPipChrome(true);
      pipHidden = false;
      return true;
    } catch {
      return false;
    }
  }

  function toggleFullscreen(opts?: { osd?: boolean }) {
    if (pipActive) {
      void exitPip({ fullscreen: true, osd: opts?.osd });
      return;
    }
    void (async () => {
      const electronToggle = (window as any).electron?.togglePlayerFullScreen;
      if (typeof electronToggle === 'function') {
        const next = await electronToggle();
        player.isFullscreen = typeof next === 'boolean' ? next : !player.isFullscreen;
        if (opts?.osd) showOsd(player.isFullscreen ? 'Полный экран' : 'Обычный режим');
        return;
      }
      // Полноценный Fullscreen API для браузера (PC / мобильный веб)
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      const fsEl = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      try {
        if (!fsEl) {
          // Используем document.documentElement (а не playerWrapEl), чтобы порталы меню,
          // настроек, выбора озвучки/серий и тултипов в document.body оставались видимыми в полном экране.
          const target = document.documentElement as HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void> | void;
          };
          if (typeof target.requestFullscreen === 'function') {
            await target.requestFullscreen();
          } else if (typeof target.webkitRequestFullscreen === 'function') {
            await target.webkitRequestFullscreen();
          } else if (videoEl && typeof (videoEl as any).webkitEnterFullscreen === 'function') {
            (videoEl as any).webkitEnterFullscreen();
          }
          player.isFullscreen = true;
        } else {
          if (typeof doc.exitFullscreen === 'function') {
            await doc.exitFullscreen();
          } else if (typeof doc.webkitExitFullscreen === 'function') {
            await doc.webkitExitFullscreen();
          }
          player.isFullscreen = false;
        }
      } catch {
        player.isFullscreen = !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
      }
      if (opts?.osd) showOsd(player.isFullscreen ? 'Полный экран' : 'Обычный режим');
    })();
  }

  const hotspotClicks = createClickOrDblclick({
    onSingle: () => {
      showAndSchedule();
      togglePlay();
    },
    onDouble: () => toggleFullscreen({ osd: true }),
  });

  $effect(() => () => hotspotClicks.dispose());

  async function toggleAlwaysOnTop(opts?: { osd?: boolean }) {
    const next = await (window as any).electron?.togglePlayerAlwaysOnTop?.();
    const pinned = !!next;
    window.dispatchEvent(new CustomEvent('player-always-on-top', { detail: pinned }));
    if (opts?.osd) showOsd(pinned ? 'Поверх всех окон' : 'Окно откреплено');
  }

  type AndroidPlayerBridge = {
    enterPip?: (opts: { width?: number; height?: number }) => Promise<{ entered?: boolean }>;
    setPipEligible?: (opts: { eligible: boolean; width?: number; height?: number }) => Promise<void>;
  };

  function getAndroidPlayerBridge(): AndroidPlayerBridge | undefined {
    return (window as unknown as { Capacitor?: { Plugins?: { AnixPlayer?: AndroidPlayerBridge } } })
      .Capacitor?.Plugins?.AnixPlayer;
  }

  $effect(() => {
    const bridge = getAndroidPlayerBridge();
    if (!bridge?.setPipEligible) return;
    const eligible = player.useVideo && !player.paused;
    const w = videoEl?.videoWidth || 16;
    const h = videoEl?.videoHeight || 9;
    void bridge.setPipEligible({ eligible, width: w, height: h }).catch(() => {});
  });

  $effect(() => {
    const bridge = getAndroidPlayerBridge();
    if (!bridge) return;
    const onAndroidPip = (ev: Event) => {
      const active = Boolean((ev as CustomEvent<{ active?: boolean }>).detail?.active);
      pipActive = active;
      if (active) {
        popoverType = null;
        player.overlayVisible = false;
        if (videoEl && !player.paused && videoEl.paused) {
          void videoEl.play().catch(() => {});
        }
      } else {
        showAndSchedule();
      }
    };
    window.addEventListener('anix:androidPip', onAndroidPip);
    return () => {
      window.removeEventListener('anix:androidPip', onAndroidPip);
      void bridge.setPipEligible?.({ eligible: false }).catch(() => {});
    };
  });

  async function enterPip(opts?: { osd?: boolean }) {
    if (pipActive) return;
    if (!player.useVideo || !videoEl) {
      showOsd('PiP доступен только для видео-потока', { warn: true });
      return;
    }
    const androidBridge = getAndroidPlayerBridge();
    if (androidBridge?.enterPip) {
      popoverType = null;
      player.overlayVisible = false;
      const res = await androidBridge.enterPip({
        width: videoEl.videoWidth || 16,
        height: videoEl.videoHeight || 9,
      }).catch(() => ({ entered: false }));
      if (!res?.entered) {
        showAndSchedule();
        showOsd('Картинка в картинке недоступна на этом устройстве', { warn: true });
      }
      return;
    }
    pipWasUpscale = player.upscaleEnabled && player.upscaleType !== 'off';
    if (pipWasUpscale) stopUpscale();
    const opened = await requestVideoPip();
    if (!opened) {
      if (pipWasUpscale && player.upscaleEnabled) void startUpscale();
      pipWasUpscale = false;
      showOsd('Не удалось открыть картинку в картинке', { warn: true });
      return;
    }
    if (player.isFullscreen) {
      const left = await window.electron?.togglePlayerFullScreen?.();
      player.isFullscreen = left === true;
    }
    window.electron?.setPlayerWindowHidden?.(true);
    if (opts?.osd) showOsd('Картинка в картинке');
  }

  async function exitPip(opts?: { fullscreen?: boolean; osd?: boolean }) {
    if (!pipActive && !opts?.fullscreen) return;
    pipClosing = true;
    if (document.pictureInPictureElement === videoEl) {
      try {
        await document.exitPictureInPicture();
      } catch { /* PiP may already be closed by the OS. */ }
    }
    pipClosing = false;
    let fullscreen = !!opts?.fullscreen;
    if (fullscreen) {
      const next = await window.electron?.togglePlayerFullScreen?.();
      fullscreen = next !== false;
    }
    restoreAfterPip();
    player.isFullscreen = fullscreen;
    if (opts?.osd) showOsd(fullscreen ? 'Полный экран' : 'Обычный режим');
  }

  function togglePip(opts?: { osd?: boolean }) {
    if (pipActive) void exitPip({ osd: opts?.osd });
    else void enterPip({ osd: opts?.osd });
  }

  async function hidePipWindow() {
    if (!pipActive || pipHidden) return;
    pipHidden = true;
    pipClosing = true;
    if (document.pictureInPictureElement === videoEl) {
      try {
        await document.exitPictureInPicture();
      } catch {
        pipHidden = false;
      }
    }
    pipClosing = false;
  }

  async function showPipWindow() {
    if (!pipActive || !pipHidden) return;
    const opened = await requestVideoPip();
    if (!opened) pipHidden = true;
  }

  // ── Wheel volume + mobile touch gestures (seek / brightness / volume) ──────
  const isElectronStandalone = $derived(typeof window !== 'undefined' && !!(window as any).electron && !onback);
  let screenBrightness = $state(100);
  let gestureOverlay = $state<{
    kind: 'seek' | 'volume' | 'brightness';
    label: string;
    pct?: number;
  } | null>(null);
  let gestureHideTimer: ReturnType<typeof setTimeout> | null = null;

  let touchGesture: {
    startX: number;
    startY: number;
    width: number;
    height: number;
    mode: 'none' | 'seek' | 'brightness' | 'volume';
    startTime: number;
    duration: number;
    startBrightness: number;
    startVolume: number;
    pendingSeekTime: number | null;
  } | null = null;

  function showGestureHud(kind: 'seek' | 'volume' | 'brightness', label: string, pct?: number, autoHideMs = 0) {
    gestureOverlay = { kind, label, pct };
    if (gestureHideTimer) {
      clearTimeout(gestureHideTimer);
      gestureHideTimer = null;
    }
    if (autoHideMs > 0) {
      gestureHideTimer = setTimeout(() => {
        gestureOverlay = null;
        gestureHideTimer = null;
      }, autoHideMs);
    }
  }

  function isInteractiveGestureTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return !!target.closest('button, input, a, .watch-page__top-bar, .watch-page__bottom-controls, .watch-page__float-panel, .uiv2-ctx-menu, .watch-page__skip-row');
  }

  function onPlayerWheel(e: WheelEvent) {
    if (!player.useVideo || pipActive || popoverType) return;
    if (e.ctrlKey || e.metaKey) return;
    const targetEl = e.target instanceof Element ? e.target : null;
    const overVolume = !!targetEl?.closest('.watch-page__vol-wrap');
    if (!overVolume && isInteractiveGestureTarget(e.target)) return;
    if (Math.abs(e.deltaY) < 4) return;
    e.preventDefault();
    adjustVolume(e.deltaY < 0 ? 1 : -1);
  }

  function onPlayerTouchStart(e: TouchEvent) {
    if (!player.useVideo || pipActive || popoverType || e.touches.length !== 1) {
      touchGesture = null;
      return;
    }
    if (isInteractiveGestureTarget(e.target)) {
      touchGesture = null;
      return;
    }
    const t = e.touches[0];
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    touchGesture = {
      startX: t.clientX,
      startY: t.clientY,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      mode: 'none',
      startTime: videoEl?.currentTime ?? 0,
      duration: videoEl?.duration && Number.isFinite(videoEl.duration) ? videoEl.duration : 0,
      startBrightness: screenBrightness,
      startVolume: player.muted ? 0 : player.volume,
      pendingSeekTime: null,
    };
  }

  function onPlayerTouchMove(e: TouchEvent) {
    if (!touchGesture || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchGesture.startX;
    const dy = t.clientY - touchGesture.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (touchGesture.mode === 'none') {
      if (absX < 14 && absY < 14) return;
      if (absX > absY * 1.15) {
        touchGesture.mode = 'seek';
      } else {
        const relX = (touchGesture.startX - (e.currentTarget as HTMLElement).getBoundingClientRect().left) / touchGesture.width;
        touchGesture.mode = relX < 0.5 ? 'brightness' : 'volume';
      }
    }

    if (touchGesture.mode === 'seek' && touchGesture.duration > 0) {
      e.preventDefault();
      // Полный свайп по ширине экрана = ±90 секунд
      const deltaSec = Math.round((dx / touchGesture.width) * 90);
      const targetSec = Math.max(0, Math.min(touchGesture.duration, touchGesture.startTime + deltaSec));
      touchGesture.pendingSeekTime = targetSec;
      const sign = deltaSec >= 0 ? '+' : '−';
      const mm = Math.floor(targetSec / 60);
      const ss = String(Math.floor(targetSec % 60)).padStart(2, '0');
      showGestureHud('seek', `${sign}${Math.abs(deltaSec)} с · ${mm}:${ss}`);
    } else if (touchGesture.mode === 'brightness') {
      e.preventDefault();
      const deltaPct = Math.round((-dy / (touchGesture.height * 0.65)) * 100);
      const next = Math.max(20, Math.min(100, touchGesture.startBrightness + deltaPct));
      screenBrightness = next;
      showGestureHud('brightness', `Яркость · ${next}%`, next);
    } else if (touchGesture.mode === 'volume') {
      e.preventDefault();
      const deltaPct = Math.round((-dy / (touchGesture.height * 0.65)) * 100);
      const next = Math.max(0, Math.min(100, touchGesture.startVolume + deltaPct));
      setVolume(next, { osd: false });
      showGestureHud('volume', next === 0 ? 'Звук выкл' : `Громкость · ${next}%`, next);
    }
  }

  function onPlayerTouchEnd() {
    if (!touchGesture) return;
    const g = touchGesture;
    touchGesture = null;
    if (g.mode === 'seek' && g.pendingSeekTime != null && videoEl) {
      if (canControlRoom()) {
        videoEl.currentTime = g.pendingSeekTime;
        if (inLobbyRoom()) sendToLobby('seek', g.pendingSeekTime);
        seedPlayerTimeFromVideo();
      }
    }
    if (g.mode !== 'none') {
      if (gestureHideTimer) clearTimeout(gestureHideTimer);
      gestureHideTimer = setTimeout(() => {
        gestureOverlay = null;
        gestureHideTimer = null;
      }, 450);
    }
  }

  function applyAnime4kPreset(type: Anime4kType, intensity: Anime4kIntensity) {
    if (!isGpuAvailable() && type !== 'off') return;
    const mapped = mapAnime4kPreset({ type, intensity });
    player.upscaleType = type;
    player.upscaleIntensity = intensity;
    player.upscaleEnabled = mapped.enabled;
    player.upscaleMode = mapped.mode;
    saveAppSettings({
      upscaleEnabled: mapped.enabled,
      upscaleMode: mapped.mode,
      upscaleType: type,
      upscaleIntensity: intensity,
      upscaleTargetRes: player.upscaleTargetRes,
    });
    if (mapped.enabled) void startUpscale(); else stopUpscale();
  }

  function applyAnime4kTargetRes(res: Anime4kTargetRes) {
    const next = normalizeAnime4kTargetRes(res);
    if (player.upscaleTargetRes === next) return;
    player.upscaleTargetRes = next;
    saveAppSettings({
      upscaleEnabled: player.upscaleEnabled,
      upscaleMode: player.upscaleMode,
      upscaleType: player.upscaleType,
      upscaleIntensity: player.upscaleIntensity,
      upscaleTargetRes: next,
    });
    if (player.upscaleEnabled && isGpuAvailable()) void startUpscale();
  }

  function applyAnime4kFromSettings(s: {
    upscaleEnabled?: boolean;
    upscaleMode?: number;
    upscaleType?: unknown;
    upscaleIntensity?: unknown;
    upscaleTargetRes?: unknown;
  }) {
    if (tvMode) return;
    const preset = normalizeAnime4kPreset(s);
    const mapped = mapAnime4kPreset(preset);
    const targetRes = normalizeAnime4kTargetRes(s.upscaleTargetRes);
    const same =
      player.upscaleType === preset.type &&
      player.upscaleIntensity === preset.intensity &&
      player.upscaleEnabled === mapped.enabled &&
      player.upscaleMode === mapped.mode &&
      player.upscaleTargetRes === targetRes;
    if (same) return;
    player.upscaleType = preset.type;
    player.upscaleIntensity = preset.intensity;
    player.upscaleEnabled = mapped.enabled;
    player.upscaleMode = mapped.mode;
    player.upscaleTargetRes = targetRes;
    if (mapped.enabled) startUpscale(); else stopUpscale();
  }

  function changePlaybackRate(rate: number, opts?: { osd?: boolean }) {
    if (inLobbyRoom()) {
      if (videoEl && videoEl.playbackRate !== 1) videoEl.playbackRate = 1;
      if (opts?.osd) showOsd('Скорость недоступна в совместном просмотре', { warn: true });
      return;
    }
    const next = clampPlaybackRate(rate);
    player.playbackRate = next;
    writeStoredPlaybackRate(next);
    if (videoEl) videoEl.playbackRate = next;
    if (opts?.osd) showOsd(formatPlaybackRate(next), { warn: next > PLAYBACK_RATE_WARN });
  }

  /** Re-apply saved speed after src/HLS reload (browser resets rate to 1). */
  function syncVideoPlaybackRate() {
    if (!videoEl) return;
    if (inLobbyRoom()) {
      videoEl.playbackRate = 1;
      return;
    }
    const rate = clampPlaybackRate(player.playbackRate);
    player.playbackRate = rate;
    videoEl.playbackRate = rate;
  }

  function enforceNormalRateInLobby() {
    if (!inLobbyRoom()) return;
    if (videoEl) videoEl.playbackRate = 1;
  }

  function restorePlaybackRateFromStore() {
    if (inLobbyRoom()) {
      enforceNormalRateInLobby();
      return;
    }
    player.playbackRate = readStoredPlaybackRate();
    syncVideoPlaybackRate();
  }

  function changeAspectRatio(aspect: string) {
    player.aspectRatio = aspect;
    if (canvasEl && aspect !== 'auto') {
      canvasEl.style.width = '';
      canvasEl.style.height = '';
    }
    if (player.upscaleEnabled && isGpuAvailable()) void startUpscale();
  }

  function changeSurroundMode(mode: SurroundMode, opts?: { osd?: boolean }) {
    const next = normalizeSurroundMode(mode);
    player.surroundMode = next;
    saveAppSettings({ audioSurround: next });
    if (videoEl && player.useVideo) {
      void core.surround.setEqGains(player.eqGains).then(() =>
        core.surround.setEqLevel(player.eqLevel).then(() =>
          core.surround.setMode(next).then(() =>
            core.surround.attach(videoEl).then(() => applyVolumeToMedia()),
          ),
        ),
      );
    } else {
      void core.surround.setMode(next);
    }
    if (opts?.osd) {
      showOsd(next === 'off' ? 'Объёмный звук выкл' : `Объёмный звук · ${surroundModeLabel(next)}`);
    }
  }

  let eqSaveTimer: ReturnType<typeof setTimeout> | null = null;

  /** Плоский объект для IPC — Svelte $state proxy через Electron часто теряется. */
  function plainEqGains(): EqGains {
    return normalizeEqGains({ ...player.eqGains });
  }

  function persistEqSettings(opts?: { immediate?: boolean }) {
    const payload = {
      audioEqGains: plainEqGains(),
      audioEqLevel: normalizeEqLevel(player.eqLevel),
    };
    if (opts?.immediate) {
      if (eqSaveTimer != null) {
        clearTimeout(eqSaveTimer);
        eqSaveTimer = null;
      }
      void saveAppSettings(payload);
      return;
    }
    if (eqSaveTimer != null) clearTimeout(eqSaveTimer);
    eqSaveTimer = setTimeout(() => {
      eqSaveTimer = null;
      void saveAppSettings({
        audioEqGains: plainEqGains(),
        audioEqLevel: normalizeEqLevel(player.eqLevel),
      });
    }, 200);
  }

  function ensureEqMode() {
    if (player.surroundMode !== 'equalizer') {
      changeSurroundMode('equalizer');
    } else if (videoEl && player.useVideo && !core.surround.attached) {
      void core.surround.setEqGains(player.eqGains).then(() =>
        core.surround.setEqLevel(player.eqLevel).then(() =>
          core.surround.setMode('equalizer').then(() =>
            core.surround.attach(videoEl).then(() => applyVolumeToMedia()),
          ),
        ),
      );
    }
  }

  function changeEqBand(band: EqBandId, gainDb: number) {
    const gain = clampEqGain(gainDb);
    player.eqGains = { ...player.eqGains, [band]: gain };
    void core.surround.setEqGains({ [band]: gain });
    ensureEqMode();
    persistEqSettings();
  }

  function changeEqLevel(gainDb: number) {
    const gain = clampEqGain(gainDb);
    player.eqLevel = gain;
    void core.surround.setEqLevel(gain);
    ensureEqMode();
    persistEqSettings();
  }

  function resetEqBands() {
    player.eqGains = defaultEqGains();
    player.eqLevel = 0;
    void core.surround.setEqGains(player.eqGains);
    void core.surround.setEqLevel(0);
    persistEqSettings({ immediate: true });
  }

  function pickQualityForMap(
    qualityMap: Record<string, string>,
    fallbackQuality: string,
    fallbackUrl: string,
  ): { quality: string; url: string } {
    const fallback = {
      quality: fallbackQuality,
      url: (fallbackQuality && qualityMap[fallbackQuality]) || fallbackUrl,
    };
    if (!adaptiveQualityByWindow || qualityManualLock) return fallback;
    if (Object.keys(qualityMap).length === 0) return fallback;
    const picked = pickAdaptiveQuality(qualityMap, getPlayerViewportWidth());
    if (!picked || !qualityMap[picked]) return fallback;
    return { quality: picked, url: qualityMap[picked] };
  }

  function applyQualityMap(
    qualityMap: Record<string, string>,
    fallbackQuality: string,
    fallbackUrl: string,
    opts?: { resetManualLock?: boolean },
  ): { quality: string; url: string } {
    if (opts?.resetManualLock) qualityManualLock = false;
    splitAudioMaster = '';
    player.availableQualities = qualityMap;
    const resolved = pickQualityForMap(qualityMap, fallbackQuality, fallbackUrl);
    player.currentQuality = resolved.quality;
    return resolved;
  }

  function scheduleAdaptiveQuality() {
    if (!adaptiveQualityByWindow || qualityManualLock) return;
    if (!player.useVideo || player.loadState !== 'ready') return;
    if (adaptiveQualityTimer) clearTimeout(adaptiveQualityTimer);
    adaptiveQualityTimer = setTimeout(() => {
      adaptiveQualityTimer = null;
      void applyAdaptiveQualityIfNeeded();
    }, 420);
  }

  async function applyAdaptiveQualityIfNeeded(opts?: { force?: boolean; osd?: boolean }) {
    if (!adaptiveQualityByWindow) return;
    if (qualityManualLock && !opts?.force) return;
    if (!player.useVideo || player.loadState !== 'ready') return;
    const map = player.availableQualities;
    if (Object.keys(map).length < 2) return;
    const picked = pickAdaptiveQuality(map, getPlayerViewportWidth());
    if (!picked || picked === player.currentQuality) return;
    await changeQuality(picked, { fromAdaptive: true, osd: opts?.osd });
  }

  /** Engine levels switch in place. Separate URLs need fresh watchdogs and seek restoration. */
  async function changeQuality(quality: string, opts?: { fromAdaptive?: boolean; osd?: boolean }) {
    if (tvMode && !opts?.fromAdaptive && quality === player.currentQuality) {
      qualityManualLock = quality !== 'auto';
      return;
    }
    if (streamQuality) {
      if (quality !== player.currentQuality && streamQuality.select(quality)) {
        player.currentQuality = quality;
        if (!opts?.fromAdaptive) qualityManualLock = quality !== 'auto';
      }
      return;
    }
    const src = player.availableQualities[quality];
    if (!src || quality === player.currentQuality) return;

    if (!opts?.fromAdaptive) qualityManualLock = quality !== 'auto';

    if (qualitySwap) return;
    const savedTime    = videoEl && !isNaN(videoEl.currentTime) ? videoEl.currentTime : 0;
    const wasPaused    = videoEl?.paused ?? true;

    localMediaSwap = true;
    isApplyingSync = true;
    preventAutoPause = false;
    if (inLobbyRoom()) {
      logLobbyAction({
        origin: 'local',
        action: 'player.quality',
        via: 'player',
        detail: { quality },
      });
      notifyLobbyBufferingFromUi();
    }

    player.currentQuality = quality;
    if (opts?.osd) showOsd(quality === 'auto' ? 'Авто' : `${quality}p`);
    if (!videoEl) {
      localMediaSwap = false;
      isApplyingSync = false;
      return;
    }
    const requestedHeight = src === splitAudioMaster && quality !== 'auto' ? quality : undefined;
    applyVideoAndUI(src, true, watchState.ep, watchState.title, watchState.sourceName,
      watchState.dubberId, savedTime, wasPaused || inLobbyRoom(), undefined, requestedHeight);
    const swap = new AbortController();
    qualitySwap = swap;
    const finish = () => {
      if (swap.signal.aborted) return;
      swap.abort();
      qualitySwap = null;
      localMediaSwap = false;
      upscaleHoldForNewFrame = false;
      if (applySyncTimer) clearTimeout(applySyncTimer);
      applySyncTimer = setTimeout(() => { isApplyingSync = false; applySyncTimer = null; }, 400);
      syncVideoPlaybackRate();
      seedPlayerTimeFromVideo();
      if (inLobbyRoom()) {
        requestLobbyCatchUpFromUi();
        if (pendingSync) applyPendingSync();
        armLobbyPlayerSyncedOnce();
      }
    };
    videoEl.addEventListener('loadeddata', finish, { once: true, signal: swap.signal });
    const timer = setTimeout(finish, 4000);
    swap.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }

  function openSettingsPopover() {
    if (popoverType === 'settings') return;
    popoverType = 'settings';
  }

  function seekRewindTime() {
    seekBySeconds(hotkeys.rewindSeconds);
  }

  function skipCarryKey() {
    if (localPlaybackPath) {
      return `local:${watchState.releaseId}:${watchState.dubberName}:${watchState.sourceName}:${watchState.ep}`;
    }
    return `${watchState.releaseId}:${watchState.dubberId}:${watchState.sourceId}:${watchState.ep}`;
  }

  function maybeVerifySkipMarksWithKodik(
    rId: number,
    sId: number,
    epPos: number,
    epName: string | null | undefined,
    dubId: string | number | null | undefined,
    existingSkip: SkipMarks | null | undefined,
    enabled: boolean,
    isStillCurrent: () => boolean,
  ) {
    if (!enabled || (existingSkip?.opening && existingSkip.ending)) return;
    void resolveVerifiedSkipMarks(existingSkip, {
      releaseId: rId,
      currentSourceId: sId,
      isCurrent: isStillCurrent,
      dubberId: positiveId(dubId),
      dubberName: watchState.dubberName,
      episodePosition: epPos,
      episodeName: epName,
      episodes,
    }).then((verified) => {
      if (!verified || !isStillCurrent()) return;
      if (!existingSkip || verified !== existingSkip) {
        setSkipMarks(mergeSkipMarks(skipMarksRaw, verified), { carry: false });
      }
    });
  }

  function setSkipMarks(raw: SkipMarks | null | undefined, opts?: { carry?: boolean }) {
    const key = skipCarryKey();
    if (skipMarksCarryKey !== key) {
      skipMarksCarry = null;
      skipMarksCarryKey = key;
    }
    const incoming = normalizeSkipMarks(raw);
    const next = opts?.carry ? mergeSkipMarks(incoming, skipMarksCarry) : incoming;
    skipMarksCarry = next;
    skipMarksCarryKey = key;
    skipMarksRaw = next;
  }

  const skipPrompt = $derived.by((): SkipMarkKind | null => {
    if (!skipMarks || !player.useVideo || player.loadState !== 'ready' || player.switching) return null;
    const t = player.currentTime;
    if (lobbyWaitOverlay || playerStarting) return null;
    if (skipMarkActive(t, skipMarks.opening, 'opening')) return 'opening';
    if (skipMarkActive(t, skipMarks.ending, 'ending')) return 'ending';
    return null;
  });

  $effect(() => {
    if (!skipPrompt) skipDismissedKind = null;
    else if (skipDismissedKind && skipPrompt !== skipDismissedKind) skipDismissedKind = null;
  });

  // Пока висит превью следующей серии — не показываем ending skip-row («Следующая серия N»),
  // иначе он всплывает позади плашки при клике/показе хрома.
  const skipPromptVisible = $derived.by(() => {
    if (!skipPrompt || skipPrompt === skipDismissedKind) return null;
    if (autoNextFired || player.switching) return null;
    if (nextPreviewVisible && skipPrompt === 'ending') return null;
    return skipPrompt;
  });

  const skipAutoPref = $derived.by((): 'auto' | 'watch' | null => {
    void skipPrefTick;
    if (!skipPromptVisible) return null;
    return getSkipAutoPref(watchState.releaseId, skipPromptVisible);
  });

  const skipToNextEpisode = $derived.by(() => {
    if (nextPreviewVisible || autoNextFired) return null;
    if (skipPrompt !== 'ending' || !endingIsAtEpisodeEnd(skipMarks?.ending, player.duration)) return null;
    if (nextEpisodePosition != null) return { ep: nextEpisodePosition, alt: false as const };
    if (nextEpAltDub) return { ep: nextEpAltDub.targetEp, alt: true as const };
    return null;
  });

  const skipToNextDisplayEp = $derived(displayNumberForPosition(skipToNextEpisode?.ep ?? null));

  const sausages = $derived.by(() =>
    buildTimelineSausages(player.duration, skipMarks?.opening ?? null, skipMarks?.ending ?? null),
  );

  const SKIP_AUTO_MS = 7000;
  const WATCH_AUTO_MS = 10000;
  let skipCountdownKind = $state<SkipMarkKind | null>(null);
  let watchCountdownPct = $state(0);

  function confirmWatchSkip(kind: SkipMarkKind, remember = true) {
    if (remember) rememberSkipPref(kind, 'watch');
    skipDismissedKind = kind;
    skipCountdownPct = 0;
    watchCountdownPct = 0;
  }

  /** Скрыть skip-UI без записи pref (следующая серия / автопереход). */
  function dismissSkipUiOnly() {
    if (skipPrompt) skipDismissedKind = skipPrompt;
    skipCountdownPct = 0;
    watchCountdownPct = 0;
  }

  $effect(() => {
    const kind = skipPromptVisible;
    const autoSkip = skipAutoPref === 'auto';
    const autoWatch = !!kind && !autoSkip;

    if (kind !== skipCountdownKind) {
      skipCountdownKind = kind;
      skipCountdownPct = 0;
      watchCountdownPct = 0;
    }

    if (!kind) {
      skipCountdownPct = 0;
      watchCountdownPct = 0;
      return;
    }

    const paused = player.paused;
    const blocked = inLobby || player.switching || lobbyWaitOverlay != null || autoNextFired;
    if (paused || blocked || !player.useVideo || player.loadState !== 'ready') return;

    if (autoSkip) {
      watchCountdownPct = 0;
      const range = untrack(() => (kind === 'opening' ? skipMarks?.opening : skipMarks?.ending) ?? null);
      const t = untrack(() => player.currentTime);
      const remainSec = range ? Math.max(0.5, range.end - t) : SKIP_AUTO_MS / 1000;
      const duration = Math.min(SKIP_AUTO_MS, Math.max(1500, remainSec * 1000));
      const elapsed0 = untrack(() => (skipCountdownPct / 100) * duration);
      const startedAt = performance.now() - elapsed0;
      let raf = 0;

      const tickFrame = (now: number) => {
        if (autoNextFired || player.switching) return;
        const elapsed = now - startedAt;
        skipCountdownPct = Math.min(100, (elapsed / duration) * 100);
        if (elapsed >= duration) {
          skipCountdownPct = 100;
          // Автотаймер только выполняет действие — pref не трогаем
          skipMediaMark(kind, false);
          return;
        }
        raf = tvMode ? window.setTimeout(() => tickFrame(performance.now()), 250) : requestAnimationFrame(tickFrame);
      };
      if (tvMode) tickFrame(performance.now());
      else raf = requestAnimationFrame(tickFrame);
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      player.overlayVisible = true;

      return () => {
        if (tvMode) clearTimeout(raf);
        else if (raf) cancelAnimationFrame(raf);
      };
    }

    if (autoWatch) {
      skipCountdownPct = 0;
      const duration = WATCH_AUTO_MS;
      const elapsed0 = untrack(() => (watchCountdownPct / 100) * duration);
      const startedAt = performance.now() - elapsed0;
      let raf = 0;

      const tickFrame = (now: number) => {
        if (autoNextFired || player.switching) return;
        const elapsed = now - startedAt;
        watchCountdownPct = Math.min(100, (elapsed / duration) * 100);
        if (elapsed >= duration) {
          watchCountdownPct = 100;
          // Автотаймер только прячет кнопки — pref не трогаем
          confirmWatchSkip(kind, false);
          return;
        }
        raf = tvMode ? window.setTimeout(() => tickFrame(performance.now()), 250) : requestAnimationFrame(tickFrame);
      };
      if (tvMode) tickFrame(performance.now());
      else raf = requestAnimationFrame(tickFrame);
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      player.overlayVisible = true;

      return () => {
        if (tvMode) clearTimeout(raf);
        else if (raf) cancelAnimationFrame(raf);
      };
    }
  });

  function rememberSkipPref(kind: SkipMarkKind, pref: 'auto' | 'watch') {
    setSkipAutoPref(watchState.releaseId, kind, pref);
    skipPrefTick += 1;
  }

  function skipMediaMark(kind: SkipMarkKind, remember = true) {
    if (inLobbyRoom() && lobby.controlMode === 'host' && lobby.myPeerId !== lobby.hostPeerId) return;
    const goNext = kind === 'ending' ? skipToNextEpisode : null;
    skipDismissedKind = kind;
    skipCountdownPct = 0;
    watchCountdownPct = 0;
    if (remember) rememberSkipPref(kind, 'auto');
    if (goNext) {
      if (goNext.alt && nextEpAltDub) {
        goToNextEpisodeInAltDub(nextEpAltDub);
        return;
      }
      goToEpisode(goNext.ep);
      return;
    }
    const range = kind === 'opening' ? skipMarks?.opening : skipMarks?.ending;
    if (!range || !videoEl) return;
    const dur = videoEl.duration;
    const target = Number.isFinite(dur) && dur > 0
      ? Math.min(range.end + 0.05, Math.max(0, dur - 0.05))
      : range.end;
    player.currentTime = target;
    videoEl.currentTime = target;
    sendToLobby('seek', inLobbyRoom() ? target : undefined);
    showOsd(kind === 'opening' ? 'Опенинг пропущен' : 'Эндинг пропущен');
    showAndSchedule();
  }

  function focusCenterPlayControl() {
    const root = document.querySelector<HTMLElement>('.watch-page');
    if (!root) return;
    const candidates = [
      root.querySelector<HTMLElement>('.watch-page__center-play-btn'),
      root.querySelector<HTMLElement>('.watch-page__play-btn'),
      root.querySelector<HTMLElement>('.watch-page__bottom-controls button'),
      root.querySelector<HTMLElement>('.watch-page__top-bar button'),
    ];
    for (const el of candidates) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') {
        el.focus({ preventScroll: true });
        return;
      }
    }
  }

  function focusInitialPlayerControl() {
    focusCenterPlayControl();
  }

  let prevTvPaused = false;
  let prevTvOverlayVisible = true;
  $effect(() => {
    if (!isTvMode()) return;
    const pausedNow = player.paused;
    const overlayNow = player.overlayVisible;
    const becamePaused = pausedNow && !prevTvPaused;
    const wokeUp = overlayNow && !prevTvOverlayVisible;
    const hidWhilePaused = !overlayNow && pausedNow;
    prevTvPaused = pausedNow;
    prevTvOverlayVisible = overlayNow;
    if (popoverType != null) return;
    if (becamePaused || wokeUp || hidWhilePaused) {
      void tick().then(() => {
        requestAnimationFrame(() => focusCenterPlayControl());
      });
    }
  });

  function onKeyDown(e: KeyboardEvent) {
    if (e.target instanceof Element && e.target.closest('.watch-lobby-sidebar, .watch-lobby-log')) return;
    if (isTypingTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const isArrowKey =
      e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight'
      || e.key === 'DPadUp' || e.key === 'DPadDown' || e.key === 'DPadLeft' || e.key === 'DPadRight';

    // Только на ТВ-версии при открытом интерфейсе плеера стрелки отдаём spatial-nav для навигации по кнопкам;
    // на ПК-версии клавиатурные горячие клавиши плеера (перемотка/громкость/пауза) работают как обычно.
    if (isTvMode() && (player.overlayVisible || popoverType != null)) {
      if (isArrowKey || e.key === 'Enter' || e.key === 'Select') {
        showAndSchedule();
      }
      if (isArrowKey) return;
    }

    // Esc: сначала закрыть меню; в фуллскрине — выйти.
    if (e.key === 'Escape' || e.code === 'Escape') {
      if (popoverType != null) return; // UiV2PopupMenu сам закроет
      if (!player.isFullscreen) return;
      e.preventDefault();
      e.stopPropagation();
      toggleFullscreen({ osd: true });
      return;
    }

    if (playerStarting || !player.useVideo || player.loadState !== 'ready') return;

    if (e.code === hotkeys.playPauseCode) {
      // Capture: один раз, без повторного срабатывания на focused button/tap-layer.
      e.preventDefault();
      e.stopPropagation();
      togglePlay();
      return;
    }
    if (e.code === hotkeys.seekBackCode) {
      e.preventDefault();
      seekBySeconds(-hotkeys.seekSeconds, { showOverlay: false });
      return;
    }
    if (e.code === hotkeys.seekForwardCode) {
      e.preventDefault();
      seekBySeconds(hotkeys.seekSeconds, { showOverlay: false });
      return;
    }
    if (e.code === hotkeys.rewindCode) {
      e.preventDefault();
      seekRewindTime();
      return;
    }
    if (e.code === hotkeys.volumeUpCode) {
      e.preventDefault();
      adjustVolume(1);
      return;
    }
    if (e.code === hotkeys.volumeDownCode) {
      e.preventDefault();
      adjustVolume(-1);
      return;
    }
    if (e.code === hotkeys.fullscreenCode) {
      e.preventDefault();
      toggleFullscreen({ osd: true });
      return;
    }
    if (e.code === hotkeys.alwaysOnTopCode) {
      e.preventDefault();
      if (pipActive) return;
      void toggleAlwaysOnTop({ osd: true });
    }
  }

  function onControllerAction(e: Event) {
    const ce = e as CustomEvent<{ action?: string }>;
    const action = ce.detail?.action;
    if (!action) return;

    if (action === 'showControls') {
      showAndSchedule();
      void tick().then(() => focusInitialPlayerControl());
      ce.preventDefault();
      return;
    }

    if (action === 'keepControls') {
      if (player.overlayVisible || popoverType != null) showAndSchedule();
      ce.preventDefault();
      return;
    }

    if (action === 'back') {
      if (popoverType != null) {
        popoverType = null;
        showAndSchedule();
        ce.preventDefault();
        return;
      }
      if (isTvMode() && player.overlayVisible && !player.paused) {
        player.overlayVisible = false;
        ce.preventDefault();
        return;
      }
      if (player.isFullscreen) {
        toggleFullscreen({ osd: true });
        ce.preventDefault();
        return;
      }
      onback?.();
      ce.preventDefault();
      return;
    }

    if (!player.useVideo || player.loadState !== 'ready') return;

    if (action === 'playPause') {
      togglePlay();
      showAndSchedule();
      if (isTvMode()) {
        void tick().then(() => focusInitialPlayerControl());
      }
      ce.preventDefault();
    } else if (action === 'seekBack') {
      seekBySeconds(-hotkeys.seekSeconds, { showOverlay: false });
      ce.preventDefault();
    } else if (action === 'seekForward') {
      seekBySeconds(hotkeys.seekSeconds, { showOverlay: false });
      ce.preventDefault();
    } else if (action === 'prevEp') {
      if (prevEpisodePosition != null) goToEpisode(prevEpisodePosition);
      ce.preventDefault();
    } else if (action === 'nextEp') {
      if (nextEpisodePosition != null) goToEpisode(nextEpisodePosition);
      ce.preventDefault();
    } else if (action === 'volumeUp') {
      adjustVolume(1);
      ce.preventDefault();
    } else if (action === 'volumeDown') {
      adjustVolume(-1);
      ce.preventDefault();
    } else if (action === 'fullscreen') {
      toggleFullscreen({ osd: true });
      ce.preventDefault();
    } else if (action === 'episodes') {
      popoverType = popoverType === 'series' ? null : 'series';
      showAndSchedule();
      ce.preventDefault();
    }
  }

  function onWheel(e: WheelEvent) {
    if (!hotkeys.ctrlWheelSpeed) return;
    if (!e.ctrlKey && !e.metaKey) return;
    if (!player.useVideo || player.loadState !== 'ready') return;
    if (e.target instanceof Element && e.target.closest('.watch-lobby-sidebar, .watch-lobby-log')) return;
    if (isTypingTarget(e.target)) return;
    e.preventDefault();
    if (inLobbyRoom()) {
      enforceNormalRateInLobby();
      showOsd('Скорость недоступна в совместном просмотре', { warn: true });
      showAndSchedule();
      return;
    }
    const direction: 1 | -1 = e.deltaY < 0 ? 1 : -1;
    changePlaybackRate(stepPlaybackRate(player.playbackRate, direction), { osd: true });
    showAndSchedule();
  }

  // ── Pending sync ───────────────────────────────────────────────────────────
  function applyRemotePlaybackSync(p: Record<string, unknown>, opts?: { barrier?: boolean }) {
    if (!videoEl || videoEl.hidden) {
      pendingSync = p;
      return;
    }
    isApplyingSync = true;
    preventAutoPause = true;
    const targetTime = typeof p.currentTime === 'number' ? p.currentTime : 0;
    const dur = videoEl.duration;
    const forceSeek = opts?.barrier === true;
    const remoteAction = p.action === 'play' || p.action === 'pause' || p.action === 'seek' || p.action === 'changeEpisode'
      ? String(p.action)
      : null;
    const localTime = Number.isFinite(videoEl.currentTime) ? videoEl.currentTime : 0;
    const timeReset = remoteAction !== 'seek' && remoteAction !== 'changeEpisode'
      && targetTime < 1 && localTime > 2.5;
    const applyTime = timeReset ? localTime : targetTime;
    if (Number.isFinite(dur) && dur > 0) {
      const drift = Math.abs(videoEl.currentTime - applyTime);
      // Мягкий порог: не дёргаем seek на мелких расхождениях, только если сильно разошлись или forceSeek (вход/барьер).
      const hardThreshold = remoteAction === 'seek' ? 0.65 : 2.6;
      if (!timeReset && (forceSeek || drift > hardThreshold)) {
        fluo.setProgress(Math.min(applyTime, dur), { origin: 'sync' });
      }
    } else if (applyTime > 0 && forceSeek) {
      fluo.setProgress(applyTime, { origin: 'sync' });
    }
    if (opts?.barrier || p.paused) {
      lastLobbyPausedIntent = true;
      fluo.pause({ origin: 'sync' });
      player.paused = true;
    } else {
      lastLobbyPausedIntent = false;
      fluo.play({ origin: 'sync' });
      player.paused = false;
    }
    seedPlayerTimeFromVideo();
    const guardMs = opts?.barrier ? 1600 : 1100;
    if (applySyncTimer) clearTimeout(applySyncTimer);
    applySyncTimer = window.setTimeout(() => {
      if (!lobbyBarrierPending) {
        isApplyingSync = false;
        preventAutoPause = false;
      }
      applySyncTimer = null;
    }, guardMs);
  }

  function applyPendingSync() {
    if (!pendingSync || !videoEl || videoEl.readyState < 2) return;
    if (localMediaSwap) return;
    const p = pendingSync;
    pendingSync = null;
    applyRemotePlaybackSync(p);
    applyLobbyJoinSeekIfNeeded();
  }

  function doAutoPlay() {
    if (localMediaSwap) return;
    if (pendingSync) { applyPendingSync(); return; }
    if (preventAutoPause || isApplyingSync) return;
    if (inLobbyRoom() && (player.paused || lastLobbyPausedIntent === true)) return;
    videoEl?.play().catch(() => {});
  }

  // ── Edge-sampled Ambilight (цвета по краям кадра, как на YouTube) ──────────
  let ambientGlowEl = $state<HTMLDivElement | null>(null);
  let ambientSampleCanvas: HTMLCanvasElement | null = null;
  let ambientSampleCtx: CanvasRenderingContext2D | null = null;
  let ambientTimer: ReturnType<typeof setInterval> | null = null;
  type Rgb = [number, number, number];
  const ambientColors: Record<'lt' | 'lb' | 'rt' | 'rb' | 'tc' | 'bc', Rgb> = {
    lt: [0, 0, 0],
    lb: [0, 0, 0],
    rt: [0, 0, 0],
    rb: [0, 0, 0],
    tc: [0, 0, 0],
    bc: [0, 0, 0],
  };

  function boostAmbientRgb(r: number, g: number, b: number): Rgb {
    // Мягкий gamma-подъём тёмных сцен + усиление насыщенности для заметного Ambilight
    const lift = (v: number) => Math.pow(Math.max(0, Math.min(255, v)) / 255, 0.78) * 255;
    const lr = lift(r);
    const lg = lift(g);
    const lb = lift(b);
    const avg = (lr + lg + lb) / 3;
    const sat = 1.45;
    const nr = Math.max(0, Math.min(255, avg + (lr - avg) * sat));
    const ng = Math.max(0, Math.min(255, avg + (lg - avg) * sat));
    const nb = Math.max(0, Math.min(255, avg + (lb - avg) * sat));
    return [nr, ng, nb];
  }

  function syncVideoAspectVar(v: HTMLVideoElement | null | undefined) {
    if (!v || v.videoWidth < 2 || v.videoHeight < 2) return;
    const ar = v.videoWidth / v.videoHeight;
    if (Number.isFinite(ar) && ar > 0.2 && ar < 5) {
      v.style.setProperty('--video-ar', ar.toFixed(6));
    }
  }

  function sampleEdgeZone(
    data: Uint8ClampedArray,
    w: number,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
  ): Rgb {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = (y * w + x) * 4;
        r += data[idx];
        g += data[idx + 1];
        b += data[idx + 2];
        n += 1;
      }
    }
    if (n === 0) return [0, 0, 0];
    return boostAmbientRgb(r / n, g / n, b / n);
  }

  function drawAmbientFrame(instant = false) {
    if (tvMode) return;
    const v = videoEl;
    const glow = ambientGlowEl;
    if (!v || !glow || !player.useVideo || pipActive || player.loadState !== 'ready' || player.switching) return;
    if (v.readyState < 2 || v.videoWidth < 2 || v.videoHeight < 2) return;
    if (!ambientSampleCanvas) {
      ambientSampleCanvas = document.createElement('canvas');
      ambientSampleCanvas.width = 16;
      ambientSampleCanvas.height = 9;
      ambientSampleCtx = ambientSampleCanvas.getContext('2d', { willReadFrequently: true, alpha: false });
    }
    const ctx = ambientSampleCtx;
    if (!ctx) return;
    try {
      ctx.drawImage(v, 0, 0, 16, 9);
      const data = ctx.getImageData(0, 0, 16, 9).data;
      const targets: Record<'lt' | 'lb' | 'rt' | 'rb' | 'tc' | 'bc', Rgb> = {
        lt: sampleEdgeZone(data, 16, 0, 2, 0, 4),
        lb: sampleEdgeZone(data, 16, 0, 2, 4, 8),
        rt: sampleEdgeZone(data, 16, 13, 15, 0, 4),
        rb: sampleEdgeZone(data, 16, 13, 15, 4, 8),
        tc: sampleEdgeZone(data, 16, 4, 11, 0, 1),
        bc: sampleEdgeZone(data, 16, 4, 11, 7, 8),
      };
      const alpha = instant ? 1 : 0.24;
      (Object.keys(targets) as Array<keyof typeof targets>).forEach((k) => {
        const cur = ambientColors[k];
        const tgt = targets[k];
        cur[0] += (tgt[0] - cur[0]) * alpha;
        cur[1] += (tgt[1] - cur[1]) * alpha;
        cur[2] += (tgt[2] - cur[2]) * alpha;
      });
      const rgb = (c: Rgb) => `${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}`;
      const lt = rgb(ambientColors.lt);
      const lb = rgb(ambientColors.lb);
      const rt = rgb(ambientColors.rt);
      const rb = rgb(ambientColors.rb);
      const tc = rgb(ambientColors.tc);
      const bc = rgb(ambientColors.bc);
      glow.style.backgroundImage =
        `radial-gradient(ellipse 52% 66% at 0% 24%, rgba(${lt}, 0.72) 0%, rgba(${lt}, 0.3) 48%, transparent 80%), `
        + `radial-gradient(ellipse 52% 66% at 0% 78%, rgba(${lb}, 0.72) 0%, rgba(${lb}, 0.3) 48%, transparent 80%), `
        + `radial-gradient(ellipse 52% 66% at 100% 24%, rgba(${rt}, 0.72) 0%, rgba(${rt}, 0.3) 48%, transparent 80%), `
        + `radial-gradient(ellipse 52% 66% at 100% 78%, rgba(${rb}, 0.72) 0%, rgba(${rb}, 0.3) 48%, transparent 80%), `
        + `radial-gradient(ellipse 72% 48% at 50% 0%, rgba(${tc}, 0.58) 0%, rgba(${tc}, 0.22) 48%, transparent 78%), `
        + `radial-gradient(ellipse 72% 48% at 50% 100%, rgba(${bc}, 0.58) 0%, rgba(${bc}, 0.22) 48%, transparent 78%)`;
    } catch {
      /* CORS tainted stream — ambient stays dark gracefully */
    }
  }

  function startAmbientLoop() {
    if (tvMode || ambientTimer) return;
    ambientTimer = setInterval(() => {
      if (!player.paused) drawAmbientFrame(false);
    }, 110);
  }

  function stopAmbientLoop() {
    if (ambientTimer) {
      clearInterval(ambientTimer);
      ambientTimer = null;
    }
  }

  // ── ResizeObserver + window resize: пересчёт апскейла при смене размера окна
  let ro: ResizeObserver | null = null;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  let winResizeHandler: (() => void) | null = null;

  function syncUpscaleCssImmediate() {
    if (!player.upscaleEnabled || !core.upscale.active || !videoEl || !canvasEl) return;
    if (videoEl.videoWidth < 2 || videoEl.videoHeight < 2) return;
    const layout = core.upscale.desiredLayout({
      video: videoEl,
      canvas: canvasEl,
      aspectRatio: player.aspectRatio,
      targetHeight: anime4kTargetHeight(player.upscaleTargetRes),
      pixelRatio: 1,
    });
    if (layout) {
      core.upscale.applyCssLayout(layout, canvasEl, player.aspectRatio);
    }
  }

  function scheduleUpscaleResize() {
    if (!player.upscaleEnabled || !isGpuAvailable()) return;
    if (localMediaSwap || upscaleHoldForNewFrame) return;
    if (!videoEl || videoEl.readyState < 1) return;
    // Мгновенно подгоняем CSS-размер без 380мс задержки, чтобы не было «залипания» кадра в углу.
    syncUpscaleCssImmediate();
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      if (!player.upscaleEnabled || !videoEl || videoEl.readyState < 1) return;
      bindCoreEls();
      const canvas = core.canvas;
      if (core.upscale.active && canvas) {
        const layout = core.upscale.desiredLayout({
          video: videoEl,
          canvas,
          aspectRatio: player.aspectRatio,
          targetHeight: anime4kTargetHeight(player.upscaleTargetRes),
          pixelRatio: 1,
        });
        if (
          layout &&
          core.upscale.inputWidth === videoEl.videoWidth &&
          core.upscale.inputHeight === videoEl.videoHeight &&
          canvas.width === layout.bufferW &&
          canvas.height === layout.bufferH
        ) {
          core.upscale.applyCssLayout(layout, canvas, player.aspectRatio);
          return;
        }
      }
      startUpscale();
    }, 220);
  }

  function onPlayerAreaResize() {
    scheduleUpscaleResize();
    scheduleAdaptiveQuality();
  }

  function initResizeObserver() {
    if (typeof ResizeObserver === 'undefined') return;
    ro?.disconnect();
    ro = new ResizeObserver(() => onPlayerAreaResize());
    const wrap = document.querySelector('.watch-page__player-area')
      ?? document.querySelector('.watch-page__player-wrap');
    const area = (wrap instanceof HTMLElement ? wrap : null) ?? canvasEl?.parentElement;
    if (area) ro.observe(area);
    winResizeHandler = () => onPlayerAreaResize();
    window.addEventListener('resize', winResizeHandler);
  }

  async function startLocalFilePlayback(
    filePath: string,
    epOverride?: number,
    dubName?: string,
    srcName?: string,
  ) {
    if (inLobbyRoom()) {
      showOsd('В комнате нельзя переключиться на скачанные файлы', { warn: true });
      return;
    }
    lobbyIdleMode = false;
    soloEmptyIdle = false;
    localPlaybackPath = filePath;
    externalPlaybackUrl = '';
    const fileUrl = pathToLocalMediaUrl(filePath);
    if (!fileUrl) {
      player.loadState = 'error';
      player.errorText = 'Файл не найден.';
      return;
    }
    if (epOverride != null && episodeIndex(epOverride) != null) watchState.ep = epOverride;
    const dub = (dubName || watchState.dubberName || 'Скачанное').trim();
    const src = (srcName || watchState.sourceName || 'Скачано').trim();
    watchState.dubberName = dub;
    watchState.sourceName = src;
    if (!watchState.dubberId) watchState.dubberId = String(stableLocalId('dub', dub));
    if (!watchState.sourceId) watchState.sourceId = String(stableLocalId('src', src));
    player.loadState = 'ready';
    setSkipMarks(null);
    skipDismissedKind = null;
    await tick();
    applyVideoAndUI(fileUrl, true, watchState.ep, watchState.title, src, watchState.dubberId);
    showAndSchedule();
    await loadLocalContextForFile(filePath);
    void loadSkipMarksForLocalPlayback();
  }

  async function rememberCdnsAndSync(urls: Array<string | undefined | null>): Promise<boolean> {
    let added = false;
    for (const u of urls) {
      if (u) added = rememberVideoCdnFromUrl(u) || added;
    }
    await syncExtraVideoHostsToMain();
    return added;
  }

  async function retryExternalPlayback(failedUrl?: string): Promise<boolean> {
    if (!externalPlaybackUrl) return false;
    if (externalCdnRetrying) return true;
    if (externalCdnRetryCount >= 2) return false;
    externalCdnRetrying = true;
    externalCdnRetryCount += 1;
    try {
      await rememberCdnsAndSync([externalPlaybackUrl, failedUrl, player.playUrl]);
      showOsd('CDN добавлен, пробую воспроизвести снова');
      await tick();
      await new Promise((r) => setTimeout(r, 250));
      const url = externalPlaybackUrl;
      const opts = lastExternalOpts;
      await startExternalUrlPlayback(url, opts, true);
      return player.loadState !== 'error';
    } finally {
      externalCdnRetrying = false;
    }
  }

  async function startExternalUrlPlayback(
    mediaUrl: string,
    opts?: { title?: string; referer?: string; pageUrl?: string; cookies?: string },
    isRetry = false,
  ) {
    const raw = String(mediaUrl || '').trim();
    if (!raw || !/^https?:\/\//i.test(raw)) {
      player.loadState = 'error';
      player.errorText = 'Некорректная ссылка на видео.';
      return;
    }
    if (inLobbyRoom()) {
      showOsd('В комнате нельзя открыть внешнее видео', { warn: true });
      return;
    }
    lobbyIdleMode = false;
    soloEmptyIdle = false;
    localPlaybackPath = '';
    externalPlaybackUrl = raw;
    lastExternalOpts = opts;
    if (!isRetry) externalCdnRetryCount = 0;
    watchState.releaseId = '';
    watchState.sourceId = '';
    watchState.dubberId = '';
    watchState.ep = 1;
    watchState.title = (opts?.title || '').trim() || 'FetchAApp';
    watchState.sourceName = 'FetchAApp';
    watchState.dubberName = '';
    dubbers = [];
    episodes = [];
    invalidateDubbersPickerCache();
    beginMediaCover();

    const referer = (opts?.referer || opts?.pageUrl || '').trim();
    const headers: Record<string, string> = {};
    if (referer) headers.Referer = referer;
    if (opts?.cookies) headers.Cookie = opts.cookies;
    setEmbedMediaContext(referer || raw, Object.keys(headers).length ? headers : undefined);

    setOrigEpisodeUrl(raw);
    player.loadState = 'loading';
    await rememberCdnsAndSync([raw]);
    try {
      const { playUrl: pUrl, useVideo: uv, qualityMap, currentQuality: cq, skip, error: resolveError } = await core.resolve(raw, false);
      await rememberCdnsAndSync([pUrl, ...Object.values(qualityMap || {})]);
      const resolved = applyQualityMap(qualityMap, cq, pUrl, { resetManualLock: true });
      setSkipMarks(skip, { carry: false });
      player.loadState = 'ready';
      await tick();
      applyVideoAndUI(resolved.url, uv, 1, watchState.title, watchState.sourceName, '', undefined, undefined, resolveError);
      showAndSchedule();
    } catch {
      if (!isRetry) {
        const ok = await retryExternalPlayback(raw);
        if (ok) return;
      }
      player.loadState = 'error';
      player.errorText = userPlaybackError(raw);
    }
  }

  function namesLooselyEqual(a: string, b: string): boolean {
    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
    const x = norm(a);
    const y = norm(b);
    if (!x || !y) return false;
    return x === y || x.includes(y) || y.includes(x);
  }

  function isSkipCapableSourceName(name: string): boolean {
    return /kodik|anilibria|aniliberty|libria\.fun|aniqit/i.test(name);
  }

  async function resolveEpisodeEmbedForSkip(
    releaseId: number,
    episode: number,
  ): Promise<{ url: string } | null> {
    const api = (window as any).anixApi?.release;
    if (!api?.getEpisode) return null;

    const tryEpisode = async (sourceId: number): Promise<{ url: string } | null> => {
      try {
        const res = await api.getEpisode(releaseId, sourceId, episode);
        const url = res?.episode?.url;
        if (url) return { url: String(url) };
      } catch { /* ignore */ }
      return null;
    };

    const directSid = positiveId(watchState.sourceId);
    if (directSid != null) {
      const hit = await tryEpisode(directSid);
      if (hit) return hit;
    }

    if (!api.getDubbers || !api.getDubberSources) return null;

    let dubbers: DubberItem[] = [];
    try {
      const res = await api.getDubbers(releaseId);
      dubbers = (res?.types ?? []) as DubberItem[];
    } catch {
      return null;
    }
    if (dubbers.length === 0) return null;

    const wantDub = (watchState.dubberName || '').trim();
    const wantSrc = (watchState.sourceName || '').trim();
    const preferredDubId = positiveId(watchState.dubberId);

    const matchedDub = dubbers.find((d) => preferredDubId != null && d.id === preferredDubId)
      || dubbers.find((d) => wantDub && namesLooselyEqual(d.name, wantDub));

    const dubsToTry = matchedDub
      ? [matchedDub, ...dubbers.filter((d) => d.id !== matchedDub.id)]
      : dubbers;

    for (const dub of dubsToTry) {
      let sources: SourceItem[] = [];
      try {
        const res = await api.getDubberSources(releaseId, dub.id);
        sources = (res?.sources ?? []) as SourceItem[];
      } catch {
        continue;
      }
      if (sources.length === 0) continue;

      const matchedSrc = sources.find((s) => wantSrc && namesLooselyEqual(s.name, wantSrc));
      const skipCapable = sources.filter((s) => isSkipCapableSourceName(s.name));
      const ordered: SourceItem[] = [];
      const seen = new Set<number>();
      for (const s of [...(matchedSrc ? [matchedSrc] : []), ...skipCapable, ...sources]) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        ordered.push(s);
      }

      for (const src of ordered) {
        // Если озвучка совпала и источник задан — сначала только он;
        // skip-capable пробуем как запасной вариант ниже по списку.
        const hit = await tryEpisode(src.id);
        if (hit) return hit;
      }

      // Нашли нужную озвучку — не размазываемся по всем остальным без нужды
      if (matchedDub && dub.id === matchedDub.id) {
        const anySkipHit = ordered.some((s) => isSkipCapableSourceName(s.name) || (matchedSrc && s.id === matchedSrc.id));
        if (anySkipHit) {
          // уже перепробовали все источники этой озвучки
          continue;
        }
      }
    }

    return null;
  }

  let localSkipFetchGen = 0;

  async function loadSkipMarksForLocalPlayback() {
    const gen = ++localSkipFetchGen;
    const filePath = localPlaybackPath;
    const rId = positiveId(watchState.releaseId);
    const ep = watchState.ep;
    if (!filePath || rId == null || episodeIndex(ep) == null) {
      setSkipMarks(null);
      return;
    }

    try {
      const cached = await window.electron?.readDownloadSkipMarks?.(filePath);
      if (gen !== localSkipFetchGen || localPlaybackPath !== filePath) return;
      if (cached) setSkipMarks({ opening: cached.opening ?? null, ending: cached.ending ?? null }, { carry: true });

      const embed = await resolveEpisodeEmbedForSkip(rId, ep);
      if (gen !== localSkipFetchGen || localPlaybackPath !== filePath) return;
      if (!embed?.url) {
        if (!cached) setSkipMarks(null);
        return;
      }
      const res = await (window as any).anixApi?.release?.getDirectVideoLink?.(embed.url);
      if (gen !== localSkipFetchGen || localPlaybackPath !== filePath) return;
      const skip = normalizeSkipMarks(res?.skip);
      if (skip) {
        setSkipMarks(skip, { carry: true });
        void window.electron?.saveDownloadSkipMarks?.({ filePath, skip });
      } else if (!cached) {
        setSkipMarks(null);
      }
    } catch {
      if (gen !== localSkipFetchGen || localPlaybackPath !== filePath) return;
      // оставляем кэш, если уже показали
    }
  }

  function readVideoBuffer(v: HTMLVideoElement) {
    if (tvMode && !player.overlayVisible) return;
    const ranges: { start: number; end: number }[] = [];
    for (let i = 0; i < v.buffered.length; i++) {
      ranges.push({ start: v.buffered.start(i), end: v.buffered.end(i) });
    }
    player.bufferedRanges = ranges;
    player.bufferedEnd = ranges.length ? ranges[ranges.length - 1].end : 0;
  }

  function seedPlayerTimeFromVideo() {
    const v = videoEl;
    if (!v) return;
    if (isFinite(v.currentTime)) player.currentTime = v.currentTime;
    if (isFinite(v.duration) && v.duration > 0) player.duration = v.duration;
    player.paused = v.paused;
    readVideoBuffer(v);
  }

  let videoListenersAbort: AbortController | null = null;

  function bindVideoElementListeners(initialPaused = false) {
    const el = videoEl;
    if (!el) return;

    videoListenersAbort?.abort();
    videoListenersAbort = new AbortController();
    const { signal } = videoListenersAbort;

    applyVolumeToMedia();

    const fromEvent = (e: Event): HTMLVideoElement | null =>
      (e.currentTarget instanceof HTMLVideoElement ? e.currentTarget : el);

    el.addEventListener('timeupdate', (e) => {
      const v = fromEvent(e);
      if (!v) return;
      if (seekCommitTimer === null) {
        player.currentTime = v.currentTime;
      }
      player.duration    = v.duration || 0;
      readVideoBuffer(v);
      resyncPresenceIfDrifted(v);
      trackWatchProgress(v);
      if (player.upscaleEnabled && isGpuAvailable() && player.useVideo && !core.upscale.active
        && v.readyState >= 2 && v.videoWidth >= 2 && player.loadState === 'ready' && !player.switching) {
        scheduleUpscaleRestart();
      }
      if ((player.switching || player.loadState === 'loading' || player.loadState === 'error') && mediaHasRenderableFrame(v)) {
        revealPlayerMedia();
      }
    }, { signal });
    el.addEventListener('play',  () => {
      if (isApplyingSync || localMediaSwap || preventAutoPause) return;
      if (inLobbyRoom()) {
        if (lastLobbyPausedIntent === true) {
          try { el.pause(); } catch { /* ignore */ }
          return;
        }
        // Если уже играет с точки зрения лобби — не шлём повторный play (анти-петля play/pause!).
        if (lastLobbyPausedIntent === false && !player.paused) return;
        player.paused = false;
        sendToLobby('play');
        return;
      }
      player.paused = false;
      sendToLobby('play');
    }, { signal });
    el.addEventListener('resize', () => {
      // Смена разрешения видеопотока (например 480p ↔ 720p ↔ 1080p) — перестраиваем WebGPU-пайплайн,
      // иначе кадр рисуется в левый верхний угол старого буфера!
      syncVideoAspectVar(el);
      drawAmbientFrame();
      if (
        player.upscaleEnabled
        && isGpuAvailable()
        && core.upscale.active
        && (core.upscale.inputWidth !== el.videoWidth || core.upscale.inputHeight !== el.videoHeight)
      ) {
        void startUpscale();
      } else {
        scheduleUpscaleResize();
      }
    }, { signal });
    el.addEventListener('loadeddata', () => {
      syncVideoAspectVar(el);
      drawAmbientFrame(true);
      if (!el.paused) startAmbientLoop();
    }, { signal });
    const checkFrame = () => { if (startupTarget !== null) revealPlayerMedia(); };
    for (const event of ['seeked', 'canplay', 'resize', 'timeupdate']) {
      el.addEventListener(event, checkFrame, { signal });
    }
    el.addEventListener('seeked', () => {
      drawAmbientFrame(true);
    }, { signal });
    el.addEventListener('timeupdate', () => {
      if (pipActive && !el.paused) pipLastPlayingAt = Date.now();
    }, { signal });
    el.addEventListener('play', () => {
      if (pipActive) pipLastPlayingAt = Date.now();
      drawAmbientFrame();
      startAmbientLoop();
    }, { signal });
    el.addEventListener('enterpictureinpicture', () => {
      if (!pipActive) setPipChrome(true);
      if (!el.paused) pipLastPlayingAt = Date.now();
      syncPlayerWindowTitle();
    }, { signal });
    el.addEventListener('leavepictureinpicture', () => {
      if (pipClosing || !pipActive) return;
      restoreAfterPip();
    }, { signal });
    el.addEventListener('pause', () => {
      resume.flush();
      if (isApplyingSync || localMediaSwap || preventAutoPause || el.seeking) return;
      if (inLobbyRoom()) {
        if (lastLobbyPausedIntent === false) {
          return;
        }
        if (lastLobbyPausedIntent === true && player.paused) return;
        player.paused = true;
        sendToLobby('pause');
        return;
      }
      player.paused = true;
      sendToLobby('pause');
    }, { signal });
    el.addEventListener('ended', () => {
      goToNextEpisodeAuto();
    }, { signal });
    el.addEventListener('progress', (e) => {
      const v = fromEvent(e);
      if (v) readVideoBuffer(v);
    }, { signal });
    el.addEventListener('loadedmetadata', (e) => {
      const v = fromEvent(e);
      if (!v) return;
      player.duration = v.duration || 0;
      if (!upscaleHoldForNewFrame) revealPlayerMedia();
      sendPresenceState();
      syncVideoPlaybackRate();
      if (!upscaleHoldForNewFrame && player.upscaleEnabled && isGpuAvailable()) scheduleUpscaleRestart();
      if (pendingSync && !localMediaSwap) applyPendingSync();
      applyLobbyJoinSeekIfNeeded();
      maybeArmLobbySyncAfterLoad(pendingBarrierPlayback);
    }, { signal });
    el.addEventListener('playing', () => {
      if (lastLobbyPausedIntent === true) return;
      player.paused = false;
      if (!upscaleHoldForNewFrame) revealPlayerMedia();
      if (!isApplyingSync) preventAutoPause = false;
      syncVideoPlaybackRate();
      if (!upscaleHoldForNewFrame && player.upscaleEnabled && isGpuAvailable() && !core.upscale.active) {
        scheduleUpscaleRestart();
      }
    }, { signal });
    el.addEventListener('resize', () => {
      restartUpscaleIfFrameSizeChanged();
    }, { signal });
    el.addEventListener('loadeddata', () => {
      if (!upscaleHoldForNewFrame) revealPlayerMedia();
      seedPlayerTimeFromVideo();
      if (!upscaleHoldForNewFrame && player.upscaleEnabled && isGpuAvailable() && !core.upscale.active) {
        scheduleUpscaleRestart();
      }
    }, { signal });
    const readHeight = () => { decodedHeight = el.videoHeight; };
    el.addEventListener('loadedmetadata', readHeight, { signal });
    el.addEventListener('resize', readHeight, { signal });
    seedPlayerTimeFromVideo();
    if (!initialPaused) {
      el.addEventListener('canplay', doAutoPlay, { once: true, signal });
      el.addEventListener('loadeddata', doAutoPlay, { once: true, signal });
      setTimeout(() => { if (!signal.aborted && el.paused && el.readyState < 2) doAutoPlay(); }, 800);
      doAutoPlay();
    }
    initResizeObserver();
  }

  // ── onMount ────────────────────────────────────────────────────────────────
  onMount(() => {
    try {
      const stored = localStorage.getItem(VOLUME_KEY);
      const v = stored != null ? Number(stored) : NaN;
      if (!isNaN(v) && v >= 0 && v <= 100) {
        player.volume = v;
        if (v > 0) volumeBeforeMute = v;
      }
    } catch {}
    player.playbackRate = readStoredPlaybackRate();

    {
      void Promise.all([
        loadAppSettings() as Promise<any>,
        tvMode ? Promise.resolve() : initWebGpuAvailability(true),
      ]).then(([s]) => {
        player.debugOverlay = s?.playerDebugOverlay === true;
        adaptiveQualityByWindow = s?.adaptiveQualityByWindow === true;
        hotkeys = normalizePlayerHotkeys(s?.playerHotkeys);
        player.surroundMode = normalizeSurroundMode(s?.audioSurround);
        player.eqGains = normalizeEqGains(s?.audioEqGains);
        player.eqLevel = normalizeEqLevel(s?.audioEqLevel);
        void core.surround.setEqGains(player.eqGains).then(() =>
          core.surround.setEqLevel(player.eqLevel).then(() =>
            core.surround.setMode(player.surroundMode).then(() => {
              if (videoEl && player.useVideo && needsWebAudio()) {
                return core.surround.attach(videoEl).then(() => applyVolumeToMedia());
              }
            }),
          ),
        );
        if (isGpuAvailable()) {
          applyAnime4kFromSettings(s ?? {});
        }
        if (adaptiveQualityByWindow) scheduleAdaptiveQuality();
      }).catch(() => {});
    }

    const flushEqOnLeave = () => {
      persistEqSettings({ immediate: true });
      resume.flush();
    };
    window.addEventListener('pagehide', flushEqOnLeave);
    window.addEventListener('beforeunload', flushEqOnLeave);

    inLobby = !!getCurrentRoomId();
    enforceNormalRateInLobby();
    void syncExtraVideoHostsToMain();

    if (initialLobbyCode && !getCurrentRoomId()) {
      void joinLobbyRoomAndOpenPlayer(initialLobbyCode).catch(() => {
        chooserOpen = true;
      });
    }

    if (releaseId) {
      void loadDownloadedEpisodes();
    }

    if (initialLocalFile) {
      void (async () => {
        await loadDownloadedEpisodes();
        const match = downloadedEpisodes.find((d) => d.filePath === initialLocalFile);
        if (match) {
          await selectDownloadedEpisode(match);
          return;
        }
        const inferred = inferLocalNamesFromPath(initialLocalFile);
        await startLocalFilePlayback(
          initialLocalFile,
          initialEp,
          initialDubName || inferred.dub || undefined,
          initialSrcName || inferred.src || undefined,
        );
      })();
    } else if (playbackMode === 'local' || playbackMode === 'external') {
      player.loadState = 'loading';
    } else if (!releaseId) {
      player.loadState = 'ready';
    } else if (!watchState.sourceId || !Number.isFinite(watchState.ep) || !(window as any).anixApi?.release?.getEpisode) {
      player.loadState = 'error';
      player.errorText = 'Неверные параметры просмотра.';
    } else {
    const rId = positiveId(releaseId);
    const sId = positiveId(watchState.sourceId);
    const dubId = positiveId(watchState.dubberId);
    if (rId == null || sId == null) {
      player.loadState = 'error';
      player.errorText = 'Неверные параметры просмотра.';
    } else {
    void (async () => {
      const initialLoadGen = ++episodeLoadGen;
      const isCurrent = () => initialLoadGen === episodeLoadGen;
      try {
        let ep = episodeIndex(watchState.ep) ?? 1;
        let episode: { url: string; name?: string; iframe?: boolean; qualityMap?: Record<string, string>; currentQuality?: string } | null = null;

        const direct = await (window as any).anixApi.release.getEpisode(rId, sId, ep);
        if (direct?.episode?.url) {
          episode = direct.episode;
        } else if (dubId != null) {
          const resolved = await resolveFirstAvailableEpisode(rId, sId, dubId, ep);
          if (resolved) {
            ep = resolved.position;
            episode = resolved.episode;
          }
        } else if (ep !== 0) {
          const zero = await (window as any).anixApi.release.getEpisode(rId, sId, 0);
          if (zero?.episode?.url) {
            ep = 0;
            episode = zero.episode;
          }
        }

        if (!isCurrent()) return;
        if (!episode?.url) {
          player.loadState = 'error';
          player.errorText = 'Серия недоступна.';
          return;
        }

        const selection = await resolvePlaybackSource(rId, sId, ep, dubId, episode, isCurrent);
        if (!isCurrent()) return;
        if (selection.source) {
          watchState.sourceId = String(selection.source.id);
          watchState.sourceName = selection.source.name;
        }
        setOrigEpisodeUrl(selection.url);
        const { playUrl: pUrl, useVideo: uv, qualityMap, currentQuality: cq, skip, error: resolveError } = selection.media;
        const resolved = applyQualityMap(qualityMap, cq, pUrl, { resetManualLock: true });
        watchState.ep = ep;
        setSkipMarks(skip, { carry: true });
        maybeVerifySkipMarksWithKodik(
          rId,
          selection.source?.id ?? sId,
          ep,
          episode?.name,
          dubId,
          skip,
          !new URLSearchParams(location.search).get('webplayer') && uv,
          isCurrent,
        );
        const start = uv
          ? await resolveStartPosition(ep, ep === initialEp ? initialSeek : undefined)
          : initialSeek;
        if (!isCurrent()) return;
        applyVideoAndUI(resolved.url, uv, ep, watchState.title, watchState.sourceName, watchState.dubberId, start, initialJoinPaused, resolveError);
        if (initialSeek != null && inLobbyRoom()) rememberLobbyJoinSeek(initialSeek);
        fetchEpisodesSilently();

        showAndSchedule();
      } catch {
        if (!isCurrent()) return;
        player.switching = false;
        player.loadState = 'error';
        player.errorText = 'Ошибка загрузки серии.';
      }
    })();
    }
    }

    const handlers: [string, EventListener][] = [
      ['anix:upscaleChanged', ((e: CustomEvent) => {
        applyAnime4kFromSettings((e.detail ?? {}) as {
          upscaleEnabled?: boolean;
          upscaleMode?: number;
          upscaleType?: unknown;
          upscaleIntensity?: unknown;
          upscaleTargetRes?: unknown;
        });
      }) as EventListener],

      ['anix:surroundChanged', ((e: CustomEvent) => {
        const mode = normalizeSurroundMode((e.detail as { audioSurround?: unknown } | null)?.audioSurround);
        changeSurroundMode(mode);
      }) as EventListener],

      ['anix:playerDebugChanged', ((e: CustomEvent) => {
        const d = e.detail as { playerDebugOverlay?: boolean };
        if (typeof d?.playerDebugOverlay === 'boolean') player.debugOverlay = d.playerDebugOverlay;
      }) as EventListener],

      ['anix:adaptiveQualityChanged', ((e: CustomEvent) => {
        const d = e.detail as { adaptiveQualityByWindow?: boolean };
        if (typeof d?.adaptiveQualityByWindow !== 'boolean') return;
        adaptiveQualityByWindow = d.adaptiveQualityByWindow;
        if (adaptiveQualityByWindow) {
          qualityManualLock = false;
          void applyAdaptiveQualityIfNeeded({ force: true, osd: true });
        }
      }) as EventListener],

      ['anix:playerHotkeysChanged', ((e: CustomEvent) => {
        hotkeys = normalizePlayerHotkeys(e.detail);
      }) as EventListener],

      ['lobby:wsJoined', (() => {
        if (!inLobby) sidebarOpen = true;
        inLobby = true;
        soloEmptyIdle = false;
        if (!watchState.releaseId && !isLocalPlaybackMode) {
          lobbyIdleMode = true;
          if (!watchState.title || watchState.title === 'Просмотр аниме') {
            watchState.title = 'Совместный просмотр';
          }
        }
        enforceNormalRateInLobby();
      }) as EventListener],

      ['lobby:left', (() => {
        inLobby = !!getCurrentRoomId();
        if (!inLobby) {
          sidebarOpen = false;
          lobby.resetRoom();
          restorePlaybackRateFromStore();
          if (!watchState.releaseId && !isLocalPlaybackMode) {
            lobbyIdleMode = false;
            soloEmptyIdle = true;
            watchState.title = 'Просмотр аниме';
          }
        }
      }) as EventListener],

      ['lobby:roomGone', (() => {
        inLobby = false;
        sidebarOpen = false;
        lobby.resetRoom();
        restorePlaybackRateFromStore();
        if (!watchState.releaseId && !isLocalPlaybackMode) {
          lobbyIdleMode = false;
          soloEmptyIdle = true;
          watchState.title = 'Просмотр аниме';
        }
      }) as EventListener],

      ['player:changeContent', ((e: CustomEvent) => {
        const p = e.detail as any;
        startsElsewhereOnce = typeof p?.currentTime === 'number' && p.currentTime > 0.5;
        if (p?.externalUrl) {
          if (inLobbyRoom()) {
            showOsd('В комнате нельзя открыть внешнее видео', { warn: true });
            return;
          }
          lobbyIdleMode = false;
          soloEmptyIdle = false;
          beginMediaCover();
          void startExternalUrlPlayback(String(p.externalUrl), {
            title: p.title != null ? String(p.title) : undefined,
            referer: p.referer != null ? String(p.referer) : undefined,
            pageUrl: p.pageUrl != null ? String(p.pageUrl) : undefined,
            cookies: p.cookies != null ? String(p.cookies) : undefined,
          });
          return;
        }
        if (p?.localFile) {
          // В комнате нельзя уходить на локальный файл — не трогаем watchState/топбар
          if (inLobbyRoom()) {
            showOsd('В комнате нельзя переключиться на скачанные файлы', { warn: true });
            return;
          }
          lobbyIdleMode = false;
          soloEmptyIdle = false;
          const nextReleaseId = p.releaseId != null && String(p.releaseId).trim() !== ''
            ? String(p.releaseId)
            : '';
          if (nextReleaseId) beginMediaCover(nextReleaseId);
          else beginMediaCover();
          watchState.title = p.title || watchState.title;
          // Сброс онлайн-контекста: сторонний файл не должен тянуть селекторы прошлого тайтла
          watchState.releaseId = nextReleaseId;
          watchState.sourceId = p.sourceId != null && String(p.sourceId).trim() !== ''
            ? String(p.sourceId)
            : '';
          watchState.dubberId = p.dubberId != null && String(p.dubberId).trim() !== ''
            ? String(p.dubberId)
            : '';
          if (p.ep != null && String(p.ep).trim() !== '') watchState.ep = parseInt(String(p.ep), 10);
          if (p.dubberName) watchState.dubberName = String(p.dubberName);
          else if (!nextReleaseId) watchState.dubberName = '';
          if (p.sourceName) watchState.sourceName = String(p.sourceName);
          else if (!nextReleaseId) watchState.sourceName = '';
          dubbers = [];
          episodes = [];
          invalidateDubbersPickerCache();
          void (async () => {
            const path = String(p.localFile);
            await loadLocalContextForFile(path);
            const match = downloadedEpisodes.find((d) => d.filePath === path);
            if (match) {
              await selectDownloadedEpisode(match);
              return;
            }
            const inferred = inferLocalNamesFromPath(path);
            await startLocalFilePlayback(
              path,
              p.ep != null && String(p.ep).trim() !== '' ? parseInt(String(p.ep), 10) : undefined,
              (p.dubberName && String(p.dubberName)) || inferred.dub || undefined,
              (p.sourceName && String(p.sourceName)) || inferred.src || undefined,
            );
          })();
          return;
        }
        if (!p?.releaseId || !p.sourceId || episodeIndex(p.ep) == null) return;
        if (p.webPlayer === true || p.local) {
          const current = new URLSearchParams(window.location.search);
          if (p.webPlayer === true) current.set('webplayer', '1');
          else current.delete('webplayer');
          window.history.replaceState(null, '', `${window.location.pathname}?${current.toString()}`);
        }
        lobbyIdleMode = false;
        soloEmptyIdle = false;
        externalPlaybackUrl = '';
        beginMediaCover(String(p.releaseId));
        watchState.releaseId  = p.releaseId;
        watchState.sourceId   = p.sourceId;
        watchState.ep         = episodeIndex(p.ep) ?? 0;
        watchState.title      = p.title      || watchState.title;
        watchState.sourceName = p.sourceName || '';
        watchState.dubberId   = p.dubberId   || '';
        watchState.dubberName = p.dubberName != null && p.dubberName !== '' ? String(p.dubberName) : '';
        invalidateDubbersPickerCache();
        if (p.local && !p.applyRoomPlayback) sendToLobby('changeEpisode', 0);
        isApplyingSync = true;
        const joinSeek = typeof p.currentTime === 'number' ? p.currentTime : (p.applyRoomPlayback ? 0 : undefined);
        if (p.applyRoomPlayback || inLobbyRoom()) rememberLobbyJoinSeek(joinSeek);
        loadEpisode(parseInt(p.releaseId, 10), parseInt(p.sourceId, 10), parseInt(p.ep, 10), p.title || watchState.title, p.sourceName || '', p.dubberId || '', p.applyRoomPlayback || p.local ? (joinSeek ?? 0) : joinSeek, p.applyRoomPlayback ? p.paused !== false : !!p.paused)
          .then((current) => {
            if (!current) return;
            fetchEpisodesSilently();
            applyLobbyJoinSeekIfNeeded();
            maybeArmLobbySyncAfterLoad(p);
          })
          .catch(() => {});
        if (applySyncTimer) clearTimeout(applySyncTimer);
        applySyncTimer = setTimeout(() => { isApplyingSync = false; applySyncTimer = null; }, 4000);
      }) as EventListener],

      ['player:applySync', ((e: CustomEvent) => {
        const p = e.detail as any;
        if (!p?.releaseId || !p.sourceId || episodeIndex(p.ep) == null) return;
        if (localMediaSwap) {
          pendingSync = p;
          logLobbyAction({
            origin: 'server',
            action: 'player.applySync.queued',
            playback: snapshotPlayback(p),
            via: 'player',
            note: 'смена качества/источника',
          });
          return;
        }
        const same = watchState.releaseId === p.releaseId && watchState.sourceId === p.sourceId && watchState.ep === Number(p.ep) && (watchState.dubberId || '') === (p.dubberId || '');
        const remoteAction = p.action === 'play' || p.action === 'pause' || p.action === 'seek';
        const inBarrier = needsLobbySyncReady();
        rememberLobbyJoinSeek(p.currentTime);
        if (same && player.loadState === 'error') {
          releaseLobbySyncAfterPlaybackError();
          return;
        }
        if (same && (videoEl?.hidden || !videoEl || videoEl.readyState < 2)) {
          pendingSync = p;
          applyLobbyJoinSeekIfNeeded();
          return;
        }
        if (same && remoteAction && videoEl && !videoEl.hidden) {
          applyRemotePlaybackSync(p, { barrier: inBarrier });
          applyLobbyJoinSeekIfNeeded();
          if (inLobbyRoom() && inBarrier) {
            armLobbyPlayerSyncedOnce(typeof p.currentTime === 'number' ? p.currentTime : undefined);
          }
          return;
        }
        isApplyingSync = true;
        if (same && videoEl && !videoEl.hidden && videoEl.readyState >= 2) {
          applyRemotePlaybackSync(p);
        } else if (same && videoEl && videoEl.readyState < 2) {
          lobbyStalePlaybackBeforeSwitch = null;
          pendingSync = p;
        } else if (!same) {
          if (
            lobbyStalePlaybackBeforeSwitch &&
            lobbyPlaybackMatchesStaleSnap(p as Record<string, unknown>, lobbyStalePlaybackBeforeSwitch)
          ) {
            isApplyingSync = false;
            return;
          }
          lobbyStalePlaybackBeforeSwitch = null;
          beginMediaCover(String(p.releaseId));
          watchState.releaseId = p.releaseId; watchState.sourceId = p.sourceId;
          watchState.dubberName = p.dubberName != null && p.dubberName !== '' ? String(p.dubberName) : '';
          invalidateDubbersPickerCache();
          loadEpisode(parseInt(p.releaseId, 10), parseInt(p.sourceId, 10), parseInt(p.ep, 10), p.title || watchState.title, p.sourceName || watchState.sourceName, p.dubberId || '', typeof p.currentTime === 'number' ? p.currentTime : undefined, !!p.paused)
            .then((current) => {
              if (!current) return;
              fetchEpisodesSilently();
              maybeArmLobbySyncAfterLoad(p);
            })
            .catch(() => {});
        }
        if (applySyncTimer) clearTimeout(applySyncTimer);
        applySyncTimer = setTimeout(() => { isApplyingSync = false; applySyncTimer = null; }, pendingSync ? 3000 : 1500);
      }) as EventListener],

      ['lobby:barrierSync', ((e: CustomEvent) => {
        if (!inLobbyRoom()) return;
        lobbyBarrierPending = true;
        lobbySyncAwaiting = true;
        isApplyingSync = true;
        const d = e.detail as {
          playback?: Record<string, unknown> | null;
          reason?: 'join' | 'episode' | 'buffer';
          joinerPeerId?: string | null;
        } | null;
        const pb = d?.playback ?? null;
        const reason = d?.reason ?? 'buffer';
        pendingBarrierPlayback = pb;

        if (reason === 'join') {
          const sameIds = !!(pb?.releaseId
            && watchState.releaseId === String(pb.releaseId)
            && watchState.sourceId === String(pb.sourceId)
            && watchState.ep === Number(pb.ep)
            && (watchState.dubberId || '') === String(pb.dubberId || ''));
          const same = sameIds && !!videoEl && !videoEl.hidden;
          if (same) {
            lastLobbyPausedIntent = true;
            preventAutoPause = true;
            try { videoEl.pause(); } catch { /* ignore */ }
            player.paused = true;
            notifyLobbyPlayerSyncedIfReady();
          } else if (sameIds && player.loadState === 'error') {
            notifyLobbyPlayerSyncedIfReady();
          } else if (pb?.releaseId && pb.sourceId && episodeIndex(pb.ep) != null) {
            beginMediaCover(String(pb.releaseId));
            watchState.releaseId = String(pb.releaseId);
            watchState.sourceId = String(pb.sourceId);
            watchState.dubberName = pb.dubberName != null && pb.dubberName !== '' ? String(pb.dubberName) : '';
            invalidateDubbersPickerCache();
            const seekTo = typeof pb.currentTime === 'number' ? pb.currentTime : 0;
            loadEpisode(parseInt(String(pb.releaseId), 10), parseInt(String(pb.sourceId), 10), parseInt(String(pb.ep), 10), String(pb.title || watchState.title), String(pb.sourceName || watchState.sourceName), String(pb.dubberId || ''), seekTo, true)
              .then((current) => {
                if (!current) return;
                fetchEpisodesSilently();
                maybeArmLobbySyncAfterLoad({ ...pb, currentTime: seekTo });
              })
              .catch(() => notifyLobbyPlayerSyncedIfReady());
          } else {
            try { videoEl?.pause(); } catch { /* ignore */ }
            armLobbyPlayerSyncedOnce(videoEl && !isNaN(videoEl.currentTime) ? videoEl.currentTime : undefined);
          }
          return;
        }

        const barrierSame = !!(pb?.releaseId && pb.sourceId && episodeIndex(pb.ep) != null
          && watchState.releaseId === String(pb.releaseId)
          && watchState.sourceId === String(pb.sourceId)
          && watchState.ep === Number(pb.ep)
          && (watchState.dubberId || '') === String(pb.dubberId || ''));
        if (barrierSame && videoEl && !videoEl.hidden) {
          applyRemotePlaybackSync(pb, { barrier: true });
          armLobbyPlayerSyncedOnce(typeof pb.currentTime === 'number' ? pb.currentTime : 0);
        } else if (pb?.releaseId && pb.sourceId && episodeIndex(pb.ep) != null && !barrierSame) {
          beginMediaCover(String(pb.releaseId));
          watchState.releaseId = String(pb.releaseId);
          watchState.sourceId = String(pb.sourceId);
          watchState.dubberName = pb.dubberName != null && pb.dubberName !== '' ? String(pb.dubberName) : '';
          invalidateDubbersPickerCache();
          const seekTo = reason === 'episode' ? 0 : (typeof pb.currentTime === 'number' ? pb.currentTime : 0);
          loadEpisode(parseInt(String(pb.releaseId), 10), parseInt(String(pb.sourceId), 10), parseInt(String(pb.ep), 10), String(pb.title || watchState.title), String(pb.sourceName || watchState.sourceName), String(pb.dubberId || ''), seekTo, true)
            .then((current) => {
              if (!current) return;
              fetchEpisodesSilently();
              maybeArmLobbySyncAfterLoad({ ...pb, currentTime: seekTo });
            })
            .catch(() => {
              localMediaSwap = false;
              isApplyingSync = false;
              notifyLobbyPlayerSyncedIfReady();
            });
        } else {
          armLobbyPlayerSyncedOnce();
        }
      }) as EventListener],

      ['lobby:syncState', ((e: CustomEvent) => {
        const d = e.detail as {
          blocked?: boolean; awaiting?: boolean; position?: number; paused?: boolean;
          releaseId?: string; ep?: string; roomCode?: string;
        } | null;
        if (typeof d?.position === 'number') {
          if (!inLobbyRoom() || d.roomCode !== lobby.roomCode || d.releaseId !== watchState.releaseId
            || Number(d.ep) !== watchState.ep || localMediaSwap || lobbyBarrierPending || isApplyingSync
            || !videoEl || videoEl.hidden || videoEl.seeking || videoEl.readyState < 2 || videoEl.ended) return;
          if (Math.abs(videoEl.currentTime - d.position) > 0.85 || videoEl.paused !== d.paused) {
            applyRemotePlaybackSync({ currentTime: d.position, paused: d.paused, action: 'seek' });
          }
          return;
        }
        lobbySyncAwaiting = !!d?.awaiting;
        if (!d?.blocked && !d?.awaiting) {
          lobbyBarrierPending = false;
          pendingBarrierPlayback = null;
        }
      }) as EventListener],

      ['lobby:syncResume', (() => {
        lobbyBarrierPending = false;
        lobbySyncAwaiting = false;
        pendingBarrierPlayback = null;
        preventAutoPause = false;
        isApplyingSync = false;
      }) as EventListener],

      ['lobby:proposal', ((e: CustomEvent) => {
        const d = e.detail as any;
        if (!d) return;
        if (d.type === 'vote' && d.proposalId) {
          lobby.voteProposal = {
            proposalId: d.proposalId,
            proposerLogin: d.proposerLogin ?? 'Участник',
            playback: d.playback ?? {},
            expiresAt: typeof d.expiresAt === 'number' ? d.expiresAt : undefined,
          };
          lobby.voteState    = 'vote';
        } else if (d.type === 'waiting') {
          lobby.waitingTitle = d.newPlayback?.title || 'новое аниме';
          lobby.voteState    = 'waiting';
        } else if (d.type === 'accepted') {
          lobby.showResult('Смена аниме одобрена!', 'accepted');
        } else if (d.type === 'rejected') {
          lobby.showResult(d.reason === 'timeout' ? 'Время голосования истекло' : 'Смена аниме отклонена', 'rejected');
        }
      }) as EventListener],

      ['player-fullscreen', ((e: CustomEvent) => { player.isFullscreen = e.detail === true; }) as EventListener],
      ['lobby:participantsList', ((e: CustomEvent) => {
        const detail = e.detail as { participants?: unknown[]; hostPeerId?: string | null } | unknown[] | null;
        const list = Array.isArray(detail)
          ? detail
          : Array.isArray((detail as { participants?: unknown[] } | null)?.participants)
            ? (detail as { participants: unknown[] }).participants
            : [];
        const hostId = !Array.isArray(detail) && detail && typeof detail === 'object'
          ? ((detail as { hostPeerId?: string | null }).hostPeerId != null
            ? String((detail as { hostPeerId?: string | null }).hostPeerId)
            : lobby.hostPeerId)
          : lobby.hostPeerId;
        if (hostId != null) lobby.hostPeerId = hostId;
        lobby.participants = (list as typeof lobby.participants).map((p) => ({
          ...p,
          isHost: !!(lobby.hostPeerId && String(p.peerId ?? '') === lobby.hostPeerId),
        }));
      }) as EventListener],

      ['lobby:activityFeed', ((e: CustomEvent) => {
        const d = e.detail as LobbyActivityEntry | null;
        if (!d?.type || !d.login) return;
        lobby.addLogEntry(d);
        lobby.addChat({
          id: `sys-${Date.now()}-${d.login}-${d.type}`,
          text: `${d.login} ${lobbyActionText(d.type)}`,
          login: d.login,
          avatar: d.avatar ?? null,
          ts: Date.now(),
          system: true,
        });
        if (d.type === 'left') {
          const pid = d.peerId != null ? String(d.peerId) : '';
          lobby.participants = pid
            ? lobby.participants.filter(p => String(p.peerId ?? p.id) !== pid)
            : lobby.participants.filter(p => p.login !== d.login);
        }
      }) as EventListener],

      ['lobby:session', ((e: CustomEvent) => {
        const session = e.detail as {
          inLobby?: boolean;
          roomCode?: string | null;
          roomName?: string | null;
          visibility?: 'public' | 'private' | 'closed' | null;
          participants?: unknown[];
          hostPeerId?: string | null;
          myPeerId?: string | null;
          moderatorPeerIds?: string[];
          mutedPeerIds?: Record<string, number>;
          settings?: { controlMode?: string; chatEnabled?: boolean; animeSelectMode?: string; episodeVoteEnabled?: boolean } | null;
        } | null;
        const wasInLobby = inLobby;
        const next = !!session?.inLobby;
        inLobby = next;
        if (next) {
          if (lobby.roomCode && lobby.roomCode !== session?.roomCode) lobby.resetRoom();
          if (!wasInLobby) sidebarOpen = true;
          chooserOpen = false;
          soloEmptyIdle = false;
          lobby.roomCode = String(session?.roomCode ?? '');
          if (session?.roomName != null) lobby.roomName = String(session.roomName);
          if (session?.visibility === 'public' || session?.visibility === 'private' || session?.visibility === 'closed') {
            lobby.visibility = session.visibility;
          }
          lobby.hostPeerId = session?.hostPeerId != null ? String(session.hostPeerId) : null;
          lobby.myPeerId = session?.myPeerId != null ? String(session.myPeerId) : null;
          if (Array.isArray(session?.moderatorPeerIds)) lobby.moderatorPeerIds = session.moderatorPeerIds;
          if (session?.mutedPeerIds && typeof session.mutedPeerIds === 'object') lobby.mutedPeerIds = session.mutedPeerIds;
          const mode = session?.settings?.controlMode;
          lobby.controlMode = mode === 'host' ? 'host' : 'everyone';
          const anime = session?.settings?.animeSelectMode;
          lobby.animeSelectMode = anime === 'host' || anime === 'vote' || anime === 'everyone'
            ? anime
            : (session?.settings?.episodeVoteEnabled === true || mode === 'vote' ? 'vote' : 'everyone');
          lobby.chatEnabled = session?.settings?.chatEnabled !== false;
          if (Array.isArray(session?.participants)) {
            const hostId = lobby.hostPeerId;
            const modSet = new Set(lobby.moderatorPeerIds);
            lobby.participants = (session.participants as typeof lobby.participants).map((p) => {
              const pid = String(p.peerId ?? '');
              const isHost = !!(hostId && pid === hostId);
              const isMod = !isHost && (!!p.isMod || p.role === 'mod' || modSet.has(pid));
              return {
                ...p,
                isHost,
                isMod,
                role: isHost ? 'host' : isMod ? 'mod' : 'member',
              };
            });
          }
          if (!watchState.releaseId && !isLocalPlaybackMode) {
            lobbyIdleMode = true;
            if (!watchState.title || watchState.title === 'Просмотр аниме') {
              watchState.title = 'Совместный просмотр';
            }
          }
          enforceNormalRateInLobby();
          // Хост, уже смотрящий тайтл, публикует часы. Гость при join этого делать не должен:
          // плеер ещё на 0:00 и иначе откатит комнату в начало.
          if (!wasInLobby && String(watchState.releaseId ?? '').trim()) {
            const iAmHost = !!lobby.myPeerId && !!lobby.hostPeerId && lobby.myPeerId === lobby.hostPeerId;
            if (iAmHost) sendToLobby('changeEpisode');
          }
          startLobbyPreviewLoop();
        } else {
          stopLobbyPreviewLoop();
          sidebarOpen = false;
          lobby.resetRoom();
          restorePlaybackRateFromStore();
          if (!watchState.releaseId && !isLocalPlaybackMode) {
            lobbyIdleMode = false;
            soloEmptyIdle = true;
            watchState.title = 'Просмотр аниме';
          }
        }
      }) as EventListener],

      ['lobby:chat', ((e: CustomEvent) => {
        const msg = e.detail as LobbyChatMessage | null;
        if (!msg?.id || (!msg.text && !msg.gifUrl)) return;
        lobby.addChat(msg);
      }) as EventListener],

      ['lobby:chatHistory', ((e: CustomEvent) => {
        const messages = (e.detail as { messages?: LobbyChatMessage[] } | null)?.messages;
        if (!Array.isArray(messages) || !messages.length) return;
        lobby.setChatHistory(messages);
      }) as EventListener],

      ['lobby:chatDeleted', ((e: CustomEvent) => {
        const id = (e.detail as { messageId?: string } | null)?.messageId;
        if (id) lobby.deleteChat(id);
      }) as EventListener],

      ['lobby:chatReaction', ((e: CustomEvent) => {
        const d = e.detail as { messageId?: string; reactions?: LobbyChatMessage['reactions'] } | null;
        if (d?.messageId && Array.isArray(d.reactions)) lobby.setChatReactions(d.messageId, d.reactions);
      }) as EventListener],

      ['lobby:chatError', ((e: CustomEvent) => {
        const d = e.detail as { message?: string; code?: string } | null;
        if (d?.message) lobby.showChatError(d.message);
      }) as EventListener],

      ['lobby:peerBuffering', ((e: CustomEvent) => {
        const d = e.detail as { peerId?: string; buffering?: boolean } | null;
        if (d?.peerId) lobby.setPeerBuffering(d.peerId, !!d.buffering);
      }) as EventListener],

      ['lobby:kicked', (() => {
        inLobby = false;
        sidebarOpen = false;
        lobby.resetRoom();
        showOsd('Вас выгнали из комнаты', { warn: true });
      }) as EventListener],

      ['lobby:participantKicked', ((e: CustomEvent) => {
        const login = String((e.detail as { login?: string | null } | null)?.login ?? '').trim();
        if (login) {
          lobby.addChat({
            id: `kick-${Date.now()}`,
            text: `${login} выгнали из комнаты`,
            login: 'Система',
            ts: Date.now(),
            system: true,
          });
        }
      }) as EventListener],

      ['lobby:playerWaitingOverlay', ((e: CustomEvent) => {
        const d = e.detail as LobbyWaitOverlay;
        lobbyWaitOverlay = d ?? null;
      }) as EventListener],

    ];

    handlers.forEach(([evt, fn]) => window.addEventListener(evt, fn));
    window.electron?.lobbyRequestSession?.();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('anix:controllerAction', onControllerAction);
    const onBrowserFullscreenChange = () => {
      if (typeof (window as any).electron?.togglePlayerFullScreen === 'function') return;
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      player.isFullscreen = !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
    };
    document.addEventListener('fullscreenchange', onBrowserFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onBrowserFullscreenChange);
    const wheelOpts: AddEventListenerOptions = { passive: false };
    window.addEventListener('wheel', onWheel, wheelOpts);
    window.addEventListener('pointermove', onPointerActivity, true);
    window.addEventListener('pointerdown', onPointerActivity, true);
    window.addEventListener('blur', onPointerLeaveWindow);

    return () => {
      episodeLoadGen += 1;
      qualitySwap?.abort();
      videoListenersAbort?.abort();
      videoListenersAbort = null;
      stopAmbientLoop();
      document.removeEventListener('fullscreenchange', onBrowserFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onBrowserFullscreenChange);
      persistEqSettings({ immediate: true });
      resume.flush();
      window.removeEventListener('pagehide', flushEqOnLeave);
      window.removeEventListener('beforeunload', flushEqOnLeave);
      handlers.forEach(([evt, fn]) => window.removeEventListener(evt, fn));
      stopLobbyPreviewLoop();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('anix:controllerAction', onControllerAction);
      window.removeEventListener('wheel', onWheel, wheelOpts);
      window.removeEventListener('pointermove', onPointerActivity, true);
      window.removeEventListener('pointerdown', onPointerActivity, true);
      window.removeEventListener('blur', onPointerLeaveWindow);
      stopUpscale();
      core.destroy();
      ro?.disconnect();
      if (winResizeHandler) window.removeEventListener('resize', winResizeHandler);
      lobby.destroy();
      if (applySyncTimer)  clearTimeout(applySyncTimer);
      if (idleTimer)       clearTimeout(idleTimer);
      if (osdTimer)        clearTimeout(osdTimer);
      if (reconnectUiTimer) clearTimeout(reconnectUiTimer);
      if (adaptiveQualityTimer) clearTimeout(adaptiveQualityTimer);
    };
  });

  const hideTvTimeline = $derived(tvMode && !player.overlayVisible && !inLobby);
  $effect(() => {
    if (tvMode && player.overlayVisible && videoEl) readVideoBuffer(videoEl);
  });

  const chromeProps = $derived({
    playbackLocked,
    releaseId: Number(watchState.releaseId),
    overlayVisible: player.overlayVisible,
    ep: watchState.ep,
    title: watchState.title,
    dubberName: watchState.dubberName,
    sourceName: watchState.sourceName,
    useVideo: player.useVideo,
    hasPrevEp,
    hasNextEp,
    prevEp: prevEpisodePosition,
    nextEp: nextEpisodePosition,
    nextEpAltDub: isLocalPlaybackMode ? null : nextEpAltDub,
    currentDubLabel,
    paused: player.paused,
    currentTime: hideTvTimeline ? '' : player.currentTimeDisplay,
    totalTime: player.totalTimeDisplay,
    progressPct: hideTvTimeline ? 0 : player.progressPct,
    bufferedPct: player.bufferedPct,
    bufferedRanges: player.bufferedRangePcts,
    duration: player.duration,
    previewUrl: player.useVideo ? player.playUrl : '',
    previewQualities: player.availableQualities,
    previewVideoElement: () => videoEl,
    sausages,
    skipPrompt: skipPromptVisible,
    skipNextEp: skipToNextDisplayEp,
    skipCountdownPct,
    watchCountdownPct,
    muted: player.muted,
    volume: player.volume,
    isFullscreen: player.isFullscreen,
    pipActive,
    episodes,
    dubbers,
    sources: !isLocalPlaybackMode && sourceStatusScope === currentSourceScope
      ? dubberSources.map((source) => ({
          ...source, availability: sourceStatus[source.id], episodeQuality: sourceEpisodeQualities[source.id],
        }))
      : dubberSources,
    downloadedEpisodes,
    downloadedPositions,
    localMode: isLocalPlaybackMode,
    currentDownloadedPath: localPlaybackPath,
    currentDubberId: watchState.dubberId,
    currentSourceId: watchState.sourceId,
    popoverType,
    popoverLoading,
    gpuAvailable: isGpuAvailable(),
    upscaleEnabled: player.upscaleEnabled,
    upscaleType: player.upscaleType,
    upscaleIntensity: player.upscaleIntensity,
    upscaleTargetRes: player.upscaleTargetRes,
    playbackRate: player.playbackRate,
    aspectRatio: player.aspectRatio,
    surroundMode: player.surroundMode,
    eqGains: player.eqGains,
    eqLevel: player.eqLevel,
    availableQualities: streamQuality
      ? Object.fromEntries((streamQuality.heights.length > 1 ? ['auto', ...streamQuality.heights] : streamQuality.heights)
          .map((quality) => [quality, '']))
      : singleHeight ? { [singleHeight]: player.playUrl } : player.availableQualities,
    currentQuality: singleHeight || player.currentQuality,
    speedLocked: inLobby,
    lastEpisodeTypeUpdateId,
    seekSeconds: hotkeys.seekSeconds,
    rewindSeconds: hotkeys.rewindSeconds,
    onprevEp: () => { if (prevEpisodePosition != null) goToEpisode(prevEpisodePosition); },
    onnextEp: () => { if (nextEpisodePosition != null) goToEpisode(nextEpisodePosition); },
    onnextAltDub: goToNextEpisodeInAltDub,
    ontogglePlay: togglePlay,
    onplay: () => togglePlay(),
    onseek: onSeek,
    ontoggleMute: toggleMute,
    onvolumechange: onVolumeChange,
    onchangeAnime4k: applyAnime4kPreset,
    onchangeAnime4kTargetRes: applyAnime4kTargetRes,
    onskipMark: () => { if (skipPromptVisible) skipMediaMark(skipPromptVisible); },
    onwatchSkip: () => {
      if (!skipPromptVisible) return;
      confirmWatchSkip(skipPromptVisible);
    },
    onopenSeries: openSeriesPopover,
    onopenDubbing: openDubbingPopover,
    onopenSource: openSourcePopover,
    onopenSettings: openSettingsPopover,
    onselectEp: goToEpisode,
    onselectDub: selectDubber,
    onselectSource: selectSource,
    onselectDownloadedDub: selectDownloadedDub,
    ontogglePinDub: togglePinDubber,
    onclosePopover: () => { popoverType = null; },
    onfullscreen: toggleFullscreen,
    onpip: () => togglePip({ osd: true }),
    onchangeRate: changePlaybackRate,
    onchangeAspect: changeAspectRatio,
    onchangeSurround: (mode) => changeSurroundMode(mode, { osd: true }),
    onchangeEq: changeEqBand,
    onchangeEqLevel: changeEqLevel,
    onresetEq: resetEqBands,
    onchangeQuality: changeQuality,
    onseekBack: () => seekBySeconds(-hotkeys.seekSeconds),
    onseekForward: () => seekBySeconds(hotkeys.seekSeconds),
    onseekRewind: seekRewindTime,
    inLobby,
    sidebarOpen,
    onback,
    onopenLobby: () => {
      if (inLobby) {
        sidebarOpen = !sidebarOpen;
        if (!sidebarOpen) actionLogOpen = false;
        return;
      }
      if (isLocalPlaybackMode) {
        showOsd('Совместный просмотр недоступен для скачанных файлов', { warn: true });
        return;
      }
      chooserOpen = true;
    },
  } satisfies PlayerChromeProps);
</script>

<div class="view view-watch">
  <div
    class="watch-page watch-page--anidesk {!player.useVideo ? 'watch-page--iframe-mode' : ''}"
    class:watch-page--pip={pipActive}
    class:watch-page--chrome-hidden={player.loadState === 'ready' && !player.overlayVisible && !pipActive}
    class:watch-page--error={player.loadState === 'error'}
    class:watch-page--lobby={inLobby}
    class:watch-page--lobby-sidebar={inLobby && sidebarOpen}
    class:watch-page--lobby-log={inLobby && sidebarOpen && actionLogOpen}
    bind:this={playerWrapEl}
    onpointermove={onPointerActivity}
    onpointerdown={onPointerActivity}
    onmouseenter={onPlayerEnter}
    onmouseleave={onPointerLeaveWindow}
    role="presentation"
  >
    <div
      class="watch-page__player-wrap"
      role="presentation"
      onwheel={onPlayerWheel}
      ontouchstart={onPlayerTouchStart}
      ontouchmove={onPlayerTouchMove}
      ontouchend={onPlayerTouchEnd}
      ontouchcancel={onPlayerTouchEnd}
    >
      <div class="watch-page__player-area">
        {#if screenBrightness < 100}
          <div
            class="watch-page__brightness-dim"
            style={`opacity:${((100 - screenBrightness) / 100).toFixed(3)}`}
            aria-hidden="true"
          ></div>
        {/if}
        <!-- svelte-ignore a11y_missing_attribute -->
        <iframe
          bind:this={iframeEl}
          class="watch-page__iframe"
          src={!player.useVideo ? player.playUrl : ''}
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          referrerpolicy="origin-when-cross-origin"
          hidden={player.useVideo || player.loadState !== 'ready' || player.switching || !watchState.releaseId}
          title="Видео плеер"
        ></iframe>
        {#if !tvMode}
          <div
            bind:this={ambientGlowEl}
            class="watch-page__ambient-glow"
            class:watch-page__ambient-glow--on={player.useVideo && player.loadState === 'ready' && !player.switching && !pipActive}
            aria-hidden="true"
          ></div>
          <div class="watch-page__ambient-keepalive" aria-hidden="true"></div>
        {/if}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video
          bind:this={videoEl}
          onwaiting={onSourceWait}
          onplaying={clearSourceWait}
          oncanplay={clearSourceWait}
          onpause={clearSourceWait}
          onemptied={clearSourceWait}
          class="watch-page__video {player.aspectRatio !== 'auto' ? `watch-page__video--ratio watch-page__video--ratio-${player.aspectRatio.replace('/', '-')}` : ''}"
          playsinline
          crossorigin={tvMode && preferNativeHls() ? undefined : 'anonymous'}
          hidden={!player.useVideo || player.loadState === 'error' || player.switching || player.loadState === 'loading'}
        ></video>
        {#if !tvMode}
          {#key upscaleCanvasEpoch}
            <canvas
              bind:this={canvasEl}
              class="watch-page__upscale-canvas {player.aspectRatio !== 'auto' ? `watch-page__upscale-canvas--ratio watch-page__upscale-canvas--ratio-${player.aspectRatio.replace('/', '-')}` : ''}"
              class:watch-page__upscale-canvas--on={player.upscaleCanvasOn && !player.switching && !pipActive}
            ></canvas>
          {/key}
        {/if}

        {#if pipActive}
          <div class="watch-page__pip-standby" role="status">
            {#if !tvMode && posterUrl}
              <img class="watch-page__pip-standby-bg" src={posterUrl} alt="" aria-hidden="true" />
            {/if}
            <div class="watch-page__pip-standby-card">
              <span class="watch-page__pip-standby-badge">Картинка в картинке</span>
              <h2 class="watch-page__pip-standby-title">{watchState.title || 'Воспроизведение'}</h2>
              <p class="watch-page__pip-standby-ep">{pipEpisodeLabel} открыта в окне PiP</p>
              <p class="watch-page__pip-standby-note">Видео воспроизводится поверх других окон. Anime4K автоматически вернётся, когда вы закроете PiP.</p>
              <div class="watch-page__pip-standby-actions">
                <UiV2Button
                  label="Вернуть в окно"
                  size="md"
                  variant="primary"
                  onclick={() => { void exitPip({ osd: true }); }}
                />
                {#if pipHidden}
                  <UiV2Button
                    label="Показать PiP"
                    size="md"
                    variant="chrome"
                    onclick={() => { void showPipWindow(); }}
                  />
                {:else}
                  <UiV2Button
                    label="Скрыть PiP"
                    size="md"
                    variant="chrome"
                    onclick={() => { void hidePipWindow(); }}
                  />
                {/if}
                <UiV2Button
                  label="Полный экран"
                  size="md"
                  variant="chrome"
                  onclick={() => { void exitPip({ fullscreen: true, osd: true }); }}
                />
              </div>
            </div>
          </div>
        {/if}

        {#if ((onback || isElectronStandalone) && playerStarting) || (isElectronStandalone && pipActive)}
          <div class="watch-page__loading-top" class:watch-page__loading-top--startup={playerStarting}>
            <div class="watch-page__loading-top-left">
              {#if onback}
                <UiV2RoundButton
                  size="sm"
                  label="Назад"
                  class="watch-page__back-btn"
                  onclick={(e) => { e.stopPropagation(); onback(); }}
                >
                  {@html iconArrowLeft(18)}
                </UiV2RoundButton>
              {/if}
              {#if watchState.title}
                <h1 class="watch-page__title">{watchState.title}</h1>
              {/if}
            </div>
            {#if isElectronStandalone && !player.isFullscreen}
              <WindowControls />
            {/if}
          </div>
        {/if}

        {#if playerStarting}
          <div class="watch-page__startup" role="status" aria-live="polite">
            <div class="watch-page__startup-steps" aria-hidden="true">
              <i></i><i class:active={startupTarget !== null}></i>
            </div>
            <strong>{startupTarget === null ? 'Подключаем источник' : startupTarget > 0 ? 'Продолжаем с ' + fmtTime(startupTarget) : 'Загружаем видео'}</strong>
            <span>{[watchState.dubberName, watchState.sourceName, watchState.ep > 0 ? watchState.ep + ' серия' : ''].filter(Boolean).join(' · ')}</span>
          </div>
        {:else if (lobbyIdleMode || soloEmptyIdle || inLobbyRoom()) && !watchState.releaseId && !isLocalPlaybackMode}
          <div class="watch-page__lobby-idle" role="status">
            {#if inLobbyRoom() || lobbyIdleMode}
              <p class="watch-page__lobby-idle-title">Совместный просмотр</p>
              <p class="watch-page__lobby-idle-hint">{roomGuest && lobby.animeSelectMode === 'host' ? 'Ждём, пока ведущий выберет аниме' : lobby.animeSelectMode === 'vote' && lobby.participants.length > 1 ? 'Предложите аниме в приложении для голосования' : 'Выберите аниме в приложении — оно откроется у всех в комнате'}</p>
            {:else}
              <p class="watch-page__lobby-idle-title">Просмотр аниме</p>
              <p class="watch-page__lobby-idle-hint">Выберите аниме в приложении</p>
            {/if}
          </div>
        {/if}

        {#if inLobby && lobbyWaitOverlay && player.loadState !== 'error'}
          <div class="watch-page__lobby-wait" role="status" aria-live="polite">
            {#if lobbyWaitOverlay.mode === 'peer'}
              <div class="watch-page__lobby-wait-row">
                {#if lobbyWaitOverlay.avatar}
                  <img
                    class="watch-page__lobby-wait-avatar"
                    src={resolveCdnAssetUrl(lobbyWaitOverlay.avatar)}
                    alt=""
                    referrerpolicy="no-referrer"
                  />
                {/if}
                <span class="watch-page__lobby-wait-text">
                  Ожидаем пользователя <strong>{lobbyWaitOverlay.login ?? 'Участник'}</strong>
                </span>
              </div>
              <p class="watch-page__lobby-wait-hint">Загрузка потока…</p>
            {:else if lobbyWaitOverlay.mode === 'localBuffering'}
              <p class="watch-page__lobby-wait-title">Загружаем поток…</p>
              <p class="watch-page__lobby-wait-hint">Синхронизация с комнатой</p>
            {/if}
          </div>
        {/if}
      </div>

      {#if player.loadState === 'error'}
        <div class="watch-page__player-error" role="alert">
          <p class="watch-page__player-error-title">
            {player.errorText || 'Не удалось загрузить видео'}
          </p>
          <p class="watch-page__player-error-hint">
            {#if playbackLocked}
              Попробуйте снова или попросите ведущего сменить источник
            {:else if playbackAlt}
              {#if inLobby}
                {playbackAlt.sameDubber
                  ? `Есть та же серия на ${playbackAlt.sourceName} — переключит у всех в комнате`
                  : `Есть та же серия в озвучке ${playbackAlt.dubberName} — переключит у всех в комнате`}
              {:else}
                {playbackAlt.sameDubber
                  ? `Есть та же серия на ${playbackAlt.sourceName}`
                  : `Есть та же серия в озвучке ${playbackAlt.dubberName}`}
              {/if}
            {:else}
              {inLobby
                ? 'Попробуйте снова или выберите другую озвучку / источник — смена будет у всех в комнате'
                : 'Попробуйте снова или выберите другую озвучку / источник'}
            {/if}
          </p>
          <div class="watch-page__player-error-actions">
            <UiV2Button
              label="Попробовать снова"
              size="md"
              variant="chrome"
              onclick={retryCurrentPlayback}
            />
            {#if playbackAlt && !playbackLocked}
              <UiV2Button
                label={playbackAltLabel(playbackAlt)}
                size="md"
                variant="primary"
                onclick={acceptPlaybackAlt}
              />
            {/if}
          </div>
        </div>
      {:else if !playerStarting && player.reconnecting && player.loadState !== 'loading' && !player.switching}
        <div class="watch-page__player-reconnect" role="status" aria-live="polite">
          <p class="watch-page__player-reconnect-title">Восстановление…</p>
        </div>
      {/if}

      {#if !playerStarting && (player.loadState === 'ready' || player.loadState === 'error')}
        {#if inLobby}
          <LobbyShell
            {...chromeProps}
            overlayVisible={player.overlayVisible}
            participants={lobby.participants}
            activityLog={lobby.activityLog}
            voteState={lobby.voteState}
            voteProposal={lobby.voteProposal}
            waitingTitle={lobby.waitingTitle}
            resultText={lobby.resultText}
            resultType={lobby.resultType}
            onvote={(id, accept) => lobby.handleVote(id, accept)}
          />
        {:else}
          <SoloShell {...chromeProps} overlayVisible={player.overlayVisible} />
        {/if}
      {/if}

      {#if !playerStarting && !tvMode && hasNextEp && nextPreviewEp != null && !inLobby && (nextPreviewUrl || nextPreviewVisible)}
        <NextEpisodePreview
          url={nextPreviewUrl}
          visible={nextPreviewVisible}
          nextEp={nextPreviewDisplayEp ?? nextPreviewEp}
          countdownPct={nextPreviewCountdownPct}
          mediaReady={nextPreviewReady}
          chromeUp={player.overlayVisible}
          bufferAt={NEXT_PREVIEW_BUFFER_AT}
          playAt={NEXT_PREVIEW_PLAY_AT}
          onready={() => { nextPreviewReady = true; }}
          onselect={() => {
            const wasPaused = Boolean(player.paused && !(videoEl?.ended));
            nextPreviewDismissed = true;
            autoNextFired = true;
            autoNextFromEp = watchState.ep;
            dismissSkipUiOnly();
            try { videoEl?.pause(); } catch { /* ignore */ }
            player.switching = true;
            if (nextEpisodePosition != null) goToEpisode(nextEpisodePosition, { initialPaused: wasPaused });
          }}
        />
      {/if}

      {#if !playerStarting && player.debugOverlay && player.useVideo}
        <pre class="watch-page__debug-hud">{debugHudText}</pre>
      {/if}

      {#if gestureOverlay}
        <div class="watch-page__gesture-hud" role="status" aria-live="polite">
          <span class="watch-page__gesture-label">{gestureOverlay.label}</span>
          {#if gestureOverlay.pct != null}
            <div class="watch-page__gesture-bar">
              <div class="watch-page__gesture-fill" style={`width:${gestureOverlay.pct}%`}></div>
            </div>
          {/if}
        </div>
      {/if}

      {#if osdText}
        <div
          class="watch-page__osd"
          class:watch-page__osd--warn={osdWarn}
          role="status"
          aria-live="polite"
        >{osdText}</div>
      {/if}

      <div
        class="watch-page__chrome-hotspot"
        aria-hidden="true"
        onclick={(e) => hotspotClicks.handle(e)}
        ondblclick={(e) => e.preventDefault()}
      ></div>
    </div>

    {#if inLobby}
      {#key lobby.roomCode}
      <LobbySidebar
        roomCode={lobby.roomCode}
        roomName={lobby.roomName}
        visibility={lobby.visibility}
        participants={lobby.participants}
        messages={lobby.chatMessages}
        myPeerId={lobby.myPeerId}
        hostPeerId={lobby.hostPeerId}
        moderatorPeerIds={lobby.moderatorPeerIds}
        mutedPeerIds={lobby.mutedPeerIds}
        iAmHost={!!(lobby.myPeerId && lobby.hostPeerId && lobby.myPeerId === lobby.hostPeerId)}
        chatEnabled={lobby.chatEnabled}
        controlMode={lobby.controlMode}
        animeSelectMode={lobby.animeSelectMode}
        actionLogOpen={actionLogOpen}
        chatError={lobby.chatError}
        collapsed={!sidebarOpen}
        ontogglelog={() => { actionLogOpen = !actionLogOpen; }}
        onleave={() => {
          if (window.electron?.lobbyLeaveFromPlayer) window.electron.lobbyLeaveFromPlayer();
          else void leaveLobbyRoomFromUi();
        }}
        oncollapse={() => { sidebarOpen = false; actionLogOpen = false; showAndSchedule(); void tick().then(() => document.querySelector<HTMLElement>('.watch-page__lobby-btn')?.focus()); }}
        onsend={(message) => {
          if (!lobby.chatEnabled) return;
          if (window.electron?.lobbyChatFromPlayer) {
            window.electron.lobbyChatFromPlayer(message);
            return;
          }
          sendLobbyChat(message);
        }}
        ondelete={(messageId) => {
          if (window.electron?.lobbyChatDeleteFromPlayer) {
            window.electron.lobbyChatDeleteFromPlayer(messageId);
            return;
          }
          deleteLobbyChatMessage(messageId);
        }}
        onreact={(messageId, emoji) => {
          if (window.electron?.lobbyChatReactFromPlayer) {
            window.electron.lobbyChatReactFromPlayer(messageId, emoji);
            return;
          }
          reactLobbyChatMessage(messageId, emoji);
        }}
        onkick={(peerId) => {
          if (window.electron?.lobbyKickFromPlayer) {
            window.electron.lobbyKickFromPlayer(peerId);
            return;
          }
          window.dispatchEvent(new CustomEvent('lobby:kickFromPlayer', { detail: { peerId } }));
        }}
        onmute={(peerId, durationMs) => {
          if (window.electron?.lobbyMuteFromPlayer) {
            window.electron.lobbyMuteFromPlayer(peerId, durationMs);
            return;
          }
          muteLobbyParticipant(peerId, durationMs);
        }}
        onsetModerator={(peerId, isMod) => {
          if (window.electron?.lobbySetModeratorFromPlayer) {
            window.electron.lobbySetModeratorFromPlayer(peerId, isMod);
            return;
          }
          setLobbyModerator(peerId, isMod);
        }}
        ontransferHost={(peerId) => {
          if (window.electron?.lobbyTransferHostFromPlayer) {
            window.electron.lobbyTransferHostFromPlayer(peerId);
            return;
          }
          window.dispatchEvent(new CustomEvent('lobby:transferHostFromPlayer', { detail: { peerId } }));
        }}
        onupdateSettings={(patch) => {
          if (window.electron?.lobbyUpdateSettingsFromPlayer) {
            window.electron.lobbyUpdateSettingsFromPlayer(patch);
            return;
          }
          updateLobbyRoomSettings(patch);
        }}
      />
      {/key}
      {#if actionLogOpen && sidebarOpen}
        <LobbyActionLogPanel onclose={() => { actionLogOpen = false; }} />
      {/if}
    {/if}
  </div>
</div>

{#if chooserOpen}
  <LobbyChooserOverlay onClose={() => { chooserOpen = false; }} getPlayback={getPlaybackPayload} />
{/if}
