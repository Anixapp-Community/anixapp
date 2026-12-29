<script lang="ts">
  import { uiScrollBehavior } from '../../platform/tv';
  import { tick } from 'svelte';
  import { iconChevronLeft, iconChevronRight } from './icons';
  import UiIconButton from './UiIconButton.svelte';

  export type UiBreadcrumbItem = {
    id: string;
    label: string;
  };

  type Props = {
    items: UiBreadcrumbItem[];
    activeIndex?: number;
    backLabel?: string;
    forwardLabel?: string;
    /** Стрелки всегда видны (для превью / постоянного хрома) */
    alwaysShowArrows?: boolean;
    onBack?: () => void;
    onForward?: () => void;
    onSelect?: (index: number) => void;
  };

  let {
    items,
    activeIndex = 0,
    backLabel = 'Назад',
    forwardLabel = 'Вперёд',
    alwaysShowArrows = false,
    onBack,
    onForward,
    onSelect,
  }: Props = $props();

  let rootEl = $state<HTMLElement | undefined>();
  let crumbsEl = $state<HTMLElement | undefined>();
  let hovered = $state(false);
  /** Только клавиатурный фокус — клик мышью не держит стрелки */
  let keyboardFocus = $state(false);
  let fadeLeft = $state(false);
  let fadeRight = $state(false);

  const safeIndex = $derived(
    items.length === 0 ? 0 : Math.max(0, Math.min(activeIndex, items.length - 1)),
  );
  const canBack = $derived(safeIndex > 0);
  const canForward = $derived(safeIndex < items.length - 1);
  const showArrows = $derived(alwaysShowArrows || hovered || keyboardFocus);

  function updateFade() {
    const root = crumbsEl;
    if (!root) {
      fadeLeft = false;
      fadeRight = false;
      return;
    }
    const maxScroll = root.scrollWidth - root.clientWidth;
    if (maxScroll <= 2) {
      fadeLeft = false;
      fadeRight = false;
      return;
    }
    fadeLeft = root.scrollLeft > 2;
    fadeRight = root.scrollLeft < maxScroll - 2;
  }

  function ensureActiveVisible(instant = false) {
    const root = crumbsEl;
    if (!root) return;
    const maxScroll = Math.max(0, root.scrollWidth - root.clientWidth);
    if (maxScroll <= 1) {
      if (root.scrollLeft !== 0) root.scrollLeft = 0;
      updateFade();
      return;
    }

    let target: number;
    if (safeIndex <= 0) {
      target = 0;
    } else if (safeIndex >= items.length - 1) {
      target = maxScroll;
    } else {
      const crumbs = root.querySelectorAll<HTMLElement>('.ui-breadcrumbs__crumb');
      const active = crumbs[safeIndex] ?? root.querySelector<HTMLElement>('.ui-breadcrumbs__crumb--active');
      if (!active) {
        updateFade();
        return;
      }
      const rootRect = root.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const activeCenter = root.scrollLeft + (activeRect.left - rootRect.left) + activeRect.width / 2;
      target = Math.max(0, Math.min(activeCenter - root.clientWidth / 2, maxScroll));
    }

    if (Math.abs(target - root.scrollLeft) > 1) {
      if (instant) {
        root.scrollLeft = target;
      } else {
        root.scrollTo({ left: target, behavior: uiScrollBehavior() });
      }
    }
    updateFade();
  }

  function onCrumbsWheel(e: WheelEvent) {
    const root = crumbsEl;
    if (!root || root.scrollWidth <= root.clientWidth + 2) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!delta) return;
    e.preventDefault();
    root.scrollLeft += delta;
    updateFade();
  }

  function blurIfInside() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && rootEl?.contains(active)) {
      active.blur();
    }
    keyboardFocus = false;
  }

  function handleBack() {
    if (!canBack) return;
    onBack?.();
    blurIfInside();
  }

  function handleForward() {
    if (!canForward) return;
    onForward?.();
    blurIfInside();
  }

  function handleSelect(index: number) {
    if (index === safeIndex) {
      ensureActiveVisible(false);
      blurIfInside();
      return;
    }
    onSelect?.(index);
    blurIfInside();
  }

  function onMouseLeave() {
    hovered = false;
    blurIfInside();
  }

  function onFocusIn(e: FocusEvent) {
    // Tab / клавиатура → :focus-visible; клик мышью — нет
    const t = e.target;
    if (t instanceof HTMLElement && t.matches(':focus-visible')) {
      keyboardFocus = true;
    }
  }

  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget;
    if (next instanceof Node && rootEl?.contains(next)) return;
    keyboardFocus = false;
  }

  $effect(() => {
    void safeIndex;
    void items.length;
    void showArrows;
    let cancelled = false;
    void tick().then(() => {
      if (cancelled) return;
      requestAnimationFrame(() => {
        if (!cancelled) ensureActiveVisible(false);
      });
    });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const root = crumbsEl;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      updateFade();
    });
    ro.observe(root);
    return () => ro.disconnect();
  });
</script>

<div data-ukv3="UiBreadcrumbs"
  bind:this={rootEl}
  class="ui-breadcrumbs"
  class:ui-breadcrumbs--arrows={showArrows}
  role="navigation"
  aria-label="Навигация"
  onmouseenter={() => { hovered = true; }}
  onmouseleave={onMouseLeave}
  onfocusin={onFocusIn}
  onfocusout={onFocusOut}
>
  <UiIconButton
    label={backLabel}
    disabled={!canBack}
    tabindex={showArrows ? 0 : -1}
    onclick={handleBack}
  >
    {@html iconChevronLeft(18)}
  </UiIconButton>

  <div
    class="ui-breadcrumbs__pill"
    class:ui-breadcrumbs__pill--fade-left={fadeLeft}
    class:ui-breadcrumbs__pill--fade-right={fadeRight}
    bind:this={crumbsEl}
    onscroll={updateFade}
    onwheel={onCrumbsWheel}
  >
    <div class="ui-breadcrumbs__track">
      {#each items as item, i (item.id)}
        {#if i > 0}
          <span class="ui-breadcrumbs__sep" aria-hidden="true"></span>
        {/if}
        <button
          type="button"
          class="ui-breadcrumbs__crumb"
          class:ui-breadcrumbs__crumb--active={i === safeIndex}
          onclick={() => handleSelect(i)}
          aria-current={i === safeIndex ? 'page' : undefined}
        >
          {item.label}
        </button>
      {/each}
    </div>
  </div>

  {#if canForward}
    <UiIconButton
      label={forwardLabel}
      disabled={!canForward}
      tabindex={showArrows ? 0 : -1}
      onclick={handleForward}
    >
      {@html iconChevronRight(18)}
    </UiIconButton>
  {/if}
</div>
