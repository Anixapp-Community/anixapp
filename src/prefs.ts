import { isTvMode } from './platform/tv';
import {
  SIDEBAR_NAV_IDS,
  SIDEBAR_NAV_ITEMS,
  type SidebarNavId,
} from './constants/sidebar-nav';

export type CardLayout = 'wide' | 'mini';

export type BookmarksTabId =
  | 'collections'
  | 'history'
  | 'votes'
  | 'favorites'
  | 'watching'
  | 'planned'
  | 'completed'
  | 'on_hold'
  | 'dropped';

const CARD_LAYOUT_KEY = 'anixapp.cardLayout';
const BOOKMARKS_DEFAULT_TAB_KEY = 'anixapp.bookmarksDefaultTab';
const RELEASE_FRIENDS_SORT_KEY = 'anixapp.releaseFriendsSort';
const RELEASE_FRIENDS_LAYOUT_KEY = 'anixapp.releaseFriendsLayout';

export type ReleaseFriendsSort = 'status' | 'nickname';
export type ReleaseFriendsLayout = 'grid' | 'mini';

const BOOKMARKS_TAB_IDS: readonly BookmarksTabId[] = [
  'watching',
  'planned',
  'completed',
  'on_hold',
  'dropped',
  'collections',
  'history',
  'votes',
  'favorites',
];

export const DEFAULT_BOOKMARKS_TAB: BookmarksTabId = 'collections';

export function isBookmarksTabId(value: string | null | undefined): value is BookmarksTabId {
  return !!value && (BOOKMARKS_TAB_IDS as readonly string[]).includes(value);
}

export function resolveBookmarksTab(value: string | null | undefined): BookmarksTabId {
  return isBookmarksTabId(value) ? value : DEFAULT_BOOKMARKS_TAB;
}

export function getDefaultBookmarksTab(): BookmarksTabId {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return DEFAULT_BOOKMARKS_TAB;
  }
  return resolveBookmarksTab(window.localStorage.getItem(BOOKMARKS_DEFAULT_TAB_KEY));
}

export function setDefaultBookmarksTab(tabId: string): BookmarksTabId {
  const next = resolveBookmarksTab(tabId);
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return next;
  window.localStorage.setItem(BOOKMARKS_DEFAULT_TAB_KEY, next);
  window.dispatchEvent(new CustomEvent('anix:bookmarksDefaultTabChanged', { detail: { tabId: next } }));
  return next;
}

export function getCardLayout(): CardLayout {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return 'wide';
  }
  const stored = window.localStorage.getItem(CARD_LAYOUT_KEY);
  return stored === 'mini' ? 'mini' : 'wide';
}

export function setCardLayout(layout: CardLayout): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  window.localStorage.setItem(CARD_LAYOUT_KEY, layout);
  window.dispatchEvent(new CustomEvent('anix:cardLayoutChanged', { detail: { layout } }));
}

export function getReleaseFriendsSort(): ReleaseFriendsSort {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return 'status';
  }
  return window.localStorage.getItem(RELEASE_FRIENDS_SORT_KEY) === 'nickname'
    ? 'nickname'
    : 'status';
}

export function setReleaseFriendsSort(sort: ReleaseFriendsSort): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  window.localStorage.setItem(RELEASE_FRIENDS_SORT_KEY, sort);
  window.dispatchEvent(new CustomEvent('anix:releaseFriendsSortChanged', { detail: { sort } }));
}

export function getReleaseFriendsLayout(): ReleaseFriendsLayout {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return 'grid';
  }
  return window.localStorage.getItem(RELEASE_FRIENDS_LAYOUT_KEY) === 'mini'
    ? 'mini'
    : 'grid';
}

export function setReleaseFriendsLayout(layout: ReleaseFriendsLayout): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  window.localStorage.setItem(RELEASE_FRIENDS_LAYOUT_KEY, layout);
  window.dispatchEvent(new CustomEvent('anix:releaseFriendsLayoutChanged', { detail: { layout } }));
}

const SCHEDULE_PANEL_WIDTH_KEY = 'anixapp.schedulePanelWidth';
const PROFILE_PANEL_WIDTH_KEY = 'anixapp.profilePanelWidth';
const SETTINGS_PANEL_WIDTH_KEY = 'anixapp.settingsPanelWidth';
const COMMENTS_PANEL_WIDTH_KEY = 'anixapp.commentsPanelWidth';
const WATCH_PANEL_WIDTH_KEY = 'anixapp.watchPanelWidth';

/** Дефолты: 22rem / 26rem / 30rem при 16px root */
export const DEFAULT_SCHEDULE_PANEL_WIDTH_PX = 352;
export const DEFAULT_PROFILE_PANEL_WIDTH_PX = 416;
export const DEFAULT_COMMENTS_PANEL_WIDTH_PX = 480;
export const DEFAULT_WATCH_PANEL_WIDTH_PX = 620;
export const SIDEBAR_PANEL_WIDTH_MIN_PX = 380;
export const SIDEBAR_PANEL_WIDTH_MAX_PX = 720;
export const WATCH_PANEL_WIDTH_MAX_PX = 1120;

function readPanelWidthPx(key: string, fallback: number): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return clampSidebarPanelWidthPx(fallback);
  }
  const stored = window.localStorage.getItem(key);
  // `Number(null)` — это 0, поэтому без проверки на пустое значение дефолт никогда не применялся.
  if (stored == null || stored.trim() === '') return clampSidebarPanelWidthPx(fallback);
  const raw = Number(stored);
  if (!Number.isFinite(raw)) return clampSidebarPanelWidthPx(fallback);
  return clampSidebarPanelWidthPx(raw);
}

export function clampSidebarPanelWidthPx(widthPx: number): number {
  const max =
    typeof window !== 'undefined'
      ? Math.min(SIDEBAR_PANEL_WIDTH_MAX_PX, Math.max(SIDEBAR_PANEL_WIDTH_MIN_PX, window.innerWidth - 96))
      : SIDEBAR_PANEL_WIDTH_MAX_PX;
  return Math.round(Math.min(max, Math.max(SIDEBAR_PANEL_WIDTH_MIN_PX, widthPx)));
}

export function getSchedulePanelWidthPx(): number {
  return readPanelWidthPx(SCHEDULE_PANEL_WIDTH_KEY, DEFAULT_SCHEDULE_PANEL_WIDTH_PX);
}

export function setSchedulePanelWidthPx(widthPx: number): number {
  const next = clampSidebarPanelWidthPx(widthPx);
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return next;
  window.localStorage.setItem(SCHEDULE_PANEL_WIDTH_KEY, String(next));
  return next;
}

export function getProfilePanelWidthPx(): number {
  return readPanelWidthPx(PROFILE_PANEL_WIDTH_KEY, DEFAULT_PROFILE_PANEL_WIDTH_PX);
}

export function getSettingsPanelWidthPx(): number {
  return readPanelWidthPx(SETTINGS_PANEL_WIDTH_KEY, SIDEBAR_PANEL_WIDTH_MAX_PX);
}

export function setSettingsPanelWidthPx(widthPx: number): number {
  const next = clampSidebarPanelWidthPx(widthPx);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(SETTINGS_PANEL_WIDTH_KEY, String(next));
  }
  return next;
}

export function setProfilePanelWidthPx(widthPx: number): number {
  const next = clampSidebarPanelWidthPx(widthPx);
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return next;
  window.localStorage.setItem(PROFILE_PANEL_WIDTH_KEY, String(next));
  return next;
}

export function getCommentsPanelWidthPx(): number {
  return readPanelWidthPx(COMMENTS_PANEL_WIDTH_KEY, DEFAULT_COMMENTS_PANEL_WIDTH_PX);
}

export function setCommentsPanelWidthPx(widthPx: number): number {
  const next = clampSidebarPanelWidthPx(widthPx);
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return next;
  window.localStorage.setItem(COMMENTS_PANEL_WIDTH_KEY, String(next));
  return next;
}

export function clampWatchPanelWidthPx(widthPx: number): number {
  const max =
    typeof window !== 'undefined'
      ? Math.min(WATCH_PANEL_WIDTH_MAX_PX, Math.max(SIDEBAR_PANEL_WIDTH_MIN_PX, window.innerWidth - 96))
      : WATCH_PANEL_WIDTH_MAX_PX;
  return Math.round(Math.min(max, Math.max(SIDEBAR_PANEL_WIDTH_MIN_PX, widthPx)));
}

export function getWatchPanelWidthPx(): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return clampWatchPanelWidthPx(DEFAULT_WATCH_PANEL_WIDTH_PX);
  }
  const stored = window.localStorage.getItem(WATCH_PANEL_WIDTH_KEY);
  if (stored == null || stored.trim() === '') return clampWatchPanelWidthPx(DEFAULT_WATCH_PANEL_WIDTH_PX);
  const raw = Number(stored);
  if (!Number.isFinite(raw)) return clampWatchPanelWidthPx(DEFAULT_WATCH_PANEL_WIDTH_PX);
  return clampWatchPanelWidthPx(raw);
}

export function setWatchPanelWidthPx(widthPx: number): number {
  const next = clampWatchPanelWidthPx(widthPx);
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return next;
  window.localStorage.setItem(WATCH_PANEL_WIDTH_KEY, String(next));
  return next;
}

const SCHEDULE_INFO_DISMISSED_KEY = 'anixapp.scheduleInfoDismissed';
const RELEASE_ADAPTIVE_THEME_KEY = 'anixapp.releaseAdaptiveTheme';
const THEME_PALETTE_COLOR_KEY = 'anixapp.themePaletteColor';
const TRANSPARENT_SIDEBAR_KEY = 'anixapp.transparentSidebar';
const CUSTOM_BG_ENABLED_KEY = 'anixapp.customBgEnabled';
const CUSTOM_BG_OPACITY_KEY = 'anixapp.customBgOpacity';
const CUSTOM_BG_OPACITY_END_KEY = 'anixapp.customBgOpacityEnd';
const CUSTOM_BG_BLUR_KEY = 'anixapp.customBgBlur';
const CUSTOM_BG_HIDE_ON_RELEASE_KEY = 'anixapp.customBgHideOnRelease';
const CUSTOM_BG_AUTO_COLOR_KEY = 'anixapp.customBgAutoColor';
const CUSTOM_BG_EXTRACTED_COLOR_KEY = 'anixapp.customBgExtractedColor';
const CUSTOM_BG_PALETTE_COLORS_KEY = 'anixapp.customBgPaletteColors';
const CUSTOM_BG_LAYOUT_KEY = 'anixapp.customBgLayout';
const CUSTOM_BG_GRADIENT_KEY = 'anixapp.customBgGradient';
const CUSTOM_BG_GRADIENT_ANGLE_KEY = 'anixapp.customBgGradientAngle';
const CUSTOM_BG_POS_Y_KEY = 'anixapp.customBgPosY';
const PAGE_MAX_WIDTH_KEY = 'anixapp.pageMaxWidthPx';

export const DEFAULT_PAGE_MAX_WIDTH_PX = 1100;
export const PAGE_MAX_WIDTH_MIN_PX = 1000;
export const PAGE_MAX_WIDTH_MAX_PX = 2500;

export type CustomBgLayout = 'full' | 'top-fixed' | 'top-scroll';

function emitAppearanceShellChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('anix:appearanceShellChanged'));
  }
}

export function getPageMaxWidthPx(): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return DEFAULT_PAGE_MAX_WIDTH_PX;
  }
  const raw = Number(window.localStorage.getItem(PAGE_MAX_WIDTH_KEY));
  if (!Number.isFinite(raw)) return DEFAULT_PAGE_MAX_WIDTH_PX;
  return Math.max(PAGE_MAX_WIDTH_MIN_PX, Math.min(PAGE_MAX_WIDTH_MAX_PX, Math.round(raw)));
}

export function applyPageMaxWidthPx(px: number = getPageMaxWidthPx()): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--page-max-width', `${px}px`);
}

export function setPageMaxWidthPx(px: number): number {
  const next = Math.max(PAGE_MAX_WIDTH_MIN_PX, Math.min(PAGE_MAX_WIDTH_MAX_PX, Math.round(px)));
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(PAGE_MAX_WIDTH_KEY, String(next));
    applyPageMaxWidthPx(next);
    emitAppearanceShellChanged();
  }
  return next;
}

export function getTransparentSidebar(): boolean {
  if (isTvMode()) return true;
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return false;
  return window.localStorage.getItem(TRANSPARENT_SIDEBAR_KEY) === 'true';
}

export function setTransparentSidebar(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(TRANSPARENT_SIDEBAR_KEY, next ? 'true' : 'false');
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgEnabled(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return false;
  return window.localStorage.getItem(CUSTOM_BG_ENABLED_KEY) === 'true';
}

export function setCustomBgEnabled(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_ENABLED_KEY, next ? 'true' : 'false');
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgOpacity(): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 0.28;
  const stored = window.localStorage.getItem(CUSTOM_BG_OPACITY_KEY);
  if (stored === null || stored.trim() === '') return 0.28;
  const raw = Number(stored);
  if (!Number.isFinite(raw)) return 0.28;
  return Math.max(0, Math.min(0.85, Math.round(raw * 100) / 100));
}

export function setCustomBgOpacity(value: number): number {
  const next = Math.max(0, Math.min(0.85, Math.round(value * 100) / 100));
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_OPACITY_KEY, String(next));
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgOpacityEnd(): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 0;
  const stored = window.localStorage.getItem(CUSTOM_BG_OPACITY_END_KEY);
  if (stored === null || stored.trim() === '') return 0;
  const raw = Number(stored);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(0.85, Math.round(raw * 100) / 100));
}

export function setCustomBgOpacityEnd(value: number): number {
  const next = Math.max(0, Math.min(0.85, Math.round(value * 100) / 100));
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_OPACITY_END_KEY, String(next));
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgBlur(): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 8;
  const stored = window.localStorage.getItem(CUSTOM_BG_BLUR_KEY);
  if (stored === null || stored.trim() === '') return 8;
  const raw = Number(stored);
  if (!Number.isFinite(raw)) return 8;
  return Math.max(0, Math.min(40, Math.round(raw)));
}

export function setCustomBgBlur(px: number): number {
  const next = Math.max(0, Math.min(40, Math.round(px)));
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_BLUR_KEY, String(next));
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgHideOnRelease(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return true;
  return window.localStorage.getItem(CUSTOM_BG_HIDE_ON_RELEASE_KEY) !== 'false';
}

export function setCustomBgHideOnRelease(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_HIDE_ON_RELEASE_KEY, next ? 'true' : 'false');
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgAutoColor(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return false;
  return window.localStorage.getItem(CUSTOM_BG_AUTO_COLOR_KEY) === 'true';
}

export function setCustomBgAutoColor(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_AUTO_COLOR_KEY, next ? 'true' : 'false');
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgExtractedColor(): string {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return '';
  const raw = (window.localStorage.getItem(CUSTOM_BG_EXTRACTED_COLOR_KEY) || '').trim();
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : '';
}

export function setCustomBgExtractedColor(hex: string): string {
  const clean = /^#[0-9a-f]{6}$/i.test(hex.trim()) ? hex.trim().toLowerCase() : '';
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    if (clean) window.localStorage.setItem(CUSTOM_BG_EXTRACTED_COLOR_KEY, clean);
    else window.localStorage.removeItem(CUSTOM_BG_EXTRACTED_COLOR_KEY);
  }
  return clean;
}

export function getCustomBgPaletteColors(): string[] {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CUSTOM_BG_PALETTE_COLORS_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c.trim()))
      .map((c) => c.trim().toLowerCase())
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function setCustomBgPaletteColors(colors: string[]): string[] {
  const clean = colors
    .filter((c) => /^#[0-9a-f]{6}$/i.test(c.trim()))
    .map((c) => c.trim().toLowerCase())
    .slice(0, 6);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    if (clean.length) window.localStorage.setItem(CUSTOM_BG_PALETTE_COLORS_KEY, JSON.stringify(clean));
    else window.localStorage.removeItem(CUSTOM_BG_PALETTE_COLORS_KEY);
  }
  return clean;
}

export function getCustomBgLayout(): CustomBgLayout {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 'full';
  const raw = window.localStorage.getItem(CUSTOM_BG_LAYOUT_KEY);
  if (raw === 'top-fixed' || raw === 'top-scroll' || raw === 'full') return raw;
  return 'full';
}

export function setCustomBgLayout(layout: CustomBgLayout): CustomBgLayout {
  const next: CustomBgLayout = layout === 'top-fixed' || layout === 'top-scroll' ? layout : 'full';
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_LAYOUT_KEY, next);
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgGradient(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return true;
  return window.localStorage.getItem(CUSTOM_BG_GRADIENT_KEY) !== 'false';
}

export function setCustomBgGradient(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_GRADIENT_KEY, next ? 'true' : 'false');
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgGradientAngle(): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 180;
  const stored = window.localStorage.getItem(CUSTOM_BG_GRADIENT_ANGLE_KEY);
  if (stored === null || stored.trim() === '') return 180;
  const raw = Number(stored);
  if (!Number.isFinite(raw)) return 180;
  return ((Math.round(raw) % 360) + 360) % 360;
}

export function setCustomBgGradientAngle(angle: number): number {
  const next = ((Math.round(angle) % 360) + 360) % 360;
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_GRADIENT_ANGLE_KEY, String(next));
    emitAppearanceShellChanged();
  }
  return next;
}

export function getCustomBgPosY(): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 25;
  const stored = window.localStorage.getItem(CUSTOM_BG_POS_Y_KEY);
  if (stored === null || stored.trim() === '') return 25;
  const raw = Number(stored);
  if (!Number.isFinite(raw)) return 25;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function setCustomBgPosY(pct: number): number {
  const next = Math.max(0, Math.min(100, Math.round(pct)));
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(CUSTOM_BG_POS_Y_KEY, String(next));
    emitAppearanceShellChanged();
  }
  return next;
}

export function getThemePaletteColor(): string {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return '';
  }
  const raw = (window.localStorage.getItem(THEME_PALETTE_COLOR_KEY) || '').trim();
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : '';
}

export function setThemePaletteColor(hex: string): string {
  const clean = /^#[0-9a-f]{6}$/i.test(hex.trim()) ? hex.trim().toLowerCase() : '';
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    if (clean) window.localStorage.setItem(THEME_PALETTE_COLOR_KEY, clean);
    else window.localStorage.removeItem(THEME_PALETTE_COLOR_KEY);
    window.dispatchEvent(new CustomEvent('anix:themePaletteChanged', { detail: { color: clean } }));
  }
  return clean;
}

export function getReleaseAdaptiveTheme(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return true;
  }
  return window.localStorage.getItem(RELEASE_ADAPTIVE_THEME_KEY) !== 'false';
}

export function setReleaseAdaptiveTheme(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(RELEASE_ADAPTIVE_THEME_KEY, next ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('anix:releaseAdaptiveThemeChanged', { detail: { enabled: next } }));
  }
  return next;
}

export function getScheduleInfoDismissed(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return false;
  }
  return window.localStorage.getItem(SCHEDULE_INFO_DISMISSED_KEY) === '1';
}

export function setScheduleInfoDismissed(dismissed: boolean): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  if (dismissed) window.localStorage.setItem(SCHEDULE_INFO_DISMISSED_KEY, '1');
  else window.localStorage.removeItem(SCHEDULE_INFO_DISMISSED_KEY);
}

// ── Navigation (sidebar) ─────────────────────────────────────────────────────

function isSidebarNavId(value: unknown): value is SidebarNavId {
  return typeof value === 'string' && (SIDEBAR_NAV_IDS as readonly string[]).includes(value);
}

const SIDEBAR_DEFAULT_NAV_KEY = 'anixapp.sidebarDefaultNavId';

export function getSidebarDefaultNavId(): SidebarNavId {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return 'home';
  }
  const raw = window.localStorage.getItem(SIDEBAR_DEFAULT_NAV_KEY);
  return isSidebarNavId(raw) ? raw : 'home';
}

export function getSidebarDefaultNavHref(): string {
  const id = getSidebarDefaultNavId();
  return SIDEBAR_NAV_ITEMS.find((item) => item.id === id)?.href ?? '/';
}
