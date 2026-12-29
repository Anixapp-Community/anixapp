<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { iconRotateCcw } from './icons';
  import { uiMotionEnabled } from '../../utils/ui-motion';

  let {
    label,
    value,
    valueText,
    min = 0,
    max,
    defaultValue,
    defaultText,
    displayValue,
    parseValue,
    disabled = false,
    onChange,
    onCommit,
    onDragStateChange,
  }: {
    label: string;
    value: number;
    valueText: string;
    min?: number;
    max: number;
    defaultValue: number;
    defaultText: string;
    /** Реальное число для ручного ввода, если value — индекс (например, зум). */
    displayValue?: number;
    /** Преобразование введённого числа в значение слайдера. */
    parseValue?: (raw: number) => number;
    disabled?: boolean;
    onChange: (value: number) => void;
    onCommit?: (value: number) => void;
    onDragStateChange?: (dragging: boolean) => void;
  } = $props();

  const fraction = (position: number) => max > min ? (position - min) / (max - min) : 0;
  const resetLabel = $derived(`Сбросить «${label}» до ${defaultText}`);

  let resetRaf: number | null = null;
  let dragging = false;
  let editing = $state(false);
  let draft = $state('');
  let editInputEl = $state<HTMLInputElement | null>(null);

  async function beginInlineEdit(event?: MouseEvent) {
    if (disabled) return;
    event?.preventDefault();
    event?.stopPropagation();
    cancelResetAnim();
    endDrag();
    draft = String(displayValue ?? value);
    editing = true;
    await tick();
    editInputEl?.focus();
    editInputEl?.select();
  }

  function commitInlineEdit() {
    if (!editing) return;
    editing = false;
    const cleaned = draft.trim().replace(',', '.').replace(/[^0-9.-]/g, '');
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return;
    const next = parseValue
      ? parseValue(parsed)
      : Math.max(min, Math.min(max, Math.round(parsed)));
    if (!Number.isFinite(next)) return;
    onChange(next);
    onCommit?.(next);
  }

  function cancelInlineEdit() {
    editing = false;
  }

  function onEditKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitInlineEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelInlineEdit();
    }
  }

  function endDrag() {
    if (!dragging) return;
    dragging = false;
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    window.removeEventListener('blur', endDrag);
    onDragStateChange?.(false);
  }

  function startDrag(event: PointerEvent) {
    if (disabled || event.button !== 0 || !onDragStateChange) return;
    if (dragging) return;
    dragging = true;
    onDragStateChange(true);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    window.addEventListener('blur', endDrag);
  }

  onDestroy(() => {
    cancelResetAnim();
    endDrag();
  });

  function cancelResetAnim() {
    if (resetRaf !== null) {
      cancelAnimationFrame(resetRaf);
      resetRaf = null;
    }
  }

  function smoothReset() {
    cancelResetAnim();
    const from = value;
    const to = defaultValue;
    if (from === to) return;
    if (!uiMotionEnabled()) {
      onChange(to);
      onCommit?.(to);
      return;
    }
    const startedAt = performance.now();
    const duration = 300;
    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = t < 1 ? Math.round(from + (to - from) * eased) : to;
      onChange(next);
      if (t < 1) {
        resetRaf = requestAnimationFrame(step);
      } else {
        resetRaf = null;
        onCommit?.(to);
      }
    };
    resetRaf = requestAnimationFrame(step);
  }
</script>

<div data-ukv3="UiSettingsSlider" class="ui-setting-control settings-slider" class:settings-slider--disabled={disabled}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="settings-slider__label" ondblclick={beginInlineEdit}>
    <span class="settings-slider__copy">
      <span class="ui-setting-control__label">{label}</span>
      {#if editing}
        <input
          bind:this={editInputEl}
          type="text"
          inputmode="numeric"
          class="settings-slider__inline-input"
          aria-label={`Ввести значение для «${label}»`}
          bind:value={draft}
          onkeydown={onEditKeydown}
          onblur={commitInlineEdit}
          onclick={(e) => e.stopPropagation()}
        />
      {:else}
        <span
          class="ui-setting-control__value settings-slider__value"
          aria-hidden="true"
          title="Двойной клик для ввода числа"
        >{valueText}</span>
      {/if}
    </span>
    <span class="settings-slider__track" style:--slider-fill={fraction(value)} style:--slider-default={fraction(defaultValue)}>
      <input
        type="range"
        {min}
        {max}
        {value}
        {disabled}
        aria-label={label}
        aria-valuetext={valueText}
        onpointerdown={startDrag}
        ondblclick={beginInlineEdit}
        oninput={(event) => {
          cancelResetAnim();
          onChange(event.currentTarget.valueAsNumber);
        }}
        onchange={(event) => {
          cancelResetAnim();
          onCommit?.(event.currentTarget.valueAsNumber);
        }}
      />
    </span>
  </div>
  <button
    type="button"
    class="settings-slider__reset"
    aria-label={resetLabel}
    title={resetLabel}
    disabled={disabled || value === defaultValue}
    onclick={smoothReset}
  >
    {@html iconRotateCcw(16)}
  </button>
</div>

<style>
  .settings-slider {
    --slider-thumb: 0.85rem;
    --slider-height: 2.5rem;
    --slider-accent: var(--ui-accent);
    gap: 0.45rem;
  }

  .settings-slider__label {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) minmax(5rem, 1.35fr);
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .settings-slider--disabled .settings-slider__label {
    opacity: 0.5;
  }

  .settings-slider__track input:disabled {
    cursor: default;
  }

  .settings-slider__copy {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }

  .settings-slider__value {
    justify-self: start;
    cursor: text;
    border-radius: var(--ui-radius-xs);
    transition: color 0.14s ease;
  }

  .settings-slider__value:hover {
    color: var(--ui-text);
  }

  .settings-slider__inline-input {
    width: 4.8rem;
    max-width: 100%;
    height: 1.35rem;
    padding: 0 0.35rem;
    border: none;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-chrome-bg);
    color: var(--ui-text);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    outline: none;
  }

  .settings-slider__track {
    position: relative;
    display: block;
    height: var(--slider-height);
    overflow: hidden;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-chrome-bg);
  }

  .settings-slider__track::before {
    position: absolute;
    inset: 0 auto 0 0;
    width: calc(var(--slider-thumb) / 2 + (100% - var(--slider-thumb)) * var(--slider-fill));
    background: color-mix(in srgb, var(--slider-accent) 35%, transparent);
    content: '';
    pointer-events: none;
  }

  .settings-slider__track::after {
    position: absolute;
    top: 50%;
    left: calc(var(--slider-thumb) / 2 + (100% - var(--slider-thumb)) * var(--slider-default));
    width: 2px;
    height: 0.65rem;
    border-radius: 2px;
    background: var(--ui-fg-muted);
    transform: translate(-50%, -50%);
    content: '';
    pointer-events: none;
  }

  .settings-slider__track input {
    position: relative;
    z-index: 1;
    display: block;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    appearance: none;
    background: transparent;
    cursor: ew-resize;
  }

  .settings-slider__track input:focus-visible {
    outline: 2px solid var(--slider-accent);
    outline-offset: -2px;
    border-radius: inherit;
  }

  .settings-slider__track input::-webkit-slider-runnable-track {
    height: var(--slider-height);
    background: transparent;
  }

  .settings-slider__track input::-webkit-slider-thumb {
    width: var(--slider-thumb);
    height: calc(var(--slider-height) - 0.45rem);
    margin-top: 0.225rem;
    border: 0;
    border-radius: var(--ui-radius-xs);
    appearance: none;
    background: var(--slider-accent);
  }

  .settings-slider__track input::-moz-range-track {
    height: var(--slider-height);
    background: transparent;
  }

  .settings-slider__track input::-moz-range-thumb {
    width: var(--slider-thumb);
    height: calc(var(--slider-height) - 0.45rem);
    border: 0;
    border-radius: var(--ui-radius-xs);
    background: var(--slider-accent);
  }

  .settings-slider__reset {
    display: grid;
    flex: 0 0 auto;
    width: 2rem;
    height: var(--slider-height);
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: var(--ui-fg-muted);
    cursor: pointer;
  }

  .settings-slider__reset:hover:not(:disabled) {
    background: var(--ui-hover-bg);
    color: var(--ui-text);
  }

  .settings-slider__reset:focus-visible {
    outline: 2px solid var(--slider-accent);
    outline-offset: -2px;
  }

  .settings-slider__reset:disabled {
    opacity: 0.35;
    cursor: default;
  }
</style>
