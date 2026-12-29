'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { sourceStreamUrl } = require('../source-stream-protocol');

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

it('Kodik does not replay a refused page without its query or request a paused endpoint twice', async t => {
  const { getDirectVideoLink } = require('../../kodik-direct');
  const page = 'https://kodikplayer.com/seria/1/abcde/720p?episode=1';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    calls.push(url.pathname + (url.pathname === '/ftor' ? '' : url.search));
    if (url.pathname === '/ftor') return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    return new Response(null, { status: 403 });
  });
  assert.equal((await getDirectVideoLink(page)).directUrl, null);
  assert.deepEqual(calls, ['/seria/1/abcde/720p?episode=1', '/ftor']);
});

it('shares official catalog requests and returns them while external discovery is pending', async () => {
  const { createCustomSources } = await import('../custom-sources.mjs');
  const info = Promise.withResolvers();
  const dubbers = { types: [{ id: 10, name: 'AniLibria' }] };
  const sources = { sources: [{ id: 9, name: 'Kodik' }] };
  let dubberCalls = 0;
  let sourceCalls = 0;
  let fullFinished = false;
  const release = {
    info: () => info.promise,
    async getDubbers() { dubberCalls++; return dubbers; },
    async getDubberSources() { sourceCalls++; return sources; },
  };
  const custom = createCustomSources({ fetcher: async () => jsonResponse({}, 404) });
  const full = Promise.all([custom.getDubbers(release, 1), custom.getDubberSources(release, 1, 10)])
    .then((results) => { fullFinished = true; return results; });
  try {
    assert.deepEqual(await custom.getDubbers(release, 1, true), dubbers);
    assert.deepEqual(await custom.getDubberSources(release, 1, 10, true), sources);
    assert.equal(fullFinished, false);
  } finally {
    info.resolve({ release: {} });
    await full;
  }
  assert.equal(dubberCalls, 1);
  assert.equal(sourceCalls, 1);
});

it('exposes fast external dubbers and playable episodes before a slow provider returns', { timeout: 3000 }, async () => {
  const { createCustomSources } = await import('../custom-sources.mjs');
  const slow = Promise.withResolvers();
  let searches = 0;
  let playlists = 0;
  const custom = createCustomSources({
    async fetcher(input) {
      const url = new URL(input);
      if (url.hostname === 'api.yani.tv') {
        searches++;
        return slow.promise;
      }
      if (url.hostname === 'api.animevost.org' && url.pathname === '/v1/search') {
        return jsonResponse({ data: [{ id: 123, title: 'Sousou no Frieren', year: 2023 }] });
      }
      if (url.hostname === 'api.animevost.org' && url.pathname === '/v1/playlist') {
        playlists++;
        return jsonResponse([{ name: '1 episode', std: 'https://media.animevost.org/1.mp4' }]);
      }
      return jsonResponse({}, 404);
    },
  });
  const release = {
    async info() { return { release: { title_original: 'Sousou no Frieren', year: 2023, shikimori_id: 52991 } }; },
    async getDubbers() { return { types: [] }; },
  };
  const full = custom.getDubbers(release, 1);
  let sources;
  let finished = false;
  try {
    await new Promise(setImmediate);
    const preview = await custom.getDubbers(release, 1, 'preview');
    const dub = preview.types.find((type) => type.name === 'AnimeVost');
    assert.ok(dub);
    sources = custom.getDubberSources(release, 1, dub.id).then((result) => {
      finished = true;
      return result;
    });
    await new Promise(setImmediate);
    const partial = await custom.getDubberSources(release, 1, dub.id, 'preview');
    const source = partial.sources.find((row) => row.name === 'AnimeVost');
    assert.ok(source);
    const { episodes } = await custom.getEpisodes(release, 1, dub.id, source.id);
    assert.deepEqual(episodes.map((ep) => ep.position), [1]);
    assert.equal(finished, false);
    assert.equal(searches, 1);
    assert.equal(playlists, 1);
  } finally {
    slow.resolve(jsonResponse({ response: [] }));
    await full;
  }
  assert.equal((await sources).sources[0].name, 'AnimeVost');
});

describe('AnimeGO quality variants', () => {
  const embed = 'https://aniboom.one/embed/episode-7';
  const master = 'https://ya-low1.site/frieren/master.m3u8';
  const manifest = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080',
    '1080.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360',
    '360.m3u8',
  ].join('\n');

  async function resolve(playlist) {
    const { resolveAniboomStream } = await import('../providers/animego.mjs');
    return resolveAniboomStream(embed, {
      fetcher: async (url) => {
        if (url === embed) return new Response(`<div data-parameters='{"hls":{"src":"${master}"}}'></div>`);
        assert.equal(url, master);
        return new Response(playlist);
      },
    });
  }

  it('keeps the adaptive master when the levels share a separate audio track', async () => {
    const playlist = manifest.replace('#EXTM3U', [
      '#EXTM3U',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Dub",DEFAULT=YES,URI="audio.m3u8"',
    ].join('\n')).replaceAll('RESOLUTION=', 'AUDIO="audio",RESOLUTION=');
    const result = await resolve(playlist);
    assert.equal(result.directUrl, master);
    assert.equal(result.quality, null);
    assert.deepEqual(result.qualityMap, {});
  });

  it('preserves distinct quality URLs for muxed streams and leaves unknown quality unset', async () => {
    const muxed = await resolve(manifest);
    assert.equal(muxed.quality, '1080');
    assert.deepEqual(muxed.qualityMap, {
      360: 'https://ya-low1.site/frieren/360.m3u8',
      1080: 'https://ya-low1.site/frieren/1080.m3u8',
    });
    const unknown = await resolve('#EXTM3U\n#EXTINF:5,\nvideo.ts');
    assert.equal(unknown.directUrl, master);
    assert.equal(unknown.quality, null);
    assert.deepEqual(unknown.qualityMap, {});
  });
});

describe('AnimeLib custom source integration', () => {
  it('supports cdnlibs.org in sourceStreamUrl', () => {
    assert.equal(
      sourceStreamUrl('https://video1.cdnlibs.org/.%D0%B0s/uploads/converted_videos/test_1080.mp4'),
      'anix-stream://video1.cdnlibs.org/.%D0%B0s/uploads/converted_videos/test_1080.mp4',
    );
  });

  it('discovers AnimeLib dubbers, sources, episodes, and resolves qualities without duplicating aliases', async () => {
    const { createCustomSources, isCustomSourceId } = await import('../custom-sources.mjs');

    const releaseEndpoints = {
      async info(id) {
        return {
          release: {
            id,
            title_original: 'Sousou no Frieren',
            title_ru: 'Провожающая в последний путь Фрирен',
            year: 2023,
            shikimori_id: 52991,
          },
        };
      },
      async getDubbers() {
        return {
          code: 0,
          types: [
            { id: 10, name: 'AniLiberty', view_count: 1000 },
            { id: 11, name: 'Дубляжная', view_count: 500 },
          ],
        };
      },
      async getDubberSources() {
        return {
          code: 0,
          sources: [{ id: 1, name: 'Kodik', episodes_count: 28 }],
        };
      },
      async getEpisodes() {
        return { code: 0, episodes: [] };
      },
      async getEpisode() {
        return { code: 0, episode: null };
      },
    };

    const fetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());

      const isLibApi = url.hostname === 'api.cdnlibs.org' || url.hostname === 'api.imglib.info';
      if (isLibApi && url.pathname === '/api/anime') {
        return jsonResponse({
          data: [
            {
              id: 21371,
              name: 'Sousou no Frieren',
              rus_name: 'Провожающая в последний путь Фрирен',
              releaseDate: '2023-09-29',
            },
          ],
        });
      }

      if (isLibApi && url.pathname === '/api/episodes') {
        return jsonResponse({
          data: [{ id: 114114, anime_id: 21371, number: '1', season: '1' }],
        });
      }

      if (isLibApi && url.pathname === '/api/episodes/114114') {
        return jsonResponse({
          data: {
            id: 114114,
            anime_id: 21371,
            number: '1',
            players: [
              {
                id: 1,
                player: 'Kodik',
                team: { id: 1, name: 'AniLiberty (AniLibria)' },
                src: '//kodikplayer.com/seria/1/abc/720p',
                video: null,
              },
              {
                id: 2,
                player: 'Animelib',
                team: { id: 1, name: 'AniLiberty (AniLibria)' },
                video: {
                  timecode: [{ type: 'op', from: '01:10', to: '02:40' }],
                  quality: [
                    { href: '/uploads/ep1_360.mp4', quality: '360p' },
                    { href: '/uploads/ep1_1080.mp4', quality: 1080 },
                  ],
                },
              },
              {
                id: 3,
                player: 'Animelib',
                team: { id: 99, name: 'HarukaDub' },
                video: {
                  quality: [{ href: '/uploads/haruka_720.mp4', quality: 720 }],
                },
              },
            ],
          },
        });
      }

      if (url.hostname === 'api.yani.tv' && url.pathname === '/search') {
        return jsonResponse({
          response: [{ anime_id: 777, remote_ids: { shikimori_id: 52991 } }],
        });
      }

      if (url.hostname === 'api.yani.tv' && url.pathname === '/anime/777/videos') {
        return jsonResponse({
          response: [
            {
              number: 1,
              iframe_url: 'https://ru.yummyani.me/v/1',
              data: { dubbing: 'Озвучка ТО Дубляжная', player: 'Плеер CVH' },
            },
            {
              number: 1,
              iframe_url: 'https://ru.yummyani.me/v/2',
              data: { dubbing: 'Озвучка AniLibria', player: 'Плеер CVH' },
            },
          ],
        });
      }

      return jsonResponse({}, 404);
    };

    const custom = createCustomSources({
      fetcher,
      prepareStream: (u) => sourceStreamUrl(u) || u,
    });

    // 1. Official AniLiberty and Дубляжная are NOT duplicated by "AniLiberty (AniLibria)", "AniLibria", or "ТО Дубляжная"
    const dubbers = await custom.getDubbers(releaseEndpoints, 19000);
    assert.deepEqual(
      dubbers.types.map((t) => t.name),
      ['AniLiberty', 'Дубляжная', 'HarukaDub'],
    );
    const haruka = dubbers.types.find((t) => t.name === 'HarukaDub');
    assert.equal(haruka.is_external, true);

    // A second client joining Fluo receives only the ID. It has no provider or dubber cache.
    const host = await custom.getDubberSources(releaseEndpoints, 19000, haruka.id);
    const shared = host.sources.find((source) => source.name === 'AnimeLib');
    assert.ok(shared.id > 2 ** 32);
    const calls = [];
    const guest = createCustomSources({ fetcher: (url, opts) => {
      calls.push(new URL(url));
      return fetcher(url, opts);
    } });
    const cold = await guest.getEpisode({ info: releaseEndpoints.info }, 19000, Number(String(shared.id)), 1);
    assert.ok(cold.episode.url.endsWith('/haruka_720.mp4'));
    assert.equal(calls.filter((url) => url.pathname.startsWith('/api/episodes/')).length, 1);
    assert.ok(calls.every((url) => url.hostname === 'api.cdnlibs.org'));
    assert.equal((await guest.getEpisode(releaseEndpoints, 19000, shared.id, 2)).episode, null);

    // 2. Official AniLiberty dubber gets both YummyAnime (AniLibria) and AnimeLib (AniLiberty (AniLibria))
    const anilibriaSources = await custom.getDubberSources(releaseEndpoints, 19000, 10);
    const animeLibSource = anilibriaSources.sources.find((s) => s.name === 'AnimeLib');
    assert.ok(animeLibSource);
    assert.ok(anilibriaSources.sources.some((s) => s.name === 'CVH (YummyAnime)'));
    assert.equal(isCustomSourceId(animeLibSource.id), true);
    assert.equal(animeLibSource.episodes_count, 1);

    // Official Дубляжная gets YummyAnime (ТО Дубляжная)
    const dublyazhnayaSources = await custom.getDubberSources(releaseEndpoints, 19000, 11);
    assert.ok(dublyazhnayaSources.sources.some((s) => s.name === 'CVH (YummyAnime)'));

    // 3. Episodes list
    const epList = await custom.getEpisodes(releaseEndpoints, 19000, 10, animeLibSource.id);
    assert.equal(epList.episodes.length, 1);
    assert.equal(epList.episodes[0].position, 1);

    // 4. Episode playback resolution (single slash after prefix)
    const webEpisode = await custom.getEpisode(releaseEndpoints, 19000, animeLibSource.id, 1, true);
    assert.equal(webEpisode.episode, null);
    const epDetail = await custom.getEpisode(releaseEndpoints, 19000, animeLibSource.id, 1);
    assert.equal(epDetail.episode.currentQuality, '1080');
    assert.equal(
      epDetail.episode.url,
      'anix-stream://video1.cdnlibs.org/.%D0%B0s/uploads/ep1_1080.mp4',
    );
    assert.deepEqual(epDetail.episode.skip, { opening: { start: 70, end: 160 }, ending: null });
    assert.deepEqual(epDetail.episode.qualityMap, {
      '360': 'anix-stream://video1.cdnlibs.org/.%D0%B0s/uploads/ep1_360.mp4',
      '1080': 'anix-stream://video1.cdnlibs.org/.%D0%B0s/uploads/ep1_1080.mp4',
    });

    const proxy = 'https://api.anixapp.com/tv/media';
    let probes = 0;
    const withUnavailableQuality = createCustomSources({
      fetcher,
      resolveAnimeLibStream: async (url) => {
        probes++;
        return url.endsWith('_1080.mp4') ? null : proxy;
      },
    });
    const fallback = await withUnavailableQuality.getEpisode(releaseEndpoints, 19000, animeLibSource.id, 1);
    assert.equal(fallback.episode.url, proxy);
    assert.equal(fallback.episode.currentQuality, '360');
    assert.deepEqual(fallback.episode.qualityMap, { '360': proxy });
    assert.equal(probes, 2);
    await withUnavailableQuality.getEpisode(releaseEndpoints, 19000, animeLibSource.id, 1);
    assert.equal(probes, 3, 'only the failed quality needs another probe');
  });

  it('resolves YummyAnime CVH with the embed origin and prefers HLS', async () => {
    const { createCustomSources } = await import('../custom-sources.mjs');
    const seenUa = [];
    let progressive = false;
    const fetcher = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const ua = init?.headers?.['User-Agent'] ?? '';
      if (url.hostname === 'api.yani.tv' && url.pathname === '/search') {
        return jsonResponse({ response: [{ anime_id: 777, remote_ids: { shikimori_id: 52991 } }] });
      }
      if (url.hostname === 'api.yani.tv' && url.pathname === '/anime/777/videos') {
        return jsonResponse({
          response: [{
            number: 1,
            iframe_url: 'https://ru.yummyani.me/iframeCVH.html?dubbing_code=AniLiberty&anime_id=52991&episode=1',
            data: { dubbing: 'Озвучка AniLibria', player: 'Плеер CVH' },
          }],
        });
      }
      if (url.hostname === 'plapi.cdnvideohub.com' && url.pathname.endsWith('/playlist')) {
        seenUa.push(ua);
        return jsonResponse({ items: [{ episode: '01', voiceStudio: ' AniLiberty ', vkId: '999' }] });
      }
      if (url.hostname === 'plapi.cdnvideohub.com' && url.pathname.endsWith('/video/999')) {
        seenUa.push(ua);
        if (init.headers.Origin !== 'https://ru.yummyani.me' || init.headers.Referer !== 'https://ru.yummyani.me/') {
          return jsonResponse({ error: 'forbidden' }, 403);
        }
        return jsonResponse({
          sources: {
            dashUrl: 'https://vd1.okcdn.ru/?id=1',
            hlsUrl: 'https://vd1.okcdn.ru/video.m3u8?id=1',
            ...(progressive && {
              mpegFullHdUrl: 'https://vd1.okcdn.ru/1080.mp4',
              mpegHighUrl: 'https://vd1.okcdn.ru/720.mp4',
              mpegMediumUrl: 'https://vd1.okcdn.ru/480.mp4',
            }),
          },
        });
      }
      if (url.hostname === 'vd1.okcdn.ru' && url.pathname === '/video.m3u8') {
        return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\nchunk.m3u8\n', { status: 200 });
      }
      if (url.hostname === 'vd1.okcdn.ru' && /^\/(720|1080)\.mp4$/.test(url.pathname)) {
        return new Response(new Uint8Array(32), { status: 206, headers: { 'Content-Type': 'video/mp4' } });
      }
      return jsonResponse({}, 404);
    };

    const releaseEndpoints = {
      async info(id) { return { release: { id, title_original: 'Frieren', shikimori_id: 52991 } }; },
      async getDubbers() { return { code: 0, types: [{ id: 10, name: 'AniLiberty' }] }; },
      async getDubberSources() { return { code: 0, sources: [] }; },
      async getEpisodes() { return { code: 0, episodes: [] }; },
      async getEpisode() { return { code: 0, episode: null }; },
    };

    const custom = createCustomSources({ fetcher });
    const sourcesRes = await custom.getDubberSources(releaseEndpoints, 1, 10);
    const cvh = sourcesRes.sources.find((s) => s.name === 'CVH (YummyAnime)');
    assert.ok(cvh);
    const web = await custom.getEpisode(releaseEndpoints, 1, cvh.id, 1, true);
    assert.equal(web.episode, null);
    assert.equal(seenUa.length, 0);
    const ep = await custom.getEpisode(releaseEndpoints, 1, cvh.id, 1);
    assert.equal(ep.episode.url, 'https://vd1.okcdn.ru/video.m3u8?id=1');
    assert.ok(seenUa.every((ua) => ua.includes('Chrome/122.0.0.0')));
    progressive = true;
    const direct = await createCustomSources({ fetcher }).getEpisode(releaseEndpoints, 1, cvh.id, 1);
    assert.deepEqual(direct.episode.qualityMap, {
      720: 'https://vd1.okcdn.ru/720.mp4',
      1080: 'https://vd1.okcdn.ru/1080.mp4',
    });
  });

  it('adds studio sources to an existing dub and exposes a new studio dub', async () => {
    const { createCustomSources } = await import('../custom-sources.mjs');
    let playlists = 0;
    const fetcher = async (input) => {
      const url = new URL(input);
      if (url.hostname === 'api.animevost.org' && url.pathname === '/v1/search') {
        return jsonResponse({ data: [{ id: 123, title: 'Sousou no Frieren [1-28 из 28]', year: '2023' }] });
      }
      if (url.hostname === 'api.animevost.org' && url.pathname === '/v1/playlist') {
        playlists++;
        return jsonResponse([{ name: '1 episode', std: 'https://media.animevost.org/1.mp4' }]);
      }
      if (url.hostname === 'sb.sameband.studio') {
        if (url.pathname.startsWith('/anime/37-')) return new Response('<iframe src="/v/play/frieren.html"></iframe>');
        if (url.pathname === '/v/play/frieren.html') return new Response('new Playerjs({file:"/v/list/frieren.txt"})');
        if (url.pathname === '/v/list/frieren.txt') return jsonResponse([{ title: '1', file: '[480p]/v/480.m3u8,[720p]/v/720.m3u8' }]);
      }
      return jsonResponse({}, 404);
    };
    const release = {
      async info() { return { release: { title_original: 'Sousou no Frieren', year: 2023 } }; },
      async getDubbers() { return { code: 0, types: [{ id: 10, name: 'AnimeVost' }] }; },
      async getDubberSources() { return { code: 0, sources: [{ id: 9, name: 'Kodik' }] }; },
    };
    const custom = createCustomSources({ fetcher, prepareStream: sourceStreamUrl });
    const { types } = await custom.getDubbers(release, 1);
    assert.deepEqual(types.map(({ name }) => name), ['AnimeVost', 'Studio Band']);
    const vost = await custom.getDubberSources(release, 1, 10);
    assert.deepEqual(vost.sources.map(({ name }) => name), ['Kodik', 'AnimeVost']);
    assert.equal(playlists, 1, 'discovery and sources share a playlist even without a Shikimori ID');
    const band = await custom.getDubberSources(release, 1, types[1].id);
    assert.equal(band.sources[0].max_quality, 720);
    const participant = createCustomSources({ fetcher, prepareStream: sourceStreamUrl });
    const joined = await participant.getEpisode({ info: release.info }, 1, band.sources[0].id, 1);
    assert.equal(joined.episode.currentQuality, '720');
    const { episode } = await custom.getEpisode(release, 1, band.sources[0].id, 1);
    assert.deepEqual(episode.qualityMap, {
      480: 'anix-stream://sb.sameband.studio/v/480.m3u8',
      720: 'anix-stream://sb.sameband.studio/v/720.m3u8',
    });
  });

  it('prefers main AnimeLib series over Mini Anime spinoff when long title_original only matches spinoff', async () => {
    const { createCustomSources } = await import('../custom-sources.mjs');
    const fullRu = 'Безжалостная леди Ния Листон: Единственная в своём роде история воительницы-богоубийцы, перевоплотившейся в болезненную аристократку';
    const fullOrig = 'Kyouran Reijou Nia Liston: Byoujaku Reijou ni Tensei shita Kamigoroshi no Bujin no Karei naru Musouroku';

    const fetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const isLibApi = url.hostname === 'api.cdnlibs.org' || url.hostname === 'api.imglib.info';
      if (isLibApi && url.pathname === '/api/anime') {
        const q = url.searchParams.get('q') ?? '';
        if (q === fullOrig) {
          return jsonResponse({
            data: [{ id: 27521, name: `${fullOrig} Mini Anime`, rus_name: 'Безжалостная леди Ния Листон: Мини-аниме' }],
          });
        }
        return jsonResponse({
          data: [
            { id: 27521, name: `${fullOrig} Mini Anime`, rus_name: 'Безжалостная леди Ния Листон: Мини-аниме' },
            { id: 26825, name: 'Kyouran Reijou Nia Liston', rus_name: fullRu },
          ],
        });
      }
      if (isLibApi && url.pathname === '/api/episodes') {
        const animeId = url.searchParams.get('anime_id');
        return jsonResponse({
          data: animeId === '26825' ? [{ id: 146766, anime_id: 26825, number: '1', season: '1' }] : [],
        });
      }
      if (isLibApi && url.pathname === '/api/episodes/146766') {
        return jsonResponse({
          data: {
            id: 146766,
            anime_id: 26825,
            number: '1',
            players: [
              { id: 1, player: 'Animelib', team: { id: 64748, name: 'AniLiberty (AniLibria)' }, video: { quality: [{ href: '/uploads/nia_1080.mp4', quality: 1080 }] } },
              { id: 2, player: 'Animelib', team: { id: 10, name: 'Studio Band' }, video: { quality: [{ href: '/uploads/sb_2160.mp4', quality: 2160 }] } },
            ],
          },
        });
      }
      return jsonResponse({}, 404);
    };

    const releaseEndpoints = {
      async info(id) { return { release: { id, title_original: fullOrig, title_ru: fullRu, shikimori_id: 60123 } }; },
      async getDubbers() { return { code: 0, types: [{ id: 10, name: 'AniLiberty' }, { id: 20, name: 'Studio Band' }] }; },
      async getDubberSources() { return { code: 0, sources: [] }; },
      async getEpisodes() { return { code: 0, episodes: [] }; },
      async getEpisode() { return { code: 0, episode: null }; },
    };

    const custom = createCustomSources({ fetcher });
    const aniLibertySources = await custom.getDubberSources(releaseEndpoints, 20672, 10);
    const studioBandSources = await custom.getDubberSources(releaseEndpoints, 20672, 20);
    assert.ok(aniLibertySources.sources.some((s) => s.name === 'AnimeLib'));
    assert.ok(studioBandSources.sources.some((s) => s.name === 'AnimeLib'));
  });

  it('samples long AnimeLib series (>24 episodes) and lazy-resolves unsampled episodes with API failover', async () => {
    const { createCustomSources } = await import('../custom-sources.mjs');
    const detailFetches = [];
    const totalEps = 30;
    const allEps = Array.from({ length: totalEps }, (_, i) => ({
      id: 5000 + i + 1,
      anime_id: 999,
      number: String(i + 1),
      season: '1',
    }));

    const fetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      // Simulate primary api.cdnlibs.org failure on first call -> failover to api.imglib.info
      if (url.hostname === 'api.cdnlibs.org' && url.pathname === '/api/anime') {
        throw new Error('primary timeout');
      }
      if (url.hostname === 'api.imglib.info' && url.pathname === '/api/anime') {
        return jsonResponse({ data: [{ id: 999, name: 'Long Show', rus_name: 'Длинное шоу' }] });
      }
      if (url.pathname === '/api/episodes') {
        return jsonResponse({ data: allEps });
      }
      const epMatch = /^\/api\/episodes\/(\d+)$/.exec(url.pathname);
      if (epMatch) {
        const epId = Number(epMatch[1]);
        detailFetches.push(epId);
        return jsonResponse({
          data: {
            id: epId,
            anime_id: 999,
            number: String(epId - 5000),
            players: [
              {
                id: 1,
                player: 'Animelib',
                team: { id: 10, name: 'Studio Band' },
                video: { quality: [{ href: `/uploads/ep_${epId - 5000}_1080.mp4`, quality: 1080 }] },
              },
            ],
          },
        });
      }
      return jsonResponse({}, 404);
    };

    const releaseEndpoints = {
      async info(id) { return { release: { id, title_original: 'Long Show', title_ru: 'Длинное шоу' } }; },
      async getDubbers() { return { code: 0, types: [{ id: 10, name: 'Studio Band' }] }; },
      async getDubberSources() { return { code: 0, sources: [] }; },
      async getEpisodes() { return { code: 0, episodes: [] }; },
      async getEpisode() { return { code: 0, episode: null }; },
    };

    const custom = createCustomSources({ fetcher });
    const srcs = await custom.getDubberSources(releaseEndpoints, 30000, 10);
    const lib = srcs.sources.find((s) => s.name === 'AnimeLib');
    assert.ok(lib);
    assert.equal(lib.episodes_count, 30);
    // Should sample only 12 episodes, NOT all 30!
    assert.equal(detailFetches.length, 12);

    // Unsampled episode (e.g. ep 10 -> 5010) lazy-resolves on getEpisode
    const ep10 = await custom.getEpisode(releaseEndpoints, 30000, lib.id, 10);
    assert.equal(ep10.episode.url, 'https://video1.cdnlibs.org/.%D0%B0s/uploads/ep_10_1080.mp4');
    assert.equal(detailFetches.includes(5010), true);
  });

  it('forwards Content-Length and normalized Accept-Ranges on anix-stream:// progressive responses', () => {
    const { buildStreamResponseHeaders } = require('../source-stream-protocol');
    const upstreamHeaders = new Headers({
      'content-type': 'video/mp4',
      'content-length': '485292971',
      'content-range': 'bytes 0-485292970/485292971',
      'accept-ranges': 'bytes, bytes',
    });
    const out = buildStreamResponseHeaders(upstreamHeaders, 206);
    assert.equal(out.get('content-type'), 'video/mp4');
    assert.equal(out.get('content-length'), '485292971');
    assert.equal(out.get('content-range'), 'bytes 0-485292970/485292971');
    assert.equal(out.get('accept-ranges'), 'bytes');
    assert.match(out.get('access-control-expose-headers') || '', /Content-Length/);
  });
});
