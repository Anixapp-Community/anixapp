<script lang="ts">
  import { untrack } from 'svelte';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import { loadDeviceProfile, recheckDevice, upscaleStatus } from '../../../upscale/status.svelte';
  import type { Model } from '../../../upscale/types';
  import { ANIME4K_TARGET_RES, VIDEO_MODELS, anime4kTargetResMenuLabel, type Anime4kTargetRes } from '../core/anime4k-presets';

  let { model, target, onModel, onTarget }: {
    model: Model;
    target: Anime4kTargetRes;
    onModel: (value: Model) => void;
    onTarget: (value: Anime4kTargetRes) => void;
  } = $props();

  const group = $props.id();
  const labels = {
    unknown: 'Нет замера', excellent: 'Отлично', medium: 'Средне', heavy: 'Тяжело', unavailable: 'Недоступно',
  };
  const active = $derived(VIDEO_MODELS.find((option) => option.id === upscaleStatus.active));
  const device = $derived([upscaleStatus.backend, upscaleStatus.gpu, upscaleStatus.resolution].filter(Boolean).join(' · '));

  // В плеере этот компонент монтируется только в открытом подменю Anime4K.
  $effect(() => {
    void upscaleStatus.revision;
    untrack(() => { void loadDeviceProfile(); });
  });
</script>

<div class="picker">
  <fieldset class="models" aria-label="Модель Anime4K">
    {#each VIDEO_MODELS as option (option.id)}
      {@const rating = option.id === 'off' || option.id === 'auto' ? null : upscaleStatus.models[option.id]}
      {@const disabled = rating?.status === 'unavailable' || (option.id === 'high' && rating?.status !== 'excellent')}
      <label class="model" class:chosen={model === option.id} class:disabled>
        <input
          type="radio" name="{group}-model" value={option.id} checked={model === option.id}
          {disabled} onchange={() => onModel(option.id)}
        />
        <span class="copy">
          <span>{option.label}</span>
          <span class="hint">{option.hint}</span>
        </span>
        {#if rating}
          <span class="rating" data-status={rating.status}>
            <span class="grade">{labels[rating.status]}</span>
            {#if rating.ms !== undefined}
              <span class="time">≈{rating.ms.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} мс</span>
            {/if}
          </span>
        {:else if option.id === 'auto'}
          <span class="recommend">Рекомендуем</span>
        {/if}
      </label>
    {/each}
  </fieldset>

  <fieldset class="targets" disabled={model === 'off' || model === 'lite'}>
    <legend>Разрешение обработки</legend>
    {#each ANIME4K_TARGET_RES as res (res.id)}
      <label class:chosen={target === res.id} title={anime4kTargetResMenuLabel(res.id)}>
        <input
          type="radio" name="{group}-target" value={res.id} checked={target === res.id}
          onchange={() => onTarget(res.id)}
        />
        {res.label}
      </label>
    {/each}
  </fieldset>

  <div class="device">
    <div role="status" aria-live="polite">
      {#if active}<div>{upscaleStatus.still ? 'Стоп-кадр' : 'Сейчас'}: {active.label}</div>{/if}
      {#if device}<div class="hint">{device}</div>{/if}
      {#if upscaleStatus.message}<div>{upscaleStatus.message}</div>{/if}
    </div>
    <UiV2Button
      label={upscaleStatus.busy ? 'Проверяем…' : 'Перепроверить устройство'}
      size="sm" disabled={upscaleStatus.busy} onclick={() => void recheckDevice()}
    />
  </div>
</div>

<style>
  .picker {
    padding: 0.6rem;
    color: var(--uikit-v2-text);
    font-size: 0.875rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  :global(.uiv2-popup-menu__panel--sub-wide):has(> .picker) {
    width: min(21rem, calc(100vw - 16px));
    max-width: calc(100vw - 16px);
  }

  :global(.uiv2-popup-menu__panel) > .picker {
    padding: 0.125rem 0.4rem;
    font-size: 0.8125rem;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }

  fieldset {
    display: grid;
    min-width: 0;
    padding: 0;
    margin: 0;
    border: 0;
    gap: 0.2rem;
  }

  .models { grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr)); }

  label {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.4rem 0.5rem;
    border-radius: 0.65rem;
    cursor: pointer;
    font-weight: 500;
    min-width: 0;
  }

  .chosen { background: var(--uiv2-choice-on-bg); }
  .disabled { color: var(--uiv2-fg-muted); cursor: default; }
  .model { min-height: 2.85rem; }
  .model input { flex: none; margin: 0; accent-color: var(--uikit-v2-accent); }
  .copy { display: grid; gap: 0.1rem; min-width: 0; }
  .hint, .time { font-weight: 400; color: var(--uiv2-fg-soft); font-size: 0.75rem; }
  .rating, .recommend { margin-left: auto; font-size: 0.75rem; text-align: right; }
  .recommend { color: var(--uiv2-fg-soft); }
  .time { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .grade { display: block; white-space: nowrap; }

  .grade::before {
    content: '';
    display: inline-block;
    width: 0.45rem;
    height: 0.45rem;
    margin-right: 0.3rem;
    vertical-align: 0.05rem;
    border-radius: 50%;
    background: var(--dot, var(--uiv2-border-strong));
  }

  [data-status='excellent'] { --dot: var(--uiv2-status-good); }
  [data-status='medium'] { --dot: var(--uiv2-status-medium); }
  [data-status='heavy'] { --dot: var(--uiv2-status-bad); }

  .targets {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: 0.6rem 0.25rem;
    font-size: 0.8125rem;
  }

  legend { margin-bottom: 0.35rem; }
  .targets:disabled { opacity: 0.55; }
  .targets:disabled label { cursor: default; }
  .targets label { position: relative; justify-content: center; min-height: 2.25rem; }
  .targets input { position: absolute; opacity: 0; cursor: inherit; }
  .targets .chosen { box-shadow: inset 0 0 0 1px var(--uikit-v2-accent); }
  label:has(input:focus-visible) { outline: 2px solid var(--uikit-v2-accent); }

  .device {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 0.3rem 0.25rem;
    border-top: 1px solid var(--uiv2-border-subtle);
    font-size: 0.8125rem;
  }

  .device > div { flex: 1 1 15rem; min-width: 0; }
  .device > div:empty { display: none; }

  @media (hover: hover) and (pointer: fine) {
    label:not(.chosen, .disabled):has(input:enabled):hover { background: var(--uiv2-choice-hover); }
  }
</style>
