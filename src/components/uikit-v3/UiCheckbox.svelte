<script lang="ts">
  import UiIcon from './UiIcon.svelte';

  const instance = $props.id();
  let {
    id = instance, checked = $bindable(false), disabled = false, label,
    hideLabel = false, onChange, class: className = '',
  }: {
    id?: string;
    label: string;
    checked?: boolean;
    hideLabel?: boolean;
    disabled?: boolean;
    onChange?: (checked: boolean) => void;
    class?: string;
  } = $props();
</script>

<label
  for={id}
  class="ui-checkbox {className}"
  class:ui-checkbox--disabled={disabled}
  class:icon-only={hideLabel}
  data-ukv3="UiCheckbox"
>
  <span class="box">
    <input
      type="checkbox"
      class="ui-checkbox__input ui-press"
      {id}
      {checked}
      {disabled}
      aria-label={hideLabel ? label : undefined}
      onchange={(e) => {
        checked = e.currentTarget.checked;
        onChange?.(checked);
      }}
    />
    {#if checked}
      <span class="mark" aria-hidden="true"><UiIcon name="check" size={16} /></span>
    {/if}
  </span>
  {#if !hideLabel}{label}{/if}
</label>

<style>
  label {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    min-width: var(--ui-target);
    min-height: var(--ui-target);
    color: var(--ui-text);
    cursor: pointer;
    user-select: none;
    line-height: 1.35;
  }

  .icon-only { justify-content: center; }
  .box { flex: none; display: grid; place-items: center; }
  .mark, input { grid-area: 1 / 1; }
  .mark { pointer-events: none; color: var(--ui-on-accent); z-index: 1; line-height: 0; }

  input {
    appearance: none;
    margin: 0;
    width: 1.25em;
    height: 1.25em;
    min-width: 20px;
    min-height: 20px;
    font: inherit;
    cursor: inherit;
    border: none;
    border-radius: var(--ui-radius-xs);
    background-color: color-mix(in srgb, var(--ui-text) 28%, var(--ui-surface-2));
  }

  input:checked { background-color: var(--ui-accent); }
  .ui-checkbox--disabled { opacity: 0.5; cursor: not-allowed; }

  @media (hover: hover) {
    label:not(.ui-checkbox--disabled):hover input:not(:checked) {
      background-color: color-mix(in srgb, var(--ui-accent) 42%, var(--ui-surface-2));
    }
  }

  @media (forced-colors: active) {
    input { appearance: auto; }
    .mark { display: none; }
  }
</style>
