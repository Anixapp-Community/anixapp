<script lang="ts">
  import { uiScrollBehavior } from '../../platform/tv';
  import { tick, untrack } from 'svelte';

  export interface UiV2IslandTabItem {
    id: string;
    label: string;
    badge?: string | number;
    dividerBefore?: boolean;
  }

  interface Props {
    tabs: UiV2IslandTabItem[];
    activeId: string;
    ariaLabel?: string;
    class?: string;
    /** Если true — число плавно показывается только на выбранной вкладке (как в закладках верхнего островка). */
    activeOnlyBadge?: boolean;
    onChange: (id: string) => void;
  }

  let {
    tabs,
    activeId,
    ariaLabel = 'Разделы',
    class: className = '',
    activeOnlyBadge = false,
    onChange,
  }: Props = $props();

  let trackEl = $state<HTMLDivElement | null>(null);
  let indicator = $state<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  let fadeLeft = $state(false);
  let fadeRight = $state(false);
  let lastBadges = $state<Record<string, string | number>>({});

  $effect(() => {
    const prev = untrack(() => lastBadges);
    let changed = false;
    const next = { ...prev };
    for (const tab of tabs) {
      if (tab.badge != null && tab.badge !== '' && next[tab.id] !== tab.badge) {
        next[tab.id] = tab.badge;
        changed = true;
      }
    }
    if (changed) lastBadges = next;
  });

  function updateFade() {
    const el = trackEl;
    if (!el) {
      fadeLeft = false;
      fadeRight = false;
      return;
    }
    fadeLeft = el.scrollLeft > 4;
    fadeRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
  }

  function syncIndicator(scrollActiveIntoView = false) {
    const el = trackEl;
    if (!el) return;
    const activeBtn = el.querySelector<HTMLButtonElement>('.uiv2-island-tabs__item--active');
    if (!activeBtn) {
      indicator = { left: 0, width: 0, ready: false };
      updateFade();
      return;
    }
    indicator = {
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    };
    if (scrollActiveIntoView) {
      const targetLeft = activeBtn.offsetLeft - (el.clientWidth - activeBtn.offsetWidth) / 2;
      el.scrollTo({ left: Math.max(0, targetLeft), behavior: uiScrollBehavior() });
    }
    updateFade();
  }

  $effect(() => {
    void tabs;
    void activeId;
    void tick().then(() => {
      syncIndicator(true);
      requestAnimationFrame(() => syncIndicator(false));
    });
  });

  $effect(() => {
    const el = trackEl;
    void tabs;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      syncIndicator(false);
    });
    ro.observe(el);
    for (const btn of el.querySelectorAll<HTMLElement>('.uiv2-island-tabs__item')) {
      ro.observe(btn);
    }
    return () => ro.disconnect();
  });

  function handleWheel(e: WheelEvent) {
    const el = trackEl;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta === 0) return;
    e.preventDefault();
    el.scrollLeft += delta;
    updateFade();
  }
</script>

<div class="uiv2-island-tabs {className}">
  <div
    bind:this={trackEl}
    class="uiv2-island-tabs__track"
    class:uiv2-island-tabs__track--fade-left={fadeLeft}
    class:uiv2-island-tabs__track--fade-right={fadeRight}
    role="tablist"
    aria-label={ariaLabel}
    onscroll={updateFade}
    onwheel={handleWheel}
  >
    {#if indicator.ready}
      <span
        class="uiv2-island-tabs__indicator"
        style={`transform:translate3d(${indicator.left}px, 0, 0);width:${indicator.width}px;`}
        aria-hidden="true"
      ></span>
    {/if}
    {#each tabs as tab (tab.id)}
      {@const isOn = tab.id === activeId}
      {@const rawBadge = tab.badge != null && tab.badge !== '' ? tab.badge : undefined}
      {@const showBadge = rawBadge !== undefined && (!activeOnlyBadge || isOn)}
      {@const shownBadge = showBadge ? rawBadge : lastBadges[tab.id]}
      {#if tab.dividerBefore}
        <span class="uiv2-island-tabs__sep" aria-hidden="true"></span>
      {/if}
      <button
        type="button"
        role="tab"
        class="uiv2-island-tabs__item"
        class:uiv2-island-tabs__item--active={isOn}
        aria-selected={isOn}
        onclick={() => onChange(tab.id)}
      >
        <span class="uiv2-island-tabs__content">
          <span class="uiv2-island-tabs__label">{tab.label}</span>
          {#if shownBadge != null && shownBadge !== ''}
            <span
              class="uiv2-island-tabs__badge"
              class:uiv2-island-tabs__badge--visible={showBadge}
              aria-hidden={!showBadge}
            >
              <span class="uiv2-island-tabs__badge-inner">{shownBadge}</span>
            </span>
          {/if}
        </span>
      </button>
    {/each}
  </div>
</div>
