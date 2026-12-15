/** «Продолжить» on a release: the dub and episode the user really watched last, not the last ticked one. */
import { episodeDisplayNumber } from '../utils/episode-display';
import { fetchWatchProgress, isWatchFinished } from './watch-progress';
import { isWebPlatform } from './anixapp-proxy';

export interface ContinueTarget {
  sourceId: number;
  sourceName: string;
  dubberId?: number;
  dubberName?: string;
  episode: number;
  /** «117 серия · AniLibria» */
  label: string;
}

type EpisodeRow = { position: number; name?: string | null };

const CUSTOM_SOURCE_MIN_ID = 10_000_000;
const CUSTOM_DUBBER_MIN_ID = 1_000_000_000;

async function loadEpisodes(releaseId: number, dubberId: number | null, sourceId: number): Promise<EpisodeRow[]> {
  if (dubberId == null) return [];
  try {
    const res = await window.anixApi?.release?.getEpisodes?.(releaseId, dubberId, sourceId);
    return ((res?.episodes ?? []) as EpisodeRow[]).slice().sort((a, b) => a.position - b.position);
  } catch {
    return [];
  }
}

export async function loadContinueTarget(releaseId: number): Promise<ContinueTarget | null> {
  const latest = (await fetchWatchProgress(releaseId))?.[0];
  if (!latest?.source_id) return null;

  let sourceId = latest.source_id;
  let sourceName = latest.source_name ?? '';
  let dubberId = latest.dubber_id ?? null;
  let dubberName = latest.dubber_name ?? undefined;

  // Если прогресс синхронизирован с ПК (кастомный источник вроде AnimeGO/AnimeLib),
  // а на вебе этот источник недоступен — автоматически подбираем официальный источник той же озвучки.
  const isCustomOnWeb = isWebPlatform() && sourceId >= CUSTOM_SOURCE_MIN_ID;
  let episodes = isCustomOnWeb ? [] : await loadEpisodes(releaseId, dubberId, sourceId);

  if (episodes.length === 0 && (isCustomOnWeb || sourceId >= CUSTOM_SOURCE_MIN_ID)) {
    if (dubberId != null && dubberId < CUSTOM_DUBBER_MIN_ID && window.anixApi?.release?.getDubberSources) {
      try {
        const srcRes = await window.anixApi.release.getDubberSources(releaseId, dubberId);
        const officialSources = ((srcRes?.sources ?? []) as Array<{ id: number; name?: string }>)
          .filter((s) => s.id > 0 && s.id < CUSTOM_SOURCE_MIN_ID);
        for (const s of officialSources) {
          const eps = await loadEpisodes(releaseId, dubberId, s.id);
          if (eps.length > 0) {
            sourceId = s.id;
            sourceName = s.name ?? sourceName;
            episodes = eps;
            break;
          }
        }
      } catch {
        /* ignore */
      }
    }
    if (episodes.length === 0) return null;
  }

  let episode = latest.episode_position;
  // Watched to the credits: go on with the next episode, if there is one yet.
  if (isWatchFinished(latest)) {
    episode = episodes.find((e) => e.position > episode)?.position ?? episode;
  }

  const row = episodes.find((e) => e.position === episode);
  const number = episodeDisplayNumber(row ?? { position: episode, name: null }, episodes);
  const episodeLabel = number != null ? `${number} серия` : row?.name?.trim() || `${episode} серия`;
  return {
    sourceId,
    sourceName,
    dubberId: dubberId ?? undefined,
    dubberName,
    episode,
    label: [episodeLabel, dubberName].filter(Boolean).join(' · '),
  };
}
