import type { LobbyChatMessage, LobbyParticipant, LobbyRole } from '../../_types';

// Only a stable identity can join two posts. Two guests may have the same login.
export function continuesGroup(previous: LobbyChatMessage | undefined, message: LobbyChatMessage) {
  if (!previous || previous.system || message.system || message.reply || previous.role !== message.role) return false;
  const elapsed = message.ts - previous.ts;
  if (elapsed < 0 || elapsed > 120_000) return false;
  return message.peerId || previous.peerId
    ? message.peerId === previous.peerId
    : !!message.profileId && message.profileId === previous.profileId;
}

// History can also arrive from the desktop IPC cache, not only the current server.
export function chatGifUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password
      && /(^|\.)(klipy\.com|giphy\.com|tenor\.com|giphy\.media)$/i.test(url.hostname)) return url.href;
  } catch { /* malformed media is not part of the chat */ }
}

export function atChatEnd(view: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>) {
  return view.scrollHeight - view.clientHeight - view.scrollTop <= 12;
}

export type TimelineMessage = LobbyChatMessage & { replay?: true };

/** A bounded timeline rolls over at 250 items. Array length and last index both
 * lose arrivals on rollover; reacting, unblocking or replaying history isn't a post. */
export class ChatReadState {
  private previous: Set<string> | undefined;
  private pending = new Set<string>();

  reset() {
    this.previous = undefined;
    this.pending.clear();
  }

  update(all: TimelineMessage[], visible: TimelineMessage[], myPeerId: string | null, following: boolean) {
    const incoming: TimelineMessage[] = [];
    const unread: string[] = [];
    for (const msg of visible) {
      if (msg.system || msg.deleted || msg.self || (myPeerId && msg.peerId === myPeerId)) continue;
      const fresh = this.previous && !this.previous.has(msg.id) && !msg.replay;
      if (fresh) incoming.push(msg);
      if (!following && (fresh || this.pending.has(msg.id))) unread.push(msg.id);
    }
    this.pending = new Set(unread);
    this.previous = new Set(all.map(m => m.id));
    return { count: unread.length, first: unread[0] ?? null, incoming };
  }
}

export function participantRole(p: LobbyParticipant, host: string | null, moderators: Set<string>): LobbyRole {
  if (host ? p.peerId === host : p.isHost || p.role === 'host') return 'host';
  if (p.isMod || p.role === 'mod' || (p.peerId && moderators.has(p.peerId))) return 'mod';
  return 'member';
}

export function participantStatus(p: LobbyParticipant) {
  const lag = p.lagSeconds;
  const offline = p.online === false || !!p.reconnecting;
  const playback = !offline && p.inPlayer !== false && p.sourceState !== 'error';
  const behind = playback && Number.isFinite(lag) && lag! >= 1;
  const time = playback && Number.isFinite(p.currentTime) && p.currentTime! >= 0 ? Math.floor(p.currentTime!) : null;
  const loading = p.buffering || p.sourceState === 'buffering';
  const label = p.reconnecting ? 'Переподключение…' : offline ? 'Не в сети'
    : p.inPlayer === false ? 'Вне плеера' : p.sourceState === 'error' ? 'Ошибка видео'
    : loading ? 'Буферизация' : p.sourceState === 'loading' ? 'Загрузка видео'
    : p.ready || p.sourceState === 'ready' ? 'Готов' : p.ready === false || p.sourceState === 'idle' ? 'Ожидание' : 'В сети';
  const tone = offline ? 'offline' : p.sourceState === 'error' ? 'error'
    : behind || loading || p.sourceState === 'loading' ? 'waiting' : 'online';
  return {
    label, tone,
    delay: behind ? `Отстаёт на ${Math.round(lag!)} с` : '',
    position: time == null ? '' : `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`,
  };
}

export function composerEnter(event: Pick<KeyboardEvent, 'key' | 'isComposing' | 'keyCode' | 'shiftKey'>, autocomplete: boolean) {
  if (event.isComposing || event.keyCode === 229 || event.shiftKey) return null;
  if (autocomplete && (event.key === 'Enter' || event.key === 'Tab')) return 'pick';
  return event.key === 'Enter' ? 'submit' : null;
}

export function typingLabel(names: string[]) {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} печатает…`;
  if (names.length === 2) return `${names[0]} и ${names[1]} печатают…`;
  return `Печатают: ${names.length}`;
}

/** Server presence expires after 5 s. Refresh during continuous input only. */
export function createTypingSignal(notify: (typing: boolean) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSent = 0;
  function stop() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    notify(false);
  }
  function input(text: string) {
    if (!text.trim()) return stop();
    const now = Date.now();
    if (timer === undefined || now - lastSent >= 2000) {
      notify(true);
      lastSent = now;
    }
    clearTimeout(timer);
    timer = setTimeout(stop, 2800);
  }
  return { input, stop };
}
