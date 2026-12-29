<script lang="ts">
  import { tick } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { isTvMode } from '../platform/tv';
  import type { FluoAnimeSelectMode, FluoControlMode, FluoCreateRoomOptions, FluoRoomVisibility } from '../fluo/types';
  import { iconX } from './icons';
  import UiV2Button from './uikit-v2/UiV2Button.svelte';
  import UiV2OutlinedField from './uikit-v2/UiV2OutlinedField.svelte';
  import UiV2Select, { type UiV2SelectOption } from './uikit-v2/UiV2Select.svelte';

  type Props = {
    player?: boolean;
    busy?: boolean;
    hint?: string;
    onClose: () => void;
    onSubmit: (options: FluoCreateRoomOptions) => void | Promise<void>;
  };

  let { player = false, busy = false, hint = '', onClose, onSubmit }: Props = $props();

  let name = $state('');
  let visibility = $state<FluoRoomVisibility>('public');
  let password = $state('');
  let control = $state<FluoControlMode>('everyone');
  let anime = $state<FluoAnimeSelectMode>('everyone');
  let chat = $state(true);
  let localHint = $state('');
  let fields: HTMLDivElement;

  const visibilityOptions: UiV2SelectOption[] = [
    { value: 'public', label: 'Публичная', desc: 'Отображается в каталоге, войти может любой' },
    { value: 'private', label: 'Приватная', desc: 'Скрыта из каталога, вход по коду комнаты' },
    { value: 'closed', label: 'По паролю', desc: 'Отображается в каталоге, вход только с паролем' },
  ];
  const playerControlOptions: UiV2SelectOption[] = [
    { value: 'host', label: 'Только хост', desc: 'Только хост может свободно управлять плеером' },
    { value: 'everyone', label: 'Все участники', desc: 'Каждый участник может свободно управлять плеером' },
  ];
  const animeSelectOptions: UiV2SelectOption[] = [
    { value: 'host', label: 'Только хост', desc: 'Только хост может свободно переключать тайтлы' },
    { value: 'everyone', label: 'Все участники', desc: 'Каждый участник может свободно переключать тайтлы' },
    { value: 'vote', label: 'Через голосование', desc: 'Смена тайтла через голосование участников' },
  ];
  const chatOptions: UiV2SelectOption[] = [
    { value: 'on', label: 'Включён' },
    { value: 'off', label: 'Выключен' },
  ];

  const shownHint = $derived(localHint || hint);

  const tv = isTvMode();
  const noMotion = $derived(tv || (player && prefersReducedMotion.current));
  const selectProps = $derived(player
    ? { appearance: 'row', listPlacement: 'overlay', panelClass: 'lobby-create-options' } as const
    : {});

  async function submit() {
    if (busy) return;
    if (visibility === 'closed' && !password.trim()) {
      localHint = 'Укажите пароль для закрытой комнаты';
      if (player) {
        await tick();
        fields.querySelector<HTMLInputElement>('input[required]')?.focus();
      }
      return;
    }
    localHint = '';
    const options: FluoCreateRoomOptions = {
      name: name.trim() || undefined,
      visibility,
      password: visibility === 'closed' ? password : undefined,
      settings: {
        controlMode: control === 'host' ? 'host' : 'everyone',
        animeSelectMode: anime,
        chatEnabled: chat,
      },
    };
    await onSubmit(options);
  }
</script>

{#snippet roomHint()}
  {#if shownHint}
    <p class="fluo-create-modal__hint" role="alert">{shownHint}</p>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="fluo-create-modal-overlay"
  class:player
  role="dialog"
  aria-modal="true"
  aria-label="Создать комнату"
  tabindex="-1"
  transition:fade={{ duration: noMotion ? 0 : 150 }}
  onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}
>
  <div class="fluo-create-modal" class:tv transition:fly={{ y: 12, duration: noMotion ? 0 : 200, easing: cubicOut }}>
    <div class="fluo-create-modal__head">
      <h2>Создать комнату</h2>
      <button type="button" class="fluo-create-modal__close" aria-label="Закрыть" onclick={onClose}>
        {@html iconX(18)}
      </button>
    </div>
    <div class="fluo-create-modal__body" bind:this={fields}>
      <UiV2OutlinedField label="Название" bind:value={name} maxlength={80} disabled={busy} />

      <UiV2Select
        {...selectProps}
        label="Тип комнаты"
        options={visibilityOptions}
        value={visibility}
        disabled={busy}
        onChange={(v) => {
          if (v === 'public' || v === 'private' || v === 'closed') visibility = v;
        }}
      />

      {#if visibility === 'closed'}
        <UiV2OutlinedField
          label="Пароль"
          type="password"
          revealable
          bind:value={password}
          maxlength={64}
          required
          disabled={busy}
        />
      {/if}

      <UiV2Select
        {...selectProps}
        label="Управление плеером"
        options={playerControlOptions}
        value={control}
        disabled={busy}
        onChange={(v) => {
          if (v === 'host' || v === 'everyone') control = v;
        }}
      />

      <UiV2Select
        {...selectProps}
        label="Выбор аниме"
        options={animeSelectOptions}
        value={anime}
        disabled={busy}
        onChange={(v) => {
          if (v === 'host' || v === 'everyone' || v === 'vote') anime = v;
        }}
      />

      <UiV2Select
        {...selectProps}
        label="Чат"
        options={chatOptions}
        value={chat ? 'on' : 'off'}
        disabled={busy}
        onChange={(v) => { chat = v === 'on'; }}
      />

      {#if !player}{@render roomHint()}{/if}
    </div>
    {#if player}{@render roomHint()}{/if}
    <div class="fluo-create-modal__foot">
      <UiV2Button label="Отмена" variant="ghost" disabled={busy} onclick={onClose} />
      <UiV2Button
        label={busy ? 'Создание…' : 'Создать'}
        variant="primary"
        disabled={busy}
        onclick={() => void submit()}
      />
    </div>
  </div>
</div>

<style>
  .fluo-create-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
  }

  .fluo-create-modal-overlay:not(.player) {
    padding: 1rem;
    background: rgba(0, 0, 0, 0.56);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }

  .fluo-create-modal-overlay:not(.player) .fluo-create-modal {
    width: min(460px, 100%);
    max-height: min(88vh, 720px);
    overflow: auto;
    border-radius: 20px;
    border: 0;
    background: color-mix(in srgb, var(--uiv2-panel-bg, #181a20) 92%, transparent);
    backdrop-filter: blur(24px);
    -webkit-backdrop-filter: blur(24px);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
  }

  .fluo-create-modal-overlay:not(.player) .fluo-create-modal.tv {
    background: var(--uiv2-panel-bg, #181a20);
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  .fluo-create-modal__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .fluo-create-modal-overlay:not(.player) .fluo-create-modal__head {
    padding: 1.15rem 1.2rem 0.55rem;
  }

  .fluo-create-modal__head h2 {
    margin: 0;
    font-size: 1.08rem;
    font-weight: 650;
    color: var(--uiv2-fg-strong, var(--color-text, #fff));
  }

  .fluo-create-modal__close {
    display: grid;
    place-items: center;
    border: 0;
    color: var(--uiv2-fg-muted, rgba(255, 255, 255, 0.72));
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease;
  }

  .fluo-create-modal-overlay:not(.player) .fluo-create-modal__close {
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.06);
  }

  .fluo-create-modal-overlay:not(.player) .fluo-create-modal__close:hover {
    background: rgba(255, 255, 255, 0.12);
    color: var(--uiv2-fg-strong, #fff);
  }

  .fluo-create-modal__close:focus-visible {
    outline: 2px solid var(--uikit-v2-accent, var(--color-accent));
    outline-offset: 1px;
  }

  .fluo-create-modal-overlay:not(.player) .fluo-create-modal__body {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding: 0.45rem 1.2rem 1.1rem;
  }

  .fluo-create-modal__hint {
    margin: 0;
    font-size: 0.84rem;
    color: var(--uikit-v2-danger, var(--color-error, #f07178));
  }

  .fluo-create-modal__foot {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .fluo-create-modal-overlay:not(.player) .fluo-create-modal__foot {
    padding: 0 1.2rem 1.15rem;
  }
</style>
