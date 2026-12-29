import type { Dimensions, Graph, Pass, Size, Slot, Tier } from './types';
import clamp from './glsl/Anime4K_Clamp_Highlights.glsl?raw';
import downscale from './glsl/Anime4K_AutoDownscalePre_x2.glsl?raw';
import deblur from './glsl/Anime4K_Deblur_DoG.glsl?raw';
import restoreS from './glsl/Anime4K_Restore_CNN_Soft_S.glsl?raw';
import restoreM from './glsl/Anime4K_Restore_CNN_Soft_M.glsl?raw';
import upscaleS from './glsl/Anime4K_Upscale_CNN_x2_S.glsl?raw';
import upscaleM from './glsl/Anime4K_Upscale_CNN_x2_M.glsl?raw';
import denoiseS from './glsl/Anime4K_Upscale_Denoise_CNN_x2_S.glsl?raw';
import denoiseM from './glsl/Anime4K_Upscale_Denoise_CNN_x2_M.glsl?raw';

interface Shader {
  desc: string;
  hook: 'MAIN' | 'PREKERNEL';
  bind: string[];
  save: string;
  when?: string;
  width?: string;
  height?: string;
  body: string;
}

/** Parse the mpv subset used by the bundled shaders. Keep all GLSL, including macros. */
export function parseMpv(source: string): Shader[] {
  const headers = [...source.matchAll(/^(?:\/\/!.*(?:\r?\n|$))+/gm)];
  if (!headers.length) throw new Error('Empty mpv shader');
  return headers.map((header, i) => {
    const fields = new Map<string, string>();
    const bind: string[] = [];
    for (const line of header[0].trim().split(/\r?\n/)) {
      const [, key, value] = /^\/\/!([A-Z]+)\s+(.+)$/.exec(line.trim()) ?? [];
      if (key === 'BIND') bind.push(value);
      else if (['DESC', 'HOOK', 'WHEN', 'SAVE', 'WIDTH', 'HEIGHT', 'COMPONENTS'].includes(key) && !fields.has(key)) {
        fields.set(key, value);
      } else throw new Error(`Unsupported mpv directive: ${line}`);
    }
    const hook = fields.get('HOOK');
    const desc = fields.get('DESC') ?? `Pass ${i}`;
    const body = source.slice(header.index + header[0].length, headers[i + 1]?.index).trim();
    if ((hook !== 'MAIN' && hook !== 'PREKERNEL') || !body) throw new Error(`Invalid mpv pass: ${desc}`);
    return {
      desc, hook, bind, body, save: fields.get('SAVE') ?? 'HOOKED',
      when: fields.get('WHEN'), width: fields.get('WIDTH'), height: fields.get('HEIGHT'),
    };
  });
}

function evaluate(expression: string, size: (name: string) => Size): number {
  const stack: number[] = [];
  for (const token of expression.split(/\s+/)) {
    const ref = /^(\w+)\.([wh])$/.exec(token);
    if (ref) stack.push(size(ref[1])[ref[2] === 'w' ? 'width' : 'height']);
    else if (Number.isFinite(Number(token))) stack.push(Number(token));
    else {
      const b = stack.pop();
      const a = stack.pop();
      if (a === undefined || b === undefined) throw new Error(`Invalid mpv expression: ${expression}`);
      switch (token) {
        case '*': stack.push(a * b); break;
        case '/': stack.push(a / b); break;
        case '+': stack.push(a + b); break;
        case '-': stack.push(a - b); break;
        case '<': stack.push(Number(a < b)); break;
        case '>': stack.push(Number(a > b)); break;
        case '=': stack.push(Number(a === b)); break;
        default: throw new Error(`Unknown mpv operator: ${token}`);
      }
    }
  }
  if (stack.length !== 1 || !Number.isFinite(stack[0])) throw new Error(`Invalid mpv expression: ${expression}`);
  return stack[0];
}

const isMain = (name: string) => name === 'MAIN' || name === 'HOOKED' || name === 'PREKERNEL';

/** First resolve named images to producing pass indices; then assign physical slots. */
function plan(tier: Tier, { input, target }: Dimensions, shaders: Shader[]): Graph {
  const passes: Pass[] = [];
  const named = new Map([['NATIVE', -1]]);
  const formats: Slot['format'][] = [];
  const lastUse: number[] = [];
  let main = -1;
  function image(name: string) {
    const index = isMain(name) ? main : named.get(name);
    if (index === undefined) throw new Error(`Unbound mpv texture: ${name}`);
    return index;
  }
  function size(name: string): Size {
    if (name === 'OUTPUT') return target;
    return passes[image(name)] ?? input;
  }
  function add(shader: Shader) {
    if (shader.when && !evaluate(shader.when, size)) return;
    const index = passes.length;
    const bindings: Record<string, number> = {};
    for (const name of shader.bind) {
      const source = image(name);
      bindings[name] = source;
      if (source >= 0) lastUse[source] = index;
    }
    const width = shader.width ? Math.round(evaluate(shader.width, size)) : size('HOOKED').width;
    const height = shader.height ? Math.round(evaluate(shader.height, size)) : size('HOOKED').height;
    if (width <= 0 || height <= 0) throw new Error(`Invalid size for ${shader.desc}`);
    const replacesMain = isMain(shader.save);
    if (replacesMain) main = index;
    else named.set(shader.save, index);
    // CNN features are signed; only enlarged color images can be quantized safely.
    formats.push(replacesMain && width * height > input.width * input.height ? 'rgba8' : 'rgba16f');
    lastUse.push(index);
    passes.push({ desc: shader.desc, body: shader.body, bindings, width, height, output: index });
  }
  // Clamp captures statistics at native size, but applies them *after* the MAIN chain.
  for (const stage of ['MAIN', 'PREKERNEL']) {
    for (const shader of shaders) if (shader.hook === stage) add(shader);
  }
  if (main === -1 || main !== passes.length - 1) {
    add({ desc: 'Copy', hook: 'MAIN', bind: ['HOOKED'], save: 'MAIN', body: 'vec4 hook() { return HOOKED_tex(HOOKED_pos); }' });
  }

  const slots: Slot[] = [];
  const busyThrough: number[] = [];
  passes.forEach((pass, index) => {
    for (const [name, source] of Object.entries(pass.bindings)) {
      if (source >= 0) pass.bindings[name] = passes[source].output;
    }
    if (index === main) {
      pass.output = -2;
      return;
    }
    const { width, height } = pass;
    const format = formats[index];
    // A read on this very pass still counts as live: never sample a render target.
    let slot = slots.findIndex((s, j) => busyThrough[j] < index && s.format === format && s.width === width && s.height === height);
    if (slot < 0) slot = slots.push({ width, height, format }) - 1;
    busyThrough[slot] = lastUse[index];
    pass.output = slot;
  });
  const { width, height } = passes[main];
  return { tier, input, target: { width, height }, passes, slots };
}

/** WebGL2-only reference path for checking the original four-pass Deblur_DoG.
 *  Runtime renderers share buildGraph; arbitrary mpv hook bodies have no WGSL translation. */
export function buildMpvGraph(tier: Tier, dims: Dimensions, sources: string[]): Graph {
  return plan(tier, dims, sources.flatMap(parseMpv));
}

// Fuse the two separable Gaussian passes and the 3x3 min/max into the luma/apply
// pass. Keep the strength and threshold definitions from bloc97's original (MIT).
const dogParams = parseMpv(deblur)[3].body.match(/^#define \w+ [\d.]+/gm)?.join('\n');
const fusedDoG = parseMpv(`//!DESC Anime4K-v3.2-Deblur-DoG-Fused
//!HOOK PREKERNEL
//!BIND HOOKED
${dogParams}
vec4 hook() {
    const float w[5] = float[5](0.06136, 0.24477, 0.38774, 0.24477, 0.06136);
    const vec3 luma = vec3(0.299, 0.587, 0.114);
    vec3 rgb = HOOKED_tex(HOOKED_pos).rgb;
    float center = dot(rgb, luma);
    float lo = center, hi = center, blur = 0.0;
    for (int y = -2; y <= 2; ++y) {
        float row = 0.0;
        for (int x = -2; x <= 2; ++x) {
            float v = x == 0 && y == 0 ? center : dot(HOOKED_texOff(vec2(x, y)).rgb, luma);
            row += v * w[x + 2];
            if (abs(x) <= 1 && abs(y) <= 1) {
                lo = min(lo, v);
                hi = max(hi, v);
            }
        }
        blur += row * w[y + 2];
    }
    float c = (center - blur) * STRENGTH;
    float span = BLUR_THRESHOLD - NOISE_THRESHOLD;
    if (abs(c) > NOISE_THRESHOLD) {
        c = sign(c) * (pow((abs(c) - NOISE_THRESHOLD) / span, BLUR_CURVE) * span + NOISE_THRESHOLD);
    }
    return vec4(rgb + (clamp(center + c, lo, hi) - center), 1.0);
}`);

const weights = {
  s: { restore: parseMpv(restoreS), upscale: parseMpv(upscaleS), denoise: parseMpv(denoiseS) },
  m: { restore: parseMpv(restoreM), upscale: parseMpv(upscaleM), denoise: parseMpv(denoiseM) },
};
const highlights = parseMpv(clamp);
const down = parseMpv(downscale);

export function buildGraph(tier: Tier, dims: Dimensions): Graph {
  if (tier === 'lite') return plan(tier, dims, fusedDoG);
  const { input, target } = dims;
  const { restore, upscale, denoise } = weights[tier === 's' ? 's' : 'm'];
  const chain = [...highlights];
  if (target.width / input.width > 1.2 && target.height / input.height > 1.2) {
    if (Math.min(input.width, input.height) < 600) chain.push(...denoise);
    else chain.push(...restore, ...upscale);
    chain.push(...down);
  } else chain.push(...restore);
  if (tier === 'high') chain.push(...fusedDoG);
  return plan(tier, dims, chain);
}
