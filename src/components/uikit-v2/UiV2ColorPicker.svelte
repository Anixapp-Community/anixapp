<script lang="ts">
  import { untrack } from 'svelte';
  interface Props {
    value: string;
    onChange: (hex: string, live?: boolean) => void;
  }

  let { value, onChange }: Props = $props();

  function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
  }

  function hexToHsv(hex: string): [number, number, number] {
    const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
    if (!m) return [218, 0.7, 1];
    const r = parseInt(m[1].slice(0, 2), 16) / 255;
    const g = parseInt(m[1].slice(2, 4), 16) / 255;
    const b = parseInt(m[1].slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d > 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return [h, s, max];
  }

  function hsvToHex(h: number, s: number, v: number): string {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const toHex = (n: number) => clamp(Math.round((n + m) * 255), 0, 255).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  const initialHex = untrack(() => value || '#4f8cff');
  const initial = hexToHsv(initialHex);
  let hue = $state(initial[0]);
  let sat = $state(initial[1]);
  let val = $state(initial[2]);
  let hexInput = $state(initialHex.toUpperCase());
  let draggingSv = $state(false);
  let draggingHue = $state(false);
  let lastSyncedHex = initialHex;

  $effect(() => {
    const next = (value || '').trim().toLowerCase();
    if (!next || next === lastSyncedHex || draggingSv || draggingHue) return;
    if (/^#[0-9a-f]{6}$/i.test(next)) {
      const [h, s, v] = hexToHsv(next);
      hue = h;
      sat = s;
      val = v;
      hexInput = next.toUpperCase();
      lastSyncedHex = next;
    }
  });

  const currentHex = $derived(hsvToHex(hue, sat, val));
  const pureHueCss = $derived(`hsl(${Math.round(hue)}, 100%, 50%)`);

  function emitColor(live: boolean) {
    const hex = hsvToHex(hue, sat, val);
    hexInput = hex.toUpperCase();
    lastSyncedHex = hex;
    onChange(hex, live);
  }

  function updateSvFromPointer(el: HTMLElement, e: PointerEvent, live: boolean) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    sat = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    val = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
    emitColor(live);
  }

  function updateHueFromPointer(el: HTMLElement, e: PointerEvent, live: boolean) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    hue = clamp(((e.clientX - rect.left) / rect.width) * 360, 0, 359.9);
    emitColor(live);
  }

  function onHexInput(e: Event) {
    const raw = (e.currentTarget as HTMLInputElement).value.trim();
    hexInput = raw.toUpperCase();
    const normalized = raw.startsWith('#') ? raw : `#${raw}`;
    if (/^#[0-9a-f]{6}$/i.test(normalized)) {
      const lower = normalized.toLowerCase();
      const [h, s, v] = hexToHsv(lower);
      hue = h;
      sat = s;
      val = v;
      lastSyncedHex = lower;
      onChange(lower, false);
    }
  }
</script>

<div class="uiv2-cp">
  <div
    class="uiv2-cp__sv"
    role="slider"
    tabindex="0"
    aria-label="Насыщенность и яркость"
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(sat * 100)}
    style={`background-color: ${pureHueCss}`}
    onpointerdown={(e) => {
      if (e.button !== 0) return;
      const el = e.currentTarget as HTMLElement;
      el.setPointerCapture(e.pointerId);
      draggingSv = true;
      updateSvFromPointer(el, e, true);
    }}
    onpointermove={(e) => {
      if (!draggingSv) return;
      updateSvFromPointer(e.currentTarget as HTMLElement, e, true);
    }}
    onpointerup={(e) => {
      if (!draggingSv) return;
      draggingSv = false;
      updateSvFromPointer(e.currentTarget as HTMLElement, e, false);
    }}
    onpointercancel={() => { draggingSv = false; }}
  >
    <div class="uiv2-cp__sv-white"></div>
    <div class="uiv2-cp__sv-black"></div>
    <div
      class="uiv2-cp__sv-thumb"
      style={`left: ${(sat * 100).toFixed(2)}%; top: ${((1 - val) * 100).toFixed(2)}%; background: ${currentHex}`}
    ></div>
  </div>

  <div
    class="uiv2-cp__hue"
    role="slider"
    tabindex="0"
    aria-label="Оттенок"
    aria-valuemin={0}
    aria-valuemax={360}
    aria-valuenow={Math.round(hue)}
    onpointerdown={(e) => {
      if (e.button !== 0) return;
      const el = e.currentTarget as HTMLElement;
      el.setPointerCapture(e.pointerId);
      draggingHue = true;
      updateHueFromPointer(el, e, true);
    }}
    onpointermove={(e) => {
      if (!draggingHue) return;
      updateHueFromPointer(e.currentTarget as HTMLElement, e, true);
    }}
    onpointerup={(e) => {
      if (!draggingHue) return;
      draggingHue = false;
      updateHueFromPointer(e.currentTarget as HTMLElement, e, false);
    }}
    onpointercancel={() => { draggingHue = false; }}
  >
    <div
      class="uiv2-cp__hue-thumb"
      style={`left: ${((hue / 360) * 100).toFixed(2)}%; background: ${pureHueCss}`}
    ></div>
  </div>

  <div class="uiv2-cp__footer">
    <span class="uiv2-cp__preview" style={`background: ${currentHex}`} aria-hidden="true"></span>
    <label class="uiv2-cp__hex-wrap">
      <span class="uiv2-cp__hex-label">HEX</span>
      <input
        type="text"
        class="uiv2-cp__hex-input"
        maxlength={7}
        spellcheck="false"
        value={hexInput}
        oninput={onHexInput}
        onblur={() => { hexInput = currentHex.toUpperCase(); }}
      />
    </label>
  </div>
</div>

<style lang="scss">
  .uiv2-cp {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding-top: 0.25rem;
    user-select: none;
  }

  .uiv2-cp__sv {
    position: relative;
    width: 100%;
    height: 132px;
    border-radius: 10px;
    overflow: hidden;
    cursor: crosshair;
    touch-action: none;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-text) 12%, transparent);
  }

  .uiv2-cp__sv-white {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, #fff 0%, rgba(255, 255, 255, 0) 100%);
    pointer-events: none;
  }

  .uiv2-cp__sv-black {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, #000 100%);
    pointer-events: none;
  }

  .uiv2-cp__sv-thumb {
    position: absolute;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    border: 2px solid #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45), 0 2px 6px rgba(0, 0, 0, 0.45);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .uiv2-cp__hue {
    position: relative;
    width: 100%;
    height: 14px;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      #ff0000 0%,
      #ffff00 17%,
      #00ff00 33%,
      #00ffff 50%,
      #0000ff 67%,
      #ff00ff 83%,
      #ff0000 100%
    );
    cursor: pointer;
    touch-action: none;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  }

  .uiv2-cp__hue-thumb {
    position: absolute;
    top: 50%;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    border: 2px solid #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.4), 0 2px 6px rgba(0, 0, 0, 0.4);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .uiv2-cp__footer {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }

  .uiv2-cp__preview {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, var(--color-text) 16%, transparent);
  }

  .uiv2-cp__hex-wrap {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex: 1;
    height: 28px;
    padding: 0 0.6rem;
    border-radius: 8px;
    background: color-mix(in srgb, var(--color-text) 5%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-text) 10%, transparent);

    &:focus-within {
      border-color: color-mix(in srgb, var(--color-accent) 55%, transparent);
    }
  }

  .uiv2-cp__hex-label {
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--color-text-muted);
  }

  .uiv2-cp__hex-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--color-text);
    font-family: var(--uikit-v2-mono, monospace);
    font-size: 0.78rem;
    outline: none;
  }
</style>
