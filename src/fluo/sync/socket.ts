/** Одна попытка подключения за раз. Никаких команд до подтверждённого join. */
import { getFluoWsBase } from '../endpoints';
import { fluoClockSample, type FluoClockSample } from './clock-offset';
import { fluoReconnectDelay } from './correction';

type Packet = Record<string, unknown>;
type Hooks = {
  onMessage: (packet: Packet) => void;
  onSample: (sample: FluoClockSample) => void;
  onDisconnected: () => void;
  onTerminal: (code: string) => void;
};

export function openFluoSocket(identity: { roomId: string; peerId?: string; peerSecret?: string }, hooks: Hooks) {
  const endpoint = getFluoWsBase();
  let socket: WebSocket | null = null;
  let joined = false;
  let attempts = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let handshake: ReturnType<typeof setTimeout> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  function disconnect() {
    if (retry) clearTimeout(retry);
    if (handshake) clearTimeout(handshake);
    if (heartbeat) clearInterval(heartbeat);
    retry = handshake = heartbeat = null;
    joined = false;
    const old = socket;
    socket = null;
    try { old?.close(); } catch { /* Конечное состояние уже обработано. */ }
  }

  function close() {
    stopped = true;
    disconnect();
  }

  function end(code: string) {
    close();
    hooks.onTerminal(code);
  }

  function reconnect() {
    const lost = joined;
    disconnect();
    if (lost) hooks.onDisconnected();
    if (stopped) return;
    if (attempts >= 10) return end('timeout');
    retry = setTimeout(connect, fluoReconnectDelay(attempts++));
  }

  function send(packet: Packet) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    try { socket.send(JSON.stringify(packet)); } catch { reconnect(); }
  }

  function connect() {
    if (stopped) return;
    let ws: WebSocket;
    try { ws = new WebSocket(endpoint); } catch { reconnect(); return; }
    socket = ws;
    // Ограничиваем и CONNECTING, и ожидание joined после успешного upgrade.
    handshake = setTimeout(reconnect, 8000);
    const probes = new Set<number>();
    let lastPong = Date.now();
    function ping() {
      if (socket !== ws) return;
      const clientTs = Date.now();
      if (clientTs - lastPong >= 15_000 || probes.size >= 3) return reconnect();
      probes.add(clientTs);
      send({ type: 'ping', clientTs });
    }
    ws.onopen = () => {
      if (socket !== ws) return;
      lastPong = Date.now();
      heartbeat = setInterval(ping, 5000);
      send({ type: 'join', ...identity });
      ping();
    };
    ws.onmessage = ({ data }) => {
      if (socket !== ws || typeof data !== 'string' || data.length > 2_000_000) return;
      let msg: Packet;
      try { msg = JSON.parse(data); } catch { return; }
      if (!msg || typeof msg.type !== 'string' || (msg.roomId != null && msg.roomId !== identity.roomId)) return;
      if (msg.type === 'pong') {
        if (typeof msg.clientTs !== 'number' || !probes.delete(msg.clientTs) || typeof msg.t0 !== 'number') return;
        const received = Date.now();
        const sample = fluoClockSample(msg.clientTs, msg.t0, typeof msg.t2 === 'number' ? msg.t2 : msg.t0, received);
        if (!sample) return;
        // Удаляем просроченные замеры, но сохраняем более поздние запросы в полёте.
        for (const ts of probes) if (ts <= msg.clientTs) probes.delete(ts);
        lastPong = received;
        hooks.onSample(sample);
        return;
      }
      if (msg.type === 'error') {
        const code = String(msg.code ?? '');
        if (['room_not_found', 'unknown_peer', 'invalid_peer_secret'].includes(code)) return end(code);
        if (!joined) reconnect();
        return;
      }
      if (msg.type === 'kicked') return hooks.onMessage(msg);
      if (msg.type === 'joined') {
        if (joined) return;
        if (handshake) clearTimeout(handshake);
        handshake = null;
        joined = true;
        attempts = 0;
      }
      if (joined) hooks.onMessage(msg);
    };
    ws.onclose = ({ code, reason }) => {
      if (socket !== ws) return;
      // 4001 — сервер уже принял F5/другую вкладку. Не захватываем место обратно.
      if ((code === 1000 && reason === 'left') || code === 4001 || code === 4003 || code === 4004) end(String(code));
      else reconnect();
    };
  }

  connect();
  return {
    close,
    connected: () => joined && socket?.readyState === WebSocket.OPEN,
    send: (msg: Packet) => { if (joined) send(msg); },
  };
}
