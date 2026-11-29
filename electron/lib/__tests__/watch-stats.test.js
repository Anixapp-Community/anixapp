'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const firstId = '11111111-1111-4111-8111-111111111111';
const secondId = '22222222-2222-4222-8222-222222222222';

function session(sessionId, date, minutes, releaseId = 42, episodePosition = 1) {
  return { sessionId, releaseId, episodePosition, days: [{ date, watchedMs: minutes * 60_000 }] };
}

function document(sessions, releases = [], profileId = 17) {
  return { schemaVersion: 1, profileId, sessions, releases };
}

test('divides time between distinct genres and accounts for missing metadata', async () => {
  const { parseWatchStats, summarizeWatchStats } = await import('../watch-stats-model.mjs');
  const input = document([
    session(firstId, '2024-02-29', 60),
    session(secondId, '2024-02-29', 25, 47),
  ], [{ releaseId: 42, title: 'Тайтл', titleUpdatedAtMs: 1,
    genres: ['Фэнтези', 'Экшен', ' экшен '], genresUpdatedAtMs: 1 }]);
  const result = summarizeWatchStats(parseWatchStats(JSON.stringify(input), 17), 2024);
  assert.equal(result.totalMs, 5_100_000);
  assert.equal(result.activeDays, 1);
  assert.deepEqual(result.genres.map(({ label, watchedMs }) => [label, watchedMs]), [
    ['Фэнтези', 1_800_000], ['Экшен', 1_800_000], ['Без жанра', 1_500_000],
  ]);
  assert.deepEqual(result.titles.map(({ releaseId, watchedMs }) => [releaseId, watchedMs]), [
    [42, 3_600_000], [47, 1_500_000],
  ]);
  assert.equal(result.byDay['2024-02-29'], 5_100_000);
});

test('merges snapshots in either order without summing overlapping days', async () => {
  const { mergeWatchStats, summarizeWatchStats } = await import('../watch-stats-model.mjs');
  const older = document([session(firstId, '2024-12-31', 12)]);
  const newer = document([
    session(firstId, '2024-12-31', 15),
    session(secondId, '2024-12-31', 7),
  ]);
  const merged = mergeWatchStats(older, newer);
  assert.deepEqual(mergeWatchStats(newer, older), merged);
  assert.deepEqual(mergeWatchStats(merged, newer), merged);
  assert.equal(summarizeWatchStats(merged, 2024).totalMs, 1_320_000);
  assert.throws(() => mergeWatchStats(merged, document([session(firstId, '2024-12-31', 16, 43)])),
    { code: 'conflict' });
  assert.throws(() => mergeWatchStats(merged, document([session(firstId, '2024-12-31', 16, 42, 2)])),
    { code: 'conflict' });
});

test('rejects invalid or foreign backup data as a whole', async () => {
  const { parseWatchStats } = await import('../watch-stats-model.mjs');
  const value = document([session(firstId, '2024-02-29', 1)]);
  assert.throws(() => parseWatchStats('{', 17), { code: 'invalid' });
  assert.throws(() => parseWatchStats(value, 18), { code: 'profile' });
  assert.throws(() => parseWatchStats({ ...value, schemaVersion: 2 }, 17), { code: 'version' });
  assert.throws(() => parseWatchStats(document([session(firstId, '2023-02-29', 1)]), 17), { code: 'invalid' });
  assert.throws(() => parseWatchStats(document([session(firstId, '2024-02-29', -1)]), 17), { code: 'invalid' });
  assert.throws(() => parseWatchStats(document([value.sessions[0], value.sessions[0]]), 17), { code: 'invalid' });
});

test('uses calendar years and preserves independent metadata updates', async () => {
  const { mergeWatchStats, summarizeWatchStats, getWatchStatsYears, heatLevel } = await import('../watch-stats-model.mjs');
  const old = document([session(firstId, '2024-12-31', 10)], [
    { releaseId: 42, title: 'Старое', titleUpdatedAtMs: 1, genres: ['Драма'], genresUpdatedAtMs: 3 },
  ]);
  const fresh = document([session(secondId, '2025-01-01', 10)], [
    { releaseId: 42, title: 'Новое', titleUpdatedAtMs: 4, genres: ['Экшен'], genresUpdatedAtMs: 2 },
  ]);
  const merged = mergeWatchStats(old, fresh);
  assert.deepEqual(getWatchStatsYears(merged, 2026), [2026, 2025, 2024]);
  assert.equal(summarizeWatchStats(merged, 2026).totalMs, 0);
  assert.equal(summarizeWatchStats(merged, 2024).titles[0].title, 'Новое');
  assert.equal(summarizeWatchStats(merged, 2025).genres[0].label, 'Драма');
  assert.equal(summarizeWatchStats(merged, 2025).totalMs, 600_000);
  assert.deepEqual([0, 1, 1_799_999, 1_800_000, 3_600_000, 7_200_000].map(heatLevel), [0, 1, 1, 2, 3, 4]);
});

test('serializes concurrent changes, preserves files on invalid import and survives reopening', async (t) => {
  const { createWatchStatsStore } = require('../watch-stats-store');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anix-watch-stats-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = createWatchStatsStore(directory, () => 17);
  const first = session(firstId, '2024-12-31', 12);
  const handle = await store.begin(17, first, 10);
  await Promise.all([
    store.save(17, handle, first.days, 10),
    store.merge(17, document([session(secondId, '2024-12-31', 7)])),
    store.save(17, handle, first.days, 10),
  ]);
  const saved = await store.read(17);
  await assert.rejects(store.merge(17, document([session(firstId, '2024-12-31', 1, 99)])), { code: 'conflict' });
  await assert.rejects(store.merge(17, '{'), { code: 'invalid' });
  assert.deepEqual(await createWatchStatsStore(directory, () => 17).read(17), saved);
  assert.deepEqual(saved.sessions.map(({ days }) => days[0].watchedMs), [720_000, 420_000]);
  assert.deepEqual(await fs.readdir(directory), ['17.json']);
});

test('rejects stale ownership and writes from another profile or window', async (t) => {
  const { createWatchStatsStore } = require('../watch-stats-store');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anix-watch-stats-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  let activeProfile = 17;
  const store = createWatchStatsStore(directory, () => activeProfile);
  const first = session(firstId, '2024-12-31', 1);
  const second = session(secondId, '2024-12-31', 2);
  const firstHandle = await store.begin(17, first, 10);
  assert.equal(await store.save(17, firstHandle, first.days, 20), false);
  assert.equal(await store.save(17, firstHandle, first.days, 10), true);
  const secondHandle = await store.begin(17, second, 20);
  assert.equal(await store.save(17, firstHandle, session(firstId, '2024-12-31', 50).days, 10), false);
  assert.equal(await store.save(17, secondHandle, second.days, 20), true);
  activeProfile = 18;
  await assert.rejects(store.read(17), { code: 'profile' });
  assert.deepEqual((await store.read(18)).sessions, []);
  activeProfile = 17;
  assert.equal(await store.save(17, secondHandle, second.days, 20), false);
  assert.deepEqual((await store.read(17)).sessions.map(({ days }) => days[0].watchedMs), [60_000, 120_000]);
});

test('counts wall time at 2× and rejects jumps or gaps in observations', async () => {
  const { observedWatchMs } = await import('../watch-stats-model.mjs');
  const start = { monoMs: 0, wallMs: 1_700_000_000_000, positionSec: 5, rate: 2, offset: 0 };
  const at = (elapsed, positionSec) => ({
    ...start, monoMs: elapsed, wallMs: start.wallMs + elapsed, positionSec,
  });
  assert.equal(observedWatchMs(start, at(1000, 7)), 1000);
  assert.equal(observedWatchMs(start, at(1000, 65)), 0);
  assert.equal(observedWatchMs(start, at(1000, 5)), 0);
  assert.equal(observedWatchMs(start, at(6000, 17)), 0);
  assert.equal(observedWatchMs(start, { ...at(1000, 7), wallMs: start.wallMs + 3000 }), 0);
});

test('apportions one confirmed interval by local midnight, including the year boundary', async () => {
  const { splitWatchDays } = await import('../watch-stats-model.mjs');
  const start = new Date(2024, 11, 31, 23, 59, 59).getTime();
  assert.deepEqual(splitWatchDays(start, 2000), [
    { date: '2024-12-31', watchedMs: 1000 }, { date: '2025-01-01', watchedMs: 1000 },
  ]);
});

test('uses the same UTF-8 JSON limit for portable backups in both directions', async () => {
  const { BACKUP_MAX_BYTES, decodeWatchStatsBackup, encodeWatchStatsBackup } = await import('../watch-stats-model.mjs');
  const source = document([session(firstId, '2024-02-29', 1)], [
    { releaseId: 42, title: 'Тайтл', titleUpdatedAtMs: 3, genres: ['Драма'], genresUpdatedAtMs: 5 },
  ]);
  assert.deepEqual(decodeWatchStatsBackup(encodeWatchStatsBackup(source), 17), source);
  assert.throws(() => decodeWatchStatsBackup(new Uint8Array(BACKUP_MAX_BYTES + 1), 17), { code: 'size' });
  assert.throws(() => decodeWatchStatsBackup(new Uint8Array([0xc3, 0x28]), 17), { code: 'invalid' });
  const oversized = document([], [{ releaseId: 42, title: 'я'.repeat(BACKUP_MAX_BYTES / 2), titleUpdatedAtMs: 1 }]);
  assert.throws(() => encodeWatchStatsBackup(oversized), { code: 'size' });
});

test('prepares only report metrics for the share image of the selected year', async () => {
  const { watchStatsCardContent } = await import('../../../src/services/watch-stats-card.ts');
  const report = {
    year: 2024, totalMs: 5_100_000, activeDays: 2,
    byDay: { '2024-01-01': 4_200_000, '2024-12-31': 900_000 },
    genres: [{ label: 'Без жанра', kind: 'unknown', watchedMs: 5_100_000 }],
    titles: [{ releaseId: 42, title: 'Длинное название', watchedMs: 5_100_000 }],
    profileId: 17,
  };
  assert.deepEqual(watchStatsCardContent(report), {
    year: '2024', duration: '1 ч 25 мин', activeDays: '2', genre: null, title: 'Длинное название',
  });
});

test('counts rewatched playback after seek and breaks metadata ties by UTF-16 order', async () => {
  const { mergeWatchStats, observedWatchMs, splitWatchDays } = await import('../watch-stats-model.mjs');
  const first = { monoMs: 0, wallMs: 1_700_000_000_000, positionSec: 20, rate: 1, offset: 0 };
  // Seeking backward returns 0 on the jump, then re-watching counts again.
  const afterSeekBack = { ...first, monoMs: 1000, wallMs: first.wallMs + 1000, positionSec: 5 };
  assert.equal(observedWatchMs(first, afterSeekBack), 0);
  assert.equal(observedWatchMs(afterSeekBack, { ...afterSeekBack, monoMs: 2000, wallMs: afterSeekBack.wallMs + 1000, positionSec: 6 }), 1000);
  // Leap-year midnight split across 2024-02-28 -> 2024-02-29.
  const leapEve = new Date(2024, 1, 28, 23, 59, 59).getTime();
  assert.deepEqual(splitWatchDays(leapEve, 2000), [
    { date: '2024-02-28', watchedMs: 1000 }, { date: '2024-02-29', watchedMs: 1000 },
  ]);
  const a = document([], [{ releaseId: 42, title: 'Альфа', titleUpdatedAtMs: 5, genres: ['Драма'], genresUpdatedAtMs: 5 }]);
  const b = document([], [{ releaseId: 42, title: 'Бета', titleUpdatedAtMs: 5, genres: ['Экшен'], genresUpdatedAtMs: 5 }]);
  assert.deepEqual(mergeWatchStats(a, b), mergeWatchStats(b, a));
  assert.equal(mergeWatchStats(a, b).releases[0].title, 'Бета');
  assert.deepEqual(mergeWatchStats(a, b).releases[0].genres, ['Экшен']);
});
