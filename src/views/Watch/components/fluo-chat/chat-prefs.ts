/**
 * Fluo Chat: палитра имён, настройки, локальные блокировки, смайлики и автодополнение.
 * Все настройки сохраняются в localStorage и применяются мгновенно.
 */

export const FLUO_NAME_COLORS: readonly string[] = [
  '#FF4D4D', '#3B82F6', '#22C55E', '#B91C1C',
  '#FF7F50', '#9ACD32', '#F97316', '#2E8B57',
  '#DAA520', '#D2691E', '#60A5FA', '#A855F7',
  '#EC4899', '#14B8A6', '#FACC15', '#E879F9',
];

export const QUICK_REACTIONS: readonly string[] = ['👍', '😂', '❤️', '🔥', '😮', '😢'];

export type FluoChatDensity = 'compact' | 'comfortable';
export type FluoChatReplyMode = 'expanded' | 'compact';
export type FluoChatPauseMode = 'off' | 'scroll' | 'hover';

export interface Favorite7tvItem {
  id: string;
  name: string;
  url: string;
  animated?: boolean;
}

export interface FavoriteGifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
}

export interface FluoChatPrefs {
  fontSize: number;
  density: FluoChatDensity;
  nameColorIndex: number;
  highContrastNames: boolean;
  showTimestamps: boolean;
  showBadges: boolean;
  showAvatars: boolean;
  showEmoteAnimations: boolean;
  showGifs: boolean;
  showGifAnimations: boolean;
  replyMode: FluoChatReplyMode;
  highlightMentions: boolean;
  showSystemMessages: boolean;
  pauseMode: FluoChatPauseMode;
  hideLinks: boolean;
  hideCaps: boolean;
  soundMentions: boolean;
  recentEmotes: string[];
  recent7tv: Favorite7tvItem[];
  favorite7tv: Favorite7tvItem[];
  favoriteGifs: FavoriteGifItem[];
  favoriteEmotes: string[];
  emoteCounts: Record<string, number>;
  blockedUsers: Array<{ key: string; login: string }>;
  hiddenPeerIds: string[];
  selectedBadgeUrl: string | null;
  selectedBadgeName: string | null;
  width: number;
}

const PREFS_KEY = 'fluo.chat.v2';
const LEGACY_KEY = 'fluo.chat.v1';

export const DEFAULT_FLUO_CHAT_PREFS: FluoChatPrefs = {
  fontSize: 14,
  density: 'comfortable',
  nameColorIndex: -1,
  highContrastNames: true,
  showTimestamps: true,
  showBadges: true,
  showAvatars: true,
  showEmoteAnimations: true,
  showGifs: true,
  showGifAnimations: true,
  replyMode: 'expanded',
  highlightMentions: true,
  showSystemMessages: true,
  pauseMode: 'scroll',
  hideLinks: false,
  hideCaps: false,
  soundMentions: false,
  recentEmotes: [],
  recent7tv: [],
  favorite7tv: [],
  favoriteGifs: [],
  favoriteEmotes: [],
  emoteCounts: {},
  blockedUsers: [],
  hiddenPeerIds: [],
  selectedBadgeUrl: null,
  selectedBadgeName: null,
  width: 348,
};

export function loadFluoChatPrefs(): FluoChatPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<FluoChatPrefs>;
      return {
        ...DEFAULT_FLUO_CHAT_PREFS,
        ...p,
        fontSize: Math.min(20, Math.max(11, Number(p.fontSize) || 13)),
        width: Math.min(520, Math.max(280, Number(p.width) || 348)),
        recentEmotes: Array.isArray(p.recentEmotes)
          ? p.recentEmotes.filter((x) => typeof x === 'string' && !/^[a-zA-Z0-9_.-]+$/.test(x)).slice(0, 18)
          : [],
        recent7tv: Array.isArray(p.recent7tv)
          ? p.recent7tv.filter((x) => x && typeof x.id === 'string' && typeof x.url === 'string').slice(0, 24)
          : [],
        favorite7tv: Array.isArray(p.favorite7tv)
          ? p.favorite7tv.filter((x) => x && typeof x.id === 'string' && typeof x.url === 'string').slice(0, 96)
          : [],
        favoriteGifs: Array.isArray(p.favoriteGifs)
          ? p.favoriteGifs.filter((x) => x && typeof x.id === 'string' && typeof x.url === 'string').slice(0, 64)
          : [],
        favoriteEmotes: Array.isArray(p.favoriteEmotes)
          ? p.favoriteEmotes.filter((x) => typeof x === 'string' && !/^[a-zA-Z0-9_.-]+$/.test(x)).slice(0, 48)
          : [],
        emoteCounts: p.emoteCounts && typeof p.emoteCounts === 'object'
          ? Object.fromEntries(Object.entries(p.emoteCounts).filter(([k]) => !/^[a-zA-Z0-9_.-]+$/.test(k)))
          : {},
        blockedUsers: Array.isArray(p.blockedUsers) ? p.blockedUsers.filter((x) => x && x.key && x.login) : [],
        hiddenPeerIds: Array.isArray(p.hiddenPeerIds) ? p.hiddenPeerIds.filter((x) => typeof x === 'string') : [],
      };
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const p = JSON.parse(legacy) as { size?: number; time?: boolean; colors?: boolean; quotes?: boolean; color?: number; recent?: string[] };
      return {
        ...DEFAULT_FLUO_CHAT_PREFS,
        fontSize: Math.min(20, Math.max(11, Number(p.size) || 13)),
        showTimestamps: p.time !== false,
        highContrastNames: p.colors !== false,
        replyMode: p.quotes === false ? 'compact' : 'expanded',
        nameColorIndex: typeof p.color === 'number' ? p.color : -1,
        recentEmotes: Array.isArray(p.recent) ? p.recent.slice(0, 18) : [],
      };
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_FLUO_CHAT_PREFS };
}

export function saveFluoChatPrefs(prefs: FluoChatPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode */
  }
}

export interface FluoEmoteItem {
  code: string;
  char: string;
  keywords: string;
  category: 'smileys' | 'gestures' | 'hearts' | 'anime' | 'objects';
}

export const FLUO_EMOTE_CATEGORIES: ReadonlyArray<{ id: FluoEmoteItem['category']; label: string }> = [
  { id: 'smileys', label: 'Эмоции' },
  { id: 'gestures', label: 'Жесты' },
  { id: 'hearts', label: 'Чувства' },
  { id: 'anime', label: 'Аниме и реакции' },
  { id: 'objects', label: 'Прочее' },
];

export const FLUO_EMOTES: readonly FluoEmoteItem[] = [
  { code: 'joy', char: '😂', keywords: 'смех слёзы lol haha', category: 'smileys' },
  { code: 'rofl', char: '🤣', keywords: 'катаюсь смешно ор', category: 'smileys' },
  { code: 'smile', char: '😊', keywords: 'улыбка мило', category: 'smileys' },
  { code: 'grin', char: '😄', keywords: 'радость улыбка', category: 'smileys' },
  { code: 'sweat_smile', char: '😅', keywords: 'пот неловко', category: 'smileys' },
  { code: 'wink', char: '😉', keywords: 'подмиг', category: 'smileys' },
  { code: 'blush', char: '☺️', keywords: 'смущение', category: 'smileys' },
  { code: 'upside_down', char: '🙃', keywords: 'перевернуто сарказм', category: 'smileys' },
  { code: 'heart_eyes', char: '😍', keywords: 'влюблён любовь', category: 'smileys' },
  { code: 'smiling_hearts', char: '🥰', keywords: 'любовь нежность', category: 'smileys' },
  { code: 'star_struck', char: '🤩', keywords: 'восторг звёзды вау', category: 'smileys' },
  { code: 'sunglasses', char: '😎', keywords: 'круто очки', category: 'smileys' },
  { code: 'smirk', char: '😏', keywords: 'ухмылка', category: 'smileys' },
  { code: 'thinking', char: '🤔', keywords: 'думаю вопрос', category: 'smileys' },
  { code: 'raised_eyebrow', char: '🤨', keywords: 'сомнение бровь', category: 'smileys' },
  { code: 'neutral', char: '😐', keywords: 'покерфейс норм', category: 'smileys' },
  { code: 'unamused', char: '😒', keywords: 'скука недовольство', category: 'smileys' },
  { code: 'rolling_eyes', char: '🙄', keywords: 'закатил глаза', category: 'smileys' },
  { code: 'sob', char: '😭', keywords: 'плач слёзы грусть рыдаю', category: 'smileys' },
  { code: 'cry', char: '😢', keywords: 'грустно слеза', category: 'smileys' },
  { code: 'pleading', char: '🥺', keywords: 'милые глаза прошу', category: 'smileys' },
  { code: 'holding_tears', char: '🥹', keywords: 'умиление трогательно', category: 'smileys' },
  { code: 'scream', char: '😱', keywords: 'крик шок страх', category: 'smileys' },
  { code: 'exploding_head', char: '🤯', keywords: 'взрыв мозга шок', category: 'smileys' },
  { code: 'flushed', char: '😳', keywords: 'шок смущение', category: 'smileys' },
  { code: 'angry', char: '😠', keywords: 'злость сердитый', category: 'smileys' },
  { code: 'rage', char: '😡', keywords: 'ярость бесит', category: 'smileys' },
  { code: 'triumph', char: '😤', keywords: 'пар фыркает', category: 'smileys' },
  { code: 'sleepy', char: '😴', keywords: 'сплю сон скучно', category: 'smileys' },
  { code: 'melting', char: '🫠', keywords: 'таю кринж', category: 'smileys' },
  { code: 'clown', char: '🤡', keywords: 'клоун', category: 'smileys' },
  { code: 'skull', char: '💀', keywords: 'череп умер кринж', category: 'smileys' },
  { code: 'ghost', char: '👻', keywords: 'призрак бу', category: 'smileys' },
  { code: 'devil', char: '😈', keywords: 'чёртик', category: 'smileys' },
  { code: 'peek', char: '🫣', keywords: 'подглядываю страшно', category: 'smileys' },
  { code: 'salute', char: '🫡', keywords: 'честь понял', category: 'smileys' },

  { code: 'thumbsup', char: '👍', keywords: 'класс да лайк ок', category: 'gestures' },
  { code: 'thumbsdown', char: '👎', keywords: 'дизлайк нет плохо', category: 'gestures' },
  { code: 'clap', char: '👏', keywords: 'аплодисменты браво', category: 'gestures' },
  { code: 'wave', char: '👋', keywords: 'привет пока', category: 'gestures' },
  { code: 'pray', char: '🙏', keywords: 'спасибо пожалуйста', category: 'gestures' },
  { code: 'handshake', char: '🤝', keywords: 'договорились респект', category: 'gestures' },
  { code: 'heart_hands', char: '🫶', keywords: 'сердце руки любовь', category: 'gestures' },
  { code: 'ok_hand', char: '👌', keywords: 'ок идеально', category: 'gestures' },
  { code: 'peace', char: '✌️', keywords: 'мир победа', category: 'gestures' },
  { code: 'muscle', char: '💪', keywords: 'сила мощь', category: 'gestures' },
  { code: 'eyes', char: '👀', keywords: 'глаза смотрю интересно', category: 'gestures' },
  { code: 'point_up', char: '☝️', keywords: 'факт внимание', category: 'gestures' },
  { code: 'raised_hands', char: '🙌', keywords: 'ура хайп', category: 'gestures' },
  { code: 'facepalm', char: '🤦', keywords: 'фейспалм стыд', category: 'gestures' },
  { code: 'shrug', char: '🤷', keywords: 'не знаю хз', category: 'gestures' },

  { code: 'heart', char: '❤️', keywords: 'сердце любовь красное', category: 'hearts' },
  { code: 'pink_heart', char: '🩷', keywords: 'розовое сердце', category: 'hearts' },
  { code: 'orange_heart', char: '🧡', keywords: 'оранжевое сердце', category: 'hearts' },
  { code: 'yellow_heart', char: '💛', keywords: 'жёлтое сердце', category: 'hearts' },
  { code: 'green_heart', char: '💚', keywords: 'зелёное сердце', category: 'hearts' },
  { code: 'blue_heart', char: '💙', keywords: 'синее сердце', category: 'hearts' },
  { code: 'purple_heart', char: '💜', keywords: 'фиолетовое сердце', category: 'hearts' },
  { code: 'broken_heart', char: '💔', keywords: 'разбитое сердце грусть', category: 'hearts' },
  { code: 'sparkling_heart', char: '💖', keywords: 'сияющее сердце', category: 'hearts' },
  { code: 'fire_heart', char: '❤️‍🔥', keywords: 'горит страсть', category: 'hearts' },
  { code: 'kiss', char: '💋', keywords: 'поцелуй', category: 'hearts' },
  { code: 'hundred', char: '💯', keywords: 'сто сотка база', category: 'hearts' },

  { code: 'fire', char: '🔥', keywords: 'огонь топ имба', category: 'anime' },
  { code: 'sparkles', char: '✨', keywords: 'искры красота магия', category: 'anime' },
  { code: 'sakura', char: '🌸', keywords: 'сакура аниме весна', category: 'anime' },
  { code: 'cat', char: '🐱', keywords: 'кот неко ня', category: 'anime' },
  { code: 'kitsune', char: '🦊', keywords: 'лиса кицунэ', category: 'anime' },
  { code: 'ramen', char: '🍜', keywords: 'рамен еда', category: 'anime' },
  { code: 'onigiri', char: '🍙', keywords: 'онигири рис', category: 'anime' },
  { code: 'dango', char: '🍡', keywords: 'данго сладость', category: 'anime' },
  { code: 'bento', char: '🍱', keywords: 'бенто обед', category: 'anime' },
  { code: 'katana', char: '⚔️', keywords: 'мечи бой битва', category: 'anime' },
  { code: 'shuriken', char: '🌀', keywords: 'спираль наруто ураган', category: 'anime' },
  { code: 'magic', char: '🪄', keywords: 'магия палочка', category: 'anime' },
  { code: 'crown', char: '👑', keywords: 'корона топ король', category: 'anime' },
  { code: 'star', char: '⭐', keywords: 'звезда оценка', category: 'anime' },
  { code: 'zap', char: '⚡', keywords: 'молния быстро', category: 'anime' },

  { code: 'popcorn', char: '🍿', keywords: 'попкорн смотрим кино', category: 'objects' },
  { code: 'tada', char: '🎉', keywords: 'праздник конфетти', category: 'objects' },
  { code: 'music', char: '🎵', keywords: 'музыка опенинг эндинг', category: 'objects' },
  { code: 'headphones', char: '🎧', keywords: 'наушники звук', category: 'objects' },
  { code: 'coffee', char: '☕', keywords: 'кофе чай чилл', category: 'objects' },
  { code: 'pizza', char: '🍕', keywords: 'пицца еда', category: 'objects' },
  { code: 'moon', char: '🌙', keywords: 'луна ночь', category: 'objects' },
  { code: 'tv', char: '📺', keywords: 'телик просмотр', category: 'objects' },
  { code: 'bell', char: '🔔', keywords: 'звонок уведомление', category: 'objects' },
  { code: 'warning', char: '⚠️', keywords: 'спойлер осторожно', category: 'objects' },
  { code: 'check', char: '✅', keywords: 'галочка ок', category: 'objects' },
  { code: 'cross', char: '❌', keywords: 'крестик нет', category: 'objects' },
  { code: 'question', char: '❓', keywords: 'вопрос', category: 'objects' },
  { code: 'exclamation', char: '❗', keywords: 'восклицание', category: 'objects' },
  { code: 'gem', char: '💎', keywords: 'алмаз гем топ', category: 'objects' },
];

export function resolveNameColor(login: string, colorIndex?: number, highContrast = true): string {
  if (typeof colorIndex === 'number' && colorIndex >= 0 && colorIndex < FLUO_NAME_COLORS.length) {
    return FLUO_NAME_COLORS[colorIndex]!;
  }
  let hash = 0;
  for (let i = 0; i < login.length; i++) hash = login.charCodeAt(i) + ((hash << 5) - hash);
  const base = FLUO_NAME_COLORS[Math.abs(hash) % FLUO_NAME_COLORS.length]!;
  if (!highContrast) return base;
  return base;
}

export function extractMentionQuery(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, cursor);
  const m = /(^|\s)@([a-zA-Zа-яА-ЯёЁ0-9_.-]{0,32})$/.exec(before);
  if (!m) return null;
  const start = cursor - m[2]!.length - 1;
  return { start, query: m[2]!.toLowerCase() };
}

export function extractEmoteQuery(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, cursor);
  const m = /(^|\s):([a-zA-Zа-яА-ЯёЁ0-9_]{1,24})$/.exec(before);
  if (!m) return null;
  const start = cursor - m[2]!.length - 1;
  return { start, query: m[2]!.toLowerCase() };
}

export function messageMentionsUser(text: string, login: string | null | undefined): boolean {
  const clean = (login ?? '').trim();
  if (!clean) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)@${escaped}(?=\\b|\\s|$|[.,!?:;])`, 'i').test(text);
}

export function isCapsHeavy(text: string): boolean {
  const letters = text.replace(/[^a-zA-Zа-яА-ЯёЁ]/g, '');
  if (letters.length < 10) return false;
  const upper = letters.replace(/[^A-ZА-ЯЁ]/g, '').length;
  return upper / letters.length > 0.72;
}

export function hasExternalLink(text: string): boolean {
  return /https?:\/\/\S+/i.test(text);
}

export type TextPart = { kind: 'text'; value: string } | { kind: 'link'; value: string } | { kind: 'mention'; value: string };

export function parseChatTextParts(text: string): TextPart[] {
  const re = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)|((?:^|\s)@[a-zA-Zа-яА-ЯёЁ0-9_.-]{2,32})/g;
  const parts: TextPart[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      parts.push({ kind: 'text', value: text.slice(last, m.index) });
    }
    if (m[1]) {
      parts.push({ kind: 'link', value: m[1] });
    } else if (m[2]) {
      const leadSpace = m[2].startsWith(' ') || m[2].startsWith('\n') ? m[2][0] : '';
      if (leadSpace) parts.push({ kind: 'text', value: leadSpace });
      parts.push({ kind: 'mention', value: m[2].slice(leadSpace.length) });
    }
    last = re.lastIndex;
  }
  if (last < text.length) {
    parts.push({ kind: 'text', value: text.slice(last) });
  }
  return parts;
}

export function buildRoomInviteUrl(code: string): string {
  const clean = code.trim().toUpperCase();
  if (!clean) return 'https://app.anixapp.com/fluo';
  return `https://app.anixapp.com/fluo?join=${encodeURIComponent(clean)}`;
}

export function playMentionPing(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
    osc.onended = () => { void ctx.close().catch(() => {}); };
  } catch {
    /* ignore */
  }
}
