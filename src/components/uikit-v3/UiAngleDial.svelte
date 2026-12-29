<script lang="ts">
  import { onDestroy } from 'svelte';
  import { iconRotateCcw } from './icons';
  import { uiMotionEnabled } from '../../utils/ui-motion';

  let {
    label,
    description = '',
    value,
    defaultValue = 180,
    disabled = false,
    onChange,
    onDragStateChange,
  }: {
    label: string;
    description?: string;
    value: number;
    defaultValue?: number;
    disabled?: boolean;
    onChange: (angle: number) => void;
    onDragStateChange?: (dragging: boolean) => void;
  } = $props();

  let dialEl = $state<HTMLDivElement | null>(null);
  let dragging = $state(false);
  let resetRaf: number | null = null;

  const normalized = $derived(((Math.round(value) % 360) + 360) % 360);
  const resetLabel = $derived(`Сбросить «${label}» до ${defaultValue}°`);

  const TICKS = [0, 45, 90, 135, 180, 225, 270, 315];

  function cancelResetAnim() {
    if (resetRaf !== null) {
      cancelAnimationFrame(resetRaf);
      resetRaf = null;
    }
  }

  function smoothReset() {
    cancelResetAnim();
    const from = normalized;
    const to = ((Math.round(defaultValue) % 360) + 360) % 360;
    if (from === to) return;
    if (!uiMotionEnabled()) {
      onChange(to);
      return;
    }
    // Кратчайшая дуга по кругу (-180..+180)
    const delta = ((to - from + 540) % 360) - 180;
    const startedAt = performance.now();
    const duration = 340;
    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = t < 1 ? (((Math.round(from + delta * eased) % 360) + 360) % 360) : to;
      onChange(next);
      if (t < 1) {
        resetRaf = requestAnimationFrame(step);
      } else {
        resetRaf = null;
      }
    };
    resetRaf = requestAnimationFrame(step);
  }

  function updateFromPointer(e: PointerEvent) {
    if (!dialEl || disabled) return;
    cancelResetAnim();
    const rect = dialEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    // 0° = вверх (12 часов), по часовой стрелке — совпадает с CSS linear-gradient(<angle>deg)
    let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    if (e.shiftKey) {
      deg = Math.round(deg / 15) * 15;
    } else {
      deg = Math.round(deg);
    }
    deg = ((deg % 360) + 360) % 360;
    if (deg !== normalized) onChange(deg);
  }

  function onPointerDown(e: PointerEvent) {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    onDragStateChange?.(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updateFromPointer(e);
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    updateFromPointer(e);
  }

  function onPointerUp(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    onDragStateChange?.(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  onDestroy(() => {
    cancelResetAnim();
    if (dragging) {
      dragging = false;
      onDragStateChange?.(false);
    }
  });

  function onWheel(e: WheelEvent) {
    if (disabled) return;
    e.preventDefault();
    const step = e.shiftKey ? 15 : 5;
    const dir = e.deltaY > 0 ? 1 : -1;
    const next = (((normalized + dir * step) % 360) + 360) % 360;
    onChange(next);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (disabled) return;
    const step = e.shiftKey ? 15 : 5;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange((normalized + step) % 360);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange((normalized - step + 360) % 360);
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(defaultValue);
    }
  }
</script>

<div data-ukv3="UiAngleDial" class="ui-setting-control angle-dial-row" class:angle-dial-row--disabled={disabled}>
  <div class="angle-dial-row__copy">
    <span class="ui-setting-control__label">{label}</span>
    {#if description}
      <span class="angle-dial-row__desc">{description}</span>
    {/if}
    <span class="ui-setting-control__value">{normalized}°</span>
  </div>

  <div class="angle-dial-row__right">
    <div
      bind:this={dialEl}
      class="angle-dial"
      class:angle-dial--dragging={dragging}
      role="slider"
      tabindex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={normalized}
      aria-valuetext={`${normalized} градусов`}
      aria-disabled={disabled}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
      onwheel={onWheel}
      onkeydown={onKeyDown}
    >
      <svg class="angle-dial__svg" viewBox="0 0 64 64" aria-hidden="true">
        <circle class="angle-dial__ring" cx="32" cy="32" r="27" />
        {#each TICKS as deg (deg)}
          <line
            class="angle-dial__tick"
            x1="32"
            y1="9"
            x2="32"
            y2="13.5"
            transform={`rotate(${deg} 32 32)`}
          />
        {/each}
        <g class="angle-dial__hand" transform={`rotate(${normalized} 32 32)`}>
          <line class="angle-dial__arm" x1="32" y1="32" x2="32" y2="8" />
          <circle class="angle-dial__knob" cx="32" cy="7.5" r="4.8" />
        </g>
        <circle class="angle-dial__center" cx="32" cy="32" r="4" />
      </svg>
    </div>

    <button
      type="button"
      class="angle-dial-row__reset"
      aria-label={resetLabel}
      title={resetLabel}
      disabled={disabled || normalized === defaultValue}
      onclick={smoothReset}
    >
      {@html iconRotateCcw(16)}
    </button>
  </div>
</div>

<style>
  .angle-dial-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .angle-dial-row--disabled {
    opacity: 0.5;
  }

  .angle-dial-row__copy {
    display: grid;
    gap: 0.18rem;
    min-width: 0;
  }

  .angle-dial-row__desc {
    font-size: 0.74rem;
    line-height: 1.35;
    color: var(--color-text-muted);
  }

  .angle-dial-row__right {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    flex-shrink: 0;
  }

  .angle-dial {
    position: relative;
    width: 56px;
    height: 56px;
    border-radius: var(--ui-radius-sm);
    cursor: grab;
    touch-action: none;
    user-select: none;
    outline: none;
  }

  .angle-dial--dragging {
    cursor: grabbing;
  }

  .angle-dial:focus-visible {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 65%, transparent);
  }

  .angle-dial__svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .angle-dial__ring {
    fill: color-mix(in srgb, var(--color-surface) 82%, var(--color-bg));
    stroke: color-mix(in srgb, var(--color-text) 24%, transparent);
    stroke-width: 4.5;
    transition: stroke 0.16s ease;
  }

  .angle-dial:hover .angle-dial__ring,
  .angle-dial--dragging .angle-dial__ring {
    stroke: color-mix(in srgb, var(--color-text) 36%, transparent);
  }

  .angle-dial__tick {
    stroke: color-mix(in srgb, var(--color-text) 34%, transparent);
    stroke-width: 2;
    stroke-linecap: round;
  }

  .angle-dial__arm {
    stroke: var(--color-accent);
    stroke-width: 3;
    stroke-linecap: round;
  }

  .angle-dial__knob {
    fill: var(--color-accent);
    stroke: color-mix(in srgb, var(--color-bg) 55%, transparent);
    stroke-width: 1.2;
  }

  .angle-dial__center {
    fill: var(--color-accent);
  }

  .angle-dial-row__reset {
    display: grid;
    flex: 0 0 auto;
    width: 2rem;
    height: 2.5rem;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: var(--ui-fg-muted);
    cursor: pointer;
  }

  .angle-dial-row__reset:hover:not(:disabled) {
    background: var(--ui-hover-bg);
    color: var(--ui-text);
  }

  .angle-dial-row__reset:disabled {
    opacity: 0.35;
    cursor: default;
  }
</style>
