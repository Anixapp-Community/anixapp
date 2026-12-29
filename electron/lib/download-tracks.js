'use strict';

// Parse a bounded static subset into data, never into a playlist passed on to
// FFmpeg. Even after inheritance and $...$ expansion every URL is checked.
const { directMediaUrl } = require('./direct-media.mjs');
const MAX_PARTS = 50_000;

function checkedReference(value, base) {
  let parsed;
  try { parsed = new URL(value.trim(), base); } catch { throw new Error('invalid-url'); }
  if (directMediaUrl(parsed.href) !== parsed.href || parsed.href.length > 16384) throw new Error('invalid-url');
  return parsed.href;
}

function attributes(text) {
  const result = Object.create(null);
  for (const match of text.matchAll(/(?:^|[:,\s])([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^,\s]+))/g)) {
    result[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4];
  }
  return result;
}

function seconds(value) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/i.exec(value);
  return match ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0) : 0;
}

function children(node, name) { return node?.children.filter(n => n.name === name) || []; }
function child(node, name) { return children(node, name)[0]; }
function unsupported() { throw new Error('Недоступный для скачивания поток DASH.'); }
function xmlValue(text) {
  if (/&#|&(?:lt|gt|quot|apos);/.test(text)) throw new Error('invalid-url');
  return text.replace(/&amp;/g, '&');
}

function parseDash(text, url) {
  const xml = text.replace(/<!--[\s\S]*?-->/g, '');
  if (/<!|\bxlink:href\s*=|<(?:\w+:)?ContentProtection\b|\btype\s*=\s*["']dynamic["']/i.test(xml)) unsupported();
  const root = { children: [] };
  const stack = [root];
  let count = 0;
  for (const tag of xml.matchAll(/<(\/?)(?:[\w-]+:)?([\w-]+)\b([^<>]*)>/g)) {
    const name = tag[2];
    if (++count > 120_000 || stack.length > 32) unsupported();
    if (tag[1]) {
      if (stack.length <= 1 || stack.pop().name !== name) unsupported();
      continue;
    }
    const attrs = attributes(tag[3]);
    const node = { name, attrs, children: [] };
    if (name === 'BaseURL') {
      const start = tag.index + tag[0].length;
      node.base = xmlValue(xml.slice(start, xml.indexOf('<', start)).trim());
      if (node.base) checkedReference(node.base, url);
    }
    for (const field of ['media', 'initialization', 'sourceurl']) {
      if (attrs[field]) checkedReference(xmlValue(attrs[field]), url);
    }
    stack.at(-1).children.push(node);
    if (!/\/\s*$/.test(tag[3])) stack.push(node);
  }
  const mpd = child(root, 'MPD');
  const period = child(mpd, 'Period');
  if (stack.length !== 1 || !period || children(mpd, 'Period').length !== 1) unsupported();
  const duration = seconds(period.attrs.duration || mpd.attrs.mediapresentationduration);
  const variants = [];
  const audio = [];
  for (const group of children(period, 'AdaptationSet')) {
    for (const rep of children(group, 'Representation')) {
      const attrs = { ...group.attrs, ...rep.attrs };
      const type = attrs.contenttype || attrs.mimetype || '';
      const chain = [mpd, period, group, rep];
      const track = { chain, attrs, bandwidth: Number(attrs.bandwidth) || 0, height: Number(attrs.height) || 0 };
      if (track.height || /^video/i.test(type)) variants.push({ ...track, videoIndex: variants.length });
      else if (/^audio/i.test(type) || attrs.audiosamplingrate) audio.push(track);
    }
  }
  return { variants, audio, duration, format: 'dash' };
}

function expandTemplate(template, track, number, time) {
  const fields = { RepresentationID: track.attrs.id, Bandwidth: track.bandwidth, Number: number, Time: time };
  if (template.length > 16_384 || (template.match(/\$/g) || []).length > 32) throw new Error('invalid-url');
  return xmlValue(template).replace(/\$\$|\$(RepresentationID|Bandwidth|Number|Time)(?:%0(\d{1,2})d)?\$/g, (tag, field, width) => {
    if (tag === '$$') return '$';
    const value = fields[field];
    if (value == null || !/^[\w.-]{1,256}$/.test(String(value))) throw new Error('invalid-url');
    return String(value).padStart(Number(width) || 0, '0');
  });
}

function dashTrack(track, url, duration) {
  let base = url;
  let list;
  let timeline;
  let template;
  for (const node of track.chain) {
    const next = child(node, 'BaseURL')?.base;
    if (next) base = checkedReference(next, base);
    const spec = child(node, 'SegmentTemplate');
    if (spec) {
      template = { ...template, ...spec.attrs };
      timeline = child(spec, 'SegmentTimeline') || timeline;
    }
    list = child(node, 'SegmentList') || list;
  }
  const urls = [];
  let chars = 0;
  function add(value) {
    const target = checkedReference(value, base);
    chars += target.length;
    if (urls.length >= MAX_PARTS || chars > 32 * 1024 ** 2) unsupported();
    urls.push(target);
  }
  if (list) {
    const init = child(list, 'Initialization')?.attrs;
    const segments = children(list, 'SegmentURL');
    // A single byte-range source already contains its initialization and all fragments.
    if (segments.length && segments.every(seg => seg.attrs.mediarange && !seg.attrs.media) && base !== url) add(base);
    else {
      if (init?.range || !segments.length) unsupported();
      if (init?.sourceurl) add(xmlValue(init.sourceurl));
      for (const seg of segments) {
        if (!seg.attrs.media || seg.attrs.mediarange) unsupported();
        add(xmlValue(seg.attrs.media));
      }
    }
  } else if (template?.media) {
    const scale = Number(template.timescale || 1);
    let number = Number(template.startnumber ?? 1);
    let time = Number(template.presentationtimeoffset || 0);
    const end = time + duration * scale;
    if (template.initialization) add(expandTemplate(template.initialization, track, number, time));
    const rows = timeline ? children(timeline, 'S').map(s => s.attrs) : [{ d: template.duration, r: -1 }];
    if (!rows.length) unsupported();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const d = Number(row.d);
      if (row.t != null) time = Number(row.t);
      let count = Number(row.r || 0) + 1;
      if (count === 0) count = Math.ceil((Number(rows[i + 1]?.t ?? end) - time) / d);
      if (!Number.isSafeInteger(count) || count < 1 || count + urls.length > MAX_PARTS || !(d > 0) || !(scale > 0)) unsupported();
      for (let j = 0; j < count; j++, time += d, number++) add(expandTemplate(template.media, track, number, time));
    }
  } else if (base !== url && !new URL(base).pathname.endsWith('/')) add(base);
  else unsupported();
  return { type: /webm/i.test(track.attrs.mimetype || '') ? 'matroska' : 'mov', urls };
}

// Only the fields used for local remuxing are retained. Nothing from a CDN
// can supply a filename, an FFmpeg option, or an additional input protocol.
function hlsTrack({ url, text }) {
  const entries = [];
  let sequence = 0;
  let fragment = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (entries.length >= MAX_PARTS) throw new Error('Слишком много сегментов HLS.');
    if (!line.startsWith('#')) {
      const target = checkedReference(line, url);
      const ext = /\.(aac|m4a|mp3|m4s|mp4|ts)$/i.exec(new URL(target).pathname)?.[1]?.toLowerCase();
      entries.push({ target, ext: ext || (fragment ? 'm4s' : 'ts') });
    } else if (/^#EXT-X-MEDIA-SEQUENCE:\d+$/i.test(line)) sequence = Number(line.split(':')[1]);
    else if (/^#EXTINF:\d+(?:\.\d+)?/i.test(line)) entries.push({ tag: `#EXTINF:${parseFloat(line.slice(8))},` });
    else if (/^#EXT-X-(?:DISCONTINUITY|BYTERANGE:\d+(?:@\d+)?)$/i.test(line)) entries.push({ tag: line.toUpperCase() });
    else if (/^#EXT-X-(?:KEY|MAP):/i.test(line)) {
      const info = attributes(line);
      if (/^#EXT-X-MAP:/i.test(line)) {
        fragment = true;
        if (info.byterange && !/^\d+(?:@\d+)?$/.test(info.byterange)) throw new Error('invalid-url');
        entries.push({ target: checkedReference(info.uri, url), ext: 'mp4', map: true, range: info.byterange });
      } else if (info.method === 'NONE') entries.push({ tag: '#EXT-X-KEY:METHOD=NONE' });
      else {
        if (info.method !== 'AES-128' || (info.keyformat && info.keyformat !== 'identity') || (info.iv && !/^0x[\da-f]{1,32}$/i.test(info.iv))) {
          throw new Error('Недоступный для скачивания поток HLS.');
        }
        entries.push({ target: checkedReference(info.uri, url), ext: 'key', key: true, iv: info.iv });
      }
    }
  }
  return { type: 'hls', entries, sequence };
}

module.exports = { checkedReference, attributes, parseDash, dashTrack, hlsTrack };
