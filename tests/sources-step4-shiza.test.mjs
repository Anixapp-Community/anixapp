import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

function m3u8Response(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'application/vnd.apple.mpegurl' },
  });
}

describe('Step 4: SHIZA Project catalog provider & stream extractor', () => {
  it('1. validates active SHIZA Project domain config, CDN matching and VIDEO_HOSTS', async () => {
    const domains = await import('../electron/lib/source-domains.mjs');
    const constants = require('../electron/lib/constants.js');
    const { matchesSourceHost, getSourceConfig, isSourceEnabled } = domains;

    const cfg = getSourceConfig('shiza');
    assert.ok(cfg);
    assert.equal(isSourceEnabled('shiza'), true);
    assert.equal(cfg.baseUrl, 'https://shiza-project.com');
    assert.ok(cfg.mirrors.includes('https://shiza-project.com'));
    assert.equal(cfg.headers.Referer, 'https://shiza-project.com/');
    assert.equal(cfg.headers.Origin, 'https://shiza-project.com');
    assert.match(cfg.headers['User-Agent'], /Mozilla\/5\.0/i);

    assert.ok(constants.VIDEO_HOSTS.includes('shiza-project.com'));
    assert.ok(constants.VIDEO_HOSTS.includes('player.shiza-project.com'));
    assert.equal(matchesSourceHost('https://shiza-project.com/releases/frieren', 'shiza'), true);
    assert.equal(matchesSourceHost('https://player.shiza-project.com/embed/101', 'shiza'), true);
    assert.equal(matchesSourceHost('https://cdn.shiza-project.com/hls/1/master.m3u8', 'shiza'), true);
  });

  it('2. isolates AbortSignal timeouts & HTTP 5xx errors cleanly without throwing', async () => {
    const shiza = await import('../electron/lib/providers/shiza.mjs');

    const hangingFetch = (_url, init = {}) => new Promise((_resolve, reject) => {
      if (init.signal?.aborted) {
        reject(new DOMException('The operation timed out', 'TimeoutError'));
        return;
      }
      init.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation timed out', 'TimeoutError'));
      }, { once: true });
    });

    assert.deepEqual(
      await shiza.searchShizaTitles('Фрирен', { fetcher: hangingFetch, timeoutMs: 25 }),
      [],
    );
    assert.equal(
      await shiza.fetchShizaTitle('https://shiza-project.com/releases/frieren', { fetcher: hangingFetch, timeoutMs: 25 }),
      null,
    );
    assert.deepEqual(
      await shiza.fetchShizaEpisodes({ titleRu: 'Фрирен', titleOrig: 'Sousou no Frieren' }, { fetcher: hangingFetch, timeoutMs: 25 }),
      [],
    );

    const timeoutStream = await shiza.resolveShizaStream('https://player.shiza-project.com/embed/101', {
      fetcher: hangingFetch,
      timeoutMs: 25,
    });
    assert.equal(timeoutStream.directUrl, null);
    assert.deepEqual(timeoutStream.qualityMap, {});
    assert.equal(timeoutStream.error, 'TIMEOUT');

    const serverErrFetch = async () => new Response('Internal Server Error', { status: 503 });
    assert.deepEqual(
      await shiza.searchShizaTitles('Фрирен', { fetcher: serverErrFetch }),
      [],
    );
    const httpErrStream = await shiza.resolveShizaStream('https://player.shiza-project.com/embed/101', {
      fetcher: serverErrFetch,
    });
    assert.equal(httpErrStream.directUrl, null);
    assert.equal(httpErrStream.error, 'SHIZA_HTTP_503');
  });

  it('3. parses mock SHIZA search HTML & release HTML and selects best match', async () => {
    const shiza = await import('../electron/lib/providers/shiza.mjs');

    const mockSearchHtml = `
      <div class="releases-grid">
        <article class="release-card">
          <a href="/releases/frieren-ova" title="Фрирен OVA">
            <img src="/uploads/ova.jpg" />
            <h3 class="release-title">Фрирен OVA</h3>
          </a>
          <div class="release-meta">2024</div>
        </article>
        <article class="release-card">
          <a href="/releases/sousou-no-frieren" title="Провожающая в последний путь Фрирен">
            <img src="/uploads/frieren.jpg" />
            <h3 class="release-title">Провожающая в последний путь Фрирен</h3>
            <span class="release-orig">Sousou no Frieren</span>
          </a>
          <div class="release-meta">2023</div>
        </article>
      </div>
    `;

    const mockReleaseHtml = `
      <!DOCTYPE html>
      <html>
        <head><meta property="og:image" content="/uploads/frieren-poster.jpg" /></head>
        <body>
          <h1 class="release-title">Провожающая в последний путь Фрирен</h1>
          <span class="original-title">Sousou no Frieren</span>
          <div class="meta">Год: 2023</div>
          <div class="episode-list">
            <button data-episode="1" data-player="https://player.shiza-project.com/embed/frieren-1">1 серия</button>
            <button data-episode="2" data-player="https://player.shiza-project.com/embed/frieren-2">2 серия</button>
          </div>
        </body>
      </html>
    `;

    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/releases/search') {
        assert.match(url.searchParams.get('q') || '', /Фрирен/i);
        return htmlResponse(mockSearchHtml);
      }
      if (url.pathname === '/releases/sousou-no-frieren') {
        return htmlResponse(mockReleaseHtml);
      }
      return htmlResponse('Not found', 404);
    };

    const match = await shiza.findShizaForRelease(
      { titleRu: 'Провожающая в последний путь Фрирен', titleOrig: 'Sousou no Frieren', year: 2023 },
      { fetcher: mockFetcher },
    );

    assert.ok(match);
    assert.equal(match.anime.slug, 'sousou-no-frieren');
    assert.equal(match.anime.year, 2023);
    assert.equal(match.episodes.length, 2);
    assert.deepEqual(match.episodes.map((ep) => ({ pos: ep.position, url: ep.embedUrl, iframe: ep.iframe })), [
      { pos: 1, url: 'https://player.shiza-project.com/embed/frieren-1', iframe: false },
      { pos: 2, url: 'https://player.shiza-project.com/embed/frieren-2', iframe: false },
    ]);
  });

  it('4. extracts HLS master/variants & downloadHeaders from mock SHIZA player and registers dynamic CDN host', async () => {
    const shiza = await import('../electron/lib/providers/shiza.mjs');
    const domains = await import('../electron/lib/source-domains.mjs');
    domains.clearDynamicMediaHosts();

    const mockPlayerHtml = `
      <!DOCTYPE html>
      <html><body>
        <script>
          new Playerjs({ id: "player", file: "https://media-edge.example.net/shiza/ep1/master.m3u8" });
        </script>
      </body></html>
    `;

    const mockMasterM3u8 = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480',
      '/shiza/ep1/480.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=2600000,RESOLUTION=1280x720',
      '/shiza/ep1/720.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=5200000,RESOLUTION=1920x1080',
      '/shiza/ep1/1080.m3u8',
    ].join('\n');

    const seenHeaders = [];
    const mockFetcher = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      seenHeaders.push({ host: url.hostname, headers: init.headers });
      if (url.hostname === 'player.shiza-project.com' && url.pathname === '/embed/frieren-1') {
        return htmlResponse(mockPlayerHtml);
      }
      if (url.hostname === 'media-edge.example.net' && url.pathname === '/shiza/ep1/master.m3u8') {
        return m3u8Response(mockMasterM3u8);
      }
      return htmlResponse('Not found', 404);
    };

    const registered = [];
    const result = await shiza.resolveShizaStream('https://player.shiza-project.com/embed/frieren-1', {
      fetcher: mockFetcher,
      registerDynamicHost: (url, headers) => registered.push({ url, headers }),
    });

    assert.equal(result.error, null);
    assert.equal(result.quality, '1080');
    assert.equal(result.directUrl, 'https://media-edge.example.net/shiza/ep1/1080.m3u8');
    assert.deepEqual(result.qualityMap, {
      480: 'https://media-edge.example.net/shiza/ep1/480.m3u8',
      720: 'https://media-edge.example.net/shiza/ep1/720.m3u8',
      1080: 'https://media-edge.example.net/shiza/ep1/1080.m3u8',
    });
    assert.equal(result.downloadHeaders.Referer, 'https://shiza-project.com/');
    assert.equal(result.downloadHeaders.Origin, 'https://shiza-project.com');
    assert.match(result.downloadHeaders['User-Agent'], /Mozilla\/5\.0/i);

    assert.equal(domains.matchesSourceHost('https://media-edge.example.net/shiza/ep1/1080.m3u8', 'shiza'), true);
    assert.ok(registered.some((entry) => entry.url === 'https://media-edge.example.net/shiza/ep1/1080.m3u8'));
    assert.ok(seenHeaders.every((entry) => entry.headers?.Referer === 'https://shiza-project.com/'));

    domains.clearDynamicMediaHosts();
  });

  it('5. integrates TEAM_ALIASES, anix-stream:// prepareStream & getDirectVideoLink/getShizaDirectLink dispatch', async () => {
    const { createCustomSources } = await import('../electron/lib/custom-sources.mjs');
    const domains = await import('../electron/lib/source-domains.mjs');
    const directVideo = require('../electron/lib/direct-video-link.js');
    domains.clearDynamicMediaHosts();

    const releaseEndpoints = {
      async info() {
        return {
          release: {
            id: 99904,
            title_original: 'Dandadan',
            title_ru: 'Дандадан',
            year: 2024,
            shikimori_id: 57334,
          },
        };
      },
      async getDubbers() {
        return {
          code: 0,
          types: [
            { id: 33, name: 'Шиза' },
            { id: 34, name: 'ШИЗА Project' },
          ],
        };
      },
      async getDubberSources() {
        return { code: 0, sources: [] };
      },
    };

    const mockSearchHtml = `
      <div class="release-card">
        <a href="/releases/dandadan">
          <h3 class="release-title">Дандадан</h3>
          <span class="release-orig">Dandadan</span>
        </a>
        <span>2024</span>
      </div>
    `;
    const mockReleaseHtml = `
      <h1>Дандадан</h1>
      <span class="original-title">Dandadan</span>
      <script>
        const playlist = [
          { title: "Серия 1", url: "https://player.shiza-project.com/embed/dandadan-1" },
          { title: "Серия 2", url: "https://player.shiza-project.com/embed/dandadan-2" }
        ];
      </script>
    `;
    const mockPlayerHtml = '<script>new Playerjs({file:"https://cdn.shiza-project.com/hls/dandadan-1/master.m3u8"})</script>';
    const mockMasterM3u8 = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=1800000,RESOLUTION=1280x720',
      'https://cdn.shiza-project.com/hls/dandadan-1/720.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=3500000,RESOLUTION=1920x1080',
      'https://cdn.shiza-project.com/hls/dandadan-1/1080.m3u8',
    ].join('\n');

    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.hostname === 'shiza-project.com' && url.pathname === '/releases/search') {
        return htmlResponse(mockSearchHtml);
      }
      if (url.hostname === 'shiza-project.com' && url.pathname === '/releases/dandadan') {
        return htmlResponse(mockReleaseHtml);
      }
      if (url.hostname === 'player.shiza-project.com' && url.pathname === '/embed/dandadan-1') {
        return htmlResponse(mockPlayerHtml);
      }
      if (url.hostname === 'cdn.shiza-project.com' && url.pathname === '/hls/dandadan-1/master.m3u8') {
        return m3u8Response(mockMasterM3u8);
      }
      return htmlResponse('Not found', 404);
    };

    const toStreamUrl = (raw) => (
      domains.matchesSourceHost(raw, 'shiza') ? raw.replace(/^https:/, 'anix-stream:') : raw
    );

    const custom = createCustomSources({
      fetcher: mockFetcher,
      prepareStream: toStreamUrl,
    });

    const dubbers = await custom.getDubbers(releaseEndpoints, 99904);
    assert.equal(dubbers.types.filter((t) => t.is_external).length, 0);

    // Обе алиасных озвучки («Шиза» и «ШИЗА Project») должны резолвиться к источнику SHIZA Project
    const sources33 = await custom.getDubberSources(releaseEndpoints, 99904, 33);
    const shizaSource = sources33.sources.find((s) => s.name === 'SHIZA Project');
    assert.ok(shizaSource);
    assert.equal(shizaSource.episodes_count, 2);

    const sources34 = await custom.getDubberSources(releaseEndpoints, 99904, 34);
    assert.ok(sources34.sources.some((s) => s.name === 'SHIZA Project'));

    // Важно: индекс 10 не должен ломать выборку dubberId в getEpisode (проверка SOURCE_STRIDE)
    const episodeRes = await custom.getEpisode(releaseEndpoints, 99904, shizaSource.id, 1);
    assert.ok(episodeRes.episode);
    assert.equal(episodeRes.episode.iframe, false);
    assert.equal(episodeRes.episode.currentQuality, '1080');
    assert.equal(episodeRes.episode.url, 'anix-stream://cdn.shiza-project.com/hls/dandadan-1/1080.m3u8');
    assert.equal(episodeRes.episode.qualityMap['720'], 'anix-stream://cdn.shiza-project.com/hls/dandadan-1/720.m3u8');
    assert.equal(episodeRes.episode.downloadHeaders.Referer, 'https://shiza-project.com/');
    assert.equal(episodeRes.episode.downloadHeaders.Origin, 'https://shiza-project.com');

    // Прямой вызов getDirectVideoLink / getShizaDirectLink через диспетчер по хосту
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetcher;
    try {
      const directRes = await directVideo.getDirectVideoLink('https://player.shiza-project.com/embed/dandadan-1');
      assert.equal(directRes.quality, '1080');
      assert.equal(directRes.directUrl, 'https://cdn.shiza-project.com/hls/dandadan-1/1080.m3u8');
      assert.equal(directRes.downloadHeaders.Referer, 'https://shiza-project.com/');
      assert.equal(directRes.downloadHeaders.Origin, 'https://shiza-project.com');

      const namedRes = await directVideo.getShizaDirectLink('https://player.shiza-project.com/embed/dandadan-1');
      assert.equal(namedRes.directUrl, 'https://cdn.shiza-project.com/hls/dandadan-1/1080.m3u8');
    } finally {
      globalThis.fetch = origFetch;
      domains.clearDynamicMediaHosts();
    }
  });
});
