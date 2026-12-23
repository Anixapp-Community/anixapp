<script lang="ts">
  import type { LobbyChatMessage, LobbyParticipant } from '../_types';
  import {
    iconArrowUp, iconArrowDown, iconSettings, iconSmile, iconReply, iconX, iconArrowRight,
    iconBan,
    iconClipboardList,
    iconCopy,
    iconLogOut,
    iconStar,
    iconUsers,
  } from '../../../components/icons';
  import { resolveCdnAssetUrl } from '../../../utils/posterUrl';
  import UiV2RoundButton from '../../../components/uikit-v2/UiV2RoundButton.svelte';
  import UiV2Tooltip from '../../../components/uikit-v2/UiV2Tooltip.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../../../components/uikit-v2/UiV2PopupMenu.svelte';
  import { tick } from 'svelte';
  import { uiv2CustomScroll } from '../../../actions/uiv2CustomScroll';

  const NAME_COLORS = [
    '#FF8A7A', '#F0B429', '#7DDE8A', '#6EC8FF',
    '#C9A0FF', '#FF8EC8', '#5EEAD4', '#E8A87C',
    '#9AB8FF', '#F3D15A',
  ];

  type Props = {
    roomCode: string;
    participants: LobbyParticipant[];
    messages: LobbyChatMessage[];
    myPeerId?: string | null;
    iAmHost?: boolean;
    chatEnabled?: boolean;
    actionLogOpen?: boolean;
    ontogglelog?: () => void;
    collapsed?: boolean;
    onleave: () => void;
    oncollapse: () => void;
    onsend: (message: { text: string; replyTo?: string; color?: number }) => void;
    onkick?: (peerId: string) => void;
    ontransferHost?: (peerId: string) => void;
  };

  let {
    roomCode,
    participants,
    messages,
    myPeerId = null,
    iAmHost = false,
    chatEnabled = true,
    actionLogOpen = false,
    ontogglelog,
    collapsed = false,
    onleave,
    oncollapse,
    onsend,
    onkick,
    ontransferHost,
  }: Props = $props();

  let draft = $state('');
  let copyDone = $state(false);

  let chatViewport: HTMLDivElement | null = $state(null);

  let menuOpen = $state(false);
  let menuX = $state(0);
  let menuY = $state(0);
  let menuPeerId = $state<string | null>(null);
  let menuLogin = $state('');

  const participantCount = $derived(participants.length);
  const canSend = $derived(chatEnabled && draft.trim().length > 0);

  const menuItems = $derived.by((): UiV2PopupMenuItem[] => {
    if (!iAmHost || !menuPeerId) return [];
    return [
      {
        id: 'transfer-host',
        label: 'Передать хост',
        icon: iconStar(16, false),
      },
      {
        id: 'kick',
        label: 'Выгнать',
        icon: iconBan(16),
        danger: true,
        dividerBefore: true,
      },
    ];
  });

  type Panel = 'people' | 'settings' | 'emoji' | 'profile' | null;
  let panel = $state<Panel>(null);
  let filter = $state('');
  let profile = $state<LobbyParticipant | null>(null);
  let reply = $state<LobbyChatMessage | null>(null);
  let input = $state<HTMLInputElement>();
  let muted = $state<string[]>([]);
  let paused = $state(false);
  let unread = $state(0);
  let lastId = '';
  let opener: HTMLElement | null = null;
  const timeFormatter = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const emojiTags: Record<string, string> = {
    '😂': 'смех слёзы', '🤣': 'смешно смех', '😍': 'любовь глаза', '🥰': 'любовь сердце',
    '😎': 'очки круто', '😅': 'пот смех', '😊': 'улыбка', '🙃': 'улыбка перевёрнутая',
    '🤔': 'думаю вопрос', '😭': 'плач слёзы грусть', '😱': 'страх крик', '😤': 'злость',
    '🤯': 'взрыв шок', '🥹': 'умиление', '😴': 'сплю сон', '🫠': 'таю',
    '🤩': 'восторг звёзды', '😏': 'ухмылка', '👀': 'глаза смотрю', '💀': 'череп',
    '👍': 'да класс лайк', '👎': 'нет дизлайк', '👏': 'аплодисменты', '🙏': 'спасибо',
    '🤝': 'рукопожатие', '🫶': 'сердце руки', '❤️': 'сердце любовь', '💜': 'сердце фиолетовое',
    '🔥': 'огонь', '✨': 'искры', '🎉': 'праздник', '🍿': 'попкорн кино',
  };
  const emoji = Object.keys(emojiTags);
  const matchingEmoji = $derived(emoji.filter(e => (e + emojiTags[e]).includes(filter.toLowerCase().trim())));
  const defaults = { size: 14, time: true, colors: true, quotes: true, color: -1, recent: [] as string[] };
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem('fluo.chat.v1') || '{}');
      return { ...defaults, ...p, recent: Array.isArray(p.recent) ? p.recent.filter((e: string) => emoji.includes(e)).slice(0, 6) : [] } as typeof defaults;
    } catch { return defaults; }
  }
  let prefs = $state(loadPrefs());
  $effect(() => {
    try { localStorage.setItem('fluo.chat.v1', JSON.stringify(prefs)); } catch { /* private browsing */ }
  });
  const visible = $derived(messages.filter(m => !m.peerId || !muted.includes(m.peerId)));
  const visibleIds = $derived(new Set(visible.map(m => m.id)));
  const people = $derived(participants.filter(p => p.login.toLowerCase().includes(filter.trim().toLowerCase())));
  const selected = $derived(participants.find(p => p.peerId && p.peerId === profile?.peerId));
  const hostId = $derived(participants.find(p => p.isHost)?.peerId);

  function open(next: Panel) {
    if (next && panel === next) next = null;
    if (next && !panel && document.activeElement instanceof HTMLElement) opener = document.activeElement;
    panel = next;
    filter = '';
    if (!next) opener?.focus({ preventScroll: true });
    else void tick().then(() => sidebar?.querySelector<HTMLElement>('.fluo-panel button')?.focus({ preventScroll: true }));
  }
  let sidebar: HTMLElement;
  function showProfile(p: LobbyParticipant) {
    profile = p;
    open('profile');
  }
  function insert(text: string) {
    if (!input || !chatEnabled) return;
    const start = input.selectionStart ?? draft.length;
    const end = input.selectionEnd ?? start;
    if (draft.length - (end - start) + text.length > 500) return;
    draft = draft.slice(0, start) + text + draft.slice(end);
    open(null);
    void tick().then(() => {
      input?.focus();
      input?.setSelectionRange(start + text.length, start + text.length);
    });
  }
  function resume() {
    paused = false;
    unread = 0;
    if (chatViewport) chatViewport.scrollTop = chatViewport.scrollHeight;
  }
  function onScroll() {
    if (!chatViewport || collapsed) return;
    paused = chatViewport.scrollHeight - chatViewport.clientHeight - chatViewport.scrollTop > 30;
    if (!paused) unread = 0;
  }
  $effect(() => {
    const tail = visible[visible.length - 1];
    if (!tail || !chatViewport) return;
    if (tail.id !== lastId) {
      lastId = tail.id;
      if (paused || collapsed) unread += 1;
    }
    if (!paused && !collapsed) resume();
  });
  $effect(() => {
    if (collapsed) return;
    window.addEventListener('fluo:chatBack', closePanel);
    return () => window.removeEventListener('fluo:chatBack', closePanel);
  });
  function closePanel() {
    if (panel) open(null);
    else if (reply) reply = null;
    else oncollapse();
  }
  function onBack(e: KeyboardEvent) {
    if (collapsed || e.defaultPrevented || !sidebar.contains(e.target as Node) || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closePanel();
  }

  function jump(id?: string) {
    const target = Array.from(chatViewport?.querySelectorAll<HTMLElement>('[data-message]') ?? []).find(el => el.dataset.message === id);
    target?.scrollIntoView({ block: 'center' });
    target?.querySelector<HTMLButtonElement>('.watch-lobby-sidebar__line-name')?.focus({preventScroll: true});
  }
  async function copyCode() {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      copyDone = true;
      setTimeout(() => { copyDone = false; }, 1500);
    } catch {
      /* ignore */
    }
  }

  function send() {
    if (!chatEnabled) return;
    const text = draft.trim();
    if (!text) return;
    onsend({ text, replyTo: reply?.id, color: prefs.color >= 0 ? prefs.color : undefined });
    reply = null;
    if (panel) open(null);
    resume();
    draft = '';
  }

  function initials(login: string): string {
    return (login[0] ?? '?').toUpperCase();
  }

  function participantLabel(p: LobbyParticipant): string {
    const login = p.login?.trim() || 'Пользователь';
    const dupes = participants.filter((x) => x.login === p.login).length;
    if (dupes <= 1) return login;
    const tag = String(p.peerId ?? '').slice(-4);
    return `${login} · ${tag}`;
  }

  function isoTime(ts: number): string | undefined {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }

  function nameColor(login: string): string {
    let hash = 0;
    for (let i = 0; i < login.length; i++) hash = login.charCodeAt(i) + ((hash << 5) - hash);
    return NAME_COLORS[Math.abs(hash) % NAME_COLORS.length];
  }

  function onComposerKey(e: KeyboardEvent) {
    if (e.isComposing || e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    send();
  }

  function canModerate(p: LobbyParticipant): boolean {
    if (!iAmHost) return false;
    const pid = p.peerId != null ? String(p.peerId) : '';
    if (!pid) return false;
    if (myPeerId && pid === myPeerId) return false;
    if (p.isHost) return false;
    return true;
  }

  function openParticipantMenu(p: LobbyParticipant, e: MouseEvent) {
    if (!canModerate(p)) return;
    e.preventDefault();
    e.stopPropagation();
    menuPeerId = String(p.peerId);
    menuLogin = participantLabel(p);
    const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
    const rect = el?.getBoundingClientRect();
    menuX = e.clientX || (rect ? rect.left + rect.width / 2 : 0);
    menuY = e.clientY || (rect ? rect.bottom : 0);
    menuOpen = true;
  }

  function onMenuSelect(id: string) {
    const peerId = menuPeerId;
    menuOpen = false;
    if (!peerId) return;
    if (id === 'kick') onkick?.(peerId);
    if (id === 'transfer-host') ontransferHost?.(peerId);
  }
</script>

<svelte:window onkeydown={onBack} />

{#snippet avatar(p: LobbyParticipant)}
  {#if p.avatar}
    <img class="watch-lobby-sidebar__avatar" src={resolveCdnAssetUrl(p.avatar)} alt="" loading="lazy" />
  {:else}
    <span class="watch-lobby-sidebar__avatar" style:background={nameColor(p.login)}>{initials(p.login)}</span>
  {/if}
{/snippet}

<aside bind:this={sidebar}
  class="watch-lobby-sidebar"
  class:watch-lobby-sidebar--collapsed={collapsed}
  aria-label="Чат комнаты"
  aria-hidden={collapsed}
  inert={collapsed ? true : undefined}
>
  <div class="watch-lobby-sidebar__inner">
  <header class="watch-lobby-sidebar__header">
    <div class="watch-lobby-sidebar__header-main">
      <h2 class="watch-lobby-sidebar__title">Чат комнаты</h2>
      <div class="watch-lobby-sidebar__header-meta">
        {#if roomCode}
          <UiV2Tooltip text={copyDone ? 'Скопировано' : 'Скопировать код'} placement="bottom" showDelay={80}>
            <button
              type="button"
              class="watch-lobby-sidebar__code"
              class:watch-lobby-sidebar__code--done={copyDone}
              onclick={copyCode}
            >
              <span>{copyDone ? 'Скопировано' : roomCode}</span>
              {@html iconCopy(12)}
            </button>
          </UiV2Tooltip>
        {/if}
        <span class="watch-lobby-sidebar__viewers" aria-label={`${participantCount} участников`}>
          {@html iconUsers(12)}
          {participantCount}
        </span>
      </div>
    </div>
    <div class="watch-lobby-sidebar__header-actions">
      <UiV2RoundButton label="Скрыть чат" size="sm" onclick={oncollapse}>{@html iconArrowRight(16)}</UiV2RoundButton>
      <UiV2Tooltip text="Участники" placement="bottom" showDelay={80}>
        <UiV2RoundButton
          label="Участники"
          size="sm"
          class={panel === 'people' ? 'watch-lobby-sidebar__tool watch-lobby-sidebar__tool--on' : 'watch-lobby-sidebar__tool'}
          ariaExpanded={panel === 'people'}
          onclick={() => open('people')}
        >
          {@html iconUsers(15)}
        </UiV2RoundButton>
      </UiV2Tooltip>
      {#if ontogglelog}
        <UiV2Tooltip text="Журнал" placement="bottom" showDelay={80}>
          <UiV2RoundButton
            label="Журнал"
            size="sm"
            class={actionLogOpen ? 'watch-lobby-sidebar__tool watch-lobby-sidebar__tool--on' : 'watch-lobby-sidebar__tool'}
            ariaExpanded={actionLogOpen}
            onclick={ontogglelog}
          >
            {@html iconClipboardList(15)}
          </UiV2RoundButton>
        </UiV2Tooltip>
      {/if}
      <UiV2Tooltip text="Покинуть комнату" placement="bottom" showDelay={80}>
        <UiV2RoundButton
          label="Покинуть комнату"
          size="sm"
          class="watch-lobby-sidebar__tool watch-lobby-sidebar__tool--danger"
          onclick={onleave}
        >
          {@html iconLogOut(15)}
        </UiV2RoundButton>
      </UiV2Tooltip>
    </div>
  </header>

  <section class="watch-lobby-sidebar__chat" aria-label="Сообщения">
    {#if panel}
      <section class="fluo-panel" class:full={panel === 'people'} aria-label="Меню чата">
        <div class="fluo-row">
          <strong>{panel === 'people' ? 'Участники' : panel === 'settings' ? 'Настройки чата' : panel === 'profile' ? 'Профиль в комнате' : 'Смайлики'}</strong>
          <button type="button" aria-label="Закрыть" onclick={() => open(null)}>{@html iconX(16)}</button>
        </div>
        {#if panel === 'people'}
          <input class="watch-lobby-sidebar__input" type="search" aria-label="Фильтр участников" placeholder="Найти участника" bind:value={filter} />
          {#each [true, false] as host}
            {@const group = people.filter(p => !!p.isHost === host)}
            {#if group.length}
              <h3>{host ? 'Ведущий' : 'Зрители'} · {group.length}</h3>
              {#each group as p (p.peerId)}
                  {@const delay = p.rttMs}
                  {@const quality = delay == null ? 'Измеряем пинг' : delay < 100 ? 'Хорошее соединение' : delay < 250 ? 'Среднее соединение' : 'Высокая задержка'}
                <button class="watch-lobby-sidebar__person" onclick={() => showProfile(p)} oncontextmenu={(e) => openParticipantMenu(p,e)}>
                  {@render avatar(p)}
                  <span class="watch-lobby-sidebar__name" style:color={prefs.colors ? nameColor(p.login) : undefined}>{participantLabel(p)}</span>
                  {#if myPeerId === p.peerId}<small>Вы</small>{/if}
                  <small class="fluo-ping" title={quality} aria-label={quality + (delay == null ? '' : ', ' + delay + ' мс')}
                    style:color={delay == null ? undefined : delay < 100 ? '#63dbaa' : delay < 250 ? '#ffca65' : '#ff8181'}>
                    {delay == null ? '…' : delay + ' мс'}
                  </small>
                  {#if p.peerId && muted.includes(p.peerId)}<small>Скрыт</small>{/if}
                </button>
              {/each}
            {/if}
          {/each}
          {#if !people.length}<p>Никого не найдено</p>{/if}
        {:else if panel === 'profile' && profile}
          <div class="fluo-user">{@render avatar(profile)} <strong>{participantLabel(profile)}</strong></div>
          <small>{!selected ? 'Вышел из комнаты' : selected.isHost ? 'Ведущий' : 'Зритель'}</small>
          {#if profile.peerId && profile.peerId !== myPeerId}
            {@const id = profile.peerId}
            {#if chatEnabled && selected}
              <button onclick={() => insert('@' + profile?.login + ' ')}>Упомянуть в чате</button>
            {/if}
            <button onclick={() => { muted = muted.includes(id) ? muted.filter(x => x !== id) : [...muted, id]; open(null); }}>
              {muted.includes(id) ? 'Показывать сообщения' : 'Скрыть сообщения у меня'}
            </button>
            {#if selected && canModerate(selected)}
              <button onclick={(e) => selected && openParticipantMenu(selected, e)}>Управление участником</button>
            {/if}
          {/if}
          <button onclick={() => open('people')}>Все участники</button>
        {:else if panel === 'settings'}
          <h3>Размер текста</h3>
          <div class="fluo-options">
            {#each [12,14,16,18,20] as size}
              <button style:font-size={size + 'px'} aria-pressed={prefs.size === size} onclick={() => prefs.size = size}>{size}</button>
            {/each}
          </div>
          <label>Время сообщений<input type="checkbox" bind:checked={prefs.time}/></label>
          <label>Цветные имена<input type="checkbox" bind:checked={prefs.colors}/></label>
          <label>Цитаты в ответах<input type="checkbox" bind:checked={prefs.quotes}/></label>
          <h3>Мой цвет имени</h3>
          <div class="fluo-options">
            {#each NAME_COLORS as color, i}
              <button aria-pressed={prefs.color === i} aria-label={'Цвет ' + (i+1)} onclick={() => prefs.color = i}><span class="swatch" style:background={color}></span></button>
            {/each}
          </div>
          <button onclick={() => prefs = { ...defaults }}>Сбросить настройки</button>
        {:else if panel === 'emoji'}
          <input class="watch-lobby-sidebar__input" type="search" aria-label="Поиск смайликов" placeholder="Поиск смайликов" bind:value={filter} />
          {#if !filter && prefs.recent.length}
            <h3>Недавние</h3>
            <div class="fluo-options emoji">{#each prefs.recent as e}<button onclick={() => insert(e)}>{e}</button>{/each}</div>
          {/if}
          <div class="fluo-options emoji">
            {#each matchingEmoji as e}
              <button onclick={() => { prefs.recent = [e, ...prefs.recent.filter(x => x !== e)].slice(0,6); insert(e); }}>{e}</button>
            {/each}
          </div>
          {#if !matchingEmoji.length}<p>Смайлики не найдены</p>{/if}
        {/if}
      </section>
    {/if}

    <div class="watch-lobby-sidebar__messages uiv2-scroll-area uiv2-scroll-area--y" use:uiv2CustomScroll={{ axis: 'y' }} inert={!!panel}>
      <div class="uiv2-scroll-area__viewport" data-uiv2-scroll bind:this={chatViewport} onscroll={onScroll} role="log" aria-live="polite">
        {#each visible as msg (msg.id)}
          {#if msg.system}
            <p class="watch-lobby-sidebar__system">{msg.text}</p>
          {:else}
            <div class="watch-lobby-sidebar__line" data-message={msg.id} style:font-size={prefs.size + 'px'}>
              {#if msg.reply && prefs.quotes}
                <button class="quote" disabled={!visibleIds.has(msg.reply.id)} onclick={() => jump(msg.reply?.id)}>
                  ↳ @{msg.reply.login} · {msg.reply.text}
                </button>
              {/if}
              {#if prefs.time}<time class="watch-lobby-sidebar__line-time" datetime={isoTime(msg.ts)}>{timeFormatter.format(msg.ts)}</time>{/if}
              {#if hostId && hostId === msg.peerId}<span class="host" title="Ведущий">{@html iconStar(13, false)}</span>{/if}
              <button class="watch-lobby-sidebar__line-name" style:color={prefs.colors ? NAME_COLORS[msg.color ?? -1] ?? nameColor(msg.login) : undefined}
                onclick={() => showProfile({login: msg.login, avatar: msg.avatar, peerId: msg.peerId})}>{msg.login}</button><span class="watch-lobby-sidebar__line-text">{msg.text}</span>
              {#if chatEnabled}
                <button class="fluo-reply" title="Ответить" aria-label={'Ответить ' + msg.login} onclick={() => { reply = msg; input?.focus(); }}>{@html iconReply(15)}</button>
              {/if}
            </div>
          {/if}
        {:else}
          <p class="watch-lobby-sidebar__empty">{chatEnabled ? 'Здесь пока тихо. Напишите первое сообщение.' : 'Чат в этой комнате выключен.'}</p>
        {/each}
      </div>
      <div class="uiv2-scroll-area__v-track" aria-hidden="true"><div class="uiv2-scroll-area__v-thumb"></div></div>
    </div>
    {#if paused && !panel}
      <button class="fluo-resume" onclick={resume}>{@html iconArrowDown(16)} {unread ? 'Новые сообщения · ' + unread : 'К последним сообщениям'}</button>
    {/if}
    {#if chatEnabled}
      {#if reply}
        <div class="fluo-row replying"><span>Ответ @{reply.login} · {reply.text}</span><button aria-label="Отменить ответ" onclick={() => reply = null}>{@html iconX(16)}</button></div>
      {/if}
      <form class="watch-lobby-sidebar__composer" onsubmit={(e) => { e.preventDefault(); send(); }}>
        <input bind:this={input} class="watch-lobby-sidebar__input" aria-label="Сообщение" type="text" maxlength={500} placeholder="Написать в чат…" autocomplete="off" bind:value={draft} onkeydown={onComposerKey}/>
        <button type="button" aria-label="Смайлики" aria-expanded={panel === 'emoji'} onclick={() => open('emoji')}>{@html iconSmile(19)}</button>
        <button type="button" aria-label="Настройки чата" aria-expanded={panel === 'settings'} onclick={() => open('settings')}>{@html iconSettings(18)}</button>
        <button type="submit" class="watch-lobby-sidebar__send" disabled={!canSend} aria-label="Отправить">{@html iconArrowUp(16)}</button>
      </form>
    {/if}
  </section>
  </div>
</aside>

<UiV2PopupMenu
  open={menuOpen}
  x={menuX}
  y={menuY}
  placement="point"
  title={menuLogin || 'Участник'}
  items={menuItems}
  onClose={() => { menuOpen = false; menuPeerId = null; }}
  onSelect={onMenuSelect}
/>
