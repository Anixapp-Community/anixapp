import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { contents: `
    export { createWebGPU } from './src/upscale/webgpu';
    export { wgsl } from './src/upscale/wgsl';
    export { buildGraph } from './src/upscale/graph';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', loader: { '.glsl': 'text' },
});
const { createWebGPU, wgsl, buildGraph } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const graph = (tier, height = 720, scale = 1.5) => buildGraph(tier, {
  input: { width: 1280, height }, target: { width: 1280 * scale, height: height * scale },
});

test('all six CNNs preserve matrix order, signed features, bias and restore residuals', () => {
  const kernels = new Set();
  for (const tier of ['s', 'm']) for (const height of [480, 720]) {
    for (const pass of graph(tier, height).passes) {
      const { code, slots } = wgsl(pass);
      if (!pass.desc.includes('-Conv-')) continue;
      kernels.add(code);
      assert.deepEqual([...code.matchAll(/mat4x4f\(([^)]+)\)/g)].map(m => m[1]),
        [...pass.body.matchAll(/mat4\(([^)]+)\)/g)].map(m => m[1]));
      assert.equal(code.match(/result \+= vec4f\(([^)]+)\)/)[1], pass.body.match(/result \+= vec4\(([^)]+)\)/)[1]);
      assert.equal(code.includes('return result + textureLoad'), pass.body.includes('return result + MAIN_tex'));
      const projection = pass.desc.endsWith('x56');
      const first = pass.desc.endsWith('x3');
      assert.equal((code.match(/let tap\d+ =/g) ?? []).length, projection ? 7 : 9);
      assert.equal((code.match(/max\(-tap/g) ?? []).length, projection ? 7 : first ? 0 : 9);
      if (projection) assert.deepEqual(slots.slice(0, 7), Object.entries(pass.bindings).filter(([k]) => k !== 'MAIN').map(([, i]) => i));
      else assert.match(code, /clamp\(p \+ vec2i\(-1, -1\), vec2i\(0\), last\)/);
    }
  }
  assert.equal(kernels.size, 36);
  const conv = graph('s').passes.find(p => p.desc.includes('-Conv-'));
  assert.throws(() => wgsl({ ...conv, body: conv.body.replace('mat4(', 'broken(') }), /Invalid/);
});

test('mpv top-left depth order, linear residual and native statistics use only live bindings', () => {
  const passes = graph('high').passes;
  const [horizontal, vertical] = passes;
  assert.deepEqual(wgsl(horizontal).slots, [-1]);
  assert.deepEqual(wgsl(vertical).slots, [horizontal.output]);
  const depth = passes.find(p => p.desc.endsWith('-Depth-to-Space'));
  const { code, slots } = wgsl(depth);
  assert.deepEqual(slots, [depth.bindings.conv2d_last_tf, depth.bindings.MAIN]);
  assert.match(code, /\(p.y & 1\) \* 2 \+ \(p.x & 1\)/);
  assert.match(code, /textureLoad\(tex0, p \/ 2, 0\)\[channel\]/);
  assert.match(code, /textureSampleLevel\(tex1, bilinear, frag.uv/);
  const down = passes.find(p => p.desc.endsWith('-AutoDownscalePre-x2'));
  assert.deepEqual(wgsl(down).slots, [depth.output]);
  const clamp = wgsl(passes.at(-2));
  assert.deepEqual(clamp.slots, [down.output, vertical.output]);
  assert.ok(clamp.linear);
  const sharp = wgsl(passes.at(-1));
  assert.equal(sharp.code, wgsl(graph('lite').passes[0]).code);
  assert.match(sharp.code, /0.06136, 0.24477, 0.38774, 0.24477, 0.06136/);
  assert.throws(() => wgsl({ ...depth, desc: 'Unknown' }), /Unsupported/);
});

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

function fixture(t) {
  const lost = deferred();
  const state = { textures: [], scopes: [], compiled: 0, uploads: 0, submissions: 0, draws: 0, destroyed: 0, losses: 0 };
  const device = {
    limits: { maxTextureDimension2D: 8192 }, lost: lost.promise,
    destroy() { state.destroyed++; lost.resolve(); },
    pushErrorScope(type) { state.scopes.push(type); },
    async popErrorScope() {
      if (state.scopes.pop() === 'validation' && state.invalid) {
        state.invalid = false;
        return { message: 'invalid target' };
      }
      return null;
    },
    createSampler() { return {}; }, createShaderModule({ code }) { return { code }; },
    async createRenderPipelineAsync() {
      state.compiled++;
      await state.compileGate;
      if (state.compileError) throw new Error('pipeline failed');
      return { getBindGroupLayout() {} };
    },
    createBindGroup() { return {}; },
    createTexture({ format }) {
      const texture = { format, released: 0, createView() { return {}; }, destroy() { this.released++; } };
      state.textures.push(texture);
      if (state.failAllocation) state.invalid = true;
      return texture;
    },
    createBuffer({ size }) {
      const bytes = new Uint8Array(size);
      bytes.set([30, 20, 10, 0]);
      bytes.set([60, 50, 40, 100], 256);
      return {
        async mapAsync() { if (state.mapError) throw state.mapError; },
        getMappedRange: () => bytes.buffer,
        destroy() { state.bufferReleased = true; },
      };
    },
    createCommandEncoder() {
      return { finish() {}, copyTextureToBuffer(_source, output) { state.pitch = output.bytesPerRow; }, beginRenderPass() { return { setPipeline() {}, setBindGroup() {}, draw() { state.draws++; }, end() {} }; } };
    },
    queue: {
      copyExternalImageToTexture() {
        state.uploads++;
        if (state.unsafe) throw new DOMException('cross-origin frame', 'SecurityError');
      },
      submit() { state.submissions++; },
      async onSubmittedWorkDone() { await state.frameGate; },
    },
  };
  const context = { configure(opts) { state.usage = opts.usage; }, unconfigure() {}, getCurrentTexture() { return { createView() { return {}; } }; } };
  const canvas = { getContext: () => context };
  const adapter = { info: { description: 'SwiftShader', isFallbackAdapter: true }, requestDevice: async () => device };
  const gpu = { requestAdapter: async () => adapter, getPreferredCanvasFormat: () => 'bgra8unorm' };
  for (const [key, value] of Object.entries({ navigator: { gpu }, GPUTextureUsage: { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, RENDER_ATTACHMENT: 16 }, GPUBufferUsage: { COPY_DST: 8, MAP_READ: 1 }, GPUMapMode: { READ: 1 } })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const signal = new AbortController().signal;
  return { canvas, signal, state, lost, create: () => createWebGPU(canvas, () => { state.losses++; }, signal) };
}

test('prepare pools graph slots, draw waits for GPU completion and resize reuses compiled programs', async t => {
  const { create, canvas, signal, state } = fixture(t);
  const renderer = await create();
  assert.equal(renderer.software, true);
  const plan = graph('m');
  await renderer.prepare(plan, signal);
  assert.deepEqual([canvas.width, canvas.height], [1920, 1080]);
  assert.equal(state.textures.length, plan.slots.length + 1);
  assert.ok(state.textures.some(t => t.format === 'rgba16float'));
  const gate = deferred();
  state.frameGate = gate.promise;
  let complete = false;
  const frame = renderer.draw(plan.input).then(() => { complete = true; });
  const duplicate = renderer.draw(plan.input);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(complete, false);
  assert.deepEqual([state.uploads, state.submissions, state.draws], [1, 1, plan.passes.length]);
  gate.resolve();
  await Promise.all([frame, duplicate]);
  const compiled = state.compiled;
  const old = [...state.textures];
  await renderer.prepare(graph('m', 800), signal);
  assert.equal(state.compiled, compiled);
  assert.ok(old.every(t => t.released === 1));
  await assert.rejects(renderer.draw(plan.input), /size changed/);
  renderer.destroy(); renderer.destroy();
  await Promise.resolve();
  assert.ok(state.textures.every(t => t.released === 1));
  assert.deepEqual([state.losses, state.destroyed, state.scopes.length], [0, 1, 0]);
});

test('a failed pipeline can be retried and a rejected upload preserves the DOM error', async t => {
  const { create, signal, state } = fixture(t);
  const renderer = await create();
  const lite = graph('lite');
  state.compileError = true;
  await assert.rejects(renderer.prepare(lite, signal), /pipeline failed/);
  assert.equal(state.textures.length, 0);
  state.compileError = false;
  await renderer.prepare(lite, signal);
  assert.equal(state.compiled, 2);
  state.unsafe = true;
  await assert.rejects(renderer.draw(lite.input), { name: 'SecurityError' });
  assert.equal(state.scopes.length, 0);
  state.unsafe = false;
  await renderer.draw({ videoWidth: lite.input.width, videoHeight: lite.input.height });
  assert.equal(state.submissions, 1);
  renderer.destroy();
});

test('stale compilation, validation errors and device loss never publish or leak a graph', async t => {
  const { create, signal, state, lost } = fixture(t);
  const renderer = await create();
  const gate = deferred();
  state.compileGate = gate.promise;
  const stale = renderer.prepare(graph('s'), signal);
  state.compileGate = undefined;
  const lite = graph('lite');
  await renderer.prepare(lite, signal);
  gate.resolve();
  await assert.rejects(stale, { name: 'AbortError' });
  assert.equal(state.textures.length, 1);
  await renderer.draw(lite.input);
  state.failAllocation = true;
  await assert.rejects(renderer.prepare(graph('s'), signal), /invalid target/);
  assert.ok(state.textures.every(t => t.released === 1));
  await assert.rejects(renderer.draw(lite.input), /not ready/);
  state.failAllocation = false;
  const cancel = new AbortController();
  const interrupted = renderer.prepare(lite, cancel.signal);
  cancel.abort();
  await assert.rejects(interrupted, { name: 'AbortError' });
  await renderer.prepare(lite, signal);
  lost.resolve();
  await Promise.resolve();
  assert.deepEqual([state.losses, state.destroyed, state.scopes.length], [1, 1, 0]);
  assert.ok(state.textures.every(t => t.released === 1));
  await assert.rejects(renderer.prepare(lite, signal), /lost/);
});


test('paused WebGPU copies the current texture before presentation, with padded rows and opaque RGBA', async t => {
  const { create, signal, state, canvas } = fixture(t);
  const renderer = await create();
  const plan = graph('lite');
  await renderer.prepare(plan, signal);
  canvas.width = 3; canvas.height = 2;
  let pixels;
  const target = {
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
    putImageData(image) { pixels = image.data; },
  };
  assert.ok(state.usage & GPUTextureUsage.COPY_SRC);
  const frame = renderer.draw(plan.input);
  const copy = renderer.copyStill(target);
  assert.equal(state.pitch, 256);
  await Promise.all([frame, copy]);
  assert.deepEqual([...pixels.slice(0, 4)], [10, 20, 30, 255]);
  assert.deepEqual([...pixels.slice(12, 16)], [40, 50, 60, 255]);
  assert.equal(state.bufferReleased, true);
  state.mapError = new Error('device lost');
  state.bufferReleased = false;
  await assert.rejects(renderer.copyStill(target), /device lost/);
  assert.equal(state.bufferReleased, true);
  renderer.destroy();
});
