import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from './src/upscale/graph.ts';
    export * from './src/upscale/webgl.ts';` },
  loader: { '.glsl': 'text' }, bundle: true, write: false, format: 'esm', platform: 'browser',
});
const { buildGraph, buildMpvGraph, parseMpv, createWebGL } = await import('data:text/javascript;base64,' +
  Buffer.from(bundle.outputFiles[0].text + '\n//# sourceURL=upscale-webgl.js').toString('base64'));
const shader = name => readFileSync(new URL(`../src/upscale/glsl/Anime4K_${name}.glsl`, import.meta.url), 'utf8');
const size = (width, height) => ({ width, height });
const hd = { input: size(1280, 720), target: size(1920, 1080) };
const sd = { input: size(640, 360), target: size(1280, 720) };

// Check the actual reference assets, not a second hand-written chain.
test('all 48 mpv blocks keep exact shader bodies, ordered bindings and hooks', () => {
  const files = ['Clamp_Highlights', 'Deblur_DoG', 'AutoDownscalePre_x2'];
  for (const tier of ['S', 'M']) files.push(`Restore_CNN_Soft_${tier}`, `Upscale_CNN_x2_${tier}`, `Upscale_Denoise_CNN_x2_${tier}`);
  const blocks = files.flatMap(file => {
    const source = shader(file);
    const parsed = parseMpv(source);
    for (const pass of parsed) {
      assert.ok(source.includes(pass.body));
      assert.ok(!pass.body.includes('//!'));
      assert.match(pass.body, /vec4 hook\(\)/);
    }
    return parsed;
  });
  assert.equal(blocks.length, 48);
  assert.equal(blocks.filter(b => b.hook === 'PREKERNEL').length, 1);
  assert.deepEqual(blocks[0].bind, ['HOOKED']);
  assert.match(blocks[0].body, /MAIN_texOff/);
  assert.throws(() => parseMpv('//!HOOK CHROMA\nvec4 hook() {}'), /Invalid mpv pass/);
  assert.throws(() => buildMpvGraph('s', hd, ['//!HOOK MAIN\r\n//!BIND missing\r\nvec4 hook() {}']), /Unbound/);
});

test('Lite is a single native pass; original DoG remains independently plannable', () => {
  const lite = buildGraph('lite', hd);
  assert.deepEqual(lite.target, hd.input);
  assert.deepEqual(lite.slots, []);
  assert.equal(lite.passes.length, 1);
  assert.equal(lite.passes[0].output, -2);
  assert.deepEqual(lite.passes[0].bindings, { HOOKED: -1 });
  assert.match(lite.passes[0].body, /#define NOISE_THRESHOLD 0\.001/);
  const raw = buildMpvGraph('lite', hd, [shader('Deblur_DoG')]);
  assert.equal(raw.passes.length, 4);
  assert.equal(raw.slots.length, 3);
  const [luma, horizontal, vertical, apply] = raw.passes;
  assert.equal(vertical.bindings.MMKERNEL, horizontal.output);
  assert.notEqual(vertical.output, horizontal.output);
  assert.deepEqual(apply.bindings, { HOOKED: -1, LINELUMA: luma.output, MMKERNEL: vertical.output });
});

for (const tier of ['s', 'm', 'high']) {
  test(`${tier}: 1.2x on either axis skips CNN upscaling; 600px switches from C to B`, () => {
    const model = tier === 's' ? '(S)' : '(M)';
    for (const target of [hd.input, size(1536, 864), size(1537, 864), size(1536, 865)]) {
      const graph = buildGraph(tier, { input: hd.input, target });
      assert.deepEqual(graph.target, hd.input);
      assert.ok(graph.passes.some(p => p.desc.includes(`Restore-CNN-Soft-${model}`)));
      assert.ok(!graph.passes.some(p => /Upscale|Downscale/.test(p.desc)));
      assert.ok(graph.slots.every(s => s.format === 'rgba16f'));
    }
    const low = buildGraph(tier, sd);
    assert.ok(low.passes.some(p => p.desc.includes(`Upscale-Denoise-CNN-x2-${model}`)));
    assert.ok(!low.passes.some(p => /Restore|Downscale/.test(p.desc)));
    const boundary = buildGraph(tier, { input: size(600, 800), target: size(900, 1200) });
    assert.ok(boundary.passes.some(p => p.desc.includes(`Upscale-CNN-x2-${model}`)));
    assert.ok(boundary.passes.some(p => p.desc.includes(`Restore-CNN-Soft-${model}`)));
  });

  test(`${tier}: last use protects long-lived statistics and skip connections without feedback`, () => {
    const { passes, slots, target } = buildGraph(tier, hd);
    const clamp = passes.find(p => p.desc.endsWith('-Clamp'));
    const down = passes.find(p => p.desc.endsWith('-AutoDownscalePre-x2'));
    const depth = passes.find(p => p.desc.endsWith('-Depth-to-Space'));
    assert.deepEqual(target, hd.target);
    assert.equal(passes.at(-1).output, -2);
    assert.deepEqual(slots[depth.output], { ...size(2560, 1440), format: 'rgba8' });
    assert.deepEqual(down.bindings, { HOOKED: depth.output, NATIVE: -1 });
    assert.deepEqual(clamp.bindings, { HOOKED: down.output, STATSMAX: passes[1].output });
    assert.equal(passes.filter(p => p.output === passes[1].output).length, 1);
    assert.equal(slots.length, { s: 6, m: 12, high: 13 }[tier]);
    for (const pass of passes) {
      const reads = Object.values(pass.bindings);
      assert.ok(!reads.includes(pass.output));
      assert.equal(new Set(reads).size, reads.length);
      if (pass.output === -2) continue;
      const slot = slots[pass.output];
      assert.equal(slot.width, pass.width);
      assert.equal(slot.height, pass.height);
      assert.equal(slot.format, pass.width > hd.input.width ? 'rgba8' : 'rgba16f');
    }
    if (tier === 'high') {
      const sharp = passes.at(-1);
      assert.match(sharp.desc, /Deblur-DoG-Fused$/);
      assert.deepEqual(sharp.bindings, { HOOKED: clamp.output });
      assert.equal(sharp.width, target.width);
      assert.equal(sharp.height, target.height);
    } else assert.equal(clamp.output, -2);
  });
}

test('original WHEN conditions skip at 1.2x and avoid a redundant downscale at exactly 2x', () => {
  const chain = [shader('Upscale_CNN_x2_S'), shader('AutoDownscalePre_x2')];
  const atThreshold = buildMpvGraph('s', { input: hd.input, target: size(1536, 864) }, chain);
  assert.deepEqual(atThreshold.passes.map(p => p.desc), ['Copy']);
  assert.equal(buildMpvGraph('s', sd, chain).passes.length, 5);
  assert.equal(buildMpvGraph('s', hd, chain).passes.length, 6);
});

// Use a controllable fence so these lifecycle regressions run without a browser/GPU.
function fixture(complete = true) {
  const live = new Set();
  const canvas = new EventTarget();
  const gl = {
    NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 1, TIMEOUT_EXPIRED: 2, ALREADY_SIGNALED: 3, WAIT_FAILED: 4,
    MAX_TEXTURE_SIZE: 5, RENDERER: 6, TEXTURE0: 7,
    get drawingBufferWidth() { return canvas.width; }, get drawingBufferHeight() { return canvas.height; },
    getExtension: name => name === 'EXT_color_buffer_float' ? {} : null,
    getParameter: name => name === gl.MAX_TEXTURE_SIZE ? 4096 : 'SwiftShader',
    checkFramebufferStatus: () => complete ? gl.FRAMEBUFFER_COMPLETE : 0,
    getError: () => gl.NO_ERROR, isContextLost: () => false, getProgramParameter: () => true,
    getUniformLocation: () => null, polls: 0,
    clientWaitSync(_sync, flags, timeout) {
      assert.equal(flags, 0);
      assert.equal(timeout, 0);
      return ++this.polls === 1 ? this.TIMEOUT_EXPIRED : this.ALREADY_SIGNALED;
    },
  };
  for (const kind of ['Texture', 'Framebuffer', 'Shader', 'Program', 'Sync']) {
    gl[kind === 'Sync' ? 'fenceSync' : `create${kind}`] = () => { const obj = { kind }; live.add(obj); return obj; };
    gl[`delete${kind}`] = obj => assert.ok(live.delete(obj));
  }
  for (const method of ['disable', 'bindTexture', 'texStorage2D', 'texParameteri', 'bindFramebuffer', 'framebufferTexture2D',
    'shaderSource', 'compileShader', 'attachShader', 'linkProgram', 'useProgram', 'uniform1i', 'activeTexture', 'texSubImage2D',
    'viewport', 'drawArrays', 'flush']) gl[method] = () => {};
  canvas.getContext = name => name === 'webgl2' ? gl : null;
  return { canvas, gl, live };
}

test('WebGL2 reuses the context, waits asynchronously, cancels on loss and releases everything', async () => {
  const { gl, canvas, live } = fixture();
  let losses = 0;
  const { signal } = new AbortController();
  const renderer = await createWebGL(canvas, () => { losses++; }, signal);
  assert.equal(renderer.float16, true);
  assert.equal(renderer.software, true);
  assert.equal(live.size, 0);
  await renderer.prepare(buildGraph('m', hd), signal);
  assert.equal(canvas.width, hd.target.width);
  await assert.rejects(renderer.draw({ videoWidth: 640, videoHeight: 360 }), /size changed/);
  const frame = renderer.draw(hd.input);
  assert.equal(gl.polls, 0);
  await assert.rejects(renderer.draw({}), /not ready/);
  await frame;
  assert.equal(gl.polls, 2);
  await renderer.prepare(buildGraph('lite', hd), signal);
  assert.equal(canvas.width, hd.input.width);
  assert.equal(live.size, 2);
  const pending = renderer.draw(hd.input);
  canvas.dispatchEvent(new Event('webglcontextlost'));
  canvas.dispatchEvent(new Event('webglcontextlost'));
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(losses, 1);
  renderer.destroy();
  renderer.destroy();
  assert.equal(live.size, 0);
});

test('an incomplete float FBO still permits Lite; aborting compile and destroying a draw release resources', async () => {
  const { gl, canvas, live } = fixture(false);
  const original = gl.getExtension;
  gl.getExtension = name => name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 10 } : original(name);
  const { signal } = new AbortController();
  const renderer = await createWebGL(canvas, () => assert.fail('Unexpected loss'), signal);
  assert.equal(renderer.float16, false);
  assert.equal(live.size, 0);
  await assert.rejects(renderer.prepare(buildGraph('s', sd), signal), /RGBA16F/);
  const abort = new AbortController();
  const lite = buildGraph('lite', sd);
  const compiling = renderer.prepare(lite, abort.signal);
  abort.abort();
  await assert.rejects(compiling, { name: 'AbortError' });
  assert.equal(live.size, 0);
  await renderer.prepare(lite, signal);
  const flight = renderer.draw(sd.input);
  renderer.destroy();
  await assert.rejects(flight, { name: 'AbortError' });
  assert.equal(live.size, 0);
});
