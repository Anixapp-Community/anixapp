<script lang="ts">
  import { shellIconDownload } from './uikit-v3/icons';
  import { availableUpdate, downloadUpdate, installUpdate, updatePercent, updateTransfer } from '../stores/app-updates';

  let { tvHome = false }: { tvHome?: boolean } = $props();
  let barEl = $state<HTMLButtonElement | null>(null);
  // An explicit rollback in Settings is never advertised as a new release.
  const release = $derived($updateTransfer ? ($updateTransfer.release.isNewer ? $updateTransfer.release : null) : $availableUpdate);
  const progress = $derived($updateTransfer?.progress);
  const busy = $derived(progress?.state === 'downloading' || progress?.state === 'installing');
  const ready = $derived(progress?.state === 'ready' || progress?.state === 'install-error');
  const percent = $derived(progress ? updatePercent(progress) : 0);
  const message = $derived.by(() => {
    if (progress?.state === 'downloading') return `Загрузка обновления… ${percent}%`;
    if (progress?.state === 'installing') return 'Установка обновления…';
    if (ready) return `Установить v${release?.version}`;
    if (progress?.state === 'error') return 'Ошибка загрузки · Повторить';
    return `Обновиться до v${release?.version}`;
  });

  // Flex reserves the space in the shell; viewport-fixed panels need the actual inset too.
  $effect(() => {
    const el = barEl;
    if (tvHome || !el) return;
    const root = document.documentElement;
    const sync = () => {
      const height = el.offsetHeight;
      root.style.setProperty('--update-bar-h', `${height}px`);
      root.classList.toggle('has-update-bar', height > 0);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--update-bar-h');
      root.classList.remove('has-update-bar');
    };
  });

  function activate() {
    if (!release || busy) return;
    if (ready) void installUpdate();
    else void downloadUpdate(release, true);
  }
</script>

{#if release}
  <button
    bind:this={barEl}
    type="button"
    class={tvHome ? 'home-update' : 'update-bottom-bar'}
    aria-disabled={busy}
    aria-busy={busy}
    onclick={activate}
  >
    {#if progress?.state === 'downloading'}
      <span class="update-bottom-bar__fill" style:transform="scaleX({percent / 100})" aria-hidden="true"></span>
    {/if}
    <span class="update-bottom-bar__content">
      <span class="update-bottom-bar__icon" aria-hidden="true">{@html shellIconDownload(tvHome ? 22 : 16)}</span>
      <span class="update-bottom-bar__text">{message}</span>
    </span>
  </button>
{/if}

<style lang="scss">
  @use '../styles/variables' as *;

  .update-bottom-bar {
    --inset: var(--safe-bottom, env(safe-area-inset-bottom, 0px));
    --bar-size: 30px;
    z-index: 12060;
    min-height: calc(var(--bar-size) + var(--inset));
    padding: 5px max(12px, var(--safe-right, env(safe-area-inset-right, 0px))) calc(5px + var(--inset)) max(12px, var(--safe-left, env(safe-area-inset-left, 0px)));
    background: var(--color-accent, #{$color-accent});
    color: #fff;
  }

  .update-bottom-bar,
  .home-update {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    border: 0;
    font: inherit;
    font-size: 0.8rem;
    font-weight: 650;
    line-height: 1.25;
    cursor: pointer;
    user-select: none;
    -webkit-app-region: no-drag;
    touch-action: manipulation;
    transition: filter 0.14s ease;

    @media (hover: hover) and (pointer: fine) {
      &:hover:not([aria-disabled='true']) { filter: brightness(1.08); }
    }
    &:active:not([aria-disabled='true']) { filter: brightness(0.9); }
    &[aria-disabled='true'] { cursor: default; }
    &:focus-visible {
      box-shadow: inset 0 0 0 3px #fff;
    }
  }

  .update-bottom-bar__fill {
    position: absolute;
    inset: 0;
    background: rgba(255, 255, 255, 0.2);
    transform-origin: left center;
    pointer-events: none;
    transition: transform 0.18s ease-out;
  }

  .update-bottom-bar__content {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    max-width: 100%;
    min-width: 0;
  }

  .update-bottom-bar__icon { display: inline-flex; flex: none; }
  .update-bottom-bar__text { overflow-wrap: anywhere; }

  .home-update {
    min-height: 3.25rem;
    margin-bottom: 0.9rem;
    padding: 0.8rem 1rem;
    border-radius: var(--ui-radius-lg);
    overflow: hidden;
    background: $color-text;
    color: $color-bg;
    font-size: 1.1rem;

    .update-bottom-bar__fill { background: $color-accent; opacity: 0.4; }
  }

  :global(html.mobile-mode) .update-bottom-bar {
    --bar-size: 44px;
    font-size: 0.91rem;
  }

  @media (pointer: coarse), (max-width: 600px) {
    .update-bottom-bar { --bar-size: 44px; font-size: 0.9rem; }
  }

  @media (prefers-reduced-motion: reduce) {
    .update-bottom-bar, .update-bottom-bar__fill { transition: none; }
  }
</style>
