export interface AnimeJoySearchCard {
  id: number | string;
  slug: string;
  url: string;
  titleRu: string;
  titleOrig: string;
  poster: string | null;
  year: number | null;
  isBdRip: boolean;
}

export interface AnimeJoyEpisodeRef {
  position: number;
  name: string;
  embedUrl: string;
  iframe: boolean;
  qualities?: Record<string, string>;
  downloadHeaders?: Record<string, string>;
}

export interface AnimeJoyTitleDetail {
  url: string;
  titleRu: string;
  titleOrig: string;
  altNames: string[];
  poster: string | null;
  year: number | null;
  isBdRip: boolean;
  episodes: AnimeJoyEpisodeRef[];
}

export interface AnimeJoyMatchResult {
  anime: AnimeJoySearchCard;
  episodes: AnimeJoyEpisodeRef[];
}

export interface AnimeJoyDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export interface AnimeJoyRequestOptions {
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}

export declare function parseAnimeJoySearchHtml(html: string, baseOrigin?: string): AnimeJoySearchCard[];
export declare function searchAnimeJoyTitles(
  query: string,
  options?: AnimeJoyRequestOptions,
): Promise<AnimeJoySearchCard[]>;
export declare function scoreAnimeJoyMatch(
  cardOrDetail: { titleRu?: string; titleOrig?: string; altNames?: string[]; year?: number | null; isBdRip?: boolean },
  targetDetail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
): number;
export declare function extractAnimeJoyPlayerStreams(
  html: string,
  playerUrl?: string,
): { qualityMap: Record<string, string>; masterUrl: string | null; iframeUrl: string | null };
export declare function parseAnimeJoyReleaseHtml(html: string, pageUrl?: string): AnimeJoyTitleDetail;
export declare function fetchAnimeJoyTitle(
  pageUrl: string,
  options?: AnimeJoyRequestOptions,
): Promise<AnimeJoyTitleDetail | null>;
export declare function findAnimeJoyForRelease(
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AnimeJoyRequestOptions,
): Promise<AnimeJoyMatchResult | null>;
export declare function fetchAnimeJoyEpisodes(
  detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AnimeJoyRequestOptions,
): Promise<AnimeJoyEpisodeRef[]>;
export declare function resolveAnimeJoyStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<AnimeJoyDirectResult>;
export declare function createAnimeJoyClient(options?: {
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
}): {
  search: (query: string, opts?: AnimeJoyRequestOptions) => Promise<AnimeJoySearchCard[]>;
  getTitle: (pageUrl: string, opts?: AnimeJoyRequestOptions) => Promise<AnimeJoyTitleDetail | null>;
  findForRelease: (
    detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AnimeJoyRequestOptions,
  ) => Promise<AnimeJoyMatchResult | null>;
  fetchEpisodes: (
    detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AnimeJoyRequestOptions,
  ) => Promise<AnimeJoyEpisodeRef[]>;
  resolveStream: (
    inputUrl: string,
    opts?: {
      fetcher?: typeof fetch;
      registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
      episodePosition?: number;
    },
  ) => Promise<AnimeJoyDirectResult>;
};
