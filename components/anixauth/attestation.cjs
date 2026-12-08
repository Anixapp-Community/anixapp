'use strict';

/**
 * Подстановка X-Media-Session в globalThis.fetch (как это делает OkHttp-перехватчик
 * в APK). По умолчанию выключено: на 2026-12 сервер логин без заголовка
 * принимает, а присланное значение встречает HTTP 429 — см. docs/DEBUGGING.md.
 *
 *   const { installAnixartAttestationFetch } = require('./attestation.cjs');
 *   installAnixartAttestationFetch({ hosts: ['api.anixart.app'] });
 */

const HEADER = 'x-media-session';
const DEFAULT_TTL_MS = 5 * 60 * 1000;

const DEFAULT_HOSTS = ['anixsekai.com', 'anixart.tv', 'anixart.app', 'anixapp.com'];

let installed = false;
let rawFetch = null;
let cached = null;

function loadNative() {
  try {
    // eslint-disable-next-line global-require
    return require('./index.cjs');
  } catch {
    return null;
  }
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

function makeMatcher(hosts) {
  return (url) => {
    const raw = String(url || '');
    if (raw.includes('/anixart-api')) return false; // отдельный прокси, ему заголовок не нужен
    let host;
    try {
      host = new URL(raw).hostname.toLowerCase();
    } catch {
      return false;
    }
    return hosts.some((h) => host === h || host.endsWith(`.${h}`));
  };
}

function attestationValue(fresh, ttlMs) {
  const native = loadNative();
  if (!native || !native.isAvailable()) return null;
  const now = Date.now();
  if (!fresh && cached && now - cached.mintedAt < ttlMs) return cached.value;
  try {
    const value = native.xms(Math.floor(now / 1000));
    cached = { value, mintedAt: now };
    return value;
  } catch {
    return cached ? cached.value : null;
  }
}

function installAnixartAttestationFetch(options = {}) {
  if (installed) return;
  installed = true;
  const hosts = Array.isArray(options.hosts) && options.hosts.length ? options.hosts : DEFAULT_HOSTS;
  const ttlMs = Number(options.ttlMs) > 0 ? Number(options.ttlMs) : DEFAULT_TTL_MS;
  const matcher = makeMatcher(hosts);
  rawFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = (input, init) => {
    const url = urlOf(input);
    if (!matcher(url)) return rawFetch(input, init);
    const value = attestationValue(options.fresh === true, ttlMs);
    if (!value) return rawFetch(input, init);
    const headers = new Headers((init && init.headers) || undefined);
    if (!headers.has(HEADER)) headers.set(HEADER, value);
    return rawFetch(input, { ...(init || {}), headers });
  };
}

function resetAttestation() {
  cached = null;
}

module.exports = { HEADER, installAnixartAttestationFetch, attestationValue, resetAttestation };
