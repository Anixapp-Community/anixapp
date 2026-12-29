<script module lang="ts">
  import type { LobbyChatMessage, LobbyRole } from '../../_types';
  import {
    iconClock, iconInfo, iconListVideo, iconLogOut, iconMoreVertical, iconPause, iconPlay, iconReply,
    iconSettings, iconShieldCheck, iconSmile, iconStar, iconUserPlus, iconUserX, iconVolumeX,
  } from '../../../../components/uikit-v3/icons';

  const systemIcons: Record<NonNullable<LobbyChatMessage['systemKind']>, string> = {
    join: iconUserPlus(15), leave: iconLogOut(15), kick: iconUserX(15), mute: iconVolumeX(15),
    host: iconStar(15, false), mod: iconShieldCheck(15), settings: iconSettings(15),
    episode: iconListVideo(15), play: iconPlay(15), pause: iconPause(15), seek: iconClock(15),
  };
</script>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import FluoAvatar from './FluoAvatar.svelte';
  import FluoBadge from './FluoBadge.svelte';
  import FluoRole from './FluoRole.svelte';
  import type { FluoChatPrefs } from './chat-prefs';
  import { messageMentionsUser, resolveNameColor } from './chat-prefs';
  import FluoChatText from './FluoChatText.svelte';

  type Props = {
    msg: LobbyChatMessage;
    prefs: FluoChatPrefs;
    role?: LobbyRole;
    myLogin?: string | null;
    myPeerId?: string | null;
    grouped?: boolean;
    chatEnabled?: boolean;
    replyReachable?: boolean;
    timeText?: string;
    onreply: (msg: LobbyChatMessage) => void;
    onjumpReply: (replyId: string) => void;
    onopenProfile: (msg: LobbyChatMessage) => void;
    onreact: (messageId: string, emoji: string) => void;
    oncontextmenu?: (msg: LobbyChatMessage, x: number, y: number, reactionAnchor?: HTMLElement) => void;
  };

  let {
    msg,
    prefs,
    role = 'member',
    myLogin = null,
    myPeerId = null,
    grouped = false,
    chatEnabled = true,
    replyReachable = false,
    timeText = '',
    onreply,
    onjumpReply,
    onopenProfile,
    onreact,
    oncontextmenu,
  }: Props = $props();

  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  const isMine = $derived(!!(msg.self || (myPeerId && msg.peerId === myPeerId)));
  const isMentioned = $derived(
    prefs.highlightMentions && !isMine && !msg.system && messageMentionsUser(msg.text, myLogin),
  );
  const nameColor = $derived(
    prefs.highContrastNames ? resolveNameColor(msg.login, msg.color, prefs.highContrastNames) : undefined,
  );
  onDestroy(cancelLongPress);

  function startLongPress(e: TouchEvent) {
    if (msg.system) return;
    const touch = e.touches[0];
    if (!touch) return;
    const x = touch.clientX;
    const y = touch.clientY;
    cancelLongPress();
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      oncontextmenu?.(msg, x, y);
    }, 480);
  }

  function cancelLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function handleContext(e: MouseEvent) {
    if (msg.system) return;
    e.preventDefault();
    cancelLongPress();
    oncontextmenu?.(msg, e.clientX, e.clientY);
  }

  function handleNameClick(e: MouseEvent) {
    e.stopPropagation();
    onopenProfile(msg);
  }
</script>

{#if msg.system}
  {#if prefs.showSystemMessages}
    <div class="fc-sys" data-message={msg.id}>
      <span class="fc-sys__icon">{@html msg.systemKind ? systemIcons[msg.systemKind] : iconInfo(15)}</span>
      <span>{msg.text}</span>
      {#if prefs.showTimestamps && timeText}
        <time class="fc-time">{timeText}</time>
      {/if}
    </div>
  {/if}
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="fc-msg"
    class:fc-msg--comfortable={prefs.density === 'comfortable'}
    class:fc-msg--mentioned={isMentioned}
    class:fc-msg--grouped={grouped}
    class:fc-msg--avatars={prefs.showAvatars}
    class:fc-msg--own={isMine}
    data-message={msg.id}
    style:font-size={`${prefs.fontSize}px`}
    oncontextmenu={handleContext}
    ontouchstart={startLongPress}
    ontouchend={cancelLongPress}
    ontouchmove={cancelLongPress}
    ontouchcancel={cancelLongPress}
  >
    {#if !grouped && prefs.showAvatars}
      <button type="button" class="fc-msg__avatar" aria-label={`Карточка: ${msg.login}`} onclick={handleNameClick}>
        <FluoAvatar login={msg.login} avatar={msg.avatar} color={msg.color} />
      </button>
    {/if}
    <div class="fc-msg__body">
      {#if !grouped}
        <div class="fc-msg__meta">
          <button type="button" class="fc-msg__author" style:--fc-name={nameColor} onclick={handleNameClick}>{msg.login}</button>
          {#if prefs.showBadges && isMine && prefs.selectedBadgeUrl}
            <FluoBadge url={prefs.selectedBadgeUrl} name={prefs.selectedBadgeName} />
          {/if}
          {#if prefs.showBadges && (role === 'host' || role === 'mod')}
            <FluoRole {role} />
          {/if}
          {#if prefs.showTimestamps && timeText}
            <time class="fc-time" datetime={new Date(msg.ts).toISOString()}>{timeText}</time>
          {/if}
        </div>
      {/if}
      {#if msg.reply}
        <button
          type="button"
          class="fc-msg__reply-ref"
          class:fc-msg__reply-ref--compact={prefs.replyMode === 'compact'}
          disabled={!replyReachable}
          onclick={() => msg.reply && onjumpReply(msg.reply.id)}
        >
          {@html iconReply(14)}
          <span class="fc-msg__reply-author">@{msg.reply.login}{prefs.replyMode === 'expanded' ? ':' : ''}</span>
          {#if prefs.replyMode === 'expanded'}
            <span class="fc-msg__reply-text">{msg.reply.text}</span>
          {/if}
        </button>
      {/if}

      <FluoChatText {msg} {prefs} />
    </div>

    {#if msg.reactions?.length}
      <div class="fc-msg__reactions">
        {#each msg.reactions as r (r.emoji)}
          {@const active = !!(myPeerId && r.peerIds.includes(myPeerId))}
          <button
            type="button"
            class="fc-reaction"
            class:fc-reaction--active={active}
            aria-pressed={active}
            disabled={!chatEnabled}
            onclick={() => onreact(msg.id, r.emoji)}
          >
            <span>{r.emoji}</span>
            <span class="fc-reaction__count">{r.count}</span>
          </button>
        {/each}
      </div>
    {/if}

    <div class="fc-msg__actions" role="group" aria-label="Действия с сообщением">
      {#if chatEnabled}
        <button type="button" class="fc-msg__act-btn" title="Реакция" aria-label="Добавить реакцию"
          onclick={(e) => {
            const anchor = e.currentTarget;
            const rect = anchor.getBoundingClientRect();
            oncontextmenu?.(msg, rect.right, rect.bottom, anchor);
          }}>{@html iconSmile(18)}</button>
        <button type="button" class="fc-msg__act-btn" title="Ответить" aria-label={`Ответить ${msg.login}`}
          onclick={() => onreply(msg)}>{@html iconReply(18)}</button>
      {/if}
      <button type="button" class="fc-msg__act-btn fc-msg__act-btn--more" title="Ещё" aria-label="Меню сообщения"
        onclick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          oncontextmenu?.(msg, rect.right, rect.bottom);
        }}>{@html iconMoreVertical(18)}</button>
    </div>
  </div>
{/if}
