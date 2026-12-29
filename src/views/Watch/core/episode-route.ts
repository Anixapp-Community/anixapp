import { episodeDisplayNumber, isUnnumberedEpisodeName, parseEpisodeNumberFromName, type EpisodeLike } from '../../../utils/episode-display';

/** A provider may number the same episode differently, or have a gap in its catalog.
 * Do not substitute episode 1 for an unavailable episode N. */
export function matchEpisode(current: EpisodeLike, original: EpisodeLike[], target: EpisodeLike[], display?: number): number | null {
  const valid = target.filter((r) => Number.isSafeInteger(r.position) && r.position >= 0);
  const label = current.name?.trim().toLowerCase();
  if (label && display == null) {
    const named = valid.filter((row) => row.name?.trim().toLowerCase() === label);
    if (named.length === 1) return named[0].position;
  }
  const number = display ?? episodeDisplayNumber(current, original);
  if (number != null) {
    const hit = valid.find((row) => episodeDisplayNumber(row, valid) === number);
    if (hit) return hit.position;
  }
  if (valid.length === 1 && (number == null || number === 0 || number === 1)
    && (isUnnumberedEpisodeName(valid[0].name) || !valid[0].name || number == null)) return valid[0].position;
  return null;
}

export type EpisodeAddress = {
  releaseId: string; sourceId: string; sourceName: string; dubberId: string; dubberName: string; ep: number;
};

/** A resume record contains both a provider and its raw position. A fallback can
 * change that position, but it must not overwrite progress for a neighboring episode. */
export function remapProgress(origin: EpisodeAddress, active: EpisodeAddress, number?: number,
  positions?: Record<number, number>) {
  if (origin.releaseId !== active.releaseId || origin.ep === active.ep) return null;
  return { origin: { ...origin }, active: { ...active }, number, positions };
}

/** Retain only the numbering, never episode URLs or access headers, across F5. */
export function progressPositions(episodes: EpisodeLike[]): Record<number, number> {
  const positions: Record<number, number> = {};
  for (const row of episodes) {
    const number = episodeDisplayNumber(row, episodes);
    if (number != null) positions[number] = row.position;
  }
  return positions;
}

export function advanceProgress(active: EpisodeAddress, mapping: ReturnType<typeof remapProgress>,
  number: number | undefined, target: EpisodeAddress) {
  if (number == null || !mapping || progressFor(active, mapping) === active) return null;
  const ep = mapping.positions?.[number];
  if (ep == null || !Number.isSafeInteger(ep) || ep < 0) return null;
  return remapProgress({ ...mapping.origin, ep }, target, number, mapping.positions);
}

export function progressFor(active: EpisodeAddress, mapping: ReturnType<typeof remapProgress> | undefined) {
  const target = mapping?.active;
  return target && target.releaseId === active.releaseId && target.sourceId === active.sourceId
    && target.dubberId === active.dubberId && target.ep === active.ep && mapping?.origin?.releaseId === active.releaseId
    && Number.isSafeInteger(mapping.origin.ep) && mapping.origin.ep >= 0 ? mapping.origin : active;
}

/** Without a list, position alone cannot distinguish the two numbering schemes. */
export function verifiesEpisodeName(expected: number | null, actual?: string | null) {
  return expected == null ? isUnnumberedEpisodeName(actual) : parseEpisodeNumberFromName(actual) === expected;
}

export function adjacentEpisode(position: number, list: EpisodeLike[], direction: -1 | 1) {
  const current = list.find(row => row.position === position);
  if (!current) return null;
  const number = episodeDisplayNumber(current, list);
  if (number == null) return null;
  const neighbor = number + direction;
  return list.find(row => row.position !== position && episodeDisplayNumber(row, list) === neighbor)?.position ?? null;
}

/** Bound the entire resolution, including catalog/IPC calls which may not accept an
 * AbortSignal. Callers must also guard late completions by episode generation. */
export async function within<T>(request: PromiseLike<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('media_timeout')), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

/** Re-resolving a signed link must not reset the provider/quality retry budget. */
export class EpisodeRoute {
  private providers = new Set<number>();
  private renditions = new Set<string>();

  constructor(sourceId: number) { this.providers.add(sourceId); }

  tryProvider(id: number) {
    if (this.providers.has(id) || this.providers.size >= 4 || !Number.isSafeInteger(id) || id <= 0) return false;
    this.providers.add(id);
    return true;
  }

  nextQuality(map: Record<string, string>, current: string, url: string) {
    this.renditions.add(current);
    const remaining = Object.fromEntries(Object.entries(map).filter(([label, candidate]) =>
      !this.renditions.has(label) && candidate !== url));
    const next = Object.keys(remaining).sort((a, b) => (Number(b) || 0) - (Number(a) || 0))[0];
    return next && this.renditions.size <= 5 ? { remaining, next } : null;
  }

  switchProvider() { this.renditions.clear(); }
}
