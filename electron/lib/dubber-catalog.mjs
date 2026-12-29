/** Shared by Electron IPC, the TV bridge and the browser. Preview never starts network work. */
export function createDubberCatalog(load, origin = () => '') {
  const snapshots = new Map();
  const pending = new Map();
  const key = id => `${origin()}:${id}`;
  function peek(id) {
    const entry = snapshots.get(key(id));
    return entry && entry.expires > Date.now() ? entry.data : null;
  }
  function get(id, wait = false) {
    const cached = peek(id);
    if (cached && (!cached.partial || !wait)) return Promise.resolve(cached);
    const scope = key(id);
    const request = `${scope}:${wait}`;
    if (pending.has(request)) return pending.get(request);
    // A failed full refresh is not proof that the immediately available snapshot disappeared.
    const fallback = () => key(id) === scope ? peek(id) : null;
    const task = Promise.resolve().then(() => load(id, wait)).then(raw => {
      if (key(id) !== scope || raw?.code !== 0 || !Array.isArray(raw.types)) return fallback();
      const partial = raw.partial === true;
      const latest = peek(id);
      if (partial && latest && !latest.partial) return latest;
      if (partial && !wait) void get(id, true);
      if (!raw.types.length) return fallback();
      const data = {
        code: 0, types: raw.types, partial,
        sources_map: raw.sources_map && typeof raw.sources_map === 'object' ? raw.sources_map : {},
      };
      snapshots.set(scope, { data, expires: Date.now() + (partial ? 15_000 : 120_000) });
      if (snapshots.size > 64) snapshots.delete(snapshots.keys().next().value);
      return data;
    }).catch(fallback).finally(() => pending.delete(request));
    pending.set(request, task);
    return task;
  }
  return { peek, get };
}
