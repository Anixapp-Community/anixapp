<script lang="ts">
  import type { LobbyChatMessage, LobbyRole } from '../../_types';
  import type { FluoChatPrefs } from './chat-prefs';
  import { QUICK_REACTIONS, messageMentionsUser, parseChatTextParts, resolveNameColor } from './chat-prefs';
  import { getSevenTvEmoteMap, sevenTvUrlById } from './chat-providers';
  import { iconReply, iconSmile, iconStar, iconShieldCheck, iconCopy, iconTrash2, iconMoreVertical } from '../../../../components/icons';
  import { resolveCdnAssetUrl } from '../../../../utils/posterUrl';
  import { requestOpenExternal } from '../../../../utils/external-link';

  type Props = {
    msg: LobbyChatMessage;
    prefs: FluoChatPrefs;
    role?: LobbyRole;
    myLogin?: string | null;
    myPeerId?: string | null;
    iAmHost?: boolean;
    iAmMod?: boolean;
    chatEnabled?: boolean;
    replyReachable?: boolean;
    timeText?: string;
    onreply: (msg: LobbyChatMessage) => void;
    onjumpReply: (replyId: string) => void;
    onopenProfile: (msg: LobbyChatMessage, anchor: HTMLElement | null) => void;
    onreact: (messageId: string, emoji: string) => void;
    ondelete: (messageId: string) => void;
    oncopy: (text: string) => void;
    oncontextmenu?: (msg: LobbyChatMessage, x: number, y: number) => void;
  };

  let {
    msg,
    prefs,
    role = 'member',
    myLogin = null,
    myPeerId = null,
    iAmHost = false,
    iAmMod = false,
    chatEnabled = true,
    replyReachable = false,
    timeText = '',
    onreply,
    onjumpReply,
    onopenProfile,
    onreact,
    ondelete,
    oncopy,
    oncontextmenu,
  }: Props = $props();

  let quickReactOpen = $state(false);
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  const isMentioned = $derived(
    prefs.highlightMentions && !msg.self && !msg.system && messageMentionsUser(msg.text, myLogin),
  );
  const nameColor = $derived(
    prefs.highContrastNames ? resolveNameColor(msg.login, msg.color, prefs.highContrastNames) : undefined,
  );
  const parts = $derived(parseChatTextParts(msg.text));
  const canDelete = $derived(
    !msg.system && (
      (myPeerId && msg.peerId === myPeerId)
      || iAmHost
      || (iAmMod && role === 'member')
    ),
  );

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
    oncontextmenu?.(msg, e.clientX, e.clientY);
  }

  function handleNameClick(e: MouseEvent) {
    e.stopPropagation();
    onopenProfile(msg, e.currentTarget instanceof HTMLElement ? e.currentTarget : null);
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
      <span>{msg.text}</span>
    </div>
  {/if}
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="fc-msg"
    class:fc-msg--comfortable={prefs.density === 'comfortable'}
    class:fc-msg--mentioned={isMentioned}
    data-message={msg.id}
    style:font-size={`${prefs.fontSize}px`}
    oncontextmenu={handleContext}
    ontouchstart={startLongPress}
    ontouchend={cancelLongPress}
    ontouchmove={cancelLongPress}
    ontouchcancel={cancelLongPress}
  >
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

    <div class="fc-msg__body">
      {#if prefs.showTimestamps && timeText}
        <time class="fc-time" datetime={new Date(msg.ts).toISOString()}>{timeText}</time>
      {/if}

      {#if prefs.showAvatars}
        {#if msg.avatar}
          <img class="fc-msg__avatar" src={resolveCdnAssetUrl(msg.avatar)} alt="" loading="lazy" decoding="async" />
        {:else}
          <span class="fc-msg__avatar fc-msg__avatar--fallback" style:background={resolveNameColor(msg.login, msg.color)}>{(msg.login[0] ?? '?').toUpperCase()}</span>
        {/if}
      {/if}

      {#if prefs.showBadges}
        {@const isMine = !!(msg.self || (myPeerId && msg.peerId === myPeerId))}
        {#if isMine && prefs.selectedBadgeUrl}
          <img
            class="fc-msg__custom-badge"
            src={prefs.selectedBadgeUrl}
            alt={prefs.selectedBadgeName ?? 'Значок'}
            title={prefs.selectedBadgeName ?? 'Выбранный значок'}
          />
        {:else if role === 'host' || role === 'mod'}
          <span
            class="fc-badge"
            class:fc-badge--host={role === 'host'}
            class:fc-badge--mod={role === 'mod'}
            title={role === 'host' ? 'Ведущий' : 'Модератор'}
          >
            {@html role === 'host' ? iconStar(11, false) : iconShieldCheck(11)}
          </span>
        {/if}
      {/if}

      <button
        type="button"
        class="fc-msg__author"
        style:color={nameColor}
        onclick={handleNameClick}
      >{msg.login}</button><span class="fc-msg__colon">:</span>{' '}

      <span class="fc-msg__text">
        {#each parts as part}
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
            {@const tokens = part.value.split(/(\s+)/)}
            {#each tokens as tok}
              {@const idMatch = /^\[7tv:([A-Za-z0-9]{20,32})\]$/.exec(tok)}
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
            onclick={() => onreact(msg.id, r.emoji)}
          >
            <span>{r.emoji}</span>
            <span class="fc-reaction__count">{r.count}</span>
          </button>
        {/each}
      </div>
    {/if}

    <div class="fc-msg__actions" aria-label="Действия с сообщением">
      {#if quickReactOpen}
        <div class="fc-quick-react">
          {#each QUICK_REACTIONS as emoji (emoji)}
            <button
              type="button"
              class="fc-quick-react__btn"
              aria-label={`Реакция ${emoji}`}
              onclick={() => { onreact(msg.id, emoji); quickReactOpen = false; }}
            >{emoji}</button>
          {/each}
        </div>
      {/if}
      <button
        type="button"
        class="fc-msg__act-btn"
        title="Реакция"
        aria-label="Добавить реакцию"
        onclick={() => { quickReactOpen = !quickReactOpen; }}
      >{@html iconSmile(13)}</button>
      {#if chatEnabled}
        <button
          type="button"
          class="fc-msg__act-btn"
          title="Ответить"
          aria-label={`Ответить ${msg.login}`}
          onclick={() => onreply(msg)}
        >{@html iconReply(13)}</button>
      {/if}
      <button
        type="button"
        class="fc-msg__act-btn"
        title="Копировать"
        aria-label="Копировать текст"
        onclick={() => oncopy(msg.text)}
      >{@html iconCopy(12)}</button>
      {#if canDelete}
        <button
          type="button"
          class="fc-msg__act-btn fc-msg__act-btn--danger"
          title="Удалить"
          aria-label="Удалить сообщение"
          onclick={() => ondelete(msg.id)}
        >{@html iconTrash2(12)}</button>
      {/if}
      <button
        type="button"
        class="fc-msg__act-btn fc-msg__act-btn--more"
        title="Меню"
        aria-label="Меню сообщения"
        onclick={(e) => {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          oncontextmenu?.(msg, rect.right, rect.bottom);
        }}
      >{@html iconMoreVertical(12)}</button>
    </div>
  </div>
{/if}
