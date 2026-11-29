import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

describe('Step 3: DreamCast & Studio Band (SameBand) modular refactoring', () => {
  it('1. validates dreamcast & sameband domain configs and presence in VIDEO_HOSTS', async () => {
    const domains = await import('../electron/lib/source-domains.mjs');
    const constants = require('../electron/lib/constants.js');

    const dreamcast = domains.getSourceConfig('dreamcast');
    assert.ok(dreamcast);
    assert.equal(dreamcast.enabled, true);
    assert.equal(dreamcast.baseUrl, 'https://dreamerscast.com');
    assert.equal(dreamcast.headers.Referer, 'https://dreamerscast.com/');
    assert.equal(dreamcast.headers.Origin, 'https://dreamerscast.com');

    const sameband = domains.getSourceConfig('sameband');
    assert.ok(sameband);
    assert.equal(sameband.enabled, true);
    assert.equal(sameband.baseUrl, 'https://sameband.studio');
    assert.ok(sameband.mirrors.includes('https://sb.sameband.studio'));
    assert.equal(sameband.headers.Referer, 'https://sameband.studio/');
    assert.equal(sameband.headers.Origin, 'https://sameband.studio');

    assert.ok(constants.VIDEO_HOSTS.includes('dreamerscast.com'));
    assert.ok(constants.VIDEO_HOSTS.includes('play.dreamerscast.com'));
    assert.ok(constants.VIDEO_HOSTS.includes('sameband.studio'));
    assert.ok(constants.VIDEO_HOSTS.includes('sb.sameband.studio'));
    assert.ok(domains.matchesSourceHost('https://edge.dreamerscast.com/hls/1/master.m3u8', 'dreamcast'));
    assert.ok(domains.matchesSourceHost('https://cdn.sameband.studio/v/720.m3u8', 'sameband'));
  });

  it('2. isolates network timeouts cleanly in DreamCast and SameBand without uncaught throws', async () => {
    const dreamcast = await import('../electron/lib/providers/dreamcast.mjs');
    const sameband = await import('../electron/lib/providers/sameband.mjs');

    const timeoutFetch = (_url, init = {}) => new Promise((_resolve, reject) => {
      if (init.signal?.aborted) {
        reject(new DOMException('The operation timed out', 'TimeoutError'));
        return;
      }
      init.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation timed out', 'TimeoutError'));
      }, { once: true });
    });

    assert.deepEqual(
      await dreamcast.searchDreamCastTitles('Frieren', { fetcher: timeoutFetch, timeoutMs: 25 }),
      [],
    );
    assert.deepEqual(
      await dreamcast.fetchDreamCastEpisodes({ titleRu: 'Frieren', titleOrig: 'Sousou no Frieren' }, { fetcher: timeoutFetch, timeoutMs: 25 }),
      [],
    );
    const dcErr = await dreamcast.resolveDreamCastStream('https://dreamerscast.com/home/release/524', { fetcher: timeoutFetch, timeoutMs: 25 });
    assert.equal(dcErr.directUrl, null);
    assert.ok(dcErr.error);

    assert.deepEqual(
      await sameband.searchSameBandTitles('Подземелье вкусностей', { fetcher: timeoutFetch, timeoutMs: 25 }),
      [],
    );
    assert.deepEqual(
      await sameband.fetchSameBandEpisodes({ titleRu: 'Подземелье вкусностей', titleOrig: 'Dungeon Meshi' }, { fetcher: timeoutFetch, timeoutMs: 25 }),
      [],
    );
    const sbErr = await sameband.resolveSameBandStream('https://sameband.studio/anime/99-test.html', { fetcher: timeoutFetch, timeoutMs: 25 });
    assert.equal(sbErr.directUrl, null);
    assert.ok(sbErr.error);
  });

  it('3. parses DreamCast release HTML + packed PlayerJS script and attaches downloadHeaders', async () => {
    const {
      fetchDreamCastEpisodes,
      resolveDreamCastStream,
      clearDreamCastKeysCache,
    } = await import('../electron/lib/providers/dreamcast.mjs');
    clearDreamCastKeysCache();

    const playlistJson = JSON.stringify({
      file: [
        {
          title: 'Серия 1',
          file: 'https://play.dreamerscast.com/dash/ep1/manifest.mpd or https://play.dreamerscast.com/hls/ep1/master.m3u8',
        },
        {
          title: 'Серия 2',
          file: 'https://play.dreamerscast.com/hls/ep2/master.m3u8',
        },
      ],
    });
    const marker = `//${Buffer.from(encodeURIComponent('DCKEY0')).toString('base64')}`;
    const b64Payload = Buffer.from(encodeURIComponent(playlistJson)).toString('base64');
    const encodedPlaylist = `#2${b64Payload.slice(0, 6)}${marker}${b64Payload.slice(6)}`;

    const saltAbc = 'ABCDEFGHIJKLMabcdefghijklmNOPQRSTUVWXYZnopqrstuvwxyz0123456789+/=';
    const stdAbc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    const stdB64 = Buffer.from(JSON.stringify({ bk0: 'DCKEY0' }), 'utf8').toString('base64');
    const rawU = `#0${[...stdB64].map((c) => saltAbc[stdAbc.indexOf(c)]).join('')}`;
    const packedJs = String.raw`eval(function(p,a,c,k,e,d){return p}('0:\'${rawU}\\';',1,1,'u|'.split('|'),0,{}))`;

    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.hostname === 'dreamerscast.com' && url.pathname === '/') {
        return jsonResponse({
          releases: [
            {
              id: 777,
              russian: 'Провожающая в последний путь Фрирен 2',
              original: 'Sousou no Frieren 2nd Season',
              dateissue: 2026,
              url: '/home/release/777-frieren-2',
            },
          ],
        });
      }
      if (url.hostname === 'dreamerscast.com' && url.pathname === '/home/release/777-frieren-2') {
        return new Response(
          `<script src="/js/playerjs.min.js?v=dc777"></script><script>new Playerjs("${encodedPlaylist}");</script>`,
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
        );
      }
      if (url.hostname === 'dreamerscast.com' && url.pathname === '/js/playerjs.min.js') {
        return new Response(packedJs, { status: 200, headers: { 'content-type': 'application/javascript' } });
      }
      if (url.href === 'https://play.dreamerscast.com/hls/ep1/master.m3u8') {
        return new Response('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080,BANDWIDTH=3000000\n1080.m3u8\n', { status: 200 });
      }
      return jsonResponse({}, 404);
    };

    const episodes = await fetchDreamCastEpisodes(
      { titleRu: 'Провожающая в последний путь Фрирен 2', titleOrig: 'Sousou no Frieren 2nd Season', year: 2026 },
      { fetcher: mockFetcher },
    );
    assert.equal(episodes.length, 2);
    assert.equal(episodes[0].url, 'https://play.dreamerscast.com/hls/ep1/master.m3u8');
    assert.equal(episodes[0].downloadHeaders.Referer, 'https://dreamerscast.com/');
    assert.equal(episodes[0].downloadHeaders.Origin, 'https://dreamerscast.com');

    const stream = await resolveDreamCastStream(episodes[0].url, { fetcher: mockFetcher });
    assert.equal(stream.directUrl, 'https://play.dreamerscast.com/hls/ep1/master.m3u8');
    assert.equal(stream.quality, '1080');
    assert.equal(stream.qualityMap['1080'], 'https://play.dreamerscast.com/hls/ep1/1080.m3u8');
    assert.equal(stream.downloadHeaders.Referer, 'https://dreamerscast.com/');
    assert.equal(stream.downloadHeaders.Origin, 'https://dreamerscast.com');
  });

  it('4. parses Studio Band (SameBand) search, /pl/a, /v/list JSON and attaches downloadHeaders', async () => {
    const {
      fetchSameBandEpisodes,
      resolveSameBandStream,
    } = await import('../electron/lib/providers/sameband.mjs');

    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.hostname === 'sameband.studio' && url.pathname === '/index.php') {
        return new Response(
          '<div class="col-auto"><div class="poster" title="Подземелье вкусностей"><a href="/anime/55-dungeon-meshi.html"></a></div></div>',
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
        );
      }
      if (url.hostname === 'sameband.studio' && url.pathname === '/anime/55-dungeon-meshi.html') {
        return new Response('<iframe src="/pl/a/55.html"></iframe>', { status: 200 });
      }
      if (url.hostname === 'sameband.studio' && url.pathname === '/pl/a/55.html') {
        return new Response('new Playerjs({file:"/v/list/55.json"})', { status: 200 });
      }
      if (url.hostname === 'sameband.studio' && url.pathname === '/v/list/55.json') {
        return jsonResponse([
          { title: '1 серия', file: '[480p]/v/55_480.m3u8,[720p]/v/55_720.m3u8,[1080p]/v/55_1080.m3u8' },
          { title: '2 серия', file: '[720p]/v/55_2_720.m3u8' },
        ]);
      }
      return jsonResponse({}, 404);
    };

    const episodes = await fetchSameBandEpisodes(
      { titleRu: 'Подземелье вкусностей', titleOrig: 'Dungeon Meshi', year: 2024 },
      { fetcher: mockFetcher },
    );
    assert.equal(episodes.length, 2);
    assert.deepEqual(episodes[0].qualities, {
      480: 'https://sameband.studio/v/55_480.m3u8',
      720: 'https://sameband.studio/v/55_720.m3u8',
      1080: 'https://sameband.studio/v/55_1080.m3u8',
    });
    assert.equal(episodes[0].downloadHeaders.Referer, 'https://sameband.studio/');
    assert.equal(episodes[0].downloadHeaders.Origin, 'https://sameband.studio');

    const stream = await resolveSameBandStream('https://sameband.studio/pl/a/55.html', { fetcher: mockFetcher });
    assert.equal(stream.directUrl, 'https://sameband.studio/v/55_1080.m3u8');
    assert.equal(stream.quality, '1080');
    assert.equal(stream.downloadHeaders.Referer, 'https://sameband.studio/');
    assert.equal(stream.downloadHeaders.Origin, 'https://sameband.studio');
  });

  it('5. verifies createCustomSources TEAM_ALIASES mapping & downloadHeaders propagation and direct-video-link dispatch', async () => {
    const { createCustomSources } = await import('../electron/lib/custom-sources.mjs');
    const { getDirectVideoLink } = require('../electron/lib/direct-video-link.js');

    const releaseEndpoints = {
      async info() {
        return {
          release: {
            id: 88801,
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
            { id: 10, name: 'DreamersCast' },
            { id: 20, name: 'Студийная Банда' },
          ],
        };
      },
      async getDubberSources() {
        return { code: 0, sources: [] };
      },
    };

    const playlistJson = JSON.stringify({
      file: [{ title: 'Серия 1', file: 'https://play.dreamerscast.com/hls/f1/master.m3u8' }],
    });
    const marker = `//${Buffer.from(encodeURIComponent('K0')).toString('base64')}`;
    const b64Payload = Buffer.from(encodeURIComponent(playlistJson)).toString('base64');
    const encodedPlaylist = `#2${b64Payload.slice(0, 6)}${marker}${b64Payload.slice(6)}`;
    const saltAbc = 'ABCDEFGHIJKLMabcdefghijklmNOPQRSTUVWXYZnopqrstuvwxyz0123456789+/=';
    const stdAbc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    const stdB64 = Buffer.from(JSON.stringify({ bk0: 'K0' }), 'utf8').toString('base64');
    const rawU = `#0${[...stdB64].map((c) => saltAbc[stdAbc.indexOf(c)]).join('')}`;
    const packedJs = String.raw`eval(function(p,a,c,k,e,d){return p}('0:\'${rawU}\\';',1,1,'u|'.split('|'),0,{}))`;

    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.hostname === 'dreamerscast.com' && url.pathname === '/') {
        return jsonResponse({
          releases: [{
            id: 1,
            russian: 'Провожающая в последний путь Фрирен',
            original: 'Sousou no Frieren',
            dateissue: 2023,
            url: '/home/release/1-frieren',
          }],
        });
      }
      if (url.hostname === 'dreamerscast.com' && url.pathname === '/home/release/1-frieren') {
        return new Response(`<script src="/js/playerjs.min.js?v=888"></script><script>new Playerjs("${encodedPlaylist}");</script>`);
      }
      if (url.hostname === 'dreamerscast.com' && url.pathname === '/js/playerjs.min.js') {
        return new Response(packedJs);
      }
      if (url.hostname === 'sb.sameband.studio') {
        if (url.pathname.startsWith('/anime/37-')) return new Response('<iframe src="/v/play/f1.html"></iframe>');
        if (url.pathname === '/v/play/f1.html') return new Response('new Playerjs({file:"/v/list/f1.json"})');
        if (url.pathname === '/v/list/f1.json') return jsonResponse([{ title: '1', file: '[720p]/v/f1_720.m3u8' }]);
      }
      return jsonResponse({}, 404);
    };

    const custom = createCustomSources({ fetcher: mockFetcher });
    const dubbers = await custom.getDubbers(releaseEndpoints, 88801);
    assert.deepEqual(dubbers.types.map((t) => t.name), ['DreamersCast', 'Студийная Банда']);

    const dcSources = await custom.getDubberSources(releaseEndpoints, 88801, 10);
    const dcSrc = dcSources.sources.find((s) => s.name === 'DreamCast');
    assert.ok(dcSrc, 'DreamersCast alias should merge DreamCast source');
    const dcEp1 = await custom.getEpisode(releaseEndpoints, 88801, dcSrc.id, 1);
    assert.equal(dcEp1.episode.url, 'https://play.dreamerscast.com/hls/f1/master.m3u8');
    assert.equal(dcEp1.episode.downloadHeaders.Referer, 'https://dreamerscast.com/');
    assert.equal(dcEp1.episode.downloadHeaders.Origin, 'https://dreamerscast.com');

    const sbSources = await custom.getDubberSources(releaseEndpoints, 88801, 20);
    const sbSrc = sbSources.sources.find((s) => s.name === 'SameBand');
    assert.ok(sbSrc, 'Студийная Банда alias should merge SameBand source');
    const sbEp1 = await custom.getEpisode(releaseEndpoints, 88801, sbSrc.id, 1);
    assert.equal(sbEp1.episode.url, 'https://sb.sameband.studio/v/f1_720.m3u8');
    assert.equal(sbEp1.episode.downloadHeaders.Referer, 'https://sameband.studio/');
    assert.equal(sbEp1.episode.downloadHeaders.Origin, 'https://sameband.studio');

    // Direct-video-link failsafe on disabled/offline domains also never throws
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetcher;
    try {
      const dcDirect = await getDirectVideoLink('https://dreamerscast.com/home/release/1-frieren');
      assert.equal(dcDirect.directUrl, 'https://play.dreamerscast.com/hls/f1/master.m3u8');
      assert.equal(dcDirect.downloadHeaders.Referer, 'https://dreamerscast.com/');

      const sbDirect = await getDirectVideoLink('https://sb.sameband.studio/v/play/f1.html');
      assert.equal(sbDirect.directUrl, 'https://sb.sameband.studio/v/f1_720.m3u8');
      assert.equal(sbDirect.downloadHeaders.Referer, 'https://sameband.studio/');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
