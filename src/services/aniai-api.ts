import { writable } from 'svelte/store';
import { authedFetch } from './app-session';
import { buildPosterUrl, toPosterDisplayUrl } from '../utils/posterUrl';
import type { ReleaseCardData } from '../types/release';

export const aniAiProfileStatusMap = writable<ReadonlyMap<number, NonNullable<ReleaseCardData['listStatus']>>>(
  new Map(),
);

export interface AniAiQuota {
  tier: string | null;
  limit: number;
  used: number;
  remaining: number;
  resets_at: string;
}

export interface AniAiReleaseCard {
  id: number;
  title_ru: string;
  title_original: string | null;
  year: number | null;
  season: number | null;
  category: string | null;
  status: string | null;
  episodes_released: number | null;
  episodes_total: number | null;
  grade: number | null;
  vote_count: number | null;
  genres: string[];
  image: string | null;
  poster: string | null;
  studio: string | null;
}

export interface AniAiMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  attachments: { releases?: AniAiReleaseCard[] } | null;
  feedback: -1 | 0 | 1 | null;
  created_at: string;
}

export interface AniAiConversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: number;
}

export interface AniAiMe {
  name: string;
  user_id: number;
  login: string | null;
  quota: AniAiQuota;
  starters: string[];
  available: boolean;
}

export type AniAiStreamEvent =
  | { type: 'meta'; conversation_id: string; title: string; quota: AniAiQuota }
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'cards'; releases: AniAiReleaseCard[] }
  | { type: 'done'; message: AniAiMessage; quota: AniAiQuota }
  | { type: 'error'; code: string; message: string; quota?: AniAiQuota };

export type AniAiLiveEvent = AniAiStreamEvent & { replay?: boolean };

export class AniAiApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

async function aniAiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await authedFetch(path, {
      ...init,
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
      signal: init.signal ?? AbortSignal.timeout(25000),
    });
  } catch (err) {
    if (err instanceof AniAiApiError) throw err;
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'session_failed' || msg === 'no_bridge') {
      throw new AniAiApiError(msg, 'Не удалось подтвердить сессию Anixart — попробуйте обновить страницу');
    }
    throw new AniAiApiError('network', 'Нет связи с сервером');
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) throw new AniAiApiError(data?.error ?? 'http', data?.message ?? `Ошибка ${res.status}`, res.status);
  return data as T;
}

export const fetchAniAiMe = () => aniAiJson<AniAiMe>('/aniai/me');

let lastProfileSyncUserId = 0;
let lastProfileSyncAt = 0;

function extractListContent(res: unknown): unknown[] {
  if (!res || typeof res !== 'object') return [];
  const obj = res as Record<string, unknown>;
  if (Array.isArray(obj.content)) return obj.content;
  if (obj.data && typeof obj.data === 'object') {
    const inner = obj.data as Record<string, unknown>;
    if (Array.isArray(inner.content)) return inner.content;
  }
  return [];
}

function mapSnapshotRelease(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const r = (obj.release && typeof obj.release === 'object' ? obj.release : obj) as Record<string, unknown>;
  const id = Number(r.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const title =
    (typeof r.title_ru === 'string' && r.title_ru.trim()) ||
    (typeof r.title_original === 'string' && r.title_original.trim()) ||
    `Релиз #${id}`;
  const rawGenres = r.genres;
  const genres = Array.isArray(rawGenres)
    ? rawGenres.map((g) => String(g).trim()).filter(Boolean).slice(0, 5)
    : typeof rawGenres === 'string'
      ? rawGenres.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5)
      : [];
  const myVote = Number(r.my_vote ?? obj.my_vote);
  const grade = Number(r.grade);
  const year = Number(r.year);
  const rawTs = Number(obj.last_view_timestamp ?? obj.timestamp ?? obj.voted_at ?? r.voted_at ?? r.last_view_timestamp);
  const watchedAt =
    Number.isFinite(rawTs) && rawTs > 1_000_000_000
      ? new Date(rawTs > 1e12 ? rawTs : rawTs * 1000).toISOString().slice(0, 10)
      : null;
  return {
    id,
    title,
    year: Number.isFinite(year) && year > 1900 ? year : null,
    genres,
    my_vote: Number.isFinite(myVote) && myVote > 0 ? myVote : null,
    grade: Number.isFinite(grade) && grade > 0 ? Number(grade.toFixed(2)) : null,
    date: watchedAt,
  };
}

async function fetchAllTabPages(
  fetchPage: (page: number) => Promise<unknown>,
  maxPages = 15,
): Promise<{ items: NonNullable<ReturnType<typeof mapSnapshotRelease>>[]; totalCount: number }> {
  const first = await fetchPage(0).catch(() => null);
  const firstItems = extractListContent(first);
  const obj = (first && typeof first === 'object' ? first : {}) as Record<string, unknown>;
  const totalPages = Math.min(maxPages, Math.max(1, Number(obj.total_page_count) || 1));
  const totalCount = Number(obj.total_count) || firstItems.length;

  let allRaw = [...firstItems];
  if (totalPages > 1) {
    const restPages = Array.from({ length: totalPages - 1 }, (_, i) => i + 1);
    const restRes = await Promise.all(restPages.map((p) => fetchPage(p).catch(() => null)));
    for (const r of restRes) {
      allRaw = allRaw.concat(extractListContent(r));
    }
  } else if (firstItems.length >= 25 && !obj.total_page_count) {
    // Fallback if total_page_count is omitted: probe sequentially up to maxPages
    for (let p = 1; p < maxPages; p++) {
      const next = await fetchPage(p).catch(() => null);
      const nextItems = extractListContent(next);
      if (!nextItems.length) break;
      allRaw = allRaw.concat(nextItems);
      if (nextItems.length < 25) break;
    }
  }

  const seen = new Set<number>();
  const items: NonNullable<ReturnType<typeof mapSnapshotRelease>>[] = [];
  for (const raw of allRaw) {
    const mapped = mapSnapshotRelease(raw);
    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id);
      items.push(mapped);
    }
  }
  return { items, totalCount: Math.max(totalCount, items.length) };
}

export async function syncAniAiUserProfile(userId: number): Promise<void> {
  if (!userId || typeof window === 'undefined' || !window.anixApi) return;
  const now = Date.now();
  if (lastProfileSyncUserId === userId && now - lastProfileSyncAt < 10 * 60 * 1000) return;

  const api = window.anixApi;
  const [infoRaw, watchingRes, plannedRes, completedRes, onHoldRes, droppedRes, favRes, votedRes, histRes, colsRaw] =
    await Promise.all([
      api.profile.info(userId).catch(() => null),
      fetchAllTabPages((p) => api.profile.getBookmarks(userId, 1, p), 10),
      fetchAllTabPages((p) => api.profile.getBookmarks(userId, 2, p), 10),
      fetchAllTabPages((p) => api.profile.getBookmarks(userId, 3, p), 15),
      fetchAllTabPages((p) => api.profile.getBookmarks(userId, 4, p), 10),
      fetchAllTabPages((p) => api.profile.getBookmarks(userId, 5, p), 10),
      fetchAllTabPages((p) => api.favorites.all(p), 10),
      fetchAllTabPages((p) => api.profile.getVotedReleases(userId, p), 15),
      fetchAllTabPages((p) => api.history.all(p), 15),
      api.collection.profileCollections(userId, 0).catch(() => null),
    ]);

  const watching = watchingRes.items;
  const planned = plannedRes.items;
  const completed = completedRes.items;
  const on_hold = onHoldRes.items;
  const dropped = droppedRes.items;
  const favorites = favRes.items;
  const voted = votedRes.items;
  const history = histRes.items;

  const collections = extractListContent(colsRaw)
    .map((c) => {
      if (!c || typeof c !== 'object') return null;
      const obj = c as Record<string, unknown>;
      const id = Number(obj.id);
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      if (!id || !title) return null;
      return { id, title, count: Number(obj.release_count ?? obj.count) || null };
    })
    .filter((x): x is { id: number; title: string; count: number | null } => x !== null)
    .slice(0, 20);

  const genreCounts = new Map<string, number>();
  for (const list of [completed, watching, favorites, voted]) {
    for (const item of list) {
      const weight = item.my_vote && item.my_vote >= 4 ? 2 : 1;
      for (const g of item.genres) {
        const key = g.toLowerCase();
        genreCounts.set(key, (genreCounts.get(key) ?? 0) + weight);
      }
    }
  }
  const top_genres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([genre, count]) => ({ genre, count }));

  const knownIds = new Set<number>();
  for (const list of [watching, planned, completed, on_hold, dropped, favorites, voted, history]) {
    for (const item of list) knownIds.add(item.id);
  }

  const nextStatusMap = new Map<number, NonNullable<ReleaseCardData['listStatus']>>();
  for (const item of dropped) nextStatusMap.set(item.id, 'dropped');
  for (const item of on_hold) nextStatusMap.set(item.id, 'on_hold');
  for (const item of planned) nextStatusMap.set(item.id, 'planned');
  for (const item of completed) nextStatusMap.set(item.id, 'completed');
  for (const item of watching) nextStatusMap.set(item.id, 'watching');
  aniAiProfileStatusMap.set(nextStatusMap);

  const infoObj = (infoRaw && typeof infoRaw === 'object' ? infoRaw : {}) as Record<string, unknown>;
  const profile = (infoObj.profile && typeof infoObj.profile === 'object' ? infoObj.profile : infoObj) as Record<
    string,
    unknown
  >;

  const snapshot = {
    login: typeof profile.login === 'string' ? profile.login : null,
    status: typeof profile.status === 'string' ? profile.status.slice(0, 140) : null,
    counts: {
      watching: Number(profile.watching_count) || watchingRes.totalCount,
      planned: Number(profile.plan_count) || plannedRes.totalCount,
      completed: Number(profile.completed_count) || completedRes.totalCount,
      on_hold: Number(profile.hold_on_count) || onHoldRes.totalCount,
      dropped: Number(profile.dropped_count) || droppedRes.totalCount,
      favorites: Number(profile.favorite_count) || favRes.totalCount,
      votes: Number(profile.votes_count) || votedRes.totalCount,
      history: histRes.totalCount,
      collections: collections.length,
    },
    top_genres,
    watching,
    planned,
    completed,
    on_hold,
    dropped,
    favorites,
    voted,
    history,
    collections,
    known_release_ids: [...knownIds],
  };

  await aniAiJson<{ ok: boolean }>('/aniai/profile-sync', {
    method: 'POST',
    body: JSON.stringify(snapshot),
  }).catch(() => undefined);

  lastProfileSyncUserId = userId;
  lastProfileSyncAt = Date.now();
}

export const fetchAniAiConversations = () =>
  aniAiJson<{ conversations: AniAiConversation[] }>('/aniai/conversations').then((r) => r.conversations);

export const fetchAniAiConversation = (id: string) =>
  aniAiJson<{ conversation: { id: string; title: string }; messages: AniAiMessage[] }>(
    `/aniai/conversations/${encodeURIComponent(id)}`,
  );

export const renameAniAiConversation = (id: string, title: string) =>
  aniAiJson<{ ok: boolean }>(`/aniai/conversations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });

export const deleteAniAiConversation = (id: string) =>
  aniAiJson<{ ok: boolean }>(`/aniai/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const sendAniAiFeedback = (messageId: number, value: -1 | 0 | 1) =>
  aniAiJson<{ ok: boolean }>(`/aniai/messages/${messageId}/feedback`, {
    method: 'POST',
    body: JSON.stringify({ value }),
  });

export const stopAniAiAnswer = (conversationId: string) =>
  aniAiJson<{ ok: boolean }>(`/aniai/conversations/${encodeURIComponent(conversationId)}/stop`, { method: 'POST' });

export async function attachAniAiLive(
  conversationId: string,
  onEvent: (e: AniAiLiveEvent) => void,
  signal: AbortSignal,
): Promise<boolean> {
  let res: Response;
  try {
    res = await authedFetch(`/aniai/conversations/${encodeURIComponent(conversationId)}/live`, { signal });
  } catch (err) {
    if (signal.aborted) return false;
    if (err instanceof AniAiApiError) throw err;
    throw new AniAiApiError('network', 'Нет связи с сервером');
  }
  if (res.status === 204) return false;
  if (!res.ok) return false;
  await readSse(res, onEvent, signal);
  return true;
}

export type AniAiStyle = 'concise' | 'balanced' | 'creative';

export async function streamAniAiChat(
  body: {
    message?: string;
    conversation_id?: string | null;
    regenerate?: boolean;
    style?: AniAiStyle;
  },
  onEvent: (e: AniAiStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await authedFetch('/aniai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof AniAiApiError) throw err;
    throw new AniAiApiError('network', 'Нет связи с сервером');
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new AniAiApiError(data?.error ?? 'http', data?.message ?? `Ошибка ${res.status}`, res.status);
  }
  await readSse(res, onEvent, signal);
}

async function readSse<E>(res: Response, onEvent: (e: E) => void, signal: AbortSignal): Promise<void> {
  if (!res.body) throw new AniAiApiError('empty_stream', 'Пустой ответ сервера');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const pump = (block: string) => {
    const dataLines: string[] = [];
    for (const raw of block.split(/\r?\n/)) {
      if (raw.startsWith('data:')) dataLines.push(raw.slice(5).trimStart());
    }
    if (!dataLines.length) return;
    try {
      onEvent(JSON.parse(dataLines.join('\n')) as E);
    } catch {
      /* ignore malformed SSE chunk */
    }
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const block = buffer.slice(0, sep);
        const match = buffer.slice(sep).match(/^\r?\n\r?\n/);
        buffer = buffer.slice(sep + (match ? match[0].length : 2));
        if (block.trim()) pump(block);
      }
    }
    if (buffer.trim()) pump(buffer);
  } catch (err) {
    if (signal.aborted) return;
    throw new AniAiApiError('network', 'Соединение прервалось');
  }
}

export function releasePosterUrl(card: AniAiReleaseCard): string | null {
  const raw = (card.poster || card.image || '').trim();
  if (!raw) return null;
  const built = buildPosterUrl(raw);
  return built ? toPosterDisplayUrl(built, 'cardVertical') : null;
}
