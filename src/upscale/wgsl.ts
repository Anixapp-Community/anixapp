import type { Pass } from './types';

// Both the upload and mpv's offsets use top-left coordinates. Only clip space has Y up.
const screen = `
struct Screen {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn vertex(@builtin(vertex_index) i: u32) -> Screen {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Screen(vec4f(uv * vec2f(2, -2) + vec2f(-1, 1), 0, 1), uv);
}
fn luma(c: vec4f) -> f32 { return dot(c.rgb, vec3f(0.299, 0.587, 0.114)); }
`;

type Texture = (name: string) => string;

// Only the two convolution forms in the bundled bloc97 shaders are accepted:
// go_N(dx,dy) is a 3x3 tap; g_N is a 1x1 tap in M's seven-map projection.
function convolution({ body, desc }: Pass, texture: Texture): string {
  const macros = new Map<string, { src: string; split: boolean; negative: boolean }>();
  for (const [line, key, name] of body.matchAll(/^#define (go?_\d+).*?(\w+)_tex(?:Off)?\(/gm)) {
    macros.set(key, { src: texture(name), split: line.includes('max('), negative: line.includes('max(-') });
  }
  const terms = /mat4\(([^)]+)\) \* (go?_\d+)(?:\((-?[01])\.0, (-?[01])\.0\))?;/g;
  const samples = new Map<string, string>();
  const sums: string[] = [];
  for (const [, weights, key, x, y] of body.matchAll(terms)) {
    const macro = macros.get(key);
    if (!macro || weights.split(',').length !== 16) throw new Error(`Invalid Anime4K tap: ${desc}`);
    const { src, split, negative } = macro;
    const coords = x === undefined ? 'p' : `clamp(p + vec2i(${x}, ${y}), vec2i(0), last)`;
    const load = `textureLoad(${src}, ${coords}, 0)`;
    // The positive and negative ReLUs must see the very same signed fp16 texel.
    const tap = samples.get(load) ?? `tap${samples.size}`;
    samples.set(load, tap);
    const feature = split ? `max(${negative ? '-' : ''}${tap}, vec4f(0))` : tap;
    // GLSL and WGSL matrix constructors are both column-major. Keep the literal
    // coefficients (including exponents) and the original accumulation order.
    sums.push(`result += mat4x4f(${weights}) * ${feature};`);
  }
  const bias = body.match(/result \+= vec4\(([^)]+)\);/)?.[1];
  const source = macros.get('go_0')?.src;
  const expected = desc.endsWith('x56') ? 14 : desc.endsWith('x8') ? 18 : 9;
  if (!bias || sums.length !== expected || (expected !== 14 && !source)) {
    throw new Error(`Invalid Anime4K convolution: ${desc}`);
  }
  const residual = body.includes('return result + MAIN_tex') ? ` + textureLoad(${texture('MAIN')}, p, 0)` : '';
  return `
    ${source ? `let last = vec2i(textureDimensions(${source})) - vec2i(1);` : ''}
    ${Array.from(samples, ([load, tap]) => `let ${tap} = ${load};`).join('\n    ')}
    var result = vec4f(0);
    ${sums.join('\n    ')}
    result += vec4f(${bias});
    return result${residual};`;
}

// Fuse Deblur_DoG's luma, horizontal/vertical Gaussian and application passes.
// The local extrema use the inner 3x3 only, not the full blur footprint.
function deblur(src: string, body: string): string {
  const params = new Map(Array.from(body.matchAll(/^#define (\w+) ([\d.]+)/gm), m => [m[1], m[2]]));
  const strength = params.get('STRENGTH');
  const curve = params.get('BLUR_CURVE');
  const threshold = params.get('BLUR_THRESHOLD');
  const noise = params.get('NOISE_THRESHOLD');
  if (!strength || !curve || !threshold || !noise) throw new Error('Invalid Anime4K DoG parameters');
  return `
    let last = vec2i(textureDimensions(${src})) - vec2i(1);
    let weights = array<f32, 5>(0.06136, 0.24477, 0.38774, 0.24477, 0.06136);
    let center = textureLoad(${src}, p, 0);
    let lum = luma(center);
    var lo = lum;
    var hi = lum;
    var blur = 0.0;
    for (var y = -2; y <= 2; y++) {
      var row = 0.0;
      for (var x = -2; x <= 2; x++) {
        var v = lum;
        if (x != 0 || y != 0) {
          v = luma(textureLoad(${src}, clamp(p + vec2i(x, y), vec2i(0), last), 0));
        }
        row += v * weights[x + 2];
        if (abs(x) <= 1 && abs(y) <= 1) { lo = min(lo, v); hi = max(hi, v); }
      }
      blur += row * weights[y + 2];
    }
    let span = ${threshold} - ${noise};
    var delta = (lum - blur) * ${strength};
    if (abs(delta) > ${noise}) {
      delta = sign(delta) * (pow((abs(delta) - ${noise}) / span, ${curve}) * span + ${noise});
    }
    return vec4f(center.rgb + vec3f(clamp(lum + delta, lo, hi) - lum), 1);`;
}

function fragment(pass: Pass, texture: Texture, sample: Texture): string {
  const { desc, bindings } = pass;
  if (desc.includes('-Conv-')) return convolution(pass, texture);
  if (desc.endsWith('-Deblur-DoG-Fused')) return deblur(texture('HOOKED'), pass.body);
  if (desc.endsWith('-Depth-to-Space')) {
    return `
      let channel = (p.y & 1) * 2 + (p.x & 1);
      let detail = textureLoad(${texture('conv2d_last_tf')}, p / 2, 0)[channel];
      return ${sample('MAIN')} + vec4f(detail);`;
  }
  if (desc.endsWith('-De-Ring-Compute-Statistics')) {
    const vertical = 'STATSMAX' in bindings;
    const src = texture(vertical ? 'STATSMAX' : 'HOOKED');
    return `
      let last = vec2i(textureDimensions(${src})) - vec2i(1);
      var peak = 0.0;
      for (var i = -2; i <= 2; i++) {
        let q = clamp(p + vec2i(${vertical ? '0, i' : 'i, 0'}), vec2i(0), last);
        let v = textureLoad(${src}, q, 0);
        peak = max(peak, ${vertical ? 'v.x' : 'luma(v)'});
      }
      return vec4f(peak, 0, 0, 0);`;
  }
  if (desc.endsWith('-De-Ring-Clamp')) {
    // PREKERNEL runs after upscaling. STATSMAX is still at native resolution.
    return `
      let c = textureLoad(${texture('HOOKED')}, p, 0);
      let limit = ${sample('STATSMAX')}.x;
      return c - vec4f(max(luma(c) - limit, 0.0));`;
  }
  if (desc.endsWith('-AutoDownscalePre-x2')) return `return ${sample('HOOKED')};`;
  throw new Error(`Unsupported Anime4K pass: ${desc}`);
}

export function wgsl(pass: Pass) {
  // Auto layout includes only resources used by the entry point, not e.g. NATIVE
  // used solely in a //!WHEN expression or HOOKED in the vertical stats pass.
  const slots: number[] = [];
  const texture: Texture = name => {
    const slot = pass.bindings[name];
    if (slot === undefined) throw new Error(`Missing ${name} in ${pass.desc}`);
    let binding = slots.indexOf(slot);
    if (binding < 0) binding = slots.push(slot) - 1;
    return `tex${binding}`;
  };
  let linear = false;
  const body = fragment(pass, texture, name => {
    linear = true;
    return `textureSampleLevel(${texture(name)}, bilinear, frag.uv, 0.0)`;
  });
  const declarations = slots.map((_, i) => `@group(0) @binding(${i}) var tex${i}: texture_2d<f32>;`);
  if (linear) declarations.push(`@group(0) @binding(${slots.length}) var bilinear: sampler;`);
  const code = `${screen}
${declarations.join('\n')}
@fragment fn fragment(frag: Screen) -> @location(0) vec4f {
    let p = vec2i(frag.position.xy);
    ${body}
}`;
  return { code, slots, linear };
}
