<script lang="ts">
  import { isMobileMode } from '../../../platform/mobile';
  import type { Snippet } from 'svelte';

  interface Props {
    children: Snippet;
    /** Re-run scroll measurements when content changes */
    measureKey?: unknown;
    navClass?: string;
    scrollClass?: string;
    initialScrollLeft?: number;
    onScrollLeftChange?: (left: number) => void;
    /** Вертикальное колесо мышки крутит карусель влево-вправо (по умолчанию включено). */
    mapWheel?: boolean;
  }

  let {
    children,
    measureKey,
    navClass = '',
    scrollClass = '',
    initialScrollLeft = 0,
    onScrollLeftChange,
    mapWheel = true,
  }: Props = $props();

  const mobile = isMobileMode();
  const SCROLL_EDGE = 2;
  const JOG_TICK_COUNT = 9;
  const JOG_TICK_PITCH_PX = 56;
  const JOG_DEADZONE_PX = 4;

  let scrollEl = $state<HTMLDivElement | undefined>();
  let jogEl = $state<HTMLDivElement | undefined>();
  let wheelEl = $state<HTMLDivElement | undefined>();
  let canScrollLeft = $state(false);
  let canScrollRight = $state(false);
  let hasOverflow = $state(false);
  let hovered = $state(false);
  let jogDragging = $state(false);
  let wheelActive = $state(false);
  let initialScrollApplied = false;

  let wheelHideTimer: ReturnType<typeof setTimeout> | null = null;
  let wheelRaf = 0;
  let wheelTarget = 0;

  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragDeltaX = 0;
  let dragRaf = 0;
  let dragLastTs = 0;
  let currentShiftX = 0;
  let currentIntensity = 0;

  type TickStyle = { x: number; opacity: number; scaleY: number };
  let ticks = $state<TickStyle[]>(
    Array.from({ length: JOG_TICK_COUNT }, (_, i) => {
      const u = ((i + 0.5) / JOG_TICK_COUNT) * 2 - 1;
      const angle = u * (Math.PI / 2);
      const cosA = Math.max(0, Math.cos(angle));
      return {
        x: 50 + Math.sin(angle) * 43,
        opacity: 0.14 + 0.86 * Math.pow(cosA, 1.35),
        scaleY: 0.62 + 0.38 * cosA,
      };
    }),
  );

  function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  function cancelWheelAnim() {
    if (!wheelRaf) return;
    cancelAnimationFrame(wheelRaf);
    wheelRaf = 0;
  }

  function clampScroll(el: HTMLElement, left: number): number {
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    return Math.max(0, Math.min(max, left));
  }

  function updateTicks(scrollLeft: number, maxScroll: number) {
    const phase = scrollLeft / JOG_TICK_PITCH_PX;
    const frac = 1 - (((phase % 1) + 1) % 1);
    const halfPi = Math.PI / 2;
    const leftAllow = Math.max(0, Math.min(1, scrollLeft / 100));
    const rightAllow = Math.max(0, Math.min(1, (maxScroll - scrollLeft) / 100));

    const next: TickStyle[] = new Array(JOG_TICK_COUNT);
    for (let i = 0; i < JOG_TICK_COUNT; i += 1) {
      const u = ((i + frac) / JOG_TICK_COUNT) * 2 - 1; // -1 (лево) .. +1 (право)
      const angle = u * halfPi;
      const x = 50 + Math.sin(angle) * 43;
      const cosA = Math.max(0, Math.cos(angle));
      let opacity = 0.14 + 0.86 * Math.pow(cosA, 1.35);

      if (u < -0.04) {
        const edgeMix = Math.min(1, (-u - 0.04) / 0.22);
        opacity *= 1 - edgeMix * (1 - leftAllow);
      } else if (u > 0.04) {
        const edgeMix = Math.min(1, (u - 0.04) / 0.22);
        opacity *= 1 - edgeMix * (1 - rightAllow);
      }

      next[i] = { x, opacity, scaleY: 0.62 + 0.38 * cosA };
    }
    ticks = next;
  }

  function pulseWheelActive() {
    wheelActive = true;
    if (wheelHideTimer) clearTimeout(wheelHideTimer);
    wheelHideTimer = setTimeout(() => {
      wheelHideTimer = null;
      wheelActive = false;
    }, 900);
  }

  function tickWheel() {
    const el = scrollEl;
    if (!el) {
      wheelRaf = 0;
      return;
    }
    wheelTarget = clampScroll(el, wheelTarget);
    const cur = el.scrollLeft;
    const dist = wheelTarget - cur;
    if (Math.abs(dist) < 0.4) {
      el.scrollLeft = wheelTarget;
      wheelRaf = 0;
      return;
    }
    el.scrollLeft = cur + dist * 0.22;
    wheelRaf = requestAnimationFrame(tickWheel);
  }

  function onWheel(e: WheelEvent) {
    const el = scrollEl;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) {
      pulseWheelActive();
      return;
    }

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const goingRight = e.deltaY > 0;
    const atEdge = goingRight
      ? el.scrollLeft >= maxScroll - 1
      : el.scrollLeft <= 1;

    // Если карусель уже упёрлась в край в этом направлении — не блокируем прокрутку страницы
    if (atEdge && !jogEl?.contains(e.target as Node)) return;

    e.preventDefault();
    pulseWheelActive();

    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 16;
    else if (e.deltaMode === 2) delta *= el.clientWidth;

    if (prefersReducedMotion()) {
      cancelWheelAnim();
      el.scrollLeft = clampScroll(el, el.scrollLeft + delta);
      return;
    }

    if (!wheelRaf) wheelTarget = el.scrollLeft;
    wheelTarget = clampScroll(el, wheelTarget + delta);
    if (!wheelRaf) wheelRaf = requestAnimationFrame(tickWheel);
  }

  function updateScrollState() {
    const el = scrollEl;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const maxScroll = Math.max(0, scrollWidth - clientWidth);
    const overflow = maxScroll > 1;
    hasOverflow = overflow;
    canScrollLeft = overflow && scrollLeft > SCROLL_EDGE;
    canScrollRight = overflow && scrollLeft < maxScroll - SCROLL_EDGE;
    if (overflow) updateTicks(scrollLeft, maxScroll);
  }

  function clampDragDelta(deltaX: number): number {
    const el = scrollEl;
    if (!el) return 0;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (deltaX < 0 && el.scrollLeft <= 0.5) return 0;
    if (deltaX > 0 && el.scrollLeft >= maxScroll - 0.5) return 0;
    return deltaX;
  }

  function stepJogVisualDrag(rawDeltaX: number) {
    if (!jogEl) return;
    const delta = clampDragDelta(rawDeltaX);
    const abs = Math.abs(delta);
    const targetShift = Math.sign(delta) * Math.min(34, Math.pow(abs, 0.78) * 1.6);
    const targetIntensity = Math.min(1, Math.max(0, (abs - JOG_DEADZONE_PX) / 145));

    const hitEdge = delta === 0 && Math.abs(rawDeltaX) >= JOG_DEADZONE_PX;
    const factor = hitEdge ? 0.16 : 0.36;
    currentShiftX += (targetShift - currentShiftX) * factor;
    currentIntensity += (targetIntensity - currentIntensity) * factor;

    if (Math.abs(currentShiftX) < 0.05 && targetShift === 0) currentShiftX = 0;
    if (currentIntensity < 0.005 && targetIntensity === 0) currentIntensity = 0;

    jogEl.style.setProperty('--jog-shift-x', `${currentShiftX.toFixed(1)}px`);
    jogEl.style.setProperty('--jog-intensity', currentIntensity.toFixed(3));
  }

  function jogDragTick(now: number) {
    if (!jogDragging || !scrollEl) {
      dragRaf = 0;
      return;
    }
    const dt = dragLastTs ? Math.min(0.05, (now - dragLastTs) / 1000) : 0.016;
    dragLastTs = now;

    const delta = clampDragDelta(dragDeltaX);
    const abs = Math.abs(delta);
    if (abs >= JOG_DEADZONE_PX) {
      const norm = Math.min(1, (abs - JOG_DEADZONE_PX) / 145);
      const pxPerSec = (140 + 4400 * Math.pow(norm, 2.2)) * Math.sign(delta);
      scrollEl.scrollLeft += pxPerSec * dt;
    }
    stepJogVisualDrag(dragDeltaX);

    dragRaf = requestAnimationFrame(jogDragTick);
  }

  function stopJogDrag() {
    if (!jogDragging) return;
    jogDragging = false;
    if (dragRaf) {
      cancelAnimationFrame(dragRaf);
      dragRaf = 0;
    }
    dragLastTs = 0;
    dragDeltaX = 0;
    currentShiftX = 0;
    currentIntensity = 0;
    if (jogEl) {
      jogEl.style.setProperty('--jog-shift-x', '0px');
      jogEl.style.setProperty('--jog-intensity', '0');
    }
    document.body.classList.remove('uiv2-scroll-dragging');
    document.body.style.userSelect = '';
    try {
      if (wheelEl && dragPointerId != null) wheelEl.releasePointerCapture?.(dragPointerId);
    } catch { /* ignore */ }
    dragPointerId = null;
    document.removeEventListener('pointermove', onJogPointerMove, true);
    document.removeEventListener('pointerup', onJogPointerUp, true);
    document.removeEventListener('pointercancel', onJogPointerUp, true);
    document.removeEventListener('keydown', onJogKeyDown, true);
    window.removeEventListener('blur', stopJogDrag);
  }

  function onJogPointerMove(e: PointerEvent) {
    if (dragPointerId == null || e.pointerId !== dragPointerId) return;
    dragDeltaX = e.clientX - dragStartX;
  }

  function onJogPointerUp(e: PointerEvent) {
    if (dragPointerId == null || e.pointerId !== dragPointerId) return;
    stopJogDrag();
  }

  function onJogKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') stopJogDrag();
  }

  function onJogPointerDown(e: PointerEvent) {
    if (!scrollEl || !wheelEl || !hasOverflow || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();
    e.stopPropagation();
    cancelWheelAnim();

    jogDragging = true;
    dragPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragDeltaX = 0;
    currentShiftX = 0;
    currentIntensity = 0;
    dragLastTs = 0;

    document.body.classList.add('uiv2-scroll-dragging');
    document.body.style.userSelect = 'none';
    wheelEl.setPointerCapture?.(e.pointerId);

    document.addEventListener('pointermove', onJogPointerMove, true);
    document.addEventListener('pointerup', onJogPointerUp, true);
    document.addEventListener('pointercancel', onJogPointerUp, true);
    document.addEventListener('keydown', onJogKeyDown, true);
    window.addEventListener('blur', stopJogDrag);

    dragRaf = requestAnimationFrame(jogDragTick);
  }

  $effect(() => {
    measureKey;
    mapWheel;
    const el = scrollEl;
    if (!el) return;

    const update = () => {
      requestAnimationFrame(updateScrollState);
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);

    const onScroll = () => {
      updateScrollState();
      onScrollLeftChange?.(el.scrollLeft);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
    if (mapWheel) el.addEventListener('wheel', onWheel, { passive: false });

    if (!initialScrollApplied && initialScrollLeft > 0) {
      requestAnimationFrame(() => {
        if (scrollEl) scrollEl.scrollLeft = initialScrollLeft;
        initialScrollApplied = true;
      });
    }

    return () => {
      cancelWheelAnim();
      stopJogDrag();
      if (wheelHideTimer) clearTimeout(wheelHideTimer);
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', update);
    };
  });

  const showJog = $derived(!mobile && hasOverflow && (hovered || jogDragging || wheelActive));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="release-page__carousel-nav {navClass}"
  class:release-page__carousel-nav--overflow={hasOverflow}
  class:release-page__carousel-nav--can-left={canScrollLeft}
  class:release-page__carousel-nav--can-right={canScrollRight}
  onpointerenter={() => { hovered = true; }}
  onpointerleave={() => { hovered = false; }}
>
  <div class="release-page__carousel-scroll {scrollClass}" bind:this={scrollEl}>
    {@render children()}
  </div>

  <div
    class="release-page__carousel-fade release-page__carousel-fade--left"
    class:release-page__carousel-fade--visible={canScrollLeft}
    aria-hidden="true"
  ></div>

  <div
    class="release-page__carousel-fade release-page__carousel-fade--right"
    class:release-page__carousel-fade--visible={canScrollRight}
    aria-hidden="true"
  ></div>

  {#if !mobile && hasOverflow}
    <div
      bind:this={jogEl}
      class="uiv2-carousel-jog"
      class:uiv2-carousel-jog--visible={showJog}
      class:uiv2-carousel-jog--dragging={jogDragging}
      onpointerenter={() => { hovered = true; }}
      onwheel={onWheel}
    >
      <div
        bind:this={wheelEl}
        class="uiv2-carousel-jog__wheel"
        role="slider"
        aria-label="Горизонтальная прокрутка"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={scrollEl && scrollEl.scrollWidth > scrollEl.clientWidth
          ? Math.round((scrollEl.scrollLeft / (scrollEl.scrollWidth - scrollEl.clientWidth)) * 100)
          : 0}
        tabindex="-1"
        onpointerdown={onJogPointerDown}
      >
        {#each ticks as t, i (i)}
          <span
            class="uiv2-carousel-jog__tick"
            style:left={`${t.x.toFixed(2)}%`}
            style:opacity={t.opacity.toFixed(3)}
            style:transform={`translate(-50%, -50%) scaleY(${t.scaleY.toFixed(3)})`}
          ></span>
        {/each}
      </div>
    </div>
  {/if}
</div>
