'use strict';

/**
 * Injects the Anixart attestation header (X-Media-Session) on direct requests to
 * the Anixart API, the same value the Android client computes in
 * MediaCodecBridge.st() + CodecBufferUtil.IIIl1ll11().
 *
 * Mirrors ./anixart-proxy-auth.js: it wraps globalThis.fetch, which is what
 * anixapi uses for every call, so no per-endpoint plumbing is needed.
 *
 * The value carries the current unix time, so it is regenerated per request
 * (the native call is a handful of SHA-256 rounds, well under a millisecond).
 */

const HEADER = 'x-media-session';

// Hosts that terminate the Anixart API directly (mirrors included). The
// anixapp backup proxy (api.anixapp.com/anixart-api) is deliberately absent:
// it does its own upstream auth and rejects extra headers.
const API_HOSTS = [
  'anixsekai.com',
  'anixart.tv',
  'anixart.app',
  'anixapp.com', // api-s.anixapp.com mirror (the /anixart-api proxy path is skipped)
];

const PROXY_PATH = '/anixart-api';

// Extra hosts (comma separated) for custom mirrors.
const EXTRA_HOSTS = String(process.env.ANIX_ATTEST_HOSTS || '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

// The Android client mints the value once per process and reuses it: the server
// tolerates a many-minutes-old value, and minting a fresh one per request looks
// like bot traffic (it earns 429s). Reuse by default, refresh only when old.
const DEFAULT_TTL_MS = 5 * 60 * 1000;

let installed = false;
let rawFetch = null;
let native = null;
let nativeError = null;
let cached = null; // { value, mintedAt }

function getNative() {
  if (native || nativeError) return native;
  try {
    // In anixapp this file lives next to ./anixauth/ (electron/lib/).
    // eslint-disable-next-line global-require
    native = require('./anixauth');
  } catch (err) {
    try {
      // Standalone layout: <repo>/index.js next to this lib/ folder.
      // eslint-disable-next-line global-require
      native = require('../index.js');
    } catch (err2) {
      nativeError = err2;
      native = null;
    }
  }
  return native;
}

function urlOf(input) {
  if (typeof input === 'string') return input;
  if (input && typeof input.url === 'string') return input.url;
  try {
    return String(input);
  } catch {
    return '';
  }
}

function isAnixartApiUrl(url) {
  const raw = String(url || '');
  if (raw.includes(PROXY_PATH)) return false; // backup proxy does its own auth
  let host;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return false;
  }
  const hosts = API_HOSTS.concat(EXTRA_HOSTS);
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

function ttlMs() {
  const fromEnv = Number(process.env.ANIX_XMS_TTL_MS);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_TTL_MS;
}

function attestationValue(options = {}) {
  const mod = getNative();
  if (!mod || !mod.isAvailable()) return null;
  const ttl = ttlMs();
  const now = Date.now();
  if (!options.fresh && cached && now - cached.mintedAt < ttl) {
    return cached.value;
  }
  try {
    const value = mod.xms(Math.floor(now / 1000));
    cached = { value, mintedAt: now };
    return value;
  } catch {
    return cached ? cached.value : null;
  }
}

/** Drop the cached value (e.g. after the server rejects it). */
function resetAttestation() {
  cached = null;
}

function withAttestation(init, value) {
  const headers = new Headers((init && init.headers) || undefined);
  if (!headers.has(HEADER)) headers.set(HEADER, value);
  return { ...(init || {}), headers };
}

// Diagnostic trail: ANIX_ATTEST_DEBUG=1 writes every attested request and its
// status to <tmp>/anix-attest.log (no secrets beyond the header length).
function debugLog(line) {
  if (!process.env.ANIX_ATTEST_DEBUG) return;
  try {
    // eslint-disable-next-line global-require
    const fs = require('node:fs');
    // eslint-disable-next-line global-require
    const os = require('node:os');
    // eslint-disable-next-line global-require
    const path = require('node:path');
    fs.appendFileSync(
      path.join(os.tmpdir(), 'anix-attest.log'),
      `${new Date().toISOString()} ${line}\n`,
    );
  } catch {
    /* ignore */
  }
}

function installAnixartAttestationFetch() {
  if (installed) return;
  installed = true;
  rawFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = (input, init) => {
    const url = urlOf(input);
    if (isAnixartApiUrl(url)) {
      const value = attestationValue();
      if (value) {
        debugLog(`-> ${url} ${HEADER} len=${value.length}`);
        return rawFetch(input, withAttestation(init, value)).then(
          (res) => {
            debugLog(`<- ${url} HTTP ${res.status}`);
            return res;
          },
          (err) => {
            debugLog(`<- ${url} FAILED ${err.message}`);
            throw err;
          },
        );
      }
      debugLog(`-> ${url} NO ATTESTATION`);
    }
    return rawFetch(input, init);
  };
}

/** Manual helper for code that builds its own Request objects. */
function attachAttestation(headers) {
  const value = attestationValue();
  if (!value) return headers;
  const out = new Headers(headers || undefined);
  if (!out.has(HEADER)) out.set(HEADER, value);
  return out;
}

module.exports = {
  HEADER,
  isAnixartApiUrl,
  attestationValue,
  attachAttestation,
  resetAttestation,
  installAnixartAttestationFetch,
};
