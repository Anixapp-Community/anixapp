import { isTvMode } from '../platform/tv';
import { getNativeAppVersion, hasNativeUpdater } from '../native/anix-updater';
import type { AppReleaseInfo } from '../types/electron';

export const ANIXAPP_BETA_RELEASES_API = 'https://anixapp.com/api/beta/releases';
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

type ReleaseListOptions = { force?: boolean; throwOnError?: boolean };

async function fetchReleaseCatalog(channel: UpdateChannel, force = false) {
  const beta = channel === 'beta';
  const url = beta ? `${ANIXAPP_BETA_RELEASES_API}?channel=prerelease&limit=10` : GITHUB_RELEASES_API;
  // Older Android WebViews have AbortController but no AbortSignal.timeout().
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), beta ? 8000 : 10000);
  try {
    const res = await fetch(url, {
      headers: { Accept: beta ? 'application/json' : 'application/vnd.github+json' },
      cache: force ? 'no-store' : 'default',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`${channel} releases: HTTP ${res.status}`);
    const data = await res.json();
    const rows = beta ? data?.releases : data;
    if (!Array.isArray(rows)) throw new Error(`Invalid ${channel} release catalog`);
    return rows;
  } finally {
    clearTimeout(timeout);
  }
}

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
  const platform = typeof window !== 'undefined' ? window.electron?.platform : undefined;
  if (platform === 'win32') return 'win';
  if (platform === 'darwin') return 'mac';
  if (platform === 'linux') return 'linux';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Android/i.test(ua) || isNativeAndroidApp()) {
    // The APK family is a build target, independent of TV UI overrides or the device UA.
    if (import.meta.env?.VITE_MOBILE_MODE === '1') return 'android-mobile';
    if (import.meta.env?.VITE_TV_MODE === '1') return 'android-tv';
    return isTvMode() ? 'android-tv' : 'android-mobile';
  }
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
  const best = newestUpdate(await listChannelReleases('stable', currentVersion, opts));
  return best ? updateInfo(best) : null;
}

function updateInfo(release: AppReleaseInfo): UpdateInfo {
  return {
    version: release.version,
    url: release.url,
    body: release.name || null,
    downloadUrl: release.downloadUrl,
    fileName: release.fileName ?? null,
  };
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

/** Повторная публикация старого релиза не должна менять предлагаемую версию. */
export function newestUpdate(releases: AppReleaseInfo[]): AppReleaseInfo | null {
  let best: AppReleaseInfo | null = null;
  for (const release of releases) {
    if (!release.hasAsset || !release.downloadUrl || !release.isNewer || release.isCurrent) continue;
    if (!best || isNewerVersion(release.version, best.version)) best = release;
  }
  return best;
}

function versionFlags(version: string, current: string, betaPublishedAt?: string) {
  if (!current) return { isCurrent: false, isNewer: false, isOlder: false };
  const sameBase = stripBetaStamp(version) === stripBetaStamp(current);
  // Android может сообщать только базовую версию. Время публикации нужно
  // лишь при отсутствии установленного штампа, не для двух известных сборок.
  if (sameBase && betaPublishedAt && parseVersionParts(version).stamp && !parseVersionParts(current).stamp) {
    const built = getBuildTimeMs();
    const published = Date.parse(betaPublishedAt);
    if (built > 0 && published > 0) {
      const delta = published - built;
      return {
        isCurrent: Math.abs(delta) <= SAME_BUILD_WINDOW_MS,
        isNewer: delta > SAME_BUILD_WINDOW_MS,
        isOlder: delta < -SAME_BUILD_WINDOW_MS,
      };
    }
  }
  const isNewer = isNewerVersion(version, current);
  const isOlder = isNewerVersion(current, version);
  return { isCurrent: sameBase && !isNewer && !isOlder, isNewer, isOlder };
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

function installerUrl(channel: UpdateChannel, raw: unknown, fileName?: string): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const beta = channel === 'beta';
    const url = beta && raw.startsWith('/') ? new URL(raw, ANIXAPP_BETA_RELEASES_API) : new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname === '/') return null;
    if (beta) return url.host === 'anixapp.com' ? url.href : null;
    const asset = /^\/Anixapp-Community\/anixapp\/releases\/download\/[^/]+\/([^/]+)$/i.exec(url.pathname);
    if (url.host !== 'github.com' || !asset) return null;
    if (fileName && decodeURIComponent(asset[1]) !== fileName) return null;
    return url.href;
  } catch {
    return null;
  }
}

// Only numbered tags are stable, even if an author forgot GitHub's prerelease flag.
function isStableTag(tag: string): boolean {
  return /^v?\d+(?:\.\d+)+$/i.test(tag);
}

function pickGitHubApk(assets: GitHubReleaseRow['assets'], platform: ClientPlatform) {
  if (platform !== 'android-tv' && platform !== 'android-mobile') return null;
  for (const asset of assets ?? []) {
    const name = asset?.name;
    if (typeof name !== 'string' || !/^AnixApp(?:[-_. ][^/\\]*)?\.apk$/i.test(name)) continue;
    if (/tv/i.test(name) !== (platform === 'android-tv')) continue;
    const url = installerUrl('stable', asset.browser_download_url, name);
    if (url) return { name, url };
  }
  return null;
}

function desktopInstallerPattern(platform?: string): RegExp {
  if (platform === 'win32') return /\.exe$/i;
  if (platform === 'darwin') return /\.dmg$/i;
  if (platform === 'linux') return /\.(appimage|deb|pacman|pkg\.tar\.zst|flatpak)$/i;
  return /\.(exe|dmg|appimage|deb|pacman|pkg\.tar\.zst|flatpak)$/i;
}

/** Stable: GitHub anixapp (без prerelease). Работает в Electron и на Android / Android TV APK. */
export async function listStableReleases(
  currentVersion?: string,
  opts?: ReleaseListOptions,
): Promise<AppReleaseInfo[]> {
  try {
    const current = String(currentVersion ?? '').trim().replace(/^v/i, '');
    if (window.electron) {
      if (!window.electron.listAppReleases) throw new Error('Release bridge unavailable');
      const rows = await window.electron.listAppReleases(currentVersion, 'stable', !!opts?.force);
      if (!Array.isArray(rows) || rows.some(row => typeof row?.version !== 'string' || !row.version.trim())) {
        throw new Error('Invalid Electron release catalog');
      }
      const installer = desktopInstallerPattern(window.electron.platform);
      return rows
        .filter(row => !row.draft && !row.prerelease && row.channel !== 'beta'
          && isStableTag(row.version) && (!row.tag || isStableTag(row.tag)))
        .map(row => {
          const url = row.hasAsset ? installerUrl('stable', row.downloadUrl, row.fileName) : null;
          const downloadUrl = url && installer.test(new URL(url).pathname) ? url : null;
          return {
            ...row,
            ...(current ? versionFlags(row.version, current) : {}),
            hasAsset: !!downloadUrl,
            downloadUrl,
          };
        });
    }
    if (!isNativeAndroidApp()) return [];
    const clientPlatform = detectClientPlatform();
    const platformLabel = platformDisplayLabel(clientPlatform);
    const data: GitHubReleaseRow[] = await fetchReleaseCatalog('stable', opts?.force);
    const out: AppReleaseInfo[] = [];
    for (const rel of data) {
      if (rel.draft || rel.prerelease) continue;
      const version = rel.tag_name?.trim().replace(/^v/i, '');
      if (!version || !Array.isArray(rel.assets ?? [])) {
        if (opts?.throwOnError) throw new Error('Invalid GitHub release');
        continue;
      }
      if (!isStableTag(version)) continue;
      const asset = pickGitHubApk(rel.assets, clientPlatform);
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
        ...versionFlags(version, current),
        channel: 'stable',
        source: 'github',
        downloadUrl: asset?.url ?? null,
        fileName: asset?.name,
      });
    }
    return out;
  } catch (error) {
    if (opts?.throwOnError) throw error;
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

async function betaTarget(platform: ClientPlatform) {
  if (platform === 'linux' && typeof window !== 'undefined') {
    const kind = await window.electron?.getLinuxInstallType?.();
    if (kind === 'pacman') return 'linux-arch';
    if (kind === 'deb') return 'linux-deb';
    if (kind === 'flatpak') return 'linux-flatpak';
    if (kind === 'appimage') return 'linux-appimage';
  }
  // Use the same architecture as the Electron stable updater, including under Rosetta.
  if (platform === 'mac' && typeof window !== 'undefined') {
    if (window.electron?.arch === 'arm64') return 'mac-arm64';
    if (window.electron?.arch === 'x64') return 'mac-x64';
  }
  return platform;
}

function pickAssetForPlatform(rows: MoePanelAsset[], platform: Awaited<ReturnType<typeof betaTarget>>): MoePanelAsset | null {
  const assets = rows.flatMap(asset => {
    const download_url = installerUrl('beta', asset?.download_url);
    return download_url && typeof asset.filename === 'string' ? [{ ...asset, download_url }] : [];
  });
  if (platform === 'android-mobile' || platform === 'android-tv') {
    const tv = platform === 'android-tv';
    const apks = assets.filter(a => /\.apk$/i.test(a.filename) && !(tv ? /mobile/i : /tv/i).test(a.filename));
    // Never override a declared platform with a filename guess.
    return apks.find(a => a.platform === platform)
      ?? apks.find(a => (!a.platform || a.platform === 'any' || a.platform === 'android') && /tv/i.test(a.filename) === tv)
      ?? null;
  }
  const byName = (pattern: RegExp) => assets.find(a => pattern.test(a.filename)) ?? null;
  switch (platform) {
    case 'win': return byName(/\.exe$/i);
    case 'linux-arch': return byName(/\.(pacman|pkg\.tar\.zst)$/i);
    case 'linux-deb': return byName(/\.deb$/i);
    case 'linux-flatpak': return byName(/\.flatpak$/i);
    case 'linux-appimage': return byName(/\.appimage$/i);
    case 'linux': return byName(/\.appimage$/i) ?? byName(/\.(deb|pacman|pkg\.tar\.zst)$/i);
    case 'mac-arm64':
    case 'mac-x64': {
      const arch = platform === 'mac-arm64' ? /arm64/i : /x64|intel/i;
      return assets.find(a => /\.dmg$/i.test(a.filename) && arch.test(`${a.platform} ${a.filename}`))
        ?? byName(/universal\.dmg$/i);
    }
    case 'mac': return byName(/universal\.dmg$/i);
    default: return null;
  }
}

/** Есть ли среди бета-релизов хотя бы одна сборка под текущую ОС. */
export function hasBetaBuildForPlatform(releases: AppReleaseInfo[]): boolean {
  return releases.some((r) => r.hasAsset && Boolean(r.downloadUrl));
}

/** Отсутствие подходящей бета-сборки не меняет выбранный канал. */
export async function checkForBetaUpdate(currentVersion: string): Promise<UpdateInfo | null> {
  const best = newestUpdate(await listChannelReleases('beta', currentVersion));
  return best ? updateInfo(best) : null;
}

/** Beta: сборки с https://anixapp.com/api/beta/releases под текущее устройство. */
export async function listBetaReleases(
  currentVersion?: string,
  opts?: ReleaseListOptions,
): Promise<AppReleaseInfo[]> {
  try {
    const current = String(currentVersion ?? '').trim().replace(/^v/i, '');
    const clientPlatform = detectClientPlatform();
    const platformLabel = platformDisplayLabel(clientPlatform);
    const rows: MoePanelRelease[] = await fetchReleaseCatalog('beta', opts?.force);
    const target = await betaTarget(clientPlatform);
    const out: AppReleaseInfo[] = [];
    for (const rel of rows) {
      if (rel?.channel === 'release' || rel?.prerelease === false) continue;
      const version = rel?.version?.trim().replace(/^v/i, '');
      if (!version || !Array.isArray(rel.assets ?? [])) {
        if (opts?.throwOnError) throw new Error('Invalid beta release');
        continue;
      }
      const asset = pickAssetForPlatform(rel.assets ?? [], target);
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
        ...versionFlags(version, current, rel.published_at),
        channel: 'beta',
        source: 'anixapp-beta',
        downloadUrl,
        fileName: asset?.filename || undefined,
      });
    }
    return out.sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')));
  } catch (error) {
    if (opts?.throwOnError) throw error;
    return [];
  }
}

export async function listChannelReleases(
  channel: UpdateChannel,
  currentVersion?: string,
  opts?: ReleaseListOptions,
): Promise<AppReleaseInfo[]> {
  if (channel === 'beta') {
    if (!isBetaChannelSupported()) return [];
    return listBetaReleases(currentVersion, opts);
  }
  return listStableReleases(currentVersion, opts);
}
