/**
 * Centralized registry of catalog providers, embed players, mirrors, headers,
 * and dynamic media CDN host mappings (browser-safe ESM, Node 24 require()-compatible).
 */

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

export const ANIME_LIB_UA =
  'LibAppC/2.0.2 (Android 13; 2201116PG; POCO veux; ru) Complete/3066669';

const ANIBOOM_CDN_HOST_PATTERNS = [
  /(?:^|\.)aniboom\.one$/i,
  /(?:^|\.)ya-[a-z0-9-]+\.site$/i,
];

const DREAMCAST_CDN_HOST_PATTERNS = [
  /(?:^|\.)dreamerscast\.com$/i,
];

const SAMEBAND_CDN_HOST_PATTERNS = [
  /(?:^|\.)sameband\.studio$/i,
];

const ANIMAUNT_CDN_HOST_PATTERNS = [
  /(?:^|\.)animaunt\.(?:org|tv)$/i,
];

const ANISTAR_CDN_HOST_PATTERNS = [
  /(?:^|\.)anistar\.(?:org|me)$/i,
  /(?:^|\.)(?:secvideo1|csst|sstrge)\.online$/i,
];

const ANIDUB_CDN_HOST_PATTERNS = [
  /(?:^|\.)anidub\.(?:pro|com)$/i,
];

const ANIMEJOY_CDN_HOST_PATTERNS = [
  /(?:^|\.)animejoy\.(?:ru|org)$/i,
];

const TELEGRAM_CDN_HOST_PATTERNS = [
  /(?:^|\.)t\.me$/i,
  /(?:^|\.)telegram\.me$/i,
  /(?:^|\.)cdn-telegram\.org$/i,
  /(?:^|\.)telesco\.pe$/i,
];

const torrServerEnvUrl = (
  typeof process !== 'undefined' && process?.env?.TORRSERVER_URL
    ? String(process.env.TORRSERVER_URL).trim()
    : ''
) || 'http://127.0.0.1:8090';
const torrServerBaseUrl = torrServerEnvUrl.replace(/\/+$/, '');
const torrServerHost = (() => {
  try {
    return new URL(torrServerBaseUrl).hostname.toLowerCase() || '127.0.0.1';
  } catch {
    return '127.0.0.1';
  }
})();
const TORRSERVER_CDN_HOST_PATTERNS = [
  /^127\.0\.0\.1$/,
  /^localhost$/i,
];

/** @type {Record<string, import('./source-domains.d.mts').SourceDomainConfig>} */
export const SOURCE_DOMAINS = Object.freeze({
  animego: {
    id: 'animego',
    name: 'AnimeGO',
    enabled: true,
    baseUrl: 'https://animego.me',
    mirrors: ['https://animego.me', 'https://animego.org'],
    hosts: ['animego.me', 'animego.org'],
    endpoints: {
      search: '/search/anime',
      player: '/player/{id}',
      episodes: '/player/{id}/episodes',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://animego.me/',
      Origin: 'https://animego.me',
    },
    ajaxHeaders: {
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json',
    },
  },
  aniboom: {
    id: 'aniboom',
    name: 'AniBoom',
    enabled: true,
    baseUrl: 'https://aniboom.one',
    mirrors: ['https://aniboom.one'],
    hosts: ['aniboom.one', 'ya-low1.site', 'ya-ligh123.site'],
    endpoints: {
      embed: '/embed/{id}',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://aniboom.one/',
      Origin: 'https://aniboom.one',
    },
  },
  sovetromantica: {
    id: 'sovetromantica',
    name: 'SovetRomantica',
    enabled: false,
    reason: 'Subdomains service/api ENOTFOUND; main domain unreachable without challenge',
    baseUrl: 'https://sovetromantica.com',
    apiBase: 'https://api.sovetromantica.com',
    mirrors: ['https://sovetromantica.com', 'https://service.sovetromantica.com'],
    hosts: ['sovetromantica.com', 'service.sovetromantica.com', 'api.sovetromantica.com'],
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://sovetromantica.com/',
      Origin: 'https://sovetromantica.com',
    },
  },
  dreamcast: {
    id: 'dreamcast',
    name: 'DreamCast',
    enabled: true,
    baseUrl: 'https://dreamerscast.com',
    mirrors: ['https://dreamerscast.com', 'https://play.dreamerscast.com'],
    playerHosts: ['dreamerscast.com', 'play.dreamerscast.com'],
    hosts: ['dreamerscast.com', 'play.dreamerscast.com'],
    endpoints: {
      search: '/',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://dreamerscast.com/',
      Origin: 'https://dreamerscast.com',
    },
  },
  sameband: {
    id: 'sameband',
    name: 'Studio Band',
    enabled: true,
    baseUrl: 'https://sameband.studio',
    mirrors: ['https://sameband.studio', 'https://sb.sameband.studio'],
    playerHosts: ['sameband.studio', 'sb.sameband.studio'],
    hosts: ['sameband.studio', 'sb.sameband.studio'],
    endpoints: {
      search: '/index.php?do=search',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://sameband.studio/',
      Origin: 'https://sameband.studio',
    },
  },
  animelib: {
    id: 'animelib',
    name: 'AnimeLib',
    enabled: true,
    baseUrl: 'https://animelib.org',
    apiBase: 'https://api.cdnlibs.org',
    mirrors: ['https://api.cdnlibs.org', 'https://api.imglib.info'],
    hosts: ['animelib.org', 'cdnlibs.org', 'imglib.info'],
    headers: {
      'User-Agent': ANIME_LIB_UA,
      Origin: 'animelib.org',
      Referer: 'animelib.org',
    },
  },
  animevost: {
    id: 'animevost',
    name: 'AnimeVost',
    enabled: true,
    baseUrl: 'https://animevost.org',
    apiBase: 'https://api.animetop.info',
    mirrors: ['https://animevost.org', 'https://vost.pw'],
    hosts: ['animevost.org', 'video.animetop.info', 'vost.pw'],
    headers: {
      Referer: 'https://animevost.org/',
      Origin: 'https://animevost.org',
    },
  },
  yummy: {
    id: 'yummy',
    name: 'YummyAnime',
    enabled: true,
    baseUrl: 'https://ru.yummyani.me',
    apiBase: 'https://api.yani.tv',
    mirrors: ['https://ru.yummyani.me', 'https://old.yummyani.me'],
    hosts: ['ru.yummyani.me', 'old.yummyani.me', 'api.yani.tv', 'yani.tv', 'alloha.yani.tv', 'player.aksor.tv'],
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://yani.tv/',
    },
  },
  kodik: {
    id: 'kodik',
    name: 'Kodik',
    enabled: true,
    baseUrl: 'https://kodikplayer.com',
    mirrors: ['https://kodikplayer.com', 'https://kodik.info', 'https://aniqit.com'],
    hosts: [
      'kodikplayer.com', 'kodik.info', 'aniqit.com', 'anixis.com', 'aniqart.com',
      'kodik-cdn.com', 'kodik-storage.com', 'solodcdn.com', 'zerocdn.com', 'animedia.tv',
    ],
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://kodikplayer.com/',
    },
  },
  cvh: {
    id: 'cvh',
    name: 'CVH',
    enabled: true,
    baseUrl: 'https://player.cdnvideohub.com',
    apiBase: 'https://plapi.cdnvideohub.com/api/v1/player/sv',
    mirrors: ['https://player.cdnvideohub.com'],
    hosts: ['player.cdnvideohub.com', 'plapi.cdnvideohub.com', 'okcdn.ru'],
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://player.cdnvideohub.com/',
      Origin: 'https://player.cdnvideohub.com',
    },
  },
  aksor: {
    id: 'aksor',
    name: 'Aksor',
    enabled: true,
    baseUrl: 'https://player.aksor.tv',
    mirrors: ['https://player.aksor.tv'],
    hosts: ['player.aksor.tv', 'tut-video.net'],
    headers: {
      Referer: 'https://player.aksor.tv/',
      Origin: 'https://player.aksor.tv',
    },
  },
  alloha: {
    id: 'alloha',
    name: 'Alloha',
    enabled: true,
    baseUrl: 'https://alloha.yani.tv',
    mirrors: ['https://alloha.yani.tv'],
    hosts: ['alloha.yani.tv'],
    headers: {
      Referer: 'https://alloha.yani.tv/',
      Origin: 'https://alloha.yani.tv',
    },
  },
  studiomir: {
    id: 'studiomir',
    name: 'Studio MIR',
    enabled: true,
    baseUrl: 'https://api.studiomir.club',
    mirrors: ['https://api.studiomir.club', 'https://alt.studiomir.club'],
    hosts: ['studiomir.club', 'api.studiomir.club', 'alt.studiomir.club'],
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://api.studiomir.club/',
    },
  },
  animejoy: {
    id: 'animejoy',
    name: 'AnimeJoy',
    enabled: true,
    baseUrl: 'https://animejoy.ru',
    mirrors: ['https://animejoy.ru', 'https://animejoy.org'],
    playerHosts: ['animejoy.ru', 'cdn.animejoy.ru', 'video.animejoy.ru'],
    hosts: ['animejoy.ru', 'animejoy.org', 'cdn.animejoy.ru', 'video.animejoy.ru'],
    endpoints: {
      search: '/index.php?do=search',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://animejoy.ru/',
      Origin: 'https://animejoy.ru',
    },
  },
  animaunt: {
    id: 'animaunt',
    name: 'AniMaunt',
    enabled: true,
    baseUrl: 'https://animaunt.org',
    mirrors: ['https://animaunt.org', 'https://animaunt.tv'],
    playerHosts: ['animaunt.org', 'animaunt.tv', 'player.animaunt.org', 'player.animaunt.tv'],
    hosts: ['animaunt.org', 'animaunt.tv', 'player.animaunt.org', 'player.animaunt.tv', 'cdn.animaunt.org', 'cdn.animaunt.tv'],
    endpoints: {
      search: '/index.php?do=search',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://animaunt.org/',
      Origin: 'https://animaunt.org',
    },
  },
  anistar: {
    id: 'anistar',
    name: 'AniStar',
    enabled: true,
    baseUrl: 'https://anistar.org',
    mirrors: ['https://anistar.org', 'https://v2.anistar.org', 'https://anistar.me'],
    playerHosts: ['secvideo1.online', 'csst.online', 'sstrge.online', 'anistar.org'],
    hosts: ['anistar.org', 'anistar.me', 'secvideo1.online', 'csst.online', 'sstrge.online'],
    endpoints: {
      search: '/index.php?do=search',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://anistar.org/',
      Origin: 'https://anistar.org',
    },
  },
  anidub: {
    id: 'anidub',
    name: 'AniDUB',
    enabled: true,
    baseUrl: 'https://anidub.pro',
    mirrors: ['https://anidub.pro', 'https://online.anidub.com'],
    playerHosts: ['anidub.pro', 'online.anidub.com', 'player.anidub.pro', 'cdn.anidub.pro'],
    hosts: ['anidub.pro', 'online.anidub.com', 'player.anidub.pro', 'cdn.anidub.pro', 'tr.anidub.com'],
    endpoints: {
      search: '/index.php?do=search',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://anidub.pro/',
      Origin: 'https://anidub.pro',
    },
  },
  shiza: {
    id: 'shiza',
    name: 'SHIZA Project',
    enabled: true,
    baseUrl: 'https://shiza-project.com',
    mirrors: ['https://shiza-project.com'],
    playerHosts: ['player.shiza-project.com', 'shiza-project.com'],
    hosts: ['shiza-project.com', 'player.shiza-project.com'],
    endpoints: {
      search: '/releases/search',
      releases: '/releases',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://shiza-project.com/',
      Origin: 'https://shiza-project.com',
    },
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    enabled: true,
    baseUrl: 'https://t.me',
    mirrors: ['https://t.me', 'https://telegram.me'],
    playerHosts: ['t.me', 'telegram.me', 'cdn-telegram.org', 'telesco.pe'],
    hosts: ['t.me', 'telegram.me', 'cdn-telegram.org', 'telesco.pe'],
    endpoints: { publicChannel: '/s/{channel}' },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://t.me/',
      Origin: 'https://t.me',
    },
  },
  torrserver: {
    id: 'torrserver',
    name: 'TorrServer',
    enabled: true,
    baseUrl: torrServerBaseUrl,
    mirrors: [torrServerBaseUrl],
    playerHosts: [...new Set([torrServerHost, '127.0.0.1', 'localhost'])],
    hosts: [...new Set([torrServerHost, '127.0.0.1', 'localhost'])],
    endpoints: {
      echo: '/echo',
      upload: '/torrent/upload',
      torrents: '/torrents',
      stream: '/stream',
      play: '/play',
    },
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: `${torrServerBaseUrl}/`,
      Origin: torrServerBaseUrl,
    },
  },
});

/** @type {Map<string, { origin: string; headers: Record<string, string> }>} */
const dynamicMediaHosts = new Map();
const MAX_DYNAMIC_HOSTS = 200;

export function normalizeHost(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let candidate = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) || candidate.startsWith('//')) {
    try {
      const normalized = candidate.startsWith('//') ? `https:${candidate}` : candidate;
      candidate = new URL(normalized).hostname;
    } catch {
      return '';
    }
  } else {
    candidate = candidate.replace(/:\d+$/, '');
  }
  const host = candidate.replace(/^www\./i, '').toLowerCase();
  if (!host || host.length > 253 || /[^a-z0-9.-]/.test(host)) return '';
  return host;
}

export function getSourceConfig(id) {
  return SOURCE_DOMAINS[String(id || '').toLowerCase()] ?? null;
}

export function isSourceEnabled(id) {
  return Boolean(getSourceConfig(id)?.enabled);
}

export function getSourceOrigin(id) {
  const cfg = getSourceConfig(id);
  if (!cfg?.baseUrl) return '';
  try {
    return new URL(cfg.baseUrl).origin;
  } catch {
    return cfg.baseUrl.replace(/\/+$/, '');
  }
}

export function getSourceHosts(id) {
  const cfg = getSourceConfig(id);
  return Array.isArray(cfg?.hosts) ? [...cfg.hosts] : [];
}

export function getSourceHeaders(id, extra = {}) {
  const cfg = getSourceConfig(id);
  return { ...(cfg?.headers ?? {}), ...(extra || {}) };
}

export function registerDynamicMediaHost(hostOrUrl, originOrSourceId, headers) {
  const host = normalizeHost(hostOrUrl);
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return false;
  const cfg = getSourceConfig(originOrSourceId);
  const origin = cfg ? getSourceOrigin(cfg.id) : String(originOrSourceId || '').replace(/\/+$/, '');
  if (!origin) return false;
  const resolvedHeaders = headers
    ? { ...headers }
    : (cfg ? getSourceHeaders(cfg.id) : { 'User-Agent': BROWSER_UA, Referer: `${origin}/`, Origin: origin });
  if (dynamicMediaHosts.has(host)) dynamicMediaHosts.delete(host);
  dynamicMediaHosts.set(host, {
    origin,
    sourceId: cfg ? cfg.id : '',
    headers: resolvedHeaders,
  });
  while (dynamicMediaHosts.size > MAX_DYNAMIC_HOSTS) {
    const oldest = dynamicMediaHosts.keys().next().value;
    dynamicMediaHosts.delete(oldest);
  }
  return true;
}

function getDynamicMediaEntry(hostOrUrl) {
  const host = normalizeHost(hostOrUrl);
  if (!host) return null;
  if (dynamicMediaHosts.has(host)) return dynamicMediaHosts.get(host);
  for (const [saved, entry] of dynamicMediaHosts.entries()) {
    if (host === saved || host.endsWith('.' + saved)) return entry;
  }
  return null;
}

export function hasDynamicMediaHost(hostOrUrl) {
  return Boolean(getDynamicMediaEntry(hostOrUrl));
}

export function getDynamicMediaOrigin(hostOrUrl) {
  return getDynamicMediaEntry(hostOrUrl)?.origin ?? null;
}

export function getDynamicMediaHeaders(hostOrUrl) {
  const entry = getDynamicMediaEntry(hostOrUrl);
  return entry ? { ...entry.headers } : null;
}

export function clearDynamicMediaHosts() {
  dynamicMediaHosts.clear();
}

function matchesStaticSourceHost(host, cfg) {
  if (!host || !cfg) return false;
  if (cfg.hosts.some((h) => host === h || host.endsWith('.' + h))) return true;
  if (cfg.id === 'aniboom') return ANIBOOM_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'dreamcast') return DREAMCAST_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'sameband') return SAMEBAND_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'animaunt') return ANIMAUNT_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'anistar') return ANISTAR_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'anidub') return ANIDUB_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'animejoy') return ANIMEJOY_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'telegram') return TELEGRAM_CDN_HOST_PATTERNS.some((re) => re.test(host));
  if (cfg.id === 'torrserver') {
    if (TORRSERVER_CDN_HOST_PATTERNS.some((re) => re.test(host))) return true;
    const envUrl = typeof process !== 'undefined' && process?.env?.TORRSERVER_URL
      ? String(process.env.TORRSERVER_URL).trim()
      : '';
    if (envUrl) {
      const envHost = normalizeHost(envUrl);
      if (envHost && (host === envHost || host.endsWith('.' + envHost))) return true;
    }
  }
  return false;
}

export function matchesSourceHost(hostOrUrl, id) {
  const host = normalizeHost(hostOrUrl);
  if (!host) return false;
  const cfg = getSourceConfig(id);
  if (!cfg) return false;
  if (matchesStaticSourceHost(host, cfg)) return true;
  const dyn = getDynamicMediaEntry(host);
  if (!dyn) return false;
  if (dyn.sourceId && dyn.sourceId === cfg.id) {
    return true;
  }
  return matchesStaticSourceHost(normalizeHost(dyn.origin), cfg);
}

export function getConfiguredVideoHosts() {
  const hostSet = new Set();
  const videoSourceIds = [
    'sovetromantica', 'animego', 'aniboom', 'kodik', 'cvh', 'aksor', 'alloha',
    'studiomir', 'animelib', 'animevost', 'sameband', 'dreamcast', 'shiza',
    'animaunt', 'anistar', 'anidub', 'animejoy', 'telegram', 'torrserver',
  ];
  for (const id of videoSourceIds) {
    for (const h of getSourceHosts(id)) {
      const normalized = normalizeHost(h);
      if (normalized) hostSet.add(normalized);
    }
  }
  return [...hostSet];
}
