import { isCustomSourceId } from '../../electron/lib/custom-sources.mjs';

const CACHE_TTL_MS = 15 * 60 * 1000;

type DubberRow = { id: number; name?: string; episodes_count?: number };
type SourceRow = { id: number; name?: string; episodes_count?: number; episode_count?: number };

const cache = new Map<string, { value: number | null; expires: number }>();
const pending = new Map<string, Promise<number | null>>();

function normalizeName(raw: string | undefined): string {
  const s = String(raw ?? '')
    .toLowerCase()
    .replace(/\((?:субтитры?|subtitles?|subs?)\)|\[(?:субтитры?|subtitles?|subs?)\]/gi, ' ')
    .replace(/субтитры?|subtitles?|\bsubs?\b/gi, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (s === 'aniliberty' || s.startsWith('aniliberty ')) return s.replace(/^aniliberty\b/, 'anilibria');
  return s;
}

function isSubtitleName(raw: string | undefined): boolean {
  return /субтитр|subtitles?|\bsubs?\b/i.test(String(raw ?? ''));
}

function sourceEpisodeCount(source: SourceRow): number {
  const count = Number(source.episodes_count ?? source.episode_count ?? 0);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

function isValidOfficialId(id: unknown): id is number {
  const n = Number(id);
  return Number.isFinite(n) && n > 0 && !isCustomSourceId(n);
}

function rankDubbers(dubbers: DubberRow[], dubberName: string, ep: number): DubberRow[] {
  const target = normalizeName(dubberName);
  const wantSub = isSubtitleName(dubberName);
  const score = (d: DubberRow): number => {
    const name = normalizeName(d.name);
    const sub = isSubtitleName(d.name);
    const count = Number(d.episodes_count ?? 0);
    let s = 0;
    if (target && name === target) s += 1000;
    else if (target && name && (name.includes(target) || target.includes(name))) s += 600;
    if (wantSub === sub) s += 120;
    if (ep > 0 && count >= ep) s += 80;
    s += Math.min(count, 200) * 0.1;
    return s;
  };
  return [...dubbers].sort((a, b) => score(b) - score(a));
}

function pickBestSource(sources: SourceRow[], ep: number): SourceRow | null {
  const official = sources.filter((s) => isValidOfficialId(s?.id));
  if (!official.length) return null;
  const score = (s: SourceRow): number => {
    const count = sourceEpisodeCount(s);
    const isKodik = /kodik/i.test(String(s.name ?? ''));
    let pts = 0;
    if (ep > 0 && count >= ep) pts += 500;
    if (isKodik) pts += 200;
    pts += Math.min(count, 500) * 0.1;
    return pts;
  };
  official.sort((a, b) => score(b) - score(a));
  return official[0] ?? null;
}

export function clearOfficialHistorySourceCache(): void {
  cache.clear();
  pending.clear();
}

/**
 * Custom sources (e.g. AnimeLib, AnimeGO, etc.) use synthetic IDs >= 900_000_000
 * that the official Anixart API rejects. Resolve an equivalent official source ID
 * (preferring the matching dubber and Kodik) so watch history and episode marks sync.
 */
export async function resolveOfficialHistorySourceId(
  releaseId: number,
  sourceId: number,
  opts?: { dubberName?: string; ep?: number },
): Promise<number | null> {
  const rId = Number(releaseId);
  const sId = Number(sourceId);
  if (!Number.isFinite(rId) || rId <= 0 || !Number.isFinite(sId) || sId <= 0) return null;
  if (!isCustomSourceId(sId)) return sId;

  const dubberName = String(opts?.dubberName ?? '').trim();
  const ep = Number.isFinite(Number(opts?.ep)) && Number(opts?.ep) > 0 ? Math.floor(Number(opts?.ep)) : 0;
  const norm = normalizeName(dubberName);
  const key = `${rId}|${norm}|${ep}`;

  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const inflight = pending.get(key);
  if (inflight) return inflight;

  const task = (async (): Promise<number | null> => {
    try {
      const releaseApi = window.anixApi?.release;
      if (!releaseApi?.getDubbers) return null;
      const res = await releaseApi.getDubbers(rId, true);
      const types = Array.isArray(res?.types)
        ? (res.types as DubberRow[]).filter((d) => isValidOfficialId(d?.id))
        : [];
      if (!types.length) return null;
      const sourcesMap = res?.sources_map && typeof res.sources_map === 'object' ? res.sources_map : {};
      const candidates = rankDubbers(types, dubberName, ep).slice(0, 3);

      for (const dubber of candidates) {
        const mapped = (sourcesMap as Record<string, SourceRow[] | undefined>)[String(dubber.id)];
        let sources: SourceRow[] = Array.isArray(mapped) ? mapped : [];
        if (!sources.length && releaseApi.getDubberSources) {
          const srcRes = await releaseApi.getDubberSources(rId, dubber.id, true);
          sources = Array.isArray(srcRes?.sources) ? (srcRes.sources as SourceRow[]) : [];
        }
        const best = pickBestSource(sources, ep);
        if (best) return Number(best.id);
      }
      return null;
    } catch {
      return null;
    }
  })().then((value) => {
    pending.delete(key);
    if (value !== null) cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
    else cache.set(key, { value: null, expires: Date.now() + 60_000 });
    return value;
  });

  pending.set(key, task);
  return task;
}
