/** Кэш для повторного открытия окна Electron. Не пишем переписку на диск. */
const MAX_HISTORY = 200;
type Message = Record<string, unknown>;

function normalize(raw: unknown, selfId: string | null): Message | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Message;
  const id = String(m.id ?? '');
  const text = typeof m.text === 'string' ? m.text.trim().slice(0, 500) : '';
  const gifUrl = typeof m.gifUrl === 'string' && m.gifUrl.startsWith('https://') ? m.gifUrl : undefined;
  if (!id || m.deleted || (!text && !gifUrl)) return null;
  const from = String(m.fromPeerId ?? '');
  const ts = Number(m.ts);
  return {
    id, text: text || 'GIF', gifUrl,
    login: String(m.login ?? 'Участник'),
    avatar: typeof m.avatar === 'string' ? m.avatar : null,
    profileId: typeof m.profileId === 'number' ? m.profileId : null,
    reply: m.reply, color: m.color, role: m.role,
    reactions: Array.isArray(m.reactions) ? m.reactions : undefined,
    system: m.system === true,
    systemKind: typeof m.systemKind === 'string' ? m.systemKind : undefined,
    ts: Number.isFinite(ts) && Math.abs(ts) <= 8.64e15 ? ts : Date.now(),
    peerId: from || null,
    self: !!selfId && from === selfId,
  };
}

export function createFluoHistory() {
  const messages = new Map<string, Message>();
  function append(raw: unknown, selfId: string | null): Message | null {
    const msg = normalize(raw, selfId);
    if (!msg || messages.has(String(msg.id))) return null;
    messages.set(String(msg.id), msg);
    if (messages.size > MAX_HISTORY) messages.delete(messages.keys().next().value!);
    return msg;
  }
  return {
    append,
    reset(raw?: unknown, selfId: string | null = null) {
      messages.clear();
      if (Array.isArray(raw)) for (const msg of raw.slice(-MAX_HISTORY)) append(msg, selfId);
    },
    snapshot: () => Array.from(messages.values(), m => ({ ...m })).sort((a, b) => Number(a.ts) - Number(b.ts)),
    delete(id: string) {
      messages.delete(id);
      // Родитель мог уже выйти из окна истории, а его текст всё ещё виден в цитате.
      for (const msg of messages.values()) {
        if ((msg.reply as Message | undefined)?.id === id) delete msg.reply;
      }
    },
    react(id: string, reactions: unknown[]) {
      const msg = messages.get(id);
      if (msg) msg.reactions = reactions;
    },
  };
}
