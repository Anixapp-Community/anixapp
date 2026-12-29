<script lang="ts">
  import { onDestroy } from 'svelte';
  import FluoAvatar from './FluoAvatar.svelte';
  import FluoBadge from './FluoBadge.svelte';
  import type { LobbyChatMessage, LobbyRole } from '../../_types';
  import type { FluoChatPrefs } from './chat-prefs';
  import { messageMentionsUser, parseChatTextParts, resolveNameColor } from './chat-prefs';
  import { getSevenTvEmoteMap, sevenTvUrlById } from './chat-providers';
  import { iconReply, iconSmile, iconStar, iconShieldCheck, iconMoreVertical, iconPlay, iconPause } from '../../../../components/icons';
  import { requestOpenExternal } from '../../../../utils/external-link';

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
  const parts = $derived(parseChatTextParts(msg.text));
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

  function handleLinkClick(e: MouseEvent, url: string) {
    e.preventDefault();
    e.stopPropagation();
    requestOpenExternal(url);
  }
</script>

{#if msg.system}
  {#if prefs.showSystemMessages}
    <div class="fc-sys" data-message={msg.id}>
      {#if prefs.showTimestamps && timeText}
        <time class="fc-time">{timeText}</time>
      {/if}
      {#if msg.systemKind === 'play'}{@html iconPlay(11)}
      {:else if msg.systemKind === 'pause'}{@html iconPause(11)}{/if}
      <span>{msg.text}</span>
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
            <span class={`fc-badge fc-badge--${role}`}>
              {@html role === 'host' ? iconStar(11, false) : iconShieldCheck(11)}
              {role === 'host' ? 'Ведущий' : 'Модератор'}
            </span>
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
          <span class="fc-msg__reply-arrow" aria-hidden="true">↳</span>
          <span class="fc-msg__reply-author">@{msg.reply.login}</span>
          {#if prefs.replyMode === 'expanded'}
            <span class="fc-msg__reply-text">: {msg.reply.text}</span>
          {/if}
        </button>
      {/if}

      {#if !(msg.gifUrl && prefs.showGifs && msg.text === 'GIF')}
        <span class="fc-msg__text">
          {#each parts as part, index (index)}
            {#if part.kind === 'link'}
              <a
                class="fc-msg__link"
                href={part.value}
                rel="noopener noreferrer"
                onclick={(e) => handleLinkClick(e, part.value)}
              >{part.value}</a>
            {:else if part.kind === 'mention'}
              <span class="fc-msg__mention">{part.value}</span>
            {:else}
              {@const tokens = part.value.split(/(\s+|\[7tv:[A-Za-z0-9]{16,36}\])/)}
              {#each tokens as tok, tokenIndex (tokenIndex)}
                {@const idMatch = /^\[7tv:([A-Za-z0-9]{16,36})\]$/.exec(tok)}
                {#if idMatch}
                  <img class="fc-7tv-emote" src={sevenTvUrlById(idMatch[1]!)} alt="7TV" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                {:else}
                  {@const emote = prefs.showEmoteAnimations !== false ? getSevenTvEmoteMap().get(tok) : undefined}
                  {#if emote}
                    <img class="fc-7tv-emote" src={emote.url} alt={emote.name} title={emote.name} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                  {:else}
                    {tok}
                  {/if}
                {/if}
              {/each}
            {/if}
          {/each}
        </span>
      {/if}

      {#if msg.gifUrl && prefs.showGifs}
        <div class="fc-msg__gif-wrap">
          <img
            class="fc-msg__gif"
            class:fc-msg__gif--static={!prefs.showGifAnimations}
            src={msg.gifUrl}
            alt="GIF"
            loading="lazy"
            decoding="async"
            referrerpolicy="no-referrer"
          />
        </div>
      {/if}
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
          }}>{@html iconSmile(16)}</button>
        <button type="button" class="fc-msg__act-btn" title="Ответить" aria-label={`Ответить ${msg.login}`}
          onclick={() => onreply(msg)}>{@html iconReply(16)}</button>
      {/if}
      <button type="button" class="fc-msg__act-btn fc-msg__act-btn--more" title="Ещё" aria-label="Меню сообщения"
        onclick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          oncontextmenu?.(msg, rect.right, rect.bottom);
        }}>{@html iconMoreVertical(16)}</button>
    </div>
  </div>
{/if}
