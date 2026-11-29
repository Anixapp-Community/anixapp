import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

describe('Step 1: Source domain config, SovetRomantica isolation, AnimeGO + Aniboom E2E', () => {
  it('1. validates centralized source-domains config structure and CJS constants merge', async () => {
    const domains = await import('../electron/lib/source-domains.mjs');
    const constants = require('../electron/lib/constants.js');

    for (const requiredId of ['sovetromantica', 'animego', 'aniboom', 'animejoy', 'animaunt', 'anistar', 'anidub', 'shiza', 'telegram', 'torrserver']) {
      const cfg = domains.getSourceConfig(requiredId);
      assert.ok(cfg, `missing config entry for ${requiredId}`);
      assert.equal(cfg.id, requiredId);
      assert.equal(typeof cfg.name, 'string');
      assert.equal(typeof cfg.enabled, 'boolean');
      assert.equal(typeof cfg.baseUrl, 'string');
      assert.ok(Array.isArray(cfg.mirrors));
      assert.ok(Array.isArray(cfg.hosts));
      assert.ok(cfg.headers && typeof cfg.headers === 'object');
    }

    assert.equal(domains.isSourceEnabled('sovetromantica'), false);
    assert.equal(domains.isSourceEnabled('animego'), true);
    assert.equal(domains.isSourceEnabled('aniboom'), true);
    assert.equal(domains.getSourceConfig('animego').baseUrl, 'https://animego.me');
    assert.ok(domains.getSourceConfig('animego').mirrors.includes('https://animego.org'));
    assert.equal(domains.getSourceHeaders('aniboom').Referer, 'https://aniboom.one/');
    assert.equal(domains.getSourceHeaders('aniboom').Origin, 'https://aniboom.one');

    assert.ok(constants.VIDEO_HOSTS.includes('animego.me'));
    assert.ok(constants.VIDEO_HOSTS.includes('aniboom.one'));
    assert.ok(domains.matchesSourceHost('https://amelia.ya-low1.site/9z/test/master.m3u8', 'aniboom'));

    assert.equal(domains.registerDynamicMediaHost('https://custom-edge.example.com/v/master.m3u8', 'aniboom'), true);
    assert.equal(domains.getDynamicMediaOrigin('custom-edge.example.com'), 'https://aniboom.one');
    domains.clearDynamicMediaHosts();
  });

  it('2. isolates disabled SovetRomantica without network calls or exceptions', async () => {
    const {
      getDirectVideoLink,
      getSovetRomanticaDirectLink,
      isHtmlPlayerPage,
    } = require('../electron/lib/direct-video-link.js');

    const domains = await import('../electron/lib/source-domains.mjs');
    const embedUrl = `${domains.getSourceConfig('sovetromantica').baseUrl}/embed/episode_1249_1-subtitles`;

    assert.equal(isHtmlPlayerPage(embedUrl), true);

    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      fetchCalled = true;
      throw new Error('Network call must not happen for disabled source');
    };
    try {
      const directDisabled = await getSovetRomanticaDirectLink(embedUrl);
      assert.equal(directDisabled.directUrl, null);
      assert.equal(directDisabled.error, 'SOURCE_DISABLED');
      assert.deepEqual(directDisabled.qualityMap, {});

      const viaDispatch = await getDirectVideoLink(embedUrl);
      assert.equal(viaDispatch.directUrl, null);
      assert.equal(viaDispatch.error, 'SOURCE_DISABLED');
      assert.equal(fetchCalled, false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('3. isolates network/parse failures cleanly without throwing', async () => {
    const { searchAnimeGoTitles, resolveAniboomStream } = await import('../electron/lib/providers/animego.mjs');
    const failingFetch = async () => {
      throw new Error('Simulated network timeout');
    };
    const emptySearch = await searchAnimeGoTitles('Клинок', { fetcher: failingFetch });
    assert.deepEqual(emptySearch, []);

    const badEmbed = await resolveAniboomStream('https://aniboom.one/embed/broken', { fetcher: failingFetch });
    assert.equal(badEmbed.directUrl, null);
    assert.ok(badEmbed.error);
  });

  it('4 & 5. searches AnimeGO, extracts Aniboom .m3u8 stream with headers, verifies HTTP 200/206, and integrates customSources', async (t) => {
    const {
      searchAnimeGoTitles,
      fetchAnimeGoPlayerData,
      findAnimeGoForRelease,
      resolveAniboomStream,
    } = await import('../electron/lib/providers/animego.mjs');
    const { getDirectVideoLink } = require('../electron/lib/direct-video-link.js');
    const { sourceStreamUrl } = (() => {
      // source-stream-protocol requires 'electron' only when registering scheme/protocol; mock safely in plain Node test.
      const Module = require('node:module');
      const origLoad = Module._load;
      Module._load = function patchedLoad(request, ...rest) {
        if (request === 'electron') return { protocol: { registerSchemesAsPrivileged() {}, handle() {} } };
        return origLoad.call(this, request, ...rest);
      };
      try {
        return require('../electron/lib/source-stream-protocol.js');
      } finally {
        Module._load = origLoad;
      }
    })();
    const { createCustomSources } = await import('../electron/lib/custom-sources.mjs');

    // Step A: Direct AnimeGO catalog search for "Клинок, рассекающий демонов" + episode & Aniboom stream extraction
    const results = await searchAnimeGoTitles('Клинок, рассекающий демонов');
    assert.ok(Array.isArray(results) && results.length > 0, 'AnimeGO search returned no results');
    const first = results[0];
    assert.ok(Number.isSafeInteger(first.id) && first.id > 0, 'Invalid anime ID in first search result');

    const firstPlayer = await fetchAnimeGoPlayerData(first.id);
    assert.ok(firstPlayer.episodes.length > 0, 'First result episodes list must not be empty');
    const firstTr = firstPlayer.translations.find((tr) => tr.episodes.length > 0);
    assert.ok(firstTr, 'At least one Aniboom translation must have episodes');
    const embedUrl = firstTr.episodes[0].embedUrl;
    assert.ok(embedUrl.includes('aniboom.one/embed/'), `Unexpected embed URL: ${embedUrl}`);

    const direct = await resolveAniboomStream(embedUrl);
    assert.ok(direct.directUrl && /^https:\/\/.+\.m3u8/i.test(direct.directUrl), `Invalid directUrl: ${direct.directUrl}`);
    assert.ok(Object.keys(direct.qualityMap).length >= 1, 'qualityMap must include at least one quality');
    assert.equal(direct.downloadHeaders.Referer, 'https://aniboom.one/');
    assert.equal(direct.downloadHeaders.Origin, 'https://aniboom.one');
    assert.ok(direct.downloadHeaders['User-Agent']);

    // Verify dynamic CDN host mapping in anix-stream:// protocol helper
    const cdnHost = new URL(direct.directUrl).hostname;
    const streamProtoUrl = sourceStreamUrl(direct.directUrl);
    assert.equal(streamProtoUrl, direct.directUrl.replace(/^https:/, 'anix-stream:'), `Expected anix-stream:// for ${cdnHost}`);

    // Verify getDirectVideoLink dispatcher handles Aniboom identically
    const dispatched = await getDirectVideoLink(embedUrl);
    assert.ok(dispatched.directUrl && dispatched.directUrl.includes('.m3u8'));
    assert.equal(dispatched.downloadHeaders.Referer, 'https://aniboom.one/');

    // Step B: HTTP 200/206 verification on extracted playlist URL & segment with extractor headers
    const playlistRes = await fetch(direct.directUrl, {
      method: 'GET',
      headers: { ...direct.downloadHeaders, Range: 'bytes=0-1024' },
      signal: AbortSignal.timeout(8000),
    });
    assert.ok(
      playlistRes.status === 200 || playlistRes.status === 206,
      `Expected HTTP 200/206 on playlist, got ${playlistRes.status}`,
    );
    const playlistBody = await playlistRes.text();
    assert.ok(playlistBody.includes('#EXTM3U'), 'Playlist body should be valid M3U8');

    const variantPath = playlistBody.split(/\r?\n/).find((line) => line && !line.startsWith('#'));
    if (variantPath) {
      const variantUrl = new URL(variantPath, direct.directUrl).href;
      const vRes = await fetch(variantUrl, {
        method: 'GET',
        headers: direct.downloadHeaders,
        signal: AbortSignal.timeout(8000),
      });
      assert.ok(vRes.ok, `Expected ok response for variant playlist, got ${vRes.status}`);
      const vText = await vRes.text();
      const segPath = vText.split(/\r?\n/).find((line) => line && !line.startsWith('#'));
      if (segPath) {
        const segUrl = new URL(segPath, variantUrl).href;
        const segRes = await fetch(segUrl, {
          method: 'HEAD',
          headers: direct.downloadHeaders,
          signal: AbortSignal.timeout(8000),
        });
        assert.ok(
          segRes.status === 200 || segRes.status === 206,
          `Expected HTTP 200/206 on media segment, got ${segRes.status}`,
        );
      }
    }

    // Step C: Exact season matching guard + full createCustomSources pipeline
    const mismatched = await findAnimeGoForRelease({
      titleRu: 'Клинок, рассекающий демонов',
      titleOrig: 'Kimetsu no Yaiba',
      year: 2019,
    });
    if (mismatched) {
      assert.ok(Math.abs((mismatched.anime.year || 2019) - 2019) <= 1, 'Should not match sequel season from a different year');
    }

    const exactArc = await findAnimeGoForRelease({
      titleRu: first.titleRu,
      titleOrig: first.titleOrig,
      year: first.year,
    });
    assert.ok(exactArc && exactArc.translations.length > 0, 'Exact title match must resolve AnimeGO translations');

    const releaseStub = {
      async info() {
        return {
          release: {
            id: 777002,
            title_ru: first.titleRu,
            title_original: first.titleOrig,
            year: first.year,
          },
        };
      },
      async getDubbers() {
        return { code: 0, types: [] };
      },
      async getDubberSources() {
        return { code: 0, sources: [] };
      },
    };
    const custom = createCustomSources();
    const dubbers = await custom.getDubbers(releaseStub, 777002);
    assert.ok((dubbers.types ?? []).length > 0, 'createCustomSources.getDubbers should discover external dubbers');

    let animeGoSrc = null;
    for (const dub of dubbers.types ?? []) {
      const srcs = await custom.getDubberSources(releaseStub, 777002, dub.id);
      const hit = (srcs.sources ?? []).find((s) => s.name === 'AnimeGO');
      if (hit) {
        animeGoSrc = hit;
        break;
      }
    }
    assert.ok(animeGoSrc && animeGoSrc.episodes_count > 0, 'getDubberSources should expose AnimeGO on matching dubber');
    const ep1 = await custom.getEpisode(releaseStub, 777002, animeGoSrc.id, firstPlayer.episodes[0].position);
    assert.ok(ep1?.episode?.url && /\.m3u8/i.test(ep1.episode.url), 'getEpisode should resolve Aniboom .m3u8');
    assert.equal(ep1.episode.iframe, false);
    assert.equal(ep1.episode.downloadHeaders?.Referer, 'https://aniboom.one/');

    t.diagnostic(JSON.stringify({
      matchedTitle: `${first.titleRu} (id=${first.id})`,
      sampleStreamUrl: direct.directUrl,
      quality: direct.quality,
      qualityMap: direct.qualityMap,
      downloadHeaders: direct.downloadHeaders,
    }));
  });
});
