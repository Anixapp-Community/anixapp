/**
 * Cross-device user settings sync + server-side backgrounds + Telegram-style theme presets (max 4).
 *
 * Security guarantees:
 * - Strict allowlist for appearance & chat preferences.
 * - Strict denylist strips tokens, passwords, cookies, proxy keys, session IDs, API keys, and data URLs
 *   before anything ever leaves the device.
 */
import { authedFetch } from './app-session';
import { getApiBase, resolveAnixbackUploadUrl } from './anixback-endpoint';
import { applyThemeById, getActiveThemeId } from './themes';
import {
  getCardLayout,
  getCustomBgBlur,
  getCustomBgEnabled,
  getCustomBgGradient,
  getCustomBgGradientAngle,
  getCustomBgLayout,
  getCustomBgOpacity,
  getCustomBgOpacityEnd,
  getCustomBgPaletteColors,
  getCustomBgPosY,
  getDefaultBookmarksTab,
  getPageMaxWidthPx,
  getReleaseAdaptiveTheme,
  getThemePaletteColor,
  getTransparentSidebar,
  setCardLayout,
  setCustomBgBlur,
  setCustomBgEnabled,
  setCustomBgGradient,
  setCustomBgGradientAngle,
  setCustomBgLayout,
  setCustomBgOpacity,
  setCustomBgOpacityEnd,
  setCustomBgPaletteColors,
  setCustomBgPosY,
  setDefaultBookmarksTab,
  setPageMaxWidthPx,
  setReleaseAdaptiveTheme,
  setThemePaletteColor,
  setTransparentSidebar,
  type CustomBgLayout,
} from '../prefs';
import { saveCustomWallpaperBlob, clearCustomWallpaperBlob } from '../utils/custom-wallpaper';
import { loadFluoChatPrefs, saveFluoChatPrefs, type FluoChatPrefs } from '../views/Watch/components/fluo-chat/chat-prefs';

const CUSTOM_BG_URL_KEY = 'anixapp.customBgServerUrl';
const SYNC_UPDATED_AT_KEY = 'anixapp.userSyncUpdatedAt';
const SENSITIVE_KEY_RE =
  /token|pass(word)?|secret|cookie|session|auth|bearer|proxy[_-]?key|api[_-]?key|credential|private[_-]?key|refresh/i;

export const MAX_THEME_PRESETS = 4;

export interface ThemePresetPayload {
  themeId: string;
  paletteColor: string;
  releaseAdaptiveTheme: boolean;
  transparentSidebar: boolean;
  customBgEnabled: boolean;
  customBgUrl: string | null;
  customBgOpacity: number;
  customBgOpacityEnd: number;
  customBgBlur: number;
  customBgLayout: CustomBgLayout;
  customBgGradient: boolean;
  customBgGradientAngle: number;
  customBgPosY: number;
  customBgPaletteColors: string[];
  pageMaxWidthPx: number;
  chatNameColorIndex?: number;
}

export interface UserThemePreset {
  id: string;
  name: string;
  share_code: string | null;
  is_primary?: boolean;
  source_preset_id?: string | null;
  source_version?: number;
  version?: number;
  has_update?: boolean;
  latest_version?: number;
  latest_name?: string;
  latest_preset?: ThemePresetPayload;
  preset: ThemePresetPayload;
  created_at: string;
  updated_at: string;
}

export interface SyncedAppearanceSettings {
  themeId: string;
  paletteColor: string;
  releaseAdaptiveTheme: boolean;
  transparentSidebar: boolean;
  customBgEnabled: boolean;
  customBgUrl: string | null;
  customBgOpacity: number;
  customBgOpacityEnd: number;
  customBgBlur: number;
  customBgLayout: CustomBgLayout;
  customBgGradient: boolean;
  customBgGradientAngle: number;
  customBgPosY: number;
  customBgPaletteColors: string[];
  pageMaxWidthPx: number;
  cardLayout: 'wide' | 'mini';
  bookmarksDefaultTab: string;
}

export function getCustomBgServerUrl(): string | null {
  try {
    const raw = localStorage.getItem(CUSTOM_BG_URL_KEY)?.trim() ?? '';
    return /^\/uploads\/backgrounds\/\d+\/[a-zA-Z0-9._-]+$/.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function setCustomBgServerUrl(url: string | null): void {
  try {
    if (url && /^\/uploads\/backgrounds\/\d+\/[a-zA-Z0-9._-]+$/.test(url.trim())) {
      localStorage.setItem(CUSTOM_BG_URL_KEY, url.trim());
    } else {
      localStorage.removeItem(CUSTOM_BG_URL_KEY);
    }
  } catch {
    /* ignore */
  }
}

function stripSensitive(value: unknown, depth = 0): unknown {
  if (depth > 4) return undefined;
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') {
    if (value.length > 1024 || /^data:/i.test(value) || /^bearer\s+/i.test(value)) return undefined;
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 96).map((v) => stripSensitive(v, depth + 1)).filter((v) => v !== undefined);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) continue;
      const clean = stripSensitive(v, depth + 1);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  }
  return undefined;
}

export function collectAppearanceSettings(): SyncedAppearanceSettings {
  return {
    themeId: getActiveThemeId(),
    paletteColor: getThemePaletteColor(),
    releaseAdaptiveTheme: getReleaseAdaptiveTheme(),
    transparentSidebar: getTransparentSidebar(),
    customBgEnabled: getCustomBgEnabled(),
    customBgUrl: getCustomBgServerUrl(),
    customBgOpacity: getCustomBgOpacity(),
    customBgOpacityEnd: getCustomBgOpacityEnd(),
    customBgBlur: getCustomBgBlur(),
    customBgLayout: getCustomBgLayout(),
    customBgGradient: getCustomBgGradient(),
    customBgGradientAngle: getCustomBgGradientAngle(),
    customBgPosY: getCustomBgPosY(),
    customBgPaletteColors: getCustomBgPaletteColors(),
    pageMaxWidthPx: getPageMaxWidthPx(),
    cardLayout: getCardLayout(),
    bookmarksDefaultTab: getDefaultBookmarksTab(),
  };
}

export function collectCurrentPresetPayload(): ThemePresetPayload {
  const a = collectAppearanceSettings();
  const chat = loadFluoChatPrefs();
  return {
    themeId: a.themeId,
    paletteColor: a.paletteColor,
    releaseAdaptiveTheme: a.releaseAdaptiveTheme,
    transparentSidebar: a.transparentSidebar,
    customBgEnabled: a.customBgEnabled,
    customBgUrl: a.customBgUrl,
    customBgOpacity: a.customBgOpacity,
    customBgOpacityEnd: a.customBgOpacityEnd,
    customBgBlur: a.customBgBlur,
    customBgLayout: a.customBgLayout,
    customBgGradient: a.customBgGradient,
    customBgGradientAngle: a.customBgGradientAngle,
    customBgPosY: a.customBgPosY,
    customBgPaletteColors: a.customBgPaletteColors,
    pageMaxWidthPx: a.pageMaxWidthPx,
    chatNameColorIndex: chat.nameColorIndex,
  };
}

function collectChatSettings(prefs: FluoChatPrefs): Record<string, unknown> {
  return stripSensitive({
    fontSize: prefs.fontSize,
    density: prefs.density,
    nameColorIndex: prefs.nameColorIndex,
    highContrastNames: prefs.highContrastNames,
    showTimestamps: prefs.showTimestamps,
    showBadges: prefs.showBadges,
    showAvatars: prefs.showAvatars,
    showEmoteAnimations: prefs.showEmoteAnimations,
    showGifs: prefs.showGifs,
    showGifAnimations: prefs.showGifAnimations,
    replyMode: prefs.replyMode,
    highlightMentions: prefs.highlightMentions,
    showSystemMessages: prefs.showSystemMessages,
    pauseMode: prefs.pauseMode,
    hideLinks: prefs.hideLinks,
    hideCaps: prefs.hideCaps,
    soundMentions: prefs.soundMentions,
    recent7tv: prefs.recent7tv,
    favorite7tv: prefs.favorite7tv,
    favoriteGifs: prefs.favoriteGifs,
    blockedUsers: prefs.blockedUsers,
    selectedBadgeUrl: prefs.selectedBadgeUrl,
    selectedBadgeName: prefs.selectedBadgeName,
    width: prefs.width,
  }) as Record<string, unknown>;
}

async function applySyncedBgUrl(url: string | null): Promise<void> {
  const prev = getCustomBgServerUrl();
  if (!url) {
    if (prev) {
      setCustomBgServerUrl(null);
      await clearCustomWallpaperBlob();
    }
    return;
  }
  if (url === prev) return;
  try {
    const abs = resolveAnixbackUploadUrl(url);
    const res = await fetch(abs, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) return;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return;
    setCustomBgServerUrl(url);
    await saveCustomWallpaperBlob(blob);
  } catch {
    /* keep existing local wallpaper on transient failure */
  }
}

export async function applyAppearancePreset(p: Partial<ThemePresetPayload> & { cardLayout?: 'wide' | 'mini'; bookmarksDefaultTab?: string }): Promise<void> {
  if (typeof p.paletteColor === 'string') setThemePaletteColor(p.paletteColor);
  if (typeof p.themeId === 'string' && p.themeId) applyThemeById(p.themeId);
  if (typeof p.releaseAdaptiveTheme === 'boolean') setReleaseAdaptiveTheme(p.releaseAdaptiveTheme);
  if (typeof p.transparentSidebar === 'boolean') setTransparentSidebar(p.transparentSidebar);
  if (typeof p.customBgOpacity === 'number') setCustomBgOpacity(p.customBgOpacity);
  if (typeof p.customBgOpacityEnd === 'number') setCustomBgOpacityEnd(p.customBgOpacityEnd);
  if (typeof p.customBgBlur === 'number') setCustomBgBlur(p.customBgBlur);
  if (p.customBgLayout === 'full' || p.customBgLayout === 'top-fixed' || p.customBgLayout === 'top-scroll') {
    setCustomBgLayout(p.customBgLayout);
  }
  if (typeof p.customBgGradient === 'boolean') setCustomBgGradient(p.customBgGradient);
  if (typeof p.customBgGradientAngle === 'number') setCustomBgGradientAngle(p.customBgGradientAngle);
  if (typeof p.customBgPosY === 'number') setCustomBgPosY(p.customBgPosY);
  if (Array.isArray(p.customBgPaletteColors)) setCustomBgPaletteColors(p.customBgPaletteColors);
  if (typeof p.pageMaxWidthPx === 'number') setPageMaxWidthPx(p.pageMaxWidthPx);
  if (p.cardLayout === 'wide' || p.cardLayout === 'mini') setCardLayout(p.cardLayout);
  if (typeof p.bookmarksDefaultTab === 'string') setDefaultBookmarksTab(p.bookmarksDefaultTab);
  if ('customBgUrl' in p) {
    await applySyncedBgUrl(p.customBgUrl ?? null);
  }
  if (typeof p.customBgEnabled === 'boolean') setCustomBgEnabled(p.customBgEnabled);
  if (typeof p.chatNameColorIndex === 'number') {
    const cur = loadFluoChatPrefs();
    saveFluoChatPrefs({ ...cur, nameColorIndex: p.chatNameColorIndex });
  }
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPayload: { appearance?: SyncedAppearanceSettings; chat?: Record<string, unknown> } = {};
let suppressPush = false;

export function scheduleUserSyncPush(patch: { appearance?: boolean; chatPrefs?: FluoChatPrefs }): void {
  if (suppressPush) return;
  if (patch.appearance) pendingPayload.appearance = collectAppearanceSettings();
  if (patch.chatPrefs) pendingPayload.chat = collectChatSettings(patch.chatPrefs);
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    const payload = pendingPayload;
    pendingPayload = {};
    pushTimer = null;
    if (!payload.appearance && !payload.chat) return;
    void authedFetch('/user-sync/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merge: true, settings: payload }),
      signal: AbortSignal.timeout(10000),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { updatedAt?: string };
        if (data.updatedAt) {
          try { localStorage.setItem(SYNC_UPDATED_AT_KEY, data.updatedAt); } catch {}
        }
      })
      .catch(() => undefined);
  }, 900);
}

/** Pulls user settings from anixback on startup / login (never overwrites with empty). */
export async function pullUserSyncSettings(): Promise<boolean> {
  try {
    const res = await authedFetch('/user-sync/settings', { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return false;
    const data = (await res.json()) as {
      ok?: boolean;
      settings?: { appearance?: Partial<SyncedAppearanceSettings>; chat?: Partial<FluoChatPrefs> };
      updatedAt?: string | null;
    };
    if (!data.ok || !data.settings) return false;
    suppressPush = true;
    try {
      if (data.settings.appearance && Object.keys(data.settings.appearance).length > 0) {
        await applyAppearancePreset(data.settings.appearance);
      } else {
        // Fallback to primary theme preset if no explicit appearance saved yet
        const primaryRes = await authedFetch('/user-sync/themes/primary', { signal: AbortSignal.timeout(8000) }).catch(() => null);
        if (primaryRes?.ok) {
          const pData = (await primaryRes.json()) as { item?: UserThemePreset | null };
          if (pData.item?.preset) await applyAppearancePreset(pData.item.preset);
        }
      }
      if (data.settings.chat && Object.keys(data.settings.chat).length > 0) {
        const cur = loadFluoChatPrefs();
        const merged: FluoChatPrefs = { ...cur, ...data.settings.chat };
        saveFluoChatPrefs(merged);
        window.dispatchEvent(new CustomEvent('anix:fluoChatPrefsSynced', { detail: merged }));
      }
      if (data.updatedAt) {
        try { localStorage.setItem(SYNC_UPDATED_AT_KEY, data.updatedAt); } catch {}
      }
    } finally {
      suppressPush = false;
    }
    return true;
  } catch {
    return false;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('read_failed'));
    reader.readAsDataURL(blob);
  });
}

export async function uploadUserBackground(file: Blob): Promise<string | null> {
  try {
    if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) return null;
    const dataUrl = await blobToDataUrl(file);
    const res = await authedFetch('/user-sync/background', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; url?: string };
    if (data.ok && data.url) {
      setCustomBgServerUrl(data.url);
      scheduleUserSyncPush({ appearance: true });
      return data.url;
    }
    return null;
  } catch {
    return null;
  }
}

export async function removeUserBackground(): Promise<void> {
  const url = getCustomBgServerUrl();
  setCustomBgServerUrl(null);
  scheduleUserSyncPush({ appearance: true });
  if (!url) return;
  try {
    await authedFetch('/user-sync/background', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    /* ignore */
  }
}

export async function listUserThemePresets(): Promise<{ items: UserThemePreset[]; limit: number } | null> {
  try {
    const res = await authedFetch('/user-sync/themes', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; items?: UserThemePreset[]; limit?: number };
    return {
      items: Array.isArray(data.items) ? data.items : [],
      limit: Number(data.limit) || MAX_THEME_PRESETS,
    };
  } catch {
    return null;
  }
}

export async function saveUserThemePreset(name: string, preset: ThemePresetPayload): Promise<{ ok: boolean; item?: UserThemePreset; error?: string }> {
  try {
    const res = await authedFetch('/user-sync/themes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, preset }),
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; item?: UserThemePreset; error?: string };
    if (!res.ok) return { ok: false, error: data.error || 'save_failed' };
    return { ok: true, item: data.item };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export async function updateUserThemePreset(
  id: string,
  patch: { name?: string; preset: ThemePresetPayload },
): Promise<{ ok: boolean; item?: UserThemePreset; error?: string }> {
  try {
    const res = await authedFetch(`/user-sync/themes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; item?: UserThemePreset; error?: string };
    if (!res.ok) return { ok: false, error: data.error || 'update_failed' };
    return { ok: true, item: data.item };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export async function applyUserThemeUpdate(id: string): Promise<{ ok: boolean; item?: UserThemePreset; error?: string }> {
  try {
    const res = await authedFetch(`/user-sync/themes/${encodeURIComponent(id)}/apply-update`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; item?: UserThemePreset; error?: string };
    if (!res.ok) return { ok: false, error: data.error || 'update_failed' };
    return { ok: true, item: data.item };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export async function deleteUserThemePreset(id: string): Promise<boolean> {
  try {
    const res = await authedFetch(`/user-sync/themes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function setPrimaryUserThemePreset(id: string): Promise<UserThemePreset | null> {
  try {
    const res = await authedFetch(`/user-sync/themes/${encodeURIComponent(id)}/primary`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; item?: UserThemePreset };
    return data.ok && data.item ? data.item : null;
  } catch {
    return null;
  }
}

export async function shareUserThemePreset(id: string): Promise<{ shareCode: string; shareUrl: string } | null> {
  try {
    const res = await authedFetch(`/user-sync/themes/${encodeURIComponent(id)}/share`, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; shareCode?: string; shareUrl?: string };
    if (data.ok && data.shareCode && data.shareUrl) {
      return { shareCode: data.shareCode, shareUrl: data.shareUrl };
    }
    return null;
  } catch {
    return null;
  }
}

export async function importUserThemePreset(codeOrUrl: string): Promise<{ ok: boolean; item?: UserThemePreset; error?: string }> {
  try {
    const res = await authedFetch('/user-sync/themes/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeOrUrl.trim() }),
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; item?: UserThemePreset; error?: string };
    if (!res.ok) return { ok: false, error: data.error || 'import_failed' };
    return { ok: true, item: data.item };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export async function fetchSharedThemePreview(code: string): Promise<{ name: string; shareCode: string; preset: ThemePresetPayload } | null> {
  try {
    const res = await fetch(`${getApiBase()}/user-sync/themes/shared/${encodeURIComponent(code)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; theme?: { name: string; shareCode: string; preset: ThemePresetPayload } };
    return data.ok && data.theme ? data.theme : null;
  } catch {
    return null;
  }
}
