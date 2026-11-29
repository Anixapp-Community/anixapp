export const BACKUP_MAX_BYTES = 16 * 1024 * 1024;

export class WatchStatsError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WatchStatsError';
    this.code = code;
  }
}

const byText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byRelease = (a, b) => a.releaseId - b.releaseId;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isInteger = (value, min = 0) => Number.isSafeInteger(value) && value >= min;
const isUuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const invalid = () => new WatchStatsError('invalid', 'Повреждённый файл статистики');

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function emptyWatchStats(profileId) {
  return { schemaVersion: 1, profileId, sessions: [], releases: [] };
}

function distinct(items, key) {
  if (new Set(items.map(key)).size !== items.length) throw invalid();
  return items;
}

export function normalizeGenres(genres) {
  const unique = new Map();
  for (const genre of genres.map((value) => value.trim()).filter(Boolean).sort(byText)) {
    const key = genre.toLowerCase();
    if (!unique.has(key)) unique.set(key, genre);
  }
  return [...unique.values()];
}

function parseSession(value) {
  if (!isObject(value) || !isUuid(value.sessionId) || !isInteger(value.releaseId, 1) ||
      !isInteger(value.episodePosition) || !Array.isArray(value.days)) throw invalid();

  const days = value.days.map((day) => {
    if (!isObject(day) || !validDate(day.date) || !isInteger(day.watchedMs)) throw invalid();
    return { date: day.date, watchedMs: day.watchedMs };
  });
  distinct(days, (day) => day.date).sort((a, b) => byText(a.date, b.date));
  return { sessionId: value.sessionId.toLowerCase(), releaseId: value.releaseId,
    episodePosition: value.episodePosition, days };
}

function parseRelease(value) {
  if (!isObject(value) || !isInteger(value.releaseId, 1)) throw invalid();
  const release = { releaseId: value.releaseId };
  if (value.title !== undefined) {
    if (typeof value.title !== 'string' || !isInteger(value.titleUpdatedAtMs)) throw invalid();
    const title = value.title.trim();
    if (title) Object.assign(release, { title, titleUpdatedAtMs: value.titleUpdatedAtMs });
  }
  if (value.genres !== undefined) {
    if (!Array.isArray(value.genres) || value.genres.some((genre) => typeof genre !== 'string') ||
        !isInteger(value.genresUpdatedAtMs)) throw invalid();
    const genres = normalizeGenres(value.genres);
    if (genres.length) Object.assign(release, { genres, genresUpdatedAtMs: value.genresUpdatedAtMs });
  }
  return release;
}

export function parseWatchStats(input, expectedProfileId) {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input.replace(/^\uFEFF/, ''));
    } catch {
      throw invalid();
    }
  }
  if (!isObject(value)) throw invalid();
  if (value.schemaVersion !== 1) throw new WatchStatsError('version', 'Версия файла статистики не поддерживается');
  if (!isInteger(value.profileId, 1)) throw invalid();
  if (value.profileId !== expectedProfileId) throw new WatchStatsError('profile', 'Этот файл относится к другому профилю');
  if (!Array.isArray(value.sessions) || !Array.isArray(value.releases)) throw invalid();

  return {
    schemaVersion: 1,
    profileId: expectedProfileId,
    sessions: distinct(value.sessions.map(parseSession), (session) => session.sessionId)
      .sort((a, b) => byText(a.sessionId, b.sessionId)),
    releases: distinct(value.releases.map(parseRelease), (release) => release.releaseId).sort(byRelease),
  };
}

export function checkBackupSize(bytes) {
  if (bytes > BACKUP_MAX_BYTES) throw new WatchStatsError('size', 'Размер JSON-бэкапа превышает 16 МиБ');
}

export function encodeWatchStatsBackup(document) {
  const bytes = new TextEncoder().encode(JSON.stringify(document));
  checkBackupSize(bytes.byteLength);
  return bytes;
}

export function decodeWatchStatsBackup(bytes, expectedProfileId) {
  checkBackupSize(bytes.byteLength);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw invalid();
  }
  return parseWatchStats(text, expectedProfileId);
}

function compareGenres(a, b) {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const difference = byText(a[index], b[index]);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

function pickMetadata(a, b, field, timeField, compare) {
  if (a[field] === undefined) return b;
  if (b[field] === undefined) return a;
  const difference = a[timeField] - b[timeField] || compare(a[field], b[field]);
  return difference >= 0 ? a : b;
}

function mergeRelease(a, b) {
  const title = pickMetadata(a, b, 'title', 'titleUpdatedAtMs', byText);
  const genres = pickMetadata(a, b, 'genres', 'genresUpdatedAtMs', compareGenres);
  return {
    releaseId: a.releaseId,
    ...(title.title !== undefined && { title: title.title, titleUpdatedAtMs: title.titleUpdatedAtMs }),
    ...(genres.genres !== undefined && { genres: genres.genres, genresUpdatedAtMs: genres.genresUpdatedAtMs }),
  };
}

function mergeSession(a, b) {
  if (a.releaseId !== b.releaseId || a.episodePosition !== b.episodePosition) {
    throw new WatchStatsError('conflict', 'В файле есть конфликт записей просмотра');
  }
  const days = new Map(a.days.map((day) => [day.date, day.watchedMs]));
  for (const { date, watchedMs } of b.days) days.set(date, Math.max(days.get(date) ?? 0, watchedMs));
  return {
    ...a,
    days: [...days.entries()].sort(([a], [b]) => byText(a, b)).map(([date, watchedMs]) => ({ date, watchedMs })),
  };
}

export function mergeWatchStats(current, incoming) {
  if (current.profileId !== incoming.profileId) throw new WatchStatsError('profile', 'Этот файл относится к другому профилю');
  const sessions = new Map(current.sessions.map((session) => [session.sessionId, session]));
  for (const session of incoming.sessions) {
    const old = sessions.get(session.sessionId);
    sessions.set(session.sessionId, old ? mergeSession(old, session) : session);
  }
  const releases = new Map(current.releases.map((release) => [release.releaseId, release]));
  for (const release of incoming.releases) {
    const old = releases.get(release.releaseId);
    releases.set(release.releaseId, old ? mergeRelease(old, release) : release);
  }
  return {
    schemaVersion: 1,
    profileId: current.profileId,
    sessions: [...sessions.values()].sort((a, b) => byText(a.sessionId, b.sessionId)),
    releases: [...releases.values()].sort(byRelease),
  };
}

export function getWatchStatsYears(document, currentYear) {
  const years = new Set([currentYear]);
  for (const { days } of document.sessions) {
    for (const day of days) {
      if (day.watchedMs > 0) years.add(Number(day.date.slice(0, 4)));
    }
  }
  return [...years].sort((a, b) => b - a);
}

export function heatLevel(watchedMs) {
  if (watchedMs <= 0) return 0;
  if (watchedMs < 30 * 60_000) return 1;
  if (watchedMs < 60 * 60_000) return 2;
  if (watchedMs < 120 * 60_000) return 3;
  return 4;
}

export function observedWatchMs(previous, current) {
  const elapsed = current.monoMs - previous.monoMs;
  const mediaMs = (current.positionSec - previous.positionSec) * 1000;
  if (!(elapsed > 0 && elapsed <= 5000 && mediaMs > 0) || current.rate !== previous.rate ||
      !(current.rate > 0) || current.offset !== previous.offset ||
      Math.abs(current.wallMs - previous.wallMs - elapsed) > 1000) return 0;
  const expectedMs = elapsed * current.rate;
  return mediaMs <= expectedMs * 1.2 + 250 ? Math.round(elapsed) : 0;
}

export function splitWatchDays(wallMs, watchedMs) {
  const days = [];
  const finish = wallMs + watchedMs;
  for (let start = wallMs; start < finish;) {
    const local = new Date(start);
    const next = new Date(start);
    next.setHours(24, 0, 0, 0);
    const end = Math.min(finish, next.getTime());
    const date = [
      String(local.getFullYear()).padStart(4, '0'),
      String(local.getMonth() + 1).padStart(2, '0'),
      String(local.getDate()).padStart(2, '0'),
    ].join('-');
    days.push({ date, watchedMs: end - start });
    start = end;
  }
  return days;
}

export function summarizeWatchStats(document, year) {
  const byDay = {};
  const byReleaseId = new Map();
  const metadata = new Map(document.releases.map((release) => [release.releaseId, release]));
  let totalMs = 0;
  const yearPrefix = String(year).padStart(4, '0') + '-';
  for (const session of document.sessions) {
    for (const { date, watchedMs } of session.days) {
      if (watchedMs <= 0 || !date.startsWith(yearPrefix)) continue;
      byDay[date] = (byDay[date] ?? 0) + watchedMs;
      byReleaseId.set(session.releaseId, (byReleaseId.get(session.releaseId) ?? 0) + watchedMs);
      totalMs += watchedMs;
    }
  }

  const genres = new Map();
  let withoutGenreMs = 0;
  const titles = [];
  for (const [releaseId, watchedMs] of byReleaseId) {
    const release = metadata.get(releaseId);
    titles.push({ releaseId, title: release?.title ?? `Релиз №${releaseId}`, watchedMs });
    if (!release?.genres?.length) {
      withoutGenreMs += watchedMs;
      continue;
    }
    const share = watchedMs / release.genres.length;
    for (const label of release.genres) {
      const key = label.toLowerCase();
      const existing = genres.get(key);
      genres.set(key, {
        label: existing && byText(existing.label, label) < 0 ? existing.label : label,
        watchedMs: (existing?.watchedMs ?? 0) + share,
        kind: 'genre',
      });
    }
  }

  const ranked = [...genres.values()].sort((a, b) => b.watchedMs - a.watchedMs || byText(a.label, b.label));
  const shown = ranked.slice(0, 5);
  if (ranked.length > 5) shown.push({
    label: 'Другие жанры', watchedMs: ranked.slice(5).reduce((sum, item) => sum + item.watchedMs, 0), kind: 'other',
  });
  if (withoutGenreMs) shown.push({ label: 'Без жанра', watchedMs: withoutGenreMs, kind: 'unknown' });

  titles.sort((a, b) => b.watchedMs - a.watchedMs || byRelease(a, b));
  return { year, totalMs, activeDays: Object.keys(byDay).length, byDay, genres: shown, titles: titles.slice(0, 5) };
}
