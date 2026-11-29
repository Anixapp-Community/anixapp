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

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function m3u8Response(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'application/vnd.apple.mpegurl' },
  });
}

function textResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

describe('Step 5: Batch implementation of AniMaunt, AniStar, AniDUB, AnimeJoy, Universal Telegram, TorrServer', () => {
  it('1. validates enabled=true configs, matchesSourceHost patterns, and presence in VIDEO_HOSTS for all 6 providers', async () => {
    const domains = await import('../electron/lib/source-domains.mjs');
    const constants = require('../electron/lib/constants.js');

    const expected = [
      { id: 'animaunt', baseUrl: 'https://animaunt.org', host: 'animaunt.org', matchUrl: 'https://player.animaunt.tv/embed/12' },
      { id: 'anistar', baseUrl: 'https://anistar.org', host: 'anistar.org', matchUrl: 'https://secvideo1.online/embed/99' },
      { id: 'anidub', baseUrl: 'https://anidub.pro', host: 'anidub.pro', matchUrl: 'https://online.anidub.com/anime/1-test.html' },
      { id: 'animejoy', baseUrl: 'https://animejoy.ru', host: 'animejoy.ru', matchUrl: 'https://cdn.animejoy.ru/bdrip/ep1.mp4' },
      { id: 'telegram', baseUrl: 'https://t.me', host: 't.me', matchUrl: 'https://cdn4.cdn-telegram.org/file/video.mp4' },
      { id: 'torrserver', baseUrl: 'http://127.0.0.1:8090', host: '127.0.0.1', matchUrl: 'http://127.0.0.1:8090/stream/ep1.mkv?link=abc&index=1&play' },
    ];

    for (const item of expected) {
      const cfg = domains.getSourceConfig(item.id);
      assert.ok(cfg, `Missing source config for ${item.id}`);
      assert.equal(domains.isSourceEnabled(item.id), true, `${item.id} must be enabled`);
      assert.equal(cfg.baseUrl, item.baseUrl);
      assert.ok(constants.VIDEO_HOSTS.includes(item.host), `VIDEO_HOSTS must include ${item.host}`);
      assert.equal(domains.matchesSourceHost(item.matchUrl, item.id), true, `matchesSourceHost failed for ${item.matchUrl}`);
    }

    assert.equal(domains.matchesSourceHost('https://media.telesco.pe/file/clip.mp4', 'telegram'), true);
    assert.equal(domains.matchesSourceHost('https://csst.online/embed/123', 'anistar'), true);
    assert.equal(domains.matchesSourceHost('https://animaunt.tv/123-anime.html', 'animaunt'), true);
    assert.equal(domains.matchesSourceHost('https://tr.anidub.com/1-test.html', 'anidub'), true);
    assert.ok(constants.VIDEO_HOSTS.includes('cdn-telegram.org'));
    assert.ok(constants.VIDEO_HOSTS.includes('telesco.pe'));
    assert.ok(constants.VIDEO_HOSTS.includes('secvideo1.online'));
  });

  it('2. isolates AbortSignal timeouts and HTTP 5xx errors across all 6 providers without uncaught exceptions', async () => {
    const animaunt = await import('../electron/lib/providers/animaunt.mjs');
    const anistar = await import('../electron/lib/providers/anistar.mjs');
    const anidub = await import('../electron/lib/providers/anidub.mjs');
    const animejoy = await import('../electron/lib/providers/animejoy.mjs');
    const telegram = await import('../electron/lib/providers/telegram.mjs');
    const torrserver = await import('../electron/lib/providers/torrserver.mjs');

    const hangingFetch = (_url, init = {}) => new Promise((_resolve, reject) => {
      if (init.signal?.aborted) {
        reject(new DOMException('The operation timed out', 'TimeoutError'));
        return;
      }
      init.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation timed out', 'TimeoutError'));
      }, { once: true });
    });

    const serverErrFetch = async () => new Response('Bad Gateway', { status: 503 });
    const releaseDetail = { titleRu: 'Фрирен', titleOrig: 'Sousou no Frieren', year: 2023 };

    for (const [label, fn] of [
      ['animaunt timeout search', () => animaunt.searchAniMauntTitles('Фрирен', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['animaunt 503 search', () => animaunt.searchAniMauntTitles('Фрирен', { fetcher: serverErrFetch })],
      ['animaunt timeout episodes', () => animaunt.fetchAniMauntEpisodes(releaseDetail, { fetcher: hangingFetch, timeoutMs: 25 })],
      ['anistar timeout search', () => anistar.searchAniStarTitles('Фрирен', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['anistar 503 search', () => anistar.searchAniStarTitles('Фрирен', { fetcher: serverErrFetch })],
      ['anistar timeout episodes', () => anistar.fetchAniStarEpisodes(releaseDetail, { fetcher: hangingFetch, timeoutMs: 25 })],
      ['anidub timeout search', () => anidub.searchAniDubTitles('Фрирен', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['anidub 503 search', () => anidub.searchAniDubTitles('Фрирен', { fetcher: serverErrFetch })],
      ['anidub timeout episodes', () => anidub.fetchAniDubEpisodes(releaseDetail, { fetcher: hangingFetch, timeoutMs: 25 })],
      ['animejoy timeout search', () => animejoy.searchAnimeJoyTitles('Фрирен', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['animejoy 503 search', () => animejoy.searchAnimeJoyTitles('Фрирен', { fetcher: serverErrFetch })],
      ['animejoy timeout episodes', () => animejoy.fetchAnimeJoyEpisodes(releaseDetail, { fetcher: hangingFetch, timeoutMs: 25 })],
      ['telegram timeout search', () => telegram.searchTelegramTitles('Фрирен', { channel: 'anirise', fetcher: hangingFetch, timeoutMs: 25 })],
      ['telegram 503 search', () => telegram.searchTelegramTitles('Фрирен', { channel: 'anirise', fetcher: serverErrFetch })],
      ['telegram timeout episodes', () => telegram.fetchTelegramEpisodes(releaseDetail, { channel: 'anirise', fetcher: hangingFetch, timeoutMs: 25 })],
      ['torrserver timeout trackers', () => torrserver.searchTorrentsForRelease(releaseDetail, { fetcher: hangingFetch, timeoutMs: 25 })],
      ['torrserver 503 trackers', () => torrserver.searchTorrentsForRelease(releaseDetail, { fetcher: serverErrFetch })],
      ['torrserver timeout episodes', () => torrserver.fetchTorrServerEpisodes(releaseDetail, { fetcher: hangingFetch, timeoutMs: 25 })],
    ]) {
      const res = await fn();
      assert.deepEqual(res, [], `Expected [] for ${label}`);
    }

    for (const [label, resolveFn] of [
      ['animaunt timeout resolve', () => animaunt.resolveAniMauntStream('https://player.animaunt.org/embed/1', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['animaunt 503 resolve', () => animaunt.resolveAniMauntStream('https://player.animaunt.org/embed/1', { fetcher: serverErrFetch })],
      ['anistar timeout resolve', () => anistar.resolveAniStarStream('https://secvideo1.online/embed/1', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['anistar 503 resolve', () => anistar.resolveAniStarStream('https://secvideo1.online/embed/1', { fetcher: serverErrFetch })],
      ['anidub timeout resolve', () => anidub.resolveAniDubStream('https://anidub.pro/anime/1-test.html', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['anidub 503 resolve', () => anidub.resolveAniDubStream('https://anidub.pro/anime/1-test.html', { fetcher: serverErrFetch })],
      ['animejoy timeout resolve', () => animejoy.resolveAnimeJoyStream('https://animejoy.ru/1-test.html', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['animejoy 503 resolve', () => animejoy.resolveAnimeJoyStream('https://animejoy.ru/1-test.html', { fetcher: serverErrFetch })],
      ['telegram timeout resolve', () => telegram.resolveTelegramStream('https://t.me/anirise/10', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['telegram 503 resolve', () => telegram.resolveTelegramStream('https://t.me/anirise/10', { fetcher: serverErrFetch })],
      ['torrserver timeout resolve', () => torrserver.resolveTorrServerStream('http://127.0.0.1:8090/stream/ep1.mkv?link=abc&index=1&play', { fetcher: hangingFetch, timeoutMs: 25 })],
      ['torrserver 503 resolve', () => torrserver.resolveTorrServerStream('http://127.0.0.1:8090/stream/ep1.mkv?link=abc&index=1&play', { fetcher: serverErrFetch })],
      ['torrserver magnet timeout resolve', () => torrserver.resolveTorrServerStream('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567', { fetcher: hangingFetch, timeoutMs: 25 })],
    ]) {
      const res = await resolveFn();
      assert.equal(res.directUrl, null, `Expected directUrl=null for ${label}`);
      assert.deepEqual(res.qualityMap, {}, `Expected empty qualityMap for ${label}`);
      assert.ok(res.error, `Expected error string for ${label}`);
    }

    const tsStatus = await torrserver.checkTorrServerStatus({ fetcher: hangingFetch, timeoutMs: 25 });
    assert.equal(tsStatus.ok, false);
    assert.equal(tsStatus.error, 'TIMEOUT');
  });

  it('3. parses mock catalog, release pages, and streams for AniMaunt, AniStar, AniDUB, and AnimeJoy', async () => {
    const animaunt = await import('../electron/lib/providers/animaunt.mjs');
    const anistar = await import('../electron/lib/providers/anistar.mjs');
    const anidub = await import('../electron/lib/providers/anidub.mjs');
    const animejoy = await import('../electron/lib/providers/animejoy.mjs');

    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      // AniMaunt
      if (url.hostname === 'animaunt.org' && url.pathname === '/index.php') {
        return htmlResponse(`
          <div id="dle-content">
            <div class="th-item">
              <a href="/101-frieren.html" title="Провожающая в последний путь Фрирен">
                <img src="/uploads/frieren.jpg" />
                <div class="th-title">Провожающая в последний путь Фрирен</div>
                <span class="th-orig">Sousou no Frieren</span>
              </a>
              <span>2023</span>
            </div>
          </div>
        `);
      }
      if (url.hostname === 'animaunt.org' && url.pathname === '/101-frieren.html') {
        return htmlResponse(`
          <h1>Провожающая в последний путь Фрирен</h1>
          <span class="original-title">Sousou no Frieren</span>
          <div>Год: 2023</div>
          <button data-episode="1" data-player="https://player.animaunt.org/embed/101-1">1 серия</button>
          <button data-episode="2" data-player="https://player.animaunt.org/embed/101-2">2 серия</button>
        `);
      }
      if (url.hostname === 'player.animaunt.org' && url.pathname === '/embed/101-1') {
        return htmlResponse('<script>new Playerjs({id:"p", file:"https://cdn.animaunt.org/hls/101/master.m3u8"});</script>');
      }
      if (url.hostname === 'cdn.animaunt.org' && url.pathname === '/hls/101/master.m3u8') {
        return m3u8Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3200000,RESOLUTION=1920x1080\n/hls/101/1080.m3u8\n');
      }

      // AniStar
      if (url.hostname === 'anistar.org' && url.pathname === '/index.php') {
        return htmlResponse(`
          <div id="dle-content">
            <div class="news">
              <a href="/202-solo-leveling.html"><div class="title_rus">Поднятие уровня в одиночку</div></a>
              <span class="title_orig">Solo Leveling</span>
              <span>2024</span>
            </div>
          </div>
        `);
      }
      if (url.hostname === 'anistar.org' && url.pathname === '/202-solo-leveling.html') {
        return htmlResponse(`
          <h1>Поднятие уровня в одиночку</h1>
          <span class="title_orig">Solo Leveling</span>
          <div>Год: 2024</div>
          <a data-episode="1" data-secvideo="https://secvideo1.online/embed/202-1">1 серия</a>
        `);
      }
      if (url.hostname === 'secvideo1.online' && url.pathname === '/embed/202-1') {
        return htmlResponse('<script>new Playerjs({id:"p", file:"[480p]https://secvideo1.online/v/202_480.m3u8,[1080p]https://secvideo1.online/v/202_1080.m3u8"});</script>');
      }

      // AniDUB
      if (url.hostname === 'anidub.pro' && url.pathname === '/index.php') {
        return htmlResponse(`
          <div id="dle-content">
            <div class="searchitem">
              <a href="/anime/303-dandadan.html" title="Дандадан"><div class="newstitle">Дандадан</div></a>
              <span class="orig">Dandadan</span>
              <span>2024</span>
            </div>
          </div>
        `);
      }
      if (url.hostname === 'anidub.pro' && url.pathname === '/anime/303-dandadan.html') {
        return htmlResponse(`
          <h1>Дандадан</h1>
          <span class="orig">Dandadan</span>
          <div>Год: 2024</div>
          <select class="players">
            <option value="https://kodikplayer.com/seria/303/abc123/720p" data-episode="1">1 серия (Kodik)</option>
            <option value="https://player.anidub.pro/embed/303-1" data-episode="1">1 серия (AniDUB)</option>
            <option value="https://video.sibnet.ru/shell.php?videoid=99901" data-episode="2">2 серия (Sibnet)</option>
          </select>
        `);
      }
      if (url.hostname === 'player.anidub.pro' && url.pathname === '/embed/303-1') {
        return htmlResponse('<script>new Playerjs({file:"https://cdn.anidub.pro/hls/303/720.m3u8"});</script>');
      }

      // AnimeJoy
      if (url.hostname === 'animejoy.ru' && url.pathname === '/index.php') {
        return htmlResponse(`
          <div id="dle-content">
            <div class="block">
              <a href="/tv-serialy/404-frieren.html"><h2 class="ntitle">Провожающая в последний путь Фрирен [BDRip 1080p]</h2></a>
              <span class="romanji">Sousou no Frieren</span>
              <span>2023</span>
            </div>
          </div>
        `);
      }
      if (url.hostname === 'animejoy.ru' && url.pathname === '/tv-serialy/404-frieren.html') {
        return htmlResponse(`
          <h1>Провожающая в последний путь Фрирен [BDRip 1080p]</h1>
          <span class="romanji">Sousou no Frieren</span>
          <div>Год: 2023</div>
          <div class="playlists-videos">
            <li data-episode="1" data-file="[720p]https://cdn.animejoy.ru/bd/404_1_720.mp4,[1080p]https://cdn.animejoy.ru/bd/404_1_1080.mp4">1 серия</li>
          </div>
        `);
      }
      if (url.hostname === 'cdn.animejoy.ru') {
        return new Response(null, { status: 200, headers: { 'content-type': 'video/mp4' } });
      }
      return htmlResponse('Not found', 404);
    };

    // 1) AniMaunt
    const mauntEps = await animaunt.fetchAniMauntEpisodes(
      { titleRu: 'Провожающая в последний путь Фрирен', titleOrig: 'Sousou no Frieren', year: 2023 },
      { fetcher: mockFetcher },
    );
    assert.equal(mauntEps.length, 2);
    assert.equal(mauntEps[0].embedUrl, 'https://player.animaunt.org/embed/101-1');
    const mauntStream = await animaunt.resolveAniMauntStream(mauntEps[0].embedUrl, { fetcher: mockFetcher });
    assert.equal(mauntStream.directUrl, 'https://cdn.animaunt.org/hls/101/1080.m3u8');
    assert.equal(mauntStream.quality, '1080');
    assert.equal(mauntStream.downloadHeaders.Referer, 'https://animaunt.org/');
    assert.equal(mauntStream.downloadHeaders.Origin, 'https://animaunt.org');

    // 2) AniStar + SecVideo
    const starEps = await anistar.fetchAniStarEpisodes(
      { titleRu: 'Поднятие уровня в одиночку', titleOrig: 'Solo Leveling', year: 2024 },
      { fetcher: mockFetcher },
    );
    assert.equal(starEps.length, 1);
    assert.equal(starEps[0].embedUrl, 'https://secvideo1.online/embed/202-1');
    const starStream = await anistar.resolveAniStarStream(starEps[0].embedUrl, { fetcher: mockFetcher });
    assert.equal(starStream.directUrl, 'https://secvideo1.online/v/202_1080.m3u8');
    assert.equal(starStream.quality, '1080');
    assert.equal(starStream.downloadHeaders.Referer, 'https://secvideo1.online/');
    assert.equal(starStream.downloadHeaders.Origin, 'https://secvideo1.online');

    // 3) AniDUB (routing own player + Kodik + Sibnet detection)
    const dubEps = await anidub.fetchAniDubEpisodes(
      { titleRu: 'Дандадан', titleOrig: 'Dandadan', year: 2024 },
      { fetcher: mockFetcher },
    );
    assert.equal(dubEps.length, 2);
    assert.equal(dubEps[0].playerType, 'anidub');
    assert.equal(dubEps[0].embedUrl, 'https://player.anidub.pro/embed/303-1');
    assert.ok(dubEps[0].players.some((p) => p.playerType === 'kodik'));
    assert.equal(dubEps[1].playerType, 'sibnet');
    assert.equal(dubEps[1].iframe, true);

    const dubStream = await anidub.resolveAniDubStream(dubEps[0].embedUrl, { fetcher: mockFetcher });
    assert.equal(dubStream.directUrl, 'https://cdn.anidub.pro/hls/303/720.m3u8');
    assert.equal(dubStream.downloadHeaders.Referer, 'https://anidub.pro/');
    assert.equal(dubStream.downloadHeaders.Origin, 'https://anidub.pro');

    const dubDelegated = await anidub.resolveAniDubStream('https://kodikplayer.com/seria/303/abc123/720p', {
      resolveExternalEmbed: async (u) => ({
        directUrl: `https://cloud.solodcdn.com/resolved.m3u8?from=${encodeURIComponent(u)}`,
        quality: '720',
        qualityMap: { 720: 'https://cloud.solodcdn.com/resolved.m3u8' },
        downloadHeaders: { Referer: 'https://kodikplayer.com/' },
        skip: null,
        error: null,
      }),
    });
    assert.match(dubDelegated.directUrl || '', /solodcdn\.com/);

    // 4) AnimeJoy BDRip 1080p
    const joyEps = await animejoy.fetchAnimeJoyEpisodes(
      { titleRu: 'Провожающая в последний путь Фрирен', titleOrig: 'Sousou no Frieren', year: 2023 },
      { fetcher: mockFetcher },
    );
    assert.equal(joyEps.length, 1);
    assert.equal(joyEps[0].embedUrl, 'https://cdn.animejoy.ru/bd/404_1_1080.mp4');
    assert.equal(joyEps[0].qualities['1080'], 'https://cdn.animejoy.ru/bd/404_1_1080.mp4');
    const joyStream = await animejoy.resolveAnimeJoyStream(joyEps[0].embedUrl, { fetcher: mockFetcher });
    assert.equal(joyStream.directUrl, 'https://cdn.animejoy.ru/bd/404_1_1080.mp4');
    assert.equal(joyStream.quality, '1080');
    assert.equal(joyStream.downloadHeaders.Referer, 'https://animejoy.ru/');
    assert.equal(joyStream.downloadHeaders.Origin, 'https://animejoy.ru');
  });

  it('4. parses t.me/s/<channel> HTML, studio mapping, and episode regexes in Universal Telegram provider', async () => {
    const telegram = await import('../electron/lib/providers/telegram.mjs');

    assert.equal(telegram.resolveTelegramChannel('AniRise')?.channel, 'anirise');
    assert.equal(telegram.resolveTelegramChannel('AniLot')?.channel, 'anilot');
    assert.equal(telegram.resolveTelegramChannel('Force Media')?.channel, 'forcemedia');
    assert.equal(telegram.resolveTelegramChannel('KANSAI')?.channel, 'kansaistudio');
    assert.equal(telegram.resolveTelegramChannel('Jam Club')?.channel, 'jamclub');
    assert.equal(telegram.resolveTelegramChannel('Freedub')?.channel, 'freedub');
    assert.equal(telegram.resolveTelegramChannel('DreamCast')?.channel, 'dreamcast_team');
    assert.equal(telegram.resolveTelegramChannel('SameBand')?.channel, 'sameband');
    assert.equal(telegram.resolveTelegramChannel('CustomStudio', { CustomStudio: 'my_custom_ch' })?.channel, 'my_custom_ch');

    assert.equal(telegram.parseTelegramEpisodeNumber('Поднятие уровня — 12 серия [1080p]'), 12);
    assert.equal(telegram.parseTelegramEpisodeNumber('Solo Leveling S02E05 (Озвучка AniRise)'), 5);
    assert.equal(telegram.parseTelegramEpisodeNumber('Дандадан 3 выпуск'), 3);
    assert.equal(telegram.parseTelegramEpisodeNumber('Frieren E07'), 7);

    const mockChannelHtml = `
      <div class="tgme_widget_message_wrap">
        <div class="tgme_widget_message" data-post="anirise/501">
          <div class="tgme_widget_message_text">Провожающая в последний путь Фрирен — 1 серия [1080p]</div>
          <a class="tgme_widget_message_video_player" href="https://t.me/anirise/501">
            <i class="tgme_widget_message_video_thumb" style="background-image:url('https://cdn4.cdn-telegram.org/file/thumb1.jpg')"></i>
            <video src="https://cdn4.cdn-telegram.org/file/frieren_ep1_1080.mp4"></video>
          </a>
        </div>
      </div>
      <div class="tgme_widget_message_wrap">
        <div class="tgme_widget_message" data-post="anirise/502">
          <div class="tgme_widget_message_text">Провожающая в последний путь Фрирен S01E02</div>
          <a class="tgme_widget_message_video_player" href="https://t.me/anirise/502">
            <i class="tgme_widget_message_video_thumb" style="background-image:url('https://cdn4.cdn-telegram.org/file/thumb2.jpg')"></i>
          </a>
        </div>
      </div>
    `;

    const mockEmbedHtml = `
      <html><body>
        <div class="tgme_widget_message" data-post="anirise/502">
          <video src="https://cdn4.cdn-telegram.org/file/frieren_ep2_720.mp4"></video>
        </div>
      </body></html>
    `;

    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.hostname === 't.me' && url.pathname === '/s/anirise') {
        return htmlResponse(mockChannelHtml);
      }
      if (url.hostname === 't.me' && url.pathname === '/anirise/502') {
        return htmlResponse(mockEmbedHtml);
      }
      if (url.hostname === 'cdn4.cdn-telegram.org') {
        return new Response(null, { status: 200, headers: { 'content-type': 'video/mp4' } });
      }
      return htmlResponse('Not found', 404);
    };

    const eps = await telegram.fetchTelegramEpisodes(
      { titleRu: 'Провожающая в последний путь Фрирен', titleOrig: 'Sousou no Frieren' },
      { channel: 'anirise', fetcher: mockFetcher },
    );
    assert.equal(eps.length, 2);
    assert.equal(eps[0].position, 1);
    assert.equal(eps[0].videoUrl, 'https://cdn4.cdn-telegram.org/file/frieren_ep1_1080.mp4');
    assert.equal(eps[0].poster, 'https://cdn4.cdn-telegram.org/file/thumb1.jpg');
    assert.equal(eps[0].quality, '1080');
    assert.equal(eps[1].position, 2);
    assert.equal(eps[1].embedUrl, 'https://t.me/anirise/502?embed=1');

    const stream1 = await telegram.resolveTelegramStream(eps[0].embedUrl, { fetcher: mockFetcher });
    assert.equal(stream1.directUrl, 'https://cdn4.cdn-telegram.org/file/frieren_ep1_1080.mp4');
    assert.equal(stream1.downloadHeaders.Referer, 'https://t.me/');

    const stream2 = await telegram.resolveTelegramStream(eps[1].embedUrl, { fetcher: mockFetcher });
    assert.equal(stream2.directUrl, 'https://cdn4.cdn-telegram.org/file/frieren_ep2_720.mp4');
    assert.equal(stream2.downloadHeaders.Referer, 'https://t.me/');
  });

  it('5. interacts with TorrServer (/echo, /torrent/upload, /stream) and torrent tracker search', async () => {
    const torrserver = await import('../electron/lib/providers/torrserver.mjs');

    const magnet = 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Frieren';
    let uploadPayload = null;

    const mockFetcher = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.hostname === 'rutracker.org') {
        return htmlResponse(`
          <table>
            <tr class="tCenter">
              <td><a class="tLink" href="viewtopic.php?t=6001">Провожающая в последний путь Фрирен / Sousou no Frieren [BDRip 1080p] (2023)</a></td>
              <td><a href="${magnet}">Magnet</a></td>
              <td class="seedmed"><b>142</b></td>
              <td class="leechmed">18</td>
            </tr>
          </table>
        `);
      }
      if (url.hostname === '127.0.0.1' && url.pathname === '/echo') {
        return textResponse('MatriX.134');
      }
      if (url.hostname === '127.0.0.1' && url.pathname === '/torrent/upload') {
        uploadPayload = JSON.parse(String(init.body || '{}'));
        return jsonResponse({
          hash: '0123456789abcdef0123456789abcdef01234567',
          title: uploadPayload.title,
          file_stats: [
            { id: 1, path: 'Frieren/Frieren_S01E01_1080p.mkv', length: 950_000_000 },
            { id: 2, path: 'Frieren/Frieren_S01E02_1080p.mkv', length: 920_000_000 },
            { id: 3, path: 'Frieren/readme.txt', length: 512 },
          ],
        });
      }
      return htmlResponse('Not found', 404);
    };

    const status = await torrserver.checkTorrServerStatus({ fetcher: mockFetcher });
    assert.equal(status.ok, true);
    assert.equal(status.version, 'MatriX.134');

    const torrents = await torrserver.searchTorrentsForRelease(
      { titleRu: 'Провожающая в последний путь Фрирен', titleOrig: 'Sousou no Frieren', year: 2023 },
      { fetcher: mockFetcher },
    );
    assert.equal(torrents.length, 1);
    assert.equal(torrents[0].magnet, magnet);
    assert.equal(torrents[0].seeds, 142);
    assert.equal(torrents[0].tracker, 'rutracker');

    const eps = await torrserver.fetchTorrServerEpisodes(
      { titleRu: 'Провожающая в последний путь Фрирен', titleOrig: 'Sousou no Frieren', year: 2023, poster: 'https://img.example/p.jpg' },
      { fetcher: mockFetcher },
    );
    assert.ok(uploadPayload);
    assert.equal(uploadPayload.link, magnet);
    assert.equal(uploadPayload.save_to_db, true);
    assert.equal(eps.length, 2);
    assert.equal(eps[0].position, 1);
    assert.equal(eps[1].position, 2);
    assert.match(eps[0].streamUrl, /^http:\/\/127\.0\.0\.1:8090\/stream\/Frieren_S01E01_1080p\.mkv\?link=0123456789abcdef0123456789abcdef01234567&index=1&play$/);

    const stream = await torrserver.resolveTorrServerStream(eps[0].streamUrl, { fetcher: mockFetcher });
    assert.equal(stream.directUrl, eps[0].streamUrl);
    assert.equal(stream.quality, '1080');
    assert.ok(stream.downloadHeaders['User-Agent']);
  });

  it('6. integrates all 6 providers with createCustomSources (indices 11-16, downloadHeaders) and getDirectVideoLink', async () => {
    const { createCustomSources } = await import('../electron/lib/custom-sources.mjs');
    const domains = await import('../electron/lib/source-domains.mjs');
    const directVideo = require('../electron/lib/direct-video-link.js');
    const { sourceStreamUrl } = (() => {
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

    domains.clearDynamicMediaHosts();

    const releaseEndpoints = {
      async info() {
        return {
          release: {
            id: 99950,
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
            { id: 41, name: 'AniMaunt' },
            { id: 42, name: 'AniStar' },
            { id: 43, name: 'AniDUB' },
            { id: 44, name: 'AnimeJoy' },
            { id: 45, name: 'AniRise' },
          ],
        };
      },
      async getDubberSources() {
        return { code: 0, sources: [] };
      },
    };

    const magnet = 'magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=Frieren';
    const mockFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());

      if (url.hostname === 'animaunt.org' && url.pathname === '/index.php') {
        return htmlResponse('<div class="th-item"><a href="/1-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
      }
      if (url.hostname === 'animaunt.org' && url.pathname === '/1-frieren.html') {
        return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><button data-episode="1" data-player="https://player.animaunt.org/embed/f1">1 серия</button>');
      }
      if (url.hostname === 'player.animaunt.org' && url.pathname === '/embed/f1') {
        return htmlResponse('<script>new Playerjs({file:"https://cdn.animaunt.org/hls/f1/720.m3u8"});</script>');
      }

      if (url.hostname === 'anistar.org' && url.pathname === '/index.php') {
        return htmlResponse('<div class="news"><a href="/2-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
      }
      if (url.hostname === 'anistar.org' && url.pathname === '/2-frieren.html') {
        return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><button data-episode="1" data-secvideo="https://secvideo1.online/embed/f1">1 серия</button>');
      }
      if (url.hostname === 'secvideo1.online' && url.pathname === '/embed/f1') {
        return htmlResponse('<script>new Playerjs({file:"[1080p]https://secvideo1.online/v/f1_1080.m3u8"});</script>');
      }

      if (url.hostname === 'anidub.pro' && url.pathname === '/index.php') {
        return htmlResponse('<div class="searchitem"><a href="/anime/3-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
      }
      if (url.hostname === 'anidub.pro' && url.pathname === '/anime/3-frieren.html') {
        return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><button data-episode="1" data-player="https://player.anidub.pro/embed/f1">1 серия</button>');
      }
      if (url.hostname === 'player.anidub.pro' && url.pathname === '/embed/f1') {
        return htmlResponse('<script>new Playerjs({file:"https://cdn.anidub.pro/hls/f1/720.m3u8"});</script>');
      }

      if (url.hostname === 'animejoy.ru' && url.pathname === '/index.php') {
        return htmlResponse('<div class="block"><a href="/tv-serialy/4-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
      }
      if (url.hostname === 'animejoy.ru' && url.pathname === '/tv-serialy/4-frieren.html') {
        return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><li data-episode="1" data-file="[1080p]https://cdn.animejoy.ru/bd/f1_1080.mp4">1 серия</li>');
      }

      if (url.hostname === 't.me' && url.pathname === '/s/anirise') {
        return htmlResponse(`
          <div class="tgme_widget_message_wrap">
            <div class="tgme_widget_message" data-post="anirise/77">
              <div class="tgme_widget_message_text">Провожающая в последний путь Фрирен 1 серия</div>
              <video src="https://cdn4.cdn-telegram.org/file/f1_720.mp4"></video>
            </div>
          </div>
        `);
      }

      if (url.hostname === 'rutracker.org') {
        return htmlResponse(`<table><tr><td><a class="tLink" href="t.html">Провожающая в последний путь Фрирен [1080p]</a></td><td><a href="${magnet}">m</a></td><td class="seedmed">50</td></tr></table>`);
      }
      if (url.hostname === '127.0.0.1' && url.pathname === '/echo') {
        return textResponse('MatriX.134');
      }
      if (url.hostname === '127.0.0.1' && url.pathname === '/torrent/upload') {
        return jsonResponse({
          hash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          file_stats: [{ id: 1, path: 'Frieren_01_1080p.mkv', length: 500_000_000 }],
        });
      }

      if (url.hostname === 'cdn4.cdn-telegram.org' || url.hostname === 'cdn.animejoy.ru') {
        return new Response(null, { status: 200, headers: { 'content-type': 'video/mp4' } });
      }
      if (url.pathname.endsWith('.m3u8')) {
        return m3u8Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n720.m3u8\n');
      }
      return htmlResponse('Not found', 404);
    };

    const custom = createCustomSources({
      fetcher: mockFetcher,
      prepareStream: sourceStreamUrl,
    });

    const dubbers = await custom.getDubbers(releaseEndpoints, 99950);
    const torrDub = dubbers.types.find((t) => t.name === 'TorrServer');
    assert.ok(torrDub, 'TorrServer must be discovered in getDubbers');

    const checks = [
      { dubId: 41, expectedName: 'AniMaunt', expectedScheme: /^anix-stream:\/\/cdn\.animaunt\.org\//, expectedRef: 'https://animaunt.org/' },
      { dubId: 42, expectedName: 'AniStar', expectedScheme: /^anix-stream:\/\/secvideo1\.online\//, expectedRef: 'https://secvideo1.online/' },
      { dubId: 43, expectedName: 'AniDUB', expectedScheme: /^anix-stream:\/\/cdn\.anidub\.pro\//, expectedRef: 'https://anidub.pro/' },
      { dubId: 44, expectedName: 'AnimeJoy', expectedScheme: /^anix-stream:\/\/cdn\.animejoy\.ru\//, expectedRef: 'https://animejoy.ru/' },
      { dubId: 45, expectedName: 'Telegram (AniRise)', expectedScheme: /^anix-stream:\/\/cdn4\.cdn-telegram\.org\//, expectedRef: 'https://t.me/' },
      { dubId: torrDub.id, expectedName: 'TorrServer', expectedScheme: /^http:\/\/127\.0\.0\.1:8090\/stream\//, expectedRef: 'http://127.0.0.1:8090/' },
    ];

    const sourceIds = new Set();
    for (const c of checks) {
      const srcs = await custom.getDubberSources(releaseEndpoints, 99950, c.dubId);
      const src = srcs.sources.find((s) => s.name === c.expectedName);
      assert.ok(src, `Expected source ${c.expectedName} for dubId ${c.dubId}`);
      assert.equal(sourceIds.has(src.id), false, `Source ID collision detected: ${src.id}`);
      sourceIds.add(src.id);

      const ep = await custom.getEpisode(releaseEndpoints, 99950, src.id, 1);
      assert.ok(ep?.episode?.url, `Expected resolved url for ${c.expectedName}`);
      assert.match(ep.episode.url, c.expectedScheme, `Unexpected stream URL for ${c.expectedName}: ${ep.episode.url}`);
      assert.equal(ep.episode.iframe, false);
      assert.equal(ep.episode.downloadHeaders?.Referer, c.expectedRef);
      assert.ok(ep.episode.downloadHeaders?.['User-Agent']);
    }

    // Verify getDirectVideoLink & isHtmlPlayerPage routing for all 6 providers
    assert.equal(directVideo.isHtmlPlayerPage('https://player.animaunt.org/embed/f1'), true);
    assert.equal(directVideo.isHtmlPlayerPage('https://secvideo1.online/embed/f1'), true);
    assert.equal(directVideo.isHtmlPlayerPage('https://player.anidub.pro/embed/f1'), true);
    assert.equal(directVideo.isHtmlPlayerPage('https://animejoy.ru/tv-serialy/4-frieren.html'), true);
    assert.equal(directVideo.isHtmlPlayerPage('https://t.me/anirise/77'), true);
    assert.equal(directVideo.isHtmlPlayerPage('https://cdn4.cdn-telegram.org/file/f1_720.mp4'), false);
    assert.equal(directVideo.isHtmlPlayerPage('http://127.0.0.1:8090/stream/ep1.mkv?link=abc&index=1&play'), false);

    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetcher;
    try {
      const mauntDirect = await directVideo.getDirectVideoLink('https://player.animaunt.org/embed/f1');
      assert.equal(mauntDirect.directUrl, 'https://cdn.animaunt.org/hls/f1/720.m3u8');
      assert.equal(mauntDirect.downloadHeaders.Referer, 'https://animaunt.org/');

      const starDirect = await directVideo.getDirectVideoLink('https://secvideo1.online/embed/f1');
      assert.equal(starDirect.directUrl, 'https://secvideo1.online/v/f1_1080.m3u8');
      assert.equal(starDirect.downloadHeaders.Referer, 'https://secvideo1.online/');

      const dubDirect = await directVideo.getDirectVideoLink('https://player.anidub.pro/embed/f1');
      assert.equal(dubDirect.directUrl, 'https://cdn.anidub.pro/hls/f1/720.m3u8');
      assert.equal(dubDirect.downloadHeaders.Referer, 'https://anidub.pro/');

      const joyDirect = await directVideo.getDirectVideoLink('https://animejoy.ru/tv-serialy/4-frieren.html');
      assert.equal(joyDirect.directUrl, 'https://cdn.animejoy.ru/bd/f1_1080.mp4');
      assert.equal(joyDirect.downloadHeaders.Referer, 'https://animejoy.ru/');

      const tgDirect = await directVideo.getDirectVideoLink('https://t.me/s/anirise');
      assert.equal(tgDirect.directUrl, 'https://cdn4.cdn-telegram.org/file/f1_720.mp4');
      assert.equal(tgDirect.downloadHeaders.Referer, 'https://t.me/');

      const tsDirect = await directVideo.getDirectVideoLink('http://127.0.0.1:8090/stream/Frieren_01_1080p.mkv?link=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&index=1&play');
      assert.match(tsDirect.directUrl || '', /^http:\/\/127\.0\.0\.1:8090\/stream\//);
      assert.equal(tsDirect.downloadHeaders.Referer, 'http://127.0.0.1:8090/');

      // Named direct-link exports
      assert.equal(typeof directVideo.getAniMauntDirectLink, 'function');
      assert.equal(typeof directVideo.getAniStarDirectLink, 'function');
      assert.equal(typeof directVideo.getAniDubDirectLink, 'function');
      assert.equal(typeof directVideo.getAnimeJoyDirectLink, 'function');
      assert.equal(typeof directVideo.getTelegramDirectLink, 'function');
      assert.equal(typeof directVideo.getTorrServerDirectLink, 'function');
    } finally {
      globalThis.fetch = origFetch;
      domains.clearDynamicMediaHosts();
    }
  });

  it('7. handles edge cases: HEAD 405 Range fallback, Telegram short-key isolation, AniStar JSON array playlist, recursion limit, and remote HTTPS TorrServer', async () => {
    const animaunt = await import('../electron/lib/providers/animaunt.mjs');
    const anistar = await import('../electron/lib/providers/anistar.mjs');
    const animejoy = await import('../electron/lib/providers/animejoy.mjs');
    const telegram = await import('../electron/lib/providers/telegram.mjs');
    const { createCustomSources } = await import('../electron/lib/custom-sources.mjs');
    const { sourceStreamUrl } = (() => {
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

    // Short generic names must NOT falsely match Telegram studio channels
    assert.equal(telegram.resolveTelegramChannel('Dub'), null);
    assert.equal(telegram.resolveTelegramChannel('Ani'), null);
    assert.equal(telegram.resolveTelegramChannel('Club'), null);
    assert.equal(telegram.resolveTelegramChannel('Озвучка AniRise')?.channel, 'anirise');

    // HEAD 405 -> GET Range: bytes=0-0 fallback for AnimeJoy and Telegram .mp4
    const seenMethods = [];
    const head405Fetcher = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.toString();
      seenMethods.push(`${init.method || 'GET'}:${url}`);
      if (init.method === 'HEAD') return new Response(null, { status: 405 });
      return new Response(null, { status: 206, headers: { 'content-type': 'video/mp4' } });
    };
    const joy405 = await animejoy.resolveAnimeJoyStream('https://cdn.animejoy.ru/bd/ep1_1080.mp4', { fetcher: head405Fetcher });
    assert.equal(joy405.directUrl, 'https://cdn.animejoy.ru/bd/ep1_1080.mp4');
    assert.ok(seenMethods.includes('HEAD:https://cdn.animejoy.ru/bd/ep1_1080.mp4'));
    assert.ok(seenMethods.includes('GET:https://cdn.animejoy.ru/bd/ep1_1080.mp4'));

    const tg405 = await telegram.resolveTelegramStream('https://cdn4.cdn-telegram.org/file/ep1.mp4', { fetcher: head405Fetcher });
    assert.equal(tg405.directUrl, 'https://cdn4.cdn-telegram.org/file/ep1.mp4');

    // AniStar array JSON playlist + SecVideo headers
    const starPlaylistFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.hostname === 'secvideo1.online' && url.pathname === '/embed/777') {
        return htmlResponse('<script>new Playerjs({file:"https://secvideo1.online/playlist/777.json"});</script>');
      }
      if (url.hostname === 'secvideo1.online' && url.pathname === '/playlist/777.json') {
        return jsonResponse([
          { title: '1 серия', file: '[720p]https://secvideo1.online/v/777_1.m3u8' },
          { title: '2 серия', file: '[1080p]https://secvideo1.online/v/777_2.m3u8' },
        ]);
      }
      return htmlResponse('Not found', 404);
    };
    const starEp2 = await anistar.resolveAniStarStream('https://secvideo1.online/embed/777', {
      fetcher: starPlaylistFetcher,
      episodePosition: 2,
    });
    assert.equal(starEp2.directUrl, 'https://secvideo1.online/v/777_2.m3u8');
    assert.equal(starEp2.quality, '1080');
    assert.equal(starEp2.downloadHeaders.Referer, 'https://secvideo1.online/');

    // Self-recursion guard (A -> B -> A -> B ...) terminates with error instead of infinite loop
    const cycleFetcher = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/embed/a') {
        return htmlResponse('<iframe src="https://player.animaunt.org/embed/b"></iframe>');
      }
      return htmlResponse('<iframe src="https://player.animaunt.org/embed/a"></iframe>');
    };
    const cycleRes = await animaunt.resolveAniMauntStream('https://player.animaunt.org/embed/a', { fetcher: cycleFetcher });
    assert.equal(cycleRes.directUrl, null);
    assert.equal(cycleRes.error, 'ANIMAUNT_REDIRECT_LIMIT');

    // TorrServer remote HTTPS with custom port + torrentUrl fallback
    const prevTsUrl = process.env.TORRSERVER_URL;
    process.env.TORRSERVER_URL = 'https://torr.example.com:8090';
    try {
      const remoteTsFetcher = async (input, init = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.toString());
        if (url.hostname === 'rutracker.org') {
          return jsonResponse({
            results: [{ title: 'Frieren [1080p]', torrentUrl: 'https://rutracker.org/dl/123.torrent', seeds: 25 }],
          });
        }
        if (url.hostname === 'torr.example.com' && url.pathname === '/echo') {
          return textResponse('MatriX.135');
        }
        if (url.hostname === 'torr.example.com' && url.pathname === '/torrent/upload') {
          const body = JSON.parse(String(init.body || '{}'));
          assert.equal(body.link, 'https://rutracker.org/dl/123.torrent');
          return jsonResponse({
            hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            file_stats: [{ id: 1, path: 'Frieren_01_1080p.mkv', length: 500_000_000 }],
          });
        }
        return htmlResponse('Not found', 404);
      };
      const releaseEndpoints = {
        async info() {
          return { release: { id: 99951, title_original: 'Frieren', title_ru: 'Frieren', year: 2023 } };
        },
        async getDubbers() {
          return { code: 0, types: [] };
        },
        async getDubberSources() {
          return { code: 0, sources: [] };
        },
      };
      const custom = createCustomSources({ fetcher: remoteTsFetcher, prepareStream: sourceStreamUrl });
      const dubbers = await custom.getDubbers(releaseEndpoints, 99951);
      const tsDub = dubbers.types.find((t) => t.name === 'TorrServer');
      assert.ok(tsDub);
      const srcs = await custom.getDubberSources(releaseEndpoints, 99951, tsDub.id);
      const tsSrc = srcs.sources.find((s) => s.name === 'TorrServer');
      assert.ok(tsSrc);
      const ep = await custom.getEpisode(releaseEndpoints, 99951, tsSrc.id, 1);
      assert.match(ep?.episode?.url || '', /^https:\/\/torr\.example\.com:8090\/stream\//);
      assert.equal(ep?.episode?.downloadHeaders?.Referer, 'https://torr.example.com:8090/');
    } finally {
      if (prevTsUrl === undefined) delete process.env.TORRSERVER_URL;
      else process.env.TORRSERVER_URL = prevTsUrl;
    }
  });
});
