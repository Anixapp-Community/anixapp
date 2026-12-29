import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export * from './src/services/episode-metadata';`,
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  plugins: [
    {
      name: 'mock-endpoint',
      setup(builder) {
        builder.onResolve({ filter: /^\.\/anixback-endpoint$/ }, () => ({ path: 'mock-endpoint', namespace: 'mock' }));
        builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
          contents: `export const getAnixbackOrigin = () => 'https://api.anixapp.com';`,
        }));
      },
    },
  ],
});

const {
  episodeMetaTitle,
  episodeMetaSynopsis,
  episodeMetaMatchesQuery,
  formatEpisodeDate,
  formatEpisodeDuration,
  fetchReleaseEpisodeMeta,
  clearEpisodeMetaCache,
} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

test('episodeMetaTitle prefers RU -> EN -> original and ignores generic Episode N placeholders', () => {
  assert.deepEqual(
    episodeMetaTitle({
      episode: 1, title_ru: 'Конец пути', title_en: 'The Journey’s End', title_original: 'Bouken no Owari',
      description_ru: null, description_en: null, aired_at: null, duration_sec: null, mal_score: null, imdb_rating: null, is_filler: false, is_recap: false,
    }),
    { text: 'Конец пути', lang: 'ru' },
  );
  assert.deepEqual(
    episodeMetaTitle({
      episode: 2, title_ru: 'Эпизод 2', title_en: 'It Didn’t Have to Be Magic', title_original: null,
      description_ru: null, description_en: null, aired_at: null, duration_sec: null, mal_score: null, imdb_rating: null, is_filler: false, is_recap: false,
    }),
    { text: 'It Didn’t Have to Be Magic', lang: 'en' },
  );
  assert.equal(
    episodeMetaTitle({
      episode: 3, title_ru: 'Эпизод 3', title_en: 'Episode 3', title_original: null,
      description_ru: null, description_en: null, aired_at: null, duration_sec: null, mal_score: null, imdb_rating: null, is_filler: false, is_recap: false,
    }),
    null,
  );
});

test('episodeMetaSynopsis filters Russian and English placeholders and flags hasBoth', () => {
  assert.equal(
    episodeMetaSynopsis({
      episode: 655, title_ru: null, title_en: null, title_original: null,
      description_ru: 'К сожалению, у этого эпизода пока нет описания. Возможно, вы можете помочь?',
      description_en: 'Sorry, this episode does not seem to have a synopsis yet.',
      aired_at: null, duration_sec: null, mal_score: null, imdb_rating: null, is_filler: false, is_recap: false,
    }),
    null,
  );
  assert.deepEqual(
    episodeMetaSynopsis({
      episode: 1, title_ru: null, title_en: null, title_original: null,
      description_ru: 'Настоящее описание.',
      description_en: 'Real plot.',
      aired_at: null, duration_sec: null, mal_score: null, imdb_rating: null, is_filler: false, is_recap: false,
    }),
    { text: 'Настоящее описание.', lang: 'ru', hasBoth: true },
  );
});

test('episodeMetaMatchesQuery and date/duration formatters work cleanly', () => {
  const meta = {
    episode: 1105,
    title_ru: 'Прекрасное предательство!',
    title_en: 'A Beautiful Act of Treason!',
    title_original: 'Uruwashiki Hangyaku!',
    description_ru: null, description_en: null,
    aired_at: '2024-05-19', duration_sec: 1440,
    mal_score: 4.5, imdb_rating: 8.7, is_filler: false, is_recap: false,
  };
  assert.equal(episodeMetaMatchesQuery(meta, 'предатель'), true);
  assert.equal(episodeMetaMatchesQuery(meta, 'treason'), true);
  assert.equal(episodeMetaMatchesQuery(meta, 'uruwashiki'), true);
  assert.equal(episodeMetaMatchesQuery(meta, 'nonexistent'), false);
  assert.equal(formatEpisodeDuration(1440), '24 мин');
  assert.match(formatEpisodeDate('2024-05-19'), /2024/);
});

test('fetchReleaseEpisodeMeta caches response and strips placeholder plots', async (t) => {
  clearEpisodeMetaCache();
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({
      code: 0,
      episodes: [
        {
          episode: 1,
          title_ru: 'Пилот',
          title_en: 'Pilot',
          title_original: null,
          description_ru: 'К сожалению, у этого эпизода пока нет описания. Возможно, вы можете помочь?',
          description_en: null,
          aired_at: '2024-05-19',
          duration_sec: 1440,
          mal_score: 4.5,
          imdb_rating: null,
          is_filler: false,
          is_recap: false,
        },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => {
    globalThis.fetch = origFetch;
    clearEpisodeMetaCache();
  });

  const first = await fetchReleaseEpisodeMeta(21);
  const second = await fetchReleaseEpisodeMeta(21);
  assert.equal(calls, 1);
  assert.equal(first.get(1)?.title_ru, 'Пилот');
  assert.equal(first.get(1)?.description_ru, null);
  assert.equal(second.get(1)?.episode, 1);
});
