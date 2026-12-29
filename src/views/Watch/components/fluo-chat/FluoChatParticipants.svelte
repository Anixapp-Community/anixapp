<script lang="ts">
  import { focusPanel } from './chat-actions';
  import type { LobbyParticipant, LobbyRole } from '../../_types';
  import { iconArrowLeft, iconSearch, iconX, iconChevronDown, iconChevronUp, iconStar, iconShieldCheck, iconUsers, iconVolumeX, iconLink, iconSettings } from '../../../../components/uikit-v3/icons';
  import { participantStatus } from './chat-model';
  import FluoAvatar from './FluoAvatar.svelte';

  type Props = {
    participants: LobbyParticipant[];
    myPeerId?: string | null;
    roleByPeerId: Map<string, LobbyRole>;
    mutedPeerIds: Record<string, number>;
    now: number;
    controlMode: 'host' | 'everyone';
    animeSelectMode: 'host' | 'everyone' | 'vote';
    onback: () => void;
    oncopyInvite?: () => void;
    onsettings?: () => void;
    onselectUser: (participant: LobbyParticipant) => void;
  };
  let {
    participants, myPeerId = null, roleByPeerId, mutedPeerIds, now, controlMode, animeSelectMode,
    onback, oncopyInvite, onsettings, onselectUser,
  }: Props = $props();
  let filter = $state('');
  let open = $state({ host: true, mod: true, member: true });
  const groups = [
    { role: 'host', title: 'Ведущий', icon: iconStar(16, false) },
    { role: 'mod', title: 'Модераторы', icon: iconShieldCheck(16) },
    { role: 'member', title: 'Участники', icon: iconUsers(16) },
  ] as const;
  const query = $derived(filter.trim().toLowerCase());
  const filtered = $derived(participants.filter(p => p.login.toLowerCase().includes(query)));
</script>

<section class="fc-panel" use:focusPanel aria-label="Участники комнаты">
  <header class="fc-header">
    <div class="fc-header__row">
      <button type="button" class="fc-icon-btn" aria-label="Вернуться в чат" onclick={onback}>{@html iconArrowLeft(18)}</button>
      <h2 class="fc-header__heading">Участники <span class="fc-header__count">{participants.length}</span></h2>
      {#if oncopyInvite}
        <button type="button" class="fc-icon-btn" aria-label="Скопировать приглашение" title="Скопировать приглашение" onclick={oncopyInvite}>{@html iconLink(18)}</button>
      {/if}
      {#if onsettings}
        <button type="button" class="fc-icon-btn" aria-label="Настройки комнаты" title="Настройки комнаты" onclick={onsettings}>{@html iconSettings(18)}</button>
      {/if}
    </div>
  </header>
  <div class="fc-panel__scroll">
    <div class="fc-members__policy">
      <span>Управление <strong>{controlMode === 'host' ? 'Ведущий' : 'Все'}</strong></span>
      <span>Выбор аниме <strong>{animeSelectMode === 'host' ? 'Ведущий' : animeSelectMode === 'vote' ? 'Голосование' : 'Все'}</strong></span>
    </div>
    {#if participants.length > 5 || filter}
      <div class="fc-search" data-ukv3="UiInput">
        <span class="fc-search__icon" aria-hidden="true">{@html iconSearch(15)}</span>
        <input type="text" class="fc-search__input" placeholder="Поиск участников" aria-label="Поиск участников" bind:value={filter} />
        {#if filter}<button type="button" class="fc-search__clear" data-ukv3="UiIconButton" aria-label="Очистить поиск" onclick={() => { filter = ''; }}>{@html iconX(15)}</button>{/if}
      </div>
    {/if}
    {#each groups as group (group.role)}
      {@const members = filtered.filter(p => (roleByPeerId.get(p.peerId ?? '') ?? 'member') === group.role)}
      {#if members.length}
        <section class="fc-group">
          <button type="button" class="fc-group__head" aria-expanded={open[group.role]} onclick={() => { open[group.role] = !open[group.role]; }}>
            <span class="fc-group__title">{@html group.icon} {group.title} <span>{members.length}</span></span>
            {@html open[group.role] ? iconChevronUp(15) : iconChevronDown(15)}
          </button>
          {#if open[group.role]}
            {#each members as p, i (p.peerId || `guest:${i}`)}
              {@const status = participantStatus(p)}
              {@const muted = Math.max(p.mutedUntil ?? 0, mutedPeerIds[p.peerId ?? ''] ?? 0) > now}
              <button type="button" class="fc-member" disabled={!p.peerId} aria-haspopup="dialog" onclick={() => onselectUser(p)}>
                <span class="fc-member__avatar-wrap">
                  <FluoAvatar login={p.login} avatar={p.avatar} />
                  <span class={`fc-member__dot fc-member__dot--${status.tone}`}></span>
                </span>
                <span class="fc-member__info">
                  <span class="fc-member__name-row">
                    <span class="fc-member__name">{p.login}</span>
                    {#if myPeerId && p.peerId === myPeerId}<span class="fc-pill">Вы</span>{/if}
                    {#if muted}<span class="fc-member__muted" role="img" title="Чат недоступен" aria-label="Временно заглушён">{@html iconVolumeX(15)}</span>{/if}
                  </span>
                  <span class="fc-member__status">{status.label}{status.position ? ` · ${status.position}` : ''}</span>
                  {#if status.delay}<span class="fc-member__lag">{status.delay}</span>{/if}
                </span>
                {#if status.tone !== 'offline' && typeof p.rttMs === 'number' && Number.isFinite(p.rttMs) && p.rttMs >= 0}
                  <span class="fc-member__ping" title="Задержка сети">{Math.round(p.rttMs)} мс</span>
                {/if}
              </button>
            {/each}
          {/if}
        </section>
      {/if}
    {/each}
    {#if !filtered.length}<p class="fc-empty">Участники не найдены</p>{/if}
  </div>
</section>
