<script lang="ts">
  import type { LobbyParticipant, LobbyRole } from '../../_types';
  import {
    iconArrowLeft,
    iconSearch,
    iconX,
    iconChevronDown,
    iconChevronUp,
    iconStar,
    iconShieldCheck,
    iconUsers,
    iconVolumeX,
  } from '../../../../components/icons';
  import { resolveCdnAssetUrl } from '../../../../utils/posterUrl';
  import { uiv2CustomScroll } from '../../../../actions/uiv2CustomScroll';
  import { resolveNameColor } from './chat-prefs';

  type Props = {
    participants: LobbyParticipant[];
    myPeerId?: string | null;
    hostPeerId?: string | null;
    moderatorPeerIds?: string[];
    mutedPeerIds?: Record<string, number>;
    onback: () => void;
    onselectUser: (participant: LobbyParticipant, anchor: HTMLElement | null) => void;
  };

  let {
    participants,
    myPeerId = null,
    hostPeerId = null,
    moderatorPeerIds = [],
    mutedPeerIds = {},
    onback,
    onselectUser,
  }: Props = $props();

  let filter = $state('');
  let openHost = $state(true);
  let openMods = $state(true);
  let openMembers = $state(true);

  const modSet = $derived(new Set(moderatorPeerIds));

  function roleOf(p: LobbyParticipant): LobbyRole {
    if (p.isHost || (hostPeerId && p.peerId === hostPeerId) || p.role === 'host') return 'host';
    if (p.isMod || (p.peerId && modSet.has(p.peerId)) || p.role === 'mod') return 'mod';
    return 'member';
  }

  function isMuted(peerId: string, p: LobbyParticipant): boolean {
    const until = Math.max(p.mutedUntil ?? 0, mutedPeerIds[peerId] ?? 0);
    return until > Date.now();
  }

  function sourceLabel(p: LobbyParticipant): string {
    if (p.reconnecting) return 'Переподключение…';
    if (p.sourceState === 'error') return 'Ошибка источника';
    if (p.sourceState === 'loading') return 'Загрузка видео…';
    if (p.sourceState === 'buffering' || p.buffering) return 'Буферизация…';
    if (p.sourceState === 'ready') return p.sourceLoadMs == null
      ? 'Видео готово' : 'Видео готово за ' + (p.sourceLoadMs / 1000).toFixed(1) + ' с';
    return p.sourceState === 'idle' ? 'Ожидание видео' : 'Нет данных о видео';
  }

  function pingTone(rtt?: number): 'good' | 'mid' | 'bad' | 'unknown' {
    if (typeof rtt !== 'number' || !Number.isFinite(rtt) || rtt < 0) return 'unknown';
    if (rtt < 80) return 'good';
    if (rtt < 180) return 'mid';
    return 'bad';
  }

  const normalizedFilter = $derived(filter.trim().toLowerCase());

  const filtered = $derived.by(() => {
    if (!normalizedFilter) return participants;
    return participants.filter((p) => p.login.toLowerCase().includes(normalizedFilter));
  });

  const hostGroup = $derived(filtered.filter((p) => roleOf(p) === 'host'));
  const modGroup = $derived(filtered.filter((p) => roleOf(p) === 'mod'));
  const memberGroup = $derived(filtered.filter((p) => roleOf(p) === 'member'));
</script>

<div class="fc-panel">
  <header class="fc-header">
    <div class="fc-header__left">
      <button type="button" class="fc-icon-btn" aria-label="Вернуться в чат" onclick={onback}>
        {@html iconArrowLeft(16)}
      </button>
    </div>
    <div class="fc-header__center">
      <h2 class="fc-header__title">Участники ({participants.length})</h2>
    </div>
    <div class="fc-header__right"></div>
  </header>

  <div class="fc-panel__search">
    <div class="fc-search">
      <span class="fc-search__icon" aria-hidden="true">{@html iconSearch(14)}</span>
      <input
        type="text"
        class="fc-search__input"
        placeholder="Поиск участника..."
        bind:value={filter}
      />
      {#if filter}
        <button type="button" class="fc-search__clear" aria-label="Очистить" onclick={() => { filter = ''; }}>
          {@html iconX(12)}
        </button>
      {/if}
    </div>
  </div>

  <div class="fc-panel__scroll uiv2-scroll-area uiv2-scroll-area--y" use:uiv2CustomScroll={{ axis: 'y' }}>
    <div class="uiv2-scroll-area__viewport fc-members__viewport" data-uiv2-scroll>
      {#if hostGroup.length > 0}
        <section class="fc-group">
          <button type="button" class="fc-group__head" onclick={() => { openHost = !openHost; }} aria-expanded={openHost}>
            <span class="fc-group__title">
              <span class="fc-badge fc-badge--host">{@html iconStar(12, false)}</span>
              Ведущий <span class="fc-group__count">{hostGroup.length}</span>
            </span>
            {@html openHost ? iconChevronUp(14) : iconChevronDown(14)}
          </button>
          {#if openHost}
            {#each hostGroup as p (p.peerId)}
              {@const me = myPeerId === p.peerId}
              {@const tone = pingTone(p.rttMs)}
              <button
                type="button"
                class="fc-member"
                onclick={(e) => onselectUser(p, e.currentTarget instanceof HTMLElement ? e.currentTarget : null)}
              >
                <div class="fc-member__avatar-wrap">
                  {#if p.avatar}
                    <img class="fc-member__avatar" src={resolveCdnAssetUrl(p.avatar)} alt="" loading="lazy" />
                  {:else}
                    <span class="fc-member__avatar fc-member__avatar--fallback" style:background={resolveNameColor(p.login)}>{(p.login[0] ?? '?').toUpperCase()}</span>
                  {/if}
                  <span class={`fc-member__dot fc-member__dot--${p.reconnecting ? 'mid' : tone}`}></span>
                </div>
                <span class="fc-member__info">
                  <span class="fc-member__name-row">
                    <span class="fc-member__name" style:color={resolveNameColor(p.login)}>{p.login}</span>
                    {#if me}<span class="fc-pill">Вы</span>{/if}
                  </span>
                  <span class="fc-member__status" class:fc-member__ping--bad={p.sourceState === 'error'}>{sourceLabel(p)}</span>
                </span>
                {#if typeof p.rttMs === 'number' && p.rttMs >= 0}
                  <span title="Пинг до сервера комнаты" class={`fc-member__ping fc-member__ping--${tone}`}>{Math.round(p.rttMs)} мс</span>
                {:else}
                  <span class="fc-member__ping">— мс</span>
                {/if}
              </button>
            {/each}
          {/if}
        </section>
      {/if}

      {#if modGroup.length > 0}
        <section class="fc-group">
          <button type="button" class="fc-group__head" onclick={() => { openMods = !openMods; }} aria-expanded={openMods}>
            <span class="fc-group__title">
              <span class="fc-badge fc-badge--mod">{@html iconShieldCheck(12)}</span>
              Модераторы <span class="fc-group__count">{modGroup.length}</span>
            </span>
            {@html openMods ? iconChevronUp(14) : iconChevronDown(14)}
          </button>
          {#if openMods}
            {#each modGroup as p (p.peerId)}
              {@const me = myPeerId === p.peerId}
              {@const muted = isMuted(p.peerId ?? '', p)}
              {@const tone = pingTone(p.rttMs)}
              <button
                type="button"
                class="fc-member"
                onclick={(e) => onselectUser(p, e.currentTarget instanceof HTMLElement ? e.currentTarget : null)}
              >
                <div class="fc-member__avatar-wrap">
                  {#if p.avatar}
                    <img class="fc-member__avatar" src={resolveCdnAssetUrl(p.avatar)} alt="" loading="lazy" />
                  {:else}
                    <span class="fc-member__avatar fc-member__avatar--fallback" style:background={resolveNameColor(p.login)}>{(p.login[0] ?? '?').toUpperCase()}</span>
                  {/if}
                  <span class={`fc-member__dot fc-member__dot--${p.reconnecting ? 'mid' : tone}`}></span>
                </div>
                <span class="fc-member__info">
                  <span class="fc-member__name-row">
                    <span class="fc-member__name" style:color={resolveNameColor(p.login)}>{p.login}</span>
                    {#if me}<span class="fc-pill">Вы</span>{/if}
                    {#if muted}<span class="fc-member__muted" title="Заглушён">{@html iconVolumeX(12)}</span>{/if}
                  </span>
                  <span class="fc-member__status" class:fc-member__ping--bad={p.sourceState === 'error'}>{sourceLabel(p)}</span>
                </span>
                {#if typeof p.rttMs === 'number' && p.rttMs >= 0}
                  <span title="Пинг до сервера комнаты" class={`fc-member__ping fc-member__ping--${tone}`}>{Math.round(p.rttMs)} мс</span>
                {:else}
                  <span class="fc-member__ping">— мс</span>
                {/if}
              </button>
            {/each}
          {/if}
        </section>
      {/if}

      {#if memberGroup.length > 0}
        <section class="fc-group">
          <button type="button" class="fc-group__head" onclick={() => { openMembers = !openMembers; }} aria-expanded={openMembers}>
            <span class="fc-group__title">
              <span class="fc-group__icon">{@html iconUsers(12)}</span>
              Участники <span class="fc-group__count">{memberGroup.length}</span>
            </span>
            {@html openMembers ? iconChevronUp(14) : iconChevronDown(14)}
          </button>
          {#if openMembers}
            {#each memberGroup as p (p.peerId)}
              {@const me = myPeerId === p.peerId}
              {@const muted = isMuted(p.peerId ?? '', p)}
              {@const tone = pingTone(p.rttMs)}
              <button
                type="button"
                class="fc-member"
                onclick={(e) => onselectUser(p, e.currentTarget instanceof HTMLElement ? e.currentTarget : null)}
              >
                <div class="fc-member__avatar-wrap">
                  {#if p.avatar}
                    <img class="fc-member__avatar" src={resolveCdnAssetUrl(p.avatar)} alt="" loading="lazy" />
                  {:else}
                    <span class="fc-member__avatar fc-member__avatar--fallback" style:background={resolveNameColor(p.login)}>{(p.login[0] ?? '?').toUpperCase()}</span>
                  {/if}
                  <span class={`fc-member__dot fc-member__dot--${p.reconnecting ? 'mid' : tone}`}></span>
                </div>
                <span class="fc-member__info">
                  <span class="fc-member__name-row">
                    <span class="fc-member__name" style:color={resolveNameColor(p.login)}>{p.login}</span>
                    {#if me}<span class="fc-pill">Вы</span>{/if}
                    {#if muted}<span class="fc-member__muted" title="Заглушён">{@html iconVolumeX(12)}</span>{/if}
                  </span>
                  <span class="fc-member__status" class:fc-member__ping--bad={p.sourceState === 'error'}>{sourceLabel(p)}</span>
                </span>
                {#if typeof p.rttMs === 'number' && p.rttMs >= 0}
                  <span title="Пинг до сервера комнаты" class={`fc-member__ping fc-member__ping--${tone}`}>{Math.round(p.rttMs)} мс</span>
                {:else}
                  <span class="fc-member__ping">— мс</span>
                {/if}
              </button>
            {/each}
          {/if}
        </section>
      {/if}

      {#if filtered.length === 0}
        <p class="fc-empty">Участники не найдены</p>
      {/if}
    </div>
    <div class="uiv2-scroll-area__v-track" aria-hidden="true">
      <div class="uiv2-scroll-area__v-thumb"></div>
    </div>
  </div>
</div>
