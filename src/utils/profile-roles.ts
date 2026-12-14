export interface ProfileRoleItem {
  id?: number;
  name: string;
  color: string;
  count?: number;
}

const STORAGE_KEY = 'anixapp.rolesDirectory.v1';
const DISCOVERY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SCAN_ID = 120;
const STOP_AFTER_EMPTY_STREAK = 16;

interface StoredDirectory {
  updatedAt: number;
  scannedAt?: number;
  roles: Array<{ id: number; name: string; color: string; count?: number }>;
}

const roleMap = new Map<number, ProfileRoleItem & { id: number }>();
let storageLoaded = false;
let lastScannedAt = 0;

/**
 * Нормализует цвет роли из API Anixart.
 * В API `role.color` часто приходит без `#` (например `"e91e63"`) или в Android ARGB (`"ffe91e63"`).
 */
export function normalizeRoleColor(raw?: string | number | null): string {
  if (raw == null) return '#888888';
  const s = String(raw).trim();
  if (!s) return '#888888';
  if (/^(rgb|hsl)a?\(/i.test(s)) return s;
  const clean = s.startsWith('#') ? s.slice(1) : s;
  if (/^[0-9a-f]{6}$/i.test(clean)) return `#${clean}`;
  if (/^[0-9a-f]{3}$/i.test(clean)) return `#${clean}`;
  // Android AARRGGBB → берём последние 6 символов RRGGBB
  if (/^[0-9a-f]{8}$/i.test(clean)) return `#${clean.slice(2)}`;
  return '#888888';
}

export function rolePillStyle(color?: string | null): string {
  const c = normalizeRoleColor(color);
  return `--role-color:${c};`;
}

function ensureLoaded() {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<StoredDirectory>;
    lastScannedAt = Number(parsed?.scannedAt ?? 0) || 0;
    if (Array.isArray(parsed?.roles)) {
      for (const r of parsed.roles) {
        const id = Number(r?.id);
        const name = typeof r?.name === 'string' ? r.name.trim() : '';
        if (!Number.isFinite(id) || id <= 0 || !name) continue;
        roleMap.set(id, {
          id,
          name,
          color: normalizeRoleColor(r.color),
          count: typeof r.count === 'number' && r.count > 0 ? r.count : undefined,
        });
      }
    }
  } catch {
    // ignore corrupted cache
  }
}

function persistDirectory() {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload: StoredDirectory = {
      updatedAt: Date.now(),
      scannedAt: lastScannedAt || undefined,
      roles: getKnownRoles().filter((r): r is ProfileRoleItem & { id: number } => typeof r.id === 'number' && r.id > 0),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

export function rememberRole(role: ProfileRoleItem): void {
  ensureLoaded();
  const id = Number(role.id);
  const name = role.name.trim();
  if (!Number.isFinite(id) || id <= 0 || !name) return;
  const color = normalizeRoleColor(role.color);
  const prev = roleMap.get(id);
  const nextCount = typeof role.count === 'number' && role.count > 0 ? role.count : prev?.count;
  if (prev && prev.name === name && prev.color === color && prev.count === nextCount) return;
  roleMap.set(id, { id, name, color, count: nextCount });
  persistDirectory();
}

export function rememberRoleCount(roleId: number, count: number): void {
  ensureLoaded();
  const prev = roleMap.get(roleId);
  if (!prev || !Number.isFinite(count) || count < 0 || prev.count === count) return;
  roleMap.set(roleId, { ...prev, count });
  persistDirectory();
}

export function parseProfileRoles(raw: unknown): ProfileRoleItem[] {
  if (!Array.isArray(raw)) return [];
  ensureLoaded();
  const out: ProfileRoleItem[] = [];
  let dirty = false;
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const rawId = Number(obj.id ?? obj['@id']);
    const id = Number.isFinite(rawId) && rawId > 0 ? rawId : undefined;
    const color = normalizeRoleColor(obj.color as string | undefined);
    const parsed: ProfileRoleItem = { id, name, color };
    out.push(parsed);
    if (id) {
      const prev = roleMap.get(id);
      if (!prev || prev.name !== name || prev.color !== color) {
        roleMap.set(id, { id, name, color, count: prev?.count });
        dirty = true;
      }
    }
  }
  if (dirty) persistDirectory();
  return out;
}

export function getKnownRoles(): Array<ProfileRoleItem & { id: number }> {
  ensureLoaded();
  return Array.from(roleMap.values()).sort((a, b) => a.id - b.id);
}

export function isRoleDiscoveryFresh(): boolean {
  ensureLoaded();
  return lastScannedAt > 0 && Date.now() - lastScannedAt < DISCOVERY_TTL_MS && roleMap.size > 0;
}

let activeDiscoveryPromise: Promise<Array<ProfileRoleItem & { id: number }>> | null = null;

/**
 * Сканирует существующие роли Anixart через `GET /role/all/0/{role_id}` (с ограничением параллельности),
 * собирая все роли из ответов. Кешируется в localStorage на 24 часа.
 */
export async function discoverAllRoles(options?: {
  force?: boolean;
  onUpdate?: (roles: Array<ProfileRoleItem & { id: number }>) => void;
}): Promise<Array<ProfileRoleItem & { id: number }>> {
  ensureLoaded();
  const force = !!options?.force;
  if (!force && isRoleDiscoveryFresh()) {
    const known = getKnownRoles();
    options?.onUpdate?.(known);
    return known;
  }
  if (activeDiscoveryPromise && !force) {
    const res = await activeDiscoveryPromise;
    options?.onUpdate?.(res);
    return res;
  }

  const getRoleUsers = typeof window !== 'undefined' ? window.anixApi?.profile?.getRoleUsers : undefined;
  if (!getRoleUsers) return getKnownRoles();

  const run = async (): Promise<Array<ProfileRoleItem & { id: number }>> => {
    let nextId = 1;
    let emptyStreak = 0;
    let stop = false;
    const CONCURRENCY = 4;

    const worker = async () => {
      while (!stop) {
        const id = nextId++;
        if (id > MAX_SCAN_ID) {
          stop = true;
          return;
        }
        try {
          const data = await getRoleUsers(id, 0);
          const content = Array.isArray(data?.content) ? data.content : [];
          const totalCount = Number(data?.total_count ?? content.length) || content.length;

          if (!content.length) {
            if (id >= 25) {
              emptyStreak += 1;
              if (emptyStreak >= STOP_AFTER_EMPTY_STREAK) stop = true;
            }
            continue;
          }

          emptyStreak = 0;
          let matchedOwn = false;
          for (const user of content) {
            const roles = parseProfileRoles((user as Record<string, unknown>)?.roles);
            for (const r of roles) {
              if (r.id === id) {
                matchedOwn = true;
                rememberRoleCount(id, totalCount);
              }
            }
          }
          if (matchedOwn) {
            options?.onUpdate?.(getKnownRoles());
          }
        } catch {
          // Игнорируем единичные ошибки, чтобы не прерывать сканирование
          if (id >= 25) {
            emptyStreak += 1;
            if (emptyStreak >= STOP_AFTER_EMPTY_STREAK) stop = true;
          }
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    lastScannedAt = Date.now();
    persistDirectory();
    const finalRoles = getKnownRoles();
    options?.onUpdate?.(finalRoles);
    return finalRoles;
  };

  activeDiscoveryPromise = run().finally(() => {
    activeDiscoveryPromise = null;
  });
  return activeDiscoveryPromise;
}
