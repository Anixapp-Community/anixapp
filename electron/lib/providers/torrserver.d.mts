export interface TorrServerStatus {
  ok: boolean;
  version: string | null;
  baseUrl: string;
  error: string | null;
}

export interface TorrentSearchItem {
  title: string;
  magnet: string | null;
  torrentUrl: string | null;
  hash: string | null;
  seeds: number;
  peers: number;
  size: string;
  tracker: string;
  quality: string;
}

export interface TorrServerEpisodeRef {
  id: number | string;
  path: string;
  fileName: string;
  length: number;
  position: number;
  name: string;
  streamUrl: string;
  embedUrl: string;
  iframe: boolean;
  quality: string;
  qualities: Record<string, string>;
  downloadHeaders: Record<string, string>;
  hash?: string | null;
  tracker?: string;
  seeds?: number;
}

export interface TorrServerUploadResult {
  hash: string | null;
  title: string;
  baseUrl: string;
  files: TorrServerEpisodeRef[];
}

export interface TorrServerDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export interface TorrServerTrackerDef {
  id: string;
  name: string;
  baseUrl: string;
  buildPath: (query: string) => string;
}

export interface TorrServerRequestOptions {
  baseUrl?: string;
  trackers?: TorrServerTrackerDef[];
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}

export declare function getTorrServerBaseUrl(overrideUrl?: string): string;
export declare function extractHashFromMagnet(magnet: string): string | null;
export declare function buildTorrServerStreamUrl(
  baseUrl: string,
  hashOrLink: string,
  fileId: number | string,
  fileName?: string,
): string;
export declare function parseTorrentVideoFiles(
  fileStats: Array<{ id?: number | string; Id?: number | string; path?: string; name?: string; Path?: string; length?: number; Length?: number; streamUrl?: string }>,
  hashOrLink: string,
  baseUrl?: string,
  downloadHeaders?: Record<string, string>,
): TorrServerEpisodeRef[];
export declare function checkTorrServerStatus(options?: TorrServerRequestOptions): Promise<TorrServerStatus>;
export declare function uploadTorrentToTorrServer(options?: {
  link?: string;
  title?: string;
  poster?: string;
  save_to_db?: boolean;
  baseUrl?: string;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}): Promise<TorrServerUploadResult | null>;
export declare function parseTrackerSearchResults(
  payloadText: string,
  trackerId: string,
  baseOrigin: string,
): TorrentSearchItem[];
export declare function searchTorrentsForRelease(
  detailOrQuery: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
  options?: TorrServerRequestOptions,
): Promise<TorrentSearchItem[]>;
export declare function fetchTorrServerEpisodes(
  detailOrMagnet: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; poster?: string; magnet?: string; link?: string },
  options?: TorrServerRequestOptions,
): Promise<TorrServerEpisodeRef[]>;
export declare function resolveTorrServerStream(
  inputUrl: string,
  options?: {
    baseUrl?: string;
    title?: string;
    poster?: string;
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<TorrServerDirectResult>;
export declare function createTorrServerClient(options?: {
  baseUrl?: string;
  trackers?: TorrServerTrackerDef[];
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
}): {
  checkStatus: (opts?: TorrServerRequestOptions) => Promise<TorrServerStatus>;
  uploadTorrent: (opts?: {
    link?: string;
    title?: string;
    poster?: string;
    save_to_db?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
    throwOnError?: boolean;
  }) => Promise<TorrServerUploadResult | null>;
  searchTorrents: (
    detailOrQuery: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null },
    opts?: TorrServerRequestOptions,
  ) => Promise<TorrentSearchItem[]>;
  fetchEpisodes: (
    detailOrMagnet: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; poster?: string; magnet?: string; link?: string },
    opts?: TorrServerRequestOptions,
  ) => Promise<TorrServerEpisodeRef[]>;
  resolveStream: (
    inputUrl: string,
    opts?: {
      title?: string;
      poster?: string;
      signal?: AbortSignal;
      timeoutMs?: number;
      episodePosition?: number;
    },
  ) => Promise<TorrServerDirectResult>;
};
