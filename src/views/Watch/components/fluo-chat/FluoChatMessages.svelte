<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { LobbyChatMessage, LobbyRole } from '../../_types';
  import { messageMentionsUser, playMentionPing, type FluoChatPrefs } from './chat-prefs';
  import { atChatEnd, ChatReadState, continuesGroup } from './chat-model';
  import { iconArrowDown, iconMessageCircle } from '../../../../components/icons';
  import FluoChatMessage from './FluoChatMessage.svelte';

  type Props = {
    messages: LobbyChatMessage[];
    allMessages: LobbyChatMessage[];
    prefs: FluoChatPrefs;
    roleByPeerId: Map<string, LobbyRole>;
    myLogin?: string | null;
    myPeerId?: string | null;
    chatEnabled?: boolean;
    canWrite?: boolean;
    collapsed?: boolean;
    hidden?: boolean;
    onunreadchange?: (count: number) => void;
    onreply: (msg: LobbyChatMessage) => void;
    onopenProfile: (msg: LobbyChatMessage) => void;
    onreact: (messageId: string, emoji: string) => void;
    oncontextmenu: (msg: LobbyChatMessage, x: number, y: number, reactionAnchor?: HTMLElement) => void;
  };

  let {
    messages, allMessages, prefs, roleByPeerId, myLogin = null, myPeerId = null, chatEnabled = true, canWrite = chatEnabled,
    collapsed = false, hidden = false, onunreadchange, onreply, onopenProfile, onreact, oncontextmenu,
  }: Props = $props();
  const timeFormatter = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const readState = new ChatReadState();
  const visibleIds = $derived(new Set(messages.map(m => m.id)));
  let viewport: HTMLDivElement;
  let list: HTMLDivElement;
  let paused = $state(false);
  let hover = $state(false);
  let unreadCount = $state(0);
  let divider = $state<string | null>(null);
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let tabHidden = $state(false);
  const obscured = $derived(collapsed || hidden || tabHidden);
  const following = $derived(!obscured && !paused && !(prefs.pauseMode === 'hover' && hover));

  function scrollToBottom() {
    paused = false;
    hover = false;
    viewport.scrollTop = viewport.scrollHeight;
  }
  function onScroll() {
    if (!obscured && viewport.clientHeight > 0) paused = !atChatEnd(viewport);
  }
  function jumpToMessage(id: string) {
    const el = list.querySelector<HTMLElement>(`[data-message="${CSS.escape(id)}"]`);
    if (!el) return;
    viewport.scrollTop += el.getBoundingClientRect().top - viewport.getBoundingClientRect().top - (viewport.clientHeight - el.clientHeight) / 2;
    onScroll();
    list.querySelector('.fc-msg--flash')?.classList.remove('fc-msg--flash');
    el.classList.add('fc-msg--flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => el.classList.remove('fc-msg--flash'), 1300);
  }

  $effect(() => {
    const updateVisibility = () => { tabHidden = document.hidden; };
    updateVisibility();
    document.addEventListener('visibilitychange', updateVisibility);
    return () => document.removeEventListener('visibilitychange', updateVisibility);
  });
  $effect(() => {
    const { count, first, incoming } = readState.update(allMessages, messages, myPeerId, following);
    unreadCount = count;
    divider = first;
    if (prefs.soundMentions && myLogin && incoming.some(m => messageMentionsUser(m.text, myLogin))) playMentionPing();
    if (following) viewport.scrollTop = viewport.scrollHeight;
  });
  $effect(() => { onunreadchange?.(collapsed ? unreadCount : 0); });
  // Reflow after GIF load, composer growth or rotating a phone must not steal a reader's place.
  $effect(() => {
    const observer = new ResizeObserver(() => {
      if (following) viewport.scrollTop = viewport.scrollHeight;
    });
    observer.observe(viewport);
    observer.observe(list);
    return () => observer.disconnect();
  });
  onDestroy(() => {
    clearTimeout(flashTimer);
    onunreadchange?.(0);
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="fc-messages" inert={obscured} onpointerenter={(e) => { hover = e.pointerType === 'mouse'; }} onpointerleave={() => { hover = false; }}>
  <div class="fc-messages__viewport" bind:this={viewport} onscroll={onScroll} role="log" aria-label="Сообщения комнаты" aria-live={obscured ? 'off' : 'polite'}>
    <div class="fc-messages__list" bind:this={list}>
      {#each messages as msg, i (msg.id)}
        {#if msg.id === divider}
          <div class="fc-new-divider" role="separator"><span>Новые сообщения</span></div>
        {/if}
        <FluoChatMessage
          {msg} {prefs} {myLogin} {myPeerId} chatEnabled={canWrite} {onreply} {onopenProfile} {onreact} {oncontextmenu}
          grouped={msg.id !== divider && continuesGroup(messages[i - 1], msg)}
          role={(msg.peerId && roleByPeerId.get(msg.peerId)) || msg.role || 'member'}
          replyReachable={!!(msg.reply && visibleIds.has(msg.reply.id))}
          timeText={timeFormatter.format(msg.ts)} onjumpReply={jumpToMessage}
        />
      {:else}
        <div class="fc-empty">
          {@html iconMessageCircle(26)}
          <strong>{chatEnabled ? 'Пока нет сообщений' : 'Чат выключен'}</strong>
          {chatEnabled ? 'Начните разговор о серии' : 'Ведущий может включить чат в настройках'}
        </div>
      {/each}
    </div>
  </div>
  {#if (paused || unreadCount) && !obscured}
    <button type="button" class="fc-resume" onclick={scrollToBottom}>
      {unreadCount ? `Новые сообщения · ${unreadCount}` : 'К последнему сообщению'} {@html iconArrowDown(16)}
    </button>
  {/if}
</div>
