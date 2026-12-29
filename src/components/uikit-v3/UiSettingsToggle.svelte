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

<button type="button" data-ukv3="UiSettingsToggle"
  class="ui-setting-control settings-toggle {className}"
  class:settings-toggle--disabled={disabled}
  role="switch"
  aria-checked={checked}
  {disabled}
  aria-labelledby="{id}-label"
  aria-describedby={description ? `${id}-description` : undefined}
  onclick={() => onChange(!checked)}
>
  <span class="ui-setting-control__label">
    <span id="{id}-label">{label}</span>
    {#if description}
      <span id="{id}-description" class="ui-setting-control__description">{description}</span>
    {/if}
  </span>
  {#if extra}
    <span class="settings-toggle__extra">{@render extra()}</span>
  {/if}
  <span class="settings-toggle__status" aria-hidden="true">{checked ? 'Вкл.' : 'Выкл.'}</span>
</button>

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

  .settings-toggle__status {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 3.5rem;
    height: 2rem;
    padding: 0 0.72rem;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-surface-raised);
    color: var(--ui-fg-muted);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1;
    text-align: center;
    transition: background-color 0.16s ease, color 0.16s ease, transform 220ms var(--ui-spring), border-radius 200ms var(--ui-ease);
  }

  .settings-toggle:hover:not(.settings-toggle--disabled) .settings-toggle__status {
    background: var(--ui-selected-bg);
    color: var(--ui-fg-strong);
  }

  :global(:root[data-ui-motion='1']) .settings-toggle:active:not(.settings-toggle--disabled) .settings-toggle__status {
    transform: scale(0.95);
    border-radius: calc(var(--ui-radius-sm) * 1.35);
    transition-duration: 90ms;
  }

  .settings-toggle[aria-checked='true'] .settings-toggle__status {
    background: color-mix(in srgb, var(--ui-accent) 20%, transparent);
    color: color-mix(in srgb, var(--ui-accent) 56%, var(--ui-text));
  }

  .settings-toggle[aria-checked='true']:hover:not(:disabled) .settings-toggle__status {
    background: color-mix(in srgb, var(--ui-accent) 28%, transparent);
    color: var(--ui-text);
  }

  .settings-toggle:focus-visible,
  .settings-toggle:global([data-tv-focus='true']) {
    outline: 2px solid var(--ui-accent);
    outline-offset: -2px;
  }

  .settings-toggle:focus-visible .settings-toggle__status,
  .settings-toggle:global([data-tv-focus='true']) .settings-toggle__status {
    outline: 2px solid color-mix(in srgb, var(--ui-accent) 60%, transparent);
    outline-offset: 2px;
  }
</style>
