<script lang="ts">
  import { tick, untrack } from 'svelte';
  import UiButton from '../../../components/uikit-v3/UiButton.svelte';
  import UiCheckbox from '../../../components/uikit-v3/UiCheckbox.svelte';
  import UiIcon from '../../../components/uikit-v3/UiIcon.svelte';
  import UiScrollArea from '../../../components/uikit-v3/UiScrollArea.svelte';
  import UiToggle from '../../../components/uikit-v3/UiToggle.svelte';
  import { hardware, type Rating } from '../../../upscale/policy';
  import { loadDeviceProfile, recheckDevice, upscaleStatus } from '../../../upscale/status.svelte';
  import type { Model, Tier } from '../../../upscale/types';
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
  let controls = $state<HTMLElement>();
  const enabled = $derived(enhancement.model !== 'off');
  const auto = $derived(enhancement.model === 'auto');
  const unlocked = $derived(enabled && enhancement.unlocked);
  const selected = $derived(modes.find(option => option.id === enhancement.model));
  const active = $derived(modes.find(option => option.id === upscaleStatus.active));
  const shortGpu = $derived(cleanGpuName(upscaleStatus.gpu));
  const caption = $derived.by(() => {
    if (!enabled) return 'Чётче линии и детали';
    if (upscaleStatus.busy) return 'Проверяем устройство…';
    if (upscaleStatus.message) return upscaleStatus.message;
    if (!qualities || !active) return selected?.hint;
    const { inputHeight, targetHeight } = upscaleStatus;
    const size = active.id !== 'lite' && targetHeight > inputHeight ? `${inputHeight}p → ${targetHeight}p` : 'Чётче линии';
    return auto ? `${active.label} · ${size}` : size;
  });

  const fallbackHints: Record<Tier, string> = {
    lite: 'Без увеличения',
    s: 'Лёгкая CNN',
    m: 'Баланс CNN',
    high: 'Макс. для ПК',
  };

  function cleanGpuName(raw: string): string {
    if (!raw) return '';
    const angle = /ANGLE\s*\((?:[^,]+,\s*)?([^,(]+)/i.exec(raw);
    const cleaned = (angle?.[1] ?? raw)
      .replace(/Direct3D\d+.*$/i, '')
      .replace(/\s*\(0x[0-9a-f]+\)/gi, '')
      .trim();
    return cleaned.length > 36 ? `${cleaned.slice(0, 35)}…` : cleaned;
  }

  function tierRating(model: Model): Rating | null {
    if (model === 'off' || model === 'auto') return null;
    return upscaleStatus.models[model];
  }

  function tierStatusMeta(model: Model): { cls: string; text: string } | null {
    if (model === 'off' || model === 'auto') return null;
    const r = tierRating(model);
    if (!r) return null;
    const ms = r.ms != null ? ` · ~${Math.round(r.ms)} мс` : '';
    switch (r.status) {
      case 'excellent': return { cls: 'good', text: `Отлично${ms}` };
      case 'medium': return { cls: 'medium', text: `Средне${ms}` };
      case 'heavy': return { cls: 'bad', text: `Тяжело${ms}` };
      case 'unavailable': return { cls: 'off', text: 'Недоступно' };
      default: return { cls: 'idle', text: fallbackHints[model] };
    }
  }

  function restricted(model: Model) {
    if (model === 'off' || model === 'auto') return false;
    return upscaleStatus.models[model].status === 'unavailable' || (mobile && model === 'high');
  }

  function choose(model: Model) {
    const manual = model !== 'off' && model !== 'auto';
    onChange({ ...enhancement, model, unlocked: model !== 'off' && enhancement.unlocked });
    if (!manual) expanded = false;
    else if (qualities) void revealControls();
  }

  function changeProtection(checked: boolean) {
    onChange({ ...enhancement, unlocked: checked });
  }

  function toggleModes() {
    expanded = !expanded;
    if (expanded) void revealControls();
  }

  async function revealControls() {
    await tick();
    const target = qualities && controls?.querySelector('.limits');
    (target ?? controls)?.scrollIntoView({ block: 'nearest' });
  }

  $effect(() => {
    if (!expanded || !enabled) return;
    void upscaleStatus.revision;
    untrack(() => { void loadDeviceProfile(); });
  });
</script>

{#snippet pickerBody()}
  {#if qualities?.length}
    <fieldset class="streams" aria-label="Качество видео">
      {#each qualities as q (q)}
        <label class="stream" class:chosen={currentQuality === q} data-ukv3="UiChip">
          <input type="radio" name="{group}-quality" value={q} checked={currentQuality === q} onchange={() => onchangeQuality?.(q)} />
          {q === 'auto' ? 'Авто' : /^\d+$/.test(q) ? `${q}p` : q}
          {#if currentQuality === q}
            <UiIcon name="check" size={16} />
          {/if}
        </label>
      {/each}
    </fieldset>
  {/if}

  <div class="enhancement" data-ukv3="UiSurface">
    <div class="summary">
      <UiIcon name="contrast" size={20} />
      <span class="copy">
        <span>Улучшение качества</span>
        <span class="hint" class:warning={!!upscaleStatus.message && caption === upscaleStatus.message} role="status">{caption}</span>
      </span>
      <UiToggle
        label="Улучшение качества"
        checked={enabled}
        onChange={(checked) => choose(checked ? 'auto' : 'off')}
      />
    </div>

    {#if enabled}
      <button type="button" class="mode" aria-expanded={expanded} onclick={toggleModes}>
        Режим
        <span>{selected?.label}</span>
        <span class="mode__chev" aria-hidden="true"><UiIcon name="chevron-down" size={16} /></span>
      </button>
      {#if expanded}
        <div class="controls" bind:this={controls}>
          {#if upscaleStatus.backend || upscaleStatus.resolution}
            <div class="device-strip" aria-label="Параметры устройства">
              {#if upscaleStatus.backend}
                <span class="device-badge">{upscaleStatus.backend}</span>
              {/if}
              {#if shortGpu}
                <span class="device-gpu" title={upscaleStatus.gpu}>{shortGpu}</span>
              {/if}
              {#if upscaleStatus.resolution}
                <span class="device-res">{upscaleStatus.resolution}</span>
              {/if}
            </div>
          {/if}
          <fieldset class="modes" aria-label="Режим улучшения">
            {#each modes as option (option.id)}
              {@const disabled = !unlocked && restricted(option.id)}
              {@const meta = tierStatusMeta(option.id)}
              <label
                class:chosen={enhancement.model === option.id}
                class:disabled
                class:mode-card={!!meta}
                title={disabled ? 'Ограничено защитой' : option.hint}
                data-ukv3="UiChip"
              >
                <input type="radio" name="{group}-mode" value={option.id} checked={enhancement.model === option.id}
                  {disabled} onchange={() => choose(option.id)} />
                <span class="mode-card__title">{option.label}</span>
                {#if meta}
                  <span class="mode-card__meta mode-card__meta--{meta.cls}">
                    <span class="mode-card__dot" aria-hidden="true"></span>
                    {meta.text}
                  </span>
                {/if}
              </label>
            {/each}
          </fieldset>
          <div class="protection">
            <UiCheckbox
              label="Снять защиту"
              checked={unlocked}
              onChange={(checked) => changeProtection(checked)}
            />
            <span class="hint protection__hint" id="{group}-risk">В ручном режиме возможны нагрев и рывки.</span>
          </div>
          {#if (!auto || unlocked) && enhancement.model !== 'lite'}
            <fieldset class="limits">
              <legend>Целевое разрешение</legend>
              {#each ANIME4K_TARGET_RES as res (res.id)}
                <label class:chosen={enhancement.target === res.id} data-ukv3="UiChip">
                  <input type="radio" name="{group}-target" value={res.id} checked={enhancement.target === res.id}
                    onchange={() => onChange({ ...enhancement, target: res.id })} />
                  {res.label}
                </label>
              {/each}
            </fieldset>
          {/if}
          <div class="recheck-wrap">
            <UiButton
              label={upscaleStatus.busy ? 'Проверка…' : 'Проверить устройство'}
              size="sm"
              variant="ghost"
              disabled={upscaleStatus.busy}
              onclick={() => void recheckDevice()}
            />
          </div>
        </div>
      {/if}
    {/if}
  </div>
{/snippet}

<div class="quality-picker" class:in-settings={!qualities}>
  {#if qualities?.length}
    <UiScrollArea axis="y" class="quality-picker__scroll">
      {@render pickerBody()}
    </UiScrollArea>
  {:else}
    {@render pickerBody()}
  {/if}
</div>

<style>
  .quality-picker {
    min-height: 0;
    font-size: 0.875rem;
    font-weight: 550;
    line-height: 1.35;
    color: inherit;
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
  fieldset { display: grid; gap: 4px; }
  button, label {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-height: 2.25rem;
    cursor: pointer;
    border-radius: var(--ui-radius-sm);
  }
  .enhancement { border-radius: var(--ui-radius-md); }
  .summary { display: flex; align-items: center; gap: 0.65rem; padding: 0.75rem; border-radius: inherit; }
  .copy { flex: 1; display: grid; gap: 0.12rem; min-width: 0; }
  .hint, legend { color: var(--ui-fg-soft); font-size: 0.78rem; font-weight: 400; }
  .mode {
    width: calc(100% - 1rem);
    margin: 0 0.5rem;
    padding: 0.25rem 0.35rem;
    gap: 0.35rem;
    border-top: 1px solid var(--ui-border-subtle);
    border-radius: 0;
  }
  .mode span { margin-left: auto; color: var(--ui-fg-soft); }
  .mode__chev { display: inline-flex; flex: none; margin-left: 0; }
  .mode[aria-expanded=true] .mode__chev { transform: rotate(180deg); }
  .quality-picker :global(.quality-picker__scroll) {
    max-height: min(32rem, calc(100dvh - 120px));
  }
  .controls { padding: 0.35rem 0.6rem 0.6rem; }
  .device-strip {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.35rem 0.5rem;
    margin-bottom: 0.5rem;
    padding: 0.4rem 0.55rem;
    border-radius: var(--ui-radius-sm);
    background: color-mix(in srgb, currentColor 5%, transparent);
    font-size: 0.74rem;
    font-weight: 500;
    color: var(--ui-fg-soft);
  }
  .device-badge {
    padding: 0.1rem 0.4rem;
    border-radius: var(--ui-radius-xs);
    background: color-mix(in srgb, var(--ui-accent) 18%, transparent);
    color: var(--ui-accent);
    font-weight: 650;
  }
  .device-gpu {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .device-res {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .modes { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .modes label:first-child { grid-column: 1 / -1; }
  .mode-card {
    flex-direction: column;
    justify-content: center;
    gap: 0.15rem;
    padding: 0.45rem 0.55rem;
    text-align: center;
  }
  .mode-card__title {
    font-size: 0.84rem;
    font-weight: 600;
    line-height: 1.2;
  }
  .mode-card__meta {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    font-size: 0.7rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
    color: var(--ui-fg-soft);
  }
  .mode-card__dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: currentColor;
  }
  .mode-card__meta--good { color: var(--ui-status-good, #3ddc84); }
  .mode-card__meta--medium { color: var(--ui-status-medium, #f4c02a); }
  .mode-card__meta--bad { color: var(--ui-status-bad, #f97316); }
  .mode-card__meta--off { color: var(--ui-fg-soft); opacity: 0.65; }
  .mode-card__meta--idle { color: var(--ui-fg-soft); opacity: 0.85; }
  .limits { margin-top: 0.6rem; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  legend { margin-bottom: 0.3rem; }
  fieldset label { position: relative; }
  /* Keep the native controls and full row hit areas available for keyboard and spatial navigation. */
  fieldset input {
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
  .in-settings fieldset label.chosen { color: var(--ui-accent); background: var(--ui-choice-on-bg); }
  .disabled { opacity: 0.5; cursor: not-allowed; }
  .protection { display: grid; gap: 0.15rem; padding: 0.65rem 0.2rem 0.2rem; }
  .protection__hint { padding-left: 1.7rem; }
  .recheck-wrap { padding-top: 0.45rem; }
  .in-settings button:focus-visible, .in-settings label:has(input:focus-visible),
  :global(html.input-nav-active) .in-settings label:focus-within {
    outline: 2px solid var(--ui-accent) !important;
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
    fieldset label:not(.chosen, .disabled):hover, .summary:hover { background: var(--ui-choice-hover); }
    .mode:hover span { color: var(--ui-accent); }
  }
</style>
