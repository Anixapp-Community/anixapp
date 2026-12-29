<script lang="ts">
  import { iconChevronRight, iconCopy, iconLink, iconLobbyExpand, iconSettings, iconUsers, iconX } from '../../../../components/uikit-v3/icons';
  type Props = {
    roomCode: string;
    roomName?: string;
    participantCount: number;
    ping?: number;
    reconnecting?: boolean;
    onopenMode?: (event: MouseEvent) => void;
    modeMenuOpen?: boolean;
    oncollapse: () => void;
    ontoggleParticipants: () => void;
    onopenRoomInfo: () => void;
    oncopyCode: () => void;
    oncopyInvite: () => void;
    onsettings: () => void;
  };
  let {
    roomCode, roomName = '', participantCount, ping, reconnecting, onopenMode, modeMenuOpen = false,
    oncollapse, ontoggleParticipants, onopenRoomInfo, oncopyCode, oncopyInvite, onsettings,
  }: Props = $props();
</script>

<header class="fc-header">
  <div class="fc-header__row">
    <h2 class="fc-header__heading">
      <button type="button" class="fc-header__title" title="Информация о комнате" aria-label={`Информация о комнате: ${roomName || roomCode}`} aria-haspopup="dialog" onclick={onopenRoomInfo}>
        <span>{roomName || 'Чат комнаты'}</span>{@html iconChevronRight(16)}
      </button>
    </h2>
    <button type="button" class="fc-icon-btn fc-header__users" title="Участники" aria-label={`Участники: ${participantCount}`} onclick={ontoggleParticipants}>
      {@html iconUsers(18)} <span>{participantCount}</span>
    </button>
    {#if onopenMode}
      <button type="button" class="fc-icon-btn fc-header__mode" title="Режим чата" aria-label="Режим чата"
        aria-haspopup="menu" aria-expanded={modeMenuOpen} onclick={onopenMode}>
        {@html iconLobbyExpand(19)}
      </button>
    {/if}
    <button type="button" class="fc-icon-btn fc-header__settings" title="Настройки чата" aria-label="Настройки чата" aria-haspopup="dialog" onclick={onsettings}>{@html iconSettings(20)}</button>
    <button type="button" class="fc-icon-btn" title="Свернуть чат" aria-label="Свернуть чат" onclick={oncollapse}>{@html iconX(21)}</button>
  </div>
  {#if roomCode}
    <div class="fc-room-bar">
      <button type="button" class="fc-room-bar__code" aria-label={`Скопировать код комнаты: ${roomCode}`} title="Скопировать код комнаты" onclick={oncopyCode}>
        <span>{roomCode}</span>{@html iconCopy(15)}
      </button>
      {#if reconnecting || (typeof ping === 'number' && Number.isFinite(ping) && ping >= 0)}
        <span class="fc-room-bar__ping" class:fc-room-bar__ping--offline={reconnecting} title="Связь с комнатой">
          {reconnecting ? 'Нет связи' : `${Math.round(ping!)} мс`}
        </span>
      {/if}
      <button type="button" class="fc-invite" aria-label="Скопировать приглашение" title="Скопировать ссылку-приглашение" onclick={oncopyInvite}>
        {@html iconLink(16)} <span>Пригласить</span>
      </button>
    </div>
  {/if}
</header>
