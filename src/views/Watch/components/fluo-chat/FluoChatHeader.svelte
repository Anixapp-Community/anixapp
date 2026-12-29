<script lang="ts">
  import { iconX, iconUsers, iconCopy, iconLink, iconSettings } from '../../../../components/icons';
  type Props = {
    roomCode: string;
    roomName?: string;
    participantCount: number;
    ping?: number;
    reconnecting?: boolean;
    oncollapse: () => void;
    ontoggleParticipants: () => void;
    onopenRoomInfo: () => void;
    oncopyCode: () => void;
    oncopyInvite: () => void;
    onsettings: () => void;
  };
  let {
    roomCode, roomName = '', participantCount, ping, reconnecting,
    oncollapse, ontoggleParticipants, onopenRoomInfo, oncopyCode, oncopyInvite, onsettings,
  }: Props = $props();
</script>

<header class="fc-header">
  <div class="fc-header__row">
    <button type="button" class="fc-header__title" title="Информация о комнате" aria-label={`Информация о комнате: ${roomName || roomCode}`} onclick={onopenRoomInfo}>
      {roomName || 'Чат комнаты'}
    </button>
    <button type="button" class="fc-icon-btn fc-header__users" title="Участники" aria-label={`Участники: ${participantCount}`} onclick={ontoggleParticipants}>
      {@html iconUsers(17)} {participantCount}
    </button>
    <button type="button" class="fc-icon-btn" title="Настройки чата" aria-label="Настройки чата" onclick={onsettings}>{@html iconSettings(18)}</button>
    <button type="button" class="fc-icon-btn" title="Свернуть чат" aria-label="Свернуть чат" onclick={oncollapse}>{@html iconX(19)}</button>
  </div>
  {#if roomCode}
    <div class="fc-room-bar">
      <button type="button" class="fc-room-bar__code" aria-label={`Скопировать код комнаты: ${roomCode}`} title="Скопировать код комнаты" onclick={oncopyCode}>
        <span>{roomCode}</span>{@html iconCopy(13)}
      </button>
      {#if reconnecting || (typeof ping === 'number' && Number.isFinite(ping) && ping >= 0)}
        <span class="fc-room-bar__ping" class:fc-room-bar__ping--offline={reconnecting} title="Связь с комнатой">
          {reconnecting ? 'Нет связи' : `${Math.round(ping!)} мс`}
        </span>
      {/if}
      <button type="button" class="fc-invite" aria-label="Скопировать приглашение" title="Скопировать ссылку-приглашение" onclick={oncopyInvite}>
        {@html iconLink(15)} <span>Пригласить</span>
      </button>
    </div>
  {/if}
</header>
