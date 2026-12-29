import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { compileString } from 'sass';
import { compile, preprocess } from 'svelte/compiler';

// Render the first frame, before effects run. No window, account, API or network.
const bundle = await build({
  stdin: { contents: `
    export { render } from 'svelte/server';
    export { default as AnimeCard } from './src/components/anime/AnimeCard.svelte';
    export { default as CollectionCover } from './src/components/collections/CollectionCover.svelte';
    export { default as ProfileStatsSection } from './src/views/Profile/v2/components/ProfileStatsSection.svelte';
    export { default as ProfileWatchActivity } from './src/components/profile-sections/ProfileWatchActivity.svelte';
    export { default as ReleaseHead } from './src/views/Release/components/ReleaseHead.svelte';
  `, resolveDir: process.cwd() },
  write: false, bundle: true, format: 'esm', platform: 'node',
  define: { 'import.meta.env': '{}' },
  banner: { js: 'const localStorage = { getItem: () => null };' },
  plugins: [{ name: 'render-cards', setup(builder) {
    builder.onLoad({ filter: /[/\\]src[/\\]router\.ts$/ }, () => ({
      contents: `export const getPath = () => '/'; export const getSearchParams = () => new URLSearchParams();`,
    }));
    builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { code } = await preprocess(await readFile(path, 'utf8'), {
        style({ content, attributes }) {
          if (attributes.lang === 'scss') return { code: compileString(content, { url: pathToFileURL(path) }).css };
        },
      }, { filename: path });
      return { contents: compile(code, { filename: path, generate: 'server', css: 'external' }).js.code };
    });
  } }],
});
const { render, AnimeCard, CollectionCover, ProfileStatsSection, ProfileWatchActivity, ReleaseHead } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);

test('release cards share rank, note and list status in both layouts', () => {
  for (const variant of ['vertical', 'horizontal']) {
    const props = { variant, title: 'История', rank: 2, listStatus: 'planned', posterNote: 'Скрыт', onclick() {} };
    const body = render(AnimeCard, { props }).body.replace(/<!--.*?-->/g, '');
    assert.match(body, /role="button"[^>]*aria-label="История"/);
    assert.match(body, /ui-anime-card__rank--2[^>]*data-ukv3="UiBadge"[^>]*>[^<]*#2/);
    assert.match(body, /ui-anime-card__poster-note--below-rank[^>]*>[^<]*Скрыт/);
    assert.match(body, /ui-anime-card__status-badge--planned[^>]*data-ukv3="UiBadge"[^>]*>[^<]*в планах/);
    assert.match(body, /aria-label="Ещё"[^>]*aria-haspopup="menu"/);
  }
});

test('private collections keep a labelled lock and only expose actions when enabled', () => {
  for (const layout of ['poster', 'overlay']) {
    const data = { id: 8, title: 'Мои фильмы', isPrivate: true, releaseCount: 3, isFavorite: true, favoritesCount: 7 };
    const { body } = render(CollectionCover, { props: { layout, data, showMenu: false } });
    assert.match(body, /role="img"[^>]*aria-label="Приватная коллекция"/);
    assert.match(body, /data-icon="lock"/);
    assert.match(body, /data-icon="bookmark"[^>]*fill="currentColor"/);
    assert.match(body, /3 релиза/);
    assert.match(body, />7</);
    assert.doesNotMatch(body, /aria-haspopup="menu"/);
  }
});

test('an announced release without a list status does not show a rating or an empty status', () => {
  const { body } = render(AnimeCard, { props: { title: 'Скоро', statusId: 3, showMenu: false, rating: 4.9 } });
  assert.match(body, /Анонс/);
  assert.doesNotMatch(body, /ui-anime-card__status-badge|4\.9|aria-haspopup="menu"/);
});

test('release CTA keeps its TV focus priority and disabled state', () => {
  for (const disabled of [false, true]) {
    const props = {
      title: 'История', titleRu: 'История', titleOriginal: '', titleAlt: '', posterUrl: '', tvMode: true,
      ageRateText: '12+', ageIsRestricted: false, isFavorite: false, favoritesCount: 0, isViewBlocked: false,
      noteHtml: '', descHtml: '', descClean: '', descNeedsTruncate: false, descCollapsed: false,
      currentStatus: null, selectOptions: [], metaInfoRows: [], episodeAddedText: null,
      playBtnText: disabled ? 'Скоро' : 'Воспроизвести', playBtnDisabled: disabled,
    };
    const { body } = render(ReleaseHead, { props });
    const playButton = body.match(/<button[^>]*data-tv-focus-priority="play"[^>]*>.*?<\/button>/s)?.[0];
    assert.ok(playButton);
    assert.equal(playButton.includes(' disabled'), disabled);
    assert.ok(playButton.includes(props.playBtnText));
    assert.match(playButton, disabled ? /data-icon="clock"/ : /data-icon="play"/);
    assert.doesNotMatch(body, /release-page__mobile-dock/);
  }
});

test('profile watch activity starts with the daily bar chart selected', () => {
  const props = { watchDynamics: [{ timestamp: 1710244800, count: 3 }], history: [] };
  const { body } = render(ProfileWatchActivity, { props });
  assert.match(body, /aria-label="Вид графика"/);
  assert.match(body, /aria-pressed="true"[^>]*>.*?data-icon="chart-column"/s);
  assert.match(body, /aria-pressed="false"[^>]*>.*?data-icon="calendar"/s);
  assert.match(body, /watch-activity__chart/);
});

test('profile statistics show the existing vote count on the first frame', () => {
  const props = { profile: { watching_count: 7, plan_count: 3 }, profileId: 42, isMyProfile: true, votesCount: 123 };
  const { body } = render(ProfileStatsSection, { props: { ...props, plain: true, onOpenHelp() {} } });
  assert.match(body, /Оценки<\/span>\s*<span[^>]*>123<\/span>/);
  assert.match(body, /aria-haspopup="dialog"[^>]*>.*?data-icon="info"/s);
  const chart = render(ProfileStatsSection, { props }).body;
  assert.equal(chart.match(/stroke-dasharray=/g)?.length, 2);
});
