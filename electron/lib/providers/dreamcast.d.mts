export interface DreamCastEpisodeRow {
  position: number;
  url: string;
  downloadHeaders: Record<string, string>;
}

export interface DreamCastDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export declare function decodeDreamcastKeys(playerJsText: string): string[] | null;
export declare function decodeDreamcastPlaylist(
  encoded: string,
  keys: string[] | null,
): Array<{ title?: string; file?: string }>;
export declare function scoreDreamcastRelease(
  item: { russian?: string; original?: string; dateissue?: number | string },
  detail: { titleRu?: string; titleOrig?: string; year?: number | null },
): number;
export declare function searchDreamCastTitles(
  query: string,
  options?: { fetcher?: typeof fetch; signal?: AbortSignal; timeoutMs?: number; throwOnError?: boolean },
): Promise<Array<{ id?: number; russian?: string; original?: string; dateissue?: number | string; url?: string }>>;
export declare function fetchDreamCastEpisodes(
  detailOrPageUrl: string | { titleRu?: string; titleOrig?: string; year?: number | null },
  options?: { fetcher?: typeof fetch; signal?: AbortSignal; timeoutMs?: number; throwOnError?: boolean },
): Promise<DreamCastEpisodeRow[]>;
export declare function resolveDreamCastStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<DreamCastDirectResult>;
export declare function clearDreamCastKeysCache(): void;
