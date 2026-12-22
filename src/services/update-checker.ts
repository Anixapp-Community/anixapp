import { getApiBase, getAnixbackOrigin } from './anixback-endpoint';
import { getAdminToken, FOUNDER_ID } from './admin-api';
import { isTvMode } from '../platform/tv';
import type { AppReleaseInfo } from '../types/electron';

export const ANIXAPP_BETA_RELEASES_API = 'https://anixapp.com/api/beta/releases';
export const ANIXAPP_BETA_LATEST_API = 'https://anixapp.com/api/beta/latest';
const UPDATE_CHANNEL_KEY = 'anix:updateChannel';

export interface UpdateInfo {
  version: string;
  url: string;
  body: string | null;
  downloadUrl?: string | null;
  fileName?: string | null;
}

export type UpdateChannel = 'stable' | 'beta';
export type { AppReleaseInfo };

export function getUpdateChannel(): UpdateChannel {
  try {
    return localStorage.getItem(UPDATE_CHANNEL_KEY) === 'beta' ? 'beta' : 'stable';
  } catch {
    return 'stable';
  }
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

function platformDisplayLabel(p: ClientPlatform): string {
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
  if (!window.electron?.checkForUpdate) return null;
  try {
    return await window.electron.checkForUpdate(currentVersion, !!opts?.force);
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

export function isNewerVersion(a: string, b: string): boolean {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const l = pa.nums[i] ?? 0;
    const r = pb.nums[i] ?? 0;
    if (l > r) return true;
    if (l < r) return false;
  }
  return pa.stamp > pb.stamp;
}

function isNewer(a: string, b: string): boolean {
  return isNewerVersion(a, b);
}

/** Stable: GitHub anixapp (без prerelease). */
export async function listStableReleases(
  currentVersion?: string,
  opts?: { force?: boolean },
): Promise<AppReleaseInfo[]> {
  if (!window.electron?.listAppReleases) return [];
  try {
    const rows = await window.electron.listAppReleases(currentVersion, 'stable', !!opts?.force);
    return Array.isArray(rows) ? rows : [];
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

/** Beta: сборки с https://anixapp.com/api/beta/releases (+ legacy AnixBack на Windows). */
export async function listBetaReleases(currentVersion?: string): Promise<AppReleaseInfo[]> {
  const current = String(currentVersion ?? '').replace(/^v/i, '').trim();
  const clientPlatform = detectClientPlatform();
  const platformLabel = platformDisplayLabel(clientPlatform);
  const out: AppReleaseInfo[] = [];

  // 1. Основной источник — https://anixapp.com/api/beta/releases
  try {
    const res = await fetch(`${ANIXAPP_BETA_RELEASES_API}?channel=prerelease&limit=10`, {
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json()) as { releases?: MoePanelRelease[] };
      for (const rel of data.releases ?? []) {
        const version = String(rel.version || '').replace(/^v/i, '').trim();
        if (!version) continue;
        const asset = pickAssetForPlatform(rel.assets ?? [], clientPlatform);
        const downloadUrl = asset?.download_url || null;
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
          isCurrent: current ? version === current : false,
          isNewer: current ? isNewer(version, current) : false,
          isOlder: current ? isNewer(current, version) : false,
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

  // 2. Legacy AnixBack (только Windows .exe)
  if (clientPlatform === 'win') {
    const origin = getAnixbackOrigin().replace(/\/$/, '');
    try {
      const res = await fetch(`${getApiBase()}/app-updates/beta`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as { builds?: BetaApiRow[] };
        for (const b of data.builds ?? []) {
          const platform = String(b.platform ?? 'win').toLowerCase();
          if (platform !== 'win' && platform !== 'windows' && platform !== 'any') continue;
          const fileName = String(b.fileName ?? '');
          if (fileName && !/\.exe$/i.test(fileName)) continue;
          const version = String(b.version ?? '').replace(/^v/i, '');
          if (!version || out.some((x) => x.version === version)) continue;
          const downloadUrl = b.downloadPath
            ? `${origin}${b.downloadPath.startsWith('/') ? '' : '/'}${b.downloadPath}`
            : b.filePath
              ? `${origin}${b.filePath.startsWith('/') ? '' : '/'}${b.filePath}`
              : null;
          out.push({
            id: b.id,
            version,
            tag: `beta-${b.id}`,
            name: b.notes || `Beta ${version}`,
            publishedAt: b.publishedAt ?? null,
            prerelease: true,
            draft: false,
            url: downloadUrl || origin,
            hasAsset: !!downloadUrl,
            platformLabel,
            isCurrent: version === current,
            isNewer: current ? isNewer(version, current) : false,
            isOlder: current ? isNewer(current, version) : false,
            channel: 'beta',
            source: 'anixback',
            downloadUrl,
            fileName: fileName || undefined,
          });
        }
      }
    } catch {
      /* anixback offline */
    }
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
