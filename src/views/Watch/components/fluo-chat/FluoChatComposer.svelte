<script lang="ts">
  import { iconSmile, iconSettings, iconStar, iconShieldCheck, iconUser } from '../../../../components/icons';
  import type { LobbyRole } from '../../_types';
  import UiV2Tooltip from '../../../../components/uikit-v2/UiV2Tooltip.svelte';
  import { FLUO_NAME_COLORS } from './chat-prefs';

  type Props = {
    value: string;
    disabled?: boolean;
    disabledPlaceholder?: string;
    myRole?: LobbyRole;
    nameColorIndex?: number;
    selectedBadgeUrl?: string | null;
    selectedBadgeName?: string | null;
    maxLength?: number;
    emotesOpen?: boolean;
    settingsOpen?: boolean;
    errorText?: string | null;
    oninput: (value: string, cursor: number) => void;
    onsubmit: () => void;
    onkeydown: (e: KeyboardEvent) => void;
    ontoggleEmotes: () => void;
    ontoggleSettings: () => void;
    oncycleColor?: () => void;
  };

  let {
    value,
    disabled = false,
    disabledPlaceholder = 'Чат выключен',
    myRole = 'member',
    nameColorIndex = -1,
    selectedBadgeUrl = null,
    selectedBadgeName = null,
    maxLength = 500,
    emotesOpen = false,
    settingsOpen = false,
    errorText = null,
    oninput,
    onsubmit,
    onkeydown,
    ontoggleEmotes,
    ontoggleSettings,
    oncycleColor,
  }: Props = $props();

  let textareaEl = $state<HTMLTextAreaElement | null>(null);

  const remaining = $derived(maxLength - value.length);
  const showCounter = $derived(value.length >= Math.floor(maxLength * 0.78));
  const badgeColor = $derived(
    nameColorIndex >= 0 && nameColorIndex < FLUO_NAME_COLORS.length
      ? FLUO_NAME_COLORS[nameColorIndex]
      : undefined,
  );

  export function focusInput() {
    textareaEl?.focus();
  }

  export function getCursor(): number {
    return textareaEl?.selectionStart ?? value.length;
  }

  export function setCursor(pos: number) {
    queueMicrotask(() => {
      if (!textareaEl) return;
      textareaEl.focus();
      textareaEl.setSelectionRange(pos, pos);
    });
  }

  function resize() {
    if (!textareaEl) return;
    textareaEl.style.height = 'auto';
    textareaEl.style.height = `${Math.min(112, Math.max(36, textareaEl.scrollHeight))}px`;
  }

  $effect(() => {
    void value;
    queueMicrotask(resize);
  });

  function handleInput(e: Event) {
    const el = e.currentTarget as HTMLTextAreaElement;
    oninput(el.value, el.selectionStart ?? el.value.length);
    resize();
  }
</script>

<div class="fc-composer">
  {#if errorText}
    <div class="fc-composer__error" role="alert">{errorText}</div>
  {/if}

  <div class="fc-composer__row1">
    <UiV2Tooltip text={selectedBadgeName ? `Значок: ${selectedBadgeName} — настройки внешнего вида` : 'Настройки внешнего вида'} placement="top" showDelay={150}>
      <button
        type="button"
        class="fc-composer__badge"
        class:fc-composer__badge--host={!selectedBadgeUrl && myRole === 'host'}
        class:fc-composer__badge--mod={!selectedBadgeUrl && myRole === 'mod'}
        style:color={badgeColor}
        aria-label="Настройки внешнего вида"
        onclick={oncycleColor}
      >
        {#if selectedBadgeUrl}
          <img class="fc-composer__badge-img" src={selectedBadgeUrl} alt={selectedBadgeName ?? 'Значок'} />
        {:else}
          {@html myRole === 'host' ? iconStar(14, false) : myRole === 'mod' ? iconShieldCheck(14) : iconUser(14)}
        {/if}
      </button>
    </UiV2Tooltip>

    <textarea
      bind:this={textareaEl}
      rows="1"
      class="fc-composer__input"
      placeholder={disabled ? disabledPlaceholder : 'Отправить сообщение...'}
      maxlength={maxLength}
      {disabled}
      {value}
      enterkeyhint="send"
      oninput={handleInput}
      onkeydown={onkeydown}
      onclick={(e) => {
        const el = e.currentTarget as HTMLTextAreaElement;
        oninput(el.value, el.selectionStart ?? el.value.length);
      }}
    ></textarea>

    <UiV2Tooltip text="Смайлики" placement="top" showDelay={150}>
      <button
        type="button"
        class="fc-icon-btn fc-composer__emote"
        class:fc-icon-btn--active={emotesOpen}
        aria-label="Смайлики"
        aria-expanded={emotesOpen}
        onclick={ontoggleEmotes}
        {disabled}
      >
        {@html iconSmile(17)}
      </button>
    </UiV2Tooltip>
  </div>

  <div class="fc-composer__row2">
    <div class="fc-composer__left-meta">
      {#if showCounter}
        <span class="fc-composer__counter" class:fc-composer__counter--warn={remaining <= 30}>
          {remaining}
        </span>
      {/if}
    </div>

    <div class="fc-composer__right">
      <UiV2Tooltip text="Настройки чата" placement="top" showDelay={150}>
        <button
          type="button"
          class="fc-icon-btn"
          class:fc-icon-btn--active={settingsOpen}
          aria-label="Настройки чата"
          aria-expanded={settingsOpen}
          onclick={ontoggleSettings}
        >
          {@html iconSettings(16)}
        </button>
      </UiV2Tooltip>
      <button
        type="button"
        class="fc-send-btn"
        disabled={disabled || !value.trim()}
        onclick={onsubmit}
      >
        Чат
      </button>
    </div>
  </div>
</div>
