<script lang="ts">
  import { tick } from 'svelte';
  import { iconArrowUp, iconLock, iconSmile } from '../../../../components/uikit-v3/icons';

  type Props = {
    value: string;
    disabled?: boolean;
    disabledPlaceholder?: string;
    maxLength?: number;
    emotesOpen?: boolean;
    errorText?: string | null;
    typing?: string;
    oninput: (value: string, cursor: number) => void;
    oncursor: (cursor: number) => void;
    onsubmit: () => void;
    onkeydown: (e: KeyboardEvent) => void;
    onblur: () => void;
    ontoggleEmotes: () => void;
  };

  let {
    value, disabled = false, disabledPlaceholder = 'Чат выключен', maxLength = 500,
    emotesOpen = false, errorText = null, typing = '',
    oninput, oncursor, onsubmit, onkeydown, onblur, ontoggleEmotes,
  }: Props = $props();
  let input: HTMLTextAreaElement;
  const remaining = $derived(maxLength - value.length);

  // Keep the native editor for mobile keyboards, composition, paste and undo.
  function fit() {
    if (!input?.clientWidth) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }
  $effect(() => {
    void value;
    fit();
  });
  $effect(() => {
    let lastWidth = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === lastWidth) return;
      lastWidth = entry.contentRect.width;
      fit();
    });
    observer.observe(input);
    return () => observer.disconnect();
  });

  export function focusInput() { input?.focus({ preventScroll: true }); }
  export function getSelection() {
    return { start: input?.selectionStart ?? value.length, end: input?.selectionEnd ?? value.length };
  }
  export async function setCursor(offset: number) {
    await tick();
    focusInput();
    input?.setSelectionRange(offset, offset);
  }
</script>

<div class="fc-composer">
  {#if errorText}<div class="fc-composer__error" role="alert">{errorText}</div>{/if}
  {#if typing && !disabled}
    <div class="fc-typing" role="status"><span aria-hidden="true"><i></i><i></i><i></i></span>{typing}</div>
  {/if}
  <div class="fc-composer__field" data-ukv3="UiInput" class:fc-composer__field--disabled={disabled}>
    {#if disabled}{@html iconLock(17)}{/if}
    <button type="button" class="fc-icon-btn" data-ukv3="UiIconButton" class:fc-icon-btn--active={emotesOpen}
      aria-label="Эмодзи, 7TV и GIF" aria-haspopup="dialog" aria-expanded={emotesOpen}
      onclick={ontoggleEmotes} {disabled}>{@html iconSmile(22)}</button>
    <textarea
      class="fc-composer__input" bind:this={input} rows="1" {value} {disabled} maxlength={maxLength}
      placeholder={disabled ? disabledPlaceholder : 'Сообщение…'} aria-label={disabled ? disabledPlaceholder : 'Сообщение'}
      enterkeyhint="send"
      oninput={() => oninput(input.value, input.selectionStart)}
      onselect={() => oncursor(input.selectionStart)} onclick={() => oncursor(input.selectionStart)}
      onkeyup={() => oncursor(input.selectionStart)} {onkeydown} {onblur}
    ></textarea>
    {#if remaining <= 80}
      <span class="fc-composer__counter" class:fc-composer__counter--warn={remaining <= 20} aria-label={`Осталось символов: ${remaining}`}>{remaining}</span>
    {/if}
    <button type="button" class="fc-send-btn" data-ukv3="UiIconButton" disabled={disabled || !value.trim() || remaining < 0}
      aria-label="Отправить сообщение" onmousedown={(e) => e.preventDefault()}
      onclick={onsubmit}>{@html iconArrowUp(20)}</button>
  </div>
</div>
