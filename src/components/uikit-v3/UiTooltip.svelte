<script lang="ts" module>
  export type UiTooltipStatus = import('./types').UiTooltipStatus;
  export type UiTooltipLine = import('./types').UiTooltipLine;
</script>

<script lang="ts">
  import { uiDuration } from '../../utils/ui-motion';
  import type { Snippet } from 'svelte';
  import { tick } from 'svelte';
  import { getSidebarPopoverX } from '../../utils/sidebar-popover';
  import { scale } from 'svelte/transition';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { portal } from '../../actions/portal';
  import { getCssZoom, isTvMode } from '../../platform/tv';
  import { inputMode } from '../../stores/input-mode';

  type Placement = 'auto' | 'top' | 'bottom' | 'left' | 'right';

  type Props = {
    /** Однострочный текст (простой режим) */
    text?: string;
    /** Заголовок (расширенный режим) */
    title?: string;
    /** Описание под заголовком */
    description?: string;
    /** Строки «ключ — значение» */
    lines?: UiTooltipLine[];
    /** HTML-иконка слева от заголовка */
    icon?: string;
    /** Цветовой индикатор (ping / статус) */
    status?: UiTooltipStatus;
    /** Подпись справа (например «42 ms») */
    meta?: string;
    /** Произвольная разметка */
    content?: Snippet;
    /** Триггер */
    children?: Snippet;
    placement?: Placement;
    showDelay?: number;
    hideDelay?: number;
    disabled?: boolean;
    /**
     * Интерактивный tip: pointer-events + не закрывается при наведении на tip.
     * Нужен для popover с кнопками (TitleInfoTrigger и т.п.).
     */
    interactive?: boolean;
    /**
     * Позиция по X следует за курсором; по Y — край триггера (над/под полосой).
     * Для таймлайна плеера и похожих широких зон.
     */
    followCursor?: boolean;
    /** Растянуть триггер на ширину родителя */
    block?: boolean;
    /** Акцент тултипа */
    tone?: 'default' | 'danger';
    class?: string;
  };

  let {
    text = '',
    title = '',
    description = '',
    lines = [],
    icon,
    status,
    meta = '',
    content,
    children,
    placement = 'auto',
    showDelay = 120,
    hideDelay = 60,
    disabled = false,
    interactive = false,
    followCursor = false,
    block = false,
    tone = 'default',
    class: className = '',
  }: Props = $props();

  const GAP = 10;
  const EDGE = 12;
  const tipId = `ui-tooltip-${Math.random().toString(36).slice(2, 9)}`;

  let triggerEl = $state<HTMLElement | null>(null);
  let tipEl = $state<HTMLElement | null>(null);
  let visible = $state(false);
  let below = $state(true);
  let side: 'top' | 'bottom' | 'left' | 'right' = $state('bottom');
  let tipLeft = $state(0);
  let tipTop = $state(0);
  let cursorX = $state<number | null>(null);
  let showTimer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let autoDismissTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * После сворачивания/восстановления окна Windows присылает синтетический
   * mouseenter, из-за которого подсказка «запекалась» без наведения.
   * Показываем её снова только после реального движения курсора.
   */
  let showSuppressed = $state(false);
  /** Скрываем подсказку после клика по неинтерактивному триггеру до ухода курсора */
  let clickDismissed = $state(false);

  const hasStructured = $derived(!!title || !!description || lines.length > 0 || !!status || !!meta || !!icon);
  const hasContent = $derived(!!text || !!content || hasStructured);

  function hasExpandedTrigger(): boolean {
    if (!triggerEl) return false;
    return triggerEl.getAttribute('aria-expanded') === 'true'
      || triggerEl.querySelector('[aria-expanded="true"]') !== null;
  }

  function clearTimers() {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (autoDismissTimer) {
      clearTimeout(autoDismissTimer);
      autoDismissTimer = null;
    }
  }

  function layoutTip() {
    if (!triggerEl || !tipEl) return;

    const z = getCssZoom();
    const rawAnchor = triggerEl.getBoundingClientRect();
    const anchor = z === 1
      ? rawAnchor
      : {
          left: rawAnchor.left / z,
          right: rawAnchor.right / z,
          top: rawAnchor.top / z,
          bottom: rawAnchor.bottom / z,
          width: rawAnchor.width / z,
          height: rawAnchor.height / z,
        };
    const tw = tipEl.offsetWidth || tipEl.getBoundingClientRect().width / z;
    const th = tipEl.offsetHeight || tipEl.getBoundingClientRect().height / z;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const anchorCenterX =
      followCursor && cursorX != null ? cursorX / z : anchor.left + anchor.width / 2;
    const anchorCenterY = anchor.top + anchor.height / 2;

    if (placement === 'right' || placement === 'left') {
      side = placement;
      tipTop = Math.max(
        EDGE,
        Math.min(anchorCenterY - th / 2, vh - EDGE - th),
      );
      const rightX = triggerEl.closest('.sidebar')
        ? getSidebarPopoverX(triggerEl) / z
        : anchor.right + GAP;
      tipLeft =
        placement === 'right'
          ? Math.min(rightX, vw - EDGE - tw)
          : Math.max(EDGE, anchor.left - GAP - tw);
      below = false;
      return;
    }

    if (placement === 'bottom') {
      below = true;
      side = 'bottom';
    } else if (placement === 'top') {
      below = false;
      side = 'top';
    } else {
      const spaceAbove = anchor.top;
      const spaceBelow = vh - anchor.bottom;
      below = spaceBelow >= spaceAbove;
      side = below ? 'bottom' : 'top';
    }

    tipTop = below ? anchor.bottom + GAP : anchor.top - th - GAP;
    let left = anchorCenterX - tw / 2;
    left = Math.max(EDGE, Math.min(left, vw - EDGE - tw));
    tipLeft = left;
    tipTop = Math.max(EDGE, Math.min(tipTop, vh - EDGE - th));
  }

  async function updatePosition() {
    if (!triggerEl || !tipEl) return;
    await tick();
    layoutTip();
  }

  function scheduleShow() {
    if (disabled || !hasContent || clickDismissed || hasExpandedTrigger()) return;
    clearTimers();
    showTimer = setTimeout(async () => {
      showTimer = null;
      if (disabled || clickDismissed || hasExpandedTrigger()) return;
      visible = true;
      await tick();
      await updatePosition();
      requestAnimationFrame(() => updatePosition());
      if (!interactive && !className.includes('badge-tip-trigger') && (isTvMode() || $inputMode !== 'pointer')) {
        autoDismissTimer = setTimeout(() => {
          autoDismissTimer = null;
          visible = false;
        }, 1600);
      }
    }, showDelay);
  }

  function scheduleHide() {
    clearTimers();
    hideTimer = setTimeout(() => {
      hideTimer = null;
      visible = false;
    }, hideDelay);
  }

  function onTriggerEnter(e: MouseEvent | FocusEvent) {
    if (showSuppressed || clickDismissed || hasExpandedTrigger()) return;
    if (followCursor && e instanceof MouseEvent) cursorX = e.clientX;
    scheduleShow();
  }

  function onTriggerMove(e: MouseEvent) {
    // Реальное движение курсора снимает блокировку после blur/restore.
    if (showSuppressed) {
      if (e.movementX === 0 && e.movementY === 0) return;
      showSuppressed = false;
      if (!visible && !clickDismissed && !hasExpandedTrigger()) scheduleShow();
    }
    if (!followCursor) return;
    cursorX = e.clientX;
    if (visible) layoutTip();
  }

  function hideNow() {
    clearTimers();
    visible = false;
  }

  $effect(() => {
    if (disabled) hideNow();
  });

  function onWindowBlur() {
    showSuppressed = true;
    hideNow();
  }

  function onWindowFocus() {
    showSuppressed = true;
    hideNow();
  }

  function onWindowMouseMove(e: MouseEvent) {
    if (!showSuppressed) return;
    if (e.movementX !== 0 || e.movementY !== 0) showSuppressed = false;
  }

  function onVisibilityChange() {
    showSuppressed = true;
    hideNow();
  }

  function onTriggerLeave(e: FocusEvent | MouseEvent) {
    const related = (e as MouseEvent).relatedTarget as Node | null;
    if (related && triggerEl?.contains(related)) return;
    if (interactive && related && tipEl?.contains(related)) return;
    clickDismissed = false;
    scheduleHide();
  }

  function onTipEnter() {
    if (!interactive) return;
    clearTimers();
  }

  function onTipLeave(e: MouseEvent) {
    if (!interactive) return;
    const related = e.relatedTarget as Node | null;
    if (related && (triggerEl?.contains(related) || tipEl?.contains(related))) return;
    scheduleHide();
  }

  function onTriggerPointerDownCapture() {
    if (interactive) return;
    clickDismissed = true;
    hideNow();
  }

  /**
   * Клик по триггеру, который обработал вложенный элемент (preventDefault — например,
   * значок Anix+ открывает страницу поддержки), прячет подсказку. На тач-экранах
   * тап эмулирует mouseenter, а mouseleave не приходит — иначе tip «зависает» поверх.
   */
  function onTriggerClickCapture(e: MouseEvent) {
    if (!interactive) {
      clickDismissed = true;
      hideNow();
      return;
    }
    setTimeout(() => {
      if (e.defaultPrevented) hideNow();
    }, 0);
  }

  function onScrollOrResize() {
    if (!visible) return;
    if (!interactive && (isTvMode() || $inputMode !== 'pointer')) {
      hideNow();
      return;
    }
    updatePosition();
  }

  $effect(() => {
    if (!visible || typeof window === 'undefined') return;
    const onDismiss = () => {
      if (!interactive) hideNow();
    };
    const onCaptureScroll = () => {
      if (!interactive && (isTvMode() || $inputMode !== 'pointer')) {
        hideNow();
      } else {
        updatePosition();
      }
    };
    window.addEventListener('anix:dismissTooltips', onDismiss);
    document.addEventListener('scroll', onCaptureScroll, true);
    return () => {
      window.removeEventListener('anix:dismissTooltips', onDismiss);
      document.removeEventListener('scroll', onCaptureScroll, true);
    };
  });

  function onWindowKeydown(e: KeyboardEvent) {
    if (showSuppressed) showSuppressed = false;
    if (e.key === 'Escape' && visible) {
      clearTimers();
      visible = false;
    }
  }
</script>

<svelte:window
  onkeydown={onWindowKeydown}
  onscroll={onScrollOrResize}
  onresize={onScrollOrResize}
  onblur={onWindowBlur}
  onfocus={onWindowFocus}
  onmousemove={onWindowMouseMove}
/>
<svelte:document onvisibilitychange={onVisibilityChange} />

<span data-ukv3="UiTooltip"
  bind:this={triggerEl}
  class="ui-tooltip__trigger {className}"
  class:ui-tooltip__trigger--block={block}
  role="group"
  aria-describedby={visible && hasContent ? tipId : undefined}
  onmouseenter={onTriggerEnter}
  onmouseleave={onTriggerLeave}
  onmousemove={onTriggerMove}
  onpointerdowncapture={onTriggerPointerDownCapture}
  onclickcapture={onTriggerClickCapture}
  onfocusin={onTriggerEnter}
  onfocusout={onTriggerLeave}
>
  {@render children?.()}
</span>

{#if visible && hasContent}
  <div data-ukv3="UiTooltip"
    bind:this={tipEl}
    id={tipId}
    class="ui-tooltip"
    class:ui-tooltip--rich={hasStructured && !content}
    class:ui-tooltip--side={side === 'left' || side === 'right'}
    class:ui-tooltip--interactive={interactive}
    class:ui-tooltip--danger={tone === 'danger'}
    role={interactive ? 'dialog' : 'tooltip'}
    data-placement={side}
    style:left="{tipLeft}px"
    style:top="{tipTop}px"
    use:portal={{ lock: false }}
    in:scale={{ duration: uiDuration(180), start: 0.86, opacity: 0, easing: cubicOut }}
    out:scale={{ duration: uiDuration(130), start: 0.86, opacity: 0, easing: cubicIn }}
    onmouseenter={onTipEnter}
    onmouseleave={onTipLeave}
  >
    {#if content}
      <div class="ui-tooltip__content">
        {@render content()}
      </div>
    {:else if hasStructured}
      <div class="ui-tooltip__body">
        {#if title || status || icon || meta}
          <div class="ui-tooltip__head">
            <span class="ui-tooltip__head-main">
              {#if status}
                <span class="ui-status-dot ui-status-dot--{status}" aria-hidden="true"></span>
              {/if}
              {#if icon}
                <span class="ui-tooltip__icon">{@html icon}</span>
              {/if}
              {#if title}
                <span class="ui-tooltip__title">{title}</span>
              {/if}
            </span>
            {#if meta}
              <span
                class="ui-tooltip__meta"
                class:ui-tooltip__meta--badge={meta.trim().toLowerCase() === 'beta'}
              >{meta}</span>
            {/if}
          </div>
        {/if}
        {#if description}
          <p class="ui-tooltip__desc">{description}</p>
        {/if}
        {#if lines.length > 0}
          <dl class="ui-tooltip__lines">
            {#each lines as line (line.label)}
              <div class="ui-tooltip__line">
                <dt>{line.label}</dt>
                <dd>{line.value}</dd>
              </div>
            {/each}
          </dl>
        {/if}
      </div>
    {:else}
      <span class="ui-tooltip__text">{text}</span>
    {/if}
  </div>
{/if}
