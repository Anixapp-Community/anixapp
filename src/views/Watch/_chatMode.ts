const KEY = 'anixapp_player_chat_mode';

export type ChatMode = 'panel' | 'overlay' | 'hidden';

export function isChatMode(value: string | null): value is ChatMode {
  return value === 'panel' || value === 'overlay' || value === 'hidden';
}

export function readChatMode(): ChatMode {
  try {
    const mode = localStorage.getItem(KEY);
    if (isChatMode(mode)) return mode;
  } catch { /* Storage may be disabled in the webview. */ }
  return 'panel';
}

export function saveChatMode(mode: ChatMode) {
  try { localStorage.setItem(KEY, mode); } catch { /* Keep the in-memory choice. */ }
}
