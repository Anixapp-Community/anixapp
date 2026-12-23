<script lang="ts">
  import type { LobbyChatMessage, LobbyRole } from '../../_types';
  import type { FluoChatPrefs } from './chat-prefs';
  import { iconArrowDown } from '../../../../components/icons';
  import { uiv2CustomScroll } from '../../../../actions/uiv2CustomScroll';
  import FluoChatMessage from './FluoChatMessage.svelte';

  type Props = {
    messages: LobbyChatMessage[];
    prefs: FluoChatPrefs;
    roleByPeerId: Map<string, LobbyRole>;
    myLogin?: string | null;
    myPeerId?: string | null;
    iAmHost?: boolean;
    iAmMod?: boolean;
    chatEnabled?: boolean;
    collapsed?: boolean;
    hidden?: boolean;
    unreadDividerId?: string | null;
    onreply: (msg: LobbyChatMessage) => void;
    onopenProfile: (msg: LobbyChatMessage, anchor: HTMLElement | null) => void;
    onreact: (messageId: string, emoji: string) => void;
    ondelete: (messageId: string) => void;
    oncopy: (text: string) => void;
    oncontextmenu?: (msg: LobbyChatMessage, x: number, y: number, reactionAnchor?: HTMLElement) => void;
  };

  let {
    messages,
    prefs,
    roleByPeerId,
    myLogin = null,
    myPeerId = null,
    iAmHost = false,
    iAmMod = false,
    chatEnabled = true,
    collapsed = false,
    hidden = false,
    unreadDividerId = null,
    onreply,
    onopenProfile,
    onreact,
    ondelete,
    oncopy,
    oncontextmenu,
  }: Props = $props();

  let viewport = $state<HTMLDivElement | null>(null);
  let paused = $state(false);
  let hoverPaused = $state(false);
  let unreadCount = $state(0);
  let lastTailId = '';

  const timeFormatter = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const visibleIds = $derived(new Set(messages.map((m) => m.id)));

  function formatTime(ts: number): string {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? '' : timeFormatter.format(d);
  }

  function isAutoScrollPaused(): boolean {
    if (prefs.pauseMode === 'off') return false;
    if (paused) return true;
    if (prefs.pauseMode === 'hover' && hoverPaused) return true;
    return false;
  }

  export function scrollToBottom() {
    paused = false;
    unreadCount = 0;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }

  function onScroll() {
    if (!viewport || collapsed) return;
    if (prefs.pauseMode === 'off') {
      paused = false;
      unreadCount = 0;
      return;
    }
    const dist = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
    paused = dist > 36;
    if (!paused) unreadCount = 0;
  }

  function jumpToMessage(id: string) {
    const el = viewport?.querySelector<HTMLElement>(`[data-message="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('fc-msg--flash');
    void el.offsetWidth;
    el.classList.add('fc-msg--flash');
  }

  $effect(() => {
    const tail = messages[messages.length - 1];
    if (!tail || !viewport) return;
    const isNew = tail.id !== lastTailId;
    if (isNew) {
      lastTailId = tail.id;
      if (isAutoScrollPaused() || collapsed || hidden) {
        unreadCount += 1;
      }
    }
    if (!isAutoScrollPaused() && !collapsed && !hidden) {
      queueMicrotask(() => {
        if (viewport) viewport.scrollTop = viewport.scrollHeight;
      });
    }
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="fc-messages uiv2-scroll-area uiv2-scroll-area--y"
  use:uiv2CustomScroll={{ axis: 'y' }}
  inert={hidden ? true : undefined}
  onmouseenter={() => { hoverPaused = true; }}
  onmouseleave={() => { hoverPaused = false; }}
>
  <div
    class="uiv2-scroll-area__viewport fc-messages__viewport"
    data-uiv2-scroll
    bind:this={viewport}
    onscroll={onScroll}
    role="log"
    aria-live="polite"
  >
    {#each messages as msg (msg.id)}
      {#if unreadDividerId && msg.id === unreadDividerId}
        <div class="fc-new-divider" role="separator"><span>Новые сообщения</span></div>
      {/if}
      <FluoChatMessage
        {msg}
        {prefs}
        role={(msg.peerId && roleByPeerId.get(msg.peerId)) || msg.role || 'member'}
        {myLogin}
        {myPeerId}
        {iAmHost}
        {iAmMod}
        {chatEnabled}
        replyReachable={!!(msg.reply && visibleIds.has(msg.reply.id))}
        timeText={formatTime(msg.ts)}
        {onreply}
        onjumpReply={jumpToMessage}
        {onopenProfile}
        {onreact}
        {ondelete}
        {oncopy}
        {oncontextmenu}
      />
    {:else}
      <p class="fc-empty">
        {chatEnabled ? 'Добро пожаловать в чат комнаты. Напишите первое сообщение.' : 'Чат в этой комнате выключен.'}
      </p>
    {/each}
  </div>
  <div class="uiv2-scroll-area__v-track" aria-hidden="true">
    <div class="uiv2-scroll-area__v-thumb"></div>
  </div>

  {#if (paused || (prefs.pauseMode === 'hover' && hoverPaused && unreadCount > 0)) && !hidden}
    <button type="button" class="fc-resume" onclick={scrollToBottom}>
      {@html iconArrowDown(13)}
      <span>
        {#if unreadCount > 0}
          Новые сообщения ({unreadCount})
        {:else if hoverPaused && prefs.pauseMode === 'hover'}
          Чат приостановлен
        {:else}
          К новым сообщениям
        {/if}
      </span>
    </button>
  {/if}
</div>
