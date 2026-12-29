<script lang="ts">
  import { iconEye, iconEyeOff } from './icons';
  import { tick } from 'svelte';

  type HintTone = 'default' | 'error' | 'ok';

  type Props = {
    label: string;
    value?: string;
    type?: 'text' | 'email' | 'password' | 'url' | 'search';
    autocomplete?: import('svelte/elements').HTMLInputAttributes['autocomplete'];
    inputmode?: 'text' | 'email' | 'numeric' | 'tel' | 'url' | 'search' | 'none' | 'decimal';
    name?: string;
    maxlength?: number;
    required?: boolean;
    disabled?: boolean;
    /** Показать кнопку показать/скрыть пароль */
    revealable?: boolean;
    multiline?: boolean;
    rows?: number;
    /** TV: клавиатура только по OK/клику, не при фокусе пульта */
    tvImeLock?: boolean;
    hint?: string;
    hintTone?: HintTone;
    error?: boolean;
    spellcheck?: boolean;
    id?: string;
    class?: string;
    oninput?: (e: Event) => void;
    onkeydown?: (e: KeyboardEvent) => void;
  };

  let {
    label,
    value = $bindable(''),
    type = 'text',
    autocomplete,
    inputmode,
    name,
    maxlength,
    required = false,
    disabled = false,
    revealable = false,
    multiline = false,
    rows = 4,
    hint = '',
    hintTone = 'default',
    error = false,
    spellcheck = true,
    id = `ui-field-${Math.random().toString(36).slice(2, 9)}`,
    class: className = '',
    oninput,
    onkeydown,
    tvImeLock = false,
  }: Props = $props();

  let focused = $state(false);
  let revealed = $state(false);
  let imeOpen = $state(false);
  let inputEl = $state<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const locked = $derived(tvImeLock && !imeOpen && !disabled);

  const floated = $derived(focused || String(value ?? '').length > 0);
  const inputType = $derived(
    revealable ? (revealed ? 'text' : 'password') : type,
  );
  const hintId = $derived(hint ? `${id}-hint` : undefined);

  async function openIme() {
    if (disabled || !tvImeLock) return;
    imeOpen = true;
    focused = true;
    await tick();
    inputEl?.focus();
  }

  function onInputFocus() {
    if (tvImeLock && !imeOpen) {
      inputEl?.blur();
      const hit = inputEl
        ?.closest('.ui-input-field')
        ?.querySelector('.ui-input-field__ime-hit');
      if (hit instanceof HTMLElement) hit.focus();
      return;
    }
    focused = true;
  }

  function onInputBlur() {
    focused = false;
    if (tvImeLock) imeOpen = false;
  }

  function onInvalid(e: Event) {
    if (!tvImeLock) return;
    e.preventDefault();
    void openIme();
  }
</script>

<div data-ukv3="UiInput"
  class="ui-input-wrap {className}"
  class:ui-input-wrap--tv-lock={tvImeLock}
  class:ui-input-wrap--ime-closed={locked}
>
  <div
    class="ui-input-field"
    class:ui-input-field--focused={focused}
    class:ui-input-field--floated={floated}
    class:ui-input-field--disabled={disabled}
    class:ui-input-field--revealable={revealable}
    class:ui-input-field--error={error}
    class:ui-input-field--multiline={multiline}
    class:ui-input-field--tv-lock={locked}
  >
    {#if locked}
      <button
        type="button"
        class="ui-input-field__ime-hit"
        aria-label={`${label}. Нажмите OK, чтобы ввести`}
        onfocus={() => { focused = true; }}
        onblur={() => { focused = false; }}
        onclick={() => { void openIme(); }}
      ></button>
    {/if}
    {#if multiline}
      <textarea
        bind:this={inputEl}
        {id}
        class="ui-input-field__input ui-input-field__input--area"
        {rows}
        {name}
        {maxlength}
        {required}
        {disabled}
        {spellcheck}
        readonly={locked || undefined}
        tabindex={locked ? -1 : undefined}
        data-tv-ime-lock={locked ? '' : undefined}
        aria-invalid={error || undefined}
        aria-describedby={hintId}
        bind:value
        onfocus={onInputFocus}
        onblur={onInputBlur}
        oninvalid={onInvalid}
        oninput={oninput}
        {onkeydown}
      ></textarea>
    {:else}
      <input
        bind:this={inputEl}
        {id}
        class="ui-input-field__input"
        type={inputType}
        autocomplete={autocomplete}
        inputmode={locked ? 'none' : inputmode}
        {name}
        {maxlength}
        {required}
        {disabled}
        {spellcheck}
        readonly={locked || undefined}
        tabindex={locked ? -1 : undefined}
        data-tv-ime-lock={locked ? '' : undefined}
        aria-invalid={error || undefined}
        aria-describedby={hintId}
        bind:value
        onfocus={onInputFocus}
        onblur={onInputBlur}
        oninvalid={onInvalid}
        oninput={oninput}
        {onkeydown}
      />
    {/if}
    <label class="ui-input-field__label" for={id}>{label}</label>
    {#if revealable}
      <button
        type="button"
        class="ui-input-field__reveal"
        tabindex="-1"
        disabled={disabled}
        aria-label={revealed ? 'Скрыть пароль' : 'Показать пароль'}
        onclick={() => { revealed = !revealed; }}
      >
        {@html revealed ? iconEyeOff(18) : iconEye(18)}
      </button>
    {/if}
  </div>

  {#if hint}
    <p
      id={hintId}
      class="ui-input-field__hint"
      class:ui-input-field__hint--error={hintTone === 'error'}
      class:ui-input-field__hint--ok={hintTone === 'ok'}
      role="status"
    >
      {hint}
    </p>
  {/if}
</div>
