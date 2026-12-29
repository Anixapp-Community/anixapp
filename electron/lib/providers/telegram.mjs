import {
  getSourceConfig,
  getSourceHeaders,
  getSourceOrigin,
  isSourceEnabled,
  matchesSourceHost,
  registerDynamicMediaHost,
} from '../source-domains.mjs';
import {
  DEFAULT_PROVIDER_TIMEOUT_MS,
  decodeHtmlEntities,
  emptyVideoResult,
  fetchWithMirrors,
  isTimeoutError,
  normalizeTitle,
  parseAttrMap,
  parseMasterM3u8Variants,
  pickBestQualityKey,
  shortTitleQuery,
  stripTags,
  toHttpsUrl,
} from './provider-utils.mjs';

export const TELEGRAM_STUDIO_CHANNELS = Object.freeze({
  anirise: { channel: 'anirise', studioName: 'AniRise' },
  анирайз: { channel: 'anirise', studioName: 'AniRise' },
  anilot: { channel: 'anilot', studioName: 'AniLot' },
  анилот: { channel: 'anilot', studioName: 'AniLot' },
  forcemedia: { channel: 'forcemedia', studioName: 'Force Media' },
  форсмедиа: { channel: 'forcemedia', studioName: 'Force Media' },
  kansai: { channel: 'kansaistudio', studioName: 'KANSAI' },
  kansaistudio: { channel: 'kansaistudio', studioName: 'KANSAI' },
  кансай: { channel: 'kansaistudio', studioName: 'KANSAI' },
  jam: { channel: 'jamclub', studioName: 'Jam Club' },
  jamclub: { channel: 'jamclub', studioName: 'Jam Club' },
  джемклаб: { channel: 'jamclub', studioName: 'Jam Club' },
  джем: { channel: 'jamclub', studioName: 'Jam Club' },
  freedub: { channel: 'freedub', studioName: 'Freedub' },
  фридаб: { channel: 'freedub', studioName: 'Freedub' },
  dreamcast: { channel: 'dreamcast_team', studioName: 'DreamCast' },
  dreamerscast: { channel: 'dreamcast_team', studioName: 'DreamCast' },
  dreamcastteam: { channel: 'dreamcast_team', studioName: 'DreamCast' },
  дримкаст: { channel: 'dreamcast_team', studioName: 'DreamCast' },
  sameband: { channel: 'sameband', studioName: 'Studio Band' },
  studioband: { channel: 'sameband', studioName: 'Studio Band' },
  студийнаябанда: { channel: 'sameband', studioName: 'Studio Band' },
  shiza: { channel: 'shizaproject', studioName: 'SHIZA Project' },
  shizaproject: { channel: 'shizaproject', studioName: 'SHIZA Project' },
  шиза: { channel: 'shizaproject', studioName: 'SHIZA Project' },
  anilibria: { channel: 'anilibria', studioName: 'AniLiberty' },
  aniliberty: { channel: 'anilibria', studioName: 'AniLiberty' },
  animaunt: { channel: 'animaunt', studioName: 'AniMaunt' },
  anistar: { channel: 'anistar', studioName: 'AniStar' },
});

function buildChannelRegistry(customMap) {
  const merged = { ...TELEGRAM_STUDIO_CHANNELS };
  if (customMap && typeof customMap === 'object') {
    for (const [rawKey, rawVal] of Object.entries(customMap)) {
      const key = normalizeTitle(rawKey);
      if (!key || !rawVal) continue;
      if (typeof rawVal === 'string') {
        merged[key] = { channel: rawVal.replace(/^@/, '').trim(), studioName: rawKey.trim() };
      } else if (typeof rawVal === 'object' && rawVal.channel) {
        merged[key] = {
          channel: String(rawVal.channel).replace(/^@/, '').trim(),
          studioName: String(rawVal.studioName || rawKey).trim(),
        };
      }
    }
  }
  return merged;
}

export function resolveTelegramChannel(studioOrDubber, customMap) {
  const key = normalizeTitle(studioOrDubber);
  if (!key) return null;
  const registry = buildChannelRegistry(customMap);
  if (registry[key]) return registry[key];
  for (const [alias, entry] of Object.entries(registry)) {
    if ((alias.length >= 3 && key.includes(alias)) || (key.length >= 5 && alias.includes(key))) {
      return entry;
    }
  }
  return null;
}

export function parseTelegramEpisodeNumber(text) {
  const raw = String(text ?? '');
  if (!raw) return null;
  const patterns = [
    /(\d+)\s*(?:серия|эпизод|выпуск)/i,
    /(?:s\d+)?e(\d+)/i,
    /(?:серия|эпизод|выпуск|ep\.?|episode)\s*[#№:]?\s*(\d+)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(raw);
    if (m?.[1]) {
      const num = Number(m[1]);
      if (Number.isSafeInteger(num) && num >= 0) return num;
    }
  }
  return null;
}

function guessTelegramQuality(text, url) {
  const combined = `${text ?? ''} ${url ?? ''}`;
  if (/2160p?|4k/i.test(combined)) return '2160';
  if (/1440p?/i.test(combined)) return '1440';
  if (/1080p?/i.test(combined)) return '1080';
  if (/720p?/i.test(combined)) return '720';
  if (/480p?/i.test(combined)) return '480';
  if (/360p?/i.test(combined)) return '360';
  return '720';
}

export function parseTelegramChannelHtml(html, channel, baseOrigin = getSourceOrigin('telegram')) {
  if (!html || typeof html !== 'string') return [];
  const cleanChannel = String(channel ?? '').replace(/^@/, '').trim();
  const origin = baseOrigin || getSourceOrigin('telegram');
  const results = [];
  const seen = new Set();

  const blocks = html.split(/(?=<div\b[^>]*class=["'][^"']*tgme_widget_message_wrap\b)/i);
  const chunks = blocks.length > 1
    ? blocks.slice(1)
    : html.split(/(?=<div\b[^>]*\bdata-post=["'])/i).slice(1);
  const effectiveChunks = chunks.length > 0 ? chunks : [html];

  for (const chunk of effectiveChunks) {
    const block = chunk.slice(0, 12000);
    const dataPost = /\bdata-post=["']([^"']+)["']/i.exec(block)?.[1] || '';
    const postChannel = dataPost.split('/')[0] || cleanChannel;
    const msgId = dataPost.split('/')[1] || '';
    const postUrl = postChannel && msgId
      ? toHttpsUrl(`/${postChannel}/${msgId}`, origin)
      : (cleanChannel ? toHttpsUrl(`/s/${cleanChannel}`, origin) : origin);

    const textHtml = /<div\b[^>]*class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(block)?.[1]
      || /<div\b[^>]*class=["'][^"']*message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(block)?.[1]
      || '';
    const text = stripTags(textHtml) || stripTags(block);

    let videoUrl = null;
    const videoTagMatch = /<video\b[^>]*>/i.exec(block);
    if (videoTagMatch?.[0]) {
      const attrs = parseAttrMap(videoTagMatch[0]);
      videoUrl = toHttpsUrl(attrs.src || attrs['data-src'] || '', origin);
    }
    if (!videoUrl) {
      const sourceMatch = /<source\b[^>]*>/i.exec(block);
      if (sourceMatch?.[0]) {
        const attrs = parseAttrMap(sourceMatch[0]);
        videoUrl = toHttpsUrl(attrs.src || attrs['data-src'] || '', origin);
      }
    }
    if (!videoUrl) {
      const mp4Match = /\bhref=["']([^"']+\.(?:mp4|m3u8)(?:[?#][^"']*)?)["']/i.exec(block)
        || /(https?:\/\/[^\s"'<>]+\.(?:mp4|m3u8)(?:[?#][^\s"'<>]*)?)/i.exec(block);
      if (mp4Match?.[1]) {
        videoUrl = toHttpsUrl(decodeHtmlEntities(mp4Match[1]), origin);
      }
    }

    const thumbMatch = /tgme_widget_message_video_thumb[^>]*style=["'][^"']*url\(['"]?([^'")]+)['"]?\)/i.exec(block)
      || /<video\b[^>]*\bposter=["']([^"']+)["']/i.exec(block)
      || /<img\b[^>]*class=["'][^"']*video[^"']*["'][^>]*\bsrc=["']([^"']+)["']/i.exec(block);
    const poster = thumbMatch?.[1] ? toHttpsUrl(decodeHtmlEntities(thumbMatch[1]), origin) : null;

    const hasVideoPlayer = Boolean(
      videoUrl
      || /tgme_widget_message_video_player|tgme_widget_message_video_wrap|tgme_widget_message_video_thumb/i.test(block),
    );
    if (!hasVideoPlayer) continue;

    const episode = parseTelegramEpisodeNumber(text);
    const embedUrl = videoUrl || (postUrl ? `${postUrl}?embed=1` : null);
    if (!embedUrl) continue;

    const dedupKey = `${dataPost || ''}:${embedUrl}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const quality = guessTelegramQuality(text, videoUrl);
    results.push({
      id: dataPost || embedUrl,
      channel: postChannel,
      postId: msgId || null,
      url: postUrl,
      videoUrl,
      embedUrl,
      poster,
      title: text,
      text,
      episode,
      quality,
    });
  }

  return results;
}

function uniqueChannelsList(channel, channels, channelMap) {
  const registry = buildChannelRegistry(channelMap);
  if (channel) {
    const resolved = resolveTelegramChannel(channel, channelMap);
    return [{
      channel: resolved?.channel || String(channel).replace(/^@/, '').trim(),
      studioName: resolved?.studioName || String(channel).replace(/^@/, '').trim(),
    }];
  }
  const seen = new Set();
  const list = [];
  if (Array.isArray(channels) && channels.length > 0) {
    for (const item of channels) {
      const resolved = resolveTelegramChannel(item, channelMap);
      const ch = resolved?.channel || String(item ?? '').replace(/^@/, '').trim();
      if (!ch || seen.has(ch)) continue;
      seen.add(ch);
      list.push({ channel: ch, studioName: resolved?.studioName || ch });
    }
    return list;
  }
  for (const entry of Object.values(registry)) {
    if (!entry.channel || seen.has(entry.channel)) continue;
    seen.add(entry.channel);
    list.push(entry);
  }
  return list;
}

export async function searchTelegramTitles(
  query,
  {
    channel,
    channels,
    channelMap,
    fetcher = globalThis.fetch,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
    throwOnError = false,
  } = {},
) {
  const cleanQuery = String(query ?? '').trim();
  const cfg = getSourceConfig('telegram');
  if (!cleanQuery || !cfg?.enabled) return [];

  const targetChannels = uniqueChannelsList(channel, channels, channelMap);
  if (targetChannels.length === 0) return [];

  const requestSignal = signal ?? AbortSignal.timeout(timeoutMs);
  const allPosts = [];
  let anySucceeded = false;
  let lastError = null;

  await Promise.allSettled(
    targetChannels.map(async ({ channel: ch, studioName }) => {
      try {
        const res = await fetchWithMirrors(
          `/s/${encodeURIComponent(ch)}?q=${encodeURIComponent(cleanQuery)}`,
          { fetcher, signal: requestSignal, timeoutMs },
          'telegram',
        );
        if (!res.ok) {
          if (res.status >= 500) {
            throw new Error(`Telegram HTTP ${res.status}`);
          }
          anySucceeded = true;
          return;
        }
        anySucceeded = true;
        const html = await res.text();
        const posts = parseTelegramChannelHtml(html, ch, res.origin || cfg.baseUrl);
        for (const post of posts) {
          allPosts.push({
            ...post,
            channel: post.channel || ch,
            studioName,
          });
        }
      } catch (err) {
        lastError = err;
      }
    }),
  );

  if (!anySucceeded && lastError) {
    if (throwOnError) throw lastError;
    return [];
  }

  return allPosts;
}

function postMatchesDetail(postText, detail) {
  if (!detail || typeof detail === 'string') return true;
  const normPost = normalizeTitle(postText);
  if (!normPost) return false;
  const rawTargets = [detail.titleRu, detail.titleOrig, detail.title].filter(Boolean);
  for (const raw of rawTargets) {
    const normTarget = normalizeTitle(raw);
    if (normTarget.length >= 3 && (normPost.includes(normTarget) || normTarget.includes(normPost))) {
      return true;
    }
    const tokens = String(raw).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
    if (tokens.some((tok) => normPost.includes(normalizeTitle(tok)))) {
      return true;
    }
  }
  return false;
}

export async function fetchTelegramEpisodes(
  detailOrChannel,
  {
    channel,
    channels,
    channelMap,
    fetcher = globalThis.fetch,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
    throwOnError = false,
  } = {},
) {
  if (!detailOrChannel || !isSourceEnabled('telegram')) return [];

  const isStringTarget = typeof detailOrChannel === 'string';
  const query = isStringTarget
    ? (detailOrChannel.includes('/') ? '' : detailOrChannel)
    : (shortTitleQuery(detailOrChannel.titleRu) || detailOrChannel.titleRu || shortTitleQuery(detailOrChannel.titleOrig) || detailOrChannel.titleOrig || '');
  const effectiveChannel = channel || (!isStringTarget && detailOrChannel.channel) || (isStringTarget && !query ? detailOrChannel : undefined);

  if (!query && !effectiveChannel) return [];

  const posts = await searchTelegramTitles(query || '', {
    channel: effectiveChannel,
    channels,
    channelMap,
    fetcher,
    signal,
    timeoutMs,
    throwOnError,
  });

  const downloadHeaders = getSourceHeaders('telegram');
  const episodes = [];
  const seen = new Set();

  posts.forEach((post, index) => {
    if (!isStringTarget && !postMatchesDetail(post.text, detailOrChannel)) return;
    const position = post.episode != null ? post.episode : index + 1;
    const key = `${post.channel}:${position}`;
    if (seen.has(key)) return;
    seen.add(key);

    const embedUrl = post.videoUrl || post.embedUrl;
    if (!embedUrl) return;
    const isDirect = /\.(?:mp4|m3u8)(?:[?#]|$)/i.test(embedUrl);
    if (isDirect) registerDynamicMediaHost(embedUrl, 'telegram', downloadHeaders);

    episodes.push({
      position,
      name: `Серия ${position}`,
      embedUrl,
      videoUrl: post.videoUrl,
      poster: post.poster,
      channel: post.channel,
      studioName: post.studioName || post.channel,
      iframe: !isDirect && !matchesSourceHost(embedUrl, 'telegram'),
      quality: post.quality || '720',
      qualities: post.videoUrl ? { [post.quality || '720']: post.videoUrl } : undefined,
      downloadHeaders,
    });
  });

  return episodes.sort((a, b) => a.position - b.position);
}

export async function resolveTelegramStream(
  inputUrl,
  {
    fetcher = globalThis.fetch,
    registerDynamicHost,
    signal,
    timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
  } = {},
) {
  const cfg = getSourceConfig('telegram');
  if (!cfg?.enabled || !isSourceEnabled('telegram')) {
    return emptyVideoResult({ error: 'SOURCE_DISABLED' });
  }
  const normalizedUrl = toHttpsUrl(inputUrl, cfg.baseUrl);
  if (!normalizedUrl || !matchesSourceHost(normalizedUrl, 'telegram')) {
    return emptyVideoResult({ error: 'INVALID_TELEGRAM_URL' });
  }

  const downloadHeaders = getSourceHeaders('telegram');
  const registerUrl = (url) => {
    if (!url) return;
    registerDynamicMediaHost(url, 'telegram', downloadHeaders);
    try {
      registerDynamicHost?.(url, downloadHeaders);
    } catch { /* ignore */ }
  };

  try {
    const qualityMap = {};
    let masterUrl = null;
    const isDirectM3u8 = /\.m3u8(?:[?#]|$)/i.test(normalizedUrl);
    const isDirectMp4 = /\.mp4(?:[?#]|$)/i.test(normalizedUrl) || /cdn-telegram\.org\/file\//i.test(normalizedUrl);

    if (isDirectM3u8 || isDirectMp4) {
      masterUrl = normalizedUrl;
      registerUrl(masterUrl);
      if (isDirectM3u8) {
        const mRes = await fetcher(masterUrl, {
          headers: { ...downloadHeaders, Accept: 'application/vnd.apple.mpegurl,*/*' },
          redirect: 'follow',
          signal: signal ?? AbortSignal.timeout(timeoutMs),
        });
        if (!mRes.ok) {
          return emptyVideoResult({ error: `TELEGRAM_HTTP_${mRes.status}` });
        }
        const playlistText = await mRes.text();
        const { variants, hasSeparateAudio } = parseMasterM3u8Variants(playlistText, masterUrl);
        for (const variant of variants) {
          const key = String(variant.height);
          const resolvedUrl = hasSeparateAudio ? masterUrl : variant.url;
          if (!qualityMap[key]) {
            qualityMap[key] = resolvedUrl;
            registerUrl(resolvedUrl);
          }
        }
      } else {
        let probeRes = await fetcher(masterUrl, {
          method: 'HEAD',
          headers: downloadHeaders,
          redirect: 'follow',
          signal: signal ?? AbortSignal.timeout(timeoutMs),
        });
        if (probeRes.status === 405) {
          void probeRes.body?.cancel?.().catch(() => {});
          probeRes = await fetcher(masterUrl, {
            method: 'GET',
            headers: { ...downloadHeaders, Range: 'bytes=0-0' },
            redirect: 'follow',
            signal: signal ?? AbortSignal.timeout(timeoutMs),
          });
          void probeRes.body?.cancel?.().catch(() => {});
        }
        if (!probeRes.ok && probeRes.status !== 206) {
          return emptyVideoResult({ error: `TELEGRAM_HTTP_${probeRes.status}` });
        }
        qualityMap[guessTelegramQuality('', masterUrl)] = masterUrl;
      }
      if (Object.keys(qualityMap).length === 0) {
        qualityMap['720'] = masterUrl;
      }
    } else {
      const targetUrl = /\bembed=1\b/i.test(normalizedUrl)
        ? normalizedUrl
        : `${normalizedUrl}${normalizedUrl.includes('?') ? '&' : '?'}embed=1`;
      const pageRes = await fetcher(targetUrl, {
        headers: downloadHeaders,
        redirect: 'follow',
        signal: signal ?? AbortSignal.timeout(timeoutMs),
      });
      if (!pageRes.ok) {
        return emptyVideoResult({ error: `TELEGRAM_HTTP_${pageRes.status}` });
      }
      const html = await pageRes.text();
      const posts = parseTelegramChannelHtml(html, '', cfg.baseUrl);
      const picked = posts.find((p) => p.videoUrl) || posts[0];
      masterUrl = picked?.videoUrl || null;
      if (!masterUrl) {
        const rawVideoMatch = /<video\b[^>]*\bsrc=["']([^"']+)["']/i.exec(html)
          || /<source\b[^>]*\bsrc=["']([^"']+)["']/i.exec(html)
          || /(https?:\/\/[^\s"'<>]+\.(?:mp4|m3u8)(?:[?#][^\s"'<>]*)?)/i.exec(html);
        if (rawVideoMatch?.[1]) {
          masterUrl = toHttpsUrl(decodeHtmlEntities(rawVideoMatch[1]), cfg.baseUrl);
        }
      }
      if (masterUrl) {
        registerUrl(masterUrl);
        qualityMap[picked?.quality || guessTelegramQuality('', masterUrl)] = masterUrl;
      }
    }

    const quality = pickBestQualityKey(qualityMap);
    const directUrl = (quality && qualityMap[quality]) || masterUrl || null;
    if (!directUrl) {
      return emptyVideoResult({ error: 'TELEGRAM_STREAM_MISSING' });
    }
    return {
      directUrl,
      quality,
      qualityMap,
      downloadHeaders,
      skip: null,
      error: null,
    };
  } catch (err) {
    if (isTimeoutError(err)) {
      return emptyVideoResult({ error: 'TIMEOUT' });
    }
    return emptyVideoResult({ error: err?.message || 'TELEGRAM_RESOLVE_FAILED' });
  }
}

export function createTelegramClient({ fetcher = globalThis.fetch, registerDynamicHost, channelMap } = {}) {
  return {
    search: (query, opts) => searchTelegramTitles(query, { fetcher, channelMap, ...opts }),
    fetchEpisodes: (detail, opts) => fetchTelegramEpisodes(detail, { fetcher, channelMap, ...opts }),
    resolveStream: (inputUrl, opts) => resolveTelegramStream(inputUrl, { fetcher, registerDynamicHost, ...opts }),
  };
}
