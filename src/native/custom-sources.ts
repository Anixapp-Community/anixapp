import { createCustomSources } from '../../electron/lib/custom-sources.mjs';

import { getAnixbackOrigin } from '../services/anixback-endpoint';
import { getAnixAppProxyHeaders, isAnixAppProxySourcesEnabled } from '../services/anixapp-proxy';
import { isCapacitorNative } from './anix-api-native';

// Provider requests only. Never forward Anixart credentials or a viewer's cookies.
const fetchProviderData: typeof fetch = async (input, init) => {
  if (input instanceof Request) return fetch(input, init);
  const url = new URL(String(input));
  const animeLib = url.hostname === 'api.cdnlibs.org' || url.hostname === 'api.imglib.info';
  const native = isCapacitorNative();
  if (url.protocol !== 'https:' || (init?.body && typeof init.body !== 'string' && !(init.body instanceof URLSearchParams))) {
    return fetch(input, init);
  }
  if (!animeLib) {
    try {
      const response = await fetch(input, init);
      if (response.status !== 403 || (native && !isAnixAppProxySourcesEnabled())) return response;
    } catch (error) {
      if (init?.signal?.aborted || (native && !isAnixAppProxySourcesEnabled())) throw error;
    }
  }
  const headers: Record<string, string> = {};
  const original = new Headers(init?.headers);
  for (const key of ['Accept', 'Site-Id', 'Origin', 'Referer', 'User-Agent', 'X-Requested-With', 'Content-Type']) {
    const value = original.get(key);
    if (value) headers[key] = value;
  }
  if (init?.body instanceof URLSearchParams) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  return fetch(`${getAnixbackOrigin()}/api/anixapp-proxy/fetch`, {
    method: 'POST',
    headers: { ...getAnixAppProxyHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url.href, method: init?.method ?? 'GET', headers, body: init?.body?.toString() }),
    signal: init?.signal,
  });
};

export const customSources = createCustomSources({ fetcher: fetchProviderData, fetchMedia: fetch, fetchProvider: fetchProviderData });
