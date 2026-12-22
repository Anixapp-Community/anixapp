import { normalizeSkipMarks, episodeMarks, isVoiceoverIntro, rangeFromUnknown } from '../../../electron/lib/episode-marks.mjs';
export { normalizeSkipMarks };
import { episodeDisplayNumber } from '../../utils/episode-display';

export interface SkipRange {
  start: number;
  end: number;
}

export interface SkipMarks {
  opening: SkipRange | null;
  ending: SkipRange | null;
}

export type SkipMarkKind = 'opening' | 'ending';

export function mergeSkipMarks(incoming: SkipMarks | null | undefined, carry: SkipMarks | null | undefined): SkipMarks | null {
  return normalizeSkipMarks(incoming, carry);
}

/** Подрезать OP/ED под длительность файла, если серия короче предыдущей. */
export function clampSkipMarksToDuration(marks: SkipMarks | null | undefined, duration: number): SkipMarks | null {
  if (!marks) return null;
  if (!(duration > 2)) return marks;
  const clampRange = (range: SkipRange | null): SkipRange | null => {
    if (!range) return null;
    if (range.start >= duration - 1) return null;
    return rangeFromUnknown([range.start, Math.min(range.end, duration)]);
  };
  let opening = clampRange(marks.opening);
  const ending = clampRange(marks.ending);
  if (isVoiceoverIntro(opening)) opening = null;
  if (!opening && !ending) return null;
  return { opening, ending };
}

/**
 * Показать кнопку скипа.
 * Opening/Ending: только внутри отмеченного интервала.
 * (Не с начала серии — иначе вырежем сцену до OP, если опенинг не с 0:00.)
 */
export function skipMarkActive(
  t: number,
  range: SkipRange | null | undefined,
  kind: SkipMarkKind = 'ending',
): boolean {
  if (!range || !Number.isFinite(t)) return false;
  return t >= range.start - 0.35 && t < range.end - 0.45;
}

/** Точка на прогрессе — пока смотрят OP/ED, включая самый край интервала. */
export function skipMarkOnPlayhead(t: number, range: SkipRange | null | undefined): boolean {
  if (!range || !Number.isFinite(t)) return false;
  return t >= range.start - 0.2 && t <= range.end + 0.25;
}

/** После эндинга почти сразу конец файла — смысла в «пропустить» нет. */
export function endingIsAtEpisodeEnd(range: SkipRange | null | undefined, duration: number): boolean {
  if (!range || !(duration > 0)) return false;
  return duration - range.end <= 12 || range.end / duration >= 0.97;
}

export interface TimelineSausage {
  id: string;
  startPct: number;
  widthPct: number;
  kind: 'content' | SkipMarkKind;
}

function pctOf(t: number, duration: number): number {
  return Math.max(0, Math.min(100, (t / duration) * 100));
}

/** Таймлайн режется по границам OP/ED — каждый кусок круглая «сосиска». */
export function buildTimelineSausages(
  duration: number,
  opening: SkipRange | null | undefined,
  ending: SkipRange | null | undefined,
): TimelineSausage[] {
  if (!(duration > 0)) return [{ id: 'all', startPct: 0, widthPct: 100, kind: 'content' }];

  const cuts = new Set<number>([0, 100]);
  if (opening) {
    cuts.add(pctOf(opening.start, duration));
    cuts.add(pctOf(opening.end, duration));
  }
  if (ending) {
    cuts.add(pctOf(ending.start, duration));
    cuts.add(pctOf(ending.end, duration));
  }

  const points = [...cuts].sort((a, b) => a - b);
  const out: TimelineSausage[] = [];
  const opStart = opening ? pctOf(opening.start, duration) : -1;
  const opEnd = opening ? pctOf(opening.end, duration) : -1;
  const edStart = ending ? pctOf(ending.start, duration) : -1;
  const edEnd = ending ? pctOf(ending.end, duration) : -1;

  for (let i = 0; i < points.length - 1; i++) {
    const startPct = points[i];
    const endPct = points[i + 1];
    const widthPct = endPct - startPct;
    if (widthPct < 0.08) continue;
    const mid = startPct + widthPct / 2;
    let kind: TimelineSausage['kind'] = 'content';
    if (opening && mid >= opStart && mid < opEnd) kind = 'opening';
    else if (ending && mid >= edStart && mid < edEnd) kind = 'ending';
    out.push({ id: `${kind}-${startPct.toFixed(2)}`, startPct, widthPct, kind });
  }

  return out.length > 0 ? out : [{ id: 'all', startPct: 0, widthPct: 100, kind: 'content' }];
}

const KODIK_SKIP_TTL_MS = 10 * 60 * 1000;
const kodikSkipCache = new Map<string, { expires: number; value: SkipMarks | null }>();
const kodikSkipInflight = new Map<string, Promise<SkipMarks | null>>();

export interface KodikSkipFallbackParams {
  releaseId: number;
  currentSourceId?: number | null;
  isCurrent?: () => boolean;
  dubberId?: number | null;
  dubberName?: string | null;
  episodePosition: number;
  episodeName?: string | null;
  episodes?: Array<{ position: number; name?: string }>;
}

/**
 * Fallback lookup for skip marks via Kodik when the active source did not provide timestamps.
 * Tries the active dubber's Kodik source first, then other dubbers' Kodik sources.
 */
export async function fetchKodikFallbackSkipMarks(params: KodikSkipFallbackParams): Promise<SkipMarks | null> {
  const rId = Math.trunc(Number(params.releaseId));
  if (!(rId > 0)) return null;

  const api = window.anixApi?.release;
  if (!api?.getDubbers || !api?.getDubberSources || !api?.getDirectVideoLink) return null;
  let list = params.episodes ?? [];
  // The initial player load can precede the episode list (0-based sources).
  if (!params.episodeName && params.currentSourceId && params.dubberId && api.getEpisodes) {
    try {
      list = (await api.getEpisodes(rId, params.dubberId, params.currentSourceId))?.episodes ?? list;
    } catch { /* use the current list */ }
  }
  const displayNum = episodeDisplayNumber(
    (params.episodeName ? undefined : list.find((e) => e.position === params.episodePosition)) ?? {
      position: params.episodePosition,
      name: params.episodeName ?? null,
    },
    list,
  );
  if (displayNum == null || displayNum < 0 || params.isCurrent?.() === false) return null;

  const dubKey = String(params.dubberId || params.dubberName || '').trim().toLowerCase();
  const cacheKey = `${rId}:${dubKey}:${params.currentSourceId ?? ''}:${displayNum}`;
  const hit = kodikSkipCache.get(cacheKey);
  if (hit && hit.expires > Date.now()) return hit.value;
  const pending = kodikSkipInflight.get(cacheKey);
  if (pending) return pending;

  const task = (async (): Promise<SkipMarks | null> => {
    try {
      let found: SkipMarks | null = null;
      const dubRes = await api.getDubbers(rId, true);
      const dubbers = (dubRes?.types ?? []).filter((dub) => dub.id < 1_000_000_000);
      if (!dubbers.length) return null;

      const norm = (s: string | null | undefined) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const wantDub = norm(params.dubberName);
      const preferredDub = dubbers.find((d) => params.dubberId != null && Number(d.id) === Number(params.dubberId))
        ?? dubbers.find((d) => wantDub && norm(d.name) === wantDub);

      const orderedDubs = preferredDub
        ? [preferredDub, ...dubbers.filter((d) => d.id !== preferredDub.id)]
        : dubbers;

      for (const dub of orderedDubs.slice(0, 3)) {
        if (params.isCurrent?.() === false) return null;
        let sources: Array<{ id: number; name?: string }> = [];
        try {
          sources = (await api.getDubberSources(rId, dub.id, true))?.sources ?? [];
        } catch {
          continue;
        }
        const candidates = sources.filter((s) =>
          /kodik|aniqit|anixis|aniqart|anilibria|aniliberty/i.test(s.name ?? '')
          && (Number(s.id) !== Number(params.currentSourceId) || Number(dub.id) !== Number(params.dubberId)));
        for (const src of candidates) {
          if (params.isCurrent?.() === false) return null;
          try {
            const eps = (await api.getEpisodes(rId, dub.id, src.id))?.episodes ?? [];
            const match = eps.find((e) => episodeDisplayNumber(e, eps) === displayNum);
            if (!match) continue; // Never guess a raw position across different numbering schemes.
            const episode = match.url ? match : (await api.getEpisode(rId, src.id, match.position))?.episode;
            const native = normalizeSkipMarks(episodeMarks(episode), episodeMarks(match));
            const direct = (!native?.opening || !native.ending) && episode?.url ? await api.getDirectVideoLink(episode.url) : null;
            const skip = normalizeSkipMarks(native, episodeMarks(direct));
            if (!skip) continue;
            found = mergeSkipMarks(found, skip);
            if (found?.opening && found.ending) break;
          } catch { /* try next source */ }
        }
        // Avoid mixing timelines from multiple dubs if this dub has usable marks.
        if (found) break;
      }
      if (found) kodikSkipCache.set(cacheKey, { expires: Date.now() + KODIK_SKIP_TTL_MS, value: found });
      return found;
    } catch {
      return null;
    } finally {
      kodikSkipInflight.delete(cacheKey);
    }
  })();

  kodikSkipInflight.set(cacheKey, task);
  return task;
}

const KODIK_TOLERANCE_SEC = 15;

function rangesDiffer(a: SkipRange | null, b: SkipRange | null, toleranceSec = KODIK_TOLERANCE_SEC): boolean {
  if (!a && !b) return false;
  if (!a || !b) return true;
  return Math.abs(a.start - b.start) > toleranceSec || Math.abs(a.end - b.end) > toleranceSec;
}

export function skipMarksDisagree(
  source: SkipMarks | null | undefined,
  kodik: SkipMarks | null | undefined,
  toleranceSec = KODIK_TOLERANCE_SEC,
): boolean {
  if (!source) return !!kodik;
  if (!kodik) return false;
  return rangesDiffer(source.opening, kodik.opening, toleranceSec)
    || rangesDiffer(source.ending, kodik.ending, toleranceSec);
}

// Preserve marks from this exact cut. Fill missing fields only when shared
// ranges agree; different releases can include a bumper or a recap.
export async function resolveVerifiedSkipMarks(
  sourceSkip: SkipMarks | null | undefined,
  params: KodikSkipFallbackParams,
): Promise<SkipMarks | null> {
  if (sourceSkip?.opening && sourceSkip.ending) return sourceSkip;
  const fallback = await fetchKodikFallbackSkipMarks(params);
  if (!sourceSkip) return fallback;
  if (!fallback) return sourceSkip;
  for (const key of ['opening', 'ending'] as const) {
    const own = sourceSkip[key];
    const other = fallback[key];
    if (own && other && rangesDiffer(own, other)) return sourceSkip;
  }
  return mergeSkipMarks(sourceSkip, fallback);
}

/** Сколько процентов сосиски уже проиграно. */
export function sausagePlayedPct(s: TimelineSausage, progressPct: number): number {
  const end = s.startPct + s.widthPct;
  if (progressPct <= s.startPct) return 0;
  if (progressPct >= end) return 100;
  if (!(s.widthPct > 0)) return 0;
  return ((progressPct - s.startPct) / s.widthPct) * 100;
}

export interface TimelineRangePct {
  startPct: number;
  endPct: number;
}

/** Пересечение диапазона с сосиской — left/width в процентах самой сосиски. */
export function sausageRangeFill(
  s: TimelineSausage,
  fromPct: number,
  toPct: number,
): { leftPct: number; widthPct: number } | null {
  const end = s.startPct + s.widthPct;
  const a = Math.max(s.startPct, Math.min(fromPct, toPct));
  const b = Math.min(end, Math.max(fromPct, toPct));
  if (!(s.widthPct > 0) || b - a < 0.04) return null;
  return {
    leftPct: ((a - s.startPct) / s.widthPct) * 100,
    widthPct: ((b - a) / s.widthPct) * 100,
  };
}
