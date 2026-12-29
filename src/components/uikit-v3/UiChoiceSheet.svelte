<script lang="ts" module>
  export type UiChoiceOption = import('./types').UiChoiceOption;
</script>

<script lang="ts">
  import UiModal from './UiModal.svelte';
  import UiButton from './UiButton.svelte';

  type Props = {
    title: string;
    /** Пояснение под заголовком. */
    summary?: string;
    options?: UiChoiceOption[];
    value?: string | number;
    content?: import('svelte').Snippet;
    cancelLabel?: string;
    disabled?: boolean;
    onSelect?: (value: string | number) => void;
    onClose: () => void;
    /** Необязательный блок над кнопкой отмены (например, «Запомнить выбор»). */
    footer?: import('svelte').Snippet;
  };

  let {
    title,
    summary = '',
    options = [],
    value,
    content,
    cancelLabel = 'Отмена',
    disabled = false,
    onSelect,
    onClose,
    footer,
  }: Props = $props();
</script>

<UiModal open {title} {onClose} data-ukv3="UiChoiceSheet">
  {#if summary}<p class="ui-choice-sheet__summary">{summary}</p>{/if}

  {#if content}
    {@render content()}
  {:else if options.length}
    <ul class="ui-choice-sheet__list" aria-label={title}>
      {#each options as opt (opt.value)}
        <li>
          <button
            type="button"
            class="ui-choice-sheet__option"
            class:ui-choice-sheet__option--on={value === opt.value}
            aria-pressed={value === opt.value}
            {disabled}
            onclick={() => onSelect?.(opt.value)}
          >
            <span class="ui-choice-sheet__radio" aria-hidden="true"></span>
            <span class="ui-choice-sheet__body">
              <span class="ui-choice-sheet__label">{opt.label}</span>
              {#if opt.description}
                <span class="ui-choice-sheet__description">{opt.description}</span>
              {/if}
              {#if opt.warning}
                <span class="ui-choice-sheet__warning">{opt.warning}</span>
              {/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if footer}
    <div class="ui-choice-sheet__footer">{@render footer()}</div>
  {/if}
  {#snippet actions()}
    <UiButton label={cancelLabel} size="lg" block variant="chrome" onclick={onClose} />
  {/snippet}
</UiModal>
