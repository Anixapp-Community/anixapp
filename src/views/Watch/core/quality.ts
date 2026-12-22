export function qualityKey(raw: unknown): string {
  const key = String(raw ?? '').trim().toLowerCase();
  if (key === 'auto' || key === 'авто') return 'auto';
  if (key === '4k' || key === 'uhd') return '2160';
  if (key === 'fullhd' || key === 'fhd') return '1080';
  if (key === 'hd') return '720';
  return /^(?:\d{2,5}x|q)?([1-9]\d{2,3})p?$/.exec(key)?.[1] ?? '';
}

/** Never offer multiple buttons for the same master playlist. The engine
 * exposes its actual levels, including variants with separate audio. */
export function qualityChoices(...maps: unknown[]): Record<string, string> {
  const urls: Record<string, string> = {};
  for (const map of maps) {
    if (!map || typeof map !== 'object') continue;
    for (const [label, raw] of Object.entries(map)) {
      const row = Array.isArray(raw) ? raw[0] : raw;
      const key = qualityKey(row?.height ?? row?.quality ?? row?.label ?? label);
      const url = typeof row === 'string' ? row : row?.url ?? row?.src ?? row?.href;
      if (!key || typeof url !== 'string' || !/^(?:https?:\/\/|anix-stream:|anix-local:|\/)/i.test(url.trim())) continue;
      urls[key] ??= url.trim().replace(/^\/\//, 'https://');
    }
  }
  const seen = new Map<string, string>();
  for (const [key, url] of Object.entries(urls)) {
    const previous = seen.get(url);
    if (previous) {
      delete urls[key];
      delete urls[previous];
      urls.auto ??= url;
    } else seen.set(url, key);
  }
  return urls;
}

export function currentRendition(map: Record<string, string>, url: string, preferred?: unknown): string {
  const key = qualityKey(preferred);
  if (map[key]) return key;
  return Object.keys(map).find((q) => map[q] === url)
    ?? (map.auto ? 'auto' : Object.keys(map).sort((a, b) => Number(b) - Number(a))[0] ?? '');
}
