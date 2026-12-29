<script lang="ts" module>
  export type UiIslandTabItem = import('./types').UiIslandTabItem;
</script>

<script lang="ts">
  import { uiScrollBehavior } from '../../platform/tv';
  import { tick, untrack } from 'svelte';
  import { navigateTabs } from './tab-keys';

  interface Props {
    tabs: UiIslandTabItem[];
    activeId: string;
    ariaLabel?: string;
    class?: string;
    /** Если true — число плавно показывается только на выбранной вкладке (как в закладках верхнего островка). */
    activeOnlyBadge?: boolean;
    onChange: (id: string) => void;
    onTabContextMenu?: (id: string, event: MouseEvent) => void;
  }

  let {
    tabs,
    activeId,
    ariaLabel = 'Разделы',
    class: className = '',
    activeOnlyBadge = false,
    onChange,
    onTabContextMenu,
  }: Props = $props();

  const tabStop = $derived(tabs.some(tab => tab.id === activeId) ? activeId : tabs[0]?.id);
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
    const activeBtn = el.querySelector<HTMLButtonElement>('.ui-island-tabs__item--active');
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
    for (const btn of el.querySelectorAll<HTMLElement>('.ui-island-tabs__item')) {
      ro.observe(btn);
    }
    return () => ro.disconnect();
  });

  function handleWheel(e: WheelEvent) {
    const el = trackEl;
    if (!el || e.ctrlKey || e.defaultPrevented || el.scrollWidth <= el.clientWidth + 1) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta === 0) return;
    const previous = el.scrollLeft;
    el.scrollLeft += delta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1);
    if (previous !== el.scrollLeft) e.preventDefault();
    updateFade();
  }
</script>

<div data-ukv3="UiIslandTabs" class="ui-island-tabs {className}">
  <div
    bind:this={trackEl}
    class="ui-island-tabs__track"
    class:ui-island-tabs__track--fade-left={fadeLeft}
    class:ui-island-tabs__track--fade-right={fadeRight}
    role="tablist"
    tabindex="-1"
    aria-label={ariaLabel}
    onscroll={updateFade}
    onwheel={handleWheel}
    onkeydown={navigateTabs}
  >
    {#if indicator.ready}
      <span
        class="ui-island-tabs__indicator"
        style:transform={`translateX(${indicator.left}px) scaleX(${indicator.width / 100})`}
        aria-hidden="true"
      ></span>
    {/if}
    {#each tabs as tab (tab.id)}
      {@const isOn = tab.id === activeId}
      {@const rawBadge = tab.badge != null && tab.badge !== '' ? tab.badge : undefined}
      {@const showBadge = rawBadge !== undefined && (!activeOnlyBadge || isOn)}
      {@const shownBadge = showBadge ? rawBadge : lastBadges[tab.id]}
      {#if tab.dividerBefore}
        <span class="ui-island-tabs__sep" aria-hidden="true"></span>
      {/if}
      <button
        type="button"
        role="tab"
        class="ui-island-tabs__item"
        class:ui-island-tabs__item--active={isOn}
        aria-selected={isOn}
        tabindex={tab.id === tabStop ? 0 : -1}
        oncontextmenu={(event) => {
          if (!onTabContextMenu) return;
          event.preventDefault();
          onTabContextMenu(tab.id, event);
        }}
        onclick={() => onChange(tab.id)}
      >
        <span class="ui-island-tabs__content">
          <span class="ui-island-tabs__label">{tab.label}</span>
          {#if shownBadge != null && shownBadge !== ''}
            <span
              class="ui-island-tabs__badge"
              class:ui-island-tabs__badge--visible={showBadge}
              aria-hidden={!showBadge}
            >
              <span class="ui-island-tabs__badge-inner">{shownBadge}</span>
            </span>
          {/if}
        </span>
      </button>
    {/each}
  </div>
</div>
