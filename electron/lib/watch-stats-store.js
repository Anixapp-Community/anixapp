'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const {
  emptyWatchStats, mergeWatchStats, parseWatchStats, WatchStatsError,
} = require('./watch-stats-model.mjs');

const OWNER_TIMEOUT_MS = 45_000;

function createWatchStatsStore(directory, getActiveProfileId) {
  let tail = Promise.resolve();
  let owner = null;

  function checkProfile(profileId) {
    const current = getActiveProfileId();
    if (owner && owner.profileId !== current) owner = null;
    if (!Number.isSafeInteger(profileId) || profileId <= 0 || profileId !== current) {
      throw new WatchStatsError('profile', 'Текущий профиль изменился');
    }
  }

  function run(profileId, operation) {
    const pending = tail.then(() => {
      checkProfile(profileId);
      return operation(path.join(directory, `${profileId}.json`));
    });
    tail = pending.catch(() => {});
    return pending;
  }

  async function readDocument(file, profileId) {
    try {
      return parseWatchStats(await fs.readFile(file, 'utf8'), profileId);
    } catch (error) {
      if (error.code === 'ENOENT') return emptyWatchStats(profileId);
      throw error;
    }
  }

  async function replace(file, document) {
    await fs.mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `.${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, JSON.stringify(document), { flag: 'wx', mode: 0o600, flush: true });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }

  async function mergeDocument(file, profileId, data, checkAccess) {
    const incoming = parseWatchStats(data, profileId);
    const current = await readDocument(file, profileId);
    const merged = mergeWatchStats(current, incoming);
    checkProfile(profileId);
    checkAccess?.();
    await replace(file, merged);
    return merged;
  }

  return {
    clearOwner() { owner = null; },

    read(profileId) {
      return run(profileId, (file) => readDocument(file, profileId));
    },

    begin(profileId, episode, sender) {
      return run(profileId, () => {
        const session = { ...episode, days: [] };
        const [normalized] = parseWatchStats({ ...emptyWatchStats(profileId), sessions: [session] }, profileId).sessions;
        const handle = { profileId, sessionId: normalized.sessionId, generation: randomUUID() };
        owner = { ...handle, sender, session: normalized, expires: performance.now() + OWNER_TIMEOUT_MS };
        return handle;
      });
    },

    save(profileId, handle, days, sender, finish = false) {
      return run(profileId, async (file) => {
        const active = owner;
        if (!active || active.sender !== sender || active.profileId !== handle?.profileId ||
            active.sessionId !== handle.sessionId || active.generation !== handle.generation ||
            active.expires < performance.now()) return false;
        if (!Array.isArray(days)) throw new WatchStatsError('invalid', 'Неверная запись просмотра');
        if (days.length > 0) await mergeDocument(file, profileId, {
          ...emptyWatchStats(profileId), sessions: [{ ...active.session, days }],
        });
        if (owner === active) {
          if (finish) owner = null;
          else active.expires = performance.now() + OWNER_TIMEOUT_MS;
        }
        return true;
      });
    },

    metadata(profileId, release) {
      return run(profileId, (file) => mergeDocument(file, profileId, {
        ...emptyWatchStats(profileId), releases: [release],
      }));
    },

    merge(profileId, data, checkAccess) {
      return run(profileId, (file) => mergeDocument(file, profileId, data, checkAccess));
    },
  };
}

module.exports = { createWatchStatsStore };
