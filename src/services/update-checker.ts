import { getApiBase } from './anixback-endpoint';
import { getAdminToken, FOUNDER_ID } from './admin-api';
import { isTvMode } from '../platform/tv';
import { getNativeAppVersion, hasNativeUpdater } from '../native/anix-updater';
import type { AppReleaseInfo } from '../types/electron';

export const ANIXAPP_BETA_RELEASES_API = 'https://anixapp.com/api/beta/releases';
export const ANIXAPP_BETA_LATEST_API = 'https://anixapp.com/api/beta/latest';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/Anixapp-Community/anixapp/releases?per_page=20';
const UPDATE_CHANNEL_KEY = 'anix:updateChannel';

declare const __ANIXAPP_VERSION__: string | undefined;

export function isNativeAndroidApp(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
    AnixDevice?: unknown;
    AnixTvLan?: unknown;
  };
  return Boolean(w.Capacitor?.isNativePlatform?.() || w.AnixDevice || w.AnixTvLan || hasNativeUpdater());
}

export async function getInstalledAppVersion(): Promise<string> {
  try {
    const versions = await window.electron?.getVersions?.();
    const ev = versions?.app || (await window.electron?.getAppVersion?.());
    if (ev) return String(ev).replace(/^v/i, '').trim();
  } catch {
    /* ignore */
  }
  const nativeVer = await getNativeAppVersion();
  if (nativeVer) return nativeVer;
  try {
    if (typeof __ANIXAPP_VERSION__ === 'string' && __ANIXAPP_VERSION__.trim()) {
      return __ANIXAPP_VERSION__.replace(/^v/i, '').trim();
    }
  } catch {
    /* ignore */
  }
  return '';
}

export interface UpdateInfo {
  version: string;
  url: string;
  body: string | null;
  downloadUrl?: string | null;
  fileName?: string | null;
}

export type UpdateChannel = 'stable' | 'beta';
export type { AppReleaseInfo };

export function isBetaBuildVersion(v?: string | null): boolean {
  let raw = v != null ? String(v).trim() : '';
  if (!raw) {
    try {
      raw = typeof __ANIXAPP_VERSION__ === 'string' ? __ANIXAPP_VERSION__.trim() : '';
    } catch {
      raw = '';
    }
  }
  return /-(test|beta|alpha|rc)/i.test(raw) || /\(\d{4}\.\d{6}\)$/.test(raw);
}

export function getUpdateChannel(): UpdateChannel {
  try {
    const saved = localStorage.getItem(UPDATE_CHANNEL_KEY);
    if (saved === 'beta') return 'beta';
    if (saved === 'stable') return 'stable';
  } catch {
    /* ignore */
  }
  return isBetaBuildVersion() ? 'beta' : 'stable';
}

export function setUpdateChannel(ch: UpdateChannel): void {
  try {
    localStorage.setItem(UPDATE_CHANNEL_KEY, ch);
  } catch {
    /* ignore */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('anix:updateChannelChanged', { detail: { channel: ch } }));
  }
}

export type ClientPlatform = 'win' | 'linux' | 'mac' | 'android-tv' | 'android-mobile';

export function detectClientPlatform(): ClientPlatform {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Android/i.test(ua)) return isTvMode() ? 'android-tv' : 'android-mobile';
  if (/Windows/i.test(ua)) return 'win';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'mac';
  return 'linux';
}

export function platformDisplayLabel(p: ClientPlatform = detectClientPlatform()): string {
  if (p === 'win') return 'Windows';
  if (p === 'mac') return 'macOS';
  if (p === 'android-tv') return 'Android TV';
  if (p === 'android-mobile') return 'Android';
  return 'Linux';
}

/** При ошибке (404, сеть, неверный JSON) возвращаем null — обновление не показываем. */
export async function checkForUpdate(
  currentVersion: string,
  opts?: { force?: boolean },
): Promise<UpdateInfo | null> {
  if (window.electron?.checkForUpdate) {
    try {
      return await window.electron.checkForUpdate(currentVersion, !!opts?.force);
    } catch {
      return null;
    }
  }
  if (!isNativeAndroidApp()) return null;
  try {
    const list = await listStableReleases(currentVersion, opts);
    const best = list.find((r) => r.hasAsset && r.isNewer);
    if (!best || !best.downloadUrl) return null;
    return {
      version: best.version,
      url: best.url,
      body: best.name || null,
      downloadUrl: best.downloadUrl,
      fileName: best.fileName ?? null,
    };
  } catch {
    return null;
  }
}

function parseVersionParts(v: string): { nums: number[]; stamp: number } {
  const clean = String(v || '').replace(/^v/i, '').trim();
  // Поддержка бета-штампа вида 0.1.69-test7(1041.122226) → HHMM.MMDDYY
  let stamp = 0;
  let core = clean;
  const m = /^(.+?)\((\d{4})\.(\d{2})(\d{2})(\d{2})\)$/.exec(clean);
  if (m) {
    core = m[1];
    const hhmm = parseInt(m[2], 10) || 0;
    const mo = parseInt(m[3], 10) || 0;
    const dd = parseInt(m[4], 10) || 0;
    const yy = parseInt(m[5], 10) || 0;
    stamp = yy * 100_00_0000 + mo * 100_0000 + dd * 10000 + hhmm;
  }
  const nums = core.split(/[.+-]/).map((n) => parseInt(n.replace(/\D+/g, ''), 10) || 0);
  return { nums, stamp };
}

declare const __ANIXAPP_BUILD_TIME__: number | undefined;

const SAME_BUILD_WINDOW_MS = 20 * 60 * 1000;

function getBuildTimeMs(): number {
  try {
    return typeof __ANIXAPP_BUILD_TIME__ === 'number' && Number.isFinite(__ANIXAPP_BUILD_TIME__)
      ? __ANIXAPP_BUILD_TIME__
      : 0;
  } catch {
    return 0;
  }
}

function stripBetaStamp(v: string): string {
  return String(v || '')
    .replace(/^v/i, '')
    .replace(/\(\d{4}\.\d{6}\)$/, '')
    .trim()
    .toLowerCase();
}

export function isNewerVersion(a: string, b: string): boolean {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const l = pa.nums[i] ?? 0;
    const r = pb.nums[i] ?? 0;
    if (l > r) return true;
    if (l < r) return false;
  }
  if (pa.stamp > 0 && pb.stamp > 0) {
    return pa.stamp > pb.stamp;
  }
  return false;
}

function isNewer(a: string, b: string): boolean {
  return isNewerVersion(a, b);
}

type GitHubReleaseRow = {
  id: number;
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
};

function pickGitHubAssetForPlatform(
  assets: Array<{ name?: string; browser_download_url?: string }>,
  platform: ClientPlatform,
): { name: string; url: string } | null {
  const valid = (assets || []).filter((a) => a?.name && a?.browser_download_url) as Array<{
    name: string;
    browser_download_url: string;
  }>;
  if (!valid.length) return null;
  if (platform === 'android-tv') {
    const hit = valid.find((a) => /\.apk$/i.test(a.name) && /tv/i.test(a.name));
    return hit ? { name: hit.name, url: hit.browser_download_url } : null;
  }
  if (platform === 'android-mobile') {
    const hit = valid.find((a) => /\.apk$/i.test(a.name) && !/tv/i.test(a.name));
    return hit ? { name: hit.name, url: hit.browser_download_url } : null;
  }
  if (platform === 'win') {
    const hit = valid.find((a) => /\.exe$/i.test(a.name));
    return hit ? { name: hit.name, url: hit.browser_download_url } : null;
  }
  if (platform === 'mac') {
    const hit = valid.find((a) => /\.dmg$/i.test(a.name));
    return hit ? { name: hit.name, url: hit.browser_download_url } : null;
  }
  const hit = valid.find((a) => /\.(appimage|deb|pacman|pkg\.tar\.zst)$/i.test(a.name));
  return hit ? { name: hit.name, url: hit.browser_download_url } : null;
}

/** Stable: GitHub anixapp (без prerelease). Работает в Electron и на Android / Android TV APK. */
export async function listStableReleases(
  currentVersion?: string,
  opts?: { force?: boolean },
): Promise<AppReleaseInfo[]> {
  if (window.electron?.listAppReleases) {
    try {
      const rows = await window.electron.listAppReleases(currentVersion, 'stable', !!opts?.force);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }
  if (!isNativeAndroidApp()) return [];
  const current = String(currentVersion ?? '').replace(/^v/i, '').trim();
  const clientPlatform = detectClientPlatform();
  const platformLabel = platformDisplayLabel(clientPlatform);
  try {
    const res = await fetch(GITHUB_RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as GitHubReleaseRow[];
    const out: AppReleaseInfo[] = [];
    for (const rel of Array.isArray(data) ? data : []) {
      if (rel.draft || rel.prerelease) continue;
      const version = String(rel.tag_name || '').replace(/^v/i, '').trim();
      if (!version) continue;
      const asset = pickGitHubAssetForPlatform(rel.assets ?? [], clientPlatform);
      out.push({
        id: `gh-${rel.id}`,
        version,
        tag: rel.tag_name || `v${version}`,
        name: rel.name || `AnixApp v${version}`,
        publishedAt: rel.published_at ?? null,
        prerelease: false,
        draft: false,
        url: rel.html_url || 'https://github.com/Anixapp-Community/anixapp/releases',
        hasAsset: !!asset,
        platformLabel,
        assetLabel: asset?.name,
        isCurrent: current ? stripBetaStamp(version) === stripBetaStamp(current) : false,
        isNewer: current ? isNewer(version, current) : false,
        isOlder: current ? isNewer(current, version) : false,
        channel: 'stable',
        source: 'github',
        downloadUrl: asset?.url ?? null,
        fileName: asset?.name,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Beta-канал доступен на всех платформах (https://anixapp.com/beta). */
export function isBetaChannelSupported(): boolean {
  return true;
}

type MoePanelAsset = {
  id: number;
  filename: string;
  platform: string;
  size: number;
  sha256: string;
  downloads: number;
  download_url: string;
};

type MoePanelRelease = {
  id: number;
  project_id: string;
  tag: string;
  version: string;
  name: string;
  notes: string;
  channel: 'release' | 'prerelease';
  prerelease: boolean;
  branch: string;
  commit_sha: string;
  commit_msg: string;
  published_at: string;
  assets: MoePanelAsset[];
};

function pickAssetForPlatform(assets: MoePanelAsset[], platform: ClientPlatform): MoePanelAsset | null {
  if (!Array.isArray(assets) || !assets.length) return null;
  const exact = assets.find((a) => a.platform === platform);
  if (exact) return exact;
  if (platform === 'android-mobile') {
    return assets.find((a) => /\.apk$/i.test(a.filename) && !/tv/i.test(a.filename)) ?? null;
  }
  if (platform === 'android-tv') {
    return assets.find((a) => /\.apk$/i.test(a.filename) && /tv/i.test(a.filename)) ?? null;
  }
  if (platform === 'win') {
    return assets.find((a) => /\.exe$/i.test(a.filename)) ?? null;
  }
  if (platform === 'mac') {
    return assets.find((a) => a.platform === 'mac-arm64' || a.platform === 'mac-x64' || /\.dmg$/i.test(a.filename)) ?? null;
  }
  if (platform === 'linux') {
    return assets.find((a) =>
      a.platform === 'linux-appimage'
      || a.platform === 'linux-deb'
      || a.platform === 'linux-arch'
      || /\.(appimage|deb|pacman|pkg\.tar\.zst)$/i.test(a.filename),
    ) ?? null;
  }
  return assets.find((a) => a.platform === 'any') ?? null;
}

/** Есть ли среди бета-релизов хотя бы одна сборка под текущую ОС. */
export function hasBetaBuildForPlatform(releases: AppReleaseInfo[]): boolean {
  return releases.some((r) => r.hasAsset && Boolean(r.downloadUrl));
}

/** Проверка свежего бета-обновления на https://anixapp.com; если бета-сборок нет — автопереключение на Stable. */
export async function checkForBetaUpdate(currentVersion: string): Promise<UpdateInfo | null> {
  const list = await listBetaReleases(currentVersion);
  if (!hasBetaBuildForPlatform(list)) {
    if (isTvMode()) return null;
    setUpdateChannel('stable');
    return checkForUpdate(currentVersion);
  }
  const best = list.find((r) => r.hasAsset && (r.isNewer || !currentVersion));
  if (!best || !best.downloadUrl) return null;
  return {
    version: best.version,
    url: best.downloadUrl,
    body: best.name || null,
    downloadUrl: best.downloadUrl,
    fileName: best.fileName ?? null,
  };
}

type BetaApiRow = {
  id: string;
  version: string;
  platform?: string;
  fileName?: string;
  size?: number;
  notes?: string;
  publishedAt?: string;
  downloadPath?: string;
  filePath?: string;
};

/** Beta: сборки с https://anixapp.com/api/beta/releases под текущее устройство. */
export async function listBetaReleases(currentVersion?: string): Promise<AppReleaseInfo[]> {
  const current = String(currentVersion ?? '').replace(/^v/i, '').trim();
  const clientPlatform = detectClientPlatform();
  const platformLabel = platformDisplayLabel(clientPlatform);
  const out: AppReleaseInfo[] = [];

  try {
    const res = await fetch(`${ANIXAPP_BETA_RELEASES_API}?channel=prerelease&limit=10`, {
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json()) as { releases?: MoePanelRelease[] };
      const buildTimeMs = getBuildTimeMs();
      const currentBase = stripBetaStamp(current);
      for (const rel of data.releases ?? []) {
        const version = String(rel.version || '').replace(/^v/i, '').trim();
        if (!version) continue;
        const asset = pickAssetForPlatform(rel.assets ?? [], clientPlatform);
        const downloadUrl = asset?.download_url || null;
        const sameBase = Boolean(currentBase && stripBetaStamp(version) === currentBase);
        const publishedMs = rel.published_at ? Date.parse(rel.published_at) : 0;
        let isCurrent = false;
        let newer = false;
        let older = false;
        if (current) {
          if (sameBase) {
            if (buildTimeMs > 0 && Number.isFinite(publishedMs) && publishedMs > 0) {
              const delta = publishedMs - buildTimeMs;
              if (delta > SAME_BUILD_WINDOW_MS) newer = true;
              else if (delta < -SAME_BUILD_WINDOW_MS) older = true;
              else isCurrent = true;
            } else {
              isCurrent = true;
            }
          } else {
            isCurrent = version === current;
            newer = isNewer(version, current);
            older = isNewer(current, version);
          }
        }
        out.push({
          id: `beta-${rel.id}`,
          version,
          tag: rel.tag || `v${version}`,
          name: rel.notes || rel.name || `Beta ${version}`,
          publishedAt: rel.published_at ?? null,
          prerelease: true,
          draft: false,
          url: downloadUrl || 'https://anixapp.com/beta',
          hasAsset: !!downloadUrl,
          platformLabel,
          assetLabel: asset?.filename,
          isCurrent,
          isNewer: newer,
          isOlder: older,
          channel: 'beta',
          source: 'anixapp-beta',
          downloadUrl,
          fileName: asset?.filename || undefined,
        });
      }
    }
  } catch {
    /* anixapp beta api offline */
  }

  return out.sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')));
}

export async function listChannelReleases(
  channel: UpdateChannel,
  currentVersion?: string,
  opts?: { force?: boolean },
): Promise<AppReleaseInfo[]> {
  if (channel === 'beta') {
    if (!isBetaChannelSupported()) return [];
    return listBetaReleases(currentVersion);
  }
  return listStableReleases(currentVersion, opts);
}

export function isFounderProfile(): boolean {
  const profile = (window as unknown as { __anixProfile?: { id?: number } }).__anixProfile;
  const id = typeof profile?.id === 'number' ? profile.id : Number(profile?.id);
  return Number.isFinite(id) && id === FOUNDER_ID;
}

/**
 * Chromium `fetch` accepts only ISO-8859-1 in header values.
 * Cyrillic notes (and non-Latin filenames) must be percent-encoded;
 * the query string stays the source of truth and is already encoded by URLSearchParams.
 */
function fetchHeaderValue(value: string): string {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0xff) return encodeURIComponent(value);
  }
  return value;
}

export async function uploadBetaBuild(input: {
  file: File;
  version: string;
  notes?: string;
}): Promise<BetaApiRow> {
  const token = getAdminToken();
  if (!token) throw new Error('Нужна разблокировка админ-режима (Основатель)');
  if (!isBetaChannelSupported()) {
    throw new Error('Бета-сборки доступны только на Windows');
  }
  const version = String(input.version || '').replace(/^v/i, '').trim();
  if (!version) throw new Error('Укажите версию');
  const fileName = input.file.name || 'AnixApp-Setup.exe';
  const notes = input.notes || '';
  if (!/\.exe$/i.test(fileName)) {
    throw new Error('Загружайте только .exe установщик');
  }
  const qs = new URLSearchParams({
    version,
    filename: fileName,
    notes,
    platform: 'win',
  });
  const res = await fetch(`${getApiBase()}/admin/app-updates/beta?${qs}`, {
    method: 'POST',
    headers: {
      'X-Admin-Token': token,
      'Content-Type': 'application/octet-stream',
      'X-Update-Version': fetchHeaderValue(version),
      'X-Update-Filename': fetchHeaderValue(fileName),
      'X-Update-Notes': fetchHeaderValue(notes),
      'X-Update-Platform': 'win',
    },
    body: input.file,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'upload failed' }));
    throw new Error(String(err.error || 'upload failed'));
  }
  return res.json();
}

export async function deleteBetaBuild(id: string): Promise<void> {
  const token = getAdminToken();
  if (!token) throw new Error('Нужна разблокировка админ-режима');
  const res = await fetch(`${getApiBase()}/admin/app-updates/beta/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Token': token },
  });
  if (!res.ok && res.status !== 204) {
    const err = await res.json().catch(() => ({ error: 'delete failed' }));
    throw new Error(String(err.error || 'delete failed'));
  }
}
