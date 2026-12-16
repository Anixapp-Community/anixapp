<script lang="ts">
  import { onMount } from 'svelte';
  import { sourcePlayerLabel } from '../../../utils/dubber-sources';
  import type { EpisodeItem, DubberItem, DownloadedEpisodeItem, SourceItem } from '../_types';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import UiV2RoundButton from '../../../components/uikit-v2/UiV2RoundButton.svelte';
  import UiV2Tooltip from '../../../components/uikit-v2/UiV2Tooltip.svelte';
  import { fade } from 'svelte/transition';
  import { iconArrowLeft, iconChevronDown, iconLobbyCollapse, iconLobbyCreate, iconLobbyExpand } from '../../../components/icons';
  import EpisodesPopover from './EpisodesPopover.svelte';
  import { isFillerEpisode } from '../../../utils/episode-filler';
  import DubbingPopover from './DubbingPopover.svelte';
  import SourcesPopover from './SourcesPopover.svelte';
  import { episodeHistoryLabel } from '../../../utils/episode-display';

  interface Props {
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
    popoverType: 'series' | 'dubbing' | 'source' | 'settings' | null;
    popoverLoading: boolean;
    lastEpisodeTypeUpdateId: number | null;
    inLobby: boolean;
    sidebarOpen?: boolean;
    onopenSeries: () => void;
    onopenDubbing: () => void;
    onopenSource: () => void;
    onopenLobby?: () => void;
    onback?: () => void;
    onselectEp: (ep: number) => void;
    onselectDub: (dub: DubberItem) => void;
    onselectSource: (src: SourceItem) => void;
    onselectDownloadedDub: (dubberName: string) => void;
    ontogglePinDub: (dub: DubberItem) => void | Promise<void>;
    onclosePopover: () => void;
  }

  let {
    ep, title, dubberName, sourceName,
    episodes, dubbers, sources,
    downloadedEpisodes, downloadedPositions, localMode, currentDownloadedPath,
    currentDubberId, currentSourceId, popoverType, popoverLoading, lastEpisodeTypeUpdateId,
    inLobby, sidebarOpen = false, onopenSeries, onopenDubbing, onopenSource, onopenLobby, onback,
    onselectEp, onselectDub, onselectSource, onselectDownloadedDub,
    ontogglePinDub, onclosePopover,
  }: Props = $props();

  let seriesAnchor = $state<HTMLDivElement | null>(null);
  let dubbingAnchor = $state<HTMLDivElement | null>(null);
  let sourceAnchor = $state<HTMLDivElement | null>(null);
  let seriesX = $state(0);
  let seriesY = $state(0);
  let dubbingX = $state(0);
  let dubbingY = $state(0);
  let sourceX = $state(0);
  let sourceY = $state(0);

  const isElectronWindow = $derived(typeof window !== 'undefined' && !!(window as any).electron && !onback);
  let winPinned = $state(false);
  let winMaximized = $state(false);
  let winFullscreen = $state(false);
  let dragHovered = $state(false);

  function onTopBarMove(e: PointerEvent) {
    if (!isElectronWindow || winFullscreen) return;
    const t = e.target as HTMLElement | null;
    const overInteractive = !!t?.closest('button, .watch-page__selects, .watch-page__top-actions, .titlebar__controls');
    dragHovered = !overInteractive;
  }

  onMount(() => {
    if (!isElectronWindow) return;
    void (window as any).electron?.window?.isMaximized?.().then((v: boolean) => { winMaximized = !!v; }).catch(() => {});
    const unsubMax = (window as any).electron?.window?.onMaximizedChanged?.((v: boolean) => { winMaximized = !!v; });
    const onPin = ((e: CustomEvent<boolean>) => { winPinned = e.detail === true; }) as EventListener;
    const onFs = ((e: CustomEvent<boolean>) => { winFullscreen = e.detail === true; }) as EventListener;
    window.addEventListener('player-always-on-top', onPin);
    window.addEventListener('player-fullscreen', onFs);
    return () => {
      unsubMax?.();
      window.removeEventListener('player-always-on-top', onPin);
      window.removeEventListener('player-fullscreen', onFs);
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

  const lobbyTip = $derived(
    !inLobby ? 'Создать комнату' : sidebarOpen ? 'Свернуть панель' : 'Развернуть панель',
  );
  const lobbyIcon = $derived(
    !inLobby ? iconLobbyCreate(18) : sidebarOpen ? iconLobbyCollapse(18) : iconLobbyExpand(18),
  );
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
  class="watch-page__top-bar"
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
    <div class="watch-page__title-row">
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
      <h1 class="watch-page__title">{title}</h1>
    </div>
    <div class="watch-page__selects">
      <div
        bind:this={dubbingAnchor}
        class="watch-page__popover-anchor"
      >
        <UiV2Button
          size="sm"
          variant="chrome"
          label={dubLabel}
          ariaHaspopup="menu"
          ariaExpanded={popoverType === 'dubbing'}
          onclick={(e) => toggleTrigger('dubbing', e)}
        >
          {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
        </UiV2Button>
      </div>

      <div
        bind:this={sourceAnchor}
        class="watch-page__popover-anchor"
      >
        <UiV2Button
          size="sm"
          variant="chrome"
          label={sourceLabel}
          ariaHaspopup="menu"
          ariaExpanded={popoverType === 'source'}
          onclick={(e) => toggleTrigger('source', e)}
        >
          {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
        </UiV2Button>
      </div>

      <div
        bind:this={seriesAnchor}
        class="watch-page__popover-anchor"
      >
        <UiV2Button
          size="sm"
          variant="chrome"
          label={isFillerEpisode(title, episodes.find((episode) => episode.position === ep) ?? { position: ep })
            ? `${episodeLabel} · Филлер`
            : episodeLabel}
          ariaHaspopup="menu"
          ariaExpanded={popoverType === 'series'}
          onclick={(e) => toggleTrigger('series', e)}
        >
          {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
        </UiV2Button>
      </div>
    </div>
  </div>

  <div class="watch-page__top-actions">
    {#if onopenLobby && (!localMode || inLobby)}
      <UiV2Tooltip text={lobbyTip} placement="bottom" showDelay={80}>
        <UiV2RoundButton
          size="md"
          label={lobbyTip}
          class={inLobby ? 'watch-page__lobby-btn watch-page__lobby-btn--on' : 'watch-page__lobby-btn'}
          ariaExpanded={inLobby ? sidebarOpen : undefined}
          onclick={(e) => { e.stopPropagation(); onopenLobby(); }}
        >
          {#key lobbyTip}
            <span class="watch-page__lobby-icon" in:fade={{ duration: 160 }}>
              {@html lobbyIcon}
            </span>
          {/key}
        </UiV2RoundButton>
      </UiV2Tooltip>
    {/if}

    {#if isElectronWindow && !winFullscreen}
      <UiV2Tooltip text={winPinned ? 'Открепить окно (P)' : 'Поверх всех окон (P)'} placement="bottom" showDelay={80}>
        <UiV2RoundButton
          size="md"
          label={winPinned ? 'Открепить окно' : 'Поверх всех окон'}
          class={winPinned ? 'watch-page__pin-btn watch-page__pin-btn--on' : 'watch-page__pin-btn'}
          onclick={toggleWinPin}
        >
          {#if winPinned}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 17v5"/><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89"/><path d="m2 2 20 20"/><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"/>
            </svg>
          {:else}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
            </svg>
          {/if}
        </UiV2RoundButton>
      </UiV2Tooltip>

      <div class="titlebar__controls watch-page__titlebar-controls">
        <UiV2Tooltip text="Свернуть" placement="bottom" showDelay={80}>
          <button
            type="button"
            class="titlebar__btn titlebar__btn--min"
            aria-label="Свернуть"
            onclick={(e) => { e.stopPropagation(); (window as any).electron?.window?.minimize?.(); }}
          ></button>
        </UiV2Tooltip>
        <UiV2Tooltip text={winMaximized ? 'Восстановить' : 'Развернуть'} placement="bottom" showDelay={80}>
          <button
            type="button"
            class="titlebar__btn titlebar__btn--max"
            class:titlebar__btn--max-restore={winMaximized}
            aria-label={winMaximized ? 'Восстановить' : 'Развернуть'}
            onclick={(e) => { e.stopPropagation(); (window as any).electron?.window?.maximize?.(); }}
          ></button>
        </UiV2Tooltip>
        <UiV2Tooltip text="Закрыть" placement="bottom" showDelay={80}>
          <button
            type="button"
            class="titlebar__btn titlebar__btn--close"
            aria-label="Закрыть"
            onclick={(e) => { e.stopPropagation(); (window as any).electron?.closePlayerWindow?.(); }}
          ></button>
        </UiV2Tooltip>
      </div>
    {/if}
  </div>
</div>

<DubbingPopover
  open={popoverType === 'dubbing'}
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
  open={popoverType === 'source'}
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
  open={popoverType === 'series'}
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
