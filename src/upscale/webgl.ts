import type { CreateRenderer, Pass, Size, Slot } from './types';

const vertexSource = `#version 300 es
out vec2 uv;
void main() {
    vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
    uv = corner;
}`;

function fragmentSource(pass: Pass) {
  // Uploaded DOM pixels and all intermediate rows use a top-left origin. Flip
  // only at presentation so CNN offsets and depth-to-space keep their order.
  const names = Object.keys(pass.bindings);
  const macros = names.map((name, unit) => {
    const aliases = [name];
    if (name === 'HOOKED' && !names.includes('MAIN')) aliases.push('MAIN');
    if (name === 'MAIN' && !names.includes('HOOKED')) aliases.push('HOOKED');
    return `uniform sampler2D src${unit};\n` + aliases.map(alias => `
#define ${alias}_pos a4k_pos
#define ${alias}_size vec2(textureSize(src${unit}, 0))
#define ${alias}_pt (1.0 / ${alias}_size)
#define ${alias}_tex(p) texture(src${unit}, (p))
#define ${alias}_texOff(d) ${alias}_tex(a4k_pos + (d) * ${alias}_pt)`).join('\n');
  });
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
#define a4k_pos ${pass.output === -2 ? 'vec2(uv.x, 1.0 - uv.y)' : 'uv'}
${macros.join('\n')}
${pass.body}
void main() { color = hook(); ${pass.output === -2 ? 'color.a = 1.0;' : ''} }`;
}

interface DrawPass extends Size {
  program: WebGLProgram;
  framebuffer: WebGLFramebuffer | null;
  inputs: WebGLTexture[];
}

function required<T>(value: T | null): T {
  if (!value) throw new Error('WebGL2 resource creation failed');
  return value;
}

const aborted = () => new DOMException('WebGL2 rendering stopped', 'AbortError');

export const createWebGL: CreateRenderer = async (canvas, onLost, signal) => {
  if (signal.aborted) throw aborted();
  const gl = required(canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false,
  }));
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) || 'WebGL2');
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const textures: WebGLTexture[] = [];
  const frames: WebGLFramebuffer[] = [];
  const programs: WebGLProgram[] = [];
  let draws: DrawPass[] = [];
  let input: Size;
  let busy = false;
  let disposed = false;
  let lost = false;
  let cancelWait: (() => void) | undefined;

  function release() {
    draws = [];
    gl.useProgram(null);
    for (const program of programs) gl.deleteProgram(program);
    for (const frame of frames) gl.deleteFramebuffer(frame);
    for (const texture of textures) gl.deleteTexture(texture);
    programs.length = frames.length = textures.length = 0;
  }

  function handleLoss(event?: Event) {
    event?.preventDefault();
    if (disposed || lost) return;
    lost = true;
    cancelWait?.();
    onLost();
  }

  function check(signal?: AbortSignal) {
    if (disposed || signal?.aborted) throw aborted();
    if (gl.isContextLost()) handleLoss();
    if (lost) throw new Error('WebGL2 context lost');
  }

  function checkError() {
    const error = gl.getError();
    if (error !== gl.NO_ERROR) throw new Error(`WebGL2 error 0x${error.toString(16)}`);
  }

  // WebGL sync objects cannot signal until control returns to the browser. Poll
  // with zero timeout in separate tasks; never block playback with gl.finish().
  function waitUntil(ready: () => boolean, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      function finish(error?: unknown) {
        clearTimeout(timer);
        cancelWait = undefined;
        signal?.removeEventListener('abort', cancel);
        if (error) reject(error);
        else resolve();
      }
      function cancel() { finish(aborted()); }
      function poll() {
        try {
          check(signal);
          if (ready()) finish();
          else timer = setTimeout(poll, 1);
        } catch (error) { finish(error); }
      }
      cancelWait = cancel;
      signal?.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(poll, 0);
    });
  }

  function allocate({ width, height, format }: Slot, renderTarget: boolean) {
    const texture = required(gl.createTexture());
    textures.push(texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format === 'rgba16f' ? gl.RGBA16F : gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (!renderTarget) return;
    const frame = required(gl.createFramebuffer());
    frames.push(frame);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(`Incomplete ${format} framebuffer (${width}x${height})`);
    }
  }

  let float16 = false;
  if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
    try {
      allocate({ width: 4, height: 4, format: 'rgba16f' }, true);
      checkError();
      float16 = true;
    } catch {
      // Lite has no intermediate targets and still works on an RGBA8-only GPU.
      gl.getError();
    } finally { release(); }
  }
  gl.disable(gl.DITHER);
  check(signal);
  canvas.addEventListener('webglcontextlost', handleLoss);

  return {
    backend: 'webgl2', gpu, maxTextureSize, float16,
    software: /swiftshader|llvmpipe|softpipe|microsoft basic render driver|software rasterizer/i.test(gpu),

    async prepare(graph, signal) {
      check(signal);
      if (busy) throw new Error('WebGL2 renderer busy');
      busy = true;
      const shaders: WebGLShader[] = [];
      function compile(type: number, source: string) {
        const shader = required(gl.createShader(type));
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        return shader;
      }
      try {
        release();
        if (!float16 && graph.slots.some(slot => slot.format === 'rgba16f')) throw new Error('RGBA16F unavailable');
        input = graph.input;
        const { width, height } = graph.target;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) throw new Error('WebGL2 drawing buffer unavailable');
        // Texture zero is the upload (-1); physical graph slots follow in order.
        allocate({ ...graph.input, format: 'rgba8' }, false);
        for (const slot of graph.slots) allocate(slot, true);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        checkError();

        const vertex = compile(gl.VERTEX_SHADER, vertexSource);
        for (const pass of graph.passes) {
          const program = required(gl.createProgram());
          programs.push(program);
          gl.attachShader(program, vertex);
          gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource(pass)));
          gl.linkProgram(program);
        }
        if (parallel) {
          await waitUntil(() => programs.every(program => gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)), signal);
          check(signal);
        }
        draws = graph.passes.map((pass, index) => {
          const program = programs[index];
          if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const diagnostics = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(shaders[index + 1])];
            throw new Error(`${pass.desc}: ${diagnostics.filter(Boolean).join(' ')}`);
          }
          gl.useProgram(program);
          const inputs = Object.values(pass.bindings).map((slot, unit) => {
            gl.uniform1i(gl.getUniformLocation(program, `src${unit}`), unit);
            return textures[slot + 1];
          });
          return { program, inputs, framebuffer: pass.output === -2 ? null : frames[pass.output], width: pass.width, height: pass.height };
        });
        checkError();
      } catch (error) {
        release();
        throw error;
      } finally {
        for (const shader of shaders) gl.deleteShader(shader);
        busy = false;
      }
    },

    async draw(source) {
      check();
      if (busy || !draws.length) throw new Error('WebGL2 renderer not ready');
      const width = 'videoWidth' in source ? source.videoWidth : source.width;
      const height = 'videoHeight' in source ? source.videoHeight : source.height;
      if (width !== input.width || height !== input.height) throw new Error('WebGL2 input size changed');
      busy = true;
      let fence: WebGLSync | null = null;
      try {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, textures[0]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
        for (const pass of draws) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, pass.framebuffer);
          gl.viewport(0, 0, pass.width, pass.height);
          gl.useProgram(pass.program);
          for (let unit = 0; unit < pass.inputs.length; unit++) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, pass.inputs[unit]);
          }
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        const sync = required(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
        fence = sync;
        gl.flush();
        await waitUntil(() => {
          const result = gl.clientWaitSync(sync, 0, 0);
          if (result === gl.WAIT_FAILED) throw new Error('WebGL2 fence failed');
          return result === gl.ALREADY_SIGNALED || result === gl.CONDITION_SATISFIED;
        });
        check();
        checkError();
      } finally {
        if (fence) gl.deleteSync(fence);
        busy = false;
      }
    },

    destroy() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', handleLoss);
      cancelWait?.();
      release();
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
};
