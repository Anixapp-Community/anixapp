import { resolveCdnAssetUrl } from './posterUrl';

let cachedProfileId: number | null = null;

export interface SelfProfileGlobal {
  id?: number;
  login?: string;
  avatar: string | null;
  status?: string;
  is_verified?: boolean;
  badge?: { image_url?: string; name?: string } | null;
  cover?: string | null;
  roles?: { color?: string }[];
}

export async function ensureProfileId(): Promise<number | null> {
  if (typeof cachedProfileId === 'number') return cachedProfileId;
  if (!window.anixApi) return null;
  const selfRes = (await window.anixApi.profile.self()) as Record<string, unknown>;
  const profile = (selfRes?.profile ?? selfRes) as Record<string, unknown>;
  const profileId = profile?.id ?? profile?.['@id'];
  if (typeof profileId === 'number') cachedProfileId = profileId;
  return typeof profileId === 'number' ? profileId : null;
}

export function clearCachedProfileId(): void {
  cachedProfileId = null;
}

/**
 * Свой профиль в window.__anixProfile — его читают миниатюра сайдбара, значки, Anix+, панели.
 * Шлёт anix:profileUpdated; без профиля (гость) сбрасывает значение. Возвращает, найден ли профиль.
 */
export async function loadSelfProfileGlobal(): Promise<boolean> {
  const w = window as unknown as { __anixProfile?: SelfProfileGlobal };
  if (!window.anixApi) return false;
  try {
    const data = (await window.anixApi.profile.self()) as { profile?: Record<string, unknown> } | undefined;
    const profile = data?.profile;
    if (!profile) {
      w.__anixProfile = undefined;
      window.dispatchEvent(new CustomEvent('anix:profileUpdated'));
      return false;
    }
    const pid = profile.id ?? profile['@id'];
    const idNum = typeof pid === 'number' ? pid : Number(pid);
    w.__anixProfile = {
      id: Number.isFinite(idNum) && idNum > 0 ? idNum : undefined,
      login: (profile.login ?? profile.nickname ?? undefined) as string | undefined,
      avatar: profile.avatar ? resolveCdnAssetUrl(String(profile.avatar)) : null,
      status: typeof profile.status === 'string' ? profile.status.trim() : '',
      is_verified: Boolean(profile.is_verified),
      badge: (profile.badge as { image_url?: string; name?: string } | null) ?? null,
      roles: Array.isArray(profile.roles) ? (profile.roles as { color?: string }[]) : undefined,
    };
    window.dispatchEvent(new CustomEvent('anix:profileUpdated'));
    return true;
  } catch {
    return false;
  }
}

/** Локально обновить свой профиль (после смены аватара, ника, значка, статуса, обложки) и разослать anix:profileUpdated. */
export function patchSelfProfileGlobal(patch: Partial<SelfProfileGlobal>): void {
  const w = window as unknown as { __anixProfile?: SelfProfileGlobal };
  if (!w.__anixProfile) return;
  const next: SelfProfileGlobal = { ...w.__anixProfile };
  if ('avatar' in patch) next.avatar = patch.avatar ? resolveCdnAssetUrl(String(patch.avatar)) : null;
  if (typeof patch.login === 'string' && patch.login) next.login = patch.login;
  if ('status' in patch) next.status = typeof patch.status === 'string' ? patch.status.trim() : '';
  if ('is_verified' in patch) next.is_verified = Boolean(patch.is_verified);
  if ('badge' in patch) next.badge = patch.badge ?? null;
  if ('cover' in patch) next.cover = patch.cover ?? null;
  if ('roles' in patch) next.roles = patch.roles;
  w.__anixProfile = next;
  window.dispatchEvent(new CustomEvent('anix:profileUpdated', { detail: patch }));
}
