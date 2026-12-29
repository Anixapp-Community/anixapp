<script lang="ts">
  import { uiDuration } from '../utils/ui-motion';
  import { onMount, onDestroy } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { lobbyCurrentPlayback, isPlayerWindowOpen, lobbyWatchingPeerIds } from '../stores/modals';
  import { getCurrentRoomId, getCurrentParticipants } from '../services/lobby-state';
  import { leaveLobbyRoomFromUi, openLobbyPlayerWindow } from '../utils/lobby-player';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { getSidebarPopoverX } from '../utils/sidebar-popover';
  import { navigate } from '../stores/navigation';
  import { iconPlay } from './uikit-v3/icons';
  import { shellIconLobby } from './uikit-v3/icons';
  import UiTooltip from './uikit-v3/UiTooltip.svelte';

  let playback = $derived($lobbyCurrentPlayback);
  let playerOpen = $derived($isPlayerWindowOpen);
  let watchingPeerIds = $derived($lobbyWatchingPeerIds);
  let inLobby = $state(false);
  let participants = $state<{ login: string; avatar?: string | null; peerId?: string | null }[]>([]);

  let btnEl = $state<HTMLButtonElement | null>(null);
  let popoverEl = $state<HTMLDivElement | null>(null);
  let hoverOpen = $state(false);
  let anchor = $state<{ x: number; y: number }>({ x: 0, y: 0 });
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  function isWatchingPeer(p: { peerId?: string | null }): boolean {
    const id = p.peerId != null ? String(p.peerId) : '';
    return id !== '' && watchingPeerIds.includes(id);
  }

  const watchingParticipants = $derived.by(() => participants.filter((p) => isWatchingPeer(p)));
  const lobbyOnlyParticipants = $derived.by(() => participants.filter((p) => !isWatchingPeer(p)));

  const avatarRows = $derived.by(() => {
    const w = watchingParticipants.slice(0, 6);
    const rest = 6 - w.length;
    const l = rest > 0 ? lobbyOnlyParticipants.slice(0, rest) : [];
    return [
      ...w.map((p) => ({ p, kind: 'watch' as const })),
      ...l.map((p) => ({ p, kind: 'idle' as const })),
    ];
  });

  const hintText = $derived.by(() => {
    const w = watchingParticipants.length;
    const total = participants.length;
    const l = lobbyOnlyParticipants.length;
    if (w === 0 && total > 1) return 'Плеер ни у кого не открыт';
    if (w === 1 && l > 0) return 'Остальные в комнате без плеера';
    return '';
  });

  const liveLabel = $derived.by(() => {
    if (watchingParticipants.length === 0) return 'В лобби';
    if (watchingParticipants.length === 1) return `Смотрит · ${watchingParticipants[0].login}`;
    return `В эфире · ${watchingParticipants.length}`;
  });

  const subtitle = $derived.by(() => {
    if (!playback) return '';
    return [
      `${playback.ep} серия`,
      playback.sourceName || '',
      playback.paused ? 'На паузе' : '',
    ].filter(Boolean).join(' · ');
  });

  function syncState() {
    inLobby = !!getCurrentRoomId();
    participants = getCurrentParticipants();
  }

  function onParticipantsChanged() { syncState(); }
  function onLeft() {
    inLobby = false;
    participants = [];
    hoverOpen = false;
  }

  function updateAnchor() {
    if (!btnEl) return;
    const r = btnEl.getBoundingClientRect();
    const cardEstHeight = 168;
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

  onMount(() => {
    syncState();
    window.addEventListener('lobby:participantsChanged', onParticipantsChanged);
    window.addEventListener('lobby:left', onLeft);
    window.addEventListener('lobby:remotePlayback', onParticipantsChanged);
  });

  onDestroy(() => {
    if (openTimer) clearTimeout(openTimer);
    if (closeTimer) clearTimeout(closeTimer);
    window.removeEventListener('lobby:participantsChanged', onParticipantsChanged);
    window.removeEventListener('lobby:left', onLeft);
    window.removeEventListener('lobby:remotePlayback', onParticipantsChanged);
  });

  let show = $derived(inLobby && !!playback && !playerOpen);

  $effect(() => {
    if (!show) hoverOpen = false;
  });

  async function joinWatch() {
    if (!playback) return;
    hoverOpen = false;
    await openLobbyPlayerWindow({ applyRoomPlayback: true });
  }

  function openRelease() {
    if (!playback?.releaseId) return;
    hoverOpen = false;
    navigate(`/release/${playback.releaseId}`);
  }

  function handleLeave() {
    hoverOpen = false;
    void leaveLobbyRoomFromUi();
    lobbyCurrentPlayback.set(null);
  }
</script>

{#if show && playback}
  <div class="sidebar-continue sidebar-lobby">
    <button
      bind:this={btnEl}
      type="button"
      class="ui-sidenav__tab sidebar-continue__btn sidebar-lobby__btn"
      class:ui-sidenav__tab--active={hoverOpen}
      class:sidebar-lobby__btn--live={watchingParticipants.length > 0}
      aria-label={`Лобби: ${playback.title}`}
      onpointerenter={scheduleOpen}
      onpointerleave={scheduleClose}
      onfocus={scheduleOpen}
      onblur={scheduleClose}
      onclick={(e) => {
        void joinWatch();
        (e.currentTarget as HTMLElement).blur();
      }}
    >
      <span class="sidebar-lobby__icon" aria-hidden="true">
        {@html shellIconLobby(22)}
      </span>
      <span
        class="sidebar-lobby__status-dot"
        class:sidebar-lobby__status-dot--idle={watchingParticipants.length === 0}
        aria-hidden="true"
      ></span>
    </button>
  </div>

  {#if hoverOpen}
    <div
      bind:this={popoverEl}
      use:portal
      class="sidebar-continue__popover sidebar-lobby__popover"
      style={`left:${anchor.x}px;top:${anchor.y}px`}
      role="dialog"
      aria-label="Совместный просмотр в лобби"
      tabindex="-1"
      onpointerenter={keepOpen}
      onpointermove={keepOpen}
      onpointerleave={scheduleClose}
      in:fly={{ x: -6, duration: uiDuration(180), easing: cubicOut }}
      out:fade={{ duration: uiDuration(120) }}
    >
      <div class="sidebar-lobby__card">
        <div class="sidebar-lobby__head">
          <span
            class="sidebar-lobby__live"
            class:sidebar-lobby__live--idle={watchingParticipants.length === 0}
          >
            <span class="sidebar-lobby__live-dot"></span>
            <span class="sidebar-lobby__live-text">{liveLabel}</span>
          </span>
          <UiTooltip text="Покинуть лобби" placement="top">
            <button
              type="button"
              class="sidebar-lobby__leave"
              aria-label="Покинуть лобби"
              onclick={handleLeave}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                <polyline points="16 17 21 12 16 7"/>
                <line x1="21" y1="12" x2="9" y2="12"/>
              </svg>
            </button>
          </UiTooltip>
        </div>

        <button type="button" class="sidebar-continue__title sidebar-lobby__title" onclick={openRelease}>
          {playback.title}
        </button>

        {#if subtitle}
          <span class="sidebar-continue__sub">{subtitle}</span>
        {/if}

        {#if hintText}
          <span class="sidebar-lobby__hint">{hintText}</span>
        {/if}

        {#if avatarRows.length > 0}
          <div class="sidebar-lobby__avatars">
            {#each avatarRows as row (`${row.kind}:${row.p.peerId ?? ''}:${row.p.login}`)}
              <UiTooltip text={row.p.login} placement="bottom">
                <span
                  class="sidebar-lobby__avatar"
                  class:sidebar-lobby__avatar--watching={row.kind === 'watch'}
                  class:sidebar-lobby__avatar--idle={row.kind === 'idle'}
                >
                  {#if row.p.avatar}
                    <img src={resolveCdnAssetUrl(row.p.avatar)} alt={row.p.login} />
                  {:else}
                    {row.p.login?.[0]?.toUpperCase() ?? '?'}
                  {/if}
                </span>
              </UiTooltip>
            {/each}
          </div>
        {/if}

        <div class="sidebar-lobby__actions">
          <button
            type="button"
            class="sidebar-continue__watch-btn sidebar-lobby__join-btn"
            onclick={() => void joinWatch()}
          >
            {@html iconPlay(14)}
            <span>Присоединиться</span>
          </button>
        </div>
      </div>
    </div>
  {/if}
{/if}

<style lang="scss">
  @use '../styles/variables' as *;

  .sidebar-lobby__btn {
    position: relative;
  }

  .sidebar-lobby__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .sidebar-lobby__status-dot {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ui-accent, $color-accent);
    animation: lobby-dot-pulse 1.5s ease-in-out infinite;

    &--idle {
      animation: none;
    }
  }

  @keyframes lobby-dot-pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.45; }
  }

  .sidebar-continue__popover.sidebar-lobby__popover {
    width: 17.75rem;
  }

  .sidebar-lobby__card {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    width: 100%;
    padding: 0.1rem 0.15rem;
  }

  .sidebar-lobby__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .sidebar-lobby__live {
    display: inline-flex;
    align-items: center;
    gap: 0.38rem;
    min-width: 0;
    padding: 0.2rem 0.55rem;
    border-radius: var(--ui-radius-sm);
    background: color-mix(in srgb, var(--ui-accent, $color-accent) 18%, transparent);
    color: var(--ui-accent, $color-accent);
    font-size: 0.74rem;
    font-weight: 650;

    &--idle {
      .sidebar-lobby__live-dot {
        animation: none;
      }
    }
  }

  .sidebar-lobby__live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ui-accent, $color-accent);
    flex-shrink: 0;
    animation: lobby-dot-pulse 1.5s ease-in-out infinite;
  }

  .sidebar-lobby__live-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sidebar-lobby__leave {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 0.15s ease, color 0.15s ease;

    &:hover {
      background: color-mix(in srgb, var(--color-error, #e05252) 16%, transparent);
      color: var(--color-error, #e05252);
    }
  }

  .sidebar-lobby__title {
    margin: 0;
    text-align: left;
  }

  .sidebar-lobby__hint {
    font-size: 0.74rem;
    color: var(--color-text-muted);
    opacity: 0.85;
  }

  .sidebar-lobby__avatars {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-top: 0.1rem;
  }

  .sidebar-lobby__avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.55rem;
    height: 1.55rem;
    border-radius: 50%;
    overflow: hidden;
    background: color-mix(in srgb, var(--color-text) 10%, transparent);
    color: var(--color-text);
    font-size: 0.7rem;
    font-weight: 700;
    box-sizing: border-box;

    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    &--watching {
      box-shadow: 0 0 0 1.5px var(--ui-accent, $color-accent);
    }

    &--idle {
      opacity: 0.88;
    }
  }

  .sidebar-lobby__actions {
    display: flex;
    align-items: center;
    margin-top: 0.25rem;
  }

  .sidebar-lobby__join-btn {
    width: 100%;
    justify-content: center;
    border-radius: var(--ui-radius-md);
  }
</style>
