<script lang="ts">
  const id = $props.id();
  let {
    label, value, min = 0, max = 100, step = 1, suffix = '',
    disabled = false, onChange, class: className = '',
  }: {
    label: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    suffix?: string;
    disabled?: boolean;
    onChange: (value: number) => void;
    class?: string;
  } = $props();

  const fraction = $derived(max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0);
</script>

<div data-ukv3="UiSlider" class={className} class:disabled>
  <label for={id}>
    {label}
    <span aria-hidden="true">{value}{suffix}</span>
  </label>
  <input
    type="range"
    {id}
    {min}
    {max}
    {step}
    {value}
    {disabled}
    aria-label={label}
    aria-valuetext="{value}{suffix}"
    style:--fill="{fraction * 100}%"
    oninput={(e) => onChange(e.currentTarget.valueAsNumber)}
  />
</div>

<style lang="scss">
  div { min-width: 0; color: var(--ui-text); }
  label { display: flex; justify-content: space-between; gap: 0.75rem; align-items: baseline; }
  span { font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .disabled { opacity: 0.5; }

  input {
    display: block;
    appearance: none;
    margin: 0;
    width: 100%;
    min-width: 0;
    height: var(--ui-target);
    border: none;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    accent-color: var(--ui-accent);
    cursor: pointer;
    touch-action: pan-y;

    &:disabled { cursor: not-allowed; }
  }

  @mixin track {
    height: 6px;
    border: none;
    border-radius: var(--ui-radius-xs);
    background: linear-gradient(to right,
      var(--ui-accent) var(--fill),
      color-mix(in srgb, var(--ui-text) 20%, var(--ui-surface-2)) var(--fill));
  }

  @mixin thumb {
    width: 16px;
    height: 22px;
    border: none;
    border-radius: var(--ui-radius-xs);
    background-color: var(--ui-accent);
    box-shadow: var(--ui-shadow);
  }

  input::-webkit-slider-runnable-track { @include track; }
  input::-moz-range-track { @include track; }

  input::-webkit-slider-thumb {
    @include thumb;
    appearance: none;
    margin-top: -8px;
  }

  input::-moz-range-thumb { @include thumb; }

  @media (forced-colors: active) {
    input { appearance: auto; }
    input::-webkit-slider-thumb { appearance: auto; margin: 0; }
  }
</style>
