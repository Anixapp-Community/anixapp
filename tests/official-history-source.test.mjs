import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export * from './src/utils/official-history-source';`,
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
});

const { resolveOfficialHistorySourceId, clearOfficialHistorySourceCache } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);

const CUSTOM_ID = 900_001_001;

function withMockApi(t, release) {
  const prev = globalThis.window;
  globalThis.window = { anixApi: { release } };
  clearOfficialHistorySourceCache();
  t.after(() => {
    globalThis.window = prev;
    clearOfficialHistorySourceCache();
  });
}

test('official source IDs pass through untouched without calling API', async (t) => {
  let calls = 0;
  withMockApi(t, {
    getDubbers: async () => {
      calls++;
      return { types: [] };
    },
  });
  const res = await resolveOfficialHistorySourceId(123, 456, { dubberName: 'AniLibria', ep: 2 });
  assert.equal(res, 456);
  assert.equal(calls, 0);
});

test('custom source maps to matching official dubber Kodik source (including AniLiberty alias)', async (t) => {
  let dubberCalls = 0;
  withMockApi(t, {
    getDubbers: async (id, officialOnly) => {
      dubberCalls++;
      assert.equal(id, 77);
      assert.equal(officialOnly, true);
      return {
        types: [
          { id: 10, name: 'Studio Band', episodes_count: 12 },
          { id: 20, name: 'AniLibria', episodes_count: 12 },
        ],
        sources_map: {
          '10': [{ id: 101, name: 'Kodik', episodes_count: 12 }],
          '20': [
            { id: 201, name: 'Libria', episodes_count: 12 },
            { id: 202, name: 'Kodik', episodes_count: 12 },
            { id: CUSTOM_ID, name: 'AnimeLib', episodes_count: 12 },
          ],
        },
      };
    },
  });

  const first = await resolveOfficialHistorySourceId(77, CUSTOM_ID, { dubberName: 'AniLiberty', ep: 5 });
  const second = await resolveOfficialHistorySourceId(77, CUSTOM_ID, { dubberName: 'AniLiberty', ep: 5 });
  assert.equal(first, 202);
  assert.equal(second, 202);
  assert.equal(dubberCalls, 1);
});

test('custom source falls back to highest-episode official dubber Kodik when dubber has no match', async (t) => {
  let sourceCalls = 0;
  withMockApi(t, {
    getDubbers: async () => ({
      types: [
        { id: 1, name: 'ShortDub', episodes_count: 3 },
        { id: 2, name: 'FullDub', episodes_count: 24 },
      ],
    }),
    getDubberSources: async (_releaseId, dubberId, officialOnly) => {
      sourceCalls++;
      assert.equal(officialOnly, true);
      if (dubberId === 2) {
        return {
          sources: [
            { id: 301, name: 'Sibnet', episodes_count: 24 },
            { id: 302, name: 'Kodik', episodes_count: 24 },
          ],
        };
      }
      return { sources: [{ id: 300, name: 'Kodik', episodes_count: 3 }] };
    },
  });

  const res = await resolveOfficialHistorySourceId(88, CUSTOM_ID, { dubberName: 'UnknownTeam', ep: 12 });
  assert.equal(res, 302);
  assert.equal(sourceCalls, 1);
});

test('returns null when release has no official sources (never sends custom ID)', async (t) => {
  withMockApi(t, {
    getDubbers: async () => ({
      types: [{ id: 900_000_001, name: 'OnlyCustom', episodes_count: 12 }],
      sources_map: {
        '900000001': [{ id: CUSTOM_ID, name: 'AnimeLib', episodes_count: 12 }],
      },
    }),
  });

  const res = await resolveOfficialHistorySourceId(99, CUSTOM_ID, { dubberName: 'OnlyCustom', ep: 1 });
  assert.equal(res, null);
});
