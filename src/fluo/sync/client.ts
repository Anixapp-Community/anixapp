/** Fluo: сервер владеет часами и версиями, Watch — пользовательскими командами. */
import { getFluoHttpBase } from '../endpoints';
import { getFluoPlayer } from '../player';
import {
  fluoContent, isUsableFluoContent, isFluoAnimeVoteEnabled, isFluoTitleChange,
  fluoPlaybackControlMode, fluoAnimeSelectModeOf,
  type FluoClockState, type FluoContent, type FluoCreateRoomOptions, type FluoCommandAction,
  type FluoParticipant, type FluoPlayback, type FluoRoomPublic, type FluoRoomSettings,
} from '../types';
import { logFluoAction } from '../action-log';
import {
  createFluoRoomWithOptions, joinFluoRoomWithPassword, getFluoPeerSecret, forgetFluoPeerSecret,
} from '../rooms-api';
import { createFluoClockOffset, type FluoClockSample } from './clock-offset';
import { fluoTargetTime } from './correction';
import { openFluoSocket } from './socket';
import { rememberSession, readSession } from './session';
import { createFluoHistory } from './chat-history';

export { FluoJoinError } from '../rooms-api';
export type FluoProfilePayload = {
  profileId?: number;
  login?: string;
  avatar?: string | null;
  deviceId?: string | null;
};

export type FluoPresence = {
  inPlayer: boolean;
  currentTime?: number;
  ready?: boolean;
  buffering?: boolean;
  mediaVersion?: number;
};

type Packet = Record<string, unknown>;
type SourceReport = { state: string; ms?: number; mediaVersion?: number };
const defaults: FluoRoomSettings = { controlMode: 'everyone', animeSelectMode: 'everyone', chatEnabled: true };
const serverClockOffset = createFluoClockOffset();
const history = createFluoHistory();
let socket: ReturnType<typeof openFluoSocket> | null = null;
/** Сохранённое место после F5 ещё не означает подтверждённое участие в комнате. */
let restoring = false;
let roomId: string | null = null;
let roomCode: string | null = null;
let roomName = '';
let visibility: 'public' | 'private' | 'closed' = 'public';
let myPeerId: string | null = null;
let hostPeerId: string | null = null;
let participants: FluoParticipant[] = [];
let roomSettings = { ...defaults };
let lastPartySignature = '';
let clock: FluoClockState | null = null;
let stateVersion: number | undefined;
let mediaVersion: number | undefined;
let barrier: { reason: string; joinerPeerId: string | null } | null = null;
let joinGraceUntil = 0;
let localControlUntil = 0;
let commandId = 0;
let lastPresence: FluoPresence | null = null;
let lastSourceReport: SourceReport | null = null;
let pendingChat: Packet[] = [];

function emit(type: string, detail?: unknown): void {
  window.dispatchEvent(new CustomEvent(type, { detail }));
}

export function getFluoRoomInfo() { return { roomName, visibility }; }
export function isFluoRestoring() { return restoring; }
export function getFluoRoomId() { return restoring ? null : roomId; }
export function getFluoRoomCode() { return restoring ? null : roomCode; }
export function getFluoParticipants() { return participants.slice(); }
export function getFluoMyPeerId() { return restoring ? null : myPeerId; }
export function getFluoHostPeerId() { return hostPeerId; }
export function getFluoMediaVersion() { return mediaVersion; }
export function getFluoRoomSettings() { return { ...roomSettings }; }
export function isFluoChatEnabled() { return roomSettings.chatEnabled; }
export function isFluoBarrier() { return !!barrier; }
export function isFluoConnected() { return socket?.connected() ?? false; }
export function getFluoChatHistory(): Packet[] { return history.snapshot(); }
export function getFluoClock(): FluoClockState | null {
  return clock ? { ...clock, content: clock.content ? { ...clock.content } : null } : null;
}

function emitParticipants(latencyOnly = false): void {
  const sig = JSON.stringify([hostPeerId, participants]);
  if (sig === lastPartySignature) return;
  lastPartySignature = sig;
  const detail = { participants: getFluoParticipants(), hostPeerId };
  emit('fluo:participants', detail);
  emit('lobby:participantsChanged', { ...detail, latencyOnly });
  emit('lobby:viewerState', {
    watchingPeerIds: participants.filter(p => p.online !== false && p.inPlayer && p.peerId).map(p => p.peerId),
  });
}

function emitSession(joined = false): void {
  const session = {
    joined,
    inLobby: !!roomId, roomId, roomCode, roomName, visibility, hasMedia: !!clock?.content,
    participants: getFluoParticipants(), hostPeerId, myPeerId, settings: getFluoRoomSettings(),
    stateVersion, mediaVersion,
  };
  emit('fluo:session', session);
  emit('lobby:session', session);
}

function applyRoomSettings(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const settings = raw as Partial<FluoRoomSettings>;
  roomSettings = {
    controlMode: fluoPlaybackControlMode(settings),
    animeSelectMode: fluoAnimeSelectModeOf(settings),
    chatEnabled: settings.chatEnabled !== false,
  };
}

function iAmHost(): boolean {
  return !!myPeerId && hostPeerId === myPeerId;
}

export function canLocalFluoCommand(action: FluoCommandAction, playback?: { releaseId?: string } | null): boolean {
  if (!roomId) return false;
  if (action === 'changeEpisode' && isFluoTitleChange(clock?.content, playback)) {
    if (isFluoAnimeVoteEnabled(roomSettings, participants.length)) return false;
    return fluoAnimeSelectModeOf(roomSettings) !== 'host' || iAmHost();
  }
  return fluoPlaybackControlMode(roomSettings) !== 'host' || iAmHost();
}

export function fluoServerNow(): number {
  return Date.now() + serverClockOffset.offsetMs();
}

export function computeFluoPosition(c: FluoClockState, now = fluoServerNow()): number {
  return fluoTargetTime({ currentTime: c.mediaOrigin, sampledAt: c.t0, rate: c.rate, paused: c.paused }, now);
}

/** Делимся позицией на локальной временной шкале. Второе окно не прибавляет RTT повторно. */
function playbackSample(action: FluoCommandAction | null = null, fromPeerId: string | null = null) {
  if (!roomId || !clock?.content) return null;
  const sampledAt = Date.now();
  return {
    ...clock.content, roomId, roomCode, action, fromPeerId, stateVersion, mediaVersion,
    paused: clock.paused || !!barrier, seq: clock.seq, rate: clock.rate, sampledAt,
    currentTime: barrier ? clock.mediaOrigin : computeFluoPosition(clock, sampledAt + serverClockOffset.offsetMs()),
  };
}

export function getLastFluoPlayback(): FluoPlayback | null { return playbackSample(); }

export function getFluoBarrierPayload(): Packet | null {
  return barrier ? {
    ...barrier, roomId, mediaVersion, stateVersion, seq: clock?.seq,
    playback: playbackSample('changeEpisode', barrier.joinerPeerId),
  } : null;
}

/** Команда маршрутизируется в Watch один раз через App. Для обычных снимков —
 * ровно один контроллер дрейфа: ядро Web ИЛИ отдельное окно Electron. */
function applyClockToPlayer(needsIpc: boolean, action: FluoCommandAction | null = null, fromPeerId: string | null = null, forceSeek = false) {
  const playback = playbackSample(action, fromPeerId);
  if (!playback) return;
  if (needsIpc) {
    // Только текущая доставка: следующие снимки и повторное открытие плеера используют обычные пороги.
    const rollback = forceSeek ? { forceSeek: true } : {};
    emit('lobby:remotePlayback', {
      playback: { ...playback, ...rollback }, action, fromPeerId, mediaVersion, stateVersion, seq: playback.seq, ...rollback,
    });
    return;
  }
  if (barrier || Date.now() < localControlUntil) return;
  const player = getFluoPlayer();
  if (player.hasVideo()) {
    player.applyClockSnapshot({ content: clock?.content, paused: playback.paused, currentTime: playback.currentTime });
  } else {
    window.electron?.sendLobbySyncStateToPlayer?.({ ...playback, position: playback.currentTime });
  }
}

export function catchUpFluoPlayback(force = true): void {
  if (Date.now() >= localControlUntil && isFluoConnected()) applyClockToPlayer(force);
}

function onSample(sample: FluoClockSample): void {
  const prev = serverClockOffset.offsetMs();
  // Не удерживаем старые измерения после скачка системных часов (сон/возобновление).
  if (Math.abs(sample.offsetMs - prev) > 2000 + sample.rttMs) serverClockOffset.reset();
  const next = serverClockOffset.add(sample);
  if (Math.abs(next - prev) >= 400 && !clock?.paused) applyClockToPlayer(false);
}

function version(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function validClock(value: unknown): value is FluoClockState {
  if (!value || typeof value !== 'object') return false;
  const c = value as FluoClockState;
  return version(c.seq) && typeof c.paused === 'boolean' && Number.isFinite(c.t0)
    && Number.isFinite(c.mediaOrigin) && c.mediaOrigin >= 0 && Number.isFinite(c.rate) && c.rate > 0
    && (c.content === null || isUsableFluoContent(c.content));
}

function isCommand(action: unknown): action is FluoCommandAction {
  return action === 'play' || action === 'pause' || action === 'seek' || action === 'changeEpisode';
}

/** Только сервер двигает seq. Не создаём оптимистичных ревизий, из-за которых
 * пропускались чужие команды или через reconnect переигрывалась старая перемотка. */
function receiveClock(msg: Packet): void {
  const joining = msg.type === 'joined';
  const ack = msg.type === 'command_ack';
  const own = ack || (myPeerId && msg.fromPeerId === myPeerId);
  if (own && version(msg.commandId) && msg.commandId < commandId && msg.mediaVersion === mediaVersion) return;
  if (ack && msg.commandId !== commandId) return;
  const next = validClock(msg.clock) ? msg.clock : null;
  if (msg.clock != null && !next) return;
  if (!joining && next && clock && next.seq < clock.seq) return;
  if (version(msg.stateVersion)) stateVersion = msg.stateVersion;
  const changedMedia = version(msg.mediaVersion) && mediaVersion !== msg.mediaVersion;
  const advanced = next && (!clock || next.seq > clock.seq);
  const missedTransition = joining && !!clock && !!advanced;
  const previousBarrier = !!barrier;
  const waiting = msg.type === 'barrier_start' || (msg.type !== 'barrier_end' && (msg.barrier ?? previousBarrier) === true);
  if (changedMedia) {
    if (lastPresence) lastPresence = { inPlayer: lastPresence.inPlayer };
    lastSourceReport = null;
  }
  if (version(msg.mediaVersion)) mediaVersion = msg.mediaVersion;
  if (next || msg.clock === null || joining) clock = next;
  if (waiting && (!previousBarrier || changedMedia || joining)) {
    const initiator = msg.initiatorPeerId ?? msg.fromPeerId;
    barrier = {
      reason: typeof msg.reason === 'string' ? msg.reason : 'episode',
      joinerPeerId: typeof initiator === 'string' ? initiator : null,
    };
  } else if (!waiting) barrier = null;

  const rejected = ack && msg.ok === false;
  const transition = joining || changedMedia || advanced || previousBarrier !== waiting || rejected;
  if (transition || ack) localControlUntil = 0;
  if (joining) {
    restoring = false;
    commandId = 0;
    if (typeof msg.serverTime === 'number') serverClockOffset.reset(msg.serverTime - Date.now());
    if (typeof msg.code === 'string') roomCode = msg.code;
    if (Array.isArray(msg.participants)) participants = msg.participants as FluoParticipant[];
    hostPeerId = typeof msg.hostPeerId === 'string' ? msg.hostPeerId : null;
    roomName = typeof msg.name === 'string' ? msg.name : '';
    visibility = msg.visibility === 'private' || msg.visibility === 'closed' ? msg.visibility : 'public';
    applyRoomSettings(msg.settings);
    armFluoJoinGrace();
    history.reset(msg.chatHistory, myPeerId);
    emitParticipants();
    emitSession(true);
    emit('lobby:chatHistory', { messages: getFluoChatHistory() });
    if (msg.activeProposal && typeof msg.activeProposal === 'object') {
      const p = msg.activeProposal as Packet;
      if (p.proposerPeerId === myPeerId) emit('lobby:proposalSentLocal', { newPlayback: p.playback ?? null });
      else emitProposal(p);
    }
  }
  if (!joining) {
    if (Array.isArray(msg.participants)) {
      participants = msg.participants as FluoParticipant[];
      emitParticipants(true);
    }
    const oldHost = hostPeerId;
    const previousSettings = roomSettings;
    if (msg.hostPeerId === null || typeof msg.hostPeerId === 'string') hostPeerId = msg.hostPeerId;
    if (msg.settings) applyRoomSettings(msg.settings);
    if (oldHost !== hostPeerId || previousSettings.controlMode !== roomSettings.controlMode
        || previousSettings.animeSelectMode !== roomSettings.animeSelectMode || previousSettings.chatEnabled !== roomSettings.chatEnabled) {
      emitParticipants();
      emitSession();
    }
  }
  if (previousBarrier && !waiting) {
    emit('lobby:syncResume');
    emit('lobby:playerWaitingOverlay', null);
  }
  if (transition) {
    const action = isCommand(msg.action) ? msg.action : !joining && changedMedia ? 'changeEpisode' : null;
    const from = typeof msg.fromPeerId === 'string' ? msg.fromPeerId : null;
    // While playing, our own seek must not jump again by one RTT. On pause another
    // peer may have moved the playhead during debounce, so use the accepted frame.
    const echo = action === 'seek' && from !== null && from === myPeerId;
    const exact = rejected || missedTransition || (echo && next?.paused === true);
    applyClockToPlayer(true, echo || rejected ? null : action, from, exact);
    logFluoAction({ origin: 'server', action: `clock.${action ?? msg.type}`, via: 'ws',
      detail: { seq: clock?.seq, paused: clock?.paused, stateVersion, mediaVersion } });
    if (waiting) {
      const detail = getFluoBarrierPayload();
      emit('lobby:syncPause', detail);
      emit('lobby:barrierSync', detail);
    }
  } else if (msg.type === 'snapshot') applyClockToPlayer(false);
  if (rejected) emit('fluo:commandRejected', { commandId: msg.commandId, reason: msg.reason });
  if (!joining) return;
  if (lastSourceReport) reportFluoSource(lastSourceReport);
  if (lastPresence) sendFluoPresence(lastPresence);
  const queue = pendingChat.splice(0);
  if (roomSettings.chatEnabled) for (const chat of queue) socket?.send(chat);
  emit('lobby:wsJoined');
  emit('fluo:joined', { clock: getFluoClock(), roomId, stateVersion, mediaVersion, barrier: !!barrier });
}

function emitProposal(msg: Packet) {
  if (!msg.proposalId) return;
  emit('lobby:proposalNew', {
    proposalId: msg.proposalId, proposerPeerId: msg.proposerPeerId ?? null,
    proposerLogin: msg.proposerLogin ?? 'Участник', playback: msg.playback ?? null,
    expiresAt: typeof msg.expiresAt === 'number' ? msg.expiresAt : undefined,
  });
}

function handleMessage(msg: Packet): void {
  const type = msg.type;
  if (type === 'kicked') {
    emit('lobby:kicked', { reason: String(msg.reason ?? 'host') });
    leaveFluoLocal(true);
    return;
  }
  if (msg.stateVersion != null && (!version(msg.stateVersion) || msg.stateVersion < (stateVersion ?? 0))) return;
  if (msg.mediaVersion != null && (!version(msg.mediaVersion) || msg.mediaVersion < (mediaVersion ?? 0))) return;
  switch (type) {
    case 'joined': case 'command_ack': case 'snapshot': case 'clock': case 'barrier_start': case 'barrier_end':
      receiveClock(msg);
      return;
  }
  if (version(msg.stateVersion)) stateVersion = msg.stateVersion;
  switch (type) {
    case 'latency': {
      if (!Array.isArray(msg.participants)) return;
      const reports = new Map((msg.participants as FluoParticipant[]).filter(p => p?.peerId).map(p => [p.peerId, p]));
      participants = participants.map(p => {
        const report = reports.get(p.peerId);
        if (!report) return p;
        const { rttMs, sourceState, sourceLoadMs, reconnecting, online, inPlayer, ready, buffering, typing, currentTime, lagSeconds } = report;
        return { ...p, rttMs, sourceState, sourceLoadMs, reconnecting, online, inPlayer, ready, buffering, typing, currentTime, lagSeconds };
      });
      emitParticipants(true);
      return;
    }
    case 'participant_joined': case 'participant_left': case 'host_changed': case 'moderator_changed': case 'chat_muted':
      if (Array.isArray(msg.participants)) participants = msg.participants as FluoParticipant[];
      if (msg.hostPeerId !== undefined) hostPeerId = msg.hostPeerId == null ? null : String(msg.hostPeerId);
      emitParticipants();
      emitSession();
      if (type === 'host_changed') emit('lobby:hostChanged', { hostPeerId });
      if (type === 'participant_left' && msg.kickedPeerId) {
        emit('lobby:participantKicked', { peerId: String(msg.kickedPeerId), login: msg.kickedLogin ?? null });
      }
      return;
    case 'chat': {
      const message = history.append(msg, myPeerId);
      if (message) emit('lobby:chat', message);
      return;
    }
    case 'chat_deleted':
      if (typeof msg.messageId !== 'string') return;
      history.delete(msg.messageId);
      emit('lobby:chatDeleted', { messageId: msg.messageId });
      return;
    case 'chat_reaction': {
      if (typeof msg.messageId !== 'string') return;
      const reactions = Array.isArray(msg.reactions) ? msg.reactions : [];
      history.react(msg.messageId, reactions);
      emit('lobby:chatReaction', { messageId: msg.messageId, reactions });
      return;
    }
    case 'chat_error':
      emit('lobby:chatError', { code: msg.code, message: String(msg.message ?? 'Не удалось отправить сообщение'), until: msg.until });
      return;
    case 'room_settings':
      applyRoomSettings(msg.settings);
      emitSession();
      return;
    case 'peer_buffering':
      emit('lobby:peerBuffering', { peerId: msg.peerId, buffering: msg.buffering === true });
      return;
    case 'proposal_new': emitProposal(msg); return;
    case 'proposal_created': emit('lobby:proposalCreated', { proposalId: msg.proposalId }); return;
    case 'proposal_accepted': emit('lobby:proposalAccepted', { proposalId: msg.proposalId, playback: msg.playback ?? null }); return;
    case 'proposal_rejected': emit('lobby:proposalRejected', { proposalId: msg.proposalId, reason: msg.reason ?? 'unknown' }); return;
    case 'proposal_vote_update':
      emit('lobby:proposalVoteUpdate', {
        proposalId: msg.proposalId, acceptedCount: msg.acceptedCount ?? 0, totalVoters: msg.totalVoters ?? 0,
      });
  }
}

export async function createFluoRoom(
  profile: FluoProfilePayload,
  seed?: Partial<FluoContent> & { currentTime?: number; paused?: boolean } | null,
  options: FluoCreateRoomOptions = {},
) {
  return createFluoRoomWithOptions(profile, options, seed);
}

export async function joinFluoRoom(code: string, profile: FluoProfilePayload, password?: string | null): Promise<FluoRoomPublic> {
  return joinFluoRoomWithPassword(code, profile, password);
}

export async function leaveFluoRoomHttp(id: string, deviceId: string | null, peerIdValue?: string | null): Promise<boolean> {
  if (!id) return false;
  const own = getFluoPeerSecret(id, peerIdValue);
  const peerId = own?.peerId ?? peerIdValue ?? null;
  if (!deviceId && !peerId) return false;
  // Очищаем до первого await: F5 во время HTTP leave не должен занять место снова.
  if (id === roomId && (!peerId || peerId === myPeerId)) rememberSession(null);
  if (own) forgetFluoPeerSecret(id);
  try {
    const res = await fetch(`${getFluoHttpBase()}/room/${encodeURIComponent(id)}/leave`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: deviceId || undefined, peerId: peerId || undefined, peerSecret: own?.secret }),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { left?: boolean } | null;
    return data?.left !== false;
  } catch { return false; }
}

export function setFluoRoom(id: string | null, options?: {
  myPeerId?: string;
  participants?: FluoParticipant[];
  roomCode?: string;
  clock?: FluoClockState | null;
  hostPeerId?: string | null;
  isCreator?: boolean;
  settings?: FluoRoomSettings | null;
  stateVersion?: number;
  mediaVersion?: number;
  serverTime?: number;
  barrier?: boolean;
  restoring?: boolean;
}): void {
  // При явном переходе REST вход в новую комнату уже успешен. Забираем секрет старой
  // синхронно до detach; ответ на leave не должен блокировать вход или очистить новое место.
  if (roomId && id && roomId !== id && getFluoPeerSecret(roomId, myPeerId)) {
    void leaveFluoRoomHttp(roomId, null, myPeerId);
  }
  leaveFluoLocal(!id || (!!roomId && roomId !== id), id);
  if (!id) return;
  restoring = options?.restoring === true;
  const identity = getFluoPeerSecret(id, options?.myPeerId);
  roomId = id;
  roomCode = options?.roomCode ?? null;
  myPeerId = options?.myPeerId ?? identity?.peerId ?? null;
  hostPeerId = options?.hostPeerId ?? (options?.isCreator ? myPeerId : null);
  participants = options?.participants?.slice() ?? [];
  clock = options?.clock ?? null;
  stateVersion = options?.stateVersion;
  mediaVersion = options?.mediaVersion;
  barrier = options?.barrier ? { reason: 'episode', joinerPeerId: null } : null;
  if (typeof options?.serverTime === 'number') serverClockOffset.reset(options.serverTime - Date.now());
  applyRoomSettings(options?.settings);
  if (myPeerId) rememberSession({ roomId, roomCode, peerId: myPeerId });
  socket = openFluoSocket({ roomId, peerId: myPeerId ?? undefined, peerSecret: identity?.secret }, {
    onSample,
    onMessage: handleMessage,
    onDisconnected: () => {
      localControlUntil = 0;
      resetRate();
      participants = participants.map(p => ({ ...p, rttMs: undefined, sourceState: undefined,
        sourceLoadMs: undefined, reconnecting: true, online: false, typing: false }));
      emitParticipants(true);
    },
    onTerminal: code => {
      logFluoAction({ origin: 'server', action: 'ws.closed', detail: { code } });
      leaveFluoLocal(true);
    },
  });
  if (!restoring) {
    emitParticipants();
    emitSession();
    logFluoAction({ origin: 'local', action: 'room.join' });
  }
}

/** Вызвать после настройки endpoint и регистрации App listeners, только в окне владельца WS. */
export function restoreFluoSession(): boolean {
  if (roomId) return false;
  const saved = readSession();
  if (!saved) return false;
  setFluoRoom(saved.roomId, { myPeerId: saved.peerId, roomCode: saved.roomCode ?? undefined, restoring: true });
  return true;
}

function resetRate() {
  const player = getFluoPlayer();
  if (player.hasVideo() && player.getState().playbackRate !== 1) player.setRate(1, { origin: 'sync' });
}

function leaveFluoLocal(emitLeft: boolean, nextRoomId: string | null = null): void {
  socket?.close();
  socket = null;
  const previous = roomId;
  if (previous) {
    resetRate();
    if (previous !== nextRoomId) forgetFluoPeerSecret(previous);
  }
  rememberSession(null);
  history.reset();
  serverClockOffset.reset();
  restoring = false;
  roomId = roomCode = myPeerId = hostPeerId = null;
  roomName = lastPartySignature = '';
  visibility = 'public';
  participants = [];
  clock = null;
  roomSettings = { ...defaults };
  stateVersion = mediaVersion = undefined;
  barrier = null;
  pendingChat = [];
  lastPresence = lastSourceReport = null;
  localControlUntil = joinGraceUntil = commandId = 0;
  if (emitLeft) {
    if (previous) {
      emit('lobby:left');
      emit('fluo:left');
    }
    emitSession();
  }
}

export function leaveFluo(): void {
  leaveFluoLocal(true);
  logFluoAction({ origin: 'local', action: 'room.leave' });
}

export function sendFluoChat(payload: { text: string; login?: string; avatar?: string | null; replyTo?: string; color?: number; gifUrl?: string }): void {
  if (!roomId || !roomSettings.chatEnabled) return;
  const text = String(payload.text ?? '').trim().slice(0, 500);
  const gifUrl = typeof payload.gifUrl === 'string' && payload.gifUrl.startsWith('https://') ? payload.gifUrl : undefined;
  if (!text && !gifUrl) return;
  const cmd = { type: 'chat', text: text || 'GIF', replyTo: payload.replyTo, color: payload.color, gifUrl };
  if (isFluoConnected()) socket?.send(cmd);
  else if (pendingChat.length < 20) pendingChat.push(cmd);
  else emit('lobby:chatError', { message: 'Нет связи с комнатой. Повторите отправку после подключения.' });
}

export function sendFluoTyping(typing: boolean): void {
  if (roomSettings.chatEnabled) socket?.send({ type: 'typing', typing: !!typing });
}

export function sendFluoPresence(payload: FluoPresence): void {
  if (!roomId || (payload.mediaVersion !== undefined && payload.mediaVersion !== mediaVersion)) return;
  const { inPlayer, currentTime, buffering, ready } = payload;
  if (!inPlayer) lastSourceReport = null;
  const status = inPlayer ? {
    currentTime: Number.isFinite(currentTime) ? currentTime : lastPresence?.currentTime,
    ready: typeof ready === 'boolean' ? ready : lastPresence?.ready,
    buffering: typeof buffering === 'boolean' ? buffering : lastPresence?.buffering,
  } : {};
  lastPresence = { inPlayer: !!inPlayer, ...status, mediaVersion };
  socket?.send({ type: 'presence', ...lastPresence });
}

export function reportFluoSource(report: SourceReport): void {
  if (!roomId || (report.mediaVersion !== undefined && report.mediaVersion !== mediaVersion)) return;
  lastSourceReport = { state: report.state, ms: report.ms, mediaVersion };
  socket?.send({ type: 'source_status', ...lastSourceReport });
}

export function deleteFluoChatMessage(messageId: string): void {
  if (messageId) socket?.send({ type: 'chat_delete', messageId });
}

export function reactFluoChatMessage(messageId: string, emoji: string): void {
  if (messageId && emoji) socket?.send({ type: 'chat_react', messageId, emoji });
}

export function setFluoModerator(targetPeerId: string, enabled: boolean): void {
  if (targetPeerId && iAmHost()) socket?.send({ type: 'set_moderator', targetPeerId, enabled });
}

export function muteFluoParticipant(targetPeerId: string, durationMs: number): void {
  if (targetPeerId) socket?.send({ type: 'mute_chat', targetPeerId, durationMs });
}

export function updateFluoRoomSettings(settings: Partial<FluoRoomSettings>): void {
  if (iAmHost()) socket?.send({ type: 'update_settings', settings });
}

export function kickFluoParticipant(targetPeerId: string): void {
  if (targetPeerId && iAmHost()) socket?.send({ type: 'kick', targetPeerId });
}

export function transferFluoHost(targetPeerId: string): void {
  if (targetPeerId && iAmHost()) socket?.send({ type: 'transfer_host', targetPeerId });
}

export function proposeFluoAnimeChange(content: Partial<FluoContent>): void {
  socket?.send({ type: 'propose_change', payload: fluoContent(content), mediaVersion });
}

export function voteFluoProposal(proposalId: string, accept: boolean): void {
  socket?.send({ type: 'vote_change', proposalId, accept });
}

export function sendFluoSyncReady(currentTime?: number, loadedVersion = mediaVersion): void {
  if (loadedVersion !== mediaVersion) return;
  socket?.send({ type: 'sync_ready', seq: clock?.seq, mediaVersion,
    currentTime: Number.isFinite(currentTime) ? currentTime : undefined });
}

export function notifyFluoLocalBuffering(buffering: boolean, loadedVersion = mediaVersion): void {
  if (loadedVersion !== mediaVersion) return;
  socket?.send({ type: 'buffering', buffering: !!buffering, mediaVersion });
  emit('fluo:localBuffering', { buffering });
}

export function armFluoJoinGrace(ms = 8000): void {
  joinGraceUntil = Math.max(joinGraceUntil, Date.now() + Math.max(0, ms));
}

export function markFluoLocalControl(ms = 2200): void {
  localControlUntil = Date.now() + ms;
}

export function pushFluoCommand(
  action: FluoCommandAction,
  playback: FluoContent & Partial<FluoPlayback>,
): void {
  if (!roomId || !isCommand(action)) return;
  if (!isFluoConnected()) {
    emit('fluo:commandRejected', { reason: 'disconnected' });
    return;
  }
  if ((playback.roomId && playback.roomId !== roomId)
      || (playback.mediaVersion !== undefined && playback.mediaVersion !== mediaVersion)) {
    emit('fluo:commandRejected', { reason: 'stale_media' });
    return;
  }
  const content = fluoContent(playback);
  if (!isUsableFluoContent(content)) return;
  if (action === 'changeEpisode' && isFluoTitleChange(clock?.content, playback)
      && isFluoAnimeVoteEnabled(roomSettings, participants.length)) {
    proposeFluoAnimeChange(content);
    return;
  }
  if (!canLocalFluoCommand(action, content)) {
    emit('fluo:commandRejected', { reason: 'forbidden' });
    return;
  }
  if (action !== 'changeEpisode' && clock?.content
      && (clock.content.releaseId !== content.releaseId || clock.content.ep !== content.ep)) return;
  const currentTime = playback.currentTime ?? getFluoPlayer().getProgress();
  if (!Number.isFinite(currentTime) || currentTime < 0) return;
  // Автозапуск старого видео при join — не команда зрителя. Явный seek на 0 допустим.
  if ((action === 'play' || action === 'pause') && Date.now() < joinGraceUntil && clock?.content
      && currentTime < 1 && computeFluoPosition(clock) > 4) return;
  const paused = action === 'pause' ? true : action === 'play' ? false : playback.paused ?? clock?.paused ?? true;
  const duration = Number.isFinite(playback.duration) ? playback.duration : undefined;
  markFluoLocalControl();
  commandId++;
  logFluoAction({ origin: 'local', action: `command.${action}`, detail: { t: currentTime, paused, commandId }, via: 'ws' });
  socket?.send({ type: 'command', action, mediaVersion, commandId, payload: { ...content, currentTime, paused, duration } });
}

export function sendFluoPreviewFrame(dataUrl: string, duration?: number): void {
  const raw = String(dataUrl ?? '').trim();
  if (!raw.startsWith('data:image/jpeg') || raw.length < 80 || raw.length > 160_000) return;
  socket?.send({ type: 'preview', dataUrl: raw, mediaVersion,
    duration: typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : undefined });
}
