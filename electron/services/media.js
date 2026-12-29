'use strict';

const path = require('path');
const fs = require('fs');
const { pipeline } = require('node:stream/promises');
const { muxAdaptive } = require('../lib/download-mux');
const { resolveAdaptive, probeQualities, mediaFormat, selectDownloadUrl } = require('../lib/download-adaptive');
const { session, dialog, shell, app, ipcMain } = require('electron');
const { directMediaUrl, downloadHeaders, fetchDirectDownload } = require('../lib/direct-media.mjs');
const { BROWSER_UA } = require('../cdn-proxy');
const { getDynamicMediaHeaders, getSourceHeaders, matchesSourceHost } = require('../lib/source-domains.mjs');
const { getDirectVideoLink, isHtmlPlayerPage } = require('../lib/direct-video-link');
const { resolveViaAnixback } = require('../lib/stream-resolve-remote');
const config = require('../lib/config-store');
const state = require('../lib/app-state');
const { formatDownloadError, extractRawMessage } = require('../lib/download-errors');
const downloadQueue = require('../lib/download-queue');
const downloadThrottle = require('../lib/download-throttle');
const { nodeFetchBuffer, nodeFetchToFile } = downloadQueue;
const { saveFolderMeta, getFolderMeta, parseEpisodeFromFilename, guessTitleFromFilename } = require('../lib/download-meta');
const { writeSkipSidecar, readSkipSidecar, normalizeSkipMarks } = require('../lib/skip-marks');
const { isPathInside, isTraversalSegment } = require('../lib/safe-path');
const { migrateLibraryLayout } = require('../lib/library-migrate');
const libraryMove = require('../lib/library-move');
const { fastDownloadHls } = require('../lib/fast-hls-download');
const ffmpegInstall = require('../lib/ffmpeg-install');

const DOWNLOAD_VIDEO_EXT = new Set(['.mp4', '.mkv', '.webm', '.avi', '.mov', '.m4v']);
const MIN_DOWNLOAD_VIDEO_BYTES = 256 * 1024;
const ffmpegCacheRef = { value: undefined, source: undefined };

const media = {
  getDownloadDirectory: null,
  setDownloadDirectory: null,
  getLibraryRoots: null,
};

function register(deps) {
  const { getAnixart } = deps;
  try {
    downloadThrottle.setLimit(config.getDownloadSpeedLimitMBps() * 1024 * 1024);
  } catch (_) { /* без лимита */ }

async function refreshDownloadUrl(job) {
  const releaseId = Number(job?.releaseId);
  const sourceId = Number(job?.sourceId);
  const epPos = Number(job?.episodePosition);
  const dubberId = Number(job?.dubberId);
  if (!Number.isFinite(releaseId) || !Number.isFinite(sourceId) || !Number.isFinite(epPos)) {
    return null;
  }
  if (typeof getAnixart !== 'function') return null;
  let client;
  try {
    client = getAnixart();
  } catch {
    return null;
  }
  if (!client?.endpoints?.release?.getEpisode) return null;

  const resolveFromSource = async (srcId) => {
    const { resolveEpisodeDownload } = require('../lib/download-source');
    const direct = await resolveEpisodeDownload(client.endpoints.release, {
      releaseId, sourceId: srcId, episodePosition: epPos, signal: job.signal,
      qualityKey: job.qualityKey || /\/(\d{3,4})\.mp4/i.exec(String(job.url || ''))?.[1],
    });
    const url = direct?.url;
    if (!url || isHtmlPlayerPage(url)) return null;

    const headers = downloadHeadersForUrl(url, direct.downloadHeaders || {});
    const skip = normalizeSkipMarks(direct?.skip);
    if (job.signal?.aborted) return null;
    if (skip && job?.filePath) writeSkipSidecar(job.filePath, skip);
    return { url, headers, skip, sourceId: srcId };
  };

  try {
    const primary = await resolveFromSource(sourceId);
    if (primary) return primary;
  } catch { /* try siblings */ }

  // Удалённый релиз AniLibria (iframe 404) → Kodik / другой плеер той же озвучки
  if (!Number.isFinite(dubberId) || !client.endpoints.release.getDubberSources) return null;
  try {
    const srcRes = await client.endpoints.release.getDubberSources(releaseId, dubberId);
    const sources = Array.isArray(srcRes?.sources) ? [...srcRes.sources] : [];
    sources.sort((a, b) => {
      const rank = (n) => {
        const name = String(n || '');
        if (/не\s*работает/i.test(name)) return 100;
        if (/kodik/i.test(name)) return 0;
        if (/sibnet/i.test(name)) return 2;
        if (/libria|анилиб/i.test(name)) return 5;
        return 3;
      };
      return rank(a?.name) - rank(b?.name);
    });
    for (const src of sources) {
      const sid = Number(src?.id);
      if (!Number.isFinite(sid) || sid === sourceId) continue;
      if (/не\s*работает/i.test(String(src?.name || ''))) continue;
      if (/libria|анилиб/i.test(String(src?.name || ''))) continue;
      try {
        const alt = await resolveFromSource(sid);
        if (alt) return { ...alt, sourceName: src?.name ? String(src.name) : job.sourceName };
        if (job.signal?.aborted) return null;
      } catch { /* next */ }
    }
  } catch { /* ignore */ }
  return null;
}

function downloadHeadersForUrl(url, extra = {}) {
  const headers = downloadHeaders(extra);
  let host = '';
  try { host = new URL(url).host; } catch { /* ignore */ }
  if (!headers.Referer) {
    const dynHeaders = getDynamicMediaHeaders(host);
    if (dynHeaders?.Referer) {
      headers.Referer = dynHeaders.Referer;
      if (!headers.Origin && dynHeaders.Origin) headers.Origin = dynHeaders.Origin;
    } else if (/sibnet/i.test(host)) headers.Referer = 'https://video.sibnet.ru/';
    else if (/kodik|solodcdn|kodik-storage|zerocdn|animedia/i.test(host)) headers.Referer = 'https://kodikplayer.com/';
    else if (/libria|anilib/i.test(host)) headers.Referer = 'https://anilibria.top/';
    else if (/^vkvd/i.test(host) || /vkuservideo|userapi/i.test(host)) headers.Referer = 'https://vk.com/';
    else if (/okcdn|mycdn/i.test(host)) headers.Referer = 'https://ok.ru/';
    else if (/rutube/i.test(host)) headers.Referer = 'https://rutube.ru/';
    else if (/mail\.ru|imgsmail/i.test(host)) headers.Referer = 'https://my.mail.ru/';
    else if (/myvi/i.test(host)) headers.Referer = 'https://www.myvi.top/';
    else if (/secvideo1|csst\.online|sstrge/i.test(host)) headers.Referer = 'https://secvideo1.online/';
    else if (matchesSourceHost(host, 'aniboom')) {
      const aniboomHeaders = getSourceHeaders('aniboom');
      headers.Referer = aniboomHeaders.Referer;
      if (!headers.Origin && aniboomHeaders.Origin) headers.Origin = aniboomHeaders.Origin;
    } else if (matchesSourceHost(host, 'dreamcast')) {
      const h = getSourceHeaders('dreamcast');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'sameband')) {
      const h = getSourceHeaders('sameband');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'shiza')) {
      const h = getSourceHeaders('shiza');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'animaunt')) {
      const h = getSourceHeaders('animaunt');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'anistar')) {
      const h = getSourceHeaders('anistar');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'anidub')) {
      const h = getSourceHeaders('anidub');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'animejoy')) {
      const h = getSourceHeaders('animejoy');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'telegram')) {
      const h = getSourceHeaders('telegram');
      headers.Referer = h.Referer;
      if (!headers.Origin && h.Origin) headers.Origin = h.Origin;
    } else if (matchesSourceHost(host, 'sovetromantica')) {
      headers.Referer = getSourceHeaders('sovetromantica').Referer;
    }
  }
  if (!headers['User-Agent']) headers['User-Agent'] = BROWSER_UA;
  if (headers.Referer && !headers.Origin) headers.Origin = new URL(headers.Referer).origin;
  return downloadHeaders(headers);
}

async function readManifest(url, headers, signal, insecureTls = false) {
  const deadline = AbortSignal.timeout(15_000);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    return await nodeFetchBuffer(url, headers, combined, { insecureTls, manifest: true, maxBytes: 4 * 1024 ** 2 });
  } catch (error) {
    if (deadline.aborted && !signal?.aborted) throw new Error('ETIMEDOUT');
    throw error;
  }
}

ipcMain.handle('episode-download:qualities', async (_, payload) => {
  const url = directMediaUrl(payload?.url);
  if (!url || isHtmlPlayerPage(url)) return { qualities: [] };
  try {
    return { qualities: await probeQualities(url, downloadHeadersForUrl(url, payload.headers), readManifest) };
  } catch { return { qualities: [] }; }
});

async function resolveFfmpegPath() {
  const status = await ffmpegInstall.getFfmpegStatus(ffmpegCacheRef);
  state.ffmpegPathCache = status.path;
  return status.path;
}

/** Сегмент HLS — ~1 МБ; если CDN молчит дольше, быстрее переспросить, чем ждать (иначе «99%» висит). */
const HLS_SEGMENT_IDLE_TIMEOUT_MS = 12_000;
const HLS_SEGMENT_SESSION_TIMEOUT_MS = 30_000;

async function sessionFetchToFileWithTimeout(url, destPath, headers, signal, timeoutMs) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let bytes = 0;
  try {
    if (signal?.aborted) throw new Error('cancelled');
    const res = await fetchDirectDownload(session.defaultSession, url, headers, ctrl.signal);
    if (!res.ok || !res.body || /text\/html|application\/json/i.test(res.headers.get('content-type') || '')) {
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status}`);
    }
    await pipeline(res.body, async function* (source) {
      for await (const chunk of source) {
        bytes += chunk.length;
        await downloadThrottle.take(chunk.length, ctrl.signal);
        yield chunk;
      }
    }, fs.createWriteStream(destPath), { signal: ctrl.signal });
    if (!bytes) throw new Error('Empty body');
    return { bytes };
  } catch (err) {
    if (signal?.aborted) throw new Error('cancelled');
    if (ctrl.signal.aborted) throw new Error(`ETIMEDOUT: нет ответа ${timeoutMs / 1000} с @ ${url}`);
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function sessionFetchToFileForHls(url, destPath, headers = {}, signal = null, opts = {}) {
  if (signal?.aborted) throw new Error('cancelled');
  try {
    return await nodeFetchToFile(url, destPath, headers, signal, { ...opts, timeoutMs: HLS_SEGMENT_IDLE_TIMEOUT_MS });
  } catch (err) {
    const raw = extractRawMessage(err);
    if (raw === 'cancelled' || signal?.aborted) throw new Error('cancelled');
    if (opts.insecureTls) throw err;
    if (/CERT_|UNABLE_TO_VERIFY|certificate|SSL|TLS|ERR_CERT/i.test(raw)) {
      try {
        return await nodeFetchToFile(url, destPath, headers, signal, { insecureTls: true, timeoutMs: HLS_SEGMENT_IDLE_TIMEOUT_MS });
      } catch (_) { /* fall through */ }
    }
    if (typeof session?.defaultSession?.fetch === 'function') {
      return sessionFetchToFileWithTimeout(url, destPath, headers, signal, HLS_SEGMENT_SESSION_TIMEOUT_MS);
    }
    throw err;
  }
}

/** HLS → MP4: быстрая параллельная загрузка сегментов (как Kodik-Download-Watch) */
async function downloadHlsToFile(m3u8Url, outputPath, headers = {}, onProgress = null, signal = null, opts = {}) {
  const insecureTls = !!opts.insecureTls;
  const { globalSegmentBudget, resolveBudgetLimit } = require('../lib/connection-budget');
  const rawConcurrency = config.resolveDownloadHlsConcurrency();
  const budgetLimit = resolveBudgetLimit(rawConcurrency);
  globalSegmentBudget.setLimit(budgetLimit);

  // Потоковая запись каждого сегмента сразу на диск — без буферизации гигабайтов в RAM.
  const fetchToFile = async (url, destPath, hdrs, sig, onBytes) => {
    const release = await globalSegmentBudget.acquire();
    try {
      return await sessionFetchToFileForHls(url, destPath, hdrs, sig, { insecureTls, onBytes });
    } finally {
      release();
    }
  };

  const ffmpeg = await resolveFfmpegPath();
  if (!ffmpeg) throw new Error('Для HLS и DASH нужен FFmpeg.');
  const plan = await resolveAdaptive({ url: m3u8Url, headers, signal, read: readManifest, qualityKey: opts.qualityKey, insecureTls });
  if (plan.tracks) return muxAdaptive(ffmpeg, plan, outputPath, signal, onProgress, fetchToFile);
  await fastDownloadHls({
    segments: plan.segments,
    outputPath,
    headers,
    fetchToFile,
    ffmpegPath: ffmpeg,
    onProgress,
    signal,
    hlsMode: 'max',
    hlsConcurrency: rawConcurrency,
  });
}

ipcMain.handle('anix:getDirectVideoLink', async (_, embedUrl) => {
  const url = String(embedUrl || '').trim();
  if (!url) {
    return { directUrl: null, quality: null, qualityMap: {}, downloadHeaders: {}, skip: null, error: null };
  }
  let host = '';
  try { host = new URL(url.startsWith('//') ? `https:${url}` : url).hostname; } catch { /* invalid URL */ }
  const isKodik = /kodik|aniqit|anixis|aniqart/i.test(host);
  // Kodik CDN reachability depends on the client's network.
  const local = isKodik ? await getDirectVideoLink(url) : null;
  if (local?.directUrl) return local;
  try {
    const remote = await resolveViaAnixback(url);
    if (remote?.directUrl) return remote;
    if (remote?.error === 'libria-release-missing') return remote;
  } catch { /* local resolver below */ }
  return local ?? getDirectVideoLink(url);
});

function getDefaultDownloadDirectory() {
  return path.join(app.getPath('videos'), 'Anixapp');
}

function ensureDownloadDirectory(dir) {
  if (!dir) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    console.warn('ensureDownloadDirectory:', e?.message || e);
  }
}

function getDownloadDirectory() {
  const raw = config.getRawConfig();
  const custom = raw.downloadDirectory;
  let dir;
  if (typeof custom === 'string' && custom.trim()) {
    dir = custom.trim();
  } else {
    dir = getDefaultDownloadDirectory();
  }
  ensureDownloadDirectory(dir);
  return dir;
}

function setDownloadDirectory(dir) {
  if (typeof dir !== 'string' || !dir.trim()) return false;
  config.saveConfig({ downloadDirectory: dir.trim() });
  return true;
}

function samePath(a, b) {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/** Дополнительные папки: туда не качаем, но показываем их серии в библиотеке. */
function getExtraLibraryDirs() {
  const raw = config.getRawConfig();
  const list = Array.isArray(raw.downloadLibraryDirs) ? raw.downloadLibraryDirs : [];
  const primary = getDownloadDirectory();
  const out = [];
  for (const d of list) {
    if (typeof d !== 'string' || !d.trim()) continue;
    if (samePath(d, primary) || out.some((x) => samePath(x, d))) continue;
    out.push(d.trim());
  }
  return out;
}

function saveExtraLibraryDirs(list) {
  const primary = getDownloadDirectory();
  const clean = [];
  for (const d of list) {
    if (typeof d !== 'string' || !d.trim()) continue;
    if (samePath(d, primary) || clean.some((x) => samePath(x, d))) continue;
    clean.push(d.trim());
  }
  config.saveConfig({ downloadLibraryDirs: clean });
}

/** Основная папка первой, затем дополнительные (только существующие). */
function getLibraryRoots() {
  return [getDownloadDirectory(), ...getExtraLibraryDirs().filter((d) => fs.existsSync(d))];
}

function rootContaining(p) {
  if (typeof p !== 'string' || !p.trim()) return null;
  return getLibraryRoots().find((r) => isPathInside(r, p)) || null;
}

function sanitizeDownloadDirName(name) {
  return String(name || 'downloads')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'downloads';
}

/** `Title/Dub/Source` → joined absolute dir under baseDir */
function resolveDownloadSubDir(baseDir, folder) {
  if (!folder) return baseDir;
  const parts = String(folder)
    .split(/[/\\]+/)
    .map((p) => sanitizeDownloadDirName(p))
    // sanitizeDownloadDirName не трогает точки: ".." иначе выводил бы запись за пределы папки загрузок
    .filter((p) => p && !isTraversalSegment(p));
  const dir = parts.length ? path.join(baseDir, ...parts) : baseDir;
  return isPathInside(baseDir, dir) ? dir : baseDir;
}

function titleKeyFromFolder(folder) {
  const parts = String(folder || '')
    .split(/[/\\]+/)
    .map((p) => sanitizeDownloadDirName(p))
    .filter((p) => p && !isTraversalSegment(p));
  return parts[0] || '';
}

function isTempOrIncompleteName(name) {
  const n = String(name || '');
  if (/\.(part|tmp|temp|download)$/i.test(n)) return true;
  if (/\.ts\.part$/i.test(n)) return true;
  if (/\.hls-parts$/i.test(n)) return true;
  if (/\.range-parts$/i.test(n)) return true;
  if (n.endsWith('.hls-parts') || n.endsWith('.range-parts')) return true;
  return false;
}

function flatFilenameFromItem(item) {
  const epNum = String(Math.max(0, Number(item?.episodePosition) || 0)).padStart(2, '0');
  const title = sanitizeDownloadDirName(item?.releaseTitle || 'episode');
  return `${title} ${epNum}.mp4`;
}

function scanDownloadLibrary(rootDir) {
  const groups = new Map();
  const activePaths = downloadQueue.getActiveDownloadPaths?.() || new Set();

  const ensureGroup = (groupName) => {
    const key = groupName || 'Без папки';
    if (!groups.has(key)) {
      const meta = getFolderMeta(rootDir, key);
      groups.set(key, {
        id: key,
        name: key,
        releaseId: meta?.releaseId ?? null,
        dubberId: meta?.dubberId ?? null,
        sourceId: meta?.sourceId ?? null,
        releaseTitle: meta?.releaseTitle ?? key,
        dubberName: meta?.dubberName ?? '',
        sourceName: meta?.sourceName ?? '',
        files: [],
      });
    }
    return groups.get(key);
  };

  const addFile = (filePath, stat, relParts) => {
    const resolved = path.resolve(filePath);
    if (activePaths.has(resolved)) return;
    if (isTempOrIncompleteName(path.basename(filePath))) return;
    if (
      fs.existsSync(`${filePath}.ts.part`)
      || fs.existsSync(`${filePath}.part`)
      || fs.existsSync(`${filePath}.hls-parts`)
      || fs.existsSync(`${filePath}.range-parts`)
    ) {
      return;
    }
    if (stat.size < MIN_DOWNLOAD_VIDEO_BYTES) return;

    const basename = path.basename(filePath);
    const parts = Array.isArray(relParts) ? relParts.filter(Boolean) : [];
    let title = parts[0] || guessTitleFromFilename(basename);
    let dubberName = parts[1] || '';
    let sourceName = parts[2] || '';

    const nestedKey = parts.length >= 3
      ? parts.slice(0, 3).join('/')
      : parts.length >= 2
        ? parts.slice(0, 2).join('/')
        : title;
    const nestedMeta = getFolderMeta(rootDir, nestedKey);
    const titleMeta = getFolderMeta(rootDir, title);

    if (!dubberName && nestedMeta?.dubberName) dubberName = nestedMeta.dubberName;
    if (!sourceName && nestedMeta?.sourceName) sourceName = nestedMeta.sourceName;

    const group = ensureGroup(title);
    if (parts.length >= 1 && !group.folderPath) {
      const candidateDir = path.join(rootDir, parts[0]);
      if (fs.existsSync(candidateDir)) {
        group.folderPath = candidateDir;
        if (!group.posterPath) {
          for (const fname of ['poster.webp', 'poster.jpg', 'poster.png', 'cover.jpg', 'cover.png', 'cover.webp']) {
            const p = path.join(candidateDir, fname);
            try {
              if (fs.existsSync(p) && fs.statSync(p).size > 200) {
                group.posterPath = p;
                break;
              }
            } catch {}
          }
        }
      }
    }
    if (titleMeta?.releaseId && !group.releaseId) {
      group.releaseId = titleMeta.releaseId;
      group.releaseTitle = titleMeta.releaseTitle || title;
    }
    if (nestedMeta?.releaseId) {
      group.releaseId = group.releaseId ?? nestedMeta.releaseId;
      group.dubberId = nestedMeta.dubberId ?? group.dubberId;
      group.sourceId = nestedMeta.sourceId ?? group.sourceId;
      group.dubberName = group.dubberName || nestedMeta.dubberName || dubberName;
      group.sourceName = group.sourceName || nestedMeta.sourceName || sourceName;
    }

    const ep = parseEpisodeFromFilename(basename);
    const epLabel = ep != null ? `Серия ${String(ep).padStart(2, '0')}` : basename;
    const labelParts = [dubberName, sourceName, epLabel].filter(Boolean);
    const displayName = labelParts.length > 0 ? labelParts.join(' · ') : basename;

    group.files.push({
      name: displayName,
      path: filePath,
      size: stat.size,
      modifiedAt: stat.mtimeMs,
      episodePosition: ep,
      dubberName,
      sourceName,
      dubberId: nestedMeta?.dubberId ?? null,
      sourceId: nestedMeta?.sourceId ?? null,
    });
  };

  const walk = (dir, relParts) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.') && ent.name !== '.') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (isTempOrIncompleteName(ent.name)) continue;
        // Limit depth: Title / Dub / Source / (optional extra)
        if (relParts.length >= 6) continue;
        walk(full, [...relParts, ent.name]);
        continue;
      }
      if (isTempOrIncompleteName(ent.name)) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!DOWNLOAD_VIDEO_EXT.has(ext)) continue;
      try {
        addFile(full, fs.statSync(full), relParts);
      } catch {}
    }
  };

  if (!rootDir || !fs.existsSync(rootDir)) return [];
  walk(rootDir, []);

  const list = [...groups.values()].filter((g) => g.files.length > 0);
  for (const g of list) {
    g.files.sort((a, b) => {
      const ap = a.episodePosition ?? 9999;
      const bp = b.episodePosition ?? 9999;
      if (ap !== bp) return ap - bp;
      return a.name.localeCompare(b.name, 'ru');
    });
  }
  list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return list;
}

/** Библиотека по всем папкам: одинаковые тайтлы из разных папок сливаются в одну группу. */
function scanAllLibraryRoots() {
  const merged = new Map();
  for (const root of getLibraryRoots()) {
    for (const g of scanDownloadLibrary(root)) {
      const prev = merged.get(g.id);
      if (!prev) {
        merged.set(g.id, { ...g, files: [...g.files] });
        continue;
      }
      prev.files.push(...g.files);
      for (const k of ['releaseId', 'dubberId', 'sourceId', 'dubberName', 'sourceName', 'folderPath', 'posterPath']) {
        if (prev[k] == null || prev[k] === '') prev[k] = g[k];
      }
    }
  }
  const list = [...merged.values()];
  for (const g of list) {
    g.files.sort((a, b) => {
      const ap = a.episodePosition ?? 9999;
      const bp = b.episodePosition ?? 9999;
      if (ap !== bp) return ap - bp;
      return a.name.localeCompare(b.name, 'ru');
    });
  }
  list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return list;
}

function listDownloadsForRelease(releaseId) {
  const id = Number(releaseId);
  if (!Number.isFinite(id) || id <= 0) return [];
  const groups = scanAllLibraryRoots();
  const files = [];
  for (const g of groups) {
    if (g.releaseId !== id) continue;
    for (const f of g.files) {
      files.push({
        episodePosition: f.episodePosition ?? null,
        path: f.path,
        name: f.name,
        size: f.size,
        dubberName: f.dubberName || g.dubberName || '',
        sourceName: f.sourceName || g.sourceName || '',
        dubberId: f.dubberId ?? g.dubberId ?? null,
        sourceId: f.sourceId ?? g.sourceId ?? null,
        folder: g.name,
      });
    }
  }
  files.sort((a, b) => {
    const ap = a.episodePosition ?? 9999;
    const bp = b.episodePosition ?? 9999;
    if (ap !== bp) return ap - bp;
    const dn = (a.dubberName || '').localeCompare(b.dubberName || '', 'ru');
    if (dn !== 0) return dn;
    const sn = (a.sourceName || '').localeCompare(b.sourceName || '', 'ru');
    if (sn !== 0) return sn;
    return a.name.localeCompare(b.name, 'ru');
  });
  return files;
}

function isValidDownloadVideoFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    return st.isFile() && st.size >= MIN_DOWNLOAD_VIDEO_BYTES;
  } catch {
    return false;
  }
}

function findExistingDownloadFile(folder, filename) {
  for (const baseDir of getLibraryRoots()) {
    const found = findExistingDownloadFileIn(baseDir, folder, filename);
    if (found) return found;
  }
  return null;
}

function findExistingDownloadFileIn(baseDir, folder, filename) {
  const targetDir = folder ? resolveDownloadSubDir(baseDir, folder) : baseDir;
  if (!fs.existsSync(targetDir)) return null;

  const parsed = path.parse(sanitizeDownloadName(filename));
  const ext = parsed.ext || '.mp4';
  const baseName = parsed.name || 'episode';

  const direct = path.join(targetDir, `${baseName}${ext}`);
  if (isValidDownloadVideoFile(direct)) return direct;

  for (let i = 2; i <= 30; i++) {
    const candidate = path.join(targetDir, `${baseName} (${i})${ext}`);
    if (!fs.existsSync(candidate)) break;
    if (isValidDownloadVideoFile(candidate)) return candidate;
  }
  return null;
}

ipcMain.handle('downloads:getSettings', () => ({
  directory: getDownloadDirectory(),
  defaultDirectory: getDefaultDownloadDirectory(),
  ...config.buildDownloadSettingsPayload(),
}));

ipcMain.handle('downloads:saveSettings', (_, payload) => {
  if (!payload || typeof payload !== 'object') return { ok: false };
  const updates = {};
  if (typeof payload.organizeByTitle === 'boolean') {
    updates.downloadOrganizeByTitle = payload.organizeByTitle;
  }
  if (typeof payload.autoClearFinished === 'boolean') {
    updates.downloadAutoClearFinished = payload.autoClearFinished;
  }
  if (payload.speedLimitMBps != null) {
    const n = Number(payload.speedLimitMBps);
    updates.downloadSpeedLimitMBps = Number.isFinite(n) && n > 0 ? Math.min(1000, Math.round(n * 10) / 10) : 0;
    downloadThrottle.setLimit(updates.downloadSpeedLimitMBps * 1024 * 1024);
  }
  if (typeof payload.allAtOnce === 'boolean') {
    updates.downloadAllAtOnce = payload.allAtOnce;
    // Сегменты всегда max; параллельность файлов — только тогл.
    updates.downloadHlsMode = 'max';
  }
  if (Object.keys(updates).length === 0) return { ok: false };
  config.saveConfig(updates);
  if (typeof payload.allAtOnce === 'boolean') {
    try {
      downloadQueue.syncParallelPolicy(getDownloadQueueDeps());
    } catch (_) { /* ignore */ }
  }
  return {
    ok: true,
    directory: getDownloadDirectory(),
    defaultDirectory: getDefaultDownloadDirectory(),
    ...config.buildDownloadSettingsPayload(),
  };
});

ipcMain.handle('downloads:resetDirectory', () => {
  config.saveConfig({ downloadDirectory: '' });
  return {
    ok: true,
    directory: getDownloadDirectory(),
    defaultDirectory: getDefaultDownloadDirectory(),
    ...config.buildDownloadSettingsPayload(),
  };
});

ipcMain.handle('downloads:getFfmpegStatus', async () => {
  const status = await ffmpegInstall.getFfmpegStatus(ffmpegCacheRef, true);
  state.ffmpegPathCache = status.path;
  return status;
});

ipcMain.handle('downloads:chooseFfmpegPath', async (_, reset) => {
  if (typeof reset !== 'boolean') throw new TypeError('Ожидался флаг сброса пути.');
  const status = await ffmpegInstall.chooseFfmpegPath(ffmpegCacheRef, reset, state.mainWindow);
  state.ffmpegPathCache = status.path;
  return status;
});

const ffmpegInstallRuntime = {
  busy: false,
  received: 0,
  total: 0,
};

function broadcastFfmpegProgress(received, total, stage, error) {
  Object.assign(ffmpegInstallRuntime, { received, total, stage, error, busy: stage !== 'done' && stage !== 'error' });
  try {
    const { BrowserWindow } = require('electron');
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      try {
        win.webContents.send('downloads:ffmpeg-install-progress', { ...ffmpegInstallRuntime });
      } catch (_) {}
    }
  } catch (_) {}
}

ipcMain.handle('downloads:getFfmpegInstallState', () => ({ ...ffmpegInstallRuntime }));

ipcMain.handle('downloads:installFfmpeg', async () => {
  if (ffmpegInstallRuntime.busy) {
    return { ok: false, busy: true, error: 'FFmpeg уже скачивается' };
  }
  broadcastFfmpegProgress(0, 0, 'download');
  let result;
  try {
    result = await ffmpegInstall.installFfmpeg(ffmpegCacheRef, broadcastFfmpegProgress);
    if (result.ok) state.ffmpegPathCache = result.path;
  } catch {
    result = { ok: false, error: 'Ошибка установки FFmpeg.' };
  }
  broadcastFfmpegProgress(ffmpegInstallRuntime.received, ffmpegInstallRuntime.total, result.ok ? 'done' : 'error', result.error);
  return result;
});

ipcMain.handle('downloads:openFfmpegPage', async () => {
  await ffmpegInstall.openFfmpegDownloadPage();
  return { ok: true };
});

ipcMain.handle('downloads:pickDirectory', async () => {
  const result = await dialog.showOpenDialog(state.mainWindow ?? undefined, {
    title: 'Папка для загрузок',
    defaultPath: getDownloadDirectory(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths?.[0]) return { ok: false };
  setDownloadDirectory(result.filePaths[0]);
  return { ok: true, directory: result.filePaths[0] };
});

let libraryMoveBusy = false;

/** Папки библиотеки + диски: свободно / аниме / остальное. */
ipcMain.handle('downloads:listFolders', async () => {
  const primary = getDownloadDirectory();
  const defaultDir = getDefaultDownloadDirectory();
  const dirs = [primary, ...getExtraLibraryDirs()];
  const folders = await Promise.all(dirs.map(async (d) => {
    const exists = fs.existsSync(d);
    return {
      path: d,
      primary: samePath(d, primary),
      isDefault: samePath(d, defaultDir),
      exists,
      bytes: exists ? await libraryMove.dirSize(d) : 0,
      disk: libraryMove.diskRootOf(d),
    };
  }));
  const byDisk = new Map();
  for (const f of folders) {
    if (!f.exists) continue;
    const cur = byDisk.get(f.disk) || { root: f.disk, probe: f.path, anime: 0 };
    cur.anime += f.bytes;
    byDisk.set(f.disk, cur);
  }
  const disks = [];
  for (const d of byDisk.values()) {
    const st = await libraryMove.diskStats(d.probe);
    if (!st) continue;
    disks.push({ root: d.root, total: st.total, free: st.free, anime: d.anime });
  }
  return { folders, disks, defaultDirectory: defaultDir, moving: libraryMoveBusy };
});

ipcMain.handle('downloads:chooseFolder', async (_, title) => {
  const result = await dialog.showOpenDialog(state.mainWindow ?? undefined, {
    title: typeof title === 'string' && title ? title : 'Выберите папку',
    defaultPath: getDownloadDirectory(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths?.[0]) return { ok: false };
  return { ok: true, path: result.filePaths[0] };
});

ipcMain.handle('downloads:inspectFolder', async (_, dir) => {
  if (typeof dir !== 'string' || !dir.trim() || !fs.existsSync(dir)) return { titles: 0, files: 0, bytes: 0 };
  return libraryMove.summarizeLibrary(dir);
});

/** Добавить папку только для просмотра в библиотеке. */
ipcMain.handle('downloads:addLibraryFolder', (_, dir) => {
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || !fs.existsSync(dir)) return { ok: false, error: 'bad-path' };
  if (samePath(dir, getDownloadDirectory())) return { ok: true };
  saveExtraLibraryDirs([...getExtraLibraryDirs(), dir]);
  return { ok: true };
});

/** Убрать папку из библиотеки (файлы на диске не трогаем). */
ipcMain.handle('downloads:removeLibraryFolder', (_, dir) => {
  if (typeof dir !== 'string' || samePath(dir, getDownloadDirectory())) return { ok: false, error: 'primary' };
  saveExtraLibraryDirs(getExtraLibraryDirs().filter((d) => !samePath(d, dir)));
  return { ok: true };
});

/**
 * Сменить основную папку.
 * mode 'keep' — старая остаётся в библиотеке; 'move' — всё скачанное переезжает в новую.
 */
ipcMain.handle('downloads:setPrimaryFolder', async (event, payload) => {
  const dir = typeof payload?.path === 'string' ? payload.path.trim() : '';
  const mode = payload?.mode === 'move' ? 'move' : 'keep';
  if (!dir || !path.isAbsolute(dir)) return { ok: false, error: 'bad-path' };
  if (libraryMoveBusy) return { ok: false, error: 'busy' };
  const old = getDownloadDirectory();
  if (samePath(dir, old)) return { ok: true };
  if (isPathInside(old, dir) || isPathInside(dir, old)) return { ok: false, error: 'nested' };
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return { ok: false, error: e?.message || 'mkdir' }; }


  // Другой диск: заранее проверить место, иначе перенос развалится посередине
  if (mode === 'move' && libraryMove.diskRootOf(old) !== libraryMove.diskRootOf(dir)) {
    const [need, st] = await Promise.all([libraryMove.summarizeLibrary(old), libraryMove.diskStats(dir)]);
    if (st && st.free < need.bytes + 256 * 1024 * 1024) {
      return { ok: false, error: 'no-space', need: need.bytes, free: st.free };
    }
  }

  // Новые серии сразу идут в новую папку; старая видна в библиотеке, пока не опустеет
  const extras = getExtraLibraryDirs().filter((d) => !samePath(d, dir));
  setDownloadDirectory(dir);
  saveExtraLibraryDirs([...extras, old]);
  if (mode === 'keep') return { ok: true, mode };

  libraryMoveBusy = true;
  const send = (data) => { try { event.sender.send('downloads:move-progress', data); } catch (_) {} };
  // Загрузки в старой папке — на паузу (части сохраняются), переезжают вместе со всем и продолжаются
  let resumeIds = [];
  try {
    resumeIds = await downloadQueue.suspendJobsUnder(old);
    const res = await libraryMove.moveLibrary(old, dir, {
      onProgress: (p) => send({ ...p, from: old, to: dir }),
    });
    const leftover = await libraryMove.summarizeLibrary(old);
    if (res.failed.length === 0 && leftover.files === 0) {
      saveExtraLibraryDirs(getExtraLibraryDirs().filter((d) => !samePath(d, old)));
    }
    send({ done: res.bytes, total: res.bytes, finished: true });
    return { ok: true, mode, moved: res.moved, skipped: res.skipped, failed: res.failed.length, bytes: res.bytes };
  } catch (e) {
    send({ finished: true, error: e?.message || 'move-failed' });
    return { ok: false, error: e?.message || 'move-failed' };
  } finally {
    try {
      downloadQueue.relocateJobs(old, dir);
      downloadQueue.resumeJobsByIds(resumeIds, getDownloadQueueDeps());
    } catch (e) {
      console.warn('relocate downloads after move:', e?.message || e);
    }
    libraryMoveBusy = false;
  }
});

const OPENABLE_VIDEO_EXT = new Set(['.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi', '.ts']);

/** Путь допустим для shell-действий, только если он внутри одной из папок библиотеки. */
function insideDownloadRoot(p) {
  return !!rootContaining(p);
}

ipcMain.handle('downloads:openDirectory', async (_, dir) => {
  const target = typeof dir === 'string' && dir.trim() ? dir : getDownloadDirectory();
  if (!insideDownloadRoot(target)) return;
  await shell.openPath(target);
});

ipcMain.handle('downloads:showFile', (_, filePath) => {
  if (insideDownloadRoot(filePath)) {
    shell.showItemInFolder(filePath);
  }
});

ipcMain.handle('downloads:openFile', (_, filePath) => {
  // shell.openPath запускает файл как исполняемый/ассоциированный: только видео внутри папки загрузок
  if (insideDownloadRoot(filePath) && OPENABLE_VIDEO_EXT.has(path.extname(filePath).toLowerCase())) {
    shell.openPath(filePath);
  }
});

ipcMain.handle('downloads:listLibrary', () => {
  for (const root of getLibraryRoots()) {
    try {
      // При выключенной сортировке по тайтлам файлы лежат плоско намеренно: не раскладываем
      if (config.getDownloadOrganizeByTitle()) {
        migrateLibraryLayout(root, downloadQueue.getActiveDownloadPaths?.() || new Set());
      }
    } catch (e) {
      console.warn('migrateLibraryLayout:', e?.message || e);
    }
  }
  return scanAllLibraryRoots();
});

ipcMain.handle('downloads:savePoster', async (_, payload) => {
  try {
    let posterUrl = typeof payload?.posterUrl === 'string' ? payload.posterUrl.trim() : '';
    if (posterUrl.startsWith('anix-cdn://')) {
      try {
        posterUrl = new URL(posterUrl).searchParams.get('u') || '';
      } catch {
        posterUrl = '';
      }
    } else if (posterUrl.startsWith('/__cdn/')) {
      try {
        posterUrl = new URL(`http://local${posterUrl}`).searchParams.get('u') || '';
      } catch {
        posterUrl = '';
      }
    }
    if (!posterUrl || !/^https?:\/\//i.test(posterUrl)) {
      return { ok: false, error: 'bad-url' };
    }
    let targetDir = typeof payload?.folderPath === 'string' && payload.folderPath.trim()
      ? path.resolve(payload.folderPath.trim())
      : '';
    if (!targetDir || !rootContaining(targetDir) || !fs.existsSync(targetDir)) {
      return { ok: false, error: 'bad-folder' };
    }
    for (const fname of ['poster.webp', 'poster.jpg', 'poster.png', 'cover.jpg', 'cover.png', 'cover.webp']) {
      const existing = path.join(targetDir, fname);
      try {
        if (fs.existsSync(existing) && fs.statSync(existing).size > 200) {
          return { ok: true, posterPath: existing, cached: true };
        }
      } catch {}
    }
    const { fetchRemoteImage } = require('../cdn-proxy');
    const img = await fetchRemoteImage(posterUrl);
    const ct = String(img?.mimeType || '').toLowerCase();
    const ext = ct.includes('webp') ? '.webp' : ct.includes('png') ? '.png' : '.jpg';
    const buf = Buffer.from(img.data);
    if (buf.length < 200 || buf.length > 8 * 1024 * 1024) {
      return { ok: false, error: 'bad-size' };
    }
    const outPath = path.join(targetDir, `poster${ext}`);
    const tmpPath = `${outPath}.part`;
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, outPath);
    return { ok: true, posterPath: outPath };
  } catch (err) {
    return { ok: false, error: err?.message || 'save-failed' };
  }
});

ipcMain.handle('downloads:deleteFile', (_, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { ok: false, error: 'bad-path' };
  const resolved = path.resolve(filePath);
  const owner = rootContaining(resolved);
  if (!owner) {
    return { ok: false, error: 'outside-root' };
  }
  const root = path.resolve(owner);
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
    for (const suf of ['.anixskip', '.anixdl']) {
      const side = resolved + suf;
      if (fs.existsSync(side)) try { fs.unlinkSync(side); } catch {}
    }
    // убрать пустые родительские папки до корня
    let cur = path.dirname(resolved);
    while (cur && cur.startsWith(root) && cur !== root) {
      let entries = [];
      try { entries = fs.readdirSync(cur); } catch { break; }
      if (entries.length > 0) break;
      try { fs.rmdirSync(cur); } catch { break; }
      cur = path.dirname(cur);
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message || 'delete-failed' };
  }
});

ipcMain.handle('downloads:deleteGroup', (_, groupName) => {
  if (typeof groupName !== 'string' || !groupName) return { ok: false, error: 'bad-name' };
  let result = { ok: false, error: 'not-found' };
  for (const root of getLibraryRoots()) {
    const r = deleteGroupInRoot(root, groupName);
    if (r.ok || result.error === 'not-found') result = r;
  }
  return result;
});

function pathKey(p) {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

/**
 * Удалить папку целиком, кроме файлов активных загрузок (например, та же серия
 * в другой озвучке ещё качается в соседнюю подпапку).
 * @returns {boolean} что-то пришлось оставить
 */
function removeTreeExcept(dir, keep) {
  let kept = false;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (keep.has(pathKey(p))) {
      kept = true;
    } else if (ent.isDirectory()) {
      if (removeTreeExcept(p, keep)) kept = true;
    } else {
      fs.rmSync(p, { force: true });
    }
  }
  if (!kept) fs.rmdirSync(dir);
  return kept;
}

function deleteGroupInRoot(root, groupName) {
  const target = path.join(root, sanitizeDownloadDirName(groupName));
  const resolved = path.resolve(target);
  const rootRes = path.resolve(root);
  if (resolved === rootRes || !isPathInside(rootRes, resolved)) return { ok: false, error: 'outside-root' };
  if (!fs.existsSync(resolved)) return { ok: false, error: 'not-found' };
  try {
    const active = downloadQueue.getActiveDownloadArtifacts?.() || new Set();
    const keep = new Set([...active].map(pathKey));
    removeTreeExcept(resolved, keep);
    // meta key (папки, где ещё идёт загрузка, сохраняют название/постер)
    try {
      const metaPath = path.join(root, '.anixapp-library.json');
      if (fs.existsSync(metaPath)) {
        const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (raw?.folders) {
          for (const k of Object.keys(raw.folders)) {
            if (k !== groupName && !k.startsWith(`${groupName}/`)) continue;
            if (!fs.existsSync(path.join(root, k))) delete raw.folders[k];
          }
          fs.writeFileSync(metaPath, JSON.stringify(raw, null, 2), 'utf8');
        }
      }
    } catch { /* ignore */ }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message || 'delete-failed' };
  }
}

ipcMain.handle('downloads:listByRelease', (_, releaseId) => listDownloadsForRelease(releaseId));

ipcMain.handle('downloads:readSkipMarks', (_, filePath) => {
  if (!insideDownloadRoot(filePath)) return null;
  return readSkipSidecar(filePath);
});

ipcMain.handle('downloads:saveSkipMarks', (_, payload) => {
  const filePath = typeof payload?.filePath === 'string' ? payload.filePath : '';
  if (!insideDownloadRoot(filePath)) return { ok: false };
  return { ok: writeSkipSidecar(filePath, payload?.skip) };
});

ipcMain.handle('downloads:checkFiles', (_, payload) => {
  const items = Array.isArray(payload?.items) ? payload.items : [];
  getDownloadDirectory();
  return items.map((item) => {
    const folder = typeof item?.folder === 'string' ? item.folder : '';
    const filename = typeof item?.filename === 'string' ? item.filename : '';
    const filePath = findExistingDownloadFile(folder, filename);
    return { folder, filename, exists: !!filePath, path: filePath };
  });
});

/** Background downloads — all jobs run in parallel */
function isEmbedDownloadUrl(url) {
  return isHtmlPlayerPage(url);
}

function getDownloadQueueDeps() {
  return {
    downloadHlsToFile,
    resolveFfmpegPath,
    formatDownloadError,
    isEmbedPageUrl: isEmbedDownloadUrl,
    getLibraryRoots,
    resolveHlsConcurrency: () => config.resolveDownloadHlsConcurrency(),
    resolveParallelFiles: () => config.getDownloadParallelFiles(),
    refreshDownloadUrl,
  };
}

downloadQueue.setProgressSink((data) => {
  try { state.mainWindow?.webContents?.send('episode-download:progress', data); } catch (_) {}
});

downloadQueue.setStreamingHoldSink((blocked) => {
  try {
    state.mainWindow?.webContents?.send('downloads:streaming-hold', { blocked: !!blocked });
  } catch (_) {}
});

ipcMain.handle('downloads:isResumeBlocked', () => ({
  blocked: downloadQueue.isStreamingHold(),
}));

ipcMain.handle('downloads:setStreamingHold', (_, blocked) => {
  const next = downloadQueue.setStreamingHold(!!blocked);
  return { ok: true, blocked: next };
});

ipcMain.handle('episode-download:queue', async (_, payload) => {
  const items = Array.isArray(payload?.items) ? payload.items : [];
  if (items.length === 0) return { ok: false, error: 'empty', items: [] };

  const baseDir = getDownloadDirectory();
  const queued = [];
  const deps = getDownloadQueueDeps();

  for (const item of items) {
    const url = item && selectDownloadUrl(item);
    if (!url) continue;
    const organize = config.getDownloadOrganizeByTitle();
    const rawFolder = typeof item?.folder === 'string' ? item.folder : '';
    const subFolder = organize && rawFolder ? rawFolder : '';
    const targetDir = subFolder ? resolveDownloadSubDir(baseDir, subFolder) : baseDir;
    try {
      fs.mkdirSync(targetDir, { recursive: true });
      if (!isPathInside(fs.realpathSync(baseDir), fs.realpathSync(targetDir))) continue;
    } catch { continue; }
    const requestedName = organize
      ? (item?.filename || path.basename(url.split('?')[0]) || 'episode.mp4')
      : (flatFilenameFromItem(item) || item?.filename || 'episode.mp4');
    const filePath = uniqueDownloadPath(targetDir, requestedName);
    const filename = path.basename(filePath);
    const titleKey = titleKeyFromFolder(subFolder) || sanitizeDownloadDirName(item?.releaseTitle || '');

    if (item?.releaseId) {
      if (titleKey) {
        saveFolderMeta(baseDir, titleKey, {
          releaseId: item.releaseId,
          releaseTitle: item.releaseTitle || titleKey,
          dubberId: item.dubberId,
          sourceId: item.sourceId,
          dubberName: item.dubberName,
          sourceName: item.sourceName,
        });
      }
      if (subFolder) {
        saveFolderMeta(baseDir, subFolder.replace(/\\/g, '/'), {
          releaseId: item.releaseId,
          releaseTitle: item.releaseTitle || titleKey,
          dubberId: item.dubberId,
          sourceId: item.sourceId,
          dubberName: item.dubberName,
          sourceName: item.sourceName,
        });
      }
    }

    if (item?.skip) writeSkipSidecar(filePath, item.skip);

    const job = downloadQueue.enqueue({
      url,
      filePath,
      filename,
      headers: downloadHeadersForUrl(url, item?.headers),
      qualityKey: item.qualityKey,
      format: mediaFormat(url, item.format),
      folder: subFolder.replace(/\\/g, '/') || '',
      releaseId: item?.releaseId,
      sourceId: item?.sourceId,
      dubberId: item?.dubberId,
      episodePosition: item?.episodePosition,
      releaseTitle: item?.releaseTitle,
      dubberName: item?.dubberName,
      sourceName: item?.sourceName,
    }, deps);

    if (job) queued.push({ id: job.id, filename: job.filename });
  }

  return { ok: queued.length > 0, items: queued };
});

ipcMain.handle('downloads:cancel', (_, id) => {
  if (typeof id !== 'string' || !id) return { ok: false };
  return { ok: downloadQueue.cancelJob(id) };
});

ipcMain.handle('downloads:pause', (_, id) => {
  if (typeof id !== 'string' || !id) return { ok: false };
  return { ok: downloadQueue.pauseJob(id) };
});

ipcMain.handle('downloads:pauseAll', () => ({
  ok: true,
  paused: downloadQueue.pauseAll(),
}));

ipcMain.handle('downloads:resume', (_, id) => {
  if (typeof id !== 'string' || !id) return { ok: false };
  if (downloadQueue.isStreamingHold()) return { ok: false, error: 'streaming' };
  // Во время переноса папки задачи сами продолжатся после него
  if (libraryMoveBusy) return { ok: false, error: 'moving' };
  return { ok: downloadQueue.resumeJob(id, getDownloadQueueDeps()) };
});

ipcMain.handle('downloads:retry', (_, id) => {
  if (typeof id !== 'string' || !id) return { ok: false };
  if (downloadQueue.isStreamingHold()) return { ok: false, error: 'streaming' };
  return { ok: downloadQueue.retryJob(id, getDownloadQueueDeps()) };
});

ipcMain.handle('downloads:resumeAll', () => {
  if (downloadQueue.isStreamingHold()) return { ok: false, error: 'streaming', resumed: 0 };
  if (libraryMoveBusy) return { ok: false, error: 'moving', resumed: 0 };
  return {
    ok: true,
    resumed: downloadQueue.resumeAll(getDownloadQueueDeps()),
  };
});

ipcMain.handle('downloads:reorder', (_, payload) => {
  const orderedIds = Array.isArray(payload?.orderedIds) ? payload.orderedIds : [];
  return { ok: downloadQueue.reorderQueue(orderedIds, getDownloadQueueDeps()) };
});

ipcMain.handle('downloads:cancelAll', () => ({ ok: true, cancelled: downloadQueue.cancelAll() }));

ipcMain.handle('downloads:getActiveQueue', () => {
  // Startup restoration belongs to main.js. A renderer snapshot is read-only.
  return downloadQueue.getQueueSnapshot()
    .filter((j) =>
      j.status === 'queued'
      || j.status === 'starting'
      || j.status === 'downloading'
      || j.status === 'paused'
      || j.status === 'error',
    )
    .map((j) => ({
      id: j.id,
      filename: j.filename,
      received: j.received ?? 0,
      total: j.total ?? 0,
      status: j.status,
      error: j.error,
      filePath: j.filePath,
      releaseId: j.releaseId,
      sourceId: j.sourceId,
      dubberId: j.dubberId,
      episodePosition: j.episodePosition,
      releaseTitle: j.releaseTitle,
      folder: j.folder,
      dubberName: j.dubberName,
      sourceName: j.sourceName,
      qualityKey: j.qualityKey,
      format: j.format,
    }));
});

ipcMain.handle('downloads:removeEntry', (_, id) => {
  if (typeof id !== 'string' || !id) return { ok: false };
  return { ok: downloadQueue.removeFailedJob(id) };
});

ipcMain.handle('downloads:playInApp', async (_, payload) => {
  const filePath = typeof payload?.filePath === 'string' ? payload.filePath : '';
  const { player } = require('../windows/player');
  const isDownloading = payload?.status === 'downloading';
  const canStreamOnline = isDownloading
    && payload?.releaseId != null
    && payload?.sourceId != null
    && payload?.episodePosition != null;

  // Растущий MP4/HLS-файл часто нельзя корректно продолжить после достигнутого
  // конца. Пока загрузка активна, открываем ту же серию как сетевой поток:
  // плеер буферизует её независимо, а очередь продолжает сохранять файл.
  if (canStreamOnline) {
    const streamParams = {
      title: payload?.title || path.basename(filePath || 'episode.mp4'),
      releaseId: String(payload.releaseId),
      sourceId: String(payload.sourceId),
      ep: String(payload.episodePosition),
      sourceName: payload?.sourceName || '',
      dubberName: payload?.dubberName || '',
      dubberId: payload?.dubberId != null ? String(payload.dubberId) : '',
    };
    if (state.playerWindowRef && !state.playerWindowRef.isDestroyed()) {
      state.playerWindowRef.webContents.send('player:changeContent', { ...streamParams, local: true });
      state.playerWindowRef.focus();
    } else if (player.createPlayerWindow) {
      player.createPlayerWindow(streamParams);
    }
    try { downloadQueue.setStreamingHold(true); } catch (_) {}
    return { ok: true, streaming: true };
  }

  if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'file-missing' };
  const st = fs.statSync(filePath);
  const allowPartial = payload?.allowPartial === true;
  if (st.size < downloadQueue.MIN_PLAYABLE_BYTES && !allowPartial) {
    return { ok: false, error: 'file-too-small' };
  }
  const params = {
    localFile: filePath,
    title: payload?.title || path.basename(filePath),
    releaseId: payload?.releaseId != null ? String(payload.releaseId) : '',
    sourceId: payload?.sourceId != null ? String(payload.sourceId) : '',
    ep: payload?.episodePosition != null ? String(payload.episodePosition) : '1',
    sourceName: payload?.sourceName || '',
    dubberName: payload?.dubberName || '',
    dubberId: payload?.dubberId != null ? String(payload.dubberId) : '',
  };
  if (state.playerWindowRef && !state.playerWindowRef.isDestroyed()) {
    state.playerWindowRef.webContents.send('player:changeContent', { ...params, local: true });
    state.playerWindowRef.focus();
  } else if (player.createPlayerWindow) {
    player.createPlayerWindow(params);
  }
  try { downloadQueue.setStreamingHold(false); } catch (_) {}
  return { ok: true };
});

function sanitizeDownloadName(name) {
  return String(name || 'episode')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160) || 'episode';
}

function uniqueDownloadPath(dir, fileName) {
  const parsed = path.parse(sanitizeDownloadName(fileName));
  const ext = DOWNLOAD_VIDEO_EXT.has(parsed.ext.toLowerCase()) ? parsed.ext : '.mp4';
  const base = parsed.name || 'episode';
  let candidate = path.join(dir, `${base}${ext}`);
  let idx = 2;
  const reserved = downloadQueue.getActiveDownloadPaths();
  const occupied = file => reserved.has(path.resolve(file)) || ['', '.anixdl', '.anixskip', '.part', '.range-parts', '.hls-parts']
    .some(suffix => fs.lstatSync(`${file}${suffix}`, { throwIfNoEntry: false }));
  while (occupied(candidate)) {
    candidate = path.join(dir, `${base} (${idx})${ext}`);
    idx++;
  }
  return candidate;
}

ipcMain.handle('episode-download:download', async (_, payload) => {
  const items = Array.isArray(payload?.items) ? payload.items : [];
  if (items.length === 0) return { ok: false, cancelled: false, downloaded: 0, error: 'empty' };

  const result = await dialog.showOpenDialog(state.mainWindow ?? undefined, {
    title: 'Выберите папку для сохранения серий',
    defaultPath: app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths?.[0]) {
    return { ok: false, cancelled: true, downloaded: 0 };
  }

  const targetDir = result.filePaths[0];
  let downloaded = 0;
  let firstDownloadedPath = '';
  const errors = [];

  for (const item of items) {
    const url = item && selectDownloadUrl(item);
    if (!url || isEmbedDownloadUrl(url)) {
      errors.push({ filename: item?.filename, error: 'invalid-url' });
      continue;
    }

    const filePath = uniqueDownloadPath(targetDir, item?.filename || path.basename(url.split('?')[0]) || 'episode.mp4');
    const dlHeaders = downloadHeadersForUrl(url, item?.headers && typeof item.headers === 'object' ? item.headers : {});
    try {
      if (mediaFormat(url, item.format) !== 'direct') {
        await downloadHlsToFile(url, filePath, dlHeaders, null, null, { qualityKey: item.qualityKey });
      } else {
        await nodeFetchToFile(url, `${filePath}.part`, dlHeaders);
        await fs.promises.rename(`${filePath}.part`, filePath);
      }
      if (!firstDownloadedPath) firstDownloadedPath = filePath;
      downloaded++;
    } catch (err) {
      errors.push({
        filename: path.basename(filePath),
        error: formatDownloadError(err, { url, filename: path.basename(filePath) }),
      });
      // Unlike the persisted queue, this one-off dialog has no resume entry.
      await fs.promises.unlink(`${filePath}.part`).catch(() => {});
      await fs.promises.rm(`${filePath}.hls-parts`, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (downloaded > 0) {
    try { shell.showItemInFolder(firstDownloadedPath); } catch (_) {}
  }

  return {
    ok: downloaded > 0 && errors.length === 0,
    cancelled: false,
    downloaded,
    errors,
  };
});


  media.getDownloadDirectory = getDownloadDirectory;
  media.getLibraryRoots = getLibraryRoots;
  media.setDownloadDirectory = setDownloadDirectory;
  media.restoreDownloads = () => {
    try {
      return downloadQueue.restorePersistedJobs(getDownloadQueueDeps(), getDownloadDirectory());
    } catch (e) {
      console.warn('restoreDownloads:', e?.message || e);
      return 0;
    }
  };
  media.persistDownloads = () => {
    try { downloadQueue.persistQueueNow(); } catch (_) {}
  };
}

module.exports = { register, media };
