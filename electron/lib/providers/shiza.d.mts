export interface ShizaSearchCard {
  id: string;
  slug: string;
  url: string;
  titleRu: string;
  titleOrig: string;
  poster: string | null;
  year: number | null;
}

export interface ShizaEpisodeRef {
  position: number;
  name: string;
  embedUrl: string;
  iframe: boolean;
  qualities?: Record<string, string>;
}

export interface ShizaTitleDetail {
  url: string;
  titleRu: string;
  titleOrig: string;
  altNames: string[];
  poster: string | null;
  year: number | null;
  episodes: ShizaEpisodeRef[];
}

export interface ShizaMatchResult {
  anime: ShizaSearchCard;
  episodes: ShizaEpisodeRef[];
}

export interface ShizaDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export interface ShizaRequestOptions {
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}

export declare function parseShizaSearchHtml(html: string, baseOrigin?: string): ShizaSearchCard[];
export declare function searchShizaTitles(
  query: string,
  options?: ShizaRequestOptions,
): Promise<ShizaSearchCard[]>;
export declare function scoreShizaMatch(
  cardOrDetail: { titleRu?: string; titleOrig?: string; altNames?: string[]; year?: number | null },
  targetDetail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
): number;
export declare function extractShizaPlayerStreams(
  html: string,
  playerUrl?: string,
): { qualityMap: Record<string, string>; masterUrl: string | null };
export declare function extractShizaPlayerUrl(html: string, pageUrl?: string): string | null;
export declare function parseShizaReleaseHtml(html: string, pageUrl?: string): ShizaTitleDetail;
export declare function fetchShizaTitle(
  pageUrl: string,
  options?: ShizaRequestOptions,
): Promise<ShizaTitleDetail | null>;
export declare function findShizaForRelease(
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: ShizaRequestOptions,
): Promise<ShizaMatchResult | null>;
export declare function fetchShizaEpisodes(
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: ShizaRequestOptions,
): Promise<ShizaEpisodeRef[]>;
export declare function resolveShizaStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<ShizaDirectResult>;
export declare function createShizaClient(options?: {
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
}): {
  search: (query: string, opts?: ShizaRequestOptions) => Promise<ShizaSearchCard[]>;
  getTitle: (pageUrl: string, opts?: ShizaRequestOptions) => Promise<ShizaTitleDetail | null>;
  findForRelease: (
    detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: ShizaRequestOptions,
  ) => Promise<ShizaMatchResult | null>;
  resolveStream: (
    inputUrl: string,
    opts?: {
      fetcher?: typeof fetch;
      registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
      episodePosition?: number;
    },
  ) => Promise<ShizaDirectResult>;
};
