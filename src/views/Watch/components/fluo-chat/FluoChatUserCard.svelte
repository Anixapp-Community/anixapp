<script lang="ts">
  import { focusPanel } from './chat-actions';
  import type { LobbyRole } from '../../_types';
  import {
    iconX,
    iconStar,
    iconShieldCheck,
    iconAtSign,
    iconReply,
    iconCopy,
    iconUser,
    iconEyeOff,
    iconEye,
    iconBan,
    iconUserX,
    iconVolumeX,
    iconVolume2,
  } from '../../../../components/icons';
  import FluoAvatar from './FluoAvatar.svelte';
  import AppBadges from '../../../../components/AppBadges.svelte';
  import { resolveNameColor } from './chat-prefs';

  export type UserCardTarget = {
    peerId: string;
    login: string;
    avatar?: string | null;
    profileId?: number | null;
    color?: number;
    role: LobbyRole;
    rtt?: number;
    buffering?: boolean;
    reconnecting?: boolean;
    mutedUntil?: number;
  };

  type Props = {
    target: UserCardTarget;
    isSelf: boolean;
    present: boolean;
    now: number;
    iAmHost: boolean;
    iAmMod: boolean;
    isBlocked: boolean;
    isHidden: boolean;
    chatEnabled: boolean;
    onclose: () => void;
    onopenProfile?: (profileId: number) => void;
    onmention: (login: string) => void;
    onreply?: () => void;
    oncopyLogin: (login: string) => void;
    ontoggleHide: (peerId: string) => void;
    ontoggleBlock: (key: string, login: string) => void;
    onkick?: (peerId: string) => void;
    onmute?: (peerId: string, durationMs: number) => void;
    onsetModerator?: (peerId: string, isMod: boolean) => void;
    ontransferHost?: (peerId: string) => void;
  };

  let {
    target,
    isSelf,
    present,
    now,
    iAmHost,
    iAmMod,
    isBlocked,
    isHidden,
    chatEnabled,
    onclose,
    onopenProfile,
    onmention,
    onreply,
    oncopyLogin,
    ontoggleHide,
    ontoggleBlock,
    onkick,
    onmute,
    onsetModerator,
    ontransferHost,
  }: Props = $props();

  let confirm = $state<'kick' | 'transfer' | null>(null);
  const isMuted = $derived((target.mutedUntil ?? 0) > now);
  const canModerate = $derived(present && !isSelf && target.role !== 'host' && (iAmHost || (iAmMod && target.role === 'member')));
  const canTransfer = $derived(iAmHost && !!ontransferHost && !target.reconnecting);
  const roleLabel = $derived(
    target.role === 'host' ? 'Ведущий' : target.role === 'mod' ? 'Модератор' : 'Участник',
  );
  const blockKey = $derived(target.profileId ? `id:${target.profileId}` : `login:${target.login.toLowerCase()}`);
</script>

<div class="fc-usercard-backdrop" role="presentation" onclick={onclose}>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="fc-usercard" role="dialog" use:focusPanel aria-modal="true" tabindex="-1" aria-label={`Профиль ${target.login}`} onclick={(e) => e.stopPropagation()}>
    <button type="button" class="fc-icon-btn fc-usercard__close" aria-label="Закрыть карточку" onclick={onclose}>
      {@html iconX(15)}
    </button>

    <div class="fc-usercard__head">
      <FluoAvatar login={target.login} avatar={target.avatar} color={target.color} />
      <div class="fc-usercard__meta">
        <div class="fc-usercard__name-row">
          <span class="fc-usercard__name" style:--fc-name={resolveNameColor(target.login, target.color)}>{target.login}</span>
          {#if isSelf}<span class="fc-pill">Вы</span>{/if}
        </div>
        <div class="fc-usercard__role">
          {#if target.role === 'host'}
            <span class="fc-badge fc-badge--host">{@html iconStar(11, false)}</span>
          {:else if target.role === 'mod'}
            <span class="fc-badge fc-badge--mod">{@html iconShieldCheck(11)}</span>
          {/if}
          <span>{roleLabel}</span>
          {#if typeof target.rtt === 'number' && target.rtt > 0}
            <span class="fc-usercard__sep">·</span>
            <span>{Math.round(target.rtt)} мс</span>
          {/if}
        </div>
        {#if target.profileId && target.profileId > 0}
          <div class="fc-usercard__badges">
            <AppBadges userId={target.profileId} size="sm" />
          </div>
        {/if}
      </div>
    </div>

    {#if confirm && canModerate && iAmHost && (confirm === 'kick' ? onkick : canTransfer)}
      <div class="fc-usercard__confirm">
        <p>{confirm === 'kick' ? `Исключить ${target.login} из комнаты?` : `Передать управление комнатой ${target.login}? Вы перестанете быть ведущим.`}</p>
        <div class="fc-usercard__mod-grid">
          <button type="button" class="fc-chip" onclick={() => { confirm = null; }}>Отмена</button>
          <button type="button" class="fc-chip" class:fc-chip--danger={confirm === 'kick'} onclick={() => {
            if (confirm === 'kick') onkick?.(target.peerId);
            else ontransferHost?.(target.peerId);
            onclose();
          }}>{confirm === 'kick' ? 'Исключить' : 'Передать права'}</button>
        </div>
      </div>
    {:else}
      <div class="fc-usercard__actions">
        {#if target.profileId && target.profileId > 0 && onopenProfile}
          <button type="button" class="fc-usercard__btn" onclick={() => { onopenProfile?.(target.profileId!); onclose(); }}>
            {@html iconUser(14)} <span>Профиль</span>
          </button>
        {/if}
        {#if chatEnabled && !isSelf}
          <button type="button" class="fc-usercard__btn" onclick={() => { onmention(target.login); onclose(); }}>
            {@html iconAtSign(14)} <span>Упомянуть</span>
          </button>
        {/if}
        {#if chatEnabled && onreply}
          <button type="button" class="fc-usercard__btn" onclick={() => { onreply?.(); onclose(); }}>
            {@html iconReply(14)} <span>Ответить</span>
          </button>
        {/if}
        <button type="button" class="fc-usercard__btn" onclick={() => { oncopyLogin(target.login); onclose(); }}>
          {@html iconCopy(14)} <span>Копировать ник</span>
        </button>
        {#if !isSelf}
          <button type="button" class="fc-usercard__btn" onclick={() => { ontoggleHide(target.peerId); onclose(); }}>
            {@html isHidden ? iconEye(14) : iconEyeOff(14)}
            <span>{isHidden ? 'Показать сообщения' : 'Скрыть сообщения'}</span>
          </button>
          <button type="button" class="fc-usercard__btn" onclick={() => { ontoggleBlock(blockKey, target.login); onclose(); }}>
            {@html iconBan(14)}
            <span>{isBlocked ? 'Разблокировать' : 'Заблокировать локально'}</span>
          </button>
        {/if}
      </div>

      {#if canModerate}
        <div class="fc-usercard__mod">
          <div class="fc-usercard__mod-title">Модерация</div>
          <div class="fc-usercard__mod-grid">
            {#if onmute}
              {#if isMuted}
                <button type="button" class="fc-chip" onclick={() => { onmute?.(target.peerId, 0); onclose(); }}>
                  {@html iconVolume2(13)} Размутить
                </button>
              {:else}
                <button type="button" class="fc-chip" onclick={() => { onmute?.(target.peerId, 60_000); onclose(); }}>
                  {@html iconVolumeX(13)} Мут 1м
                </button>
                <button type="button" class="fc-chip" onclick={() => { onmute?.(target.peerId, 600_000); onclose(); }}>
                  {@html iconVolumeX(13)} Мут 10м
                </button>
                <button type="button" class="fc-chip" onclick={() => { onmute?.(target.peerId, 3_600_000); onclose(); }}>
                  {@html iconVolumeX(13)} Мут 1ч
                </button>
              {/if}
            {/if}
            {#if iAmHost && onsetModerator}
              <button
                type="button"
                class="fc-chip"
                onclick={() => { onsetModerator?.(target.peerId, target.role !== 'mod'); onclose(); }}
              >
                {@html iconShieldCheck(13)}
                {target.role === 'mod' ? 'Снять модератора' : 'Сделать модератором'}
              </button>
            {/if}
            {#if canTransfer}
              <button type="button" class="fc-chip" onclick={() => { confirm = 'transfer'; }}>
                {@html iconStar(13, false)} Передать права ведущего
              </button>
            {/if}
            {#if iAmHost && onkick}
              <button type="button" class="fc-chip fc-chip--danger" onclick={() => { confirm = 'kick'; }}>
                {@html iconUserX(13)} Исключить
              </button>
            {/if}
          </div>
        </div>
      {/if}
    {/if}
  </div>
</div>
