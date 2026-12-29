import type { LobbyParticipant, LobbyActivityEntry, LobbyChatMessage, LobbyChatReaction, LobbyRole, ProposalData, VoteState } from './_types';
import { chatGifUrl, type TimelineMessage } from './components/fluo-chat/chat-model';

const LOG_MAX = 5;
const LOG_TTL = 10000;
/** Предел Date в JS: за ним toISOString() бросает RangeError. */
const MAX_DATE_MS = 8.64e15;

function normalizeReactions(raw: unknown): LobbyChatReaction[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = new Map<string, LobbyChatReaction>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const emoji = typeof r.emoji === 'string' ? r.emoji.trim().slice(0, 16) : '';
    const peerIds = Array.isArray(r.peerIds) ? r.peerIds.filter((x): x is string => typeof x === 'string') : [];
    const count = typeof r.count === 'number' && Number.isFinite(r.count) ? r.count : peerIds.length;
    if (emoji && count > 0) out.set(emoji, { emoji, count, peerIds });
  }
  return out.size ? [...out.values()] : undefined;
}

/** Сообщения приходят от других участников комнаты — не доверяем типам. */
function normalizeChatMessage(m: unknown): LobbyChatMessage | null {
  if (!m || typeof m !== 'object') return null;
  const r = m as Record<string, unknown>;
  const id = typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id) : '';
  const text = typeof r.text === 'string' ? r.text.slice(0, 500) : '';
  const gifUrl = chatGifUrl(r.gifUrl);
  if (!id || r.deleted === true || (!text && !gifUrl)) return null;
  const ts = Number(r.ts);
  const reply = r.reply as Record<string, unknown> | undefined;
  const profileId = typeof r.profileId === 'number' && Number.isFinite(r.profileId) && r.profileId > 0 ? r.profileId : null;
  const role: LobbyRole | undefined =
    r.role === 'host' || r.role === 'mod' || r.role === 'member' ? r.role : undefined;
  return {
    id,
    text: text || (gifUrl ? 'GIF' : ''),
    gifUrl,
    color: typeof r.color === 'number' && Number.isInteger(r.color) ? r.color : undefined,
    reply: reply && typeof reply.id === 'string' && typeof reply.login === 'string' && typeof reply.text === 'string'
      ? { id: reply.id, login: reply.login.slice(0, 64), text: reply.text.slice(0, 100) } : undefined,
    login: typeof r.login === 'string' && r.login ? r.login : 'Участник',
    avatar: typeof r.avatar === 'string' ? r.avatar : null,
    profileId,
    ts: Number.isFinite(ts) && Math.abs(ts) <= MAX_DATE_MS ? ts : Date.now(),
    peerId: typeof r.peerId === 'string' ? r.peerId : null,
    role,
    reactions: normalizeReactions(r.reactions),
    self: r.self === true,
    system: r.system === true,
    systemKind: typeof r.systemKind === 'string' ? (r.systemKind as LobbyChatMessage['systemKind']) : undefined,
  };
}

export class LobbyState {
  participants = $state<LobbyParticipant[]>([]);
  activityLog  = $state<LobbyActivityEntry[]>([]);
  chatMessages = $state<TimelineMessage[]>([]);
  roomCode     = $state('');
  roomName     = $state('');
  visibility   = $state<'public' | 'private' | 'closed'>('public');
  hostPeerId   = $state<string | null>(null);
  moderatorPeerIds = $state<string[]>([]);
  mutedPeerIds = $state<Record<string, number>>({});
  myPeerId     = $state<string | null>(null);
  chatEnabled  = $state(true);
  controlMode  = $state<'host' | 'everyone'>('everyone');
  animeSelectMode = $state<'host' | 'everyone' | 'vote'>('everyone');
  voteState    = $state<VoteState>('hidden');
  voteProposal = $state<ProposalData | null>(null);
  waitingTitle = $state('');
  resultText   = $state('');
  resultType   = $state<'accepted' | 'rejected'>('accepted');
  chatError    = $state<string | null>(null);

  private resultTimer: ReturnType<typeof setTimeout> | null = null;
  private chatErrorTimer: ReturnType<typeof setTimeout> | null = null;
  private logTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private logIdCounter = 0;

  showChatError(text: string) {
    this.chatError = text;
    if (this.chatErrorTimer) clearTimeout(this.chatErrorTimer);
    this.chatErrorTimer = setTimeout(() => { this.chatError = null; }, 3200);
  }

  showResult(text: string, type: 'accepted' | 'rejected') {
    this.voteState  = 'result';
    this.resultText = text;
    this.resultType = type;
    if (this.resultTimer) clearTimeout(this.resultTimer);
    this.resultTimer = setTimeout(() => { this.voteState = 'hidden'; }, 3000);
  }

  handleVote(proposalId: string, accept: boolean) {
    (window as any).electron?.sendLobbyVote?.(proposalId, accept);
    if (!window.electron?.sendLobbyVote) {
      window.dispatchEvent(new CustomEvent('lobby:voteFromPlayer', { detail: { proposalId, accept } }));
    }
    if (!accept) this.voteState = 'hidden';
  }

  addLogEntry(entry: LobbyActivityEntry) {
    const id = ++this.logIdCounter;
    this.activityLog = [...this.activityLog, { ...entry, _id: id } as any];
    if (this.activityLog.length > LOG_MAX) this.activityLog = this.activityLog.slice(-LOG_MAX);
    const t = setTimeout(() => {
      this.activityLog = this.activityLog.filter((x: any) => x._id !== id);
      this.logTimers.delete(id);
    }, LOG_TTL);
    this.logTimers.set(id, t);
  }

  addChat(raw: LobbyChatMessage) {
    const msg = normalizeChatMessage(raw);
    if (!msg) return;
    if (this.chatMessages.some((m) => m.id === msg.id)) return;
    this.chatMessages = [...this.chatMessages, msg].slice(-250);
  }

  deleteChat(messageId: string) {
    if (!messageId) return;
    this.chatMessages = this.chatMessages.filter((m) => m.id !== messageId)
      .map(m => m.reply?.id === messageId ? { ...m, reply: undefined } : m);
  }

  setChatReactions(messageId: string, reactions: unknown) {
    const norm = normalizeReactions(reactions);
    this.chatMessages = this.chatMessages.map((m) =>
      m.id === messageId ? { ...m, reactions: norm } : m,
    );
  }

  setPeerBuffering(peerId: string, buffering: boolean) {
    if (!peerId) return;
    this.participants = this.participants.map((p) =>
      p.peerId === peerId ? { ...p, buffering } : p,
    );
  }

  setChatHistory(messages: LobbyChatMessage[]) {
    if (!Array.isArray(messages)) return;
    const byId = new Map<string, TimelineMessage>();
    // Reconnect replaces the timeline: deleted messages must not survive offline.

    for (const raw of messages) {
      const m = normalizeChatMessage(raw);
      if (m) byId.set(m.id, { ...m, replay: true });
    }
    this.chatMessages = [...byId.values()]
      .sort((a, b) => a.ts - b.ts)
      .slice(-250);
  }

  resetRoom() {
    this.destroy();
    this.activityLog = [];
    this.participants = [];
    this.chatMessages = [];
    this.roomCode = '';
    this.roomName = '';
    this.visibility = 'public';
    this.hostPeerId = null;
    this.moderatorPeerIds = [];
    this.mutedPeerIds = {};
    this.myPeerId = null;
    this.chatEnabled = true;
    this.controlMode = 'everyone';
    this.animeSelectMode = 'everyone';
    this.voteState = 'hidden';
    this.voteProposal = null;
    this.chatError = null;
  }

  destroy() {
    if (this.resultTimer) clearTimeout(this.resultTimer);
    if (this.chatErrorTimer) clearTimeout(this.chatErrorTimer);
    this.logTimers.forEach(t => clearTimeout(t));
    this.logTimers.clear();
    this.resultTimer = null;
    this.chatErrorTimer = null;
  }
}
