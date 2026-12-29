import type { CreateRenderer, Graph, Pass, Size } from './types';
import { wgsl } from './wgsl';

// TypeScript's DOM lib has GPUTextureUsageFlags but omits the constants namespace.
declare const GPUTextureUsage: Readonly<Record<'COPY_SRC' | 'COPY_DST' | 'TEXTURE_BINDING' | 'RENDER_ATTACHMENT', number>>;
declare const GPUBufferUsage: Readonly<Record<'MAP_READ' | 'COPY_DST', number>>;
declare const GPUMapMode: Readonly<Record<'READ', number>>;

interface Command {
  pipeline: GPURenderPipeline;
  group: GPUBindGroup;
  target?: GPUTextureView;
}

// WebGPU reports most validation/allocation failures asynchronously rather than
// throwing. Pop both scopes before yielding: a superseding prepare must never
// capture the previous graph's errors (or vice versa).
async function checked<T>(device: GPUDevice, run: () => T | Promise<T>): Promise<T> {
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  let result: T | Promise<T>;
  try { result = run(); } catch (error) { result = Promise.reject(error); }
  const [value, validation, memory] = await Promise.all([result, device.popErrorScope(), device.popErrorScope()]);
  const error = validation ?? memory;
  if (error) throw new Error(`Anime4K WebGPU: ${error.message}`);
  return value;
}

export const createWebGPU: CreateRenderer = async (canvas, onLost, signal) => {
  signal.throwIfAborted();
  const gpu = navigator.gpu;
  const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance' });
  signal.throwIfAborted();
  if (!adapter) throw new Error('WebGPU adapter unavailable');
  const info = adapter.info;
  const name = [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(' ');
  const software = info?.isFallbackAdapter ?? (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter ?? false;
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) throw new Error('WebGPU canvas unavailable');
  const format = gpu.getPreferredCanvasFormat();
  const device = await adapter.requestDevice();
  const pipelines = new Map<string, Promise<GPURenderPipeline>>();
  const textures: GPUTexture[] = [];
  let ready: { input: GPUTexture; size: Size; commands: Command[] } | undefined;
  let pending: Promise<void> | undefined;
  let version = 0;
  let disposed = false;

  function release() {
    version++;
    ready = undefined;
    for (const texture of textures) texture.destroy();
    textures.length = 0;
  }
  const destroy = () => {
    if (disposed) return;
    disposed = true;
    release();
    pipelines.clear();
    device.onuncapturederror = null;
    try { context.unconfigure(); } finally { device.destroy(); }
  };
  function lost() {
    if (disposed) return;
    destroy();
    onLost();
  }
  void device.lost.then(lost);
  device.onuncapturederror = lost;

  // Until creation resolves, a timed-out caller has no renderer to destroy.
  let sampler: GPUSampler;
  signal.addEventListener('abort', destroy, { once: true });
  try {
    signal.throwIfAborted();
    sampler = await checked(device, () => {
      context.configure({ device, format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
      return device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    });
    signal.throwIfAborted();
    if (disposed) throw new Error('WebGPU device lost');
  } catch (error) {
    destroy();
    throw error;
  } finally {
    signal.removeEventListener('abort', destroy);
  }

  // Integer pixel coordinates and interpolated UVs keep shaders size-independent.
  // Use code, not the mpv description: multiple layers share a name but not weights.
  async function compile(pass: Pass, target: GPUTextureFormat) {
    const { code, slots, linear } = wgsl(pass);
    const key = target + code;
    let pipeline = pipelines.get(key);
    if (!pipeline) {
      const module = device.createShaderModule({ code, label: pass.desc });
      pipeline = device.createRenderPipelineAsync({
        label: pass.desc, layout: 'auto',
        vertex: { module, entryPoint: 'vertex' },
        fragment: { module, entryPoint: 'fragment', targets: [{ format: target }] },
      });
      pipelines.set(key, pipeline);
      void pipeline.catch(() => pipelines.delete(key));
    }
    return { pipeline: await pipeline, slots, linear, output: pass.output };
  }

  function allocate({ width, height }: Size, format: GPUTextureFormat, upload = false) {
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT;
    const texture = device.createTexture({
      size: [width, height], format, usage: upload ? usage | GPUTextureUsage.COPY_DST : usage,
    });
    textures.push(texture);
    return texture;
  }

  async function prepare(graph: Graph, change: AbortSignal) {
    change.throwIfAborted();
    if (disposed) throw new Error('WebGPU device lost');
    release();
    const current = version;
    function check() {
      change.throwIfAborted();
      if (version !== current) throw new DOMException('Graph superseded', 'AbortError');
    }
    const formats = graph.slots.map<GPUTextureFormat>(s => s.format === 'rgba16f' ? 'rgba16float' : 'rgba8unorm');
    try {
      const compiling = checked(device, () => Promise.all(graph.passes.map(pass =>
        compile(pass, pass.output === -2 ? format : formats[pass.output]))));
      const [stages] = await Promise.all([compiling, pending]);
      check();
      const frame = await checked(device, () => {
        const input = allocate(graph.input, 'rgba8unorm', true);
        const source = input.createView();
        const views = graph.slots.map((slot, i) => allocate(slot, formats[i]).createView());
        const commands = stages.map(({ pipeline, slots, linear, output }) => {
          const entries = slots.map<GPUBindGroupEntry>((slot, binding) => ({
            binding, resource: slot === -1 ? source : views[slot],
          }));
          if (linear) entries.push({ binding: slots.length, resource: sampler });
          const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
          return { pipeline, group, target: output === -2 ? undefined : views[output] };
        });
        return { input, size: graph.input, commands };
      });
      check();
      if (canvas.width !== graph.target.width) canvas.width = graph.target.width;
      if (canvas.height !== graph.target.height) canvas.height = graph.target.height;
      ready = frame;
    } catch (error) {
      if (current === version) release();
      throw error;
    }
  }

  const draw = (source: HTMLVideoElement | HTMLCanvasElement) => {
    if (!ready) return Promise.reject(new Error('WebGPU graph not ready'));
    if (pending) return pending;
    const { input, size, commands } = ready;
    const width = 'videoWidth' in source ? source.videoWidth : source.width;
    const height = 'videoHeight' in source ? source.videoHeight : source.height;
    if (width !== size.width || height !== size.height) return Promise.reject(new Error('WebGPU input size changed'));
    pending = checked(device, () => {
      device.queue.copyExternalImageToTexture({ source }, { texture: input }, size);
      const encoder = device.createCommandEncoder();
      for (const { pipeline, group, target } of commands) {
        const view = target ?? context.getCurrentTexture().createView();
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.draw(3);
        pass.end();
      }
      device.queue.submit([encoder.finish()]);
      return device.queue.onSubmittedWorkDone();
    }).finally(() => { pending = undefined; });
    return pending;
  };

  // Chromium can return an all-black frame from drawImage(webgpuCanvas).
  // Copy this presentation texture once on pause, never during normal playback.
  const copyStill = async (target: CanvasRenderingContext2D) => {
    const { width, height } = canvas;
    const stride = Math.ceil(width * 4 / 256) * 256;
    const buffer = device.createBuffer({ size: stride * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      await checked(device, () => {
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture: context.getCurrentTexture() }, { buffer, bytesPerRow: stride }, [width, height]);
        device.queue.submit([encoder.finish()]);
        return buffer.mapAsync(GPUMapMode.READ);
      });
      if (disposed) throw new DOMException('Aborted', 'AbortError');
      const image = target.createImageData(width, height);
      const data = image.data;
      const bytes = new Uint8Array(buffer.getMappedRange());
      for (let y = 0; y < height; y++) {
        data.set(bytes.subarray(y * stride, y * stride + width * 4), y * width * 4);
      }
      const bgra = format === 'bgra8unorm';
      for (let i = 0; i < data.length; i += 4) {
        if (bgra) {
          const blue = data[i];
          data[i] = data[i + 2];
          data[i + 2] = blue;
        }
        data[i + 3] = 255; // Match the opaque canvas even for signed filter residuals.
      }
      target.putImageData(image, 0, 0);
    } finally {
      buffer.destroy(); // Also unmaps any mapped range.
    }
  };

  return {
    backend: 'webgpu', gpu: name || 'WebGPU', software, maxTextureSize: device.limits.maxTextureDimension2D,
    // rgba16float is renderable/filterable in core WebGPU; not the optional shader-f16 feature.
    float16: true, prepare, draw, copyStill, destroy,
  };
};
