import { getAnixbackOrigin } from './anixback-endpoint';

export interface EpisodeMeta {
  episode: number;
  title_ru: string | null;
  title_en: string | null;
  title_original: string | null;
  description_ru: string | null;
  description_en: string | null;
  aired_at: string | null;
  duration_sec: number | null;
  mal_score: number | null;
  imdb_rating: number | null;
  is_filler: boolean;
  is_recap: boolean;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const ERROR_TTL_MS = 60 * 1000;

const cache = new Map<number, { data: Map<number, EpisodeMeta>; expires: number }>();
const inflight = new Map<number, Promise<Map<number, EpisodeMeta>>>();

const EMPTY_PLOT_RE =
  /^\s*(?:sorry,?\s+this episode (?:doesn.{0,10}t|does not) (?:seem to )?have a synopsis yet|no synopsis information has been added|(?:к сожалению,?\s+)?(?:у|для) (?:этой|данной|этого|данного) (?:серии|эпизода) (?:пока |ещ[её] )?нет описания|(?:be the first to|know what this is about\?\s*)\s*add a plot|add a plot(?: summary)?[.!]?\s*$|no synopsis (?:yet|available)[.!]?\s*$)/iu;

const GENERIC_TITLE_RE = /^(?:episode|ep\.?|эпизод|серия)\s*#?\s*\d+\s*$/i;

function cleanText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  return s || null;
}

function cleanPlot(raw: unknown): string | null {
  const s = cleanText(raw);
  return s && !EMPTY_PLOT_RE.test(s) ? s : null;
}

function normalizeRow(raw: unknown): EpisodeMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const episode = Number(r.episode);
  if (!Number.isInteger(episode) || episode <= 0) return null;
  const dur = Number(r.duration_sec);
  const mal = Number(r.mal_score);
  const imdb = Number(r.imdb_rating);
  return {
    episode,
    title_ru: cleanText(r.title_ru),
    title_en: cleanText(r.title_en),
    title_original: cleanText(r.title_original),
    description_ru: cleanPlot(r.description_ru),
    description_en: cleanPlot(r.description_en),
    aired_at: cleanText(r.aired_at),
    duration_sec: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : null,
    mal_score: Number.isFinite(mal) && mal > 0 ? mal : null,
    imdb_rating: Number.isFinite(imdb) && imdb > 0 ? imdb : null,
    is_filler: r.is_filler === true,
    is_recap: r.is_recap === true,
  };
}

export function clearEpisodeMetaCache(): void {
  cache.clear();
  inflight.clear();
}

export function peekReleaseEpisodeMeta(releaseId: number): Map<number, EpisodeMeta> | null {
  const id = Math.floor(Number(releaseId));
  if (!Number.isInteger(id) || id <= 0) return null;
  const hit = cache.get(id);
  return hit && hit.expires > Date.now() ? hit.data : null;
}

export function fetchReleaseEpisodeMeta(releaseId: number): Promise<Map<number, EpisodeMeta>> {
  const id = Math.floor(Number(releaseId));
  if (!Number.isInteger(id) || id <= 0) return Promise.resolve(new Map());

  const hit = cache.get(id);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.data);
  const existing = inflight.get(id);
  if (existing) return existing;

  const task = (async (): Promise<Map<number, EpisodeMeta>> => {
    try {
      const origin = getAnixbackOrigin();
      const res = await fetch(`${origin}/api/releases/${id}/episodes-meta`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return new Map();
      const data = (await res.json()) as { code?: number; episodes?: unknown[] };
      if (!data || data.code !== 0 || !Array.isArray(data.episodes)) return new Map();
      const map = new Map<number, EpisodeMeta>();
      for (const item of data.episodes) {
        const row = normalizeRow(item);
        if (row) map.set(row.episode, row);
      }
      cache.set(id, { data: map, expires: Date.now() + CACHE_TTL_MS });
      if (cache.size > 48) cache.delete(cache.keys().next().value!);
      return map;
    } catch {
      const empty = new Map<number, EpisodeMeta>();
      cache.set(id, { data: empty, expires: Date.now() + ERROR_TTL_MS });
      return empty;
    } finally {
      inflight.delete(id);
    }
  })();

  inflight.set(id, task);
  return task;
}

/** Pick the best non-generic display title (RU -> EN -> original). */
export function episodeMetaTitle(meta?: EpisodeMeta | null): { text: string; lang: 'ru' | 'en' | 'orig' } | null {
  if (!meta) return null;
  const check = (value: string | null | undefined, lang: 'ru' | 'en' | 'orig') => {
    const text = cleanText(value);
    if (!text || GENERIC_TITLE_RE.test(text)) return null;
    return { text, lang };
  };
  return check(meta.title_ru, 'ru') ?? check(meta.title_en, 'en') ?? check(meta.title_original, 'orig');
}

/** Pick the best synopsis (RU -> EN), ignoring placeholder strings. */
export function episodeMetaSynopsis(meta?: EpisodeMeta | null): { text: string; lang: 'ru' | 'en'; hasBoth: boolean } | null {
  if (!meta) return null;
  const ru = cleanPlot(meta.description_ru);
  const en = cleanPlot(meta.description_en);
  if (ru) return { text: ru, lang: 'ru', hasBoth: !!en };
  if (en) return { text: en, lang: 'en', hasBoth: false };
  return null;
}

export function episodeMetaMatchesQuery(meta: EpisodeMeta | null | undefined, query: string): boolean {
  if (!meta) return false;
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return [meta.title_ru, meta.title_en, meta.title_original]
    .some((value) => typeof value === 'string' && value.toLowerCase().includes(q));
}

export function formatEpisodeDate(airedAt?: string | null): string {
  const raw = cleanText(airedAt);
  if (!raw) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!m) return raw;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (!Number.isFinite(d.getTime())) return raw;
  try {
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
      .format(d)
      .replace(/\s*г\.?$/i, '');
  } catch {
    return raw;
  }
}

export function formatEpisodeDuration(sec?: number | null): string {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return '';
  const mins = Math.max(1, Math.round(n / 60));
  return `${mins} мин`;
}
