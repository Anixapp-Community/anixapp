<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';

  type Size = 'sm' | 'md' | 'lg';

  type Props = {
    /** Подпись / placeholder */
    label: string;
    value?: string;
    size?: Size;
    type?: 'text' | 'search' | 'email' | 'url' | 'password';
    name?: string;
    id?: string;
    maxlength?: number;
    autocomplete?: HTMLInputAttributes['autocomplete'];
    inputmode?: 'text' | 'email' | 'numeric' | 'tel' | 'url' | 'search' | 'none' | 'decimal';
    spellcheck?: boolean;
    disabled?: boolean;
    error?: boolean;
    class?: string;
    /** Иконка слева */
    icon?: Snippet;
    oninput?: (e: Event) => void;
    onkeydown?: (e: KeyboardEvent) => void;
  };

  let {
    label,
    value = $bindable(''),
    size = 'md',
    type = 'text',
    name,
    id = `ui-search-${Math.random().toString(36).slice(2, 9)}`,
    maxlength,
    autocomplete,
    inputmode,
    spellcheck = true,
    disabled = false,
    error = false,
    class: className = '',
    icon,
    oninput,
    onkeydown,
  }: Props = $props();

  let focused = $state(false);
</script>

<div data-ukv3="UiSearchField"
  class="ui-search-field ui-search-field--{size} {className}"
  class:ui-search-field--focused={focused}
  class:ui-search-field--disabled={disabled}
  class:ui-search-field--error={error}
  class:ui-search-field--icon={!!icon}
>
  {#if icon}
    <span class="ui-search-field__icon" aria-hidden="true">{@render icon()}</span>
  {/if}
  <input
    {id}
    {name}
    {type}
    {maxlength}
    {autocomplete}
    {inputmode}
    {disabled}
    {spellcheck}
    class="ui-search-field__input"
    bind:value
    placeholder={label}
    aria-label={label}
    aria-invalid={error || undefined}
    onfocus={() => { focused = true; }}
    onblur={() => { focused = false; }}
    {oninput}
    {onkeydown}
  />
</div>
