export interface TelegramChannelEntry {
  channel: string;
  studioName: string;
}

export interface TelegramPostItem {
  id: string;
  channel: string;
  postId: string | null;
  url: string;
  videoUrl: string | null;
  embedUrl: string;
  poster: string | null;
  title: string;
  text: string;
  episode: number | null;
  quality: string;
  studioName?: string;
}

export interface TelegramEpisodeRef {
  position: number;
  name: string;
  embedUrl: string;
  videoUrl: string | null;
  poster: string | null;
  channel: string;
  studioName: string;
  iframe: boolean;
  quality: string;
  qualities?: Record<string, string>;
  downloadHeaders: Record<string, string>;
}

export interface TelegramDirectResult {
  directUrl: string | null;
  quality: string | null;
  qualityMap: Record<string, string>;
  downloadHeaders: Record<string, string>;
  skip: null;
  error: string | null;
}

export interface TelegramRequestOptions {
  channel?: string;
  channels?: string[];
  channelMap?: Record<string, string | TelegramChannelEntry>;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  throwOnError?: boolean;
}

export declare const TELEGRAM_STUDIO_CHANNELS: Readonly<Record<string, TelegramChannelEntry>>;
export declare function resolveTelegramChannel(
  studioOrDubber: string,
  customMap?: Record<string, string | TelegramChannelEntry>,
): TelegramChannelEntry | null;
export declare function parseTelegramEpisodeNumber(text: string): number | null;
export declare function parseTelegramChannelHtml(
  html: string,
  channel: string,
  baseOrigin?: string,
): TelegramPostItem[];
export declare function searchTelegramTitles(
  query: string,
  options?: TelegramRequestOptions,
): Promise<TelegramPostItem[]>;
export declare function fetchTelegramEpisodes(
  detailOrChannel: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; channel?: string },
  options?: TelegramRequestOptions,
): Promise<TelegramEpisodeRef[]>;
export declare function resolveTelegramStream(
  inputUrl: string,
  options?: {
    fetcher?: typeof fetch;
    registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
  },
): Promise<TelegramDirectResult>;
export declare function createTelegramClient(options?: {
  fetcher?: typeof fetch;
  registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
  channelMap?: Record<string, string | TelegramChannelEntry>;
}): {
  search: (query: string, opts?: TelegramRequestOptions) => Promise<TelegramPostItem[]>;
  fetchEpisodes: (
    detail: string | { title?: string; titleOrig?: string; titleRu?: string; year?: number | null; channel?: string },
    opts?: TelegramRequestOptions,
  ) => Promise<TelegramEpisodeRef[]>;
  resolveStream: (
    inputUrl: string,
    opts?: {
      fetcher?: typeof fetch;
      registerDynamicHost?: (url: string, headers: Record<string, string>) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ) => Promise<TelegramDirectResult>;
};
