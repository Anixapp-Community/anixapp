import { episodeMarks, normalizeSkipMarks } from './episode-marks.mjs';
import { getSourceHeaders, isSourceEnabled } from './source-domains.mjs';
import { domainMediaUrl as studioMediaUrl, episodePosition, secureUrl } from './providers/provider-utils.mjs';
import { findAnimeGoForRelease, resolveAniboomStream } from './providers/animego.mjs';
import { fetchDreamCastEpisodes } from './providers/dreamcast.mjs';
import { findShizaForRelease, resolveShizaStream } from './providers/shiza.mjs';
import { findAniMauntForRelease, resolveAniMauntStream } from './providers/animaunt.mjs';
import { findAniStarForRelease, resolveAniStarStream } from './providers/anistar.mjs';
import { findAniDubForRelease, resolveAniDubStream } from './providers/anidub.mjs';
import { findAnimeJoyForRelease, resolveAnimeJoyStream } from './providers/animejoy.mjs';
import { TELEGRAM_STUDIO_CHANNELS, fetchTelegramEpisodes, resolveTelegramChannel, resolveTelegramStream } from './providers/telegram.mjs';

const SOURCE_BASE = 100_000_000;
const SOURCE_STRIDE = 10;
// Keep the IDs stored by earlier versions valid when adding more providers.
const EXTRA_SOURCE_BASE = 30_000_000_000;
const EXTRA_SOURCE_STRIDE = 20;
const cvhHost = 'ru.yummyani.me';
const providers = [
  ['Aksor', 'player.aksor.tv'],
  ['Alloha', 'alloha.yani.tv'],
  ['CVH', cvhHost],
];
const animeLibApiOrigin = 'https://api.cdnlibs.org';
const animeLibFallbackOrigin = 'https://api.imglib.info';
const ANIME_LIB_INDEX = 4;
const ANIME_LIB_NAME = 'AnimeLib';
const ANIME_LIB_UA = 'LibAppC/2.0.2 (Android 13; 2201116PG; POCO veux; ru) Complete/3066669';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const DEFAULT_ANIMELIB_VIDEO_BASE = 'https://video1.cdnlibs.org';
const DEFAULT_ANIMELIB_VIDEO_PREFIX = '/.%D0%B0s';
const ANIME_LIB_BATCH_SIZE = 6;
const ANIME_LIB_EAGER_LIMIT = 24;
const DREAMCAST_INDEX = 7;
const DREAMCAST_NAME = 'DreamCast';
const ANIMEGO_INDEX = 8;
const ANIMEGO_NAME = 'AnimeGO';
const studioProviders = [
  { id: 'shiza', index: 10, name: 'SHIZA Project', find: findShizaForRelease, resolve: resolveShizaStream },
  { id: 'animaunt', index: 11, name: 'AniMaunt', find: findAniMauntForRelease, resolve: resolveAniMauntStream },
  { id: 'anistar', index: 12, name: 'AniStar', find: findAniStarForRelease, resolve: resolveAniStarStream },
  { id: 'anidub', index: 13, name: 'AniDUB', find: findAniDubForRelease, resolve: resolveAniDubStream },
  { id: 'animejoy', index: 14, name: 'AnimeJoy', find: findAnimeJoyForRelease, resolve: resolveAnimeJoyStream },
];
const TELEGRAM_INDEX = 15;
const TELEGRAM_NAME = 'Telegram';
const directProviderResolvers = new Map(studioProviders.map(({ id, resolve }) => [id, resolve]));
directProviderResolvers.set('telegram', resolveTelegramStream);
const CACHE_MS = 5 * 60_000;

function externalDubberId(key) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return 1_000_000_000 + (hash >>> 0) % 1_000_000_000;
}

export function isCustomSourceId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id >= SOURCE_BASE + SOURCE_STRIDE;
}

export function supportsSourceWebPlayer(value) {
  if (!isCustomSourceId(value)) return true;
  if (Number(value) >= EXTRA_SOURCE_BASE) return false;
  const index = (Number(value) - SOURCE_BASE) % SOURCE_STRIDE;
  return index === 0 || index === 1;
}

function normalize(value) {
  return String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

const TEAM_ALIASES = {
  anilibria: 'aniliberty',
  anilibriatv: 'aniliberty',
  anilibertyanilibria: 'aniliberty',
  aniliberty: 'aniliberty',
  studioband: 'sameband',
  студийнаябанда: 'sameband',
  sameband: 'sameband',
  dreamerscast: 'dreamcast',
  jam: 'jamclub',
  jamclub: 'jamclub',
  shizaproject: 'shiza',
  shiza: 'shiza',
  шизапроджект: 'shiza',
  шиза: 'shiza',
  шизаproject: 'shiza',
  animaunt: 'animaunt',
  анимаунт: 'animaunt',
  animaunttv: 'animaunt',
  animauntorg: 'animaunt',
  anistar: 'anistar',
  анистар: 'anistar',
  anistarorg: 'anistar',
  anidub: 'anidub',
  анидаб: 'anidub',
  anidubpro: 'anidub',
  anidubonline: 'anidub',
  animejoy: 'animejoy',
  анимеджой: 'animejoy',
  animejoyru: 'animejoy',
  anirise: 'anirise',
  анирайз: 'anirise',
  anilot: 'anilot',
  анилот: 'anilot',
  forcemedia: 'forcemedia',
  форсмедиа: 'forcemedia',
  kansai: 'kansaistudio',
  kansaistudio: 'kansaistudio',
  кансай: 'kansaistudio',
  freedub: 'freedub',
  фридаб: 'freedub',
  dreamcast: 'dreamcast',
  dreamcastteam: 'dreamcast',
  дримкаст: 'dreamcast',
  джем: 'jamclub',
  джемклаб: 'jamclub',
};

function translationName(value) {
  return String(value ?? '').trim().replace(/^озвучка(?:\s*[:|–-]\s*|\s+)/i, '');
}

export function dubberKey(dubber) {
  return translationKey(dubber?.name, dubber?.is_sub === true || dubber?.isSub === true);
}

function translationKey(value, subtitles = false) {
  const raw = translationName(value);
  const sub = subtitles || /^(субтитры?|subs?)\b|^субтитр|[|.(]\s*(?:субтитры?|subtitles?|subs?)\s*[)]?$/i.test(raw);
  const stripped = raw
    .replace(/^(?:субтитры?|subs?)\s*[:|–-]?\s*/i, '')
    .replace(/[|.]\s*(?:субтитры?|subtitles?|subs?)\s*$/i, '')
    .replace(/\s*\((?:субтитры?|subtitles?|subs?|anilibria|aniliberty)\)\s*$/i, '')
    .replace(/^то\s+/i, '')
    .replace(/\.tv$/i, '')
    .trim();
  const norm = normalize(stripped);
  if (!norm) return '';
  const label = TEAM_ALIASES[norm] ?? norm;
  return `${sub ? 'sub' : 'voice'}:${label}`;
}

function sameBandTitleKey(value) {
  const words = String(value ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.sort().join(' ');
}

function animeVostMediaUrl(value) {
  const url = String(value ?? '').replace(/^http:\/\/video\.animetop\.info\//i, 'https://video.animetop.info/');
  return secureUrl(url, 'video.animetop.info') ?? studioMediaUrl(url, 'animevost.org');
}

export function createCustomSources({
  fetcher = globalThis.fetch, fetchMedia = fetcher, fetchProvider = fetcher,
  aniLibToken = '', animeLibVideoBaseUrl = DEFAULT_ANIMELIB_VIDEO_BASE,
  animeLibVideoPathPrefix = DEFAULT_ANIMELIB_VIDEO_PREFIX,
  resolveAlloha, resolveAnimeLibStream, prepareStream = (url) => url,
} = {}) {
  const cache = new Map();
  const externalTypes = new Map();
  const pendingDiscovery = new Map();
  const pendingSources = new Map();
  const videoBase = String(animeLibVideoBaseUrl || DEFAULT_ANIMELIB_VIDEO_BASE).replace(/\/+$/, '');
  const videoPrefix = String(animeLibVideoPathPrefix || DEFAULT_ANIMELIB_VIDEO_PREFIX).replace(/\/+$/, '');

  function cached(key, load, ttl = CACHE_MS, rethrow = false) {
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && hit.expires > now) return hit.result;
    // Episode metadata must not evict the release and provider lookups still in flight.
    if (cache.size >= 128 && !hit) cache.delete(cache.keys().next().value);
    const result = Promise.resolve().then(load).catch((error) => {
      if (cache.get(key)?.result === result) cache.delete(key);
      if (rethrow) throw error;
      return null;
    });
    cache.set(key, { expires: now + ttl, result });
    return result;
  }

  async function json(url, headers, timeoutMs = 4500) {
    const response = await fetcher(url, {
      headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error('Custom source unavailable');
    return response.json();
  }

  async function studioRequest(url, form) {
    const response = await fetcher(url, {
      ...(form && { method: 'POST', body: new URLSearchParams(form) }),
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw new Error('Studio source unavailable');
    return response;
  }

  function studioEpisodes(detail, studio, catalogId) {
    if (!detail) return [];
    const shikiId = detail.shikiId || catalogId;
    return cached(`studio:${studio}:${shikiId ?? 0}:${detail.titleRu}:${detail.titleOrig}:${detail.year ?? ''}`, async () => {
      const titleMatches = (value) => [detail.titleRu, detail.titleOrig]
        .some((title) => title && normalize(title) === normalize(value));
      if (studio === 'AnimeVost') {
        const origin = 'https://api.animevost.org';
        let id;
        for (const name of new Set([detail.titleRu, detail.titleOrig].filter(Boolean))) {
          const search = await (await studioRequest(origin + '/v1/search', { name })).json();
          const matches = (Array.isArray(search.data) ? search.data : []).filter((item) =>
            String(item.title ?? '').split(/\s+\/\s+/).some((title) =>
              titleMatches(title.replace(/(?:\s*\[\s*\d+(?:\s*[-–]\s*\d+|\s+из\s+\d+\+?)*\s*\]\s*)+$/i, '')))
            && (!detail.year || !item.year || Number(item.year) === detail.year));
          if (matches.length !== 1 || !/^\d+$/.test(String(matches[0].id))) continue;
          id = matches[0].id;
          break;
        }
        if (!id) return [];
        const rows = await (await studioRequest(origin + '/v1/playlist', { id })).json();
        return (Array.isArray(rows) ? rows : []).map((row, index) => ({
          position: episodePosition(row.name, index),
          skips: episodeMarks(row),
          qualities: { 480: animeVostMediaUrl(row.std), 720: animeVostMediaUrl(row.hd) },
        }));
      }
      const origin = 'https://sameband.studio';
      const urlOnSite = (value, base = origin) => {
        if (!value) return null;
        const url = new URL(value, base);
        return ['sameband.studio', 'sb.sameband.studio'].includes(url.hostname) ? secureUrl(url.href) : null;
      };
      // Anixart can omit the Shikimori ID, so match the verified first-season titles too.
      const firstSeason = shikiId === 52991 || (!shikiId && (!detail.year || detail.year === 2023) && (
        titleMatches('Sousou no Frieren') ||
        titleMatches('Провожающая в последний путь Фрирен') ||
        titleMatches('Фрирен: провожающая в последний путь')
      ));
      const confirmedPage = firstSeason
        ? 'https://sb.sameband.studio/anime/37-friren-provozhajuschaja-v-poslednij-put.html'
        : null;
      let page = confirmedPage;
      if (!page) {
        const search = await (await studioRequest(origin + '/index.php?do=search', {
          do: 'search', subaction: 'search', search_start: '0', full_search: '0', result_from: '1', story: detail.titleRu,
        })).text();
        const matches = new Set();
        for (const card of search.split(/<div\b[^>]*class=["'][^"']*\bcol-auto\b[^"']*["']/i).slice(1)) {
          const title = /<[^>]*class=["'][^"']*\bposter\b[^"']*["'][^>]*\btitle=["']([^"']+)/i.exec(card)?.[1];
          const link = /<a\b[^>]*\bhref=["']([^"']*\/anime\/[^"']+\.html)["']/i.exec(card)?.[1];
          if (link && title && [detail.titleRu, detail.titleOrig].some((name) =>
            name && sameBandTitleKey(name) === sameBandTitleKey(title))) matches.add(link);
        }
        if (matches.size !== 1) return [];
        page = urlOnSite([...matches][0]);
      }
      if (!page) return [];
      const html = await (await studioRequest(page)).text();
      const player = urlOnSite(/<iframe\b[^>]*\bsrc=["']([^"']*\/(?:pl\/a|v\/play)\/[^"']+)["']/i.exec(html)?.[1], page);
      if (!player) return [];
      const playerHtml = await (await studioRequest(player)).text();
      const playlist = urlOnSite(/\bfile\s*:\s*["']([^"']*\/v\/list\/[^"']+)["']/i.exec(playerHtml)?.[1], player);
      if (!playlist) return [];
      const rows = await (await studioRequest(playlist)).json();
      return (Array.isArray(rows) ? rows : []).map((row, index) => ({
        skips: episodeMarks(row),
        position: episodePosition(String(row.title ?? '').replace(/<[^>]*>/g, ''), index),
        qualities: Object.fromEntries(String(row.file ?? '').split(',').flatMap((item) => {
          const match = /^\[(\d+)p?\]\s*(\/v\/[^,]+\.m3u8(?:[?#][^,]*)?)$/i.exec(item.trim());
          const url = match && urlOnSite(match[2], playlist);
          return url ? [[match[1], url]] : [];
        })),
      }));
    });
  }

  function animeLibHeaders(useToken = false) {
    const headers = {
      Accept: '*/*;q=0.8',
      'Site-Id': '5',
      Origin: 'animelib.org',
      Referer: 'animelib.org',
      'User-Agent': ANIME_LIB_UA,
      'X-Requested-With': 'XMLHttpRequest',
      'Accept-Encoding': 'identity',
    };
    if (useToken && aniLibToken) headers.Authorization = `Bearer ${aniLibToken}`;
    return headers;
  }

  let stickyAnimeLibOrigin = animeLibApiOrigin;
  let animeLibRetryAt = 0;

  async function animeLibJson(path, params = {}, { useToken = false, anonymousFallback = true } = {}) {
    const origins = stickyAnimeLibOrigin === animeLibFallbackOrigin
      ? [animeLibFallbackOrigin, animeLibApiOrigin]
      : [animeLibApiOrigin, animeLibFallbackOrigin];
    let lastErr;
    for (const origin of origins) {
      if (Date.now() < animeLibRetryAt) break;
      const url = new URL(path, origin);
      for (const [key, rawValue] of Object.entries(params)) {
        const values = Array.isArray(rawValue) ? rawValue : [rawValue];
        for (const value of values) url.searchParams.append(key, String(value));
      }
      try {
        let response = await fetcher(url.toString(), {
          headers: animeLibHeaders(useToken),
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
        });
        if ((response.status === 401 || response.status === 403) && anonymousFallback && useToken && aniLibToken) {
          response = await fetcher(url.toString(), {
            headers: animeLibHeaders(false),
            redirect: 'error',
            signal: AbortSignal.timeout(4000),
          });
        }
        if (response.ok) {
          stickyAnimeLibOrigin = origin;
          return response.json();
        }
        if (response.status === 404) throw new Error('AnimeLib not found');
        if (response.status === 429) {
          const now = Date.now();
          const retryAfter = response.headers.get('Retry-After') ?? '';
          const until = /^\d+$/.test(retryAfter) ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter);
          animeLibRetryAt = Math.max(animeLibRetryAt, until > now ? until : now + 60_000);
          lastErr = new Error('AnimeLib HTTP 429');
          break;
        }
        lastErr = new Error(`AnimeLib HTTP ${response.status}`);
      } catch (err) {
        lastErr = err;
        if (err?.message === 'AnimeLib not found') throw err;
      }
    }
    throw lastErr ?? new Error('AnimeLib unavailable');
  }

  function buildAnimeLibVideoUrl(href) {
    const clean = String(href ?? '').trim();
    if (!clean) return null;
    if (/^https?:\/\//i.test(clean)) return secureUrl(clean);
    const path = clean.startsWith('/') ? clean : `/${clean}`;
    return secureUrl(`${videoBase}${videoPrefix}${path}`);
  }

  function animeLibTeamInfo(player) {
    const rawTeam = String(player?.team?.name ?? '').trim();
    const transLabel = String(player?.translation_type?.label ?? '').trim();
    const isSub = /субтитр|subtitles?/i.test(transLabel) || /[|.(]\s*(?:субтитры?|subtitles?|subs?)\s*[)]?$/i.test(rawTeam);
    const displayName = translationName(
      rawTeam
        .replace(/[|.]\s*(?:субтитры?|subtitles?|subs?)\s*$/i, '')
        .replace(/\s*\((?:субтитры?|subtitles?|subs?)\)\s*$/i, '')
        .trim(),
    );
    const key = translationKey(rawTeam, isSub);
    return { name: displayName || rawTeam, isSub, key };
  }

  function releaseDetail(release, releaseId) {
    return cached(`release:${releaseId}`, async () => {
      const response = await release.info(releaseId, true);
      const detail = response?.release ?? response;
      const titleOrig = String(detail?.title_original ?? '').trim();
      const titleRu = String(detail?.title_ru ?? '').trim();
      const title = titleOrig || titleRu;
      if (!title) return null;
      return {
        title,
        titleOrig,
        titleRu: titleRu || title,
        year: detail?.year ? Number(detail.year) : null,
        shikiId: Number(detail?.shikimori_id) || 0,
      };
    });
  }

  function catalog(release, releaseId) {
    return cached(`catalog:${releaseId}`, async () => {
      const detail = await releaseDetail(release, releaseId);
      if (!detail) return null;
      let shikiId = detail.shikiId;
      if (!(shikiId > 0)) {
        const search = await json(`https://shikimori.io/api/animes?limit=10&search=${encodeURIComponent(detail.title)}`);
        const matches = (Array.isArray(search) ? search : []).filter((item) =>
          [item.name, item.russian].some((name) => normalize(name) === normalize(detail.title))
          && (!detail.year || String(item.aired_on ?? '').startsWith(String(detail.year))));
        if (matches.length !== 1) return null;
        shikiId = Number(matches[0].id);
      }
      if (!Number.isSafeInteger(shikiId) || shikiId <= 0) return null;
      return { shikiId, title: detail.titleRu };
    });
  }

  function shortTitleQuery(value) {
    const clean = String(value ?? '').trim();
    if (!clean) return '';
    const beforeSep = clean.split(/[:|(]/)[0].trim();
    if (beforeSep.length >= 4 && beforeSep.length < clean.length) return beforeSep;
    const words = clean.split(/\s+/);
    return words.length > 5 ? words.slice(0, 4).join(' ') : '';
  }

  async function findAnimeLibTitle(detail) {
    if (!detail) return null;
    const primaryQueries = [
      shortTitleQuery(detail.titleOrig) || detail.titleOrig,
      shortTitleQuery(detail.titleRu) || detail.titleRu,
    ].filter((q, idx, arr) => q && arr.indexOf(q) === idx);

    const candidates = new Map();
    const settled = await Promise.allSettled(
      primaryQueries.map((query) => animeLibJson('/api/anime', {
        'site_id[]': ['5'],
        'fields[]': ['rate', 'rate_avg', 'userBookmark'],
        q: query,
        page: '1',
      })),
    );
    let anyFulfilled = false;
    for (const res of settled) {
      if (res.status !== 'fulfilled') continue;
      anyFulfilled = true;
      for (const item of Array.isArray(res.value?.data) ? res.value.data : []) {
        if (item?.id && !candidates.has(item.id)) candidates.set(item.id, item);
      }
    }
    if (!anyFulfilled) throw new Error('AnimeLib search failed');
    if (candidates.size === 0) return null;

    const targetOrig = normalize(detail.titleOrig);
    const targetRu = normalize(detail.titleRu);
    const spinoffRe = /(?:mini\s*anime|мини[- ]?аниме|\bova\b|\bona\b|special|спешл|recap|рекап)/i;
    const targetIsSpinoff = spinoffRe.test(`${detail.titleOrig} ${detail.titleRu}`);
    let best = null;
    let bestScore = 0;

    for (const item of candidates.values()) {
      const rawNames = [item.rus_name, item.name, item.eng_name, ...(Array.isArray(item.otherNames) ? item.otherNames : [])];
      const names = rawNames.map(normalize).filter(Boolean);
      let score = 0;
      for (const candidateName of names) {
        if ((targetOrig && candidateName === targetOrig) || (targetRu && candidateName === targetRu)) {
          score = Math.max(score, 100);
        } else if (
          (targetOrig.length >= 4 && (candidateName.includes(targetOrig) || targetOrig.includes(candidateName)))
          || (targetRu.length >= 4 && (candidateName.includes(targetRu) || targetRu.includes(candidateName)))
        ) {
          score = Math.max(score, 60);
        }
      }
      if (score === 0) continue;
      if (!targetIsSpinoff && spinoffRe.test(rawNames.filter(Boolean).join(' '))) {
        score -= 50;
      }
      const dateStr = String(item.releaseDateString ?? item.releaseDate ?? '');
      if (detail.year && dateStr.includes(String(detail.year))) score += 20;
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  function selectSampleEpisodes(episodes) {
    if (episodes.length <= ANIME_LIB_EAGER_LIMIT) return episodes;
    const picked = new Map();
    const addIdx = (idx) => {
      const ep = episodes[idx];
      if (ep?.epId) picked.set(ep.epId, ep);
    };
    for (let i = 0; i < 6; i += 1) addIdx(i);
    const mid = Math.floor(episodes.length / 2);
    for (let i = mid - 1; i <= mid + 1; i += 1) addIdx(i);
    for (let i = episodes.length - 3; i < episodes.length; i += 1) addIdx(i);
    return [...picked.values()];
  }

  function animeLibList(detail, releaseId) {
    return cached(`animelib:list:${releaseId}`, async () => {
      const anime = await findAnimeLibTitle(detail);
      if (!anime?.id) return [];
      const listPayload = await animeLibJson('/api/episodes', { anime_id: String(anime.id) });
      const rawEpisodes = Array.isArray(listPayload?.data) ? listPayload.data : [];
      if (rawEpisodes.length === 0) return [];

      return rawEpisodes
        .map((ep) => ({
          epId: ep.id,
          position: Number(ep.number ?? ep.item_number),
          name: ep.name,
        }))
        .filter((ep) => ep.epId && Number.isSafeInteger(ep.position) && ep.position >= 0);
    });
  }

  // A Fluo join needs only one episode, not the discovery sample (up to 24 requests).
  async function animeLibTarget(release, releaseId, dubberId, position) {
    const [list, official] = await Promise.all([
      releaseDetail(release, releaseId).then((detail) => detail && animeLibList(detail, releaseId)),
      dubberId < 1_000_000_000 ? cached(`types:${releaseId}`, () => release.getDubbers(releaseId)) : null,
    ]);
    const type = official?.types?.find((row) => Number(row.id) === dubberId);
    const key = dubberKey(type);
    if (!key && dubberId < 1_000_000_000) return null;
    const ep = list?.find((row) => row.position === Number(position));
    if (!ep) return null;
    const full = await cached(`animelib:ep:${ep.epId}`, () =>
      animeLibJson(`/api/episodes/${ep.epId}`, {}, { useToken: true })
        .then((res) => res?.data ?? null));
    const matched = full?.players?.find((player) => {
      if (!Array.isArray(player.video?.quality) || !player.video.quality.length) return false;
      const team = animeLibTeamInfo(player).key;
      return key ? key === team : team && externalDubberId(team) === dubberId;
    });
    if (!matched) return null;
    return {
      ...ep, name: ep.name || `Серия ${ep.position}`, provider: 'animelib',
      url: `${animeLibApiOrigin}/api/episodes/${ep.epId}`,
      qualities: matched.video.quality,
      skips: normalizeSkipMarks(episodeMarks(matched), episodeMarks(matched.video), episodeMarks(full)),
    };
  }

  function animeLibEpisodes(detail, releaseId) {
    if (!detail) return Promise.resolve({ sampled: [], all: [], isPartial: false });
    const cacheKey = `animelib:episodes:${releaseId}`;
    const emptyResult = { sampled: [], all: [], isPartial: false };
    return cached(cacheKey, async () => {
      const normalized = await animeLibList(detail, releaseId);
      if (!normalized?.length) throw new Error('AnimeLib list unavailable');
      const toFetch = selectSampleEpisodes(normalized);
      const isPartial = toFetch.length < normalized.length;
      const detailsByEpId = new Map();

      for (let i = 0; i < toFetch.length; i += ANIME_LIB_BATCH_SIZE) {
        const batch = toFetch.slice(i, i + ANIME_LIB_BATCH_SIZE);
        const settled = await Promise.allSettled(
          batch.map((ep) => cached(`animelib:ep:${ep.epId}`, () =>
            animeLibJson(`/api/episodes/${ep.epId}`, {}, { useToken: true, anonymousFallback: true })
              .then((res) => res?.data ?? null))),
        );
        for (let j = 0; j < batch.length; j += 1) {
          const ep = batch[j];
          const full = settled[j]?.status === 'fulfilled' ? settled[j].value : null;
          const players = Array.isArray(full?.players) ? full.players : [];
          const directPlayers = players.filter((p) => Array.isArray(p?.video?.quality) && p.video.quality.length > 0);
          if (directPlayers.length > 0) {
            detailsByEpId.set(ep.epId, { ...ep, skips: episodeMarks(full), players: directPlayers });
          }
        }
      }
      return {
        sampled: [...detailsByEpId.values()],
        all: normalized.map((ep) => detailsByEpId.get(ep.epId) ?? { ...ep, players: null }),
        isPartial,
      };
    }).then((res) => {
      if (res) return res;
      // Short 10s negative cache prevents WatchModal's parallel workers from hammering a rate-limited API.
      cache.set(cacheKey, { expires: Date.now() + 10_000, result: Promise.resolve(emptyResult) });
      return emptyResult;
    });
  }

  const EXTERNAL_DUBBERS_BUDGET_MS = 6500;
  const PROVIDER_COOLDOWN_MS = 60_000;
  const providerCooldownUntil = new Map();

  function isProviderCoolingDown(name) {
    return (providerCooldownUntil.get(name) ?? 0) > Date.now();
  }

  function tripProviderCooldown(name, err) {
    const msg = String(err?.name ?? err?.message ?? '');
    if (/TimeoutError|AbortError|fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|HTTP 5\d\d/i.test(msg)) {
      providerCooldownUntil.set(name, Date.now() + PROVIDER_COOLDOWN_MS);
    }
  }

  function withCooldown(name, load, fallback) {
    if (isProviderCoolingDown(name)) return Promise.resolve(fallback);
    return Promise.resolve().then(load).catch((err) => {
      tripProviderCooldown(name, err);
      return fallback;
    });
  }

  function dreamcastEpisodes(detail, releaseId) {
    if (!detail || !isSourceEnabled('dreamcast')) return Promise.resolve([]);
    const cacheKey = `dreamcast:episodes:${releaseId}`;
    return cached(cacheKey, () => fetchDreamCastEpisodes(detail, { fetcher: fetchProvider, timeoutMs: 3500, throwOnError: true }))
      .then((rows) => {
        if (rows) return rows;
        cache.set(cacheKey, { expires: Date.now() + 10_000, result: Promise.resolve([]) });
        return [];
      });
  }

  function yummyVideos({ shikiId, title }) {
    return cached(`yummy:${shikiId}`, async () => {
      const search = await json(`https://api.yani.tv/search?limit=20&offset=0&q=${encodeURIComponent(title)}`);
      const match = search.response?.find((item) => Number(item.remote_ids?.shikimori_id) === shikiId);
      const id = Number(match?.anime_id);
      if (!Number.isSafeInteger(id) || id <= 0) return [];
      const videos = await json(`https://api.yani.tv/anime/${id}/videos`);
      return Array.isArray(videos.response) ? videos.response : [];
    });
  }

  function yummyProvider(video) {
    const index = providers.findIndex(([name]) => normalize(name) ===
      normalize(String(video.data?.player ?? '').replace(/^плеер\s+/i, '')));
    if (index < 0) return null;
    const [name, host] = providers[index];
    const url = secureUrl(video.iframe_url, host);
    return url ? { index, name, url } : null;
  }

  function maxQuality(qualities) {
    const heights = Array.isArray(qualities)
      ? qualities.map((item) => Number(item?.quality))
      : Object.keys(qualities ?? {}).filter((height) => qualities[height]).map(Number);
    return Math.max(0, ...heights.filter(Number.isFinite));
  }

  function animeGoEpisodes(detail, releaseId) {
    if (!detail || !isSourceEnabled('animego')) return Promise.resolve(null);
    const cacheKey = `animego:episodes:${releaseId}`;
    return cached(cacheKey, () => findAnimeGoForRelease(detail, { fetcher: fetchProvider, throwOnError: true }))
      .then((res) => {
        if (res) return res;
        cache.set(cacheKey, { expires: Date.now() + 10_000, result: Promise.resolve(null) });
        return null;
      });
  }

  async function providerEpisodes(provider, detail, releaseId) {
    if (!detail || !isSourceEnabled(provider.id)) return [];
    return (await cached(`${provider.id}:episodes:${releaseId}`, () =>
      provider.find(detail, { fetcher: fetchProvider, timeoutMs: 4500, throwOnError: true })))?.episodes ?? [];
  }

  function telegramEpisodes(detail, releaseId, channel) {
    if (!detail || !isSourceEnabled('telegram')) return Promise.resolve([]);
    const cacheKey = `telegram:episodes:${releaseId}:${channel || 'all'}`;
    return cached(
      cacheKey,
      () => fetchTelegramEpisodes(detail, { ...(channel ? { channel } : {}), fetcher: fetchProvider, timeoutMs: 4000, throwOnError: true }),
    ).then((rows) => {
      if (rows) return rows;
      cache.set(cacheKey, { expires: Date.now() + 10_000, result: Promise.resolve([]) });
      return [];
    });
  }

  async function getDubbers(release, releaseId, officialOnly = false) {
    const typesKey = `types:${releaseId}`;
    const officialPromise = officialOnly === 'preview'
      ? cache.get(typesKey)?.result
      : cached(typesKey, () => release.getDubbers(releaseId));
    if (officialOnly === true) return officialPromise;
    if (officialOnly === 'preview') {
      const official = await officialPromise;
      const state = pendingDiscovery.get(releaseId);
      return state ? mergeDubbers(releaseId, official, state) : official;
    }
    const externalState = {
      videos: [],
      libData: { sampled: [], all: [], isPartial: false },
      vost: [],
      band: [],
      dream: [],
      animeGo: null,
      telegram: [],
      studio: new Map(),
    };
    pendingDiscovery.set(releaseId, externalState);
    const externalPromise = (async () => {
      const detail = await releaseDetail(release, releaseId);
      await Promise.allSettled([
        withCooldown('yummy', async () => {
          const entry = await catalog(release, releaseId);
          return entry ? yummyVideos(entry) : [];
        }, []).then((val) => { externalState.videos = val ?? []; }),
        withCooldown('animelib', () => animeLibEpisodes(detail, releaseId), { sampled: [], all: [], isPartial: false })
          .then((val) => { externalState.libData = val ?? { sampled: [], all: [], isPartial: false }; }),
        withCooldown('animevost', () => studioEpisodes(detail, 'AnimeVost', detail?.shikiId), [])
          .then((val) => { externalState.vost = val ?? []; }),
        withCooldown('sameband', () => studioEpisodes(detail, 'SameBand', detail?.shikiId), [])
          .then((val) => { externalState.band = val ?? []; }),
        withCooldown('dreamcast', () => dreamcastEpisodes(detail, releaseId), [])
          .then((val) => { externalState.dream = val ?? []; }),
        withCooldown('animego', () => animeGoEpisodes(detail, releaseId), null)
          .then((val) => { externalState.animeGo = val ?? null; }),
        ...studioProviders.map(async (provider) => {
          const rows = await withCooldown(provider.id, () => providerEpisodes(provider, detail, releaseId), []);
          externalState.studio.set(provider.id, rows);
        }),
        withCooldown('telegram', () => telegramEpisodes(detail, releaseId), [])
          .then((val) => { externalState.telegram = val ?? []; }),
      ]);
      return externalState;
    })().finally(() => {
      if (pendingDiscovery.get(releaseId) === externalState) pendingDiscovery.delete(releaseId);
    });

    const official = await officialPromise;
    let timer;
    await Promise.race([
      externalPromise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), EXTERNAL_DUBBERS_BUDGET_MS);
      }),
    ]);
    clearTimeout(timer);
    return mergeDubbers(releaseId, official, externalState);
  }

  function mergeDubbers(releaseId, official, externalState) {
    const {
      videos, libData, vost, band, dream, animeGo, telegram, studio,
    } = externalState;
    const types = official?.types ?? [];
    const known = new Set(types.map(dubberKey));
    const external = new Map();
    const catalogQualities = new Map();
    const recordQuality = (key, height) => {
      if (key && height > (catalogQualities.get(key) ?? 0)) catalogQualities.set(key, height);
    };
    for (const [name, rows] of [['AnimeVost', vost], ['Studio Band', band]]) {
      const key = translationKey(name);
      for (const row of rows ?? []) recordQuality(key, maxQuality(row.qualities));
      const positions = new Set((rows ?? []).filter((row) => Object.values(row.qualities).some(Boolean)).map((row) => row.position));
      if (!known.has(key) && positions.size) external.set(key, { name, positions });
    }
    if (dream?.length) {
      const key = translationKey(DREAMCAST_NAME);
      const positions = new Set(dream.map((row) => row.position));
      if (!known.has(key) && positions.size) external.set(key, { name: DREAMCAST_NAME, positions });
    }
    for (const { id, name: providerName } of studioProviders) {
      const rows = studio.get(id);
      if (!rows?.length) continue;
      const key = translationKey(providerName);
      for (const ep of rows) recordQuality(key, maxQuality(ep.qualities));
      const positions = new Set(rows.map((ep) => ep.position));
      if (!known.has(key) && positions.size) external.set(key, { name: providerName, positions });
    }
    for (const ep of telegram ?? []) {
      const name = ep.studioName || ep.channel;
      const key = translationKey(name);
      if (!key) continue;
      recordQuality(key, maxQuality(ep.qualities));
      if (known.has(key)) continue;
      if (!external.has(key)) external.set(key, { name, positions: new Set() });
      external.get(key).positions.add(ep.position);
    }
    for (const video of videos ?? []) {
      const name = translationName(video.data?.dubbing);
      const key = translationKey(name);
      if (!key || known.has(key) || !yummyProvider(video) || video.number == null || video.number === ''
        || !Number.isSafeInteger(Number(video.number)) || Number(video.number) < 0) continue;
      if (!external.has(key)) external.set(key, { name, positions: new Set() });
      external.get(key).positions.add(Number(video.number));
    }
    for (const ep of libData.sampled ?? []) {
      for (const player of ep.players) {
        const { name, key } = animeLibTeamInfo(player);
        recordQuality(key, maxQuality(player.video?.quality));
        if (!key || known.has(key)) continue;
        if (!external.has(key)) external.set(key, { name, positions: new Set() });
        external.get(key).positions.add(ep.position);
      }
    }
    for (const tr of animeGo?.translations ?? []) {
      const name = translationName(tr.name);
      const isSub = /субтитр|subtitles?/i.test(tr.name);
      const key = translationKey(name, isSub);
      if (!key || known.has(key) || !tr.episodes?.length) continue;
      if (!external.has(key)) external.set(key, { name, positions: new Set() });
      for (const ep of tr.episodes) external.get(key).positions.add(ep.position);
    }
    const used = new Set(types.map((type) => Number(type.id)));
    const additions = [...external].sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => {
      let id = externalDubberId(key);
      while (used.has(id)) id++;
      used.add(id);
      return { id, name: item.name, is_sub: key.startsWith('sub:'), is_external: true, episode_count: item.positions.size, max_quality: catalogQualities.get(key) };
    });
    if (additions.length) {
      if (externalTypes.size >= 24) externalTypes.delete(externalTypes.keys().next().value);
      externalTypes.set(releaseId, { expires: Date.now() + CACHE_MS, types: additions });
    }
    if (!additions.length && !catalogQualities.size) return official;
    const enriched = types.map((item) => {
      const height = catalogQualities.get(translationKey(item.name, item.is_sub === true || item.isSub === true || item.type === 1));
      return height ? { ...item, max_quality: Math.max(Number(item.max_quality) || 0, height) } : item;
    });
    const failed = !Array.isArray(official?.types) || !!official.code;
    return { ...official, ...(failed ? { official_failed: true } : {}), code: 0, types: [...enriched, ...additions] };
  }

  async function getSources(release, releaseId, dubberId, target = null) {
    const cacheKey = `sources:${releaseId}:${dubberId}` + (target == null ? '' : `:${target}`);
    return cached(cacheKey, async () => {
      const known = externalTypes.get(releaseId);
      const knownType = known?.expires > Date.now() && known.types.find((item) => item.id === dubberId);
      const external = dubberId >= 1_000_000_000;
      const catalogTask = target == null || target <= 2 || target === 5 || target === 6
        ? catalog(release, releaseId) : null;
      const [detail, types] = await Promise.all([
        releaseDetail(release, releaseId),
        knownType ? null : external
          ? (target == null ? getDubbers(release, releaseId) : null)
          : cached(`types:${releaseId}`, () => release.getDubbers(releaseId)),
      ]);
      const type = knownType || types?.types?.find((item) => Number(item.id) === dubberId);
      const dub = dubberKey(type);
      if (!detail || (!dub && (!external || target == null))) return [];
      // A joining viewer has no discovery cache. Match the same stable translation
      // ID directly against the requested provider, even if discovery timed out.
      const matches = (key) => dub ? key === dub : !!key && externalDubberId(key) === dubberId;
      const tgMatch = type ? resolveTelegramChannel(type.name)
        : Object.values(TELEGRAM_STUDIO_CHANNELS).find((row) => matches(translationKey(row.studioName)));
      const studioProvider = studioProviders.find(({ name }) => matches(translationKey(name)));
      const groups = new Map();
      function add(index, name, number, url, iframe, extra = {}) {
        const position = Number(number);
        if (!url || number == null || number === '' || !Number.isSafeInteger(position) || position < 0) return;
        const id = index < DREAMCAST_INDEX
          ? SOURCE_BASE + dubberId * SOURCE_STRIDE + index
          : EXTRA_SOURCE_BASE + dubberId * EXTRA_SOURCE_STRIDE + index;
        const group = groups.get(id) ?? { id, name, order: index, episodes: new Map() };
        const previous = group.episodes.get(position);
        if (previous && previous.provider === extra.provider && previous.qualities && extra.qualities
          && !Array.isArray(previous.qualities) && !Array.isArray(extra.qualities)) {
          previous.qualities = { ...extra.qualities, ...previous.qualities };
          previous.skips = normalizeSkipMarks(previous.skips, extra.skips);
        }
        if (!previous) {
          group.episodes.set(position, { position, name: `Серия ${position}`, url, iframe, ...extra });
        }
        groups.set(id, group);
      }
      const studio = [['AnimeVost', 'AnimeVost', 5], ['Studio Band', 'SameBand', 6]]
        .find(([name]) => matches(translationKey(name)));
      const key = `${releaseId}:${dubberId}`;
      if (target == null) pendingSources.set(key, groups);
      const effectiveShikiId = detail.shikiId || 0;
      const tasks = [];
      if (target == null || target === studio?.[2]) tasks.push(collectStudioList());
      if (target == null || target <= 2) tasks.push(collectVideos());
      if (target == null || target === ANIME_LIB_INDEX) tasks.push(collectLibData());
      if (target == null || target === DREAMCAST_INDEX) tasks.push(collectDream());
      if (target == null || target === studioProvider?.index) tasks.push(collectStudioRows());
      if (target == null || target === TELEGRAM_INDEX) tasks.push(collectTelegram());
      if (target == null || target === ANIMEGO_INDEX) tasks.push(collectAnimeGo());
      try {
        const [entry] = await Promise.all([catalogTask, Promise.allSettled(tasks)]);
        if (entry?.shikiId && !effectiveShikiId) {
          for (const group of groups.values()) {
            for (const episode of group.episodes.values()) episode.shikiId = entry.shikiId;
          }
        }
      } finally {
        if (pendingSources.get(key) === groups) pendingSources.delete(key);
      }
      return [...groups.values()].sort((a, b) => a.order - b.order);

      async function collectStudioList() {
        if (studio) {
          const catalogId = detail.shikiId || (await catalogTask)?.shikiId;
          const studioList = await studioEpisodes(detail, studio[1], catalogId);
          const [, name, index] = studio;
          for (const row of studioList ?? []) {
            const url = Object.values(row.qualities).find(Boolean);
            add(index, name, row.position, url, false, { provider: 'studio', studio: name, qualities: row.qualities, skips: row.skips, shikiId: effectiveShikiId });
          }
        }
      }
      async function collectVideos() {
        const entry = await catalogTask;
        if (!entry) return;
        const videos = await withCooldown('yummy', () => yummyVideos(entry), []);
        for (const video of videos ?? []) {
          if (!matches(translationKey(video.data?.dubbing))) continue;
          const provider = yummyProvider(video);
          if (!provider) continue;
          add(provider.index, `${provider.name} (YummyAnime)`, video.number, provider.url, true, {
            skips: normalizeSkipMarks(episodeMarks(video), episodeMarks(video.data)),
            shikiId: effectiveShikiId,
          });
        }
      }
      async function collectLibData() {
        const libData = await withCooldown('animelib', () => animeLibEpisodes(detail, releaseId), { sampled: [], all: [] });
        const matchedTeam = (libData.sampled ?? []).flatMap((ep) => ep.players)
          .find((player) => matches(animeLibTeamInfo(player).key));
        const teamKey = matchedTeam ? animeLibTeamInfo(matchedTeam).key : dub;
        if (matchedTeam || (target === ANIME_LIB_INDEX && teamKey)) {
          for (const ep of libData.all ?? []) {
            if (Array.isArray(ep.players)) {
              const matched = ep.players.find((player) => animeLibTeamInfo(player).key === teamKey);
              if (!matched) continue;
              const epUrl = `${animeLibApiOrigin}/api/episodes/${ep.epId}${matched.team?.id ? `?team_id=${matched.team.id}` : ''}`;
              add(ANIME_LIB_INDEX, ANIME_LIB_NAME, ep.position, epUrl, false, {
                provider: 'animelib',
                epId: ep.epId,
                dub: teamKey,
                qualities: matched.video?.quality ?? [],
                skips: normalizeSkipMarks(episodeMarks(matched), episodeMarks(matched.video), episodeMarks(ep)),
                shikiId: effectiveShikiId,
              });
            } else if (libData.isPartial || target === ANIME_LIB_INDEX) {
              const epUrl = `${animeLibApiOrigin}/api/episodes/${ep.epId}`;
              add(ANIME_LIB_INDEX, ANIME_LIB_NAME, ep.position, epUrl, false, {
                provider: 'animelib',
                epId: ep.epId,
                dub: teamKey,
                lazy: true,
                qualities: null,
                timecodes: null,
                shikiId: effectiveShikiId,
              });
            }
          }
        }
      }
      async function collectDream() {
        if (matches(translationKey(DREAMCAST_NAME))) {
          const dream = await withCooldown('dreamcast', () => dreamcastEpisodes(detail, releaseId), []);
          for (const row of dream ?? []) {
            add(DREAMCAST_INDEX, DREAMCAST_NAME, row.position, row.url, false, {
              provider: 'dreamcast', skips: episodeMarks(row),
              shikiId: effectiveShikiId,
            });
          }
        }
      }
      async function collectStudioRows() {
        if (studioProvider) {
          const studioRows = await withCooldown(studioProvider.id, () => providerEpisodes(studioProvider, detail, releaseId), []);
          for (const ep of studioRows) {
            add(studioProvider.index, studioProvider.name, ep.position, ep.embedUrl, Boolean(ep.iframe), {
              provider: studioProvider.id, skips: episodeMarks(ep),
              qualities: ep.qualities,
              downloadHeaders: ep.downloadHeaders,
              playerType: ep.playerType,
              shikiId: effectiveShikiId,
            });
          }
        }
      }
      async function collectTelegram() {
        if (tgMatch) {
          const telegram = await withCooldown('telegram', () => telegramEpisodes(detail, releaseId, tgMatch.channel), []);
          for (const ep of telegram ?? []) {
            add(TELEGRAM_INDEX, `${TELEGRAM_NAME} (${tgMatch.studioName || tgMatch.channel})`, ep.position, ep.embedUrl, Boolean(ep.iframe), {
              provider: 'telegram', skips: episodeMarks(ep),
              channel: ep.channel || tgMatch.channel,
              ...(ep.qualities ? { qualities: ep.qualities } : {}),
              shikiId: effectiveShikiId,
            });
          }
        }
      }
      async function collectAnimeGo() {
        const animeGo = isSourceEnabled('animego') ? await withCooldown('animego', () => animeGoEpisodes(detail, releaseId), null) : null;
        for (const tr of animeGo?.translations ?? []) {
          const trKey = translationKey(tr.name, /субтитр|subtitles?/i.test(tr.name));
          if (!matches(trKey)) continue;
          for (const ep of tr.episodes ?? []) {
            add(ANIMEGO_INDEX, ANIMEGO_NAME, ep.position, ep.embedUrl, false, {
              provider: 'animego', skips: episodeMarks(ep),
              shikiId: effectiveShikiId,
            });
          }
        }
      }
    }).then((sources) => sources ?? []);
  }

  async function getSource(release, releaseId, sourceId) {
    const dubberId = sourceId < EXTRA_SOURCE_BASE
      ? Math.floor((sourceId - SOURCE_BASE) / SOURCE_STRIDE)
      : Math.floor((sourceId - EXTRA_SOURCE_BASE) / EXTRA_SOURCE_STRIDE);
    if (dubberId <= 0) return null;
    const ready = pendingSources.get(`${releaseId}:${dubberId}`)?.get(sourceId);
    if (ready) return ready;
    const key = `sources:${releaseId}:${dubberId}`;
    const all = cache.get(key);
    if (all?.expires > Date.now() && !pendingSources.has(`${releaseId}:${dubberId}`)) {
      const hit = (await all.result)?.find((item) => item.id === sourceId);
      if (hit) return hit;
    }
    const index = sourceId < EXTRA_SOURCE_BASE
      ? (sourceId - SOURCE_BASE) % SOURCE_STRIDE
      : (sourceId - EXTRA_SOURCE_BASE) % EXTRA_SOURCE_STRIDE;
    const sources = await getSources(release, releaseId, dubberId, index);
    const source = sources.find((item) => item.id === sourceId);
    if (!source) cache.delete(`${key}:${index}`);
    return source ?? null;
  }

  async function resolveCvh(url) {
    const { origin, searchParams: params } = new URL(url);
    const id = params.get('anime_id');
    const position = params.get('episode');
    const dub = params.get('dubbing_code')?.replace(/\+/g, ' ').trim();
    const season = params.get('season');
    if (!id || !position || !dub) return null;
    const api = 'https://plapi.cdnvideohub.com/api/v1/player/sv';
    const cvhHeaders = {
      'User-Agent': BROWSER_UA,
      Origin: origin,
      Referer: `${origin}/`,
    };
    const playlist = await cached(`cvh:${id}`, () =>
      json(`${api}/playlist?pub=1&aggr=mali&id=${encodeURIComponent(id)}`, cvhHeaders));
    const matchingEpisode = (Array.isArray(playlist?.items) ? playlist.items : []).filter((entry) =>
      Number(entry.episode) === Number(position) &&
      (!season || entry.season == null || Number(entry.season) === Number(season)));
    const exact = matchingEpisode.find((entry) => entry.voiceStudio === dub && entry.vkId);
    const dubKey = translationKey(dub);
    const aliases = matchingEpisode.filter((entry) => entry.vkId && translationKey(entry.voiceStudio) === dubKey);
    const item = exact ?? (dubKey && aliases.length === 1 ? aliases[0] : null);
    if (!item?.vkId) return null;
    const video = await json(`${api}/video/${encodeURIComponent(item.vkId)}`, cvhHeaders);
    let adaptiveUrl;
    const qualityMap = {};
    async function probe(candidate, format) {
      const url = secureUrl(candidate);
      if (!url || !/(^|\.)okcdn\.ru$/.test(new URL(url).hostname)) return null;
      try {
        const response = await fetchMedia(url, {
          headers: format === 'mp4' ? { Range: 'bytes=0-1023' } : undefined,
          redirect: 'error',
          signal: AbortSignal.timeout(2500),
        });
        if (format !== 'mp4' && response.ok) {
          const body = (await response.text()).trimStart();
          if (format === 'hls' && body.startsWith('#EXTM3U')) {
            adaptiveUrl ??= url;
            const heights = new Set([...body.matchAll(/RESOLUTION=\d+x(\d+)/gi)].map((match) => match[1]));
            if (heights.size > 1) return url;
          }
          if (format === 'dash' && /<MPD[\s>]/.test(body)) {
            const dashUrl = url + '#dash.mpd';
            adaptiveUrl ??= dashUrl;
            const heights = new Set([...body.matchAll(/<Representation\b[^>]*\bheight=["'](\d+)/gi)].map((match) => match[1]));
            if (heights.size > 1) return dashUrl;
          }
        } else {
          void response.body?.cancel().catch(() => {});
          if (response.ok && /^video\//i.test(response.headers.get('content-type') ?? '')) {
            return prepareStream(url);
          }
        }
      } catch {
        // Continue with the other formats when a signed link fails.
      }
      return null;
    }
    const adaptive = await probe(video.sources?.hlsUrl, 'hls') ?? await probe(video.sources?.dashUrl, 'dash');
    if (adaptive) return { url: adaptive };
    const formats = {
      mpeg4kUrl: 2160, mpegQhdUrl: 1440, mpegFullHdUrl: 1080, mpegHighUrl: 720,
      mpegMediumUrl: 480, mpegLowUrl: 360, mpegLowestUrl: 240, mpegTinyUrl: 144,
    };
    const entries = Object.entries(formats).filter(([key]) => video.sources?.[key]);
    for (let offset = 0; offset < entries.length; offset += 4) {
      await Promise.all(entries.slice(offset, offset + 4).map(async ([key, height]) => {
        const stream = await probe(video.sources[key], 'mp4');
        if (stream) qualityMap[height] = stream;
      }));
    }
    const currentQuality = Object.keys(qualityMap).at(-1);
    if (currentQuality && (!adaptiveUrl || Object.keys(qualityMap).length > 1)) {
      return { url: qualityMap[currentQuality], qualityMap, currentQuality };
    }
    return adaptiveUrl ? { url: adaptiveUrl } : null;
  }

  function attachNativeSkip(resolved, nativeSkip = null) {
    if (!resolved) return null;
    const skip = normalizeSkipMarks(episodeMarks(resolved), nativeSkip);
    return skip ? { ...resolved, skip } : resolved;
  }

  function formatResolvedEpisode(episode, resolved) {
    if (!resolved?.directUrl) return null;
    const playable = prepareStream(resolved.directUrl);
    if (!playable) return null;
    const qualityMap = {};
    for (const [height, qUrl] of Object.entries(resolved.qualityMap ?? {})) {
      const stream = qUrl && prepareStream(qUrl);
      if (stream) qualityMap[height] = stream;
    }
    const currentQuality = (resolved.quality && qualityMap[resolved.quality]
      ? resolved.quality
      : Object.keys(qualityMap).at(-1)) || resolved.quality || undefined;
    return attachNativeSkip({
      position: episode.position,
      name: episode.name,
      url: playable,
      iframe: false,
      ...(currentQuality ? { currentQuality } : {}),
      ...(Object.keys(qualityMap).length ? { qualityMap } : {}),
      downloadHeaders: resolved.downloadHeaders,
    }, normalizeSkipMarks(episodeMarks(resolved), episode.skips));
  }

  async function resolveDirectProviderEpisode(episode, cacheKey, load) {
    try {
      const resolved = await cached(cacheKey, load, 20_000);
      return formatResolvedEpisode(episode, resolved);
    } catch {
      return null;
    }
  }

  async function resolveEpisode(episode) {
    if (!episode) return null;
    if (episode.provider === 'studio') {
      const qualities = { ...episode.qualities };
      if (episode.studio === 'AnimeVost' && qualities[480] && qualities[720]) {
        const hd = await cached(`vost-hd:${qualities[720]}`, async () => {
          const response = await fetchMedia(qualities[720], {
            headers: { Range: 'bytes=0-31' }, signal: AbortSignal.timeout(2500),
          });
          void response.body?.cancel().catch(() => {});
          return response.ok && /^video\/|^application\/octet-stream/i.test(response.headers.get('content-type') ?? '');
        }, 20_000);
        if (!hd) delete qualities[720];
      }
      const qualityMap = Object.fromEntries(Object.entries(qualities).flatMap(([height, url]) => {
        const stream = url && prepareStream(url);
        return stream ? [[height, stream]] : [];
      }));
      const currentQuality = Object.keys(qualityMap).at(-1);
      return currentQuality
        ? {
            ...episode,
            qualities,
            url: qualityMap[currentQuality],
            qualityMap,
            currentQuality,
            ...(episode.studio === 'SameBand' ? { downloadHeaders: getSourceHeaders('sameband') } : {}),
          }
        : null;
    }
    if (episode.iframe) {
      try {
        const embed = new URL(episode.url);
        let url;
        if (embed.hostname === cvhHost) {
          const resolved = await cached(`cvh-stream:${embed.href}`, () => resolveCvh(embed.href), 20_000);
          const playable = resolved?.qualityMap ? resolved.url : resolved?.url && prepareStream(resolved.url);
          return playable
            ? attachNativeSkip({ ...episode, ...resolved, url: playable, iframe: false }, episode.skips)
            : null;
        }
        if (embed.hostname === 'alloha.yani.tv' && resolveAlloha) {
          url = await cached(`alloha:${embed.href}`, () => resolveAlloha(embed.href), 20_000);
        }
        if (embed.hostname === 'player.aksor.tv') {
          const id = /^\/video\/([a-f0-9]+)\/?$/i.exec(embed.pathname)?.[1];
          if (!id) return null;
          const data = await json(`https://player.aksor.tv/api/video/${id}`);
          const qualityMap = {};
          for (const [key, height] of Object.entries({ q4k: 2160, q2k: 1440, q1080: 1080, q720: 720, q480: 480, q360: 360 })) {
            const candidate = secureUrl(data.qualities?.[key]);
            if (!candidate || !/(^|\.)tut-video\.net$/.test(new URL(candidate).hostname)) continue;
            const stream = prepareStream(candidate);
            if (stream) qualityMap[height] = stream;
          }
          const currentQuality = Object.keys(qualityMap).at(-1);
          return currentQuality
            ? attachNativeSkip({ ...episode, url: qualityMap[currentQuality], iframe: false, qualityMap, currentQuality }, episode.skips)
            : null;
        }
        const playable = url && prepareStream(url);
        return playable ? attachNativeSkip({ ...episode, url: playable, iframe: false }, episode.skips) : null;
      } catch {
        return null;
      }
    }
    if (episode.provider === 'animelib') {
      try {
        let rawQualities = Array.isArray(episode.qualities) ? episode.qualities : null;
        let marks = episodeMarks(episode);
        if ((!rawQualities || rawQualities.length === 0) && episode.epId) {
          const full = await cached(`animelib:ep:${episode.epId}`, () =>
            animeLibJson(`/api/episodes/${episode.epId}`, {}, { useToken: true, anonymousFallback: true })
              .then((res) => res?.data ?? null));
          const players = Array.isArray(full?.players) ? full.players : [];
          const matched = players.find((player) =>
            Array.isArray(player?.video?.quality) &&
            player.video.quality.length > 0 &&
            (!episode.dub || animeLibTeamInfo(player).key === episode.dub));
          rawQualities = matched?.video?.quality ?? [];
          marks = normalizeSkipMarks(episodeMarks(matched), episodeMarks(matched?.video), episodeMarks(full), marks);
        }
        const entries = await Promise.all((rawQualities ?? []).map(async (item) => {
          const height = Number(String(item?.quality).replace(/p$/i, ''));
          const candidate = buildAnimeLibVideoUrl(item?.href);
          if (!Number.isInteger(height) || height <= 0 || !candidate) return null;
          const stream = resolveAnimeLibStream
            ? await cached(`animelib:stream:${candidate}`, async () => {
                const url = await resolveAnimeLibStream(candidate);
                if (!url) throw new Error('AnimeLib stream unavailable');
                return url;
              }, 30_000)
            : prepareStream(candidate);
          return stream ? [height, stream] : null;
        }));
        const qualityMap = Object.fromEntries(entries.filter(Boolean));
        const currentQuality = Object.keys(qualityMap).at(-1);
        if (!currentQuality) return null;
        return attachNativeSkip({
          position: episode.position,
          name: episode.name,
          url: qualityMap[currentQuality],
          iframe: false,
          availabilityVerified: Boolean(resolveAnimeLibStream),
          qualityMap,
          currentQuality,
        }, marks);
      } catch {
        return null;
      }
    }
    if (episode.provider === 'dreamcast') {
      const stream = prepareStream(episode.url);
      return stream
        ? {
            position: episode.position,
            name: episode.name,
            url: stream,
            iframe: false,
            downloadHeaders: getSourceHeaders('dreamcast'),
          }
        : null;
    }
    if (episode.provider === 'animego') {
      return resolveDirectProviderEpisode(
        episode,
        `aniboom:stream:${episode.url}`,
        () => resolveAniboomStream(episode.url, { fetcher: fetchProvider }),
      );
    }
    const resolveProvider = directProviderResolvers.get(episode.provider);
    if (!resolveProvider) return null;
    if (episode.provider === 'anidub' && episode.playerType && episode.playerType !== 'anidub') {
      const headerSource = episode.playerType === 'kodik' ? 'kodik' : 'anidub';
      return {
        position: episode.position,
        name: episode.name,
        url: episode.url,
        iframe: true,
        playerType: episode.playerType,
        downloadHeaders: getSourceHeaders(headerSource),
      };
    }
    const bestKey = Object.keys(episode.qualities ?? {}).sort((a, b) => Number(b) - Number(a))[0];
    const directUrl = episode.qualities?.[bestKey];
    if (directUrl) {
      return formatResolvedEpisode(episode, {
        directUrl,
        quality: bestKey,
        qualityMap: episode.qualities,
        downloadHeaders: episode.downloadHeaders ?? getSourceHeaders(episode.provider),
      });
    }
    return resolveDirectProviderEpisode(
      episode,
      `${episode.provider}:stream:${episode.position}:${episode.url}`,
      () => resolveProvider(episode.url, { fetcher: fetchProvider, episodePosition: episode.position }),
    );
  }

  return {
    getDubbers,
    async getDubberSources(release, releaseId, dubberId, officialOnly = false) {
      const baselineKey = `officialSources:${releaseId}:${dubberId}`;
      const baselineRequest = officialOnly === 'preview'
        ? cache.get(baselineKey)?.result ?? { sources: [] }
        : dubberId >= 1_000_000_000
          ? Promise.resolve({ sources: [] })
          : cached(baselineKey, () => release.getDubberSources(releaseId, dubberId), 60_000, true);
      if (officialOnly === true) return baselineRequest;
      const [official, custom] = await Promise.allSettled([
        baselineRequest,
        officialOnly === 'preview'
          ? [...(pendingSources.get(`${releaseId}:${dubberId}`)?.values() ?? [])]
          : getSources(release, releaseId, dubberId),
      ]);
      const extra = custom.status === 'fulfilled' ? custom.value : [];
      if (!extra.length) {
        if (official.status === 'rejected') throw official.reason;
        return official.value;
      }
      // When only a studio replied, collectors must not treat it as an official empty list.
      const baseline = official.status === 'fulfilled' && !official.value?.code && Array.isArray(official.value?.sources)
        ? official.value : { sources: [], official_failed: true };
      const existing = new Set(baseline.sources.map(({ name }) => normalize(name)));
      return {
        ...baseline,
        code: 0,
        sources: [...baseline.sources, ...extra.filter(({ name }) => !existing.has(normalize(name))).map(({ id, name, episodes }) =>
          ({
            id, name, episodes_count: episodes.size,
            max_quality: Math.max(0, ...Array.from(episodes.values(), (episode) => maxQuality(episode.qualities))) || undefined,
          }))],
      };
    },

    async getEpisodes(release, releaseId, dubberId, sourceId, sort = 1) {
      if (sourceId < SOURCE_BASE) return release.getEpisodes(releaseId, dubberId, sourceId, sort);
      const source = await getSource(release, releaseId, sourceId);
      const episodes = [...(source?.episodes.values() ?? [])].sort((a, b) =>
        sort === 2 ? b.position - a.position : a.position - b.position);
      return {
        code: 0,
        episodes: episodes.map(({ position, name, qualities }) => ({
          position, name, url: '', iframe: false, max_quality: maxQuality(qualities) || undefined,
        })),
      };
    },

    async getEpisode(release, releaseId, sourceId, position, preferEmbed = false) {
      if (sourceId < SOURCE_BASE) return release.getEpisode(releaseId, sourceId, position);
      if (sourceId < EXTRA_SOURCE_BASE && (sourceId - SOURCE_BASE) % SOURCE_STRIDE === ANIME_LIB_INDEX) {
        if (preferEmbed) return { code: 0, episode: null };
        const dubberId = Math.floor((sourceId - SOURCE_BASE) / SOURCE_STRIDE);
        const row = await animeLibTarget(release, releaseId, dubberId, position);
        return { code: 0, episode: row ? attachNativeSkip(await resolveEpisode(row), episodeMarks(row)) : null };
      }
      const source = await getSource(release, releaseId, sourceId);
      const episode = source?.episodes.get(Number(position));
      if (preferEmbed) {
        return {
          code: 0,
          episode: supportsSourceWebPlayer(sourceId) && episode?.iframe && episode.url
            ? { position: episode.position, name: episode.name, url: episode.url, iframe: true }
            : null,
        };
      }
      return { code: 0, episode: attachNativeSkip(await resolveEpisode(episode), episodeMarks(episode)) };
    },
  };
}
