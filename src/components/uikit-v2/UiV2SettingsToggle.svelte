<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    description,
    checked = false,
    disabled = false,
    onChange,
    extra,
    class: className = '',
  }: {
    label: string;
    description?: string;
    checked?: boolean;
    disabled?: boolean;
    onChange: (checked: boolean) => void;
    extra?: Snippet;
    class?: string;
  } = $props();

  const id = $props.id();
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
<label
  class="uiv2-setting-control settings-toggle {className}"
  class:settings-toggle--disabled={disabled}
  role="switch"
  aria-checked={checked}
  aria-disabled={disabled || undefined}
  aria-labelledby="{id}-label"
  aria-describedby={description ? `${id}-description` : undefined}
  tabindex={disabled ? -1 : 0}
  onkeydown={(event) => {
    if (disabled) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onChange(!checked);
    }
  }}
>
  <span class="uiv2-setting-control__label">
    <span id="{id}-label">{label}</span>
    {#if description}
      <span id="{id}-description" class="uiv2-setting-control__description">{description}</span>
    {/if}
  </span>
  {#if extra}
    <span class="settings-toggle__extra" role="presentation" onclick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      {@render extra()}
    </span>
  {/if}
  <input
    type="checkbox"
    tabindex="-1"
    aria-hidden="true"
    {checked}
    {disabled}
    onchange={(event) => onChange(event.currentTarget.checked)}
  />
  <span class="settings-toggle__status" aria-hidden="true">{checked ? 'Вкл.' : 'Выкл.'}</span>
</label>

<style>
  .settings-toggle {
    position: relative;
    cursor: pointer;
    user-select: none;
  }

  .settings-toggle--disabled {
    opacity: 0.5;
    cursor: default;
  }

  .settings-toggle__extra {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
  }

  .settings-toggle input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .settings-toggle__status {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 3.5rem;
    height: 2rem;
    padding: 0 0.72rem;
    border: 0;
    border-radius: 9px;
    background: color-mix(in srgb, var(--uikit-v2-text, #fff) 7%, transparent);
    color: var(--uiv2-fg-muted);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1;
    text-align: center;
    transition: background-color 0.16s ease, color 0.16s ease, transform 0.12s ease;
  }

  .settings-toggle:hover:not(.settings-toggle--disabled) .settings-toggle__status {
    background: color-mix(in srgb, var(--uikit-v2-text, #fff) 13%, transparent);
    color: var(--uiv2-fg-strong);
  }

  .settings-toggle:active:not(.settings-toggle--disabled) .settings-toggle__status {
    transform: scale(0.96);
  }

  input:checked + .settings-toggle__status {
    background: color-mix(in srgb, var(--uikit-v2-accent) 20%, transparent);
    color: color-mix(in srgb, var(--uikit-v2-accent) 76%, var(--uikit-v2-text, #fff));
  }

  .settings-toggle:hover:not(.settings-toggle--disabled) input:checked + .settings-toggle__status {
    background: color-mix(in srgb, var(--uikit-v2-accent) 28%, transparent);
    color: color-mix(in srgb, var(--uikit-v2-accent) 60%, #fff);
  }

  .settings-toggle:focus-visible,
  .settings-toggle[data-tv-focus='true'] {
    outline: 2px solid color-mix(in srgb, var(--uikit-v2-accent) 75%, #fff);
    outline-offset: -2px;
  }

  .settings-toggle:focus-visible .settings-toggle__status,
  .settings-toggle[data-tv-focus='true'] .settings-toggle__status,
  input:focus-visible + .settings-toggle__status {
    outline: 2px solid color-mix(in srgb, var(--uikit-v2-accent) 60%, transparent);
    outline-offset: 2px;
  }
</style>
