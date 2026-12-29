<script lang="ts">
  import { untrack } from 'svelte';
  import { iconArrowUp, iconClipboardList, iconEye, iconEyeOff } from '../uikit-v3/icons';
  import { shellIconSpoiler, shellIconSpoilerOff, shellIconRules } from '../uikit-v3/icons';
  import { requireAuth } from '../../stores/auth';
  import { COMMENT_RULES_FORBIDDEN, COMMENT_RULES_FOOTER_LINK_LABEL, COMMENT_RULES_FOOTER_PREFIX, COMMENT_RULES_URL } from '../../utils/commentRules';
  import { COMMENT_MIN_LENGTH, COMMENT_MAX_LENGTH } from '../../utils/comment';
  import UiInput from '../uikit-v3/UiInput.svelte';
  import UiButton from '../uikit-v3/UiButton.svelte';
  import UiIconButton from '../uikit-v3/UiIconButton.svelte';

  export type UiCommentComposerPayload = {
    message: string;
    isSpoiler: boolean;
  };

  type Props = {
    appearance?: 'default' | 'release';
    fieldLabel?: string;
    busy?: boolean;
    replyToLogin?: string | null;
    autofocus?: boolean;
    initialMessage?: string;
    initialIsSpoiler?: boolean;
    resetOnSubmit?: boolean;
    requireLogin?: boolean;
    onSubmit?: (payload: UiCommentComposerPayload) => void | Promise<void>;
    onCancelReply?: () => void;
    /** Отмена редактирования / общий cancel */
    onCancel?: () => void;
  };

  let {
    appearance = 'default',
    fieldLabel = 'Комментарий',
    busy = false,
    replyToLogin = null,
    autofocus = false,
    initialMessage = '',
    initialIsSpoiler = false,
    resetOnSubmit = true,
    requireLogin = false,
    onSubmit,
    onCancelReply,
    onCancel,
  }: Props = $props();

  const showCancel = $derived(!!onCancel || (!!replyToLogin && !!onCancelReply));
  const releaseStyle = $derived(appearance === 'release');
  const submitLabel = $derived(onCancel ? 'Сохранить' : 'Отправить');
  function handleCancel() {
    onCancel?.();
    onCancelReply?.();
  }

  let message = $state(untrack(() => initialMessage));
  let isSpoiler = $state(untrack(() => initialIsSpoiler));
  let validationError = $state('');
  let rulesOpen = $state(false);
  let rulesAnchor = $state<HTMLDivElement | null>(null);
  const fieldId = `ui-composer-${Math.random().toString(36).slice(2, 9)}`;

  $effect(() => {
    if (!autofocus && !replyToLogin) return;
    queueMicrotask(() => {
      const el = document.getElementById(fieldId) as HTMLTextAreaElement | null;
      // Не даём браузеру самому прокрутить страницу к фокусу — скролл делает тред.
      el?.focus({ preventScroll: true });
    });
  });

  $effect(() => {
    message;
    validationError = '';
  });

  async function submit() {
    if (requireLogin && !requireAuth()) return;
    const text = message.trim();
    validationError = '';
    if (!text || busy) return;
    if (text.length < COMMENT_MIN_LENGTH) {
      validationError = `Минимум ${COMMENT_MIN_LENGTH} символов`;
      return;
    }
    if (text.length > COMMENT_MAX_LENGTH) {
      validationError = `Максимум ${COMMENT_MAX_LENGTH} символов`;
      return;
    }
    try {
      await onSubmit?.({ message: text, isSpoiler });
    } catch {
      // Отправка не удалась — не очищаем текст, чтобы его не пришлось набирать заново.
      return;
    }
    if (resetOnSubmit) {
      message = '';
      isSpoiler = false;
    }
  }

  function onFieldInput() {
    if (requireLogin && !requireAuth()) {
      const el = document.getElementById(fieldId) as HTMLTextAreaElement | null;
      if (el) {
        el.value = '';
        el.blur();
      }
      message = '';
    }
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void submit();
    }
    if (e.key === 'Escape' && rulesOpen) {
      rulesOpen = false;
      rulesAnchor?.querySelector('button')?.focus({ preventScroll: true });
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div data-ukv3="CommentEditor" class="ui-comment-composer" class:ui-comment-composer--release={releaseStyle} onkeydown={onKeydown}>
  {#if replyToLogin || showCancel}
    <div class="ui-comment-composer__label">
      {#if replyToLogin}
        <span>
          {releaseStyle ? 'Ответ пользователю' : 'Ответ для'}
          <strong class="ui-comment-composer__reply-name">{replyToLogin}</strong>
        </span>
      {:else}
        <span>{fieldLabel}</span>
      {/if}
      {#if showCancel}
        {#if !releaseStyle}
          <span class="ui-comment-composer__sep" aria-hidden="true">·</span>
        {/if}
        <button type="button" class="ui-comment-composer__cancel" onclick={handleCancel}>
          Отмена
        </button>
      {/if}
    </div>
  {/if}

  <div class="ui-comment-composer__field">
    {#if releaseStyle}
      <textarea
        id={fieldId}
        class="ui-comment-composer__textarea"
        rows={1}
        aria-label={fieldLabel}
        aria-invalid={!!validationError || undefined}
        aria-describedby={validationError ? `${fieldId}-error` : undefined}
        placeholder={replyToLogin ? 'Напишите ответ…' : 'Напишите комментарий…'}
        bind:value={message}
        disabled={busy}
        oninput={onFieldInput}
      ></textarea>
    {:else}
      <UiInput
        id={fieldId}
        class="ui-comment-composer__outlined"
        label={fieldLabel}
        bind:value={message}
        multiline={true}
        rows={2}
        disabled={busy}
        error={!!validationError}
        hint={validationError}
        hintTone="error"
        oninput={onFieldInput}
      />
    {/if}

    <div class="ui-comment-composer__footer">
      <div class="ui-comment-composer__tools">
        <UiButton
          size="md"
          variant={releaseStyle ? 'ghost' : isSpoiler ? 'primary' : 'chrome'}
          label="Спойлер"
          ariaPressed={isSpoiler}
          disabled={busy}
          class="ui-comment-composer__tool-btn"
          onclick={() => {
            isSpoiler = !isSpoiler;
          }}
        >
          {#snippet icon()}
            {@html releaseStyle && isSpoiler ? shellIconSpoilerOff(16) : shellIconSpoiler(16)}
          {/snippet}
        </UiButton>

        <div class="ui-comment-composer__rules" bind:this={rulesAnchor}>
          <UiButton
            size="md"
            variant={releaseStyle ? 'ghost' : 'chrome'}
            label="Правила"
            ariaHaspopup="dialog"
            ariaExpanded={rulesOpen}
            disabled={busy}
            class="ui-comment-composer__tool-btn"
            onclick={() => {
              rulesOpen = !rulesOpen;
            }}
          >
            {#snippet icon()}
              {@html shellIconRules(16)}
            {/snippet}
          </UiButton>

          {#if rulesOpen}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="ui-comment-composer__rules-panel"
              role="dialog"
              tabindex="-1"
              aria-label="Правила комментариев"
              onpointerdown={(e) => e.stopPropagation()}
            >
              <p class="ui-comment-composer__rules-heading">Запрещено</p>
              <ul class="ui-comment-composer__rules-list">
                {#each COMMENT_RULES_FORBIDDEN as rule}
                  <li>{rule}</li>
                {/each}
              </ul>
              <p class="ui-comment-composer__rules-footer">
                {COMMENT_RULES_FOOTER_PREFIX}
                <a
                  class="ui-comment-composer__rules-link"
                  href={COMMENT_RULES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onclick={(e) => {
                    if (window.electron?.openExternal) {
                      e.preventDefault();
                      window.electron.openExternal(COMMENT_RULES_URL);
                    }
                  }}
                >{COMMENT_RULES_FOOTER_LINK_LABEL}</a>.
              </p>
            </div>
          {/if}
        </div>
      </div>

      {#if releaseStyle}
        <UiButton
          size="md"
          variant="ghost"
          label={submitLabel}
          title={`${submitLabel} (Ctrl+Enter)`}
          disabled={busy || !message.trim()}
          class="ui-comment-composer__send"
          onclick={() => void submit()}
        >
          {#snippet trailing()}{@html iconArrowUp(16)}{/snippet}
        </UiButton>
      {:else}
        <UiIconButton
          size="md"
          label="Отправить"
          disabled={busy || !message.trim()}
          class="ui-comment-composer__submit"
          onclick={() => void submit()}
        >
          {@html iconArrowUp(18)}
        </UiIconButton>
      {/if}
    </div>
  </div>
  {#if releaseStyle && validationError}
    <p id={`${fieldId}-error`} class="ui-comment-composer__error" role="status">{validationError}</p>
  {/if}
</div>

<svelte:window
  onpointerdown={(e) => {
    if (!rulesOpen) return;
    const t = e.target;
    if (t instanceof Node && rulesAnchor?.contains(t)) return;
    rulesOpen = false;
  }}
/>
