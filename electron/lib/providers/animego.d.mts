export interface AnimeGoTitleCard {
  id: number;
  slug: string;
  url: string | null;
  titleRu: string;
  titleOrig: string;
  kind: string | null;
  year: number | null;
}

export interface AnimeGoEpisodeRef {
  position: number;
  name: string;
  embedUrl: string;
}

export interface AnimeGoTranslation {
  providerSlug: 'aniboom';
  translationId: string;
  name: string;
  embedBaseUrl: string;
  episodes: AnimeGoEpisodeRef[];
}

export interface AnimeGoPlayerData {
  episodes: Array<{ position: number; episodeId: string | null; name: string }>;
  translations: AnimeGoTranslation[];
}

export interface AniboomDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export declare function decodeHtmlEntities(value: string): string;
export declare function normalizeTitle(value: string): string;
export declare function parseAnimeGoSearchHtml(html: string, baseOrigin?: string): AnimeGoTitleCard[];
export declare function searchAnimeGoTitles(
  query: string,
  options?: { fetcher?: typeof fetch; signal?: AbortSignal; throwOnError?: boolean },
): Promise<AnimeGoTitleCard[]>;
export declare function scoreAnimeGoMatch(
  card: AnimeGoTitleCard,
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
): number;
export declare function buildAniboomEpisodeUrl(embedBaseUrl: string, episodePosition?: number): string | null;
export declare function parseAnimeGoPlayerHtml(html: string): AnimeGoPlayerData;
export declare function fetchAnimeGoPlayerData(
  animeId: number,
  options?: { fetcher?: typeof fetch; signal?: AbortSignal; throwOnError?: boolean },
): Promise<AnimeGoPlayerData>;
export declare function parseMasterM3u8Variants(
  playlistText: string,
  masterUrl: string,
): { variants: Array<{ height: number; bandwidth: number; url: string }>; hasSeparateAudio: boolean };
export declare function resolveAniboomStream(
  embedUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
  },
): Promise<AniboomDirectResult>;
export declare function findAnimeGoForRelease(
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
  options?: { fetcher?: typeof fetch; throwOnError?: boolean },
): Promise<{
  anime: AnimeGoTitleCard;
  episodes: AnimeGoPlayerData['episodes'];
  translations: AnimeGoTranslation[];
} | null>;
export declare function createAnimeGoClient(options?: {
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
}): {
  search: typeof searchAnimeGoTitles;
  getPlayerData: typeof fetchAnimeGoPlayerData;
  resolveStream: typeof resolveAniboomStream;
  findForRelease: typeof findAnimeGoForRelease;
};
