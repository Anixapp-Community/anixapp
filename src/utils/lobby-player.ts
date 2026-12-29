import {
  getFluoMediaVersion,
  isFluoRestoring,
  createFluoRoom,
  joinFluoRoom,
  leaveFluoRoomHttp,
  getFluoRoomSettings,
  getFluoRoomInfo,
  FluoJoinError,
  type FluoProfilePayload,
} from '../fluo/sync';
import { isUsableFluoContent, type FluoContent, type FluoCreateRoomOptions, type FluoParticipant } from '../fluo/types';
import {
  getCurrentParticipants,
  getCurrentRoomCode,
  getCurrentRoomId,
  getLastPlayback,
  getLobbyHostPeerId,
  getLobbyMyPeerId,
  leaveLobby,
  pushCommand,
  pushLobbySyncStateToPlayer,
  setLobbyRoom,
  type LobbyPlayback,
} from '../services/lobby-state';
import { get } from 'svelte/store';
import { sameMedia } from '../views/Watch/core/room-playback';
import { isPlayerWindowOpen } from '../stores/modals';
import { openInAppPlayer, isEmbeddedWebPlayer, playerWindowOpener } from './watch-nav';
import { resolveCdnAssetUrl } from './posterUrl';

export { FluoJoinError };
export type { FluoCreateRoomOptions };

export type LobbySession = {
  inLobby: boolean;
  hasMedia: boolean;
  mediaVersion?: number;
  roomId: string | null;
  roomCode: string | null;
  roomName: string;
  visibility: 'public' | 'private' | 'closed';
  participants: FluoParticipant[];
  hostPeerId: string | null;
  myPeerId: string | null;
  settings?: import('../fluo/types').FluoRoomSettings;
};

export function getLobbyProfile(): FluoProfilePayload {
  try {
    const raw = (window as unknown as { __anixProfile?: { id?: number; login?: string; avatar?: string | null } }).__anixProfile;
    if (raw && (raw.id || raw.login)) {
      return {
        profileId: raw.id,
        login: raw.login ?? undefined,
        avatar: raw.avatar ? resolveCdnAssetUrl(raw.avatar) : null,
      };
    }
  } catch {
    // ignore
  }
  return {};
}

const WEB_DEVICE_ID_KEY = 'anixapp.webDeviceId';

function getOrCreateWebDeviceId(): string {
  try {
    const existing = localStorage.getItem(WEB_DEVICE_ID_KEY);
    if (existing) return existing;
    const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(WEB_DEVICE_ID_KEY, id);
    return id;
  } catch {
    return `web-${Date.now()}`;
  }
}

export async function getLobbyDeviceId(): Promise<string | null> {
  const getDeviceId = window.electron?.getDeviceId;
  if (typeof getDeviceId === 'function') {
    try {
      const id = await getDeviceId();
      if (id) return id;
    } catch {
      // fall through
    }
  }
  return getOrCreateWebDeviceId();
}

export function getLobbySession(): LobbySession {
  const roomId = getCurrentRoomId();
  return {
    inLobby: !!roomId,
    hasMedia: !!getLastPlayback(),
    mediaVersion: getFluoMediaVersion(),
    roomId,
    roomCode: getCurrentRoomCode(),
    ...getFluoRoomInfo(),
    participants: getCurrentParticipants(),
    hostPeerId: getLobbyHostPeerId(),
    myPeerId: getLobbyMyPeerId(),
    settings: getFluoRoomSettings(),
  };
}

export function pushLobbySessionToPlayer(joined = false): void {
  if (isFluoRestoring()) return;
  const session = { ...getLobbySession(), joined };
  if (playerWindowOpener() && window.electron?.sendLobbySessionToPlayer) {
    window.electron.sendLobbySessionToPlayer(session);
    pushLobbySyncStateToPlayer();
    return;
  }
  window.dispatchEvent(new CustomEvent('lobby:session', { detail: session }));
}

export async function openLobbyPlayerWindow(opts?: { applyRoomPlayback?: boolean }): Promise<void> {
  const applyRoom = opts?.applyRoomPlayback !== false;
  const pb = getLastPlayback();
  const payload = pb?.releaseId
    ? {
        releaseId: String(pb.releaseId),
        sourceId: String(pb.sourceId ?? ''),
        ep: String(pb.ep ?? '1'),
        title: pb.title || 'Совместный просмотр',
        sourceName: pb.sourceName || '',
        dubberName: pb.dubberName,
        provider: pb.provider, sourceKey: pb.sourceKey, episodeNumber: pb.episodeNumber,
        roomId: pb.roomId, mediaVersion: pb.mediaVersion, stateVersion: pb.stateVersion, seq: pb.seq,
        ...(pb.dubberId ? { dubberId: String(pb.dubberId) } : {}),
        currentTime: typeof pb.currentTime === 'number' ? pb.currentTime : 0,
        paused: pb.paused !== false,
        applyRoomPlayback: applyRoom,
      }
    : {
        releaseId: '',
        sourceId: '',
        ep: '',
        title: 'Совместный просмотр',
        sourceName: '',
        lobbyIdle: true,
      };

  const openWindow = playerWindowOpener();
  if (openWindow) {
    await openWindow(payload);
    isPlayerWindowOpen.set(true);
    pushLobbySessionToPlayer();
    return;
  }
  if (isEmbeddedWebPlayer()) {
    window.dispatchEvent(new CustomEvent('lobby:requestSession'));
    return;
  }
  // The new view requests a single, current snapshot after mounting its listeners.
  await openInAppPlayer(payload);
}

/** The selection modal may live in a different renderer, or the viewer may have
 * closed Watch. Open only the server-accepted selection, never an old local URL. */
let cancelSelection: (() => void) | undefined;
export async function selectLobbyMedia(selection: LobbyPlayback): Promise<void> {
  cancelSelection?.();
  const roomId = getCurrentRoomId();
  if (!roomId) return;
  const last = getLastPlayback();
  if (!last || !sameMedia(last, selection)) {
    const accepted = await new Promise<boolean>((resolve, reject) => {
      const finish = (ok: boolean, message?: string) => {
        window.clearTimeout(timer);
        window.removeEventListener('lobby:remotePlayback', onPlayback);
        window.removeEventListener('fluo:commandRejected', onError);
        window.removeEventListener('lobby:left', cancel);
        cancelSelection = undefined;
        if (message) reject(new Error(message));
        else resolve(ok);
      };
      const cancel = () => finish(false);
      const onError = () => finish(false, 'Не удалось переключить серию. Проверьте подключение и права управления.');
      const onPlayback = (event: Event) => {
        const next = (event as CustomEvent).detail?.playback;
        if (next?.roomId === roomId && sameMedia(selection, next)) finish(true);
      };
      const timer = window.setTimeout(onError, 10000);
      cancelSelection = cancel;
      window.addEventListener('lobby:remotePlayback', onPlayback);
      window.addEventListener('fluo:commandRejected', onError);
      window.addEventListener('lobby:left', cancel);
      pushCommand('changeEpisode', { ...selection, roomId, mediaVersion: getFluoMediaVersion() });
    });
    if (!accepted || roomId !== getCurrentRoomId()) return;
  }
  if (!get(isPlayerWindowOpen) && !isEmbeddedWebPlayer()) await openLobbyPlayerWindow({ applyRoomPlayback: true });
}

export async function createLobbyRoomAndOpenPlayer(
  seed?: Partial<LobbyPlayback> | null,
  options: FluoCreateRoomOptions = {},
): Promise<void> {
  const deviceId = await getLobbyDeviceId();
  const playback = isUsableFluoContent(seed)
    ? {
        releaseId: String(seed!.releaseId),
        sourceId: String(seed!.sourceId ?? ''),
        ep: String(seed!.ep),
        dubberId: seed!.dubberId != null ? String(seed!.dubberId) : undefined,
        title: String(seed!.title ?? ''),
        sourceName: String(seed!.sourceName ?? ''),
        dubberName: seed!.dubberName,
        posterUrl: seed!.posterUrl,
        provider: seed!.provider,
        sourceKey: seed!.sourceKey,
        episodeNumber: seed!.episodeNumber,
        paused: seed!.paused !== false,
        currentTime: typeof seed!.currentTime === 'number' ? seed!.currentTime : 0,
        duration: typeof seed!.duration === 'number' ? seed!.duration : undefined,
      }
    : undefined;
  const { roomId, code, myPeerId, settings, clock, serverTime, mediaVersion, stateVersion, barrier } = await createFluoRoom(
    { ...getLobbyProfile(), deviceId },
    playback,
    options,
  );
  setLobbyRoom(roomId, {
    myPeerId,
    participants: [],
    roomCode: code,
    clock, serverTime, stateVersion, mediaVersion, barrier,
    isCreator: true,
    hostPeerId: myPeerId,
    settings: settings ?? undefined,
  });
  window.dispatchEvent(new CustomEvent('lobby:participantsChanged', { detail: { participants: [] } }));
  await openLobbyPlayerWindow();
}

export async function joinLobbyRoomAndOpenPlayer(
  code: string,
  password?: string | null,
): Promise<void> {
  const deviceId = await getLobbyDeviceId();
  const room = await joinFluoRoom(code, { ...getLobbyProfile(), deviceId }, password);
  setLobbyRoom(room.roomId, {
    myPeerId: room.myPeerId,
    participants: room.participants ?? [],
    clock: room.clock,
    serverTime: room.serverTime,
    stateVersion: room.stateVersion,
    mediaVersion: room.mediaVersion,
    barrier: room.barrier,
    roomCode: room.code,
    hostPeerId: room.hostPeerId,
    settings: room.settings ?? undefined,
  });
  await openLobbyPlayerWindow({ applyRoomPlayback: true });
}

export async function leaveLobbyRoomFromUi(): Promise<void> {
  const id = getCurrentRoomId();
  const peerId = getLobbyMyPeerId();
  if (!id) return;
  // Detach synchronously; a slow REST response must never end a new session.
  const request = leaveFluoRoomHttp(id, null, peerId).catch(() => false);
  leaveLobby();
  pushLobbySessionToPlayer();
  await request;
}

export type { FluoContent, LobbyPlayback };
