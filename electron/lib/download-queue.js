'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { directMediaUrl, downloadHeaders, fetchDirectDownload } = require('./direct-media.mjs');
const { session } = require('electron');
const { formatDownloadError, extractRawMessage } = require('./download-errors');
const { parallelRangeDownload } = require('./parallel-range-download');
const { mediaFormat, qualityHeight } = require('./download-adaptive');
const { pipeline } = require('node:stream/promises');
const persist = require('./download-queue-persist');
const { toKodikHlsUrl } = require('./media-proxy');
const throttle = require('./download-throttle');
const { isPathInside } = require('./safe-path');
const { ExpiredCertTolerantAgent } = require('./tls-expired-tolerant');

const MIN_PLAYABLE_BYTES = 512 * 1024;

// Умеренный пул keep-alive сокетов: 512 idle TLS-сокетов держат лишние буферы OpenSSL.
const httpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 512,
  maxFreeSockets: 32,
  timeout: 30_000,
  scheduling: 'lifo',
});
const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 512,
  maxFreeSockets: 32,
  timeout: 30_000,
  scheduling: 'lifo',
});
/** Fallback для CDN с просроченным сертификатом (solodcdn и т.п.): игнорирует только срок действия. */
const httpsInsecureAgent = new ExpiredCertTolerantAgent({
  keepAlive: true,
  maxSockets: 512,
  maxFreeSockets: 32,
  timeout: 30_000,
  scheduling: 'lifo',
});

/**
 * @typedef {object} DownloadJob
 * @property {string} id
 * @property {string} url
 * @property {string} filePath
 * @property {string} filename
 * @property {Record<string, string>} headers
 * @property {string} [folder]
 * @property {number} [releaseId]
 * @property {number} [sourceId]
 * @property {number} [dubberId]
 * @property {number} [episodePosition]
 * @property {string} [releaseTitle]
 * @property {string} [dubberName]
 * @property {string} [sourceName]
 * @property {'queued'|'starting'|'downloading'|'done'|'error'|'cancelled'} status
 * @property {number} received
 * @property {number} total
 * @property {string} [error]
 * @property {AbortController} [abort]
 * @property {number} [sslRetries]
 */

/** @type {DownloadJob[]} */
const queue = [];
/** Сколько файлов качается одновременно. */
let activeCount = 0;
/** @type {(data: object) => void} */
let progressSink = () => {};
/** @type {(blocked: boolean) => void} */
let streamingHoldSink = () => {};
let persistTimer = null;
/** @type {object|null} */
let lastPumpDeps = null;
/** Пока смотрят онлайн-стрим — загрузки на паузе и resume запрещён. */
let streamingHold = false;
/** id задач, поставленных на паузу из‑за стрима (вернуть после закрытия плеера). */
const streamingPausedIds = new Set();
/** Упавшие задачи (уже убраны из queue) — для «Повторить»; части на диске сохранены. */
const failedJobs = new Map();

function setProgressSink(fn) {
  progressSink = typeof fn === 'function' ? fn : () => {};
}

function setStreamingHoldSink(fn) {
  streamingHoldSink = typeof fn === 'function' ? fn : () => {};
}

function isStreamingHold() {
  return streamingHold;
}

function emitStreamingHold() {
  try { streamingHoldSink(streamingHold); } catch (_) {}
}

/**
 * @param {boolean} active
 * @returns {boolean}
 */
function setStreamingHold(active) {
  const next = !!active;
  if (next === streamingHold) return streamingHold;

  if (next) {
    streamingHold = true;
    const ids = queue
      .filter((j) => j.status === 'queued' || j.status === 'starting' || j.status === 'downloading')
      .map((j) => j.id);
    for (const id of ids) {
      if (!pauseJob(id)) continue;
      const job = queue.find((j) => j.id === id);
      if (job && (job.status === 'paused' || job.pauseRequested)) {
        job.pausedByStreaming = true;
        streamingPausedIds.add(id);
        emit(job);
      }
    }
    persistQueueNow();
  } else {
    streamingHold = false;
    const ids = [...streamingPausedIds];
    streamingPausedIds.clear();
    for (const id of ids) {
      const job = queue.find((j) => j.id === id);
      if (!job?.pausedByStreaming) continue;
      job.pausedByStreaming = false;
      if (job.pauseRequested && job.abort?.signal.aborted) {
        job.requeueAfterStop = true;
        job.pauseRequested = false;
        continue;
      }
      if (job.status !== 'paused') continue;
      job.status = 'queued';
      job.resumed = true;
      job.pauseRequested = false;
      job.error = undefined;
      emit(job);
    }
    persistQueueNow();
    pump(lastPumpDeps);
  }

  emitStreamingHold();
  return streamingHold;
}

function persistQueueNow() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  const active = queue.filter((j) =>
    j.status === 'queued'
    || j.status === 'starting'
    || j.status === 'downloading'
    || j.status === 'paused',
  );
  const saved = persist.saveQueueState([...active, ...failedJobs.values()]);
  for (const j of active) persist.writeSidecar(j);
  return saved;
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistQueueNow();
  }, 400);
}

function cleanupJobFiles(filePath, { keepParts = false, removeOutput = true, sidecarRemoved = false } = {}) {
  if (!filePath) return false;
  let clean = true;
  const remove = (file, recursive = false) => {
    try { fs.rmSync(file, { recursive, force: true }); }
    catch { clean = false; }
  };
  if (removeOutput) remove(filePath);
  remove(`${filePath}.ts.part`);
  remove(`${filePath}.part`);
  if (!keepParts) {
    remove(`${filePath}.hls-parts`, true);
    remove(`${filePath}.range-parts`, true);
    if (!sidecarRemoved && !persist.removeSidecar(filePath)) clean = false;
    if (clean && !fs.existsSync(filePath)) remove(`${filePath}.anixskip`);
  }
  return clean;
}

function emit(job, extra = {}) {
  progressSink({
    id: job.id,
    filename: job.filename,
    status: job.status,
    qualityKey: job.qualityKey,
    format: job.format,
    received: job.received ?? 0,
    total: job.total ?? 0,
    error: job.error,
    filePath: job.filePath,
    fileSize: job.status === 'done' ? job.received : undefined,
    releaseId: job.releaseId,
    sourceId: job.sourceId,
    dubberId: job.dubberId,
    episodePosition: job.episodePosition,
    releaseTitle: job.releaseTitle,
    folder: job.folder,
    dubberName: job.dubberName,
    sourceName: job.sourceName,
    playable: job.received >= MIN_PLAYABLE_BYTES && fs.existsSync(job.filePath),
    ...extra,
  });
  if (
    job.status === 'queued'
    || job.status === 'starting'
    || job.status === 'downloading'
  ) {
    schedulePersist();
  } else if (job.status === 'done' || job.status === 'cancelled') {
    persist.removeSidecar(job.filePath);
    schedulePersist();
  } else if (job.status === 'error') {
    persist.writeSidecar(job);
    schedulePersist();
  }
}

// API resolvers may not support AbortSignal. Never leave a queue slot occupied
// after cancellation, or let a late response mutate the next attempt's job.
async function boundedRefresh(refresh, job) {
  const signal = job.abort.signal;
  if (signal.aborted) throw new Error('cancelled');
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
  let rejectRefresh;
  const timeout = new Promise((_, reject) => { rejectRefresh = reject; });
  const abort = () => rejectRefresh(new Error(signal.aborted ? 'cancelled' : 'ETIMEDOUT'));
  deadline.addEventListener('abort', abort, { once: true });
  try {
    const result = await Promise.race([refresh({ ...job, signal: deadline }), timeout]);
    const url = directMediaUrl(result?.url);
    if (!url || signal.aborted) return null;
    job.format = mediaFormat(url, result.format);
    if (Number.isFinite(result.sourceId)) job.sourceId = result.sourceId;
    if (typeof result.sourceName === 'string') job.sourceName = result.sourceName;
    return { ...result, url, headers: downloadHeaders(result.headers ?? job.headers) };
  } finally { deadline.removeEventListener('abort', abort); }
}

function isSslCertError(err) {
  const raw = extractRawMessage(err);
  return /ERR_CERT|CERT_DATE|CERT_AUTHORITY|CERT_COMMON_NAME|UNABLE_TO_VERIFY|DEPTH_ZERO|SELF_SIGNED|certificate|SSL|TLS/i.test(raw);
}

/** 5xx / 408 / 429 / зависание или обрыв CDN — имеет смысл сменить формат или взять свежую ссылку. */
function isKodikProgressiveUrl(url) {
  return toKodikHlsUrl(url) !== url;
}

function isServerStatusError(err) {
  const raw = extractRawMessage(err);
  if (/ETIMEDOUT|ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT|ECONNRESET|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE/i.test(raw)) {
    return true;
  }
  const m = /HTTP\s+(\d{3})/i.exec(raw);
  if (!m) return false;
  const code = Number(m[1]);
  return code === 408 || code === 429 || code >= 500;
}

/**
 * Подписанная ссылка CDN протухла (Kodik/solodcdn через несколько часов, после рестарта,
 * после паузы на время просмотра) — лечится свежей ссылкой с API, а не повтором той же.
 */
function isExpiredLinkError(err) {
  const raw = extractRawMessage(err);
  const m = /HTTP\s+(\d{3})/i.exec(raw);
  if (!m) return /forbidden|expired|signature/i.test(raw);
  const code = Number(m[1]);
  return code === 401 || code === 403 || code === 404 || code === 410;
}

/** Старше этого — перед стартом берём свежую ссылку (подписи CDN живут недолго). */
const URL_MAX_AGE_MS = 30 * 60_000;

function canRefreshUrl(job) {
  return [job?.releaseId, job?.sourceId, job?.episodePosition].every((v) => Number.isFinite(Number(v)) && v != null);
}

/** Зависшее соединение с CDN (сегмент HLS, solodcdn) иначе держит загрузку вечно. */
const NODE_FETCH_IDLE_TIMEOUT_MS = 30_000;

function nodeFetchBuffer(url, headers = {}, signal = null, opts = {}) {
  return new Promise((resolve, reject) => {
    try { new URL(url); } catch (e) { reject(e); return; }
    const insecure = !!opts.insecureTls;
    const timeoutMs = opts.timeoutMs || NODE_FETCH_IDLE_TIMEOUT_MS;
    let settled = false;
    let currentReq = null;

    const cleanupAbort = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    };
    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      currentReq = null;
      cleanupAbort();
      resolve(val);
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      currentReq = null;
      cleanupAbort();
      reject(err);
    };
    const onAbort = signal ? () => {
      try { currentReq?.destroy(); } catch (_) {}
      finishReject(new Error('cancelled'));
    } : null;

    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const doRequest = (targetUrl, redirectsLeft) => {
      if (settled) return;
      let p;
      try { targetUrl = directMediaUrl(targetUrl); p = new URL(targetUrl); } catch (e) { finishReject(e); return; }
      const rlib = p.protocol === 'https:' ? https : http;
      const agent = p.protocol === 'https:'
        ? (insecure ? httpsInsecureAgent : httpsAgent)
        : httpAgent;
      const req = rlib.request({
        hostname: p.hostname,
        port: p.port || undefined,
        path: `${p.pathname}${p.search}`,
        method: 'GET',
        headers: { ...headers },
        agent,
      }, (res) => {
        if (settled) { res.resume(); return; }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) { finishReject(new Error(`Too many redirects @ ${targetUrl}`)); return; }
          const next = URL.canParse(res.headers.location, targetUrl) ? new URL(res.headers.location, targetUrl).href : '';
          doRequest(next, redirectsLeft - 1);
          return;
        }
        if (res.statusCode && res.statusCode >= 400) {
          res.resume();
          finishReject(new Error(`HTTP ${res.statusCode} @ ${targetUrl}`));
          return;
        }
        const chunks = [];
        let bytes = 0;
        res.on('data', chunk => {
          if (settled) return;
          bytes += chunk.length;
          if (opts.maxBytes && bytes > opts.maxBytes) {
            res.destroy();
            finishReject(new Error('Превышен размер плейлиста.'));
          } else chunks.push(chunk);
        });
        res.on('end', () => {
          if (settled) return;
          const out = Buffer.concat(chunks);
          finishResolve(opts.manifest ? { text: out.toString('utf8'), url: targetUrl } : out);
        });
        res.on('error', finishReject);
      });
      currentReq = req;
      req.on('error', finishReject);
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`ETIMEDOUT: нет ответа ${timeoutMs / 1000} с @ ${targetUrl}`));
      });
      req.end();
    };
    doRequest(url, 8);
  });
}

/**
 * Потоковая запись HTTP-ответа прямо в файл (без накопления chunks/Buffer.concat в RAM).
 * Возвращает { bytes }.
 */
function nodeFetchToFile(url, outputPath, headers = {}, signal = null, opts = {}) {
  return new Promise((resolve, reject) => {
    try { new URL(url); } catch (e) { reject(e); return; }
    const insecure = !!opts.insecureTls;
    const timeoutMs = opts.timeoutMs || NODE_FETCH_IDLE_TIMEOUT_MS;
    const useThrottle = opts.throttle !== false;
    let settled = false;
    let currentReq = null;
    let ws = null;

    const cleanupAbort = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    };
    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      currentReq = null;
      cleanupAbort();
      resolve(val);
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      try { currentReq?.destroy(); } catch (_) {}
      currentReq = null;
      try { ws?.destroy(); } catch (_) {}
      ws = null;
      cleanupAbort();
      reject(err);
    };
    const onAbort = signal ? () => {
      finishReject(new Error('cancelled'));
    } : null;

    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const doRequest = (targetUrl, redirectsLeft) => {
      if (settled) return;
      let p;
      try { targetUrl = directMediaUrl(targetUrl); p = new URL(targetUrl); } catch (e) { finishReject(e); return; }
      const rlib = p.protocol === 'https:' ? https : http;
      const agent = p.protocol === 'https:'
        ? (insecure ? httpsInsecureAgent : httpsAgent)
        : httpAgent;
      const req = rlib.request({
        hostname: p.hostname,
        port: p.port || undefined,
        path: `${p.pathname}${p.search}`,
        method: 'GET',
        headers: { ...headers },
        agent,
      }, (res) => {
        if (settled) { res.resume(); return; }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) { finishReject(new Error(`Too many redirects @ ${targetUrl}`)); return; }
          const next = URL.canParse(res.headers.location, targetUrl) ? new URL(res.headers.location, targetUrl).href : '';
          doRequest(next, redirectsLeft - 1);
          return;
        }
        if (res.statusCode && res.statusCode >= 400) {
          res.resume();
          finishReject(new Error(`HTTP ${res.statusCode} @ ${targetUrl}`));
          return;
        }
        if (res.statusCode !== 200 || /text\/html|application\/json/i.test(res.headers['content-type'] || '')) {
          res.destroy();
          finishReject(new Error('embed-url-not-video'));
          return;
        }
        ws = fs.createWriteStream(outputPath);
        let bytes = 0;
        let pauseDepth = 0;
        const pauseRes = () => {
          pauseDepth += 1;
          res.pause();
        };
        const resumeRes = () => {
          pauseDepth = Math.max(0, pauseDepth - 1);
          if (pauseDepth === 0 && !settled) res.resume();
        };
        ws.on('error', finishReject);
        res.on('error', finishReject);
        res.on('data', (chunk) => {
          if (settled || !ws) return;
          bytes += chunk.length;
          opts.onBytes?.(bytes, Number(res.headers['content-length']) || 0);
          if (!ws.write(chunk)) {
            pauseRes();
            ws.once('drain', resumeRes);
          }
          if (useThrottle) {
            const delayMs = throttle.reserve(chunk.length);
            if (delayMs > 0) {
              pauseRes();
              const t = setTimeout(resumeRes, delayMs);
              if (signal) {
                const clear = () => clearTimeout(t);
                signal.addEventListener('abort', clear, { once: true });
                res.once('close', () => signal.removeEventListener('abort', clear));
              }
            }
          }
        });
        res.on('end', () => {
          if (settled || !ws) return;
          ws.end(error => {
            if (error || !bytes) finishReject(error || new Error('Empty body'));
            else finishResolve({ bytes });
          });
        });
      });
      currentReq = req;
      req.on('error', finishReject);
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`ETIMEDOUT: нет ответа ${timeoutMs / 1000} с @ ${targetUrl}`));
      });
      req.end();
    };
    doRequest(url, 8);
  });
}

function nodeFetchStreamToFile(url, outputPath, headers = {}, onProgress = null, signal = null, opts = {}) {
  return new Promise((resolve, reject) => {
    try {
      new URL(url);
    } catch (e) {
      reject(e);
      return;
    }
    const insecure = !!opts.insecureTls;
    let settled = false;
    let currentReq = null;
    let ws = null;

    const cleanupAbort = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    };
    const succeed = () => {
      if (settled) return;
      settled = true;
      currentReq = null;
      cleanupAbort();
      resolve();
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { currentReq?.destroy(); } catch (_) {}
      currentReq = null;
      try { ws?.destroy(); } catch (_) {}
      ws = null;
      cleanupAbort();
      reject(err);
    };
    const onAbort = signal ? () => {
      fail(new Error('cancelled'));
    } : null;

    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const doRequest = (targetUrl, redirectsLeft) => {
      if (settled) return;
      let p;
      try { targetUrl = directMediaUrl(targetUrl); p = new URL(targetUrl); } catch (e) { fail(e); return; }
      const rlib = p.protocol === 'https:' ? https : http;
      const agent = p.protocol === 'https:'
        ? (insecure ? httpsInsecureAgent : httpsAgent)
        : httpAgent;
      const rOpts = {
        hostname: p.hostname,
        port: p.port || undefined,
        path: `${p.pathname}${p.search}`,
        method: 'GET',
        headers: { ...headers },
        agent,
      };
      const req = rlib.request(rOpts, (res) => {
        if (settled) { res.resume(); return; }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            fail(new Error(`Too many redirects @ ${targetUrl}`));
            return;
          }
          const next = URL.canParse(res.headers.location, targetUrl) ? new URL(res.headers.location, targetUrl).href : '';
          doRequest(next, redirectsLeft - 1);
          return;
        }
        if (res.statusCode && res.statusCode >= 400) {
          res.resume();
          fail(new Error(`HTTP ${res.statusCode} @ ${targetUrl}`));
          return;
        }
        if (res.statusCode !== 200 || /text\/html|application\/json/i.test(res.headers['content-type'] || '')) {
          res.destroy();
          fail(new Error('embed-url-not-video'));
          return;
        }
        const total = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let received = 0;
        let lastEmit = 0;
        ws = fs.createWriteStream(outputPath);
        let pauseDepth = 0;
        const pauseRes = () => {
          pauseDepth += 1;
          res.pause();
        };
        const resumeRes = () => {
          pauseDepth = Math.max(0, pauseDepth - 1);
          if (pauseDepth === 0 && !settled) res.resume();
        };
        res.on('data', (chunk) => {
          if (settled || !ws) return;
          received += chunk.length;
          if (!ws.write(chunk)) {
            pauseRes();
            ws.once('drain', resumeRes);
          }
          const delayMs = throttle.reserve(chunk.length);
          if (delayMs > 0) {
            pauseRes();
            setTimeout(resumeRes, delayMs);
          }
          const now = Date.now();
          if (onProgress && now - lastEmit >= 300) {
            lastEmit = now;
            onProgress(received, total);
          }
        });
        res.on('end', () => {
          if (settled || !ws) return;
          ws.end(error => {
            if (error || !received || (total && total !== received)) {
              fail(error || new Error('Неполное видео.'));
              return;
            }
            onProgress?.(received, total || received);
            succeed();
          });
        });
        res.on('error', fail);
        ws.on('error', fail);
      });
      currentReq = req;
      req.on('error', fail);
      req.setTimeout(NODE_FETCH_IDLE_TIMEOUT_MS, () => {
        req.destroy(new Error(`ETIMEDOUT: нет ответа ${NODE_FETCH_IDLE_TIMEOUT_MS / 1000} с @ ${targetUrl}`));
      });
      req.end();
    };
    doRequest(url, 8);
  });
}

async function sessionFetchStreamToFile(url, outputPath, headers = {}, onProgress = null, signal = null) {
  if (typeof session?.defaultSession?.fetch === 'function') {
    const deadline = new AbortController();
    const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
    const timer = setTimeout(() => deadline.abort(), NODE_FETCH_IDLE_TIMEOUT_MS);
    try {
      const res = await fetchDirectDownload(session.defaultSession, url, headers, combined);
      if (res.status !== 200 || !res.body || /text\/html|application\/json/i.test(res.headers.get('content-type') || '')) {
        await res.body?.cancel();
        throw new Error(res.status === 200 ? 'embed-url-not-video' : `HTTP ${res.status}`);
      }
      const total = Number(res.headers.get('content-length')) || 0;
      let received = 0;
      let lastEmit = 0;
      await pipeline(res.body, async function* (source) {
        for await (const chunk of source) {
          timer.refresh();
          received += chunk.length;
          await throttle.take(chunk.length, combined);
          if (Date.now() - lastEmit >= 300) {
            lastEmit = Date.now();
            onProgress?.(received, total);
          }
          yield chunk;
        }
      }, fs.createWriteStream(outputPath), { signal: combined });
      if (!received || (total && total !== received)) throw new Error('Неполное видео.');
      onProgress?.(received, total || received);
      return;
    } catch (error) {
      if (deadline.signal.aborted) throw new Error('ETIMEDOUT');
      throw error;
    } finally { clearTimeout(timer); }
  }
  return nodeFetchStreamToFile(url, outputPath, headers, onProgress, signal);
}

function enqueue(jobInput, deps) {
  const { formatDownloadError: fmt = formatDownloadError, isEmbedPageUrl } = deps;
  const url = directMediaUrl(jobInput?.url);
  if (!url) return null;
  if (isEmbedPageUrl?.(url)) {
    const errJob = {
      id: `dl-${Date.now()}-skip`,
      url,
      filePath: '',
      filename: jobInput?.filename || 'episode.mp4',
      headers: {},
      status: 'error',
      received: 0,
      total: 0,
      error: fmt('embed-url-not-video', { url, filename: jobInput?.filename }),
      folder: jobInput?.folder,
      releaseId: jobInput?.releaseId,
      sourceId: jobInput?.sourceId,
      dubberId: jobInput?.dubberId,
      episodePosition: jobInput?.episodePosition,
      releaseTitle: jobInput?.releaseTitle,
      dubberName: jobInput?.dubberName,
      sourceName: jobInput?.sourceName,
    };
    emit(errJob);
    return null;
  }

  const job = /** @type {DownloadJob} */ ({
    id: jobInput.id || `dl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    url,
    filePath: jobInput.filePath,
    filename: jobInput.filename,
    headers: downloadHeaders(jobInput.headers),
    qualityKey: String(qualityHeight(jobInput.qualityKey) || 'auto'),
    format: mediaFormat(url, jobInput.format),
    folder: jobInput.folder,
    releaseId: jobInput.releaseId,
    sourceId: jobInput.sourceId,
    dubberId: jobInput.dubberId,
    episodePosition: jobInput.episodePosition,
    releaseTitle: jobInput.releaseTitle,
    dubberName: jobInput.dubberName,
    sourceName: jobInput.sourceName,
    status: streamingHold ? 'paused' : 'queued',
    pausedByStreaming: streamingHold || undefined,
    received: 0,
    total: 0,
    urlResolvedAt: Date.now(),
  });
  queue.push(job);
  if (streamingHold) streamingPausedIds.add(job.id);
  persist.writeSidecar(job);
  emit(job);
  pump(deps);
  if (streamingHold) persistQueueNow();
  return job;
}

/**
 * Восстановить незавершённые загрузки после рестарта приложения.
 * @param {object} deps
 * @param {string} [downloadRoot]
 * @returns {number} сколько задач вернули в очередь
 */
function restorePersistedJobs(deps, downloadRoot = '') {
  const items = persist.mergePersistedJobs(downloadRoot, deps.getLibraryRoots?.());
  let n = 0;
  const existing = [...queue, ...failedJobs.values()];
  const existingPaths = new Set(existing.map((j) => path.resolve(j.filePath || '')));
  const usedIds = new Set(existing.map(j => j.id));

  for (const item of items) {
    const resolved = path.resolve(item.filePath);
    if (existingPaths.has(resolved)) continue;
    if (persist.isCompleteVideo(item.filePath)) {
      persist.removeSidecar(item.filePath);
      continue;
    }

    let url = directMediaUrl(item.url);
    if (!/^https?:\/\//i.test(url)) {
      if (
        item.releaseId == null
        || item.sourceId == null
        || item.episodePosition == null
      ) {
        continue;
      }
      url = 'https://placeholder.invalid/resume';
      item.needsUrlRefresh = true;
    }

    const prog = persist.estimateProgressFromParts(item.filePath);
    const wasPaused = item.status === 'paused';
    const job = /** @type {DownloadJob} */ ({
      id: typeof item.id === 'string' && item.id && !usedIds.has(item.id)
        ? item.id : `dl-resume-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      qualityKey: item.qualityKey ? String(qualityHeight(item.qualityKey) || 'auto') : undefined,
      format: mediaFormat(url, item.format),
      url,
      filePath: item.filePath,
      filename: item.filename || path.basename(item.filePath),
      headers: downloadHeaders(item.headers),
      folder: item.folder || '',
      releaseId: item.releaseId,
      sourceId: item.sourceId,
      dubberId: item.dubberId,
      episodePosition: item.episodePosition,
      releaseTitle: item.releaseTitle,
      dubberName: item.dubberName,
      sourceName: item.sourceName,
      status: wasPaused ? 'paused' : 'queued',
      received: prog?.received || item.received || 0,
      total: prog?.total || item.total || 0,
      needsUrlRefresh: !!item.needsUrlRefresh || url.includes('placeholder.invalid'),
      resumed: true,
    });
    if (item.status === 'error') {
      job.status = 'error';
      job.error = typeof item.error === 'string' ? item.error : 'Загрузка прервана. Нажмите «Повторить».';
      failedJobs.set(job.id, job);
    } else queue.push(job);
    usedIds.add(job.id);
    existingPaths.add(resolved);
    emit(job);
    n += 1;
  }

  if (n > 0) {
    persistQueueNow();
    // Не качаем то, что было на паузе до рестарта
    if (queue.some((j) => j.status === 'queued')) void pump(deps);
  } else {
    persistQueueNow();
  }
  return n;
}

async function runJob(job, deps) {
  const {
    downloadHlsToFile,
    formatDownloadError: fmt = formatDownloadError,
    refreshDownloadUrl: refresh = null,
    resolveHlsConcurrency = null,
    isEmbedPageUrl = null,
  } = deps;
  const refreshDownloadUrl = refresh && (job => boundedRefresh(refresh, job));
  const maxSslRetries = 2;
  job.sslRetries = job.sslRetries || 0;

  job.status = 'downloading';
  // При resume не сбрасываем счётчики в 0 — progress обновится из частей
  if (!job.resumed) {
    job.received = 0;
    job.total = 0;
  }
  job.abort = new AbortController();
  emit(job);

  // Просроченная ссылка / HTML-эмбед / восстановление без URL / ссылка из прошлой сессии или долгой паузы
  const urlIsStale = canRefreshUrl(job)
    && (!job.urlResolvedAt || Date.now() - job.urlResolvedAt > URL_MAX_AGE_MS);
  const needsRefresh = job.needsUrlRefresh || urlIsStale || /placeholder\.invalid/i.test(job.url) || isEmbedPageUrl?.(job.url);
  async function refreshBeforeStart() {
    if (typeof refreshDownloadUrl === 'function') {
      try {
        const fresh = await refreshDownloadUrl(job);
        if (fresh?.url && !(typeof isEmbedPageUrl === 'function' && isEmbedPageUrl(fresh.url))) {
          job.url = fresh.url;
          job.headers = fresh.headers && typeof fresh.headers === 'object'
            ? fresh.headers
            : job.headers;
          job.needsUrlRefresh = false;
          job.urlResolvedAt = Date.now();
        }
      } catch (_) { /* continue — пробуем старую ссылку, на 403 обновим ещё раз */ }
    }
    if (!/^https?:\/\//i.test(job.url) || /placeholder\.invalid/i.test(job.url)) {
      throw new Error('Ссылка устарела — добавьте серию в загрузку снова');
    }
    if (typeof isEmbedPageUrl === 'function' && isEmbedPageUrl(job.url)) {
      throw new Error('libria-release-missing');
    }
  }

  const onProgress = (received, total) => {
    job.received = received;
    job.total = total;
    emit(job);
  };

  const agents = {
    http: httpAgent,
    https: httpsAgent,
    httpsInsecure: httpsInsecureAgent,
  };

  const fallbackSingle = async (url, outputPath, headers, progressCb, signal, insecureTls = false) => {
    if (insecureTls) {
      await nodeFetchStreamToFile(url, outputPath, headers, progressCb, signal, { insecureTls: true });
      return;
    }
    try {
      await nodeFetchStreamToFile(url, outputPath, headers, progressCb, signal);
    } catch (netErr) {
      const raw = extractRawMessage(netErr);
      if (raw === 'cancelled' || signal?.aborted) throw new Error('cancelled');
      if (isSslCertError(netErr) || /BLOCKED_BY_CLIENT|ERR_FAILED|ENOTFOUND|ECONN/i.test(raw)) {
        await sessionFetchStreamToFile(url, outputPath, headers, progressCb, signal);
      } else {
        throw netErr;
      }
    }
  };

  const runOnce = async (insecureTls = false) => {
    if (job.abort.signal.aborted) throw new Error('cancelled');
    const format = mediaFormat(job.url, job.format);
    if (format !== 'direct') {
      await downloadHlsToFile(job.url, job.filePath, job.headers, onProgress, job.abort.signal,
        { insecureTls, qualityKey: job.qualityKey, format });
    } else {
      // Progressive MP4: N точек на таймлайне → параллельные Range → склейка
      const points = typeof resolveHlsConcurrency === 'function'
        ? resolveHlsConcurrency()
        : 16;
      await parallelRangeDownload({
        url: job.url,
        outputPath: job.filePath,
        headers: job.headers,
        points,
        onProgress,
        signal: job.abort.signal,
        insecureTls,
        agents,
        fallbackSingle: async (u, o, h, p, s) => {
          const stage = `${o}.part`;
          try {
            await fallbackSingle(u, stage, h, p, s, insecureTls);
            if (s.aborted) throw new Error('cancelled');
            await fs.promises.rename(stage, o);
          } catch (error) {
            await fs.promises.unlink(stage).catch(() => {});
            throw error;
          }
        },
      });
    }
  };

  const retryOnServerError = async (firstErr) => {
    let lastErr = firstErr;
    const isCancel = (e) => extractRawMessage(e) === 'cancelled' || job.abort?.signal.aborted;
    const tryUrl = async (url, note) => {
      const prevUrl = job.url;
      job.url = url;
      if (note) emit(job, { note });
      try {
        await runOnce(false);
        return true;
      } catch (e) {
        if (isCancel(e)) throw new Error('cancelled');
        lastErr = e;
        job.url = prevUrl;
        if (!isServerStatusError(e) && !isExpiredLinkError(e)) throw e;
        return false;
      }
    };
    // HLS той же серии ↔ прогрессивный mp4
    const alternateKodikUrl = (url) => {
      const hls = toKodikHlsUrl(url);
      if (hls !== url) return hls;
      const progressive = String(url).replace(/:hls:(manifest|hls)\.m3u8(?=[?#]|$)/i, '');
      return progressive !== url && isKodikProgressiveUrl(progressive) ? progressive : null;
    };

    // A new signed progressive URL does not depend on FFmpeg. Only fall back
    // to the matching HLS rendition after the refreshed direct attempt failed.
    let target = job.url;
    if (typeof refreshDownloadUrl === 'function') {
      let fresh;
      try { fresh = await refreshDownloadUrl(job); } catch { /* retain CDN error */ }
      if (fresh?.url) {
        job.headers = fresh.headers;
        job.urlResolvedAt = Date.now();
        target = fresh.url;
        if (mediaFormat(job.url) === 'direct' && mediaFormat(target) !== 'direct' && !(await deps.resolveFfmpegPath?.())) throw lastErr;
        if (await tryUrl(target, 'url-refresh')) return;
        job.url = target;
      }
    }
    if (job.abort.signal.aborted) throw new Error('cancelled');
    const alt = alternateKodikUrl(target);
    if (alt && (mediaFormat(alt) === 'direct' || await deps.resolveFfmpegPath?.()) && await tryUrl(alt, 'format-fallback')) return;
    throw lastErr;
  };

  try {
    if (needsRefresh) await refreshBeforeStart();
    // Try the selected direct MP4 before the optional Kodik HLS fallback.
    try {
      await runOnce(false);
    } catch (err) {
      const msg = extractRawMessage(err);
      if (msg === 'cancelled' || job.abort?.signal.aborted) throw new Error('cancelled');

      if (isSslCertError(err) && job.sslRetries < maxSslRetries) {
        job.sslRetries += 1;
        job.error = undefined;
        emit(job, { note: 'ssl-retry' });

        // 1) Новая ссылка с API
        if (typeof refreshDownloadUrl === 'function') {
          try {
            const fresh = await refreshDownloadUrl(job);
            if (fresh?.url) {
              job.url = fresh.url;
              job.headers = fresh.headers && typeof fresh.headers === 'object'
                ? fresh.headers
                : job.headers;
            }
          } catch (_) { /* continue with expired-cert fallback */ }
        }

        // 2) Повтор: сначала нормальный TLS, потом с допуском только просроченного сертификата CDN
        try {
          await runOnce(false);
        } catch (err2) {
          if (extractRawMessage(err2) === 'cancelled' || job.abort?.signal.aborted) {
            throw new Error('cancelled');
          }
          if (isSslCertError(err2)) {
            await runOnce(true);
          } else {
            throw err2;
          }
        }
      } else if (isServerStatusError(err) || isExpiredLinkError(err)) {
        await retryOnServerError(err);
      } else {
        throw err;
      }
    }

    if (job.abort.signal.aborted) throw new Error('cancelled');
    let fileSize = 0;
    try { fileSize = fs.statSync(job.filePath).size; } catch {}
    if (fileSize < 1024) {
      throw new Error('Файл скачан пустым или слишком маленьким — ссылка могла устареть, попробуйте другое качество');
    }
    job.status = 'done';
    job.received = fileSize || job.received || 1;
    job.total = fileSize || job.total || job.received;
    job.resumed = false;
    cleanupJobFiles(job.filePath, { removeOutput: false });
    emit(job);
  } catch (err) {
    const msg = extractRawMessage(err);
    // Переключение «всё сразу» → «по очереди»: ставим в ожидание, части НЕ трогаем
    if (job.requeueAfterStop) {
      job.requeueAfterStop = false;
      job.resumed = true;
      job.status = 'queued';
      job.error = undefined;
      const prog = persist.estimateProgressFromParts(job.filePath);
      if (prog) {
        job.received = prog.received;
        job.total = prog.total || job.total || prog.received;
      }
      persist.writeSidecar(job);
      emit(job);
    } else if (job.pauseRequested || job.status === 'paused') {
      job.pauseRequested = false;
      job.resumed = true;
      job.status = 'paused';
      job.error = undefined;
      const prog = persist.estimateProgressFromParts(job.filePath);
      if (prog) {
        job.received = Math.max(job.received || 0, prog.received);
        job.total = prog.total || job.total || prog.received;
      }
      persist.writeSidecar(job);
      emit(job);
    } else if (msg === 'cancelled' || job.abort?.signal.aborted) {
      job.status = 'cancelled';
      job.error = 'Загрузка отменена пользователем';
      emit(job);
      cleanupJobFiles(job.filePath, { keepParts: false, removeOutput: true });
    } else {
      cleanupJobFiles(job.filePath, { keepParts: true, removeOutput: false });
      job.status = 'error';
      job.error = fmt(err, { url: job.url, filename: job.filename, skipReformat: true });
      emit(job);
      persist.writeSidecar(job);
    }
  } finally {
    job.abort = undefined;
  }
}

/** Pausing a single item releases its slot; only a global hold blocks the queue. */
function occupiesSlot(job) {
  return job.status === 'queued' || job.status === 'starting' || job.status === 'downloading';
}

function resolveParallelLimit(deps) {
  const maxParallel = typeof deps?.resolveParallelFiles === 'function'
    ? deps.resolveParallelFiles()
    : 1;
  return Number.isFinite(maxParallel) && maxParallel > 0 ? maxParallel : 1;
}

function pump(deps) {
  if (deps) lastPumpDeps = deps;
  if (streamingHold) return;
  const useDeps = deps || lastPumpDeps;
  if (!useDeps) return;
  // Как Kodik-Download-Watch: по умолчанию 1 файл с полной параллельностью сегментов.
  const limit = resolveParallelLimit(useDeps);
  const slots = queue.filter(occupiesSlot).slice(0, limit);
  for (const job of slots) {
    if (activeCount >= limit) break;
    if (job.status !== 'queued') continue;
    job.status = 'starting';
    activeCount += 1;
    void (async () => {
      try {
        if (job.requeueAfterStop) {
          job.requeueAfterStop = false;
          job.status = 'queued';
          emit(job);
          return;
        }
        if (job.pauseRequested) {
          job.pauseRequested = false;
          job.status = 'paused';
          job.resumed = true;
          emit(job);
          return;
        }
        if (job.status === 'cancelled' || job.status === 'paused') return;
        await runJob(job, useDeps);
      } catch (error) {
        job.abort = undefined;
        job.status = 'error';
        job.error = formatDownloadError(error, { filename: job.filename });
        emit(job);
      } finally {
        activeCount = Math.max(0, activeCount - 1);
        if (job.status === 'queued' || job.status === 'paused') {
          // вернули в очередь / на паузу — оставляем в queue
        } else {
          const idx = queue.indexOf(job);
          if (idx !== -1) queue.splice(idx, 1);
          if (job.status === 'error' && job.filePath) failedJobs.set(job.id, job);
        }
        persistQueueNow();
        pump(useDeps);
      }
    })();
  }
}

/**
 * Сразу применить лимит параллельности к активным:
 * · всё сразу → стартуем очередь
 * · по очереди → лишние активные на паузу (queued), части сохраняются
 */
function syncParallelPolicy(deps) {
  if (deps) lastPumpDeps = deps;
  enforceQueuePriority(deps || lastPumpDeps);
}

/**
 * После смены порядка / лимита: качаются только первые N задач
 * в текущем порядке очереди; остальные активные — обратно в queued (части сохраняются).
 */
function enforceQueuePriority(deps) {
  const useDeps = deps || lastPumpDeps;
  if (!useDeps) return;
  const limit = resolveParallelLimit(useDeps);

  const competitors = queue.filter(occupiesSlot);
  const allowed = new Set(competitors.slice(0, limit).map((j) => j.id));

  for (const job of competitors) {
    if (allowed.has(job.id)) continue;
    if (job.status !== 'downloading' && job.status !== 'starting') continue;

    job.requeueAfterStop = true;
    job.resumed = true;
    job.pauseRequested = false;
    const prog = persist.estimateProgressFromParts(job.filePath);
    if (prog) {
      job.received = Math.max(job.received || 0, prog.received);
      job.total = prog.total || job.total || prog.received;
    }
    if (job.abort) {
      try { job.abort.abort(); } catch (_) {}
    } else if (job.status === 'starting') {
      job.requeueAfterStop = false;
      job.status = 'queued';
      emit(job);
    }
  }

  persistQueueNow();
  pump(useDeps);
}

// A renderer can be looking at an old failed row after a retry has started.
// Dismiss only an actual failure and never report success before disk cleanup.
function removeFailedJob(id) {
  const failed = failedJobs.get(id);
  if (!failed) return false;
  failedJobs.delete(id);
  if (!persistQueueNow()) {
    failedJobs.set(id, failed);
    return false;
  }
  const removed = persist.removeSidecar(failed.filePath);
  if (!removed || !cleanupJobFiles(failed.filePath, { removeOutput: false, sidecarRemoved: true })) {
    // The restart scan accepts either source. Restore both when any part of
    // the cleanup failed, preserving the error row and its retry metadata.
    failedJobs.set(id, failed);
    if (removed) persist.writeSidecar(failed);
    persistQueueNow();
    return false;
  }
  failed.status = 'cancelled';
  failed.error = undefined;
  emit(failed);
  return true;
}

function cancelJob(id) {
  streamingPausedIds.delete(id);
  if (failedJobs.has(id)) return removeFailedJob(id);
  const job = queue.find((j) => j.id === id);
  if (!job) return false;
  if (job.status === 'paused') {
    job.status = 'cancelled';
    job.error = 'Загрузка отменена пользователем';
    emit(job);
    cleanupJobFiles(job.filePath, { keepParts: false, removeOutput: true });
    const idx = queue.indexOf(job);
    if (idx !== -1) queue.splice(idx, 1);
    persistQueueNow();
    return true;
  }
  if (job.status === 'queued' || job.status === 'starting') {
    job.status = 'cancelled';
    job.error = 'Загрузка отменена пользователем';
    emit(job);
    cleanupJobFiles(job.filePath, { keepParts: false, removeOutput: true });
    const idx = queue.indexOf(job);
    if (idx !== -1) queue.splice(idx, 1);
    persistQueueNow();
    return true;
  }
  if (job.status === 'downloading' && job.abort) {
    job.pauseRequested = false;
    job.requeueAfterStop = false;
    job.pausedByStreaming = false;
    job.status = 'cancelled';
    job.abort.abort();
    persist.removeSidecar(job.filePath);
    persistQueueNow();
    return true;
  }
  return false;
}

function pauseJob(id) {
  const job = queue.find((j) => j.id === id);
  if (!job) return false;
  if (job.status === 'queued' || job.status === 'starting') {
    job.status = 'paused';
    job.resumed = true;
    job.error = undefined;
    emit(job);
    persistQueueNow();
    return true;
  }
  if (job.status === 'downloading') {
    job.pauseRequested = true;
    job.requeueAfterStop = false;
    if (job.abort) {
      try { job.abort.abort(); } catch (_) {}
    }
    return true;
  }
  return false;
}

function pauseAll() {
  const ids = queue
    .filter((j) => j.status === 'queued' || j.status === 'starting' || j.status === 'downloading')
    .map((j) => j.id);
  let n = 0;
  for (const id of ids) {
    if (pauseJob(id)) n += 1;
  }
  return n;
}

function resumeJob(id, deps) {
  if (streamingHold) return false;
  const job = queue.find((j) => j.id === id);
  if (!job || job.status !== 'paused') return false;
  job.status = 'queued';
  job.resumed = true;
  job.pauseRequested = false;
  job.pausedByStreaming = false;
  streamingPausedIds.delete(id);
  job.error = undefined;
  // «Продолжить» = скачивать сейчас: наверх очереди, остальные сдвигаются (части сохраняются)
  queue.splice(queue.indexOf(job), 1);
  queue.unshift(job);
  emit(job);
  enforceQueuePriority(deps || lastPumpDeps);
  return true;
}

/**
 * Повторить упавшую загрузку: вернуть в очередь с теми же URL и путём.
 * Уже скачанные части не удаляются, поэтому докачиваются только недостающие.
 */
function retryJob(id, deps) {
  if (streamingHold) return false;
  const job = failedJobs.get(id);
  if (!job) return false;
  failedJobs.delete(id);
  job.status = 'queued';
  job.resumed = true;
  job.error = undefined;
  job.sslRetries = 0;
  job.pauseRequested = false;
  job.requeueAfterStop = false;
  // Повтор после ошибки — почти всегда протухшая ссылка: берём свежую
  job.urlResolvedAt = 0;
  queue.push(job);
  emit(job);
  persistQueueNow();
  pump(deps || lastPumpDeps);
  return true;
}

function resumeAll(deps) {
  if (streamingHold) return 0;
  // Порядок не трогаем (в отличие от resumeJob, который поднимает задачу наверх)
  let n = 0;
  for (const job of queue) {
    if (job.status !== 'paused') continue;
    job.status = 'queued';
    job.resumed = true;
    job.pauseRequested = false;
    job.pausedByStreaming = false;
    streamingPausedIds.delete(job.id);
    job.error = undefined;
    emit(job);
    n += 1;
  }
  if (n > 0) enforceQueuePriority(deps || lastPumpDeps);
  return n;
}

/**
 * Переставить задачи по списку id и сразу сменить приоритет загрузки.
 */
function reorderQueue(orderedIds, deps) {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) return false;
  const byId = new Map(queue.map((j) => [j.id, j]));
  const next = [];
  const seen = new Set();
  for (const id of orderedIds) {
    const job = byId.get(id);
    if (!job || seen.has(id)) continue;
    next.push(job);
    seen.add(id);
  }
  for (const job of queue) {
    if (!seen.has(job.id)) next.push(job);
  }
  queue.length = 0;
  queue.push(...next);
  persistQueueNow();
  for (const job of next) emit(job);
  // Важно: не только UI-порядок — остановить «устаревшие» активные и стартовать верх очереди
  enforceQueuePriority(deps || lastPumpDeps);
  return true;
}

function cancelAll() {
  const ids = queue.map((j) => j.id);
  let n = 0;
  for (const id of ids) {
    if (cancelJob(id)) n++;
  }
  return n;
}

function getQueueSnapshot() {
  return [...queue, ...failedJobs.values()].filter(j => j.status !== 'cancelled').map((j) => ({ ...j, abort: undefined }));
}

/** Пути файлов, которые сейчас качаются (не показывать в библиотеке). */
function getActiveDownloadPaths() {
  const paths = new Set();
  for (const j of queue) {
    if (!j.filePath) continue;
    if (
      j.status === 'queued'
      || j.status === 'starting'
      || j.status === 'downloading'
      || j.status === 'paused'
    ) {
      paths.add(path.resolve(j.filePath));
    }
  }
  return paths;
}

/** Хвосты недокачанной задачи рядом с файлом (части, sidecar). */
const JOB_SIDE_SUFFIXES = ['', '.hls-parts', '.range-parts', '.part', '.ts.part', '.anixdl'];

/** Файлы и папки частей, в которые сейчас пишут активные задачи — их нельзя удалять. */
function getActiveDownloadArtifacts() {
  const out = new Set();
  for (const p of getActiveDownloadPaths()) {
    for (const suf of JOB_SIDE_SUFFIXES) out.add(`${p}${suf}`);
  }
  return out;
}

/**
 * Перед переносом папки: остановить задачи, которые пишут в root (части сохраняются),
 * и дождаться, пока они действительно перестанут писать.
 * @returns {Promise<string[]>} id задач, которые качались/ждали — их потом продолжить
 */
async function suspendJobsUnder(root, { timeoutMs = 30_000 } = {}) {
  const affected = queue.filter((j) => j.filePath && isPathInside(root, j.filePath) && j.status !== 'done');
  const resumeIds = [];
  for (const job of affected) {
    if (job.status === 'paused') continue; // пауза пользователя — так и оставим
    resumeIds.push(job.id);
    pauseJob(job.id);
  }
  const started = Date.now();
  while (
    affected.some((j) => j.status === 'downloading' || j.status === 'starting' || j.abort)
    && Date.now() - started < timeoutMs
  ) {
    await new Promise((r) => setTimeout(r, 100));
  }
  persistQueueNow();
  return resumeIds;
}

/**
 * После переноса: задачи из oldRoot смотрят в newRoot (тот же относительный путь).
 * Задачу, чьи файлы не переехали (ошибка переноса), не трогаем — она докачается в старой папке.
 */
function relocateJobs(oldRoot, newRoot) {
  let n = 0;
  for (const job of [...queue, ...failedJobs.values()]) {
    if (!job.filePath || !isPathInside(oldRoot, job.filePath)) continue;
    const stillThere = JOB_SIDE_SUFFIXES.some((suf) => fs.existsSync(job.filePath + suf));
    if (stillThere) continue;
    job.filePath = path.join(newRoot, path.relative(oldRoot, job.filePath));
    if (job.status !== 'error') persist.writeSidecar(job);
    emit(job);
    n += 1;
  }
  persistQueueNow();
  return n;
}

/** Продолжить задачи после переноса, не меняя их порядок в очереди. */
function resumeJobsByIds(ids, deps) {
  const want = new Set(ids);
  let n = 0;
  for (const job of queue) {
    if (!want.has(job.id) || job.status !== 'paused') continue;
    job.status = 'queued';
    job.resumed = true;
    job.pauseRequested = false;
    job.error = undefined;
    emit(job);
    n += 1;
  }
  if (n > 0) enforceQueuePriority(deps || lastPumpDeps);
  return n;
}

module.exports = {
  suspendJobsUnder,
  relocateJobs,
  resumeJobsByIds,
  setProgressSink,
  setStreamingHoldSink,
  setStreamingHold,
  isStreamingHold,
  enqueue,
  removeFailedJob,
  cancelJob,
  pauseJob,
  pauseAll,
  resumeJob,
  resumeAll,
  retryJob,
  reorderQueue,
  cancelAll,
  getQueueSnapshot,
  getActiveDownloadPaths,
  getActiveDownloadArtifacts,
  syncParallelPolicy,
  restorePersistedJobs,
  persistQueueNow,
  pump,
  MIN_PLAYABLE_BYTES,
  nodeFetchStreamToFile,
  nodeFetchBuffer,
  nodeFetchToFile,
  sessionFetchStreamToFile,
  isSslCertError,
};
