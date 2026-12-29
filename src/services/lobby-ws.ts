/** Фасад старых вызовов lobby WS. Единственным сокетом комнаты владеет Fluo. */
import { isFluoConnected, sendFluoPresence } from '../fluo/sync';

export function sendPlayerViewActive(active: boolean): void {
  sendFluoPresence({ inPlayer: active });
}

export function isConnected(): boolean {
  return isFluoConnected();
}

export type LobbyCommandAction = 'play' | 'pause' | 'seek' | 'changeEpisode';
