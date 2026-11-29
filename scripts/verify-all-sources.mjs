#!/usr/bin/env node

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { parseArgs } from 'node:util';

const require = createRequire(import.meta.url);

const TEST_RELEASE = {
  id: 99900,
  title_original: 'Sousou no Frieren',
  title_ru: 'Провожающая в последний путь Фрирен',
  year: 2023,
  shikimori_id: 52991,
};

const TEST_DETAIL = {
  titleRu: TEST_RELEASE.title_ru,
  titleOrig: TEST_RELEASE.title_original,
  year: TEST_RELEASE.year,
  shikiId: TEST_RELEASE.shikimori_id,
  poster: 'https://img.example/frieren.jpg',
};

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

function hangingFetch(_url, init = {}) {
  return new Promise((_resolve, reject) => {
    if (init.signal?.aborted) {
      reject(new DOMException('The operation timed out', 'TimeoutError'));
      return;
    }
    // AbortSignal.timeout() использует unref-таймер; удерживаем цикл событий до реального abort.
    const keepAlive = setTimeout(() => {
      reject(new DOMException('Fallback timeout', 'TimeoutError'));
    }, 5000);
    init.signal?.addEventListener('abort', () => {
      clearTimeout(keepAlive);
      reject(new DOMException('The operation timed out', 'TimeoutError'));
    }, { once: true });
  });
}

function buildDreamCastArtifacts() {
  const playlistJson = JSON.stringify({
    file: [{ title: 'Серия 1', file: 'https://play.dreamerscast.com/hls/f524/master.m3u8' }],
  });
  const marker = `//${Buffer.from(encodeURIComponent('K0')).toString('base64')}`;
  const b64Payload = Buffer.from(encodeURIComponent(playlistJson)).toString('base64');
  const encodedPlaylist = `#2${b64Payload.slice(0, 6)}${marker}${b64Payload.slice(6)}`;
  const saltAbc = 'ABCDEFGHIJKLMabcdefghijklmNOPQRSTUVWXYZnopqrstuvwxyz0123456789+/=';
  const stdAbc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  const stdB64 = Buffer.from(JSON.stringify({ bk0: 'K0' }), 'utf8').toString('base64');
  const rawU = `#0${[...stdB64].map((c) => saltAbc[stdAbc.indexOf(c)]).join('')}`;
  const packedJs = String.raw`eval(function(p,a,c,k,e,d){return p}('0:\'${rawU}\\';',1,1,'u|'.split('|'),0,{}))`;
  return { encodedPlaylist, packedJs };
}

function createUnifiedMockFetcher() {
  const { encodedPlaylist, packedJs } = buildDreamCastArtifacts();
  const magnet = 'magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=Frieren';

  return async (input) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    const host = url.hostname.toLowerCase();

    // AnimeGO + AniBoom
    if (host === 'animego.me' && url.pathname === '/search/anime') {
      return htmlResponse('<div class="ani-grid__item"><a href="/anime/frieren-1906"><div class="ani-grid__item-title">Провожающая в последний путь Фрирен</div><div class="fw-lighter small">Sousou no Frieren</div></a><span class="ani-grid__item-genres__link">2023</span></div>');
    }
    if (host === 'animego.me' && url.pathname === '/player/1906') {
      return jsonResponse({
        data: {
          content: '<div data-episode-number="1" data-episode="1"></div><button data-provider-slug="aniboom" data-player="https://aniboom.one/embed/frieren1" data-translation-id="1" data-translation-title="AniBoom Studio"></button>',
        },
      });
    }
    if (host === 'aniboom.one' && url.pathname === '/embed/frieren1') {
      return htmlResponse('<div id="video" data-parameters="{&quot;hls&quot;:&quot;{\\&quot;src\\&quot;:\\&quot;https://aniboom.one/hls/f1/master.m3u8\\&quot;}&quot;}"></div>');
    }

    // DreamCast
    if (host === 'dreamerscast.com' && url.pathname === '/') {
      return jsonResponse({
        releases: [{ id: 524, russian: TEST_RELEASE.title_ru, original: TEST_RELEASE.title_original, url: '/home/release/524', dateissue: 2023 }],
      });
    }
    if (host === 'dreamerscast.com' && url.pathname === '/home/release/524') {
      return htmlResponse(`<script src="/js/playerjs.js"></script><script>new Playerjs("${encodedPlaylist}")</script>`);
    }
    if (host === 'dreamerscast.com' && url.pathname === '/js/playerjs.js') {
      return new Response(packedJs, { status: 200, headers: { 'content-type': 'application/javascript' } });
    }

    // Studio Band (SameBand)
    if ((host === 'sameband.studio' || host === 'sb.sameband.studio') && url.pathname === '/index.php') {
      return htmlResponse('<div class="col-auto"><div class="poster" title="Провожающая в последний путь Фрирен"><a href="/anime/55-frieren.html"></a></div></div>');
    }
    if ((host === 'sameband.studio' || host === 'sb.sameband.studio') && url.pathname.startsWith('/anime/')) {
      return htmlResponse('<iframe src="/pl/a/55.html"></iframe>');
    }
    if ((host === 'sameband.studio' || host === 'sb.sameband.studio') && url.pathname.startsWith('/pl/a/')) {
      return htmlResponse('<script>new Playerjs({file:"/v/list/55.json"});</script>');
    }
    if ((host === 'sameband.studio' || host === 'sb.sameband.studio') && url.pathname.startsWith('/v/list/')) {
      return jsonResponse([{ title: '1 серия', file: '[720p]/v/55_720.m3u8,[1080p]/v/55_1080.m3u8' }]);
    }

    // SHIZA Project
    if (host === 'shiza-project.com' && url.pathname === '/releases/search') {
      return htmlResponse('<article class="release-card"><a href="/releases/frieren" title="Провожающая в последний путь Фрирен"><h3 class="release-title">Провожающая в последний путь Фрирен</h3><span class="release-orig">Sousou no Frieren</span></a><span>2023</span></article>');
    }
    if (host === 'shiza-project.com' && url.pathname === '/releases/frieren') {
      return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><span class="original-title">Sousou no Frieren</span><button data-episode="1" data-player="https://player.shiza-project.com/embed/f1">1 серия</button>');
    }
    if (host === 'player.shiza-project.com' && url.pathname === '/embed/f1') {
      return htmlResponse('<script>new Playerjs({file:"https://cdn.shiza-project.com/hls/f1/master.m3u8"});</script>');
    }

    // AniMaunt
    if (host === 'animaunt.org' && url.pathname === '/index.php') {
      return htmlResponse('<div class="th-item"><a href="/101-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
    }
    if (host === 'animaunt.org' && url.pathname === '/101-frieren.html') {
      return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><button data-episode="1" data-player="https://player.animaunt.org/embed/f1">1 серия</button>');
    }
    if (host === 'player.animaunt.org' && url.pathname === '/embed/f1') {
      return htmlResponse('<script>new Playerjs({file:"https://cdn.animaunt.org/hls/f1/master.m3u8"});</script>');
    }

    // AniStar
    if (host === 'anistar.org' && url.pathname === '/index.php') {
      return htmlResponse('<div class="news"><a href="/202-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
    }
    if (host === 'anistar.org' && url.pathname === '/202-frieren.html') {
      return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><button data-episode="1" data-secvideo="https://secvideo1.online/embed/f1">1 серия</button>');
    }
    if (host === 'secvideo1.online' && url.pathname === '/embed/f1') {
      return htmlResponse('<script>new Playerjs({file:"[1080p]https://secvideo1.online/v/f1_1080.m3u8"});</script>');
    }

    // AniDUB
    if (host === 'anidub.pro' && url.pathname === '/index.php') {
      return htmlResponse('<div class="searchitem"><a href="/anime/303-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
    }
    if (host === 'anidub.pro' && url.pathname === '/anime/303-frieren.html') {
      return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><button data-episode="1" data-player="https://player.anidub.pro/embed/f1">1 серия</button>');
    }
    if (host === 'player.anidub.pro' && url.pathname === '/embed/f1') {
      return htmlResponse('<script>new Playerjs({file:"https://cdn.anidub.pro/hls/f1/master.m3u8"});</script>');
    }

    // AnimeJoy
    if (host === 'animejoy.ru' && url.pathname === '/index.php') {
      return htmlResponse('<div class="block"><a href="/tv-serialy/404-frieren.html" title="Провожающая в последний путь Фрирен">Провожающая в последний путь Фрирен</a><span>2023</span></div>');
    }
    if (host === 'animejoy.ru' && url.pathname === '/tv-serialy/404-frieren.html') {
      return htmlResponse('<h1>Провожающая в последний путь Фрирен</h1><li data-episode="1" data-file="[1080p]https://cdn.animejoy.ru/bd/f1_1080.mp4">1 серия</li>');
    }

    // Universal Telegram
    if (host === 't.me' && url.pathname === '/s/anirise') {
      return htmlResponse(`
        <div class="tgme_widget_message_wrap">
          <div class="tgme_widget_message" data-post="anirise/77">
            <div class="tgme_widget_message_text">Провожающая в последний путь Фрирен 1 серия</div>
            <video src="https://cdn4.cdn-telegram.org/file/f1_720.mp4"></video>
          </div>
        </div>
      `);
    }

    // TorrServer + RuTracker
    if (host === 'rutracker.org') {
      return htmlResponse(`<table><tr><td><a class="tLink" href="t.html">Провожающая в последний путь Фрирен [1080p]</a></td><td><a href="${magnet}">m</a></td><td class="seedmed">50</td></tr></table>`);
    }
    if ((host === '127.0.0.1' || host === 'localhost') && url.pathname === '/echo') {
      return new Response('MatriX.134', { status: 200 });
    }
    if ((host === '127.0.0.1' || host === 'localhost') && url.pathname === '/torrent/upload') {
      return jsonResponse({
        hash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        file_stats: [{ id: 1, path: 'Frieren_01_1080p.mkv', length: 500_000_000 }],
      });
    }

    if (host === 'cdn.animejoy.ru' || host === 'cdn4.cdn-telegram.org') {
      return new Response(null, { status: 200, headers: { 'content-type': 'video/mp4' } });
    }
    if (url.pathname.endsWith('.m3u8')) {
      return m3u8Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080\n1080.m3u8\n');
    }

    return htmlResponse('Not found', 404);
  };
}

function headersAreComplete(headers) {
  if (!headers || typeof headers !== 'object') return false;
  return Boolean(headers.Referer && headers.Origin && headers['User-Agent']);
}

async function runWithMockFetch(mockFetcher, fn) {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = mockFetcher;
  try {
    return await fn();
  } finally {
    globalThis.fetch = prevFetch;
  }
}

function makeEndpoints(dubber) {
  return {
    async info() { return { release: TEST_RELEASE }; },
    async getDubbers() { return { code: 0, types: dubber ? [dubber] : [] }; },
    async getDubberSources() { return { code: 0, sources: [] }; },
  };
}

function padCell(val, width) {
  const str = String(val);
  return str + ' '.repeat(Math.max(0, width - str.length));
}

function printResultsTable(rows) {
  const headers = ['ID', 'Source Name', 'Provider Key', 'Enabled', 'Mode', 'Headers OK', 'Status', 'Duration (ms)'];
  const matrix = [
    headers,
    ...rows.map((r) => [r.id, r.name, r.key, r.enabled, r.mode, r.headersOk, r.status, r.durationMs]),
  ];
  const widths = headers.map((_, colIdx) => Math.max(...matrix.map((row) => String(row[colIdx]).length)));
  const formatRow = (row) => `| ${row.map((cell, i) => padCell(cell, widths[i])).join(' | ')} |`;
  const separator = `|-${widths.map((w) => '-'.repeat(w)).join('-|-')}-|`;

  process.stdout.write(`${formatRow(headers)}\n`);
  process.stdout.write(`${separator}\n`);
  for (const r of rows) {
    process.stdout.write(`${formatRow([r.id, r.name, r.key, r.enabled, r.mode, r.headersOk, r.status, r.durationMs])}\n`);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      mock: { type: 'boolean', default: false },
      live: { type: 'boolean', default: false },
      source: { type: 'string' },
    },
    strict: false,
  });

  if (values.mock && values.live) {
    process.stderr.write('Cannot combine --mock and --live flags.\n');
    process.exit(1);
  }

  const mode = values.live ? 'live' : 'mock';
  const filterKey = values.source ? String(values.source).trim().toLowerCase() : null;

  const domains = await import('../electron/lib/source-domains.mjs');
  const { createCustomSources, isCustomSourceId } = await import('../electron/lib/custom-sources.mjs');
  const directVideo = require('../electron/lib/direct-video-link.js');

  const animego = await import('../electron/lib/providers/animego.mjs');
  const dreamcast = await import('../electron/lib/providers/dreamcast.mjs');
  const sameband = await import('../electron/lib/providers/sameband.mjs');
  const shiza = await import('../electron/lib/providers/shiza.mjs');
  const animaunt = await import('../electron/lib/providers/animaunt.mjs');
  const anistar = await import('../electron/lib/providers/anistar.mjs');
  const anidub = await import('../electron/lib/providers/anidub.mjs');
  const animejoy = await import('../electron/lib/providers/animejoy.mjs');
  const telegram = await import('../electron/lib/providers/telegram.mjs');
  const torrserver = await import('../electron/lib/providers/torrserver.mjs');

  const configuredVideoHosts = new Set(domains.getConfiguredVideoHosts());
  const mockFetcher = createUnifiedMockFetcher();
  const seenCustomIndices = new Set();

  const descriptors = [
    {
      index: null,
      key: 'sovetromantica',
      name: 'SovetRomantica',
      expectedEnabled: false,
      matchHostKey: 'sovetromantica',
      sampleHostUrl: 'https://sovetromantica.com/embed/1',
      directUrl: 'https://sovetromantica.com/embed/1',
      liveSupported: false,
      timeoutCheck: async () => {
        const res = await directVideo.getSovetRomanticaDirectLink('https://sovetromantica.com/embed/1');
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'SOURCE_DISABLED');
      },
    },
    {
      index: 6,
      key: 'sameband',
      name: 'Studio Band',
      expectedEnabled: true,
      matchHostKey: 'sameband',
      sampleHostUrl: 'https://sameband.studio/v/55_1080.m3u8',
      directUrl: 'https://sameband.studio/pl/a/55.html',
      dubber: { id: 106, name: 'Студийная Банда' },
      expectedSourceName: 'SameBand',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await sameband.searchSameBandTitles('Frieren', { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await sameband.resolveSameBandStream('https://sameband.studio/pl/a/55.html', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
      },
    },
    {
      index: 7,
      key: 'dreamcast',
      name: 'DreamCast',
      expectedEnabled: true,
      matchHostKey: 'dreamcast',
      sampleHostUrl: 'https://dreamerscast.com/home/release/524',
      directUrl: 'https://dreamerscast.com/home/release/524',
      dubber: { id: 107, name: 'DreamCast' },
      expectedSourceName: 'DreamCast',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await dreamcast.searchDreamCastTitles('Frieren', { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await dreamcast.resolveDreamCastStream('https://dreamerscast.com/home/release/524', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
      },
    },
    {
      index: 8,
      key: 'animego',
      name: 'AnimeGO',
      expectedEnabled: true,
      matchHostKey: 'aniboom',
      sampleHostUrl: 'https://aniboom.one/embed/frieren1',
      directUrl: 'https://aniboom.one/embed/frieren1',
      dubber: { id: 108, name: 'AniBoom Studio' },
      expectedSourceName: 'AnimeGO',
      liveSupported: true,
      timeoutCheck: async () => {
        assert.deepEqual(await animego.searchAnimeGoTitles('Frieren', { fetcher: hangingFetch, signal: AbortSignal.timeout(15) }), []);
        const res = await animego.resolveAniboomStream('https://aniboom.one/embed/frieren1', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
      },
      liveCheck: async () => {
        const match = await animego.findAnimeGoForRelease({
          titleRu: 'Клинок, рассекающий демонов',
          titleOrig: 'Kimetsu no Yaiba',
          year: 2019,
        });
        assert.ok(match?.translations?.length, 'AnimeGO live search returned no translations');
        const firstEp = match.translations.find((tr) => tr.episodes?.length)?.episodes?.[0];
        assert.ok(firstEp?.embedUrl, 'AnimeGO live translation missing embedUrl');
        const stream = await animego.resolveAniboomStream(firstEp.embedUrl, { timeoutMs: 8000 });
        assert.ok(stream.directUrl, `AniBoom live resolve failed: ${stream.error}`);
        const probe = await fetch(stream.directUrl, {
          headers: { ...stream.downloadHeaders, Range: 'bytes=0-1023' },
          signal: AbortSignal.timeout(8000),
        });
        void probe.body?.cancel().catch(() => {});
        assert.ok(probe.status === 200 || probe.status === 206, `Expected HTTP 200/206, got ${probe.status}`);
        return stream.downloadHeaders;
      },
    },
    {
      index: 10,
      key: 'shiza',
      name: 'SHIZA Project',
      expectedEnabled: true,
      matchHostKey: 'shiza',
      sampleHostUrl: 'https://player.shiza-project.com/embed/f1',
      directUrl: 'https://player.shiza-project.com/embed/f1',
      dubber: { id: 110, name: 'SHIZA Project' },
      expectedSourceName: 'SHIZA Project',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await shiza.searchShizaTitles('Frieren', { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await shiza.resolveShizaStream('https://player.shiza-project.com/embed/f1', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'TIMEOUT');
      },
    },
    {
      index: 11,
      key: 'animaunt',
      name: 'AniMaunt',
      expectedEnabled: true,
      matchHostKey: 'animaunt',
      sampleHostUrl: 'https://player.animaunt.org/embed/f1',
      directUrl: 'https://player.animaunt.org/embed/f1',
      dubber: { id: 111, name: 'AniMaunt' },
      expectedSourceName: 'AniMaunt',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await animaunt.searchAniMauntTitles('Frieren', { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await animaunt.resolveAniMauntStream('https://player.animaunt.org/embed/f1', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'TIMEOUT');
      },
    },
    {
      index: 12,
      key: 'anistar',
      name: 'AniStar',
      expectedEnabled: true,
      matchHostKey: 'anistar',
      sampleHostUrl: 'https://secvideo1.online/embed/f1',
      directUrl: 'https://secvideo1.online/embed/f1',
      dubber: { id: 112, name: 'AniStar' },
      expectedSourceName: 'AniStar',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await anistar.searchAniStarTitles('Frieren', { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await anistar.resolveAniStarStream('https://secvideo1.online/embed/f1', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'TIMEOUT');
      },
    },
    {
      index: 13,
      key: 'anidub',
      name: 'AniDUB',
      expectedEnabled: true,
      matchHostKey: 'anidub',
      sampleHostUrl: 'https://player.anidub.pro/embed/f1',
      directUrl: 'https://player.anidub.pro/embed/f1',
      dubber: { id: 113, name: 'AniDUB' },
      expectedSourceName: 'AniDUB',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await anidub.searchAniDubTitles('Frieren', { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await anidub.resolveAniDubStream('https://player.anidub.pro/embed/f1', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'TIMEOUT');
      },
    },
    {
      index: 14,
      key: 'animejoy',
      name: 'AnimeJoy',
      expectedEnabled: true,
      matchHostKey: 'animejoy',
      sampleHostUrl: 'https://cdn.animejoy.ru/bd/f1_1080.mp4',
      directUrl: 'https://animejoy.ru/tv-serialy/404-frieren.html',
      dubber: { id: 114, name: 'AnimeJoy' },
      expectedSourceName: 'AnimeJoy',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await animejoy.searchAnimeJoyTitles('Frieren', { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await animejoy.resolveAnimeJoyStream('https://animejoy.ru/tv-serialy/404-frieren.html', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'TIMEOUT');
      },
    },
    {
      index: 15,
      key: 'telegram',
      name: 'Telegram',
      expectedEnabled: true,
      matchHostKey: 'telegram',
      sampleHostUrl: 'https://cdn4.cdn-telegram.org/file/f1_720.mp4',
      directUrl: 'https://cdn4.cdn-telegram.org/file/f1_720.mp4',
      dubber: { id: 115, name: 'AniRise' },
      expectedSourceName: 'Telegram (AniRise)',
      liveSupported: false,
      timeoutCheck: async () => {
        assert.deepEqual(await telegram.searchTelegramTitles('Frieren', { channel: 'anirise', fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await telegram.resolveTelegramStream('https://t.me/anirise/77', { fetcher: hangingFetch, timeoutMs: 15 });
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'TIMEOUT');
      },
    },
    {
      index: 16,
      key: 'torrserver',
      name: 'TorrServer',
      expectedEnabled: true,
      matchHostKey: 'torrserver',
      sampleHostUrl: 'http://127.0.0.1:8090/stream/Frieren_01_1080p.mkv?link=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&index=1&play',
      directUrl: 'http://127.0.0.1:8090/stream/Frieren_01_1080p.mkv?link=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&index=1&play',
      dubber: { id: 116, name: 'TorrServer' },
      expectedSourceName: 'TorrServer',
      liveSupported: true,
      timeoutCheck: async () => {
        assert.deepEqual(await torrserver.searchTorrentsForRelease(TEST_DETAIL, { fetcher: hangingFetch, timeoutMs: 15 }), []);
        const res = await torrserver.resolveTorrServerStream(
          'http://127.0.0.1:8090/stream/ep1.mkv?link=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&index=1&play',
          { fetcher: hangingFetch, timeoutMs: 15 },
        );
        assert.equal(res.directUrl, null);
        assert.equal(res.error, 'TIMEOUT');
      },
      liveCheck: async () => {
        const status = await torrserver.checkTorrServerStatus({ timeoutMs: 4000 });
        assert.equal(status.ok, true, `TorrServer /echo unavailable: ${status.error || 'offline'}`);
        return domains.getSourceHeaders('torrserver');
      },
    },
  ];

  const selected = filterKey
    ? descriptors.filter((d) => d.key === filterKey)
    : descriptors;

  if (selected.length === 0) {
    process.stderr.write(`Unknown --source=${values.source}. Valid keys: ${descriptors.map((d) => d.key).join(', ')}\n`);
    process.exit(1);
  }

  const rows = [];
  let failedCount = 0;

  for (const item of selected) {
    const started = performance.now();
    let headersOk = false;
    let statusText;
    let itemMode = mode;

    try {
      // 1. Validate source-domains config
      const cfg = domains.getSourceConfig(item.key);
      assert.ok(cfg, `Missing config for ${item.key}`);
      assert.equal(cfg.enabled, item.expectedEnabled, `Unexpected enabled flag for ${item.key}`);
      assert.ok(cfg.baseUrl, `Missing baseUrl for ${item.key}`);
      assert.ok(Array.isArray(cfg.mirrors) && cfg.mirrors.length > 0, `Empty mirrors for ${item.key}`);
      assert.ok(headersAreComplete(cfg.headers), `Incomplete headers for ${item.key}`);

      // 2. Validate getConfiguredVideoHosts() + matchesSourceHost
      const hostSetCheck = cfg.hosts.some((h) => configuredVideoHosts.has(domains.normalizeHost(h)));
      assert.equal(hostSetCheck, true, `${item.key} hosts missing from getConfiguredVideoHosts()`);
      assert.equal(domains.matchesSourceHost(item.sampleHostUrl, item.matchHostKey), true, `matchesSourceHost failed for ${item.key}`);

      // 6. Validate timeout isolation
      await item.timeoutCheck();

      if (mode === 'live' && item.liveSupported) {
        itemMode = 'live';
        const liveHeaders = await item.liveCheck();
        headersOk = headersAreComplete(liveHeaders);
        assert.equal(headersOk, true, `Incomplete live downloadHeaders for ${item.key}`);
        statusText = 'PASS';
      } else {
        itemMode = mode === 'live' ? 'mock (skip-live)' : 'mock';
        domains.clearDynamicMediaHosts();

        // 3. Validate custom-sources registration + ID uniqueness + resolveEpisode
        if (item.index !== null) {
          assert.equal(seenCustomIndices.has(item.index), false, `Duplicate custom index ${item.index}`);
          seenCustomIndices.add(item.index);

          const custom = createCustomSources({
            fetcher: mockFetcher,
            prepareStream: (u) => (u.startsWith('https://') ? u.replace(/^https:/, 'anix-stream:') : u),
          });
          const endpoints = makeEndpoints(item.dubber);
          const dubberRes = await custom.getDubbers(endpoints, TEST_RELEASE.id);
          assert.ok(Array.isArray(dubberRes?.types));
          const sourcesRes = await custom.getDubberSources(endpoints, TEST_RELEASE.id, item.dubber.id);
          const foundSource = sourcesRes.sources.find((s) => s.name === item.expectedSourceName);
          assert.ok(foundSource, `Source "${item.expectedSourceName}" not registered in getDubberSources for ${item.key}`);
          assert.equal(isCustomSourceId(foundSource.id), true, `Invalid custom source id for ${item.key}`);

          const epRes = await custom.getEpisode(endpoints, TEST_RELEASE.id, foundSource.id, 1);
          assert.ok(epRes?.episode?.url, `resolveEpisode returned empty url for ${item.key}`);
          assert.equal(headersAreComplete(epRes.episode.downloadHeaders), true, `Missing episode downloadHeaders for ${item.key}`);
        }

        // 4 & 5. Validate direct-video-link dispatch + downloadHeaders
        const directRes = await runWithMockFetch(mockFetcher, () => directVideo.getDirectVideoLink(item.directUrl));
        if (item.expectedEnabled) {
          assert.ok(directRes?.directUrl, `getDirectVideoLink failed for ${item.key}: ${directRes?.error}`);
          headersOk = headersAreComplete(directRes.downloadHeaders);
          assert.equal(headersOk, true, `Missing directLink downloadHeaders for ${item.key}`);
        } else {
          assert.equal(directRes.directUrl, null);
          assert.equal(directRes.error, 'SOURCE_DISABLED');
          headersOk = headersAreComplete(domains.getSourceHeaders(item.key));
        }

        statusText = 'PASS';
      }
    } catch (err) {
      failedCount += 1;
      statusText = `FAIL: ${err?.message || err}`;
    }

    rows.push({
      id: item.index ?? '—',
      name: item.name,
      key: item.key,
      enabled: String(item.expectedEnabled),
      mode: itemMode,
      headersOk: headersOk ? 'YES' : 'NO',
      status: statusText,
      durationMs: Math.round(performance.now() - started),
    });
  }

  printResultsTable(rows);
  process.stdout.write(`\nTotal: ${rows.length}, Passed: ${rows.length - failedCount}, Failed: ${failedCount}\n`);
  process.exit(failedCount > 0 ? 1 : 0);
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${err?.stack || err}\n`);
  process.exit(1);
});
