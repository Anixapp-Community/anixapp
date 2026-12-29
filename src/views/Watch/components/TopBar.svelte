<script lang="ts">
  import { onMount } from 'svelte';
  import { sourcePlayerLabel } from '../../../utils/dubber-sources';
  import type { EpisodeItem, DubberItem, DownloadedEpisodeItem, PopoverType, SourceItem } from '../_types';
  import type { ChatMode } from '../_chatMode';
  import { chatOptions } from './ChatModeMenu.svelte';
  import UiButton from '../../../components/uikit-v3/UiButton.svelte';
  import UiIcon from '../../../components/uikit-v3/UiIcon.svelte';
  import UiIconButton from '../../../components/uikit-v3/UiIconButton.svelte';
  import UiTooltip from '../../../components/uikit-v3/UiTooltip.svelte';
  import { fade } from 'svelte/transition';
  import { uiDuration } from '../../../utils/ui-motion';
  import { iconArrowLeft, iconChevronDown, iconMic, iconTv, iconListVideo, iconLobbyCreate, iconLock } from '../../../components/uikit-v3/icons';
  import WindowControls from './WindowControls.svelte';
  import EpisodesPopover from './EpisodesPopover.svelte';
  import { isFillerEpisode } from '../../../utils/episode-filler';
  import DubbingPopover from './DubbingPopover.svelte';
  import SourcesPopover from './SourcesPopover.svelte';
  import { episodeHistoryLabel } from '../../../utils/episode-display';
  import {
    episodeMetaTitle,
    fetchReleaseEpisodeMeta,
    peekReleaseEpisodeMeta,
    type EpisodeMeta,
  } from '../../../services/episode-metadata';
  import { isTvMode } from '../../../platform/tv';

  interface Props {
    winFullscreen: boolean;
    releaseId: number;
    ep: number;
    title: string;
    dubberName: string;
    sourceName: string;
    episodes: EpisodeItem[];
    dubbers: DubberItem[];
    sources: SourceItem[];
    downloadedEpisodes: DownloadedEpisodeItem[];
    downloadedPositions: number[];
    localMode: boolean;
    currentDownloadedPath: string;
    currentDubberId: string;
    currentSourceId: string;
    popoverType: PopoverType;
    popoverLoading: boolean;
    lastEpisodeTypeUpdateId: number | null;
    playbackLocked?: boolean;
    inLobby: boolean;
    chatMode?: ChatMode;
    chatMenuOpen?: boolean;
    onopenSeries: () => void;
    onopenDubbing: () => void;
    onopenSource: () => void;
    onopenLobby?: (event: MouseEvent) => void;
    onback?: () => void;
    onselectEp: (ep: number) => void;
    onselectDub: (dub: DubberItem) => void;
    onselectSource: (src: SourceItem) => void;
    onselectDownloadedDub: (dubberName: string) => void;
    ontogglePinDub: (dub: DubberItem) => void | Promise<void>;
    onclosePopover: () => void;
  }

  let {
    winFullscreen, releaseId, ep, title, dubberName, sourceName,
    episodes, dubbers, sources,
    downloadedEpisodes, downloadedPositions, localMode, currentDownloadedPath,
    currentDubberId, currentSourceId, popoverType, popoverLoading, lastEpisodeTypeUpdateId,
    playbackLocked = false, inLobby, chatMode = 'panel', chatMenuOpen, onopenSeries, onopenDubbing, onopenSource, onopenLobby, onback,
    onselectEp, onselectDub, onselectSource, onselectDownloadedDub,
    ontogglePinDub, onclosePopover,
  }: Props = $props();

  let topBarEl = $state<HTMLDivElement | null>(null);
  let seriesAnchor = $state<HTMLDivElement | null>(null);
  let dubbingAnchor = $state<HTMLDivElement | null>(null);
  let sourceAnchor = $state<HTMLDivElement | null>(null);
  let seriesX = $state(0);
  let seriesY = $state(0);
  let dubbingX = $state(0);
  let dubbingY = $state(0);
  let sourceX = $state(0);
  let sourceY = $state(0);

  const tvMode = isTvMode();
  const isElectronWindow = $derived(typeof window !== 'undefined' && !!(window as any).electron && !onback);
  let winPinned = $state(false);
  let dragHovered = $state(false);

  function onTopBarMove(e: PointerEvent) {
    if (!isElectronWindow || winFullscreen) return;
    const t = e.target as HTMLElement | null;
    const overInteractive = !!t?.closest('button, .watch-page__selects, .watch-page__top-actions');
    dragHovered = !overInteractive;
  }

  $effect(() => {
    if (!isElectronWindow || winFullscreen) dragHovered = false;
  });

  onMount(() => {
    if (!isElectronWindow) return;
    const onPin = ((e: CustomEvent<boolean>) => { winPinned = e.detail === true; }) as EventListener;
    // В Electron на Windows -webkit-app-region: drag перехватывает pointermove (HTCAPTION),
    // поэтому отслеживаем вход в drag-зону через mouseleave документа и траекторию курсора.
    let lastClientY = 9999;

    const isInsideBarX = (x: number): boolean => {
      if (!topBarEl) return false;
      const rect = topBarEl.getBoundingClientRect();
      return x >= rect.left + 1 && x <= rect.right - 1;
    };

    const isInsideDragZone = (x: number, y: number): boolean => {
      if (!topBarEl) return false;
      const rect = topBarEl.getBoundingClientRect();
      return isInsideBarX(x) && y > rect.top + 2 && y <= rect.bottom + 14;
    };

    const onDocMouseLeave = (event: MouseEvent) => {
      if (!topBarEl || winFullscreen) {
        dragHovered = false;
        return;
      }
      const rect = topBarEl.getBoundingClientRect();
      const enteringFromBelow =
        isInsideBarX(event.clientX)
        && event.clientY > rect.top + 2
        && (event.clientY <= rect.bottom + 16 || lastClientY <= rect.bottom + 44);
      dragHovered = enteringFromBelow;
    };

    const onWindowMouseMove = (event: MouseEvent) => {
      lastClientY = event.clientY;
      if (!topBarEl || winFullscreen) {
        if (dragHovered) dragHovered = false;
        return;
      }
      const rect = topBarEl.getBoundingClientRect();
      if (event.clientY > rect.bottom + 4 || event.clientX < rect.left || event.clientX > rect.right) {
        if (dragHovered) dragHovered = false;
        return;
      }
      const target = event.target as HTMLElement | null;
      const overInteractive = !!target?.closest(
        'button, .watch-page__selects, .watch-page__top-actions, .watch-page__control-lock'
      );
      dragHovered = !overInteractive && isInsideDragZone(event.clientX, event.clientY);
    };

    window.addEventListener('player-always-on-top', onPin);
    document.addEventListener('mouseleave', onDocMouseLeave);
    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    return () => {
      window.removeEventListener('player-always-on-top', onPin);
      document.removeEventListener('mouseleave', onDocMouseLeave);
      window.removeEventListener('mousemove', onWindowMouseMove);
    };
  });

  async function toggleWinPin(e: MouseEvent) {
    e.stopPropagation();
    const next = await (window as any).electron?.togglePlayerAlwaysOnTop?.();
    winPinned = !!next;
    window.dispatchEvent(new CustomEvent('player-always-on-top', { detail: winPinned }));
  }

  function pointBelow(el: HTMLElement | null): { x: number; y: number } {
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.bottom };
  }

  function syncPoint(type: 'series' | 'dubbing' | 'source') {
    if (type === 'series') {
      const p = pointBelow(seriesAnchor);
      seriesX = p.x;
      seriesY = p.y;
    } else if (type === 'dubbing') {
      const p = pointBelow(dubbingAnchor);
      dubbingX = p.x;
      dubbingY = p.y;
    } else {
      const p = pointBelow(sourceAnchor);
      sourceX = p.x;
      sourceY = p.y;
    }
  }

  function enterTrigger(type: 'series' | 'dubbing' | 'source') {
    syncPoint(type);
    if (popoverType === type) return;
    if (type === 'series') onopenSeries();
    else if (type === 'dubbing') onopenDubbing();
    else onopenSource();
  }

  function toggleTrigger(type: 'series' | 'dubbing' | 'source', e: MouseEvent) {
    e.stopPropagation();
    if (popoverType === type) {
      onclosePopover();
      return;
    }
    enterTrigger(type);
  }

  const lobbyTip = $derived(inLobby ? chatOptions[chatMode].tip : 'Создать комнату');
  const lobbyIcon = $derived(inLobby ? chatOptions[chatMode].icon : iconLobbyCreate(18));

  const episodeLabel = $derived.by(() => {
    if (localMode) {
      const dl = downloadedEpisodes.find((d) => d.filePath === currentDownloadedPath);
      if (dl) {
        return episodeHistoryLabel(
          { position: dl.episodePosition, name: dl.name },
          downloadedEpisodes.map((d) => ({ position: d.episodePosition, name: d.name })),
        );
      }
      return 'Локальный файл';
    }
    const current = episodes.find((e) => e.position === ep);
    return episodeHistoryLabel(current ?? { position: ep, name: null }, episodes);
  });
  let episodeMetaByNum = $state<Map<number, EpisodeMeta>>(new Map());

  $effect(() => {
    const id = releaseId;
    if (localMode || !Number.isFinite(id) || id <= 0) {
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

  const currentEpisodeMetaTitle = $derived.by(() => {
    const fromMeta = episodeMetaTitle(episodeMetaByNum.get(ep));
    if (fromMeta) return fromMeta;
    const raw = episodes.find((e) => e.position === ep)?.name?.trim() ?? '';
    if (!raw || /^\d+$/.test(raw) || /^(?:серия|эпизод|episode|ep\.?)\s*\d+$/i.test(raw)) return null;
    return { text: raw, lang: 'ru' as const };
  });

  const dubLabel = $derived(dubberName || (localMode ? 'Локальные' : 'Озвучка'));
  const sourceLabel = $derived.by(() => {
    if (localMode) return sourceName || 'Файл';
    const fromList = sources.find((s) => String(s.id) === String(currentSourceId));
    if (fromList?.name) return sourcePlayerLabel(fromList.name, dubberName);
    const label = sourcePlayerLabel(sourceName, dubberName);
    if (sourceName && (sourceName !== dubberName || label !== sourceName)) return label;
    return 'Источник';
  });
</script>

<div
  bind:this={topBarEl}
  class="watch-page__top-bar"
  class:watch-page__top-bar--draggable={isElectronWindow && !winFullscreen}
  class:watch-page__top-bar--drag-hover={dragHovered}
  role="banner"
  onpointermove={onTopBarMove}
  onpointerleave={() => { dragHovered = false; }}
>
  {#if isElectronWindow && !winFullscreen}
    <div class="watch-page__drag-surface" aria-hidden="true"></div>
    <span class="watch-page__grab-pill" aria-hidden="true"></span>
  {/if}
  <div class="watch-page__top-main">
    <div class="watch-page__top-left-bar">
      {#if onback && !tvMode}
        <UiIconButton
          size="sm"
          label="Назад"
          class="watch-page__back-btn"
          onclick={(e) => { e.stopPropagation(); onback(); }}
        >
          {@html iconArrowLeft(18)}
        </UiIconButton>
      {/if}
      {#if playbackLocked}
        <span class="watch-page__control-lock" role="status" aria-label="Управляет ведущий">
          {@html iconLock(15)} <span>Управляет ведущий</span>
        </span>
      {:else}
        <div class="watch-page__selects">
          <div
            bind:this={dubbingAnchor}
            class="watch-page__popover-anchor"
          >
            <UiButton
              size="sm"
              variant="chrome"
              label={dubLabel}
              title={dubberName ? `Озвучка: ${dubLabel}` : dubLabel}
              ariaHaspopup="menu"
              ariaExpanded={popoverType === 'dubbing'}
              onclick={(e) => toggleTrigger('dubbing', e)}
            >
              {#snippet icon()}{@html iconMic(17)}{/snippet}
              {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
            </UiButton>
          </div>

          <div
            bind:this={sourceAnchor}
            class="watch-page__popover-anchor"
          >
            <UiButton
              size="sm"
              variant="chrome"
              label={sourceLabel}
              title={sourceLabel === 'Источник' ? sourceLabel : `Источник: ${sourceLabel}`}
              ariaHaspopup="menu"
              ariaExpanded={popoverType === 'source'}
              onclick={(e) => toggleTrigger('source', e)}
            >
              {#snippet icon()}{@html iconTv(17)}{/snippet}
              {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
            </UiButton>
          </div>

          <div
            bind:this={seriesAnchor}
            class="watch-page__popover-anchor"
          >
            <UiButton
              size="sm"
              variant="chrome"
              label={isFillerEpisode(title, episodes.find((episode) => episode.position === ep) ?? { position: ep })
                ? `${episodeLabel} · Филлер`
                : episodeLabel}
              title={`Список серий: ${episodeLabel}`}
              ariaHaspopup="menu"
              ariaExpanded={popoverType === 'series'}
              onclick={(e) => toggleTrigger('series', e)}
            >
              {#snippet icon()}{@html iconListVideo(17)}{/snippet}
              {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
            </UiButton>
          </div>
        </div>
      {/if}
    </div>
    <div class="watch-page__title-row">
      <div class="watch-page__title-stack">
        <h1 class="watch-page__title">{title}</h1>
        {#if currentEpisodeMetaTitle}
          <p class="watch-page__ep-title">{currentEpisodeMetaTitle.text}</p>
        {/if}
      </div>
    </div>
  </div>

  <div class="watch-page__top-actions">
    {#if onopenLobby && (!localMode || inLobby)}
      <UiTooltip text={lobbyTip} placement="bottom" showDelay={80}>
        <UiIconButton
          size="md"
          label={lobbyTip}
          class={inLobby && chatMode !== 'hidden' ? 'watch-page__lobby-btn watch-page__lobby-btn--on' : 'watch-page__lobby-btn'}
          ariaHaspopup={inLobby ? 'menu' : undefined}
          ariaExpanded={inLobby ? chatMenuOpen : undefined}
          onclick={onopenLobby}
        >
          <span class="watch-page__lobby-icon" in:fade={{ duration: uiDuration(160) }}>
            {@html lobbyIcon}
          </span>
        </UiIconButton>
      </UiTooltip>
    {/if}

    {#if isElectronWindow && !winFullscreen}
      <UiTooltip text={winPinned ? 'Открепить окно (P)' : 'Поверх всех окон (P)'} placement="bottom" showDelay={80}>
        <UiIconButton
          size="md"
          label={winPinned ? 'Открепить окно' : 'Поверх всех окон'}
          class={winPinned ? 'watch-page__pin-btn watch-page__pin-btn--on' : 'watch-page__pin-btn'}
          onclick={toggleWinPin}
        >
          <UiIcon name="pin" active={winPinned} size={16} />
        </UiIconButton>
      </UiTooltip>

      <WindowControls />
    {/if}
  </div>
</div>

<DubbingPopover
  open={!playbackLocked && popoverType === 'dubbing'}
  x={dubbingX}
  y={dubbingY}
  anchor={dubbingAnchor}
  {dubbers}
  {downloadedEpisodes}
  {currentDownloadedPath}
  hideDownloaded={inLobby}
  localOnly={localMode}
  {currentDubberId}
  currentDubberName={dubberName}
  {lastEpisodeTypeUpdateId}
  loading={popoverLoading && popoverType === 'dubbing'}
  onselect={(dub) => { onselectDub(dub); onclosePopover(); }}
  onselectDownloadedDub={(name) => { onselectDownloadedDub(name); onclosePopover(); }}
  ontogglePin={ontogglePinDub}
  onclose={onclosePopover}
/>

<SourcesPopover
  open={!playbackLocked && popoverType === 'source'}
  x={sourceX}
  y={sourceY}
  anchor={sourceAnchor}
  {sources}
  currentSourceName={sourceName}
  {dubberName}
  {currentSourceId}
  loading={popoverLoading && popoverType === 'source'}
  onselect={(src) => { onselectSource(src); onclosePopover(); }}
  onclose={onclosePopover}
/>

<EpisodesPopover
  {releaseId}
  open={!playbackLocked && popoverType === 'series'}
  x={seriesX}
  y={seriesY}
  anchor={seriesAnchor}
  {episodes}
  {title}
  {downloadedPositions}
  {localMode}
  currentEp={ep}
  loading={popoverLoading && popoverType === 'series'}
  onselect={(next) => { onselectEp(next); onclosePopover(); }}
  onclose={onclosePopover}
/>
