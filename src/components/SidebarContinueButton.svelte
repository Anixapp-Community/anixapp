<script lang="ts">
  import { uiDuration } from '../utils/ui-motion';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { getSidebarPopoverX } from '../utils/sidebar-popover';
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { iconPlay, iconX } from './uikit-v3/icons';
  import { shellIconPlay } from './uikit-v3/icons';
  import { isAuthenticated } from '../stores/auth';
  import { navigate } from '../stores/navigation';
  import { isPlayerWindowOpen, openWatchModal } from '../stores/modals';
  import { mapHistoryRawToReleaseCard } from '../utils/historyCard';
  import { toPosterDisplayUrl } from '../utils/posterUrl';
  import { launchPlayer } from '../utils/watch-nav';
  import { getCurrentRoomId } from '../services/lobby-state';
  import { fetchWatchProgress, isResumable, type WatchProgress } from '../services/watch-progress';
  import { fmtTime } from '../views/Watch/_utils';
  import type { ReleaseCardData } from '../types/release';

  const DISMISS_KEY = 'anix:continueWatchingDismissed';
  const LIVE_REFRESH_MS = 15_000;

  let item = $state<ReleaseCardData | null>(null);
  let opening = $state(false);
  let progress = $state<WatchProgress | null>(null);
  let historyEpisodePosition: number | null = null;

  let btnEl = $state<HTMLButtonElement | null>(null);
  let popoverEl = $state<HTMLDivElement | null>(null);
  let hoverOpen = $state(false);
  let anchor = $state<{ x: number; y: number }>({ x: 0, y: 0 });
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  function dismissKeyOf(card: ReleaseCardData): string {
    return `${card.id}:${card.historyView?.viewedAt ?? ''}`;
  }

  function isDismissed(card: ReleaseCardData): boolean {
    try {
      return localStorage.getItem(DISMISS_KEY) === dismissKeyOf(card);
    } catch {
      return false;
    }
  }

  async function load() {
    const api = window.anixApi?.history?.all;
    if (!api) return;
    try {
      const data = await api(0) as { content?: Record<string, unknown>[] };
      const raw = data?.content?.[0];
      if (!raw) {
        item = null;
        return;
      }
      const card = mapHistoryRawToReleaseCard(raw);
      if (!card.id || isDismissed(card)) {
        item = null;
        return;
      }
      const lastEp = raw.last_view_episode as { position?: unknown } | undefined;
      historyEpisodePosition = typeof lastEp?.position === 'number' ? lastEp.position : null;
      const latest = (await fetchWatchProgress(card.id))?.[0];
      progress = latest && isResumable(latest) ? latest : null;
      item = card;
    } catch {
      // ignore — continue watching is optional
    }
  }

  const title = $derived(item?.titleRu || item?.titleEn || 'Без названия');
  const subtitle = $derived.by(() => {
    const p = progress;
    if (!p) return [item?.historyView?.episodeLabel, item?.historyView?.dubberLabel].filter(Boolean).join(' · ');
    const sameEpisode = historyEpisodePosition === p.episode_position;
    return [
      sameEpisode ? item?.historyView?.episodeLabel : `${p.episode_position} серия`,
      p.dubber_name || (sameEpisode ? item?.historyView?.dubberLabel : ''),
    ].filter(Boolean).join(' · ');
  });
  const timecode = $derived(progress ? `${fmtTime(progress.position_sec)} / ${fmtTime(progress.duration_sec)}` : '');
  const progressPct = $derived(
    progress && progress.duration_sec > 0
      ? Math.max(0, Math.min(100, (progress.position_sec / progress.duration_sec) * 100))
      : 0,
  );
  const poster = $derived(item?.poster ? toPosterDisplayUrl(item.poster, 'cardVertical') : '');

  function updateAnchor() {
    if (!btnEl) return;
    const r = btnEl.getBoundingClientRect();
    const cardEstHeight = 148;
    const maxY = Math.max(12, window.innerHeight - cardEstHeight - 12);
    anchor = {
      x: getSidebarPopoverX(btnEl),
      y: Math.min(Math.max(12, r.top - 8), maxY),
    };
  }

  function scheduleOpen() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (hoverOpen) return;
    if (openTimer) clearTimeout(openTimer);
    openTimer = setTimeout(() => {
      openTimer = null;
      updateAnchor();
      hoverOpen = true;
    }, 90);
  }

  function scheduleClose() {
    if (openTimer) {
      clearTimeout(openTimer);
      openTimer = null;
    }
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (btnEl?.matches(':hover') || popoverEl?.matches(':hover')) return;
      hoverOpen = false;
    }, 260);
  }

  function keepOpen() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }

  async function watch() {
    const card = item;
    if (!card?.id || opening) return;
    opening = true;
    hoverOpen = false;
    try {
      if (progress?.source_id && !getCurrentRoomId()) {
        await launchPlayer({
          releaseId: card.id,
          sourceId: progress.source_id,
          ep: progress.episode_position,
          title,
          sourceName: progress.source_name ?? '',
          dubberId: progress.dubber_id ?? undefined,
          dubberName: progress.dubber_name ?? undefined,
          resume: true,
        });
        return;
      }
      const res = await window.anixApi?.release?.continueWatching?.(card.id);
      if (res && res.code != null && res.code !== 0 && !res.release) {
        navigate(`/release/${card.id}`);
        return;
      }
      openWatchModal(card.id, title);
    } catch {
      openWatchModal(card.id, title);
    } finally {
      opening = false;
    }
  }

  function openRelease() {
    if (!item?.id) return;
    hoverOpen = false;
    navigate(`/release/${item.id}`);
  }

  function dismiss() {
    if (!item) return;
    try {
      localStorage.setItem(DISMISS_KEY, dismissKeyOf(item));
    } catch {
      // ignore
    }
    hoverOpen = false;
    item = null;
  }

  let reloadTimer: ReturnType<typeof setTimeout> | undefined;
  let reloadRetryTimer: ReturnType<typeof setTimeout> | undefined;
  function reloadAfterPlayer() {
    clearTimeout(reloadTimer);
    clearTimeout(reloadRetryTimer);
    reloadTimer = setTimeout(() => void load(), 800);
    reloadRetryTimer = setTimeout(() => void load(), 3500);
  }

  $effect(() => {
    const releaseId = item?.id;
    if (!$isPlayerWindowOpen || !releaseId) return;
    const timer = setInterval(() => {
      void fetchWatchProgress(releaseId).then((items) => {
        if (!items || item?.id !== releaseId) return;
        progress = items[0] && isResumable(items[0]) ? items[0] : null;
      });
    }, LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  });

  $effect(() => {
    if ($isAuthenticated) {
      untrack(() => void load());
    } else {
      item = null;
      hoverOpen = false;
    }
  });

  onMount(() => {
    window.addEventListener('player:windowClosed', reloadAfterPlayer);
    window.addEventListener('anix:authChanged', reloadAfterPlayer);
  });

  onDestroy(() => {
    if (openTimer) clearTimeout(openTimer);
    if (closeTimer) clearTimeout(closeTimer);
    clearTimeout(reloadTimer);
    clearTimeout(reloadRetryTimer);
    window.removeEventListener('player:windowClosed', reloadAfterPlayer);
    window.removeEventListener('anix:authChanged', reloadAfterPlayer);
  });
</script>

{#if item}
  <div class="sidebar-continue">
    <button
      bind:this={btnEl}
      type="button"
      class="ui-sidenav__tab sidebar-continue__btn"
      class:ui-sidenav__tab--active={hoverOpen}
      aria-label={`Продолжить просмотр: ${title}`}
      disabled={opening}
      onpointerenter={scheduleOpen}
      onpointerleave={scheduleClose}
      onfocus={scheduleOpen}
      onblur={scheduleClose}
      onclick={(e) => {
        void watch();
        (e.currentTarget as HTMLElement).blur();
      }}
    >
      {#if progressPct > 0}
        <svg class="sidebar-continue__ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle class="sidebar-continue__ring-bg" cx="18" cy="18" r="15.5" pathLength="100" />
          <circle
            class="sidebar-continue__ring-fill"
            cx="18"
            cy="18"
            r="15.5"
            pathLength="100"
            stroke-dasharray="100 100"
            stroke-dashoffset={100 - progressPct}
          />
        </svg>
      {/if}
      <span class="sidebar-continue__icon" aria-hidden="true">{@html shellIconPlay(22)}</span>
    </button>
  </div>

  {#if hoverOpen}
    <div
      bind:this={popoverEl}
      use:portal
      class="sidebar-continue__popover"
      style={`left:${anchor.x}px;top:${anchor.y}px`}
      role="dialog"
      aria-label="Продолжить просмотр"
      tabindex="-1"
      onpointerenter={keepOpen}
      onpointermove={keepOpen}
      onpointerleave={scheduleClose}
      in:fly={{ x: -6, duration: uiDuration(180), easing: cubicOut }}
      out:fade={{ duration: uiDuration(120) }}
    >
      <div class="sidebar-continue__card">
        <button
          type="button"
          class="sidebar-continue__poster"
          style={poster ? `background-image:url('${poster}')` : undefined}
          aria-label={title}
          onclick={openRelease}
        ></button>

        <div class="sidebar-continue__meta">
          <div class="sidebar-continue__head">
            <span class="sidebar-continue__kicker">Продолжить просмотр</span>
            <button
              type="button"
              class="sidebar-continue__dismiss"
              aria-label="Скрыть"
              onclick={dismiss}
            >
              {@html iconX(14)}
            </button>
          </div>

          <button type="button" class="sidebar-continue__title" onclick={openRelease}>
            {title}
          </button>

          {#if subtitle}
            <span class="sidebar-continue__sub">{subtitle}</span>
          {/if}

          {#if progress}
            <div class="sidebar-continue__progress">
              <span class="sidebar-continue__bar" aria-hidden="true">
                <span style:width="{progressPct}%"></span>
              </span>
              <span class="sidebar-continue__time">{timecode}</span>
            </div>
          {/if}

          <div class="sidebar-continue__actions">
            <button
              type="button"
              class="sidebar-continue__watch-btn"
              disabled={opening}
              onclick={() => void watch()}
            >
              {@html iconPlay(14)}
              <span>{opening ? 'Открываю…' : 'Смотреть'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  {/if}
{/if}
