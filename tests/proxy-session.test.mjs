import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { build } from 'esbuild';

// Exercise the renderer and native fetch wrapper offline, replacing only the bridge and HTTP.
const { outputFiles } = await build({
  stdin: { contents: `
    export * from './src/services/app-session';
    export * from './src/services/anixapp-proxy';
    export { resolveViaAnixback } from './src/services/stream-resolve';
    export { installNoReferrerFetch } from './src/native/api-failover';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_ANIXBACK_ORIGIN: 'https://api.test' }) },
});
let instance = 0;
async function client(t, respond) {
  const requests = [];
  let sessions = 0;
  const appSession = t.mock.fn(async () => ({ ok: true, session: `fixture-${++sessions}` }));
  const fetch = async (url, init) => {
    requests.push({ url, init });
    return respond(url, init, requests.length);
  };
  const localStorage = { getItem: () => null, setItem() {} };
  const window = { fetch, localStorage, anixApi: { client: { appSession } } };
  for (const [key, value] of Object.entries({ window, fetch, localStorage })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}#${++instance}`);
  const provider = () => api.authedSourceFetch('/anixapp-proxy/fetch', {
    method: 'POST', body: '{}', signal: AbortSignal.timeout(1000),
  });
  return { api, appSession, requests, provider };
}

const upstream = { 'X-AnixApp-Proxy-Node': 'anixapp-edge' };
const authRequired = { ok: false, error: 'auth_required' };

test('provider 401s are returned intact without refreshing or replaying the POST', async t => {
  const responses = [
    Response.json(authRequired, { status: 401, headers: upstream }),
    Response.json({ error: 'provider_denied' }, { status: 401 }),
    new Response('Unauthorized', { status: 401 }),
  ];
  const { provider, appSession, requests } = await client(t, () => responses[0].clone());
  while (responses.length) {
    const res = await provider();
    assert.equal(res.status, 401);
    assert.equal(await res.text(), await responses.shift().text());
  }
  assert.equal(requests.length, 3);
  assert.equal(appSession.mock.callCount(), 1);
});

test('concurrent local auth_required responses share a single retry, including when still denied', async t => {
  const { provider, appSession, requests } = await client(t, () => Response.json(authRequired, { status: 401 }));
  const responses = await Promise.all([provider(), provider()]);
  for (const res of responses) {
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), authRequired);
  }
  assert.deepEqual(requests.map(r => r.init.headers.get('Authorization')), [
    'Bearer fixture-1', 'Bearer fixture-1', 'Bearer fixture-2', 'Bearer fixture-2',
  ]);
  assert.equal(appSession.mock.callCount(), 2);
});

test('session retry releases the original 401 body and leaves the replacement readable', async t => {
  const cancel = t.mock.fn();
  const { api, appSession } = await client(t, (_, __, count) => count === 1
    ? new Response(new ReadableStream({ cancel }), { status: 401 }) : new Response('ok'));
  const res = await api.authedFetch('/anixapp-proxy/media-ticket', { method: 'POST' });
  assert.equal(await res.text(), 'ok');
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(appSession.mock.callCount(), 2);
});

test('aborted 401 is released without refreshing or replaying the request', async t => {
  const controller = new AbortController();
  const cancel = t.mock.fn();
  const { api, appSession, requests } = await client(t, () => {
    controller.abort();
    return new Response(new ReadableStream({ cancel }), { status: 401 });
  });
  await assert.rejects(api.authedFetch('/anixapp-proxy/media-ticket', { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(requests.length, 1);
  assert.equal(appSession.mock.callCount(), 1);
});

test('cancellation while renewing only stops the caller, not the shared session', async t => {
  const controller = new AbortController();
  const { api, appSession, requests } = await client(t, (_, __, count) => count === 1
    ? new Response(null, { status: 401 }) : new Response('ok'));
  appSession.mock.mockImplementationOnce(async () => {
    controller.abort();
    return { ok: true, session: 'renewed' };
  }, 1);
  await assert.rejects(api.authedFetch('/stream/resolve', { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(requests.length, 1);
  assert.equal((await api.authedFetch('/stream/resolve')).status, 200);
  assert.equal(requests[1].init.headers.get('Authorization'), 'Bearer renewed');
  assert.equal(appSession.mock.callCount(), 2);
});

test('status and rotation deadlines stop a stalled bridge wait without cancelling another caller', async t => {
  const { api, appSession, requests } = await client(t, () => new Response('ready'));
  const bridge = Promise.withResolvers();
  appSession.mock.mockImplementation(() => bridge.promise);
  const deadlines = [];
  t.mock.method(AbortSignal, 'timeout', () => {
    const controller = new AbortController();
    deadlines.push(controller);
    return controller.signal;
  });
  const waiting = Promise.all([api.fetchAnixAppProxyStatus(), api.rotateAnixAppProxyNode()]);
  const active = new AbortController();
  const survivor = api.authedSourceFetch('/stream/resolve', { signal: active.signal });
  assert.equal(deadlines.length, 2);
  for (const controller of deadlines) controller.abort(new DOMException('timeout', 'TimeoutError'));
  const result = await Promise.race([waiting, new Promise(resolve => setImmediate(() => resolve('stalled')))]);
  assert.deepEqual(result, [null, false]);
  assert.equal(requests.length, 0);
  for (const { signal } of deadlines) assert.equal(getEventListeners(signal, 'abort').length, 0);
  bridge.resolve({ ok: true, session: 'fixture' });
  assert.equal(await (await survivor).text(), 'ready');
  assert.equal(getEventListeners(active.signal, 'abort').length, 0);
  assert.equal(requests.length, 1);
  assert.equal(appSession.mock.callCount(), 1);
});

test('native media fetch returns local denials without retrying the ticket or rotating', async t => {
  const { api, appSession, requests } = await client(t, url =>
    new Response(null, { status: Number(url.split('=')[1]) || 403 }));
  api.installNoReferrerFetch();
  for (const status of [401, 403, 429]) {
    const res = await window.fetch(`https://api.test/api/anixapp-proxy/media?t=${status}`);
    assert.equal(res.status, status);
  }
  assert.equal(requests.length, 3);
  assert.equal(appSession.mock.callCount(), 0);
});

const assignedNode = { country: 'AUTO', latencyMs: 42 };
const ticket = 'https://api.test/api/anixapp-proxy/media?t=fixture';

test('native media passes a signed Kodik 403 to the player for link renewal, without rotating', async t => {
  const { api, requests } = await client(t, () => new Response('expired link', { status: 403, headers: upstream }));
  api.installNoReferrerFetch();
  const res = await window.fetch(ticket);
  assert.equal(res.status, 403);
  assert.equal(await res.text(), 'expired link');
  assert.deepEqual(requests.map(r => r.url), [ticket]);
});

test('native media returns local disabled 503 JSON intact and does not rotate or replay', async t => {
  const disabled = { ok: false, error: 'AnixApp Proxy disabled' };
  const { api, requests } = await client(t, (_, init) => init.method === 'HEAD'
    ? new Response(null, { status: 503, headers: { 'Content-Type': 'application/json' } })
    : Response.json(disabled, { status: 503 }));
  api.installNoReferrerFetch();
  const res = await window.fetch(ticket);
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), disabled);
  assert.equal((await window.fetch(ticket, { method: 'HEAD' })).status, 503);
  assert.deepEqual(requests.map(r => r.url), [ticket, ticket]);
});

test('an empty proxy pool is not a node failure; a gateway HTML 503 still retries once', async t => {
  const unavailable = { ok: false, error: 'No proxy backend available' };
  const responses = [
    Response.json(unavailable, { status: 503 }),
    new Response('gateway', { status: 503, headers: { 'Content-Type': 'text/html' } }),
    new Response('media'),
  ];
  const { api, requests } = await client(t, url => url.endsWith('/rotate')
    ? Response.json({ ok: true, assignedNode }) : responses.shift());
  api.installNoReferrerFetch();
  const res = await window.fetch(ticket);
  assert.equal(requests.length, 1);
  assert.deepEqual(await res.json(), unavailable);
  assert.equal(await (await window.fetch(ticket)).text(), 'media');
  assert.deepEqual(requests.map(r => r.url), [ticket, ticket, 'https://api.test/api/anixapp-proxy/rotate', ticket]);
});

test('native media cancels a discarded gateway response before rotating and retrying once', async t => {
  const cancel = t.mock.fn();
  const { api, requests } = await client(t, (url, _, count) => {
    if (url.endsWith('/rotate')) return Response.json({ ok: true, assignedNode });
    return count === 1 ? new Response(new ReadableStream({ cancel }), { status: 502 }) : new Response('media');
  });
  api.installNoReferrerFetch();
  assert.equal(await (await window.fetch(ticket)).text(), 'media');
  assert.equal(cancel.mock.callCount(), 1);
  assert.deepEqual(requests.map(r => r.url), [ticket, 'https://api.test/api/anixapp-proxy/rotate', ticket]);
});

test('native media abort during rotation prevents a second request for the old ticket', async t => {
  const controller = new AbortController();
  const { api, requests } = await client(t, url => {
    if (url === 'https://api.test/api/anixapp-proxy/rotate') {
      controller.abort();
      return Response.json({ ok: true, assignedNode });
    }
    return new Response('gateway', { status: 503 });
  });
  api.installNoReferrerFetch();
  await assert.rejects(window.fetch(new Request(ticket, { signal: controller.signal })), { name: 'AbortError' });
  assert.equal(requests.length, 2);
});

test('aborted native requests never turn a timeout into a network failover', async t => {
  const controller = new AbortController();
  const { api, requests } = await client(t, () => {
    controller.abort(new Error('expired'));
    throw controller.signal.reason;
  });
  api.installNoReferrerFetch();
  await assert.rejects(window.fetch(ticket, { signal: controller.signal }), /expired/);
  assert.equal(requests.length, 1);
});

const ready = { ok: true, enabled: true, poolReady: true, assignedNode };
const stale = { ...ready, authenticated: false, assignedNode: null };

test('a stale 200 status and local 401 share one refresh and retry with the new session', async t => {
  const { api, appSession, provider, requests } = await client(t, (url, { headers }) => {
    const expired = headers.get('Authorization') === 'Bearer fixture-1';
    if (url.endsWith('/status')) return Response.json(expired ? stale : { ...ready, authenticated: true });
    return expired ? Response.json(authRequired, { status: 401 }) : new Response('provider');
  });
  const [status, response] = await Promise.all([api.fetchAnixAppProxyStatus(), provider()]);
  assert.deepEqual(status, { ...ready, authenticated: true });
  assert.equal(await response.text(), 'provider');
  assert.equal(requests.length, 4);
  assert.equal(appSession.mock.callCount(), 2);
});

test('a late stale status cannot invalidate a concurrent renewal of the same opaque session id', async t => {
  const started = Promise.withResolvers();
  const delayed = Promise.withResolvers();
  const { api, appSession } = await client(t, (_, __, count) => {
    if (count === 1) {
      started.resolve();
      return delayed.promise;
    }
    return Response.json(count === 2 ? stale : ready);
  });
  appSession.mock.mockImplementation(async () => ({ ok: true, session: 'fixture' }));
  const first = api.fetchAnixAppProxyStatus();
  await started.promise;
  assert.deepEqual(await api.fetchAnixAppProxyStatus(), ready);
  delayed.resolve(Response.json(stale));
  assert.deepEqual(await first, ready);
  assert.equal(appSession.mock.callCount(), 2);
});

test('status retries only once, then reports a guest; legacy status does not force a refresh', async t => {
  const { api, appSession, requests } = await client(t, (_, __, count) => Response.json(count <= 2 ? stale : ready));
  assert.deepEqual(await api.fetchAnixAppProxyStatus(), stale);
  assert.equal(requests.length, 2);
  assert.deepEqual(await api.fetchAnixAppProxyStatus(), ready);
  assert.equal(requests.length, 3);
  assert.equal(appSession.mock.callCount(), 2);
});

test('a delayed unauthenticated status cannot renew a session after logout', async t => {
  const pending = Promise.withResolvers();
  const { api, appSession, requests } = await client(t, () => {
    pending.resolve();
    return Response.json(stale);
  });
  const status = api.fetchAnixAppProxyStatus();
  await pending.promise;
  api.resetAppSession();
  assert.equal(await status, null);
  assert.equal(requests.length, 1);
  assert.equal(appSession.mock.callCount(), 1);
});

test('an account change while reading the response body discards the old assignment', async t => {
  const { api } = await client(t, () => {
    const response = Response.json({ ...ready, authenticated: true,
      directUrl: 'https://cdn.test/stream.mp4', url: '/api/anixapp-proxy/media?t=fixture' });
    const parse = response.json.bind(response);
    response.json = async () => {
      const value = await parse();
      api.resetAppSession();
      return value;
    };
    return response;
  });
  const status = await api.fetchAnixAppProxyStatus();
  const rotation = await api.requestAnixAppProxyRotation('manual-switch');
  await assert.rejects(api.resolveViaAnixback('https://embed.test/video'), /session_changed/);
  await assert.rejects(api.buildAnixAppProxyMediaUrl('https://cdn.test/stream.mp4'), /session_changed/);
  assert.equal(status, null);
  assert.equal(rotation, null);
});

test('rotation requires a successful response with an assigned node, not just HTTP 200', async t => {
  const failures = [
    Response.json({ ok: true, assignedNode: null }),
    Response.json({ ok: false, assignedNode }),
    Response.json({ ok: true, result: 'changed' }),
    Response.json({ ok: true, result: 'failed', assignedNode }),
    Response.json({ ok: true, assignedNode: {} }),
    new Response('not json'),
    ...[403, 409, 429, 503].map(status => Response.json({ ok: false }, { status })),
  ];
  const { api, requests } = await client(t, (_, __, count) => failures[count - 1]);
  for (const _ of failures) assert.equal(await api.rotateAnixAppProxyNode(), false);
  assert.equal(requests.length, failures.length);
});

test('discarded proxy failures release their bodies without retrying', async t => {
  const cancel = t.mock.fn();
  const { api, requests } = await client(t, () => new Response(new ReadableStream({ cancel }), { status: 429 }));
  assert.equal(await api.fetchAnixAppProxyStatus(), null);
  assert.equal(await api.rotateAnixAppProxyNode(), false);
  await assert.rejects(api.buildAnixAppProxyMediaUrl('https://cdn.test/stream.mp4'), /media_ticket_failed/);
  assert.equal(requests.length, 3);
  assert.equal(cancel.mock.callCount(), 3);
});

test('manual rotation preserves each outcome; automatic callers still receive a boolean on legacy success', async t => {
  const { api } = await client(t, (_, { body }) => {
    const { reason } = JSON.parse(body);
    const result = reason === 'auto-failover' ? undefined : reason;
    return Response.json({ ok: true, assignedNode, result });
  });
  for (const result of ['changed', 'renewed', 'assigned']) {
    assert.deepEqual(await api.requestAnixAppProxyRotation(result), { ok: true, assignedNode, result });
  }
  assert.equal(await api.rotateAnixAppProxyNode(), true);
});

test('only an available, assigned route can be shown as active, including on legacy servers', async t => {
  const { api } = await client(t);
  assert.equal(api.hasAnixAppProxyRoute(ready), true);
  assert.equal(api.hasAnixAppProxyRoute({ ...ready, authenticated: true }), true);
  for (const patch of [
    { assignedNode: null }, { assignedNode: {} }, { poolReady: false }, { blocked: true },
    { enabled: false }, { allowSources: false }, { authenticated: false }, { ok: false },
  ]) assert.equal(api.hasAnixAppProxyRoute({ ...ready, ...patch }), false);
  assert.equal(api.hasAnixAppProxyRoute(null), false);
});
