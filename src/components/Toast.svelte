<script lang="ts">
  import { toasts } from '../stores/toast';
  import UiToast from './uikit-v3/UiToast.svelte';
</script>

<div class="toast-container">
  {#each $toasts as t (t.id)}
    <UiToast
      message={t.message}
      tone={t.type === 'ok' ? 'success' : t.type === 'err' ? 'danger' : 'accent'}
      icon={t.type === 'ok' ? 'check' : t.type === 'err' ? 'x' : 'info'}
    />
  {/each}
</div>

<style>
  .toast-container {
    position: fixed;
    bottom: calc(100% - var(--ui-viewport-height, 100%) - var(--ui-viewport-top, 0px) + var(--shell-bottom, 0px) + max(24px, env(safe-area-inset-bottom)));
    inset-inline: max(1rem, env(safe-area-inset-left)) max(1rem, env(safe-area-inset-right));
    max-width: 32rem;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    z-index: 10001;
    pointer-events: none;
    font-size: 0.875rem;
  }
  :global(:root[data-ui-motion='1']) .toast-container > :global([data-ukv3='UiToast']) {
    animation: toast-in var(--ui-duration) var(--ui-ease);
  }
  @keyframes toast-in {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }
</style>
