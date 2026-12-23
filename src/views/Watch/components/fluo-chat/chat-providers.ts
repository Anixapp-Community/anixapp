/**
 * 7TV global emotes & GIPHY GIF search helpers for Fluo Chat.
 * Both gracefully degrade on network errors.
 */

export interface SevenTvEmote {
  id: string;
  name: string;
  url: string;
  animated: boolean;
}

export interface GiphyItem {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
}

const SEVEN_TV_GLOBAL_URL = 'https://7tv.io/v3/emote-sets/global';
const SEVEN_TV_GQL_URL = 'https://7tv.io/v3/gql';
let sevenTvCache: SevenTvEmote[] | null = null;
let sevenTvPromise: Promise<SevenTvEmote[]> | null = null;
let sevenTvMap = new Map<string, SevenTvEmote>();

function registerSevenTvEmotes(list: SevenTvEmote[]): void {
  for (const item of list) {
    if (!sevenTvMap.has(item.name)) sevenTvMap.set(item.name, item);
  }
}

export const SEVEN_TV_TOKEN_RE = /\[7tv:([A-Za-z0-9]{20,32})\]/g;

export function formatSevenTvToken(id: string): string {
  return `[7tv:${id}]`;
}

export function sevenTvUrlById(id: string): string {
  return `https://cdn.7tv.app/emote/${encodeURIComponent(id)}/2x.webp`;
}

export function getSevenTvEmoteMap(): Map<string, SevenTvEmote> {
  return sevenTvMap;
}

export async function loadSevenTvGlobalEmotes(): Promise<SevenTvEmote[]> {
  if (sevenTvCache && sevenTvCache.length > 0) return sevenTvCache;
  if (sevenTvPromise) return sevenTvPromise;

  sevenTvPromise = (async () => {
    try {
      const res = await fetch(SEVEN_TV_GLOBAL_URL, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        emotes?: Array<{
          id?: string;
          name?: string;
          data?: {
            animated?: boolean;
            host?: { url?: string; files?: Array<{ name?: string; format?: string }> };
          };
        }>;
      };
      const list: SevenTvEmote[] = [];
      for (const e of data.emotes ?? []) {
        const id = String(e?.id ?? '').trim();
        const name = String(e?.name ?? '').trim();
        if (!id || !name) continue;
        const rawHost = String(e?.data?.host?.url ?? '').trim();
        const host = rawHost.startsWith('//') ? `https:${rawHost}` : rawHost;
        if (!host) continue;
        const url = `${host}/2x.webp`;
        list.push({ id, name, url, animated: !!e?.data?.animated });
      }
      sevenTvCache = list;
      registerSevenTvEmotes(list);
      return list;
    } catch {
      return [];
    } finally {
      sevenTvPromise = null;
    }
  })();

  return sevenTvPromise;
}

export async function searchSevenTvEmotes(query: string, limit = 60): Promise<SevenTvEmote[]> {
  const q = query.trim();
  if (!q) return loadSevenTvGlobalEmotes();
  const gql = `query SearchEmotes($query: String!, $limit: Int!, $page: Int!) {
    emotes(query: $query, limit: $limit, page: $page, sort: { value: "popularity", order: DESCENDING }) {
      items {
        id
        name
        animated
        host { url }
      }
    }
  }`;
  try {
    const res = await fetch(SEVEN_TV_GQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gql, variables: { query: q, limit, page: 1 } }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        emotes?: {
          items?: Array<{ id?: string; name?: string; animated?: boolean; host?: { url?: string } }>;
        };
      };
    };
    const list: SevenTvEmote[] = [];
    for (const e of json.data?.emotes?.items ?? []) {
      const id = String(e?.id ?? '').trim();
      const name = String(e?.name ?? '').trim();
      const rawHost = String(e?.host?.url ?? '').trim();
      const host = rawHost.startsWith('//') ? `https:${rawHost}` : rawHost;
      if (!id || !name || !host) continue;
      list.push({ id, name, url: `${host}/2x.webp`, animated: !!e?.animated });
    }
    registerSevenTvEmotes(list);
    return list;
  } catch {
    return [];
  }
}

export function getGiphyApiKey(): string {
  try {
    return String(import.meta.env.VITE_GIPHY_API_KEY ?? '').trim();
  } catch {
    return '';
  }
}

export async function searchGiphyGifs(query: string, limit = 24): Promise<GiphyItem[]> {
  const key = getGiphyApiKey();
  if (!key) return [];
  const q = query.trim();
  const endpoint = q
    ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=${limit}&rating=pg-13&lang=ru`
    : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(key)}&limit=${limit}&rating=pg-13`;

  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        title?: string;
        images?: {
          fixed_width_small?: { url?: string };
          fixed_width?: { url?: string };
          original?: { url?: string };
        };
      }>;
    };
    const out: GiphyItem[] = [];
    for (const item of json.data ?? []) {
      const id = String(item?.id ?? '').trim();
      const previewUrl = item?.images?.fixed_width_small?.url || item?.images?.fixed_width?.url || '';
      const url = item?.images?.fixed_width?.url || item?.images?.original?.url || previewUrl;
      if (!id || !url) continue;
      out.push({
        id,
        title: String(item?.title ?? 'GIF'),
        previewUrl,
        url,
      });
    }
    return out;
  } catch {
    return [];
  }
}
