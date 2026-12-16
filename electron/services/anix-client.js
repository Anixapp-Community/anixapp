'use strict';

const crypto = require('node:crypto');
const os = require('node:os');
const { Anixart } = require('anixapi');
const { attachLegacyEndpoints } = require('../anix-legacy-endpoints');
const { attachAnixErrorMessages } = require('../lib/anix-errors');
const { ANIXART_UA } = require('../lib/constants');
const state = require('../lib/app-state');
const config = require('../lib/config-store');

let proxyFetchInstalled = false;
const DESKTOP_CLIENT_ID = `pc-${crypto
  .createHash('sha256')
  .update(`${os.hostname()}:${os.userInfo().username}`)
  .digest('hex')
  .slice(0, 12)}`;

function installDesktopProxyHeaders() {
  if (proxyFetchInstalled || typeof globalThis.fetch !== 'function') return;
  proxyFetchInstalled = true;
  const originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input && input.url) || '';
    if (url.includes('/api/anixapp-proxy/') || url.includes('/api/stream/resolve')) {
      const next = { ...(init || {}) };
      const headers = new Headers(next.headers || (input && typeof input === 'object' && input.headers) || undefined);
      if (!headers.has('X-AnixApp-Client-Id')) headers.set('X-AnixApp-Client-Id', DESKTOP_CLIENT_ID);
      if (!headers.has('X-AnixApp-Platform')) headers.set('X-AnixApp-Platform', 'desktop');
      try {
        const cfg = config.loadConfig();
        if (cfg?.profileId && !headers.has('X-AnixApp-User-Id')) headers.set('X-AnixApp-User-Id', String(cfg.profileId));
        if (cfg?.profileLogin && !headers.has('X-AnixApp-User-Login')) headers.set('X-AnixApp-User-Login', String(cfg.profileLogin));
      } catch {
        /* ignore */
      }
      next.headers = headers;
      return originalFetch(input, next);
    }
    return originalFetch(input, init);
  };
}

function createAnixClient(options = {}) {
  installDesktopProxyHeaders();
  const { backupFailover = true, ...anixOptions } = options;
  if (!anixOptions.userAgent) anixOptions.userAgent = ANIXART_UA;
  const client = attachLegacyEndpoints(new Anixart(anixOptions));
  return attachAnixErrorMessages(client);
}

function getAnixart() {
  if (!state.anixart) {
    const { token, baseUrl } = config.loadConfig();
    const safeBaseUrl =
      typeof baseUrl === 'string' && baseUrl.includes('/api/anixapp-proxy/anixart')
        ? 'https://api-s.anixsekai.com'
        : baseUrl;
    if (safeBaseUrl !== baseUrl) {
      try {
        config.saveConfig({ baseUrl: safeBaseUrl });
      } catch {
        /* ignore */
      }
    }
    state.anixart = createAnixClient({ baseUrl: safeBaseUrl, token: token || undefined });
  }
  return state.anixart;
}

function resetAnixart() {
  state.anixart = null;
}

module.exports = { createAnixClient, getAnixart, resetAnixart };
