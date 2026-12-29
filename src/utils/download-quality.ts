import { directDownloadUrl, downloadHeaders } from '../../electron/lib/direct-media.mjs';
import { BROWSER_UA, getDynamicMediaHeaders } from '../../electron/lib/source-domains.mjs';
import { qualityChoices, qualityKey } from '../views/Watch/core/quality';
import { isReadyMediaFile, providerMediaHeaders } from '../services/stream-resolve';

export type DownloadFormat = 'direct' | 'hls' | 'dash';
export interface DownloadSource {
  directUrl?: string | null;
  qualityMap?: unknown;
  qualities?: unknown;
  quality?: unknown;
  currentQuality?: string;
  downloadHeaders?: Record<string, string>;
  skip?: unknown;
}
export interface DownloadMedia {
  url: string;
  format: DownloadFormat;
  qualityKey: string;
  qualityMap: Record<string, string>;
  headers: Record<string, string>;
}

type Probe = (input: Pick<DownloadMedia, 'url' | 'headers'>) => Promise<{ qualities: number[] }>;

export function downloadFormat(url: string): DownloadFormat {
  const parsed = new URL(url);
  if (/\.mpd$/i.test(parsed.pathname) || parsed.hash === '#dash.mpd') return 'dash';
  if (/\.m3u8$/i.test(parsed.pathname)) return 'hls';
  if (/\.(mp4|mov|m4v|webm|mkv)$/i.test(parsed.pathname)) return 'direct';
  const type = parsed.searchParams.get('format') || parsed.searchParams.get('fmt') || parsed.searchParams.get('type') || '';
  if (/^(dash|mpd)$/i.test(type)) return 'dash';
  return /^(hls|m3u8)$/i.test(type) ? 'hls' : 'direct';
}

function mediaTarget(raw: unknown) {
  const url = directDownloadUrl(raw);
  if (!url) return '';
  const parsed = new URL(url);
  if (!isReadyMediaFile(url) && downloadFormat(url) === 'direct'
    && (/\.(?:html?|php)$|\/(?:embed|iframe|video_ext|videoembed)(?:\/|\.|$)/i.test(parsed.pathname)
      || /(?:^|\.)(?:alloha\.yani\.tv|kodikplayer\.com|kodik\.info|aniqit\.com|player\.aksor\.tv|youtube\.com)$/i.test(parsed.hostname))) return '';
  return url;
}

/** A short-lived playback ticket is not a usable source, even if its key is a valid height. */
function directChoices(source: DownloadSource) {
  const map: Record<string, string> = {};
  // A verified map is authoritative. Raw provider data can still include rejected variants.
  const verified = source.qualityMap && typeof source.qualityMap === 'object' && Object.keys(source.qualityMap).length;
  for (const [label, value] of Object.entries(qualityChoices(verified ? source.qualityMap : source.qualities))) {
    const target = mediaTarget(value);
    if (target) map[label] = target;
  }
  return qualityChoices(map);
}

function declaredHeight(url: string): string {
  const parsed = new URL(url);
  return qualityKey(parsed.searchParams.get('quality') || parsed.searchParams.get('height'))
    || /(?:^|[_.\/-])(2160|1440|1080|720|576|540|480|360|240)p?(?=[_.\/-]|$)/i.exec(parsed.pathname)?.[1] || '';
}

function sortedHeights(keys: unknown[]): number[] {
  const heights = keys.map(label => Number(qualityKey(label))).filter(n => n >= 100 && n <= 8640);
  return [...new Set(heights)].sort((a, b) => b - a);
}

/** Preserve a master and its alternate audio; only switch URLs for independent renditions. */
export function selectDownloadMedia(source: DownloadSource, preference?: string | number | null): DownloadMedia | null {
  const direct = mediaTarget(source.directUrl);
  const map = directChoices(source);
  if (direct && !Object.values(map).includes(direct)) {
    const declared = qualityKey(source.currentQuality || source.quality) || declaredHeight(direct);
    if (downloadFormat(direct) !== 'direct' && (!declared || declared === 'auto' || map[declared])) map.auto ??= direct;
    else if (declared && declared !== 'auto') map[declared] ??= direct;
  }
  const key = qualityKey(preference) || 'auto';
  const heights = sortedHeights(Object.keys(map));
  const height = key === 'auto' ? heights[0] : heights.find(q => q <= Number(key)) ?? heights.at(-1);
  const master = map.auto && downloadFormat(map.auto) !== 'direct' ? map.auto : '';
  const url = master || (height && map[height]) || direct || map.auto;
  if (!url) return null;
  const headers = downloadHeaders({ 'User-Agent': BROWSER_UA, ...providerMediaHeaders(url), ...getDynamicMediaHeaders(url), ...source.downloadHeaders });
  if (!headers.Origin && headers.Referer) headers.Origin = new URL(headers.Referer).origin;
  return { url, headers, format: downloadFormat(url), qualityKey: key, qualityMap: map };
}

/** Manifest requests are made only by the native download transport, never by the playback proxy. */
export async function availableDownloadHeights(source: DownloadSource, probe?: Probe): Promise<number[]> {
  const media = selectDownloadMedia(source);
  if (!media) return [];
  const heights = sortedHeights(Object.keys(media.qualityMap));
  if (media.format === 'direct' || !probe) return heights;
  try {
    const result = await probe({ url: media.url, headers: media.headers });
    const reported = sortedHeights(Array.isArray(result?.qualities) ? result.qualities : []);
    if (reported.length && media.qualityMap.auto === media.url) return reported;
    return sortedHeights([...reported, ...heights]);
  } catch { return heights; }
}
