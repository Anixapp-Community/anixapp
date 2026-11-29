export interface WatchStatsDay {
  date: string;
  watchedMs: number;
}

export interface WatchSample {
  monoMs: number;
  wallMs: number;
  offset: number;
  positionSec: number;
  rate: number;
}

export interface WatchStatsEpisode {
  sessionId: string;
  releaseId: number;
  episodePosition: number;
}

export interface WatchStatsSession extends WatchStatsEpisode {
  days: WatchStatsDay[];
}

export interface WatchStatsRelease {
  releaseId: number;
  title?: string;
  titleUpdatedAtMs?: number;
  genres?: string[];
  genresUpdatedAtMs?: number;
}

export interface WatchStatsDocument {
  schemaVersion: 1;
  profileId: number;
  sessions: WatchStatsSession[];
  releases: WatchStatsRelease[];
}

export interface WatchStatsSummary {
  year: number;
  totalMs: number;
  activeDays: number;
  byDay: Record<string, number>;
  genres: Array<{ label: string; watchedMs: number; kind: 'genre' | 'other' | 'unknown' }>;
  titles: Array<{ releaseId: number; title: string; watchedMs: number }>;
}

export type WatchStatsErrorCode = 'version' | 'profile' | 'conflict' | 'invalid' | 'size' | 'unavailable' | 'io';

export interface WatchStatsHandle {
  profileId: number;
  sessionId: string;
  generation: string;
}

export type WatchStatsRequest = { profileId: number } & (
  | { op: 'read' }
  | { op: 'backupImport' | 'backupExport' }
  | { op: 'pngSave' | 'pngCopy' | 'pngShare'; year: number; pngBase64: string }
  | { op: 'begin'; session: WatchStatsEpisode }
  | { op: 'save' | 'finish'; handle: WatchStatsHandle; days: WatchStatsDay[] }
  | { op: 'metadata'; release: WatchStatsRelease }
);

export type WatchStatsResponse =
  | { ok: true; value?: unknown }
  | { ok: false; code: WatchStatsErrorCode; error: string };

export type WatchStatsTransfer = 'done' | 'cancelled';

export class WatchStatsError extends Error {
  readonly code: WatchStatsErrorCode;
  constructor(code: WatchStatsErrorCode, message: string);
}

export const BACKUP_MAX_BYTES: number;
export function emptyWatchStats(profileId: number): WatchStatsDocument;
export function normalizeGenres(genres: string[]): string[];
export function parseWatchStats(input: unknown, expectedProfileId: number): WatchStatsDocument;
export function checkBackupSize(bytes: number): void;
export function encodeWatchStatsBackup(document: WatchStatsDocument): Uint8Array<ArrayBuffer>;
export function decodeWatchStatsBackup(bytes: Uint8Array, expectedProfileId: number): WatchStatsDocument;
export function mergeWatchStats(current: WatchStatsDocument, incoming: WatchStatsDocument): WatchStatsDocument;
export function getWatchStatsYears(document: WatchStatsDocument, currentYear: number): number[];
export function heatLevel(watchedMs: number): 0 | 1 | 2 | 3 | 4;
export function observedWatchMs(previous: WatchSample, current: WatchSample): number;
export function splitWatchDays(wallMs: number, watchedMs: number): WatchStatsDay[];
export function summarizeWatchStats(document: WatchStatsDocument, year: number): WatchStatsSummary;
