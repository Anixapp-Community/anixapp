import type {
  ApiBulletin,
  ApiBulletinAction,
  ApiBulletinButton,
  ApiBulletinStroke,
  ApiBulletinTheme,
} from '../types/api';
import { mapAnixartAppUrlToInternalPath } from '../utils/external-link';
import { focusFeedChannel } from '../stores/feed-focus';

const DISMISSED_STORAGE_KEY = 'anixapp:dismissed-bulletins';
const MAX_DISMISSED_RECORDS = 50;
const MIN_REFRESH_MS = 30_000;
const DEFAULT_REFRESH_MS = 60_000;

export const BULLETIN_ACTION = {
  DIALOG: 1,
  TOAST: 2,
  RELEASE: 3,
  COLLECTION: 4,
  LINK: 5,
  DISMISS: 6,
  APP_ICON: 7,
} as const;

let cachedBulletins: ApiBulletin[] | null = null;
let cachedAt = 0;
let cacheTtlMs = DEFAULT_REFRESH_MS;
let cachedAuthKey = '';
let inflight: Promise<ApiBulletin[]> | null = null;

function trimOrNull(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  return s.length > 0 ? s : null;
}

function finiteOrNull(val: unknown): number | null {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function normalizeAction(raw: unknown): ApiBulletinAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const type = Number(o.type);
  if (!Number.isInteger(type) || type < 1 || type > 7) return null;
  const value = trimOrNull(o.value) ?? '';
  return { type, value };
}

function normalizeButton(raw: unknown): ApiBulletinButton | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const text = trimOrNull(o.text);
  const action = normalizeAction(o.action);
  if (!text || !action) return null;
  const rawStyle = trimOrNull(o.style);
  const style: 'filled' | 'tonal' | 'text' =
    rawStyle === 'tonal' || rawStyle === 'text' ? rawStyle : 'filled';
  return {
    text,
    style,
    action,
    color_light: trimOrNull(o.color_light),
    color_dark: trimOrNull(o.color_dark),
    text_color_light: trimOrNull(o.text_color_light),
    text_color_dark: trimOrNull(o.text_color_dark),
  };
}

function normalizeTheme(raw: unknown): ApiBulletinTheme | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  return {
    theme_enabled: o.theme_enabled !== false,
    theme_gradient_start_color: trimOrNull(o.theme_gradient_start_color),
    theme_gradient_end_color: trimOrNull(o.theme_gradient_end_color),
    theme_gradient_angle: trimOrNull(o.theme_gradient_angle),
    theme_icon_res_name: trimOrNull(o.theme_icon_res_name),
    theme_icon_url: trimOrNull(o.theme_icon_url),
    theme_icon_color: trimOrNull(o.theme_icon_color),
    theme_icon_alpha: finiteOrNull(o.theme_icon_alpha),
    theme_icon_density: trimOrNull(o.theme_icon_density),
    theme_icon_size: trimOrNull(o.theme_icon_size),
    theme_animation_enabled: o.theme_animation_enabled === true,
    theme_animation_speed: trimOrNull(o.theme_animation_speed),
    theme_background_url: trimOrNull(o.theme_background_url),
    theme_background_mode: trimOrNull(o.theme_background_mode),
    theme_background_alpha: finiteOrNull(o.theme_background_alpha),
  };
}

function normalizeStroke(raw: unknown): ApiBulletinStroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const width = clamp(finiteOrNull(o.width) ?? 0, 0, 12);
  if (width <= 0) return null;
  const rawStyle = trimOrNull(o.style);
  const style: 'solid' | 'dashed' | 'dotted' =
    rawStyle === 'dashed' || rawStyle === 'dotted' ? rawStyle : 'solid';
  return {
    width,
    color: trimOrNull(o.color),
    color_end: trimOrNull(o.color_end),
    angle: trimOrNull(o.angle),
    style,
    dash: clamp(finiteOrNull(o.dash) ?? 8, 0.5, 96),
    gap: clamp(finiteOrNull(o.gap) ?? 4, 0.5, 96),
  };
}

export function normalizeBulletin(raw: unknown): ApiBulletin | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = Number(o.id);
  const title = trimOrNull(o.title);
  const text = trimOrNull(o.text);
  if (!Number.isFinite(id) || id <= 0) return null;
  if (!title && !text) return null;

  let icon: ApiBulletin['icon'] = null;
  if (o.icon && typeof o.icon === 'object') {
    const ic = o.icon as Record<string, unknown>;
    const url = trimOrNull(ic.url);
    if (url) {
      const tint = ic.tint !== false;
      const badge = tint && ic.badge !== false;
      icon = { url, tint, badge };
    }
  }

  const rawSurface = trimOrNull(o.surface);
  const surface = rawSurface === 'solid' || rawSurface === 'outline' ? rawSurface : 'tonal';
  const rawSurfaceDark = trimOrNull(o.surface_dark);
  const surface_dark =
    rawSurfaceDark === 'tonal' || rawSurfaceDark === 'solid' || rawSurfaceDark === 'outline'
      ? rawSurfaceDark
      : null;

  const buttons = Array.isArray(o.buttons)
    ? o.buttons.map(normalizeButton).filter((b): b is ApiBulletinButton => b !== null).slice(0, 2)
    : [];

  const dismissHoursRaw = Number(o.dismiss_hours);
  const dismiss_hours = Number.isFinite(dismissHoursRaw) && dismissHoursRaw > 0
    ? Math.floor(dismissHoursRaw)
    : null;

  const endsAtRaw = Number(o.ends_at);
  const ends_at = Number.isFinite(endsAtRaw) && endsAtRaw > 0 ? Math.floor(endsAtRaw) : null;

  return {
    id,
    title,
    text,
    icon,
    accent_light: trimOrNull(o.accent_light),
    accent_dark: trimOrNull(o.accent_dark),
    title_color_light: trimOrNull(o.title_color_light),
    title_color_dark: trimOrNull(o.title_color_dark),
    text_color_light: trimOrNull(o.text_color_light),
    text_color_dark: trimOrNull(o.text_color_dark),
    surface,
    surface_dark,
    theme: normalizeTheme(o.theme),
    theme_dark: normalizeTheme(o.theme_dark),
    stroke: normalizeStroke(o.stroke),
    stroke_dark: normalizeStroke(o.stroke_dark),
    action: normalizeAction(o.action),
    buttons,
    dismissible: o.dismissible !== false,
    dismiss_hours,
    ends_at,
  };
}

function readDismissedMap(): Map<number, number> {
  const map = new Map<number, number>();
  try {
    const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return map;
    for (const part of raw.split(';')) {
      const [idStr, expStr] = part.split(':');
      const id = Number(idStr);
      const exp = Number(expStr);
      if (Number.isFinite(id) && Number.isFinite(exp)) {
        map.set(id, exp);
      }
    }
  } catch { /* ignore */ }
  return map;
}

function writeDismissedMap(map: Map<number, number>): void {
  try {
    const now = Date.now();
    const entries = [...map.entries()]
      .filter(([, exp]) => exp > now)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_DISMISSED_RECORDS);
    const serialized = entries.map(([id, exp]) => `${id}:${exp}`).join(';');
    localStorage.setItem(DISMISSED_STORAGE_KEY, serialized);
  } catch { /* ignore */ }
}

export function dismissBulletin(bulletin: ApiBulletin): void {
  const now = Date.now();
  const map = readDismissedMap();
  const expiresAt =
    bulletin.dismiss_hours && bulletin.dismiss_hours > 0
      ? now + bulletin.dismiss_hours * 3_600_000
      : Number.MAX_SAFE_INTEGER;
  map.set(bulletin.id, expiresAt);
  writeDismissedMap(map);
}

export function filterActiveBulletins(list: ApiBulletin[]): ApiBulletin[] {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const dismissed = readDismissedMap();

  // Android Bulletins.java возвращает первый активный бюллетень,
  // но фильтрация возвращает упорядоченный список активных.
  return list.filter((b) => {
    if (b.ends_at != null && nowSec >= b.ends_at) return false;
    const dismissedUntil = dismissed.get(b.id);
    if (dismissedUntil != null && nowMs < dismissedUntil) return false;
    return true;
  });
}

export function invalidateBulletinsCache(): void {
  cachedBulletins = null;
  cachedAt = 0;
}

export async function fetchActiveBulletins(opts?: {
  force?: boolean;
  authKey?: string;
}): Promise<ApiBulletin[]> {
  const force = opts?.force === true;
  const authKey = opts?.authKey ?? '';
  const now = Date.now();

  if (
    !force
    && cachedBulletins
    && cachedAuthKey === authKey
    && now - cachedAt < cacheTtlMs
  ) {
    return filterActiveBulletins(cachedBulletins);
  }

  if (inflight && !force && cachedAuthKey === authKey) {
    const list = await inflight;
    return filterActiveBulletins(list);
  }

  cachedAuthKey = authKey;

  const task = (async (): Promise<ApiBulletin[]> => {
    try {
      const api = window.anixApi?.config;
      if (!api) return [];

      let rawList: unknown[] | null = null;
      let refreshSec: number | null = null;

      if (typeof api.bulletins === 'function') {
        const res = await api.bulletins();
        if (Array.isArray(res?.bulletins)) {
          rawList = res.bulletins;
        }
        const rs = Number(res?.refresh_seconds);
        if (Number.isFinite(rs) && rs > 0) {
          refreshSec = rs;
        }
      }

      if (!rawList && typeof api.toggles === 'function') {
        const toggles = await api.toggles();
        if (Array.isArray(toggles?.bulletins)) {
          rawList = toggles.bulletins;
        }
      }

      const normalized = (rawList ?? [])
        .map(normalizeBulletin)
        .filter((b): b is ApiBulletin => b !== null);

      cachedBulletins = normalized;
      cachedAt = Date.now();
      cacheTtlMs = Math.max(MIN_REFRESH_MS, (refreshSec ?? 60) * 1000);
      return normalized;
    } catch {
      return cachedBulletins ?? [];
    } finally {
      inflight = null;
    }
  })();

  inflight = task;
  const list = await task;
  return filterActiveBulletins(list);
}

/**
 * Преобразует `anixart://...` и официальные URL контента Anixart во внутренний путь приложения.
 * Возвращает `null`, если ссылку нужно открыть как веб-страницу (например, Итоги года).
 */
export function resolveBulletinInternalPath(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (/^anixart:\/\//i.test(trimmed)) {
    const release = trimmed.match(/^anixart:\/\/release\?id=(\d+)/i);
    if (release) return `/release/${release[1]}`;
    const collection = trimmed.match(/^anixart:\/\/collection\?id=(\d+)/i);
    if (collection) return `/collection/${collection[1]}`;
    const profile = trimmed.match(/^anixart:\/\/profile\?id=(\d+)/i);
    if (profile) return `/profile/${profile[1]}`;
    const article = trimmed.match(/^anixart:\/\/article\?id=(\d+)/i);
    if (article) return `/article/${article[1]}`;
    const channel = trimmed.match(/^anixart:\/\/channel\?id=(\d+)/i);
    if (channel) {
      focusFeedChannel(Number(channel[1]));
      return '/feed';
    }
    return null;
  }

  return mapAnixartAppUrlToInternalPath(trimmed);
}

export function normalizeBulletinWebUrl(rawUrl: string): string | null {
  const s = rawUrl.trim();
  if (!s || s.startsWith('#') || s.startsWith('/')) return null;
  const candidate = s.startsWith('//')
    ? `https:${s}`
    : /^[a-z][a-z0-9+.-]*:/i.test(s)
      ? s
      : `https://${s}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href;
  } catch {
    return null;
  }
}
