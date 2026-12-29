<script lang="ts">
  import { confirmState, resolveConfirm } from '../stores/confirm-dialog';
  import UiButton from './uikit-v3/UiButton.svelte';
  import UiModal from './uikit-v3/UiModal.svelte';

  const description = $props.id();
</script>

{#if $confirmState}
  {@const state = $confirmState}
  <UiModal
    open alert class="confirm-dialog" title={state.title} describedBy={description}
    initialFocus="last-action" onClose={() => resolveConfirm(false)}
  >
    <p id={description}>{state.message}</p>
    {#snippet actions()}
      <UiButton label={state.cancelLabel ?? 'Отмена'} onclick={() => resolveConfirm(false)} />
      <UiButton
        variant={state.danger ? 'danger' : 'primary'}
        label={state.confirmLabel ?? 'ОК'} onclick={() => resolveConfirm(true)}
      />
    {/snippet}
  </UiModal>
{/if}

<style>
  p {
    margin: 0;
    color: var(--ui-fg-soft);
    font-size: 0.88rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
</style>
