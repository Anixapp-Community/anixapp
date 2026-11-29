export interface SameBandEpisodeRow {
  position: number;
  qualities: Record<string, string>;
  downloadHeaders: Record<string, string>;
}

export interface SameBandDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export declare function sameBandTitleKey(value: string): string;
export declare function parseSameBandSearchHtml(html: string, baseUrl?: string): Array<{ title: string; url: string }>;
export declare function parseSameBandPlaylistRows(
  rows: Array<{ title?: string; file?: string }>,
  playlistUrl?: string,
): SameBandEpisodeRow[];
export declare function searchSameBandTitles(
  query: string,
  options?: { fetcher?: typeof fetch; signal?: AbortSignal; timeoutMs?: number; throwOnError?: boolean },
): Promise<Array<{ title: string; url: string }>>;
export declare function fetchSameBandEpisodes(
  detail: { titleRu?: string; titleOrig?: string; year?: number | null; shikiId?: number },
  options?: { fetcher?: typeof fetch; signal?: AbortSignal; timeoutMs?: number; throwOnError?: boolean },
): Promise<SameBandEpisodeRow[]>;
export declare function resolveSameBandStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
    episodePosition?: number;
  },
): Promise<SameBandDirectResult>;
