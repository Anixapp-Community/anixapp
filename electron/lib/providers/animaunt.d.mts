export interface AniMauntSearchCard {
  id: number | string;
  slug: string;
  url: string;
  titleRu: string;
  titleOrig: string;
  poster: string | null;
  year: number | null;
}

export interface AniMauntEpisodeRef {
  position: number;
  name: string;
  embedUrl: string;
  iframe: boolean;
  qualities?: Record<string, string>;
  downloadHeaders?: Record<string, string>;
}

export interface AniMauntTitleDetail {
  url: string;
  titleRu: string;
  titleOrig: string;
  altNames: string[];
  poster: string | null;
  year: number | null;
  episodes: AniMauntEpisodeRef[];
}

export interface AniMauntMatchResult {
  anime: AniMauntSearchCard;
  episodes: AniMauntEpisodeRef[];
}

export interface AniMauntDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export interface AniMauntRequestOptions {
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}

export declare function parseAniMauntSearchHtml(html: string, baseOrigin?: string): AniMauntSearchCard[];
export declare function searchAniMauntTitles(
  query: string,
  options?: AniMauntRequestOptions,
): Promise<AniMauntSearchCard[]>;
export declare function scoreAniMauntMatch(
  cardOrDetail: { titleRu?: string; titleOrig?: string; altNames?: string[]; year?: number | null },
  targetDetail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
): number;
export declare function extractAniMauntPlayerStreams(
  html: string,
  playerUrl?: string,
): { qualityMap: Record<string, string>; masterUrl: string | null; iframeUrl: string | null };
export declare function parseAniMauntReleaseHtml(html: string, pageUrl?: string): AniMauntTitleDetail;
export declare function fetchAniMauntTitle(
  pageUrl: string,
  options?: AniMauntRequestOptions,
): Promise<AniMauntTitleDetail | null>;
export declare function findAniMauntForRelease(
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AniMauntRequestOptions,
): Promise<AniMauntMatchResult | null>;
export declare function fetchAniMauntEpisodes(
  detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AniMauntRequestOptions,
): Promise<AniMauntEpisodeRef[]>;
export declare function resolveAniMauntStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<AniMauntDirectResult>;
export declare function createAniMauntClient(options?: {
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
}): {
  search: (query: string, opts?: AniMauntRequestOptions) => Promise<AniMauntSearchCard[]>;
  getTitle: (pageUrl: string, opts?: AniMauntRequestOptions) => Promise<AniMauntTitleDetail | null>;
  findForRelease: (
    detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AniMauntRequestOptions,
  ) => Promise<AniMauntMatchResult | null>;
  fetchEpisodes: (
    detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AniMauntRequestOptions,
  ) => Promise<AniMauntEpisodeRef[]>;
  resolveStream: (
    inputUrl: string,
    opts?: {
      fetcher?: typeof fetch;
      registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
      episodePosition?: number;
    },
  ) => Promise<AniMauntDirectResult>;
};
