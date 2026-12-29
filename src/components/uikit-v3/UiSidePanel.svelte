<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cubicIn, quintOut } from 'svelte/easing';
  import SidebarPanelResizeHandle from '../SidebarPanelResizeHandle.svelte';

  interface Props {
    side?: 'left' | 'right';
    open?: boolean;
    widthPx: number;
    minWidthPx?: number;
    maxWidthPx?: number;
    ariaLabel: string;
    resizeLabel?: string;
    wrapClass?: string;
    shellClass?: string;
    resizable?: boolean;
    motion?: boolean;
    onWidthChange?: (widthPx: number) => void;
    onWidthCommit?: (widthPx: number) => void;
    onOutroStart?: () => void;
    onOutroEnd?: () => void;
    children: Snippet;
  }

  let {
    side = 'right',
    open = true,
    widthPx,
    minWidthPx,
    maxWidthPx,
    ariaLabel,
    resizeLabel = 'Изменить ширину панели',
    wrapClass = '',
    shellClass = '',
    resizable = true,
    motion = true,
    onWidthChange,
    onWidthCommit,
    onOutroStart,
    onOutroEnd,
    children,
  }: Props = $props();

  function drawerSlide(
    _node: HTMLElement,
    params: { width: number; duration?: number; easing?: (t: number) => number }
  ) {
    if (!motion) return { duration: 0 };
    const { width, duration = 340, easing = quintOut } = params;
    const travel = width + 24;
    return {
      duration,
      easing,
      css: (t: number) => {
        const x = -((1 - t) * travel);
        const opacity = t < 0.25 ? (t / 0.25).toFixed(3) : '1';
        return `transform: translate3d(${x.toFixed(1)}px, 0, 0); opacity: ${opacity}; --drawer-t: ${t.toFixed(3)};`;
      },
    };
  }
</script>

{#if side === 'left'}
  <aside
    class={`schedule-panel-wrap schedule-panel-wrap--left schedule-panel-wrap--open ${wrapClass}`.trim()}
    aria-label={ariaLabel}
  >
    <div
      data-ukv3="UiSidePanel"
      class={`schedule-panel-shell schedule-panel-shell--left ${shellClass}`.trim()}
      style={`width: ${widthPx}px`}
      in:drawerSlide={{ width: widthPx, duration: motion ? 340 : 0, easing: quintOut }}
      out:drawerSlide={{ width: widthPx, duration: motion ? 260 : 0, easing: cubicIn }}
      onoutrostart={onOutroStart}
      onoutroend={onOutroEnd}
    >
      <div class="schedule-panel-shell__body">
        {@render children()}
      </div>
      {#if resizable && onWidthChange}
        <SidebarPanelResizeHandle
          side="right"
          {widthPx}
          {minWidthPx}
          {maxWidthPx}
          label={resizeLabel}
          {onWidthChange}
          {onWidthCommit}
        />
      {/if}
    </div>
  </aside>
{:else}
  <aside
    class={`schedule-panel-wrap ${wrapClass}`.trim()}
    class:schedule-panel-wrap--open={open}
    aria-label={ariaLabel}
    aria-hidden={!open}
  >
    <div
      data-ukv3="UiSidePanel"
      class={`schedule-panel-shell ${shellClass}`.trim()}
      style={`width: ${widthPx}px`}
    >
      <div class="schedule-panel-shell__body">
        {@render children()}
      </div>
      {#if resizable && onWidthChange}
        <SidebarPanelResizeHandle
          side="left"
          {widthPx}
          {minWidthPx}
          {maxWidthPx}
          label={resizeLabel}
          {onWidthChange}
          {onWidthCommit}
        />
      {/if}
    </div>
  </aside>
{/if}
