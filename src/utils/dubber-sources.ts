/** Источники озвучки: официальный список + скрытые из episode/updates. */

export type DubberSourceRef = { id: number; name: string; episodes_count?: number; max_quality?: number; quality?: unknown };

export function sourcePlayerLabel(name: string, dubberName = ''): string {
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const player = normalize(name);
  if (/^(?:studiomir|студиямир|tsmplayer|tsm)$/.test(player)) return 'TSM';
  if (/^(?:aniliberty|anilibrty|liberty)$/.test(player)) return 'Liberty';
  if (/^(?:anilibria(?:tv)?|libria)$/.test(player)) {
    return /^(?:aniliberty|anilibrty)$/.test(normalize(dubberName)) ? 'Liberty' : 'Libria';
  }
  return name;
}

/** Сообщение, когда у озвучки нет рабочей серии / источника. */
export const NO_EPISODE_PICK_OTHER_DUB = 'Серии нет. Выберите другую озвучку';

/** Anixart помечает мёртвые источники в имени, например «Источник 3 (не работает)». */
export function isUnusableSourceName(name: string | null | undefined): boolean {
  return /не\s*работает/i.test(String(name ?? ''));
}

type EpisodeUpdateLike = {
  last_episode_source_update_id?: number;
  last_episode_source_update_name?: string;
  last_episode_type_update_id?: number;
};

type ReleaseApi = {
  getDubberSources?: (
    releaseId: number,
    dubberId: number,
    officialOnly?: boolean | 'preview',
  ) => Promise<{ sources?: DubberSourceRef[] }>;
  getEpisodeUpdates?: (
    releaseId: number,
    page?: number,
  ) => Promise<{
    content?: EpisodeUpdateLike[];
    total_page_count?: number;
  }>;
};

const TTL_MS = 5 * 60 * 1000;
const updatesCache = new Map<number, { at: number; rows: EpisodeUpdateLike[] }>();
const pendingLists = new Map<string, Promise<DubberSourceRef[]>>();
const sourcesCache = new Map<string, { at: number; sources: DubberSourceRef[] }>();

function releaseApi(api?: ReleaseApi): ReleaseApi | undefined {
  return api ?? (typeof window !== 'undefined' ? window.anixApi?.release : undefined);
}

function cacheKey(releaseId: number, dubberId: number): string {
  return `${releaseId}:${dubberId}`;
}

function asSource(idRaw: unknown, nameRaw: unknown): DubberSourceRef | null {
  const id = typeof idRaw === 'number' ? idRaw : Number(idRaw);
  if (!Number.isFinite(id) || id <= 0) return null;
  const name = String(nameRaw ?? '').trim() || `Источник ${id}`;
  if (isUnusableSourceName(name)) return null;
  return { id, name };
}

function episodeCount(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return raw != null && Number.isFinite(n) ? n : null;
}

/**
 * Anixart отдаёт пустые источники (например Sibnet у AniDUB с episodes_count: 0)
 * раньше рабочих. Непустые ставим первыми, пустые отбрасываем, если есть альтернатива.
 */
function preferNonEmpty(sources: DubberSourceRef[]): DubberSourceRef[] {
  const nonEmpty = sources.filter((s) => s.episodes_count !== 0);
  return nonEmpty.length > 0 ? nonEmpty : sources;
}

/** Synchronously reads preloaded sources for a dubber (0ms, no spinner). */
export function peekDubberSourcesCache(releaseId: number, dubberId: number): DubberSourceRef[] {
  if (!Number.isFinite(releaseId) || releaseId <= 0 || !Number.isFinite(dubberId) || dubberId <= 0) {
    return [];
  }
  const cached = sourcesCache.get(cacheKey(releaseId, dubberId));
  if (!cached || Date.now() - cached.at >= TTL_MS) return [];
  return cached.sources.filter((s) => !isUnusableSourceName(s.name));
}

/** Preloads `sources_map` returned by backend `/api/releases/:id/dubbers` so dubber badges & clicks are 0ms instant. */
export function primeDubberSourcesCache(
  releaseId: number,
  sourcesMap: Record<string, Array<Record<string, unknown>>> | null | undefined,
): void {
  if (!sourcesMap || !Number.isFinite(releaseId) || releaseId <= 0) return;
  const now = Date.now();
  for (const [rawId, rawList] of Object.entries(sourcesMap)) {
    const dubberId = Number(rawId);
    if (!Number.isFinite(dubberId) || dubberId <= 0 || !Array.isArray(rawList)) continue;
    const parsed = preferNonEmpty(
      rawList
        .map((s): DubberSourceRef | null => {
          const src = asSource(s.id, s.name);
          const count = episodeCount(s.episodes_count);
          return src
            ? { ...src, episodes_count: count ?? undefined, max_quality: s.max_quality as number | undefined, quality: s.quality }
            : null;
        })
        .filter((s): s is DubberSourceRef => s != null),
    );
    if (parsed.length > 0) {
      const key = cacheKey(releaseId, dubberId);
      pendingLists.delete(key); // an older single-dubber request must not overwrite an enriched snapshot
      sourcesCache.set(key, { at: now, sources: parsed });
    }
  }
}

export function invalidateDubberSourcesCache(releaseId?: number): void {
  if (releaseId != null && Number.isFinite(releaseId) && releaseId > 0) {
    updatesCache.delete(releaseId);
    const prefix = `${releaseId}:`;
    for (const key of pendingLists.keys()) {
      if (key.startsWith(prefix)) pendingLists.delete(key);
    }
    for (const key of sourcesCache.keys()) {
      if (key.startsWith(prefix)) sourcesCache.delete(key);
    }
    return;
  }
  updatesCache.clear();
  sourcesCache.clear();
  pendingLists.clear();
}

async function loadEpisodeUpdates(api: ReleaseApi, releaseId: number): Promise<EpisodeUpdateLike[]> {
  const hit = updatesCache.get(releaseId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;
  if (!api.getEpisodeUpdates) return [];

  const rows: EpisodeUpdateLike[] = [];
  const first = await api.getEpisodeUpdates(releaseId, 0);
  rows.push(...(first?.content ?? []));
  const pages = Math.min(Number(first?.total_page_count) || 1, 5);
  for (let page = 1; page < pages; page++) {
    const next = await api.getEpisodeUpdates(releaseId, page);
    rows.push(...(next?.content ?? []));
  }
  updatesCache.set(releaseId, { at: Date.now(), rows });
  return rows;
}

function sourcesFromUpdates(rows: EpisodeUpdateLike[], dubberId: number): DubberSourceRef[] {
  const found = new Map<number, DubberSourceRef>();
  for (const row of rows) {
    const typeId = Number(row.last_episode_type_update_id);
    if (typeId !== dubberId) continue;
    const src = asSource(row.last_episode_source_update_id, row.last_episode_source_update_name);
    if (src) found.set(src.id, src);
  }
  return [...found.values()];
}

/**
 * Официальный `episode/{release}/{type}` иногда пустой, хотя озвучка есть в списке
 * (Anixart прячет источники вроде «Источник N (не работает)»).
 * Тогда берём source id из episode/updates.
 */
export async function listPlayableDubberSources(
  releaseId: number,
  dubberId: number,
  api?: ReleaseApi,
  officialOnly: boolean | 'preview' = false,
): Promise<DubberSourceRef[]> {
  const release = releaseApi(api);
  if (!release?.getDubberSources) return [];
  if (!Number.isFinite(releaseId) || releaseId <= 0 || !Number.isFinite(dubberId) || dubberId <= 0) {
    return [];
  }

  const key = cacheKey(releaseId, dubberId);
  const cached = sourcesCache.get(key);
  if (officialOnly !== true && cached && Date.now() - cached.at < TTL_MS) {
    return cached.sources.filter((s) => !isUnusableSourceName(s.name));
  }

  if (officialOnly) return fetchSourceList(release, releaseId, dubberId, officialOnly);
  const pending = pendingLists.get(key);
  if (pending) return pending;
  const task = fetchSourceList(release, releaseId, dubberId, false);
  pendingLists.set(key, task);
  try {
    const rows = await task;
    if (rows.length && pendingLists.get(key) === task) sourcesCache.set(key, { at: Date.now(), sources: rows });
    return rows;
  } finally {
    if (pendingLists.get(key) === task) pendingLists.delete(key);
  }
}

async function fetchSourceList(
  release: ReleaseApi, releaseId: number, dubberId: number, officialOnly: boolean | 'preview',
): Promise<DubberSourceRef[]> {
  let official: DubberSourceRef[] = [];
  try {
    const res = await release.getDubberSources!(releaseId, dubberId, officialOnly);
    official = preferNonEmpty(
      (res?.sources ?? [])
        .map((s): DubberSourceRef | null => {
          const src = asSource(s.id, s.name);
          const count = episodeCount(s.episodes_count);
          return src ? { ...src, episodes_count: count ?? undefined, max_quality: s.max_quality, quality: s.quality } : null;
        })
        .filter((s): s is DubberSourceRef => s != null),
    );
  } catch {
    official = [];
  }
  if (officialOnly || official.length) return official;

  let hidden: DubberSourceRef[] = [];
  try {
    hidden = sourcesFromUpdates(await loadEpisodeUpdates(release, releaseId), dubberId);
  } catch {
    hidden = [];
  }
  return hidden;
}
