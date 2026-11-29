export type AniDubPlayerType = 'anidub' | 'kodik' | 'sibnet' | 'external';

export interface AniDubSearchCard {
  id: number | string;
  slug: string;
  url: string;
  titleRu: string;
  titleOrig: string;
  poster: string | null;
  year: number | null;
}

export interface AniDubEpisodePlayerOption {
  playerType: AniDubPlayerType;
  embedUrl: string;
  iframe: boolean;
}

export interface AniDubEpisodeRef {
  position: number;
  name: string;
  embedUrl: string;
  playerType: AniDubPlayerType;
  iframe: boolean;
  qualities?: Record<string, string>;
  players?: AniDubEpisodePlayerOption[];
  downloadHeaders?: Record<string, string>;
}

export interface AniDubTitleDetail {
  url: string;
  titleRu: string;
  titleOrig: string;
  altNames: string[];
  poster: string | null;
  year: number | null;
  episodes: AniDubEpisodeRef[];
}

export interface AniDubMatchResult {
  anime: AniDubSearchCard;
  episodes: AniDubEpisodeRef[];
}

export interface AniDubDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export interface AniDubRequestOptions {
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}

export declare function detectAniDubPlayerType(url: string): AniDubPlayerType;
export declare function parseAniDubSearchHtml(html: string, baseOrigin?: string): AniDubSearchCard[];
export declare function searchAniDubTitles(
  query: string,
  options?: AniDubRequestOptions,
): Promise<AniDubSearchCard[]>;
export declare function scoreAniDubMatch(
  cardOrDetail: { titleRu?: string; titleOrig?: string; altNames?: string[]; year?: number | null },
  targetDetail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
): number;
export declare function extractAniDubPlayerStreams(
  html: string,
  playerUrl?: string,
): { qualityMap: Record<string, string>; masterUrl: string | null; iframeUrl: string | null; playerType: AniDubPlayerType };
export declare function parseAniDubReleaseHtml(html: string, pageUrl?: string): AniDubTitleDetail;
export declare function fetchAniDubTitle(
  pageUrl: string,
  options?: AniDubRequestOptions,
): Promise<AniDubTitleDetail | null>;
export declare function findAniDubForRelease(
  detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AniDubRequestOptions,
): Promise<AniDubMatchResult | null>;
export declare function fetchAniDubEpisodes(
  detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
  options?: AniDubRequestOptions,
): Promise<AniDubEpisodeRef[]>;
export declare function resolveAniDubStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    resolveExternalEmbed?: (url: string) => Promise<AniDubDirectResult>;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<AniDubDirectResult>;
export declare function createAniDubClient(options?: {
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
  resolveExternalEmbed?: (url: string) => Promise<AniDubDirectResult>;
}): {
  search: (query: string, opts?: AniDubRequestOptions) => Promise<AniDubSearchCard[]>;
  getTitle: (pageUrl: string, opts?: AniDubRequestOptions) => Promise<AniDubTitleDetail | null>;
  findForRelease: (
    detail: { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AniDubRequestOptions,
  ) => Promise<AniDubMatchResult | null>;
  fetchEpisodes: (
    detailOrPageUrl: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; shikiId?: number },
    opts?: AniDubRequestOptions,
  ) => Promise<AniDubEpisodeRef[]>;
  resolveStream: (
    inputUrl: string,
    opts?: {
      fetcher?: typeof fetch;
      registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
      resolveExternalEmbed?: (url: string) => Promise<AniDubDirectResult>;
      signal?: AbortSignal;
      timeoutMs?: number;
      episodePosition?: number;
    },
  ) => Promise<AniDubDirectResult>;
};
