/** Только указатель на активное место в этой вкладке. Секрет хранится единожды в rooms-api. */
import { getFluoPeerSecret } from '../rooms-api';

const ACTIVE = 'anix.fluo.active.v1';
type Session = { roomId: string; peerId: string; roomCode: string | null };

export function rememberSession(session: Session | null): void {
  try {
    if (session && getFluoPeerSecret(session.roomId, session.peerId)) {
      sessionStorage.setItem(ACTIVE, JSON.stringify(session));
    } else sessionStorage.removeItem(ACTIVE);
  } catch { /* Хранилище отключено: WS продолжает работать в памяти. */ }
}

export function readSession(): Session | null {
  try {
    const saved = sessionStorage.getItem(ACTIVE);
    if (!saved) return null;
    const { roomId, peerId, roomCode } = JSON.parse(saved);
    if (typeof roomId === 'string' && roomId && typeof peerId === 'string' && peerId && getFluoPeerSecret(roomId, peerId)) {
      return { roomId, peerId, roomCode: typeof roomCode === 'string' ? roomCode : null };
    }
  } catch { /* Повреждённую запись не используем для входа. */ }
  rememberSession(null);
  return null;
}
