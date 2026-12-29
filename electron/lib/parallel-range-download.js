'use strict';

// Progressive MP4: request disjoint byte ranges, checkpoint complete parts and
// publish the concatenated file only after all writers have stopped.
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { directMediaUrl, downloadHeaders } = require('./direct-media.mjs');
const { concatFiles } = require('./download-mux');
const throttle = require('./download-throttle');

async function request(url, { method = 'GET', headers, signal, insecure, agents, timeout = 30_000 }) {
  for (let hop = 0; hop <= 8; hop++) {
    if (signal?.aborted) throw new Error('cancelled');
    url = directMediaUrl(url);
    if (!url) throw new Error('invalid-url');
    const secure = url.startsWith('https:');
    const agent = secure ? (insecure ? agents.httpsInsecure : agents.https) : agents.http;
    const response = await new Promise((resolve, reject) => {
      const req = (secure ? https : http).request(url, {
        method, agent, signal: signal || undefined, headers: { ...headers, 'Accept-Encoding': 'identity' },
      });
      const idle = () => req.destroy(new Error('ETIMEDOUT'));
      const untilHeaders = setTimeout(idle, timeout);
      req.once('response', res => { clearTimeout(untilHeaders); resolve(res); });
      req.once('error', error => { clearTimeout(untilHeaders); reject(error); });
      req.setTimeout(timeout, idle);
      req.end();
    });
    if (![301, 302, 303, 307, 308].includes(response.statusCode)) return response;
    response.destroy();
    if (!response.headers.location) throw new Error('invalid-url');
    url = new URL(response.headers.location, url).href;
  }
  throw new Error('Too many redirects');
}

function resolveTimelinePoints(concurrency) {
  if (!Number.isFinite(concurrency) || concurrency <= 0 || concurrency >= 64) return 16;
  return Math.min(32, Math.max(2, Math.round(concurrency)));
}

async function probeFile(url, headers, signal, insecure, agents) {
  try {
    const res = await request(url, { method: 'HEAD', headers, signal, insecure, agents, timeout: 10_000 });
    res.resume();
    const size = Number(res.headers['content-length']);
    if (res.statusCode === 200 && Number.isSafeInteger(size) && size > 0 && /bytes/i.test(res.headers['accept-ranges'])) {
      return { size, supportsRange: true, etag: res.headers.etag };
    }
  } catch { if (signal?.aborted) throw new Error('cancelled'); }
  const res = await request(url, { headers: { ...headers, Range: 'bytes=0-0' }, signal, insecure, agents });
  // Even a server that ignores Range must never make this tiny probe read an entire video.
  res.destroy();
  const match = /^bytes 0-0\/(\d+)$/i.exec(res.headers['content-range']);
  const size = Number(match?.[1]);
  if (res.statusCode === 206 && Number.isSafeInteger(size) && size > 0) {
    return { size, supportsRange: true, etag: res.headers.etag };
  }
  return { size: Number(res.headers['content-length']) || 0, supportsRange: false };
}

function buildRanges(totalSize, points) {
  const n = Math.min(points, Math.max(1, totalSize));
  const chunk = Math.floor(totalSize / n);
  return Array.from({ length: n }, (_, index) => ({
    index, start: index * chunk, end: index === n - 1 ? totalSize - 1 : (index + 1) * chunk - 1,
  }));
}

async function downloadPart(context, range, partPath, onBytes) {
  const { url, headers, signal, probe } = context;
  const { start, end } = range;
  const head = { ...headers, Range: `bytes=${start}-${end}` };
  if (probe.etag && !/^W\//i.test(probe.etag)) head['If-Range'] = probe.etag;
  const res = await request(url, { ...context, headers: head });
  if (res.statusCode !== 206) {
    res.destroy();
    throw new Error(res.statusCode === 200 ? 'RANGE_NOT_SUPPORTED' : `HTTP ${res.statusCode}`);
  }
  const length = end - start + 1;
  if (String(res.headers['content-range'] || '').toLowerCase() !== `bytes ${start}-${end}/${probe.size}`
    || (res.headers['content-length'] && Number(res.headers['content-length']) !== length)
    || (probe.etag && res.headers.etag && res.headers.etag !== probe.etag)) {
    res.destroy();
    throw new Error('RANGE_NOT_SUPPORTED');
  }
  let received = 0;
  const temp = `${partPath}.tmp`;
  try {
    await pipeline(res, async function* (source) {
      for await (const chunk of source) {
        received += chunk.length;
        if (received > length) throw new Error('RANGE_NOT_SUPPORTED');
        await throttle.take(chunk.length, signal);
        onBytes(received);
        yield chunk;
      }
    }, fs.createWriteStream(temp, { flags: 'wx' }), { signal });
    if (received !== length) throw new Error(`Неполный кусок ${range.index}`);
    await fs.promises.rename(temp, partPath);
  } catch (error) {
    await fs.promises.unlink(temp).catch(() => {});
    throw error;
  }
}

async function parallelRangeDownload(opts) {
  const { url, outputPath, points = 8, onProgress, signal, insecureTls: insecure = false, agents, fallbackSingle } = opts;
  const headers = downloadHeaders(opts.headers);
  const single = async mode => {
    if (signal?.aborted) throw new Error('cancelled');
    if (!fallbackSingle) throw new Error('RANGE_NOT_SUPPORTED');
    await fallbackSingle(url, outputPath, headers, onProgress, signal);
    return { mode };
  };
  let probe;
  try { probe = await probeFile(url, headers, signal, insecure, agents); }
  catch (error) {
    if (!fallbackSingle) throw error;
    return single('single-fallback-probe');
  }
  if (!probe.supportsRange || probe.size < 2 * 1024 ** 2) return single('single-no-range');
  const ranges = buildRanges(probe.size, resolveTimelinePoints(points));
  const workDir = `${outputPath}.range-parts`;
  fs.mkdirSync(workDir, { recursive: true });
  if (fs.lstatSync(workDir).isSymbolicLink()) throw new Error('invalid-url');
  const pad = String(ranges.length).length;
  const parts = ranges.map(r => path.join(workDir, `${String(r.index).padStart(pad, '0')}.bin`));
  const meta = path.join(workDir, 'meta.json');
  const signature = createHash('sha256').update(JSON.stringify([url, probe.size, ranges.length, probe.etag])).digest('hex');
  let resume = false;
  try { resume = JSON.parse(fs.readFileSync(meta, 'utf8')).signature === signature; }
  catch { /* Missing or incomplete metadata. */ }
  const bytes = parts.map((file, i) => {
    const size = ranges[i].end - ranges[i].start + 1;
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    fs.rmSync(`${file}.tmp`, { force: true });
    if (resume && st?.isFile() && st.size === size) return size;
    if (st) fs.unlinkSync(file);
    return 0;
  });
  fs.rmSync(meta, { force: true });
  fs.writeFileSync(meta, JSON.stringify({ size: probe.size, points: ranges.length, signature }), { flag: 'wx' });
  let lastEmit = 0;
  const progress = () => {
    if (!onProgress || Date.now() - lastEmit < 200) return;
    lastEmit = Date.now();
    onProgress(bytes.reduce((a, b) => a + b, 0), probe.size);
  };
  progress();
  const group = new AbortController();
  const combined = signal ? AbortSignal.any([signal, group.signal]) : group.signal;
  const context = { url, headers, agents, signal: combined, probe, insecure };
  const tasks = ranges.map(async (range, i) => {
    if (bytes[i]) return;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await downloadPart(context, range, parts[i], size => { bytes[i] = size; progress(); });
        return;
      } catch (error) {
        if (combined.aborted || attempt === 3 || /RANGE_NOT_SUPPORTED|HTTP 4(?!08|29)|ENOSPC/.test(error.message)) throw error;
        await delay(400 * attempt, undefined, { signal: combined });
      }
    }
  });
  let success = false;
  const staged = `${outputPath}.part`;
  try {
    await Promise.all(tasks);
    await concatFiles(parts, staged, signal);
    if (signal?.aborted) throw new Error('cancelled');
    if ((await fs.promises.stat(staged)).size !== probe.size) throw new Error('Неполное видео.');
    await fs.promises.rename(staged, outputPath);
    onProgress?.(probe.size, probe.size);
    success = true;
    return { mode: 'parallel-range', points: ranges.length, size: probe.size };
  } catch (error) {
    group.abort();
    await Promise.allSettled(tasks);
    await fs.promises.unlink(staged).catch(() => {});
    if (signal?.aborted) throw new Error('cancelled');
    if (error.message !== 'RANGE_NOT_SUPPORTED' || !fallbackSingle) throw error;
    const result = await single('single-after-range-fail');
    success = true;
    return result;
  } finally {
    if (success) await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { parallelRangeDownload, resolveTimelinePoints, buildRanges, probeFile };
