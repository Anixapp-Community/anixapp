<script lang="ts">
  import { showDialog, swipeHeader, type DialogProps } from './dialog';
  import UiIconButton from './UiIconButton.svelte';
  import UiIcon from './UiIcon.svelte';
  import UiScrollArea from './UiScrollArea.svelte';

  let {
    open, title, children, actions, onClose, class: className = '',
    alert = false, describedBy, initialFocus,
    'data-ukv3': component = 'UiModal', side = 'right',
  }: DialogProps & {
    'data-ukv3'?: 'UiModal' | 'UiSheet' | 'UiDrawer' | 'UiChoiceSheet';
    alert?: boolean;
    describedBy?: string;
    initialFocus?: 'first-action' | 'last-action';
    side?: 'left' | 'right';
  } = $props();

  const heading = $props.id();
  let dialog: HTMLDialogElement;

  $effect(() => {
    if (!open) return;
    const cleanup = showDialog(dialog);
    if (initialFocus) {
      const buttons = dialog.querySelectorAll<HTMLButtonElement>(':scope > footer button:enabled');
      buttons[initialFocus === 'first-action' ? 0 : buttons.length - 1]?.focus({ preventScroll: true });
    }
    return cleanup;
  });
</script>

<dialog
  bind:this={dialog}
  data-ukv3={component}
  data-side={component === 'UiDrawer' ? side : undefined}
  role={alert ? 'alertdialog' : undefined}
  aria-describedby={describedBy}
  aria-labelledby={heading}
  class={className}
  closedby="any"
  onclose={() => { if (open && !dialog.open) onClose(); }}
>
  {#if open}
    <header use:swipeHeader>
      <h1 id={heading}>{title}</h1>
      <UiIconButton label="Закрыть" onclick={() => dialog.close()}>
        <UiIcon name="x" size={20} />
      </UiIconButton>
    </header>
    <UiScrollArea class="modal-scroll" viewportClass="modal-body">{@render children()}</UiScrollArea>
    {#if actions}<footer>{@render actions()}</footer>{/if}
  {/if}
</dialog>

<style lang="scss">
  dialog {
    --frame-top: var(--ui-viewport-top, 0px);
    --frame-height: var(--ui-viewport-height, 100vh);
    --inset-top: max(0.75rem, env(safe-area-inset-top));
    --inset-bottom: max(0.75rem, env(safe-area-inset-bottom));
    --inset-left: max(0.75rem, env(safe-area-inset-left));
    --inset-right: max(0.75rem, env(safe-area-inset-right));
    --dismiss-edge: none;
    --header-pan: auto;

    position: fixed;
    inset: calc(var(--frame-top) + var(--inset-top)) var(--inset-right)
      calc(100% - var(--frame-height) - var(--frame-top) + var(--inset-bottom)) var(--inset-left);
    width: 30rem;
    max-width: calc(100% - var(--inset-left) - var(--inset-right));
    max-height: calc(var(--frame-height) - var(--inset-top) - var(--inset-bottom));
    margin: auto;
    padding: 0;
    border: none;
    border-radius: var(--ui-radius-xl);
    background: var(--ui-surface-1);
    color: var(--ui-text);
    box-shadow: var(--ui-panel-shadow);
    overflow: visible;
    overscroll-behavior: contain;
    -webkit-app-region: no-drag;
  }

  dialog[open] {
    display: flex;
    flex-direction: column;
  }

  // Размытие у фона: сам dialog не должен смещать fixed-меню в портале.
  dialog::backdrop {
    -webkit-backdrop-filter: var(--ui-overlay-backdrop);
    backdrop-filter: var(--ui-overlay-backdrop);
    background: var(--ui-overlay);
    overflow: hidden;
    overscroll-behavior: contain;
  }

  :global(:root[data-ui-motion='1']) dialog[open] {
    animation: arrive var(--ui-duration) var(--ui-ease);
  }

  @keyframes arrive {
    from { opacity: 0; transform: translateY(0.5rem); }
    to { opacity: 1; transform: translateY(0); }
  }

  // Шторка остаётся над клавиатурой, не меняя высоту и прокрутку страницы.
  @mixin bottom-sheet {
    --dismiss-edge: down;
    --header-pan: pan-x;

    width: 36rem;
    margin-block-end: 0;

    header {
      padding-top: 1.2rem;

      &::before {
        content: '';
        position: absolute;
        top: 0.6rem;
        left: calc(50% - 1.25rem);
        width: 2.5rem;
        height: 0.25rem;
        border-radius: var(--ui-radius-xs);
        background: color-mix(in srgb, currentColor 28%, transparent);
      }
    }
  }

  dialog[data-ukv3='UiChoiceSheet'] { width: 25rem; }

  dialog[data-ukv3='UiSheet'],
  :global(:is(.mobile-mode, [data-ui-profile='mobile'])) dialog:is([data-ukv3='UiModal'], [data-ukv3='UiChoiceSheet']) {
    @include bottom-sheet;
    overflow: hidden;
  }

  @media (max-width: 640px), (pointer: coarse) and (max-height: 540px) {
    :global(html:not(.tv-mode, .tv-app)) dialog:is([data-ukv3='UiModal'], [data-ukv3='UiChoiceSheet']) {
      @include bottom-sheet;
      overflow: hidden;
    }
  }

  dialog[data-side] {
    --header-pan: pan-y;

    width: 26rem;
    height: 100%;
  }

  dialog[data-side='left'] {
    --dismiss-edge: left;
    margin-left: 0;
  }

  dialog[data-side='right'] {
    --dismiss-edge: right;
    margin-right: 0;
  }

  :global(html:is(.tv-mode, .tv-app)) dialog {
    --frame-top: 0px;
    --frame-height: 100%;

    font-size: 1.125rem;
  }

  header, footer {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.5rem;
    padding: 0.875rem 1rem;
  }

  header {
    position: relative;
    border-radius: var(--ui-radius-xl) var(--ui-radius-xl) 0 0;
    touch-action: var(--header-pan);
    user-select: none;
  }

  h1 {
    flex: 1;
    margin: 0;
    font-size: 1.16em;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  :global(.modal-scroll) {
    flex: 1 1 auto;
    min-height: 0;
    border-radius: 0 0 var(--ui-radius-xl) var(--ui-radius-xl);
  }

  dialog:has(footer) :global(.modal-scroll) {
    border-radius: 0;
  }

  :global(.modal-scroll .modal-body) {
    min-height: min(4rem, 35vh);
    padding: 0.25rem 1rem 1rem;
    overflow-wrap: anywhere;
    scroll-padding: 0.5rem;
  }

  footer {
    justify-content: flex-end;
    flex-wrap: wrap;
    border-radius: 0 0 var(--ui-radius-xl) var(--ui-radius-xl);
    background: var(--ui-surface-2);
  }
</style>
