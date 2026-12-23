<script lang="ts">
  import type { LobbyChatMessage, LobbyParticipant, LobbyRole } from '../_types';
  import {
    iconReply,
    iconCopy,
    iconTrash2,
    iconAtSign,
    iconBan,
    iconEyeOff,
    iconX,
  } from '../../../components/icons';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../../../components/uikit-v2/UiV2PopupMenu.svelte';
  import { openProfilePanel } from '../../../stores/profile-panel';
  import {
    QUICK_REACTIONS,
    extractMentionQuery,
    hasExternalLink,
    isCapsHeavy,
    loadFluoChatPrefs,
    messageMentionsUser,
    playMentionPing,
    saveFluoChatPrefs,
    type Favorite7tvItem,
    type FavoriteGifItem,
    type FluoChatPrefs,
  } from './fluo-chat/chat-prefs';
  import { loadSevenTvGlobalEmotes, type SevenTvEmote } from './fluo-chat/chat-providers';
  import { buildRoomInviteUrl } from './fluo-chat/chat-prefs';
  import FluoChatHeader from './fluo-chat/FluoChatHeader.svelte';
  import FluoChatMessages from './fluo-chat/FluoChatMessages.svelte';
  import FluoChatReply from './fluo-chat/FluoChatReply.svelte';
  import FluoChatMentionPicker, { type MentionOption } from './fluo-chat/FluoChatMentionPicker.svelte';
  import FluoChatEmotes from './fluo-chat/FluoChatEmotes.svelte';
  import FluoChatParticipants from './fluo-chat/FluoChatParticipants.svelte';
  import FluoChatUserCard, { type UserCardTarget } from './fluo-chat/FluoChatUserCard.svelte';
  import FluoChatSettings from './fluo-chat/FluoChatSettings.svelte';
  import FluoChatComposer from './fluo-chat/FluoChatComposer.svelte';

  type Props = {
    roomCode: string;
    roomName?: string;
    visibility?: 'public' | 'private' | 'closed';
    participants: LobbyParticipant[];
    messages: LobbyChatMessage[];
    myPeerId?: string | null;
    hostPeerId?: string | null;
    moderatorPeerIds?: string[];
    mutedPeerIds?: Record<string, number>;
    iAmHost?: boolean;
    chatEnabled?: boolean;
    controlMode?: 'host' | 'everyone';
    animeSelectMode?: 'host' | 'everyone' | 'vote';
    actionLogOpen?: boolean;
    chatError?: string | null;
    collapsed?: boolean;
    ontogglelog?: () => void;
    onleave: () => void;
    oncollapse: () => void;
    onsend: (message: { text: string; replyTo?: string; color?: number; gifUrl?: string }) => void;
    ondelete?: (messageId: string) => void;
    onreact?: (messageId: string, emoji: string) => void;
    onkick?: (peerId: string) => void;
    onmute?: (peerId: string, durationMs: number) => void;
    onsetModerator?: (peerId: string, isMod: boolean) => void;
    ontransferHost?: (peerId: string) => void;
    onupdateSettings?: (patch: { chatEnabled?: boolean; controlMode?: 'host' | 'everyone'; animeSelectMode?: 'host' | 'everyone' | 'vote' }) => void;
    onopenProfile?: (profileId: number) => void;
  };

  let {
    roomCode,
    roomName = '',
    visibility = 'public',
    participants,
    messages,
    myPeerId = null,
    hostPeerId = null,
    moderatorPeerIds = [],
    mutedPeerIds = {},
    iAmHost = false,
    chatEnabled = true,
    controlMode = 'host',
    animeSelectMode = 'host',
    actionLogOpen = false,
    chatError = null,
    collapsed = false,
    ontogglelog,
    onleave,
    oncollapse,
    onsend,
    ondelete,
    onreact,
    onkick,
    onmute,
    onsetModerator,
    ontransferHost,
    onupdateSettings,
    onopenProfile,
  }: Props = $props();

  const DRAFT_KEY = $derived(roomCode ? `fluo.draft.${roomCode}` : 'fluo.draft.default');

  let prefs = $state<FluoChatPrefs>(loadFluoChatPrefs());
  let draft = $state('');
  let cursor = $state(0);
  let replyTo = $state<LobbyChatMessage | null>(null);
  let participantsOpen = $state(false);
  let emotesOpen = $state(false);
  let settingsOpen = $state(false);
  let settingsInitialPage = $state<'main' | 'appearance' | 'pause' | 'filters' | 'blocked' | 'notifications' | 'room'>('main');
  let roomInfoOpen = $state(false);
  let toastText = $state<string | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let userCard = $state<UserCardTarget | null>(null);
  let userCardReplyMsg = $state<LobbyChatMessage | null>(null);
  let ctxMsg = $state<LobbyChatMessage | null>(null);
  let ctxOpen = $state(false);
  let reactionAnchor = $state<HTMLElement | null>(null);
  let ctxX = $state(0);
  let ctxY = $state(0);
  let activeAcIndex = $state(0);
  let ownHistory = $state<string[]>([]);
  let historyCursor = $state(-1);
  let unreadDividerId = $state<string | null>(null);
  let lastSeenCount = $state(0);
  let lastMentionId = '';
  let resizing = $state(false);

  let composerRef = $state<ReturnType<typeof FluoChatComposer> | null>(null);
  let messagesRef = $state<ReturnType<typeof FluoChatMessages> | null>(null);

  const modSet = $derived(new Set(moderatorPeerIds));

  const roleByPeerId = $derived.by(() => {
    const map = new Map<string, LobbyRole>();
    for (const p of participants) {
      if (!p.peerId) continue;
      if (p.isHost || (hostPeerId && p.peerId === hostPeerId) || p.role === 'host') map.set(p.peerId, 'host');
      else if (p.isMod || modSet.has(p.peerId) || p.role === 'mod') map.set(p.peerId, 'mod');
      else map.set(p.peerId, 'member');
    }
    return map;
  });

  const meParticipant = $derived(participants.find((p) => myPeerId && p.peerId === myPeerId) ?? null);
  const myLogin = $derived(meParticipant?.login ?? null);
  const myProfileId = $derived(meParticipant && typeof meParticipant.id === 'number' ? meParticipant.id : null);
  const myRole = $derived<LobbyRole>(iAmHost ? 'host' : (myPeerId ? (roleByPeerId.get(myPeerId) ?? 'member') : 'member'));
  const iAmMod = $derived(myRole === 'mod');
  const myMutedUntil = $derived(myPeerId ? Math.max(meParticipant?.mutedUntil ?? 0, mutedPeerIds[myPeerId] ?? 0) : 0);
  const iAmMuted = $derived(myMutedUntil > Date.now());

  const blockedKeys = $derived(new Set(prefs.blockedUsers.map((b) => b.key)));
  const hiddenIds = $derived(new Set(prefs.hiddenPeerIds));

  const visibleMessages = $derived.by(() => {
    return messages.filter((m) => {
      if (m.system) return prefs.showSystemMessages;
      if (m.peerId && hiddenIds.has(m.peerId)) return false;
      const key = m.profileId ? `id:${m.profileId}` : `login:${m.login.toLowerCase()}`;
      if (blockedKeys.has(key)) return false;
      if (prefs.hideLinks && !m.self && hasExternalLink(m.text)) return false;
      if (prefs.hideCaps && !m.self && isCapsHeavy(m.text)) return false;
      return true;
    });
  });

  const mentionMatch = $derived(extractMentionQuery(draft, cursor));

  const autocompleteOptions = $derived.by((): MentionOption[] => {
    if (mentionMatch) {
      const q = mentionMatch.query;
      return participants
        .filter((p) => !q || p.login.toLowerCase().includes(q))
        .slice(0, 6)
        .map((p) => {
          const r = roleByPeerId.get(p.peerId ?? '');
          return {
            kind: 'user' as const,
            id: `u:${p.peerId}`,
            login: p.login,
            avatar: p.avatar,
            subtitle: r === 'host' ? 'Ведущий' : r === 'mod' ? 'Модератор' : undefined,
          };
        });
    }
    return [];
  });

  const ctxMenuItems = $derived.by((): UiV2PopupMenuItem[] => {
    const m = ctxMsg;
    if (!m) return [];
    const role = (m.peerId && roleByPeerId.get(m.peerId)) || m.role || 'member';
    const isSelf = !!(myPeerId && m.peerId === myPeerId);
    const canDel = isSelf || iAmHost || (iAmMod && role === 'member');
    const items: UiV2PopupMenuItem[] = [];
    if (chatEnabled) items.push({ id: 'reply', label: 'Ответить', icon: iconReply(15) });
    if (chatEnabled && !isSelf) items.push({ id: 'mention', label: `Упомянуть @${m.login}`, icon: iconAtSign(15) });
    items.push({ id: 'copy', label: 'Копировать текст', icon: iconCopy(15) });
    if (!isSelf && m.peerId) {
      items.push({ id: 'hide', label: hiddenIds.has(m.peerId) ? 'Показать сообщения' : 'Скрыть сообщения', icon: iconEyeOff(15), dividerBefore: true });
      items.push({ id: 'block', label: 'Заблокировать локально', icon: iconBan(15) });
    }
    if (canDel && ondelete) {
      items.push({ id: 'delete', label: 'Удалить сообщение', icon: iconTrash2(15), danger: true, dividerBefore: true });
    }
    return items;
  });

  $effect(() => {
    const onSynced = (e: Event) => {
      const next = (e as CustomEvent<FluoChatPrefs>).detail;
      if (next && typeof next === 'object') prefs = next;
    };
    window.addEventListener('anix:fluoChatPrefsSynced', onSynced);
    return () => window.removeEventListener('anix:fluoChatPrefsSynced', onSynced);
  });

  $effect(() => {
    void loadSevenTvGlobalEmotes();
  });

  $effect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY);
      if (saved) draft = saved;
    } catch { /* ignore */ }
  });

  $effect(() => {
    try {
      if (draft) sessionStorage.setItem(DRAFT_KEY, draft);
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch { /* ignore */ }
  });

  $effect(() => {
    if (collapsed && lastSeenCount === 0 && messages.length > 0) {
      lastSeenCount = messages.length;
    } else if (!collapsed) {
      if (lastSeenCount > 0 && messages.length > lastSeenCount) {
        unreadDividerId = messages[lastSeenCount]?.id ?? null;
      }
      lastSeenCount = 0;
    }
  });

  $effect(() => {
    const tail = messages[messages.length - 1];
    if (!tail || tail.system || tail.self || tail.id === lastMentionId) return;
    if (prefs.soundMentions && myLogin && messageMentionsUser(tail.text, myLogin)) {
      lastMentionId = tail.id;
      playMentionPing();
    }
  });

  $effect(() => {
    if (autocompleteOptions.length === 0) activeAcIndex = 0;
    else if (activeAcIndex >= autocompleteOptions.length) activeAcIndex = 0;
  });

  function showToast(text: string) {
    toastText = text;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastText = null; toastTimer = null; }, 1900);
  }

  function updatePrefs(patch: Partial<FluoChatPrefs>) {
    prefs = { ...prefs, ...patch };
    saveFluoChatPrefs(prefs);
    void import('../../../services/user-sync').then((m) => m.scheduleUserSyncPush({ chatPrefs: prefs }));
  }

  async function copyText(text: string, label = 'Скопировано') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      showToast('Не удалось скопировать');
    }
  }

  function insertAtCursor(text: string, replaceFrom?: number) {
    const pos = composerRef?.getCursor() ?? draft.length;
    const from = typeof replaceFrom === 'number' ? replaceFrom : pos;
    const next = draft.slice(0, from) + text + draft.slice(pos);
    draft = next;
    cursor = from + text.length;
    composerRef?.setCursor(cursor);
  }

  function handlePickAutocomplete(opt: MentionOption) {
    if (opt.kind === 'user' && mentionMatch) {
      insertAtCursor(`@${opt.login} `, mentionMatch.start);
    }
    activeAcIndex = 0;
  }

  function record7tvEmote(emote: SevenTvEmote) {
    const entry: Favorite7tvItem = { id: emote.id, name: emote.name, url: emote.url, animated: emote.animated };
    const recent7tv = [entry, ...prefs.recent7tv.filter((x) => x.id !== emote.id)].slice(0, 24);
    updatePrefs({ recent7tv });
  }

  function toggleFavorite7tv(emote: Favorite7tvItem) {
    const exists = prefs.favorite7tv.some((x) => x.id === emote.id);
    const favorite7tv = exists
      ? prefs.favorite7tv.filter((x) => x.id !== emote.id)
      : [emote, ...prefs.favorite7tv].slice(0, 96);
    updatePrefs({ favorite7tv });
    showToast(exists ? 'Убрано из избранного' : 'Добавлено в избранное');
  }

  function toggleFavoriteGif(gif: FavoriteGifItem) {
    const exists = prefs.favoriteGifs.some((x) => x.id === gif.id);
    const favoriteGifs = exists
      ? prefs.favoriteGifs.filter((x) => x.id !== gif.id)
      : [gif, ...prefs.favoriteGifs].slice(0, 64);
    updatePrefs({ favoriteGifs });
    showToast(exists ? 'GIF убрана из избранного' : 'GIF добавлена в избранное');
  }

  function submitMessage() {
    if (!chatEnabled || iAmMuted) return;
    const text = draft.trim();
    if (!text) return;
    onsend({
      text,
      replyTo: replyTo?.id,
      color: prefs.nameColorIndex >= 0 ? prefs.nameColorIndex : undefined,
    });
    ownHistory = [text, ...ownHistory.filter((x) => x !== text)].slice(0, 25);
    historyCursor = -1;
    draft = '';
    cursor = 0;
    replyTo = null;
    unreadDividerId = null;
    messagesRef?.scrollToBottom();
  }

  function handleComposerKeydown(e: KeyboardEvent) {
    e.stopPropagation();

    if (autocompleteOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeAcIndex = (activeAcIndex + 1) % autocompleteOptions.length;
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeAcIndex = (activeAcIndex - 1 + autocompleteOptions.length) % autocompleteOptions.length;
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        handlePickAutocomplete(autocompleteOptions[activeAcIndex]!);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      if (emotesOpen) emotesOpen = false;
      else if (settingsOpen) settingsOpen = false;
      else if (userCard) userCard = null;
      else if (replyTo) replyTo = null;
      return;
    }

    if (e.key === 'ArrowUp' && !draft && ownHistory.length > 0) {
      e.preventDefault();
      const nextIdx = Math.min(ownHistory.length - 1, historyCursor + 1);
      historyCursor = nextIdx;
      draft = ownHistory[nextIdx] ?? '';
      cursor = draft.length;
      composerRef?.setCursor(cursor);
    } else if (e.key === 'ArrowDown' && historyCursor >= 0) {
      e.preventDefault();
      const nextIdx = historyCursor - 1;
      historyCursor = nextIdx;
      draft = nextIdx >= 0 ? (ownHistory[nextIdx] ?? '') : '';
      cursor = draft.length;
      composerRef?.setCursor(cursor);
    }
  }

  function openUserFromMessage(msg: LobbyChatMessage) {
    const p = msg.peerId ? participants.find((x) => x.peerId === msg.peerId) : null;
    userCardReplyMsg = msg;
    userCard = {
      peerId: msg.peerId ?? '',
      login: msg.login,
      avatar: p?.avatar ?? msg.avatar,
      profileId: msg.profileId ?? null,
      color: msg.color,
      role: (msg.peerId && roleByPeerId.get(msg.peerId)) || msg.role || 'member',
      buffering: p?.buffering,
      reconnecting: p?.reconnecting,
      mutedUntil: p?.peerId ? Math.max(p.mutedUntil ?? 0, mutedPeerIds[p.peerId] ?? 0) : 0,
    };
  }

  function openUserFromParticipant(p: LobbyParticipant) {
    if (!p.peerId) return;
    userCardReplyMsg = null;
    userCard = {
      peerId: p.peerId,
      login: p.login,
      avatar: p.avatar,
      role: roleByPeerId.get(p.peerId) ?? 'member',
      buffering: p.buffering,
      reconnecting: p.reconnecting,
      mutedUntil: Math.max(p.mutedUntil ?? 0, mutedPeerIds[p.peerId] ?? 0),
    };
  }

  function toggleHidePeer(peerId: string) {
    if (!peerId) return;
    const exists = prefs.hiddenPeerIds.includes(peerId);
    const next = exists ? prefs.hiddenPeerIds.filter((id) => id !== peerId) : [...prefs.hiddenPeerIds, peerId];
    updatePrefs({ hiddenPeerIds: next });
    showToast(exists ? 'Сообщения снова видны' : 'Сообщения скрыты');
  }

  function toggleBlockUser(key: string, login: string) {
    const exists = prefs.blockedUsers.some((u) => u.key === key);
    const next = exists
      ? prefs.blockedUsers.filter((u) => u.key !== key)
      : [...prefs.blockedUsers, { key, login }];
    updatePrefs({ blockedUsers: next });
    showToast(exists ? `${login} разблокирован` : `${login} заблокирован локально`);
  }

  function handleContextMenu(msg: LobbyChatMessage, x: number, y: number, anchor?: HTMLElement) {
    if (ctxOpen && anchor && anchor === reactionAnchor) {
      ctxOpen = false;
      return;
    }
    reactionAnchor = anchor ?? null;
    ctxMsg = msg;
    ctxX = x;
    ctxY = y;
    ctxOpen = true;
  }

  function handleContextSelect(id: string) {
    const m = ctxMsg;
    ctxOpen = false;
    if (!m) return;
    if (id === 'reply') { replyTo = m; composerRef?.focusInput(); }
    else if (id === 'mention') { insertAtCursor(`@${m.login} `); }
    else if (id === 'copy') void copyText(m.text, 'Сообщение скопировано');
    else if (id === 'hide' && m.peerId) toggleHidePeer(m.peerId);
    else if (id === 'block') toggleBlockUser(m.profileId ? `id:${m.profileId}` : `login:${m.login.toLowerCase()}`, m.login);
    else if (id === 'delete') ondelete?.(m.id);
  }

  function startResize(e: PointerEvent) {
    e.preventDefault();
    resizing = true;
    const startX = e.clientX;
    const startWidth = prefs.width;
    const onMove = (ev: PointerEvent) => {
      const delta = startX - ev.clientX;
      const next = Math.min(520, Math.max(280, Math.round(startWidth + delta)));
      prefs = { ...prefs, width: next };
    };
    const onUp = () => {
      resizing = false;
      saveFluoChatPrefs(prefs);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
</script>

<aside
  class="watch-lobby-sidebar fc-root"
  class:watch-lobby-sidebar--collapsed={collapsed}
  class:fc-root--resizing={resizing}
  style:--fc-width={`${prefs.width}px`}
  aria-label="Чат комнаты"
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="fc-resize-handle" onpointerdown={startResize} aria-hidden="true"></div>

  {#if participantsOpen}
    <FluoChatParticipants
      {participants}
      {myPeerId}
      {hostPeerId}
      {moderatorPeerIds}
      {mutedPeerIds}
      onback={() => { participantsOpen = false; }}
      onselectUser={(p) => openUserFromParticipant(p)}
    />
  {:else}
    <FluoChatHeader
      {roomCode}
      {roomName}
      participantCount={participants.length}
      ping={meParticipant?.rttMs}
      reconnecting={meParticipant?.reconnecting}
      {participantsOpen}
      {oncollapse}
      ontoggleParticipants={() => { participantsOpen = true; emotesOpen = false; settingsOpen = false; }}
      onopenRoomInfo={() => { roomInfoOpen = true; }}
      oncopyCode={() => void copyText(roomCode, 'Код комнаты скопирован')}
      oncopyInvite={() => void copyText(buildRoomInviteUrl(roomCode), 'Ссылка-приглашение скопирована')}
    />

    <div class="fc-body">
      <FluoChatMessages
        bind:this={messagesRef}
        messages={visibleMessages}
        {prefs}
        {roleByPeerId}
        {myLogin}
        {myPeerId}
        {iAmHost}
        {iAmMod}
        {chatEnabled}
        {collapsed}
        hidden={participantsOpen}
        {unreadDividerId}
        onreply={(m) => { replyTo = m; composerRef?.focusInput(); }}
        onopenProfile={(m) => openUserFromMessage(m)}
        onreact={(id, emoji) => onreact?.(id, emoji)}
        ondelete={(id) => ondelete?.(id)}
        oncopy={(text) => void copyText(text, 'Скопировано')}
        oncontextmenu={handleContextMenu}
      />

      {#if emotesOpen}
        <FluoChatEmotes
          {prefs}
          onpick7tv={(emote) => {
            record7tvEmote(emote);
            composerRef?.insert7tvEmote(emote.id, emote.name, emote.url);
          }}
          onpickGif={(gif) => {
            if (!chatEnabled || iAmMuted) return;
            onsend({
              text: '',
              gifUrl: gif.url,
              replyTo: replyTo?.id,
              color: prefs.nameColorIndex >= 0 ? prefs.nameColorIndex : undefined,
            });
            replyTo = null;
            unreadDividerId = null;
            messagesRef?.scrollToBottom();
          }}
          ontoggleFavorite7tv={toggleFavorite7tv}
          ontoggleFavoriteGif={toggleFavoriteGif}
          onclose={() => { emotesOpen = false; }}
        />
      {/if}

      {#if settingsOpen}
        <FluoChatSettings
          {prefs}
          bind:initialPage={settingsInitialPage}
          myLogin={myLogin ?? 'Вы'}
          myAvatar={meParticipant?.avatar ?? null}
          myRole={myRole}
          {myProfileId}
          {iAmHost}
          {actionLogOpen}
          {chatEnabled}
          {controlMode}
          {animeSelectMode}
          onupdatePrefs={updatePrefs}
          onunblock={(key) => updatePrefs({ blockedUsers: prefs.blockedUsers.filter((u) => u.key !== key) })}
          onclearHidden={() => updatePrefs({ hiddenPeerIds: [] })}
          onupdateRoomSettings={onupdateSettings}
          ontoggleLog={ontogglelog}
          {onleave}
          onhideChat={oncollapse}
          onclose={() => { settingsOpen = false; settingsInitialPage = 'main'; }}
        />
      {/if}
    </div>

    {#if replyTo}
      <FluoChatReply {replyTo} oncancel={() => { replyTo = null; }} />
    {/if}

    <div class="fc-composer-wrap">
      {#if autocompleteOptions.length > 0}
        <FluoChatMentionPicker
          options={autocompleteOptions}
          activeIndex={activeAcIndex}
          onpick={handlePickAutocomplete}
          onhover={(i) => { activeAcIndex = i; }}
        />
      {/if}

      <FluoChatComposer
        bind:this={composerRef}
        value={draft}
        disabled={!chatEnabled || iAmMuted}
        disabledPlaceholder={iAmMuted ? 'Вы временно заглушены' : 'Чат выключен ведущим'}
        {myRole}
        nameColorIndex={prefs.nameColorIndex}
        selectedBadgeUrl={prefs.selectedBadgeUrl}
        selectedBadgeName={prefs.selectedBadgeName}
        {emotesOpen}
        {settingsOpen}
        errorText={chatError}
        oninput={(val, cur) => { draft = val; cursor = cur; }}
        onsubmit={submitMessage}
        onkeydown={handleComposerKeydown}
        ontoggleEmotes={() => { emotesOpen = !emotesOpen; if (emotesOpen) settingsOpen = false; }}
        ontoggleSettings={() => { settingsInitialPage = 'main'; settingsOpen = !settingsOpen; if (settingsOpen) emotesOpen = false; }}
        oncycleColor={() => {
          settingsOpen = !(settingsOpen && settingsInitialPage === 'appearance');
          settingsInitialPage = settingsOpen ? 'appearance' : 'main';
          emotesOpen = false;
        }}
      />
    </div>
  {/if}

  {#if userCard}
    <FluoChatUserCard
      target={{ ...userCard, rtt: participants.find(p => p.peerId === userCard?.peerId)?.rttMs }}
      isSelf={!!(myPeerId && userCard.peerId === myPeerId)}
      {iAmHost}
      {iAmMod}
      isBlocked={blockedKeys.has(userCard.profileId ? `id:${userCard.profileId}` : `login:${userCard.login.toLowerCase()}`)}
      isHidden={hiddenIds.has(userCard.peerId)}
      {chatEnabled}
      onclose={() => { userCard = null; userCardReplyMsg = null; }}
      onopenProfile={(pid) => {
        if (onopenProfile) onopenProfile(pid);
        else openProfilePanel(pid);
      }}
      onmention={(login) => { insertAtCursor(`@${login} `); }}
      onreply={userCardReplyMsg ? () => { replyTo = userCardReplyMsg; composerRef?.focusInput(); } : undefined}
      oncopyLogin={(login) => void copyText(login, 'Ник скопирован')}
      ontoggleHide={toggleHidePeer}
      ontoggleBlock={toggleBlockUser}
      {onkick}
      {onmute}
      {onsetModerator}
      {ontransferHost}
    />
  {/if}

  {#if roomInfoOpen}
    <div class="fc-usercard-backdrop" role="presentation" onclick={() => { roomInfoOpen = false; }}>
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div class="fc-room-info" role="dialog" tabindex="-1" aria-label="Информация о комнате" onclick={(e) => e.stopPropagation()}>
        <div class="fc-settings__head">
          <span class="fc-settings__title">Информация о комнате</span>
          <button type="button" class="fc-icon-btn" aria-label="Закрыть" onclick={() => { roomInfoOpen = false; }}>
            {@html iconX(15)}
          </button>
        </div>
        <div class="fc-room-info__body">
          <div class="fc-room-info__row"><span>Название</span><strong>{roomName || 'Без названия'}</strong></div>
          <div class="fc-room-info__row"><span>Код</span><strong>{roomCode}</strong></div>
          <div class="fc-room-info__row"><span>Доступ</span><strong>{visibility === 'public' ? 'Публичная' : visibility === 'private' ? 'Приватная' : 'По паролю'}</strong></div>
          <div class="fc-room-info__row"><span>Участники</span><strong>{participants.length}</strong></div>
          <div class="fc-room-info__row"><span>Управление</span><strong>{controlMode === 'host' ? 'Только хост' : 'Все'}</strong></div>
          <div class="fc-room-info__row"><span>Выбор аниме</span><strong>{animeSelectMode === 'host' ? 'Только хост' : animeSelectMode === 'vote' ? 'Голосование' : 'Все'}</strong></div>
          <div class="fc-room-info__row"><span>Чат</span><strong>{chatEnabled ? 'Включён' : 'Выключен'}</strong></div>
          <div class="fc-room-info__actions">
            <button type="button" class="fc-chip" onclick={() => void copyText(roomCode, 'Код скопирован')}>
              {@html iconCopy(13)} Код комнаты
            </button>
            <button type="button" class="fc-chip" onclick={() => void copyText(buildRoomInviteUrl(roomCode), 'Ссылка скопирована')}>
              {@html iconCopy(13)} Ссылка
            </button>
          </div>
        </div>
      </div>
    </div>
  {/if}

  {#if toastText}
    <div class="fc-toast" role="status">{toastText}</div>
  {/if}

  {#snippet reactions()}
    <div class="fc-quick-react" role="group" aria-label="Реакции">
      {#each QUICK_REACTIONS as emoji (emoji)}
        <button
          type="button"
          class="fc-quick-react__btn"
          aria-label={`Реакция ${emoji}`}
          onclick={() => {
            if (ctxMsg) onreact?.(ctxMsg.id, emoji);
            ctxOpen = false;
          }}
        >{emoji}</button>
      {/each}
    </div>
  {/snippet}

  <UiV2PopupMenu
    open={ctxOpen}
    x={ctxX}
    y={ctxY}
    placement={reactionAnchor ? 'anchor' : 'point'}
    anchor={reactionAnchor}
    rootContent={reactionAnchor ? reactions : undefined}
    items={reactionAnchor ? [] : ctxMenuItems}
    onClose={() => { ctxOpen = false; }}
    onSelect={handleContextSelect}
  />
</aside>
