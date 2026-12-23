<script lang="ts">
  import {
    iconArrowRight,
    iconUsers,
    iconCopy,
    iconCheck,
    iconLink,
    iconInfo,
  } from '../../../../components/icons';
  import UiV2Tooltip from '../../../../components/uikit-v2/UiV2Tooltip.svelte';

  type Props = {
    roomCode: string;
    roomName?: string;
    participantCount: number;
    ping?: number;
    reconnecting?: boolean;
    participantsOpen: boolean;
    oncollapse: () => void;
    ontoggleParticipants: () => void;
    onopenRoomInfo: () => void;
    oncopyCode: () => void;
    oncopyInvite: () => void;
  };

  let {
    roomCode,
    roomName = '',
    participantCount,
    ping,
    reconnecting,
    participantsOpen,
    oncollapse,
    ontoggleParticipants,
    onopenRoomInfo,
    oncopyCode,
    oncopyInvite,
  }: Props = $props();

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  function handleCopyCode() {
    oncopyCode();
    copied = true;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copied = false; copyTimer = null; }, 1600);
  }
</script>

<header class="fc-header">
  <div class="fc-header__left">
    <UiV2Tooltip text="Свернуть чат" placement="bottom" showDelay={120}>
      <button type="button" class="fc-icon-btn" aria-label="Свернуть чат" onclick={oncollapse}>
        {@html iconArrowRight(16)}
      </button>
    </UiV2Tooltip>
  </div>

  <div class="fc-header__center">
    <button
      type="button"
      class="fc-header__title-btn"
      title={roomName ? `${roomName} — нажмите для информации о комнате` : 'Информация о комнате'}
      onclick={onopenRoomInfo}
    >
      <span class="fc-header__title">Чат комнаты</span>
    </button>
  </div>

  <div class="fc-header__right">
    <UiV2Tooltip text={`Участники (${participantCount})`} placement="bottom" showDelay={120}>
      <button
        type="button"
        class="fc-icon-btn fc-header__users"
        class:fc-icon-btn--active={participantsOpen}
        aria-label={`Участники: ${participantCount}`}
        aria-expanded={participantsOpen}
        onclick={ontoggleParticipants}
      >
        {@html iconUsers(15)}
        <span class="fc-header__count">{participantCount}</span>
      </button>
    </UiV2Tooltip>
  </div>
</header>

{#if roomCode}
  <div class="fc-room-bar">
    <button
      type="button"
      class="fc-room-bar__code"
      class:fc-room-bar__code--copied={copied}
      title="Скопировать код комнаты"
      onclick={handleCopyCode}
    >
      <span class="fc-room-bar__label">Код</span>
      <span class="fc-room-bar__val">{roomCode}</span>
      {@html copied ? iconCheck(12) : iconCopy(12)}
    </button>
    <button type="button" class="fc-member__ping" title="Пинг до сервера комнаты · Состояние видео участников" onclick={ontoggleParticipants}
      class:fc-member__ping--good={ping != null && ping < 80}
      class:fc-member__ping--mid={ping != null && ping >= 80 && ping < 180}
      class:fc-member__ping--bad={ping != null && ping >= 180}>
      {reconnecting ? 'Нет связи' : (ping == null ? '—' : Math.round(ping)) + ' мс'}
    </button>
    <div class="fc-room-bar__actions">
      <UiV2Tooltip text="Скопировать ссылку-приглашение" placement="bottom" showDelay={120}>
        <button type="button" class="fc-icon-btn fc-room-bar__btn" aria-label="Скопировать приглашение" onclick={oncopyInvite}>
          {@html iconLink(13)}
        </button>
      </UiV2Tooltip>
      <UiV2Tooltip text="О комнате" placement="bottom" showDelay={120}>
        <button type="button" class="fc-icon-btn fc-room-bar__btn" aria-label="Информация о комнате" onclick={onopenRoomInfo}>
          {@html iconInfo(13)}
        </button>
      </UiV2Tooltip>
    </div>
  </div>
{/if}
