import { SHADER_VERSION, tiers, type Profile, type Rating } from './policy';

const cacheKey = 'anix:anime4k:profiles';
export const retestKey = 'anix:anime4k:retest';
const limit = 24;
let volatile: Profile[] = [];
let unsaved = false;

function entries(): Profile[] {
  // Quota errors can leave getItem working but returning the pre-overload profile.
  if (unsaved) return volatile;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(cacheKey) || '[]');
    if (Array.isArray(parsed)) return parsed.filter(p => p && typeof p.key === 'string').slice(0, limit);
  } catch { /* Private browsing can disable localStorage. */ }
  return volatile;
}

function valid(value: Rating | undefined): value is Rating {
  if (!value) return false;
  if (value.status === 'unknown' || value.status === 'unavailable') return value.ms == null || Number.isFinite(value.ms);
  return ['excellent', 'medium', 'heavy'].includes(value.status) && Number.isFinite(value.ms) && value.ms! >= 0;
}

/** Never let a cached record override capability checks on the live adapter. */
export function restore(profile: Profile): Profile {
  const saved = entries().find(p => p.key === profile.key);
  if (!saved) return profile;
  if (saved.ceiling === null || (saved.ceiling && tiers.includes(saved.ceiling))) profile.ceiling = saved.ceiling;
  for (const tier of tiers) {
    const row = saved.ratings?.[tier];
    if (profile.ratings[tier].status !== 'unavailable' && valid(row)) profile.ratings[tier] = { ...row };
    if (profile.ceiling === null || (profile.ceiling && tiers.indexOf(tier) < tiers.indexOf(profile.ceiling))) {
      profile.ratings[tier].status = 'unavailable';
    }
  }
  return profile;
}

export function save(profile: Profile): void {
  volatile = [profile, ...entries().filter(p => p.key !== profile.key)].slice(0, limit);
  try {
    localStorage.setItem(cacheKey, JSON.stringify(volatile));
    unsaved = false;
  } catch { unsaved = true; }
}

export function lastDimensions(): Profile['dims'] | undefined {
  const dims = entries().find(p => p.key.startsWith(`${SHADER_VERSION}|`))?.dims;
  if (!dims || ![dims.input, dims.target].every(size => size && [size.width, size.height].every(n => Number.isInteger(n) && n >= 2 && n <= 3840))) return;
  if (dims.target.width > dims.input.width * 2 || dims.target.height > dims.input.height * 2) return;
  return dims;
}
