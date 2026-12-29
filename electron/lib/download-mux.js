'use strict';

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { pipeline } = require('node:stream/promises');
const { directMediaUrl, downloadHeaders } = require('./direct-media.mjs');

async function concatFiles(paths, dest, signal) {
  const chunks = async function* () {
    for (const file of paths) {
      if (signal?.aborted) throw new Error('cancelled');
      yield* fs.createReadStream(file);
    }
  };
  await pipeline(chunks(), fs.createWriteStream(dest), { signal: signal || undefined });
}

/** Wait for the process to release its output before retrying or cleaning up. */
function runFfmpeg(binary, args, { signal, duration, bandwidth, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    if (!binary) return reject(new Error('FFmpeg не найден.'));
    if (signal?.aborted) return reject(new Error('cancelled'));
    const child = spawn(binary, ['-nostdin', '-progress', 'pipe:1', '-nostats', ...args], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let terminating;
    let timer;
    let stopped;
    let bytes = 0;
    let elapsed = 0;
    let stderr = '';
    function stop(reason) {
      if (stopped) return;
      stopped = reason;
      child.kill('SIGTERM');
      terminating = setTimeout(() => child.kill('SIGKILL'), 1500);
    }
    function resetDeadline() {
      clearTimeout(timer);
      timer = setTimeout(() => stop('ETIMEDOUT: FFmpeg'), 90_000);
    }
    const abort = () => stop('cancelled');
    signal?.addEventListener('abort', abort, { once: true });
    resetDeadline();
    child.once('error', () => { stopped ||= 'FFmpeg не найден.'; });
    child.stderr.on('data', data => { stderr = (stderr + data.toString()).slice(-4096); });
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      const [key, value] = line.split('=');
      const size = Number(value);
      if (!Number.isFinite(size) || size <= 0) return;
      if (key === 'out_time_us' && size / 1e6 > elapsed) {
        elapsed = size / 1e6;
        resetDeadline();
      } else if (key === 'total_size' && size > bytes) {
        bytes = size;
        resetDeadline();
      } else return;
      if (key !== 'out_time_us' || stopped || !bytes) return;
      const estimate = duration && elapsed > 0 ? bytes * duration / elapsed : (duration * bandwidth / 8);
      onProgress?.(bytes, Number.isFinite(estimate) && estimate > 0 ? Math.max(bytes, Math.round(estimate)) : 0);
    });
    child.once('close', code => {
      clearTimeout(timer);
      clearTimeout(terminating);
      signal?.removeEventListener('abort', abort);
      if (stopped) return reject(new Error(stopped));
      // out_time tracks the last DTS (delayed by B-frames), not media duration.
      const incomplete = duration > 0 && elapsed < duration - Math.min(2, duration * 0.5);
      if (code === 0 && !incomplete) return resolve();
      const httpCode = /(?:HTTP(?: error)?|Server returned)\s+(\d{3})/i.exec(stderr)?.[1];
      reject(new Error(httpCode ? `HTTP ${httpCode}` : 'Не удалось собрать видео с помощью FFmpeg.'));
    });
  });
}

async function muxMp4(binary, inputArgs, outputPath, options) {
  const staged = `${outputPath}.part`;
  try {
    // Do not turn recoverable timestamp corrections (DASH SegmentTimeline and
    // discontinuous HLS) into fatal mux errors. Check VOD duration separately.
    await runFfmpeg(binary, ['-y', '-hide_banner', '-loglevel', 'error', ...inputArgs,
      '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', staged], options);
    if (options?.signal?.aborted) throw new Error('cancelled');
    if ((await fs.promises.stat(staged)).size < 1024) throw new Error('FFmpeg: видео не получено.');
    await fs.promises.rename(staged, outputPath);
  } catch (error) {
    await fs.promises.unlink(staged).catch(() => {});
    throw error;
  }
}

const path = require('node:path');
const { createHash } = require('node:crypto');

// Download through the queue's checked redirect path, not through FFmpeg. File
// names are derived here; neither signed URLs nor raw manifests are persisted.
function localInputs(tracks, dir) {
  const files = new Map();
  function local(url, ext) {
    if (!url || url !== directMediaUrl(url) || !/^(?:mp4|m4s|aac|mp3|m4a|ts|key|bin)$/.test(ext)) throw new Error('invalid-url');
    const name = `a-${createHash('sha256').update(url).digest('hex').slice(0, 24)}.${ext}`;
    files.set(name, { file: path.join(dir, name), url, key: ext === 'key' });
    return name;
  }
  const inputs = tracks.map((track, i) => {
    if (track.type !== 'hls') {
      const parts = track.urls.map(url => path.join(dir, local(url, 'bin')));
      if (!parts.length || !['mov', 'matroska'].includes(track.type)) throw new Error('invalid-url');
      return { file: path.join(dir, `track-${i}.bin`), parts, type: track.type };
    }
    const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-TARGETDURATION:60', `#EXT-X-MEDIA-SEQUENCE:${track.sequence}`];
    for (const entry of track.entries) {
      if (entry.tag) { lines.push(entry.tag); continue; }
      const name = local(entry.target, entry.ext);
      if (entry.map) lines.push(`#EXT-X-MAP:URI="${name}"${entry.range ? `,BYTERANGE="${entry.range}"` : ''}`);
      else if (entry.key) lines.push(`#EXT-X-KEY:METHOD=AES-128,URI="${name}"${entry.iv ? `,IV=${entry.iv}` : ''}`);
      else lines.push(name);
    }
    lines.push('#EXT-X-ENDLIST', '');
    return { file: path.join(dir, `track-${i}.m3u8`), playlist: lines.join('\n'), type: 'hls' };
  });
  return { inputs, assets: [...files.values()] };
}

async function muxAdaptive(binary, plan, outputPath, signal, onProgress, fetchToFile) {
  const dir = `${outputPath}.hls-parts`;
  const { inputs, assets } = localInputs(plan.tracks, dir);
  if (signal?.aborted) throw new Error('cancelled');
  if (!assets.length || !fetchToFile || !inputs.length) throw new Error('invalid-url');
  const headers = downloadHeaders(plan.headers);
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
  if ((await fs.promises.lstat(dir)).isSymbolicLink()) throw new Error('invalid-url');
  const group = new AbortController();
  const stop = signal ? AbortSignal.any([signal, group.signal]) : group.signal;
  const meta = path.join(dir, 'meta.json');
  await fs.promises.rm(meta, { force: true });
  await fs.promises.writeFile(meta, JSON.stringify({ segments: assets.length }), { flag: 'wx' });
  const names = new Set(assets.map(asset => path.basename(asset.file)));
  for (const name of await fs.promises.readdir(dir)) {
    if (/^a-[a-f0-9]{24}\.\w+$/.test(name) && !names.has(name)) await fs.promises.unlink(path.join(dir, name));
  }
  let received = 0;
  let completed = 0;
  let next = 0;
  let last = 0;
  // Single-file DASH renditions may be gigabytes long. Report partial bytes
  // as they arrive, not only after each complete asset is ready on disk.
  const partial = new Map();
  const report = (force = false) => {
    if (!onProgress || (!force && Date.now() - last < 250)) return;
    last = Date.now();
    let progress = received;
    let estimate = received;
    let known = completed;
    for (const { bytes, size } of partial.values()) {
      progress += bytes;
      if (size > 0) { estimate += size; known++; }
    }
    onProgress(progress, known ? Math.max(progress, Math.ceil(estimate * assets.length / known)) : 0);
  };
  const workers = Array.from({ length: Math.min(8, assets.length) }, async () => {
    while (next < assets.length && !stop.aborted) {
      const { file, url, key } = assets[next++];
      const tmp = `${file}.tmp`;
      try {
        let stat = fs.lstatSync(file, { throwIfNoEntry: false });
        if (stat && !stat.isFile()) throw new Error('invalid-url');
        if (!stat?.size || key) {
          await fs.promises.rm(tmp, { force: true });
          await fetchToFile(url, tmp, headers, stop, (bytes, size) => {
            if (stop.aborted) return;
            partial.set(file, { bytes, size });
            report();
          });
          stop.throwIfAborted();
          stat = await fs.promises.lstat(tmp);
          if (!stat.isFile() || !stat.size || (key && stat.size !== 16)) throw new Error('Некорректный сегмент.');
          await fs.promises.rename(tmp, file);
        }
        partial.delete(file);
        received += stat.size;
        completed++;
        report(completed === assets.length);
      } catch (error) {
        await fs.promises.unlink(tmp).catch(() => {});
        throw error;
      }
    }
  });
  let success = false;
  try {
    await Promise.all(workers);
    stop.throwIfAborted();
    const args = [];
    for (const input of inputs) {
      await fs.promises.rm(input.file, { force: true });
      if (input.playlist) await fs.promises.writeFile(input.file, input.playlist, { flag: 'wx' });
      else if (input.parts.length === 1) input.file = input.parts[0];
      else await concatFiles(input.parts, input.file, signal);
      args.push('-protocol_whitelist', input.playlist ? 'file,crypto' : 'file', '-f', input.type, '-i', input.file);
    }
    args.push('-map', '0:v:0', '-map', inputs.length > 1 ? '1:a:0' : '0:a:0?');
    await muxMp4(binary, args, outputPath, { signal, duration: plan.duration });
    success = true;
  } catch (error) {
    group.abort();
    await Promise.allSettled(workers);
    if (signal?.aborted) throw new Error('cancelled');
    throw error;
  } finally {
    if (success) await fs.promises.rm(dir, { force: true, recursive: true }).catch(() => {});
    else {
      for (const asset of assets) if (asset.key) await fs.promises.unlink(asset.file).catch(() => {});
      for (const input of inputs) if (input.playlist || input.parts.length > 1) await fs.promises.unlink(input.file).catch(() => {});
    }
  }
}

module.exports = { runFfmpeg, muxMp4, muxAdaptive, concatFiles };
