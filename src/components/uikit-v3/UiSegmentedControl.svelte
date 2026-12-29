<script lang="ts">
  import { tick } from 'svelte';
  import { scrollIsland } from './UiIslandBar.svelte';

  let {
    options, value, onChange, ariaLabel = 'Варианты', class: className = '',
  }: {
    options: readonly { value: string; label: string; disabled?: boolean }[];
    value: string;
    onChange: (value: string) => void;
    ariaLabel?: string;
    class?: string;
  } = $props();

  const index = $derived(options.findIndex((option) => option.value === value));
  let root: HTMLDivElement;

  $effect(() => {
    const active = index;
    void tick().then(() => {
      if (!root || root.scrollWidth <= root.clientWidth || active < 0) return;
      const item = root.querySelectorAll('button')[active];
      if (!item) return;
      // Не используем scrollIntoView: при смене настройки страница не должна прыгать.
      root.scrollLeft = item.offsetLeft + (item.offsetWidth - root.clientWidth) / 2;
    });
  });
</script>

<div
  bind:this={root}
  class="segments {className}"
  data-ukv3="UiSegmentedControl"
  role="group"
  aria-label={ariaLabel}
  onwheel={scrollIsland}
>
  <div class="track" style:--count={Math.max(1, options.length)}>
    {#if index >= 0}
      <span class="tile" aria-hidden="true" style:--offset="{index * 100}%"></span>
    {/if}
    {#each options as option (option.value)}
      <button
        type="button"
        class="ui-press"
        aria-pressed={option.value === value}
        disabled={option.disabled}
        onclick={() => onChange(option.value)}
      >{option.label}</button>
    {/each}
  </div>
</div>

<style>
  .segments {
    min-width: 0;
    max-width: 100%;
    overflow: auto hidden;
    overscroll-behavior-x: contain;
    scroll-padding-inline: 0.25rem;
    scrollbar-width: none;
    padding: 0.25rem;
    border-radius: var(--ui-radius-md);
    background-color: var(--ui-surface-1);
  }

  .segments::-webkit-scrollbar { display: none; }

  .track {
    display: grid;
    position: relative;
    grid-template-columns: repeat(var(--count), 1fr);
    width: max-content;
    min-width: 100%;
  }

  .tile {
    position: absolute;
    inset: 0 auto 0 0;
    width: calc(100% / var(--count));
    border-radius: var(--ui-radius-sm);
    background: var(--ui-tint);
    transform: translateX(var(--offset));
    pointer-events: none;
  }

  :global(:root[data-ui-motion='1']) .tile {
    transition: transform var(--ui-duration) var(--ui-ease);
  }

  button {
    position: relative;
    min-height: var(--ui-target);
    min-width: var(--ui-target);
    padding: 0.35em 0.75em;
    color: var(--ui-muted);
    font: inherit;
    font-size: 0.92em;
    font-weight: 550;
    white-space: nowrap;
    background: transparent;
    border: none;
    border-radius: var(--ui-radius-sm);
  }

  button[aria-pressed='true'] { color: var(--ui-text); font-weight: 700; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }

  @media (hover: hover) {
    button[aria-pressed='false']:enabled:hover { background-color: var(--ui-surface-2); color: var(--ui-text); }
  }
</style>
