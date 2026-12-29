<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { hardware } from '../../../upscale/policy';
  import { loadDeviceProfile, recheckDevice, upscaleStatus } from '../../../upscale/status.svelte';
  import type { Model } from '../../../upscale/types';
  import { ANIME4K_TARGET_RES, VIDEO_MODELS, type VideoEnhancement } from '../core/anime4k-presets';

  let { enhancement, onChange, qualities, currentQuality, onchangeQuality }: {
    enhancement: VideoEnhancement;
    onChange: (value: VideoEnhancement) => void;
    qualities?: string[];
    currentQuality?: string;
    onchangeQuality?: (quality: string) => void;
  } = $props();

  const group = $props.id();
  const modes = VIDEO_MODELS.filter(option => option.id !== 'off');
  const mobile = hardware().mobile;
  let expanded = $state(false);
  let armed = $state(false);
  let controls = $state<HTMLElement>();
  const enabled = $derived(enhancement.model !== 'off');
  const auto = $derived(enhancement.model === 'auto');
  // While choosing a manual mode the checkbox can unlock the list, but Auto stays protected.
  const unlocked = $derived(auto ? armed : enhancement.unlocked);
  const selected = $derived(modes.find(option => option.id === enhancement.model));
  const active = $derived(modes.find(option => option.id === upscaleStatus.active));
  const caption = $derived.by(() => {
    if (!enabled) return 'Чётче линии и детали';
    if (upscaleStatus.busy) return 'Проверяем устройство…';
    if (upscaleStatus.message) return upscaleStatus.message;
    if (!qualities || !active) return selected?.hint;
    const { inputHeight, targetHeight } = upscaleStatus;
    const size = active.id !== 'lite' && targetHeight > inputHeight ? `${inputHeight}p → ${targetHeight}p` : 'Чётче линии';
    return auto ? `${active.label} · ${size}` : size;
  });

  function restricted(model: Model) {
    if (model === 'off' || model === 'auto') return false;
    return upscaleStatus.models[model].status === 'unavailable' || (mobile && model === 'high');
  }

  function choose(model: Model) {
    const manual = model !== 'off' && model !== 'auto';
    onChange({ ...enhancement, model, unlocked: manual && unlocked });
    armed = false;
    if (!manual) expanded = false;
    else if (qualities) void revealControls();
  }

  function changeProtection(checked: boolean) {
    if (auto) armed = checked;
    else if (!checked) choose('auto');
    else onChange({ ...enhancement, unlocked: checked });
  }

  function toggleModes() {
    expanded = !expanded;
    if (!expanded) armed = false;
    else void revealControls();
  }

  async function revealControls() {
    await tick();
    controls?.scrollIntoView({ block: 'nearest' });
  }

  $effect(() => {
    if (!expanded || !enabled) return;
    void upscaleStatus.revision;
    untrack(() => { void loadDeviceProfile(); });
  });
</script>

<div class="quality-picker" class:in-settings={!qualities}>
  {#if qualities?.length}
    <fieldset class="streams" aria-label="Качество видео">
      {#each qualities as q (q)}
        <label class="stream" class:chosen={currentQuality === q}>
          <input type="radio" name="{group}-quality" value={q} checked={currentQuality === q} onchange={() => onchangeQuality?.(q)} />
          {q === 'auto' ? 'Авто' : /^\d+$/.test(q) ? `${q}p` : q}
          {#if currentQuality === q}
            <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
          {/if}
        </label>
      {/each}
    </fieldset>
  {/if}

  <div class="enhancement">
    <label class="summary uiv2-toggle">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M13 2a10 10 0 0 1 0 20z" />
        {#each [4, 8, 12, 16, 20] as y (y)}<circle cx="9" cy={y} r="1.45" />{/each}
        {#each [7, 12, 17] as y (y)}<circle cx="5" cy={y} r="1.05" />{/each}
        <circle cx="1.8" cy="12" r=".75" />
      </svg>
      <span class="copy">
        <span>Улучшение качества</span>
        <span class="hint" role="status">{caption}</span>
      </span>
      <input type="checkbox" role="switch" aria-label="Улучшение качества" checked={enabled}
        onchange={(e) => choose(e.currentTarget.checked ? 'auto' : 'off')} />
      <span class="uiv2-toggle__ui" aria-hidden="true"></span>
    </label>

    {#if enabled}
      <button type="button" class="mode" aria-expanded={expanded} onclick={toggleModes}>
        Режим
        <span>{selected?.label}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {#if expanded}
        <div class="controls" bind:this={controls}>
          <fieldset class="modes" aria-label="Режим улучшения">
            {#each modes as option (option.id)}
              {@const disabled = !unlocked && restricted(option.id)}
              <label class:chosen={enhancement.model === option.id} class:disabled title={disabled ? 'Ограничено защитой' : option.hint}>
                <input type="radio" name="{group}-mode" value={option.id} checked={enhancement.model === option.id}
                  {disabled} onchange={() => choose(option.id)} />
                {option.label}
              </label>
            {/each}
          </fieldset>
          <label class="protection">
            <input type="checkbox" checked={unlocked} aria-label="Снять защиту" aria-describedby="{group}-risk"
              onchange={(e) => changeProtection(e.currentTarget.checked)} />
            <span class="copy">
              Снять защиту
              <span class="hint" id="{group}-risk">В ручном режиме возможны нагрев и рывки.</span>
            </span>
          </label>
          {#if !auto && enhancement.model !== 'lite'}
            <fieldset class="limits">
              <legend>Предел разрешения</legend>
              {#each ANIME4K_TARGET_RES as res (res.id)}
                <label class:chosen={enhancement.target === res.id}>
                  <input type="radio" name="{group}-target" value={res.id} checked={enhancement.target === res.id}
                    onchange={() => onChange({ ...enhancement, target: res.id })} />
                  {res.label}
                </label>
              {/each}
            </fieldset>
          {/if}
          {#if !qualities || upscaleStatus.message}
            <button type="button" class="recheck" disabled={upscaleStatus.busy} onclick={() => void recheckDevice()}>Проверить устройство</button>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .quality-picker {
    min-height: 0;
    font-size: 0.875rem;
    font-weight: 550;
    line-height: 1.35;
    color: inherit;
  }
  :global(.uiv2-popup-menu__panel--sub-wide):has(> .quality-picker) {
    width: min(19rem, calc(100vw - 16px));
    max-width: calc(100vw - 16px);
    max-height: min(36rem, calc(100vh - 16px));
  }
  :global(.uiv2-popup-menu__panel) > .quality-picker {
    padding: 0.15rem 0.4rem;
    font-size: 0.8125rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--uiv2-border-subtle) transparent;
  }
  fieldset, button {
    margin: 0;
    padding: 0;
    min-width: 0;
    background: none;
    border: 0;
    color: inherit;
    font: inherit;
  }
  fieldset { display: grid; gap: 2px; }
  button, label {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-height: 2.25rem;
    cursor: pointer;
    border-radius: 0.55rem;
  }
  .streams { margin-bottom: 0.5rem; }
  .stream, .enhancement { background: color-mix(in srgb, currentColor 5%, transparent); }
  .stream {
    justify-content: space-between;
    padding: 0 0.85rem;
    border-radius: 4px;
    font-variant-numeric: tabular-nums;
  }
  .stream:first-child { border-top-left-radius: 0.75rem; border-top-right-radius: 0.75rem; }
  .stream:last-child { border-bottom-left-radius: 0.75rem; border-bottom-right-radius: 0.75rem; }
  .enhancement { border-radius: 0.75rem; }
  .in-settings .enhancement { background: none; }
  .summary.uiv2-toggle { display: flex; gap: 0.65rem; padding: 0.75rem; border-radius: inherit; }
  .summary svg, .summary .uiv2-toggle__ui { flex: none; }
  .copy { flex: 1; display: grid; gap: 0.12rem; min-width: 0; }
  .hint, legend { color: var(--uiv2-fg-soft); font-size: 0.78rem; font-weight: 400; }
  .mode {
    width: calc(100% - 1rem);
    margin: 0 0.5rem;
    padding: 0.25rem 0.35rem;
    gap: 0.35rem;
    border-top: 1px solid var(--uiv2-border-subtle);
    border-radius: 0;
  }
  .mode span { margin-left: auto; color: var(--uiv2-fg-soft); }
  .stream svg, .mode svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .mode[aria-expanded=true] svg { transform: rotate(180deg); }
  .controls { padding: 0.3rem 0.6rem 0.6rem; }
  .modes { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .modes label:first-child { grid-column: 1 / -1; }
  .limits { margin-top: 0.6rem; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  legend { margin-bottom: 0.3rem; }
  fieldset label { position: relative; }
  /* Keep the native controls and full row hit areas available for keyboard and spatial navigation. */
  fieldset input, .summary.uiv2-toggle input {
    appearance: none;
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    /* The gamepad focus surface belongs to the label, not this overlay. */
    background-color: transparent !important;
    border: 0;
    border-radius: inherit;
    margin: 0;
    cursor: inherit;
    opacity: 1;
    clip: auto;
    pointer-events: auto;
  }
  .modes label, .limits label {
    justify-content: center;
    background: color-mix(in srgb, currentColor 4%, transparent);
  }
  fieldset label.chosen { color: var(--uikit-v2-accent); background: var(--uiv2-choice-on-bg); }
  .disabled { opacity: 0.45; cursor: not-allowed; }
  .protection { padding: 0.65rem 0.2rem 0.2rem; align-items: flex-start; }
  .protection input { margin: 0.1rem 0 0; width: 1rem; height: 1rem; flex: none; cursor: pointer; accent-color: var(--uikit-v2-accent); }
  .recheck { color: var(--uikit-v2-accent); padding: 0 0.25rem; }
  button:focus-visible, fieldset label:has(input:focus-visible), .protection:has(input:focus-visible),
  :global(html.input-nav-active) label:focus-within {
    outline: 2px solid var(--uikit-v2-accent) !important;
    outline-offset: -2px !important;
  }
  @media (pointer: coarse), (max-width: 900px) {
    button, label { min-height: 44px; }
  }
  @media (max-height: 520px) and (min-width: 420px) {
    .modes { grid-template-columns: repeat(6, minmax(0, 1fr)); }
    .modes label:nth-child(-n+3) { grid-column: span 2; }
    .modes label:nth-child(n+4) { grid-column: span 3; }
    .protection { padding-top: 0.45rem; }
    .controls { padding-block: 0.1rem 0.25rem; }
  }
  @media (hover: hover) and (pointer: fine) {
    fieldset label:not(.chosen, .disabled):hover, .summary:hover { background: var(--uiv2-choice-hover); }
    .mode:hover span, .recheck:hover { color: var(--uikit-v2-accent); }
  }
</style>
