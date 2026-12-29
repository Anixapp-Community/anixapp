'use strict';

const { directDownloadUrl, directMediaUrl, downloadHeaders } = require('./direct-media.mjs');
const { checkedReference, attributes, parseDash, dashTrack, hlsTrack } = require('./download-tracks');

function qualityHeight(key) {
  const match = /^(\d{2,4})p?$/i.exec(String(key || '').trim());
  return match ? Number(match[1]) : 0;
}

function selectVariant(variants, qualityKey) {
  const wanted = qualityHeight(qualityKey);
  const sorted = variants.slice().sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  if (!wanted) return sorted[0];
  const known = sorted.filter(item => item.height);
  return known.find(item => item.height <= wanted) || known.find(item => item.height === known.at(-1)?.height) || sorted[0];
}

function selectDownloadUrl({ url, qualityKey, qualityMap } = {}) {
  const master = directDownloadUrl(qualityMap?.auto);
  if (master && mediaFormat(master) !== 'direct') return master;
  const variants = Object.entries(qualityMap || {}).slice(0, 100)
    .map(([key, value]) => ({ height: qualityHeight(key), url: directDownloadUrl(value) }))
    .filter(variant => variant.height && variant.url);
  return selectVariant(variants, qualityKey)?.url || directDownloadUrl(url) || master;
}

function mediaFormat(url, hint) {
  const { pathname, hash, searchParams } = new URL(url);
  if (/\.mpd$/i.test(pathname) || hash === '#dash.mpd') return 'dash';
  if (/\.m3u8$|:hls:(manifest|hls)/i.test(pathname)) return 'hls';
  if (/\.(mp4|webm|mov|mkv|m4v)$/i.test(pathname)) return 'direct';
  const type = searchParams.get('format') || searchParams.get('fmt') || searchParams.get('type') || '';
  if (/^(mpd|dash)$/i.test(type)) return 'dash';
  if (/^(m3u8|hls)$/i.test(type)) return 'hls';
  return hint === 'dash' || hint === 'hls' ? hint : 'direct';
}

function parseManifest({ url, text }) {
  if (!url || directMediaUrl(url) !== url) throw new Error('invalid-url');
  if (/<(?:\w+:)?MPD\b/i.test(text)) return parseDash(text, url);
  if (!/^\s*#EXTM3U/i.test(text)) throw new Error('Некорректный плейлист.');
  const segments = [];
  const audio = [];
  const variants = [];
  let pending;
  let duration = 0;
  let advanced = false;
  let chars = 0;
  for (let line of text.split('\n')) {
    line = line.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      if (/^#EXT-X-STREAM-INF:/i.test(line)) pending = attributes(line);
      if (/^#EXTINF:/i.test(line)) duration += parseFloat(line.slice(8)) || 0;
      if (/^#EXT-X-(?:KEY|MAP|BYTERANGE|DISCONTINUITY)(?:[:\s]|$)/i.test(line)) advanced = true;
      if (/\bURI\s*=/i.test(line)) {
        const info = attributes(line);
        if (!info.uri) throw new Error('invalid-url');
        const target = checkedReference(info.uri, url);
        chars += target.length;
        if (info.type === 'AUDIO') audio.push({ group: info['group-id'], url: target, preferred: info.default === 'YES' });
      }
      continue;
    }
    const target = checkedReference(line, url);
    chars += target.length;
    if (chars > 32 * 1024 ** 2 || segments.length >= 50_000 || variants.length >= 1000) throw new Error('Слишком много сегментов HLS.');
    if (pending) {
      const height = qualityHeight(pending.resolution?.split(/x/i)[1]) || qualityHeight(pending.name);
      variants.push({ url: target, height, bandwidth: Number(pending.bandwidth) || 0, audio: pending.audio });
      pending = null;
    } else segments.push(target);
  }
  return { variants, segments, audio, advanced, duration, format: 'hls' };
}

async function probeQualities(url, headers, read) {
  const target = directMediaUrl(url);
  if (!target) throw new Error('invalid-url');
  const { variants } = parseManifest(await read(target, downloadHeaders(headers)));
  return [...new Set(variants.map(v => v.height).filter(Boolean))].sort((a, b) => b - a);
}

async function resolveAdaptive({ url, headers, read, qualityKey, signal, insecureTls }) {
  let target = directMediaUrl(url);
  headers = downloadHeaders(headers);
  let selected;
  let audio;
  for (let depth = 0; target && depth < 5; depth++) {
    if (signal?.aborted) throw new Error('cancelled');
    const manifest = await read(target, headers, signal, insecureTls);
    const parsed = parseManifest(manifest);
    const variant = selectVariant(parsed.variants, qualityKey);
    if (parsed.format === 'dash') {
      if (!variant) throw new Error('В DASH нет видеопотока.');
      const { duration } = parsed;
      const { videoIndex, height, bandwidth } = variant;
      const tracks = [dashTrack(variant, manifest.url, duration)];
      if (parsed.audio.length) tracks.push(dashTrack(parsed.audio[0], manifest.url, duration));
      return { tracks, headers, duration, videoIndex, height, bandwidth };
    }
    if (variant) {
      selected = variant;
      target = variant.url;
      const group = parsed.audio.filter(item => item.group === variant.audio);
      audio = (group.find(item => item.preferred) || group[0])?.url || audio;
      continue;
    }
    if (!parsed.segments.length) throw new Error('В плейлисте нет сегментов.');
    const info = { headers, duration: parsed.duration, height: selected?.height, bandwidth: selected?.bandwidth };
    if (!audio && !parsed.advanced) return { ...info, segments: parsed.segments };
    const tracks = [hlsTrack(manifest)];
    if (audio) {
      const audioList = await read(audio, headers, signal, insecureTls);
      if (!parseManifest(audioList).segments?.length) throw new Error('В плейлисте нет аудио.');
      tracks.push(hlsTrack(audioList));
    }
    return { ...info, tracks };
  }
  throw new Error('invalid-url');
}

module.exports = { mediaFormat, qualityHeight, selectDownloadUrl, resolveAdaptive, probeQualities };
