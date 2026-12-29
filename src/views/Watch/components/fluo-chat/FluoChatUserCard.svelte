<script lang="ts">
  import { focusPanel } from './chat-actions';
  import type { LobbyParticipant, LobbyRole } from '../../_types';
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
  } from '../../../../components/uikit-v3/icons';
  import FluoAvatar from './FluoAvatar.svelte';
  import FluoRole from './FluoRole.svelte';
  import AppBadges from '../../../../components/AppBadges.svelte';
  import { participantStatus } from './chat-model';
  import { resolveNameColor } from './chat-prefs';

  export type UserCardTarget = Pick<LobbyParticipant,
    'login' | 'avatar' | 'sourceState' | 'inPlayer' | 'ready' | 'online' | 'buffering' | 'reconnecting' | 'mutedUntil'
  > & {
    peerId: string;
    profileId?: number | null;
    color?: number;
    role: LobbyRole;
    rtt?: number;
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
    ontoggleBlock: (target: UserCardTarget) => void;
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
  const status = $derived(participantStatus(target));
  const canModerate = $derived(present && !isSelf && target.role !== 'host' && (iAmHost || (iAmMod && target.role === 'member')));
  const canTransfer = $derived(iAmHost && !!ontransferHost && status.tone !== 'offline');

  export function back() {
    if (confirm) confirm = null;
    else onclose();
  }
</script>

<div class="fc-usercard-backdrop" role="presentation" onclick={onclose}>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="fc-usercard" role="dialog" use:focusPanel={confirm} aria-modal="true" tabindex="-1" aria-label={`Профиль ${target.login}`} onclick={(e) => e.stopPropagation()}>
    <button type="button" class="fc-icon-btn fc-usercard__close" aria-label="Закрыть карточку" onclick={onclose}>
      {@html iconX(19)}
    </button>

    <div class="fc-usercard__head">
      <div class="fc-member__avatar-wrap">
        <FluoAvatar login={target.login} avatar={target.avatar} color={target.color} />
        <span class={`fc-member__dot fc-member__dot--${present ? status.tone : 'offline'}`}></span>
      </div>
      <div class="fc-usercard__meta">
        <div class="fc-usercard__name-row">
          <span class="fc-usercard__name" style:--fc-name={resolveNameColor(target.login, target.color)}>{target.login}</span>
          {#if isSelf}<span class="fc-pill">Вы</span>{/if}
        </div>
        <FluoRole role={target.role} />
        {#if target.profileId && target.profileId > 0}
          <div class="fc-usercard__badges">
            <AppBadges userId={target.profileId} size="sm" />
          </div>
        {/if}
      </div>
    </div>

    <div class="fc-usercard__status">
      <span>{present ? status.label : 'Вне комнаты'}</span>
      {#if present && status.tone !== 'offline' && typeof target.rtt === 'number' && Number.isFinite(target.rtt) && target.rtt >= 0}
        <span class="fc-member__ping" title="Задержка сети">{Math.round(target.rtt)} мс</span>
      {/if}
      {#if isMuted}<span class="fc-usercard__notice">{@html iconVolumeX(15)} Временно заглушён</span>{/if}
      {#if isBlocked}<span class="fc-usercard__notice">{@html iconBan(15)} Заблокирован локально</span>{/if}
      {#if isHidden}<span class="fc-usercard__notice">{@html iconEyeOff(15)} Сообщения скрыты</span>{/if}
    </div>

    {#if confirm && canModerate && iAmHost && (confirm === 'kick' ? onkick : canTransfer)}
      <div class="fc-usercard__confirm">
        <p>{confirm === 'kick' ? `Исключить ${target.login} из комнаты?` : `Передать права ведущего участнику «${target.login}»? Вы перестанете быть ведущим.`}</p>
        <div class="fc-usercard__confirm-actions">
          <button type="button" class="fc-chip" data-initial-focus onclick={back}>Отмена</button>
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
            {@html iconUser(18)} <span>Профиль</span>
          </button>
        {/if}
        {#if chatEnabled && !isSelf}
          <button type="button" class="fc-usercard__btn" onclick={() => { onmention(target.login); onclose(); }}>
            {@html iconAtSign(18)} <span>Упомянуть</span>
          </button>
        {/if}
        {#if chatEnabled && onreply}
          <button type="button" class="fc-usercard__btn" onclick={() => { onreply?.(); onclose(); }}>
            {@html iconReply(18)} <span>Ответить</span>
          </button>
        {/if}
        <button type="button" class="fc-usercard__btn" onclick={() => { oncopyLogin(target.login); onclose(); }}>
          {@html iconCopy(18)} <span>Копировать ник</span>
        </button>
        {#if !isSelf}
          <button type="button" class="fc-usercard__btn" onclick={() => { ontoggleHide(target.peerId); onclose(); }}>
            {@html isHidden ? iconEye(18) : iconEyeOff(18)}
            <span>{isHidden ? 'Показать сообщения' : 'Скрыть сообщения'}</span>
          </button>
          <button type="button" class="fc-usercard__btn" onclick={() => { ontoggleBlock(target); onclose(); }}>
            {@html iconBan(18)}
            <span>{isBlocked ? 'Разблокировать' : 'Заблокировать локально'}</span>
          </button>
        {/if}
      </div>

      {#if canModerate}
        <div class="fc-usercard__mod">
          <h3 class="fc-usercard__mod-title">Модерация</h3>
          <div class="fc-usercard__mod-grid">
            {#if onmute}
              {#if isMuted}
                <button type="button" class="fc-usercard__btn" onclick={() => { onmute?.(target.peerId, 0); onclose(); }}>
                  {@html iconVolume2(18)} Размутить
                </button>
              {:else}
                <div class="fc-usercard__durations" role="group" aria-label="Временно заглушить">
                  <button type="button" class="fc-chip" onclick={() => { onmute?.(target.peerId, 60_000); onclose(); }}>Мут 1м</button>
                  <button type="button" class="fc-chip" onclick={() => { onmute?.(target.peerId, 600_000); onclose(); }}>Мут 10м</button>
                  <button type="button" class="fc-chip" onclick={() => { onmute?.(target.peerId, 3_600_000); onclose(); }}>Мут 1ч</button>
                </div>
              {/if}
            {/if}
            {#if iAmHost && onsetModerator}
              <button
                type="button"
                class="fc-usercard__btn"
                onclick={() => { onsetModerator?.(target.peerId, target.role !== 'mod'); onclose(); }}
              >
                {@html iconShieldCheck(18)}
                {target.role === 'mod' ? 'Снять модератора' : 'Сделать модератором'}
              </button>
            {/if}
            {#if canTransfer}
              <button type="button" class="fc-usercard__btn" onclick={() => { confirm = 'transfer'; }}>
                {@html iconStar(18, false)} Передать права ведущего
              </button>
            {/if}
            {#if iAmHost && onkick}
              <button type="button" class="fc-usercard__btn fc-usercard__btn--danger" onclick={() => { confirm = 'kick'; }}>
                {@html iconUserX(18)} Исключить
              </button>
            {/if}
          </div>
        </div>
      {/if}
    {/if}
  </div>
</div>
