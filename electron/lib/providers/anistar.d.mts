export interface AniStarSearchCard {
  id: number | string;
  slug: string;
  url: string;
  titleRu: string;
  titleOrig: string;
  poster: string | null;
  year: number | null;
}

export interface AniStarEpisodeRef {
  position: number;
  name: string;
  embedUrl: string;
  iframe: boolean;
  qualities?: Record<string, string>;
  downloadHeaders?: Record<string, string>;
}

export interface AniStarTitleDetail {
  url: string;
  titleRu: string;
  titleOrig: string;
  altNames: string[];
  poster: string | null;
  year: number | null;
  episodes: AniStarEpisodeRef[];
}

export interface AniStarMatchResult {
  anime: AniStarSearchCard;
  episodes: AniStarEpisodeRef[];
}

export interface AniStarDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export interface AniStarRequestOptions {
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}

export declare function parseAniStarSearchHtml(html: string, baseOrigin?: string): AniStarSearchCard[];
export declare function searchAniStarTitles(
  query: string,
  options?: AniStarRequestOptions,
): Promise<AniStarSearchCard[]>;
export declare function scoreAniStarMatch(
  cardOrDetail: { titleRu?: string; titleOrig?: string; altNames?: string[]; year?: number | null },
  targetDetail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
): number;
export declare function extractAniStarPlayerStreams(
  html: string,
  playerUrl?: string,
): { qualityMap: Record<string, string>; masterUrl: string | null; iframeUrl: string | null; playlistUrl: string | null };
export declare function parseAniStarReleaseHtml(html: string, pageUrl?: string): AniStarTitleDetail;
export declare function fetchAniStarTitle(
  pageUrl: string,
  options?: AniStarRequestOptions,
): Promise<AniStarTitleDetail | null>;
export declare function findAniStarForRelease(
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AniStarRequestOptions,
): Promise<AniStarMatchResult | null>;
export declare function fetchAniStarEpisodes(
  detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AniStarRequestOptions,
): Promise<AniStarEpisodeRef[]>;
export declare function resolveAniStarStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<AniStarDirectResult>;
export declare function createAniStarClient(options?: {
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
}): {
  search: (query: string, opts?: AniStarRequestOptions) => Promise<AniStarSearchCard[]>;
  getTitle: (pageUrl: string, opts?: AniStarRequestOptions) => Promise<AniStarTitleDetail | null>;
  findForRelease: (
    detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AniStarRequestOptions,
  ) => Promise<AniStarMatchResult | null>;
  fetchEpisodes: (
    detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AniStarRequestOptions,
  ) => Promise<AniStarEpisodeRef[]>;
  resolveStream: (
    inputUrl: string,
    opts?: {
      fetcher?: typeof fetch;
      registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
      episodePosition?: number;
    },
  ) => Promise<AniStarDirectResult>;
};
