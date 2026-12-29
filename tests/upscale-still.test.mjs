import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/upscale/still.ts'], bundle: true, write: false, format: 'esm',
});
const { drawStill } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function setup(t, backend = 'webgl2') {
  const job = new AbortController();
  const frame = deferred();
  const events = [];
  const video = { videoWidth: 640, videoHeight: 360 };
  const canvas = { width: 1081, height: 609 };
  const renderer = { backend, draw(input) {
    assert.equal(input, video);
    events.push('submit');
    canvas.image = 'filtered';
    return frame.promise;
  } };
  const context = { drawImage(source, x, y) {
    assert.equal(source, canvas);
    assert.deepEqual([x, y], [0, 0]);
    events.push('copy');
    still.image = source.image;
  } };
  const still = { getContext: type => type === '2d' ? context : null };
  globalThis.document = { createElement(tag) {
    assert.equal(tag, 'canvas');
    events.push('allocate');
    return still;
  } };
  t.after(() => { delete globalThis.document; });
  const lease = { canvas, renderer, release: () => assert.fail('only the controller releases the lease') };
  const run = () => drawStill(lease, video, job.signal);
  return { run, job, frame, events, canvas, still, context };
}

for (const backend of ['webgl2', 'webgpu']) {
  test(`${backend}: copy the submitted frame before presentation but publish only after completion`, async t => {
    const { run, job, frame, events, canvas, still } = setup(t, backend);
    let settled = false;
    const result = run().finally(() => { settled = true; });
    canvas.image = null; // presentation discards the drawing buffer / current texture
    assert.deepEqual(events, ['allocate', 'submit', 'copy']);
    await turn();
    assert.equal(settled, false);
    frame.resolve();
    assert.equal(await result, still);
    job.abort(); // after handoff the caller owns the still
    assert.equal(still.image, 'filtered');
    assert.deepEqual([still.width, still.height], [1081, 609]);
    assert.deepEqual(events, ['allocate', 'submit', 'copy']);
  });
}

test('pre-aborted requests allocate and submit nothing', async t => {
  const { run, job, events } = setup(t);
  job.abort();
  await assert.rejects(run(), { name: 'AbortError' });
  assert.deepEqual(events, []);
});

test('abort frees the copy even while the GPU is pending and rejects late success', async t => {
  const { run, job, frame, still } = setup(t);
  const result = run();
  job.abort();
  assert.deepEqual([still.width, still.height], [1, 1]);
  frame.resolve();
  await assert.rejects(result, { name: 'AbortError' });
});

test('a GPU validation error discards the copied image', async t => {
  const { run, frame, still } = setup(t, 'webgpu');
  const result = run();
  assert.equal(still.image, 'filtered');
  frame.reject(new Error('validation failed'));
  await assert.rejects(result, /validation failed/);
  assert.deepEqual([still.width, still.height], [1, 1]);
});

test('missing 2D context fails before submission', async t => {
  const { run, events, still } = setup(t);
  still.getContext = () => null;
  await assert.rejects(run());
  assert.deepEqual(events, ['allocate']);
  assert.deepEqual([still.width, still.height], [1, 1]);
});

test('a synchronous copy failure still observes the submitted frame', async t => {
  const { run, frame, context, still } = setup(t);
  context.drawImage = () => { throw new Error('copy failed'); };
  let settled = false;
  const result = assert.rejects(run(), /copy failed/).then(() => { settled = true; });
  await turn();
  assert.equal(settled, false);
  frame.resolve();
  await result;
  assert.deepEqual([still.width, still.height], [1, 1]);
});
