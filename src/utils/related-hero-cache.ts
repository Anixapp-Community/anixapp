import { resolveCdnAssetUrl } from './posterUrl';

export interface RelatedHeroInfo {
  id: number;
  name: string;
  description: string;
  image: string;
  releaseCount: number;
}

const cache = new Map<number, RelatedHeroInfo>();

export function parseRelatedHeroInfo(
  raw: unknown,
  fallbackId?: number,
  fallbackCount?: number,
): RelatedHeroInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = Number(obj.id ?? fallbackId ?? 0);
  const name = String(obj.name_ru || obj.name || '').trim();
  const description = String(obj.description || '').trim();
  const rawImg = typeof obj.image === 'string' && obj.image.trim() ? obj.image.trim() : '';
  const image = rawImg ? resolveCdnAssetUrl(rawImg) : '';
  const releaseCount = Number(obj.release_count ?? fallbackCount ?? 0) || 0;
  if (!name && !description && !image) return null;
  return {
    id: Number.isFinite(id) ? id : 0,
    name,
    description,
    image,
    releaseCount,
  };
}

export function rememberRelatedHeroInfo(
  raw: unknown,
  fallbackId?: number,
  fallbackCount?: number,
): RelatedHeroInfo | null {
  const parsed = parseRelatedHeroInfo(raw, fallbackId, fallbackCount);
  if (!parsed || parsed.id <= 0) return parsed;
  const prev = cache.get(parsed.id);
  const merged: RelatedHeroInfo = {
    id: parsed.id,
    name: parsed.name || prev?.name || '',
    description: parsed.description || prev?.description || '',
    image: parsed.image || prev?.image || '',
    releaseCount: parsed.releaseCount || prev?.releaseCount || 0,
  };
  cache.set(parsed.id, merged);
  return merged;
}

export function getRelatedHeroInfo(relatedId: number): RelatedHeroInfo | null {
  return cache.get(relatedId) ?? null;
}
