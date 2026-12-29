/**
 * UIKit v3 — кастомный скролл (вертикальный / горизонтальный).
 *
 * Ожидает внутри root:
 *   - viewport: `.ui-scroll-area__viewport` или `[data-ui-scroll]`
 *   - v-track / v-thumb, h-track / h-thumb (опционально по axis)
 */

import { uiScrollBehavior, isTvMode } from '../platform/tv';

export type UiScrollAxis = 'y' | 'x' | 'both';

export type UiCustomScrollOptions = {
  axis?: UiScrollAxis;
  viewportSelector?: string;
  /** Показывать ползунок при любой прокрутке (пальцем нет ни колеса, ни наведения). */
  showOnScroll?: boolean;
};

const DEFAULT_VIEWPORT = '.ui-scroll-area__viewport, [data-ui-scroll]';
const SCROLLBAR_PROXIMITY = 56;
const THUMB_MIN = 20;
const SCROLLBAR_SHOW_DURATION = 1500;
const JOG_MIN_VIEWPORT_HEIGHT = 150;
const JOG_TICK_COUNT = 9;
const JOG_TICK_PITCH_PX = 56;
const JOG_DEADZONE_PX = 4;

function resolveViewport(root: HTMLElement, selector: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(selector);
}

export function uiCustomScroll(
  root: HTMLElement,
  options: UiCustomScrollOptions = {},
): { destroy(): void; update(next: UiCustomScrollOptions): void } {
  if (isTvMode() || (typeof document !== 'undefined' && document.documentElement.classList.contains('tv-app'))) {
    return { destroy() {}, update() {} };
  }

  let axis: UiScrollAxis = options.axis ?? 'y';
  let viewportSelector = options.viewportSelector ?? DEFAULT_VIEWPORT;
  let showOnScroll = options.showOnScroll ?? false;

  const vTrack = root.querySelector<HTMLElement>('.ui-scroll-area__v-track');
  const vThumb = root.querySelector<HTMLElement>('.ui-scroll-area__v-thumb');
  const hTrack = root.querySelector<HTMLElement>('.ui-scroll-area__h-track');
  const hThumb = root.querySelector<HTMLElement>('.ui-scroll-area__h-thumb');

  let scrollEl: HTMLElement | null = null;
  let vVisible = false;
  let hVisible = false;
  let scrollbarsVisible = false;
  let isDraggingV = false;
  let isDraggingH = false;
  let scrollbarHideTimeout: ReturnType<typeof setTimeout> | null = null;
  let ro: ResizeObserver | null = null;
  let mo: MutationObserver | null = null;
  let drawerMo: MutationObserver | null = null;
  let drawerMoRaf = 0;

  let dragPointerId: number | null = null;
  let dragRaf = 0;
  let dragAxis: 'v' | 'h' | null = null;
  let dragGrabOffsetRatio = 0;
  let dragThumbEl: HTMLElement | null = null;

  // ── Сегментный Jog-Wheel скролл ──
  function isCompactOrTouch(): boolean {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth <= 900) return true;
    try {
      return window.matchMedia('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  }
  const JOG_WHEEL_H = 92;
  const JOG_ARC_X = 14;
  const JOG_ARC_Y = JOG_WHEEL_H / 2 + 8; // 54px: компактный зазор без наложения
  const JOG_DOT_STEP = 9;

  let jogMode = false;
  let jogRoot: HTMLDivElement | null = null;
  let jogDotsLayer: HTMLDivElement | null = null;
  let jogWheelEl: HTMLDivElement | null = null;
  let jogDotEls: HTMLButtonElement[] = [];
  let jogTicks: HTMLSpanElement[] = [];
  let lastSegCount = 0;
  let jogDragging = false;
  let jogDragStartY = 0;
  let jogDragDeltaY = 0;
  let jogVelocityRaf = 0;
  let jogLastFrameTs = 0;
  let jogTargetFloatIdx = 0;
  let jogDisplayFloatIdx = 0;
  let jogDotAnimRaf = 0;
  let jogInitializedIdx = false;
  let jogCurrentShift = 0;
  let jogCurrentIntensity = 0;
  let jogDrawerHost: HTMLElement | null = null;
  let jogRailHost: HTMLElement | null = null;
  let jogRailPage: HTMLElement | null = null;
  let jogRailTight = false;
  let jogRailHovered = false;
  let jogRailLeaveTimer: ReturnType<typeof setTimeout> | null = null;
  let jogOutsideSide: 'right' | 'left' | null = null;

  function onRailEnter() {
    if (jogRailLeaveTimer) {
      clearTimeout(jogRailLeaveTimer);
      jogRailLeaveTimer = null;
    }
    jogRailHovered = true;
    setScrollbarsVisible(true);
  }

  function onRailLeave(e: MouseEvent) {
    const related = e.relatedTarget as Node | null;
    const stillInside =
      related != null
      && ((jogRailHost?.contains(related) ?? false) || (vTrack?.contains(related) ?? false));
    if (stillInside) return;
    if (jogRailLeaveTimer) clearTimeout(jogRailLeaveTimer);
    jogRailLeaveTimer = setTimeout(() => {
      jogRailLeaveTimer = null;
      jogRailHovered = false;
      if (!isDraggingV) setScrollbarsVisible(false);
    }, 240);
  }

  function detachRailHoverListeners() {
    if (jogRailLeaveTimer) {
      clearTimeout(jogRailLeaveTimer);
      jogRailLeaveTimer = null;
    }
    if (jogRailHost) {
      jogRailHost.removeEventListener('mouseenter', onRailEnter);
      jogRailHost.removeEventListener('mouseleave', onRailLeave);
    }
    if (vTrack) {
      vTrack.removeEventListener('mouseenter', onRailEnter);
      vTrack.removeEventListener('mouseleave', onRailLeave);
    }
    if (jogRailPage) {
      jogRailPage.classList.remove('ui-scroll-area--nested-jog-active');
    }
    jogRailHost = null;
    jogRailPage = null;
    jogRailTight = false;
    jogRailHovered = false;
  }

  function mountVTrackToDrawerIfNeeded() {
    if (!vTrack) return;
    const railHost = root.closest<HTMLElement>('.feed-channels-rail-host');
    if (railHost) {
      if (vTrack.parentElement !== railHost) {
        railHost.appendChild(vTrack);
      }
      if (jogRailHost !== railHost) {
        detachRailHoverListeners();
        jogRailHost = railHost;
        railHost.addEventListener('mouseenter', onRailEnter);
        railHost.addEventListener('mouseleave', onRailLeave);
        vTrack.addEventListener('mouseenter', onRailEnter);
        vTrack.addEventListener('mouseleave', onRailLeave);
      }
      jogDrawerHost = railHost;
      jogRailPage = railHost.closest<HTMLElement>('.page.ui-scroll-area');
      const pageRight = jogRailPage
        ? jogRailPage.getBoundingClientRect().right
        : window.innerWidth;
      const rect = railHost.getBoundingClientRect();
      const spaceRight = pageRight - rect.right;
      jogRailTight = spaceRight < 84;
      jogOutsideSide = 'right';
      vTrack.classList.remove(
        'ui-scroll-area__v-track--drawer-outside',
        'ui-scroll-area__v-track--drawer-outside-left',
        'ui-scroll-area__v-track--popup-outside',
        'ui-scroll-area__v-track--popup-outside-left',
      );
      vTrack.classList.add('ui-scroll-area__v-track--rail-outside');
      vTrack.classList.toggle('ui-scroll-area__v-track--rail-tight', jogRailTight);
      return;
    }

    const popup = root.closest<HTMLElement>('.ui-popup-menu__panel, [data-ui-popup-outside-host]');
    if (popup) {
      const rect = popup.getBoundingClientRect();
      const stripW = 46;
      const edgePad = 8;
      const container = popup.closest('.ui-popup-menu');
      const siblings = container
        ? Array.from(container.querySelectorAll<HTMLElement>('.ui-popup-menu__panel')).filter((el) => {
            if (el === popup) return false;
            const sr = el.getBoundingClientRect();
            return sr.width > 0 && sr.height > 0;
          })
        : [];
      const overlapsSibling = (x1: number, x2: number) =>
        siblings.some((sib) => {
          const sr = sib.getBoundingClientRect();
          const overlapX = x1 < sr.right + 8 && x2 > sr.left - 8;
          const overlapY = rect.top < sr.bottom && rect.bottom > sr.top;
          return overlapX && overlapY;
        });

      const canRight =
        !popup.classList.contains('ui-popup-menu__panel--bridge-right')
        && window.innerWidth - rect.right - edgePad >= stripW
        && !overlapsSibling(rect.right, rect.right + stripW);
      const canLeft =
        !popup.classList.contains('ui-popup-menu__panel--bridge-left')
        && rect.left - edgePad >= stripW
        && !overlapsSibling(rect.left - stripW, rect.left);

      vTrack.classList.remove(
        'ui-scroll-area__v-track--rail-outside',
        'ui-scroll-area__v-track--rail-tight',
        'ui-scroll-area__v-track--drawer-outside',
        'ui-scroll-area__v-track--drawer-outside-left',
        'ui-scroll-area__v-track--popup-outside',
        'ui-scroll-area__v-track--popup-outside-left',
      );

      if (canRight || canLeft) {
        const flipLeft = !canRight && canLeft;
        if (vTrack.parentElement !== popup) {
          popup.appendChild(vTrack);
        }
        jogDrawerHost = popup;
        jogOutsideSide = flipLeft ? 'left' : 'right';
        vTrack.classList.add(
          flipLeft
            ? 'ui-scroll-area__v-track--popup-outside-left'
            : 'ui-scroll-area__v-track--popup-outside',
        );
      } else {
        // Both sides blocked by sibling submenu or viewport edge — keep neatly inside.
        if (vTrack.parentElement !== root && root.isConnected) {
          root.appendChild(vTrack);
        }
        jogDrawerHost = null;
        jogOutsideSide = null;
      }
      return;
    }

    const modal = root.closest<HTMLElement>('dialog[data-ukv3]');
    if (modal && !modal.dataset.side) {
      const rect = modal.getBoundingClientRect();
      const stripW = 48;
      const canRight = window.innerWidth - rect.right >= stripW;
      const canLeft = rect.left >= stripW;
      vTrack.classList.remove(
        'ui-scroll-area__v-track--rail-outside',
        'ui-scroll-area__v-track--rail-tight',
        'ui-scroll-area__v-track--drawer-outside',
        'ui-scroll-area__v-track--drawer-outside-left',
        'ui-scroll-area__v-track--popup-outside',
        'ui-scroll-area__v-track--popup-outside-left',
      );
      if (canRight || canLeft) {
        const flipLeft = !canRight && canLeft;
        if (vTrack.parentElement !== modal) {
          modal.appendChild(vTrack);
        }
        jogDrawerHost = modal;
        jogOutsideSide = flipLeft ? 'left' : 'right';
        vTrack.classList.add(
          flipLeft
            ? 'ui-scroll-area__v-track--popup-outside-left'
            : 'ui-scroll-area__v-track--popup-outside',
        );
      } else {
        if (vTrack.parentElement !== root && root.isConnected) {
          root.appendChild(vTrack);
        }
        jogDrawerHost = null;
        jogOutsideSide = null;
      }
      return;
    }

    const drawer = root.closest<HTMLElement>('.schedule-panel-shell--left');
    if (drawer) {
      if (vTrack.parentElement !== drawer) {
        drawer.appendChild(vTrack);
      }
      jogDrawerHost = drawer;
      jogOutsideSide = 'right';
      vTrack.classList.remove(
        'ui-scroll-area__v-track--rail-outside',
        'ui-scroll-area__v-track--rail-tight',
        'ui-scroll-area__v-track--drawer-outside-left',
        'ui-scroll-area__v-track--popup-outside',
        'ui-scroll-area__v-track--popup-outside-left',
      );
      vTrack.classList.add('ui-scroll-area__v-track--drawer-outside');
      return;
    }

    const rightDrawer = root.closest<HTMLElement>(
      [
        '.schedule-panel-shell:not(.schedule-panel-shell--left)',
        '.channel-create-modal__panel',
        '.blog-create-modal__panel',
        '.feed-dir-modal__panel',
        '.feed-sug-modal__panel',
        '.ui-menu-sheet.release-filter .ui-menu-sheet__panel',
        '.ui-choice-sheet--drawer .ui-choice-sheet__panel',
        '.aniai-drawer',
        '[data-ui-right-drawer-host]',
      ].join(', '),
    );
    if (rightDrawer && rightDrawer.getBoundingClientRect().left >= 44) {
      if (vTrack.parentElement !== rightDrawer) {
        rightDrawer.appendChild(vTrack);
      }
      jogDrawerHost = rightDrawer;
      jogOutsideSide = 'left';
      vTrack.classList.remove(
        'ui-scroll-area__v-track--rail-outside',
        'ui-scroll-area__v-track--rail-tight',
        'ui-scroll-area__v-track--drawer-outside',
        'ui-scroll-area__v-track--popup-outside',
        'ui-scroll-area__v-track--popup-outside-left',
      );
      vTrack.classList.add('ui-scroll-area__v-track--drawer-outside-left');
    }
  }

  function restoreVTrackFromDrawer() {
    detachRailHoverListeners();
    if (!vTrack) return;
    vTrack.classList.remove(
      'ui-scroll-area__v-track--rail-outside',
      'ui-scroll-area__v-track--rail-tight',
      'ui-scroll-area__v-track--drawer-outside',
      'ui-scroll-area__v-track--drawer-outside-left',
      'ui-scroll-area__v-track--popup-outside',
      'ui-scroll-area__v-track--popup-outside-left',
      'ui-scroll-area__v-track--jog',
      'ui-scroll-area__v-track--visible',
      'ui-scroll-area__v-track--dragging',
    );
    if (jogDrawerHost && vTrack.parentElement === jogDrawerHost && root.isConnected) {
      root.appendChild(vTrack);
    }
    jogDrawerHost = null;
    jogOutsideSide = null;
  }

  function ensureJogDom(): boolean {
    if (!vTrack || isCompactOrTouch()) return false;
    if (jogRoot && vTrack.contains(jogRoot)) return true;

    const wrap = document.createElement('div');
    wrap.className = 'ui-scroll-jog';

    const dotsLayer = document.createElement('div');
    dotsLayer.className = 'ui-scroll-jog__dots-layer';

    const wheel = document.createElement('div');
    wheel.className = 'ui-scroll-jog__wheel';

    const ticks: HTMLSpanElement[] = [];
    for (let i = 0; i < JOG_TICK_COUNT; i += 1) {
      const tick = document.createElement('span');
      tick.className = 'ui-scroll-jog__tick';
      wheel.appendChild(tick);
      ticks.push(tick);
    }

    wrap.appendChild(dotsLayer);
    wrap.appendChild(wheel);
    vTrack.appendChild(wrap);

    jogRoot = wrap;
    jogDotsLayer = dotsLayer;
    jogWheelEl = wheel;
    jogTicks = ticks;
    wheel.addEventListener('pointerdown', onJogWheelPointerDown);
    return true;
  }

  function stopJogDotAnim() {
    if (jogDotAnimRaf) {
      cancelAnimationFrame(jogDotAnimRaf);
      jogDotAnimRaf = 0;
    }
  }

  function destroyJogDom() {
    stopJogVelocity();
    stopJogDotAnim();
    if (jogWheelEl) {
      jogWheelEl.removeEventListener('pointerdown', onJogWheelPointerDown);
    }
    jogRoot?.remove();
    jogRoot = null;
    jogDotsLayer = null;
    jogWheelEl = null;
    jogDotEls = [];
    jogTicks = [];
    lastSegCount = 0;
    jogInitializedIdx = false;
    jogMode = false;
    restoreVTrackFromDrawer();
    root.classList.remove('ui-scroll-area--v-jog');
  }

  function scrollToSegment(segIdx: number) {
    if (!scrollEl || lastSegCount < 2) return;
    const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    const target = (segIdx / (lastSegCount - 1)) * maxScroll;
    scrollEl.scrollTo({ top: target, behavior: uiScrollBehavior() });
  }

  function ensureJogDots(segCount: number) {
    if (!jogDotsLayer || segCount === lastSegCount) return;
    const prevCount = lastSegCount;
    lastSegCount = segCount;

    // Инкрементально добавляем новые точки без пересоздания существующих
    while (jogDotEls.length < segCount) {
      const idx = jogDotEls.length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = prevCount > 0 ? 'ui-scroll-jog__dot ui-scroll-jog__dot--new' : 'ui-scroll-jog__dot';
      btn.dataset.segIdx = String(idx);
      btn.setAttribute('aria-label', `Экран ${idx + 1} из ${segCount}`);
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        scrollToSegment(idx);
        setScrollbarsVisible(true);
        scheduleScrollbarHide();
      });
      jogDotsLayer.appendChild(btn);
      jogDotEls.push(btn);
    }

    // Лишние точки с хвоста аккуратно убираем
    while (jogDotEls.length > segCount) {
      jogDotEls.pop()?.remove();
    }
  }

  function layoutJogDots(floatIdx: number) {
    if (!jogDotEls.length || !jogRoot) return;
    const halfPi = Math.PI / 2;
    const arcDir = jogOutsideSide === 'right' ? 1 : -1;
    let maxExtent = JOG_ARC_Y + 12;

    for (let i = 0; i < jogDotEls.length; i += 1) {
      const d = i - floatIdx;
      const absD = Math.abs(d);
      let x = 0;
      let y = 0;
      let active = 0;

      if (absD < 1) {
        const theta = absD * halfPi;
        x = arcDir * JOG_ARC_X * Math.cos(theta);
        y = Math.sign(d) * JOG_ARC_Y * Math.sin(theta);
        active = Math.pow(1 - absD, 1.4);
      } else {
        x = 0;
        y = Math.sign(d) * (JOG_ARC_Y + (absD - 1) * JOG_DOT_STEP);
      }

      if (Math.abs(y) + 12 > maxExtent) maxExtent = Math.abs(y) + 12;

      const dot = jogDotEls[i];
      dot.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      dot.style.setProperty('--dot-active', active.toFixed(3));
    }

    jogRoot.style.height = `${Math.ceil(maxExtent * 2)}px`;
  }

  function jogDotAnimStep() {
    jogDotAnimRaf = 0;
    if (!jogDotEls.length) return;
    const diff = jogTargetFloatIdx - jogDisplayFloatIdx;
    if (Math.abs(diff) < 0.002) {
      jogDisplayFloatIdx = jogTargetFloatIdx;
      layoutJogDots(jogDisplayFloatIdx);
      return;
    }
    jogDisplayFloatIdx += diff * 0.24;
    layoutJogDots(jogDisplayFloatIdx);
    jogDotAnimRaf = requestAnimationFrame(jogDotAnimStep);
  }

  function updateJogDots(segCount: number, floatIdx: number) {
    ensureJogDots(segCount);
    jogTargetFloatIdx = floatIdx;
    if (!jogInitializedIdx) {
      jogInitializedIdx = true;
      jogDisplayFloatIdx = floatIdx;
      layoutJogDots(jogDisplayFloatIdx);
      return;
    }
    if (Math.abs(jogTargetFloatIdx - jogDisplayFloatIdx) < 0.002) {
      jogDisplayFloatIdx = jogTargetFloatIdx;
      layoutJogDots(jogDisplayFloatIdx);
      return;
    }
    if (!jogDotAnimRaf) {
      jogDotAnimRaf = requestAnimationFrame(jogDotAnimStep);
    }
  }

  function updateJogTicks(scrollTop: number, maxScroll: number) {
    if (!jogTicks.length) return;
    const phase = scrollTop / JOG_TICK_PITCH_PX;
    const frac = 1 - (((phase % 1) + 1) % 1);
    const halfPi = Math.PI / 2;
    // Плавное скрытие полосок на той половине колёсика, куда дальше крутить уже некуда
    const topAllow = Math.max(0, Math.min(1, scrollTop / 110));
    const bottomAllow = Math.max(0, Math.min(1, (maxScroll - scrollTop) / 110));

    for (let i = 0; i < jogTicks.length; i += 1) {
      const u = ((i + frac) / JOG_TICK_COUNT) * 2 - 1; // -1 (верх) .. +1 (низ)
      const angle = u * halfPi;
      const yPct = 50 + Math.sin(angle) * 43;
      const cosA = Math.max(0, Math.cos(angle));
      let opacity = 0.14 + 0.86 * Math.pow(cosA, 1.35);

      if (u < -0.04) {
        const edgeMix = Math.min(1, (-u - 0.04) / 0.22);
        opacity *= 1 - edgeMix * (1 - topAllow);
      } else if (u > 0.04) {
        const edgeMix = Math.min(1, (u - 0.04) / 0.22);
        opacity *= 1 - edgeMix * (1 - bottomAllow);
      }

      const scaleX = 0.62 + 0.38 * cosA;
      const tick = jogTicks[i];
      tick.style.top = `${yPct.toFixed(2)}%`;
      tick.style.opacity = opacity.toFixed(3);
      tick.style.transform = `translate(-50%, -50%) scaleX(${scaleX.toFixed(3)})`;
    }
  }

  function stopJogVelocity() {
    if (jogVelocityRaf) {
      cancelAnimationFrame(jogVelocityRaf);
      jogVelocityRaf = 0;
    }
    jogLastFrameTs = 0;
    jogDragging = false;
    jogDragDeltaY = 0;
    jogCurrentShift = 0;
    jogCurrentIntensity = 0;
    vTrack?.classList.remove('ui-scroll-area__v-track--dragging');
    if (jogRoot) {
      jogRoot.classList.remove('ui-scroll-jog--dragging');
      jogRoot.style.setProperty('--jog-shift', '0px');
      jogRoot.style.setProperty('--jog-intensity', '0');
    }
  }

  function clampJogDelta(deltaY: number): number {
    if (!scrollEl) return 0;
    const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    if (deltaY < 0 && scrollEl.scrollTop <= 0.5) return 0;
    if (deltaY > 0 && scrollEl.scrollTop >= maxScroll - 0.5) return 0;
    return deltaY;
  }

  function stepJogVisualDrag(rawDeltaY: number) {
    if (!jogRoot) return;
    const delta = clampJogDelta(rawDeltaY);
    const abs = Math.abs(delta);
    const targetShift = Math.sign(delta) * Math.min(34, Math.pow(abs, 0.78) * 1.6);
    const targetIntensity = Math.min(1, Math.max(0, (abs - JOG_DEADZONE_PX) / 145));

    // При упоре в край плавно гасим смещение обратно в 0, без резкого рывка
    const hitEdge = delta === 0 && Math.abs(rawDeltaY) >= JOG_DEADZONE_PX;
    const factor = hitEdge ? 0.16 : 0.36;
    jogCurrentShift += (targetShift - jogCurrentShift) * factor;
    jogCurrentIntensity += (targetIntensity - jogCurrentIntensity) * factor;

    if (Math.abs(jogCurrentShift) < 0.05 && targetShift === 0) jogCurrentShift = 0;
    if (jogCurrentIntensity < 0.005 && targetIntensity === 0) jogCurrentIntensity = 0;

    jogRoot.style.setProperty('--jog-shift', `${jogCurrentShift.toFixed(1)}px`);
    jogRoot.style.setProperty('--jog-intensity', jogCurrentIntensity.toFixed(3));
  }

  function jogVelocityTick(now: number) {
    if (!jogDragging || !scrollEl) {
      jogVelocityRaf = 0;
      return;
    }
    const dt = jogLastFrameTs ? Math.min(0.05, (now - jogLastFrameTs) / 1000) : 0.016;
    jogLastFrameTs = now;

    const delta = clampJogDelta(jogDragDeltaY);
    const abs = Math.abs(delta);
    if (abs >= JOG_DEADZONE_PX) {
      const norm = Math.min(1, (abs - JOG_DEADZONE_PX) / 145);
      const pxPerSec = (140 + 5200 * Math.pow(norm, 2.2)) * Math.sign(delta);
      scrollEl.scrollTop += pxPerSec * dt;
    }
    stepJogVisualDrag(jogDragDeltaY);

    jogVelocityRaf = requestAnimationFrame(jogVelocityTick);
  }

  function onJogWheelPointerDown(e: PointerEvent) {
    if (!scrollEl || !jogWheelEl || !jogRoot || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (scrollEl.scrollHeight <= scrollEl.clientHeight + 1) return;

    e.preventDefault();
    e.stopPropagation();
    dragAxis = 'v';
    dragPointerId = e.pointerId;
    isDraggingV = true;
    jogDragging = true;
    jogDragStartY = e.clientY;
    jogDragDeltaY = 0;
    jogCurrentShift = 0;
    jogCurrentIntensity = 0;
    jogLastFrameTs = 0;

    setScrollbarsVisible(true);
    applyDraggingStyles(true);
    vTrack?.classList.add('ui-scroll-area__v-track--dragging');
    jogRoot.classList.add('ui-scroll-jog--dragging');
    dragThumbEl = jogWheelEl;
    jogWheelEl.setPointerCapture?.(e.pointerId);
    jogWheelEl.addEventListener('lostpointercapture', onLostPointerCapture, { once: true });

    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerUp, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', cancelDrag);
    document.addEventListener('visibilitychange', onVisibilityChange);

    jogVelocityRaf = requestAnimationFrame(jogVelocityTick);
  }

  function axisAllowsV() {
    return axis === 'y' || axis === 'both';
  }

  function axisAllowsH() {
    return axis === 'x' || axis === 'both';
  }

  function applyAxisClasses() {
    root.classList.toggle('ui-scroll-area--y', axisAllowsV());
    root.classList.toggle('ui-scroll-area--x', axisAllowsH());
  }

  function bindViewport() {
    scrollEl = resolveViewport(root, viewportSelector);
    if (!scrollEl) return false;
    scrollEl.setAttribute('data-ui-scroll', '');
    scrollEl.setAttribute('data-page-scroll', '');
    return true;
  }

  function setScrollbarsVisible(visible: boolean) {
    const shouldShow = visible || isDraggingV || isDraggingH;
    scrollbarsVisible = shouldShow;
    const railActive = jogRailHost
      ? (jogRailTight ? (shouldShow || jogRailHovered) : true)
      : true;
    const showV = (jogMode ? railActive : scrollbarsVisible) && vVisible;
    root.classList.toggle('ui-scroll-area--v-visible', showV);
    vTrack?.classList.toggle('ui-scroll-area__v-track--visible', showV);
    if (jogRailPage) {
      jogRailPage.classList.toggle(
        'ui-scroll-area--nested-jog-active',
        Boolean(jogRailHost && jogRailTight && showV),
      );
    }
    root.classList.toggle('ui-scroll-area--h-visible', scrollbarsVisible && hVisible);
  }

  function scheduleScrollbarHide() {
    if (scrollbarHideTimeout) clearTimeout(scrollbarHideTimeout);
    scrollbarHideTimeout = setTimeout(() => {
      scrollbarHideTimeout = null;
      if (!isDraggingV && !isDraggingH) setScrollbarsVisible(false);
    }, SCROLLBAR_SHOW_DURATION);
  }

  function isRootActiveInHost(): boolean {
    if (!root.isConnected) return false;
    if (root.closest('[aria-hidden="true"], [inert]')) return false;
    return true;
  }

  function updateVThumb() {
    if (!scrollEl || !vTrack || !vThumb || !axisAllowsV() || isCompactOrTouch()) {
      if (vThumb) vThumb.style.display = 'none';
      if (jogRoot) jogRoot.style.display = 'none';
      if (jogMode) {
        jogMode = false;
        root.classList.remove('ui-scroll-area--v-jog');
        vTrack?.classList.remove('ui-scroll-area__v-track--jog');
        restoreVTrackFromDrawer();
      }
      vVisible = false;
      return;
    }

    if (!isRootActiveInHost()) {
      vThumb.style.display = 'none';
      if (jogRoot) jogRoot.style.display = 'none';
      if (jogMode) {
        jogMode = false;
        root.classList.remove('ui-scroll-area--v-jog');
        vTrack.classList.remove('ui-scroll-area__v-track--jog');
        restoreVTrackFromDrawer();
      }
      vVisible = false;
      return;
    }

    const { scrollHeight, clientHeight, scrollTop } = scrollEl;
    if (scrollHeight <= clientHeight + 6) {
      vThumb.style.display = 'none';
      if (jogRoot) jogRoot.style.display = 'none';
      if (jogMode) {
        jogMode = false;
        root.classList.remove('ui-scroll-area--v-jog');
        vTrack.classList.remove('ui-scroll-area__v-track--jog');
        restoreVTrackFromDrawer();
      }
      vVisible = false;
      return;
    }

    vVisible = true;
    const useJog = !isCompactOrTouch() && clientHeight >= JOG_MIN_VIEWPORT_HEIGHT;
    if (useJog && ensureJogDom()) {
      jogMode = true;
      root.classList.add('ui-scroll-area--v-jog');
      vTrack.classList.add('ui-scroll-area__v-track--jog');
      mountVTrackToDrawerIfNeeded();
      vThumb.style.display = 'none';
      if (jogRoot) jogRoot.style.display = 'flex';

      const maxScroll = Math.max(1, scrollHeight - clientHeight);
      const availableForDots = Math.max(36, clientHeight - 140);
      const maxDots = Math.max(3, Math.min(12, Math.floor(availableForDots / JOG_DOT_STEP)));
      const segCount = Math.min(maxDots, Math.max(2, Math.ceil(scrollHeight / Math.max(1, clientHeight))));
      const progress = Math.max(0, Math.min(1, scrollTop / maxScroll));
      const floatIdx = progress * (segCount - 1);

      updateJogDots(segCount, floatIdx);
      updateJogTicks(scrollTop, maxScroll);
      return;
    }

    if (jogMode) {
      jogMode = false;
      root.classList.remove('ui-scroll-area--v-jog');
      restoreVTrackFromDrawer();
    }
    if (jogRoot) jogRoot.style.display = 'none';

    const trackHeight = vTrack.clientHeight;
    vThumb.style.display = 'block';
    const ratio = clientHeight / scrollHeight;
    const thumbHeight = Math.max(THUMB_MIN, Math.round(trackHeight * ratio));
    const maxTop = trackHeight - thumbHeight;
    const thumbTop = maxTop > 0 ? (scrollTop / (scrollHeight - clientHeight)) * maxTop : 0;
    vThumb.style.height = `${thumbHeight}px`;
    vThumb.style.transform = `translateY(${thumbTop}px)`;
  }

  function updateHThumb() {
    if (!scrollEl || !hTrack || !hThumb || !axisAllowsH() || isCompactOrTouch()) {
      if (hThumb) hThumb.style.display = 'none';
      hVisible = false;
      return;
    }

    const { scrollWidth, clientWidth, scrollLeft } = scrollEl;
    const trackWidth = hTrack.clientWidth;
    const overflowX = getComputedStyle(scrollEl).overflowX;
    if (overflowX === 'hidden' || overflowX === 'clip' || scrollWidth <= clientWidth + 1) {
      hThumb.style.display = 'none';
      hVisible = false;
      return;
    }

    hVisible = true;
    hThumb.style.display = 'block';
    const ratio = clientWidth / scrollWidth;
    const thumbWidth = Math.max(THUMB_MIN, Math.round(trackWidth * ratio));
    const maxLeft = trackWidth - thumbWidth;
    const thumbLeft = maxLeft > 0 ? (scrollLeft / (scrollWidth - clientWidth)) * maxLeft : 0;
    hThumb.style.width = `${thumbWidth}px`;
    hThumb.style.transform = `translateX(${thumbLeft}px)`;
  }

  function updateScrollbars() {
    updateVThumb();
    updateHThumb();
    root.classList.toggle('ui-scroll-area--has-h-scroll', hVisible);
    setScrollbarsVisible(scrollbarsVisible);
  }

  function applyDraggingStyles(on: boolean) {
    root.classList.toggle('ui-scroll-area--dragging', on);
    document.body.classList.toggle('ui-scroll-dragging', on);
    document.body.style.userSelect = on ? 'none' : '';
  }

  function computeTargetScroll(axisDir: 'v' | 'h', clientPos: number): number {
    if (!scrollEl) return 0;
    if (axisDir === 'v') {
      if (!vTrack || !vThumb) return scrollEl.scrollTop;
      const trackRect = vTrack.getBoundingClientRect();
      const trackHeight = vTrack.clientHeight;
      const thumbHeight = vThumb.offsetHeight;
      const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
      const yInTrack = clientPos - trackRect.top;
      const desiredThumbTop = Math.max(0, Math.min(maxThumbTop, yInTrack - thumbHeight / 2));
      const { scrollHeight, clientHeight } = scrollEl;
      const maxScroll = Math.max(0, scrollHeight - clientHeight);
      return maxThumbTop > 0 ? (desiredThumbTop / maxThumbTop) * maxScroll : 0;
    }
    if (!hTrack || !hThumb) return scrollEl.scrollLeft;
    const trackRect = hTrack.getBoundingClientRect();
    const trackWidth = hTrack.clientWidth;
    const thumbWidth = hThumb.offsetWidth;
    const maxThumbLeft = Math.max(0, trackWidth - thumbWidth);
    const xInTrack = clientPos - trackRect.left;
    const desiredThumbLeft = Math.max(0, Math.min(maxThumbLeft, xInTrack - thumbWidth / 2));
    const { scrollWidth, clientWidth } = scrollEl;
    const maxScroll = Math.max(0, scrollWidth - clientWidth);
    return maxThumbLeft > 0 ? (desiredThumbLeft / maxThumbLeft) * maxScroll : 0;
  }

  function addReleaseAnimation(thumb: HTMLElement, activeClass: string, releaseClass: string) {
    thumb.classList.add(releaseClass);
    const onEnd = () => {
      thumb.removeEventListener('animationend', onEnd);
      thumb.classList.remove(releaseClass, activeClass);
    };
    thumb.addEventListener('animationend', onEnd);
  }

  function cancelDrag() {
    if (!dragAxis) return;
    const wasJog = jogDragging;
    isDraggingV = false;
    isDraggingH = false;
    applyDraggingStyles(false);
    if (wasJog) {
      stopJogVelocity();
    } else if (dragAxis === 'v' && vThumb) {
      addReleaseAnimation(vThumb, 'ui-scroll-area__v-thumb--active', 'ui-scroll-area__v-thumb--release');
    }
    if (dragAxis === 'h' && hThumb) {
      addReleaseAnimation(hThumb, 'ui-scroll-area__h-thumb--active', 'ui-scroll-area__h-thumb--release');
    }
    try {
      if (dragThumbEl && dragPointerId != null) dragThumbEl.releasePointerCapture?.(dragPointerId);
    } catch {
      /* noop */
    }
    dragAxis = null;
    dragPointerId = null;
    dragThumbEl = null;
    if (dragRaf) cancelAnimationFrame(dragRaf);
    dragRaf = 0;
    document.removeEventListener('pointermove', onPointerMove, true);
    document.removeEventListener('pointerup', onPointerUp, true);
    document.removeEventListener('pointercancel', onPointerUp, true);
    document.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('blur', cancelDrag);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  function onVisibilityChange() {
    if (document.visibilityState !== 'visible') cancelDrag();
  }

  function onPointerMove(ev: PointerEvent) {
    if (!scrollEl || dragPointerId == null || ev.pointerId !== dragPointerId) return;
    if (jogDragging) {
      jogDragDeltaY = ev.clientY - jogDragStartY;
      return;
    }
    if (dragRaf) return;
    dragRaf = requestAnimationFrame(() => {
      dragRaf = 0;
      if (dragAxis === 'v' && vTrack && vThumb) {
        updateVThumb();
        const trackRect = vTrack.getBoundingClientRect();
        const trackHeight = vTrack.clientHeight;
        const currentThumbHeight = vThumb.offsetHeight;
        const grabOffsetPx = Math.max(0, Math.min(currentThumbHeight, dragGrabOffsetRatio * currentThumbHeight));
        const maxThumbTop = Math.max(0, trackHeight - currentThumbHeight);
        const yInTrack = ev.clientY - trackRect.top;
        const desiredThumbTop = Math.max(0, Math.min(maxThumbTop, yInTrack - grabOffsetPx));
        const { scrollHeight, clientHeight } = scrollEl!;
        const maxScroll = Math.max(0, scrollHeight - clientHeight);
        const denom = maxThumbTop || 1;
        scrollEl!.scrollTop = (desiredThumbTop / denom) * maxScroll;
      } else if (dragAxis === 'h' && hTrack && hThumb) {
        updateHThumb();
        const trackRect = hTrack.getBoundingClientRect();
        const trackWidth = hTrack.clientWidth;
        const currentThumbWidth = hThumb.offsetWidth;
        const grabOffsetPx = Math.max(0, Math.min(currentThumbWidth, dragGrabOffsetRatio * currentThumbWidth));
        const maxThumbLeft = Math.max(0, trackWidth - currentThumbWidth);
        const xInTrack = ev.clientX - trackRect.left;
        const desiredThumbLeft = Math.max(0, Math.min(maxThumbLeft, xInTrack - grabOffsetPx));
        const { scrollWidth, clientWidth } = scrollEl!;
        const maxScroll = Math.max(0, scrollWidth - clientWidth);
        const denom = maxThumbLeft || 1;
        scrollEl!.scrollLeft = (desiredThumbLeft / denom) * maxScroll;
      }
    });
  }

  function onPointerUp(ev: PointerEvent) {
    if (dragPointerId == null || ev.pointerId !== dragPointerId) return;
    cancelDrag();
  }

  function onContextMenu() {
    cancelDrag();
  }

  function onKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'Escape') cancelDrag();
  }

  function onLostPointerCapture(ev: PointerEvent) {
    if (dragPointerId == null || ev.pointerId !== dragPointerId) return;
    cancelDrag();
  }

  function onVTrackPointerDown(e: PointerEvent) {
    if (jogMode) return;
    if (!vThumb || !vTrack || vThumb.contains(e.target as Node)) return;
    if (!scrollEl || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (scrollEl.scrollHeight <= scrollEl.clientHeight) return;
    e.preventDefault();
    e.stopPropagation();
    const targetScroll = computeTargetScroll('v', e.clientY);
    startDrag('v', e, { grabOffsetRatio: 0.5, captureEl: vTrack, animateTo: targetScroll });
  }

  function onHTrackPointerDown(e: PointerEvent) {
    if (!hThumb || !hTrack || hThumb.contains(e.target as Node)) return;
    if (!scrollEl || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const overflowX = getComputedStyle(scrollEl).overflowX;
    if (overflowX === 'hidden' || overflowX === 'clip' || scrollEl.scrollWidth <= scrollEl.clientWidth) return;
    e.preventDefault();
    e.stopPropagation();
    const targetScroll = computeTargetScroll('h', e.clientX);
    startDrag('h', e, { grabOffsetRatio: 0.5, captureEl: hTrack, animateTo: targetScroll });
  }

  function onVThumbPointerDown(e: PointerEvent) {
    startDrag('v', e);
  }

  function onHThumbPointerDown(e: PointerEvent) {
    startDrag('h', e);
  }

  type StartDragOptions = {
    grabOffsetRatio?: number;
    captureEl?: HTMLElement;
    animateTo?: number;
  };

  function startDrag(axisDir: 'v' | 'h', e: PointerEvent, opts: StartDragOptions = {}) {
    if (!scrollEl || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (axisDir === 'v') {
      if (!vThumb || scrollEl.scrollHeight <= scrollEl.clientHeight) return;
    } else if (!hThumb) {
      return;
    } else {
      const overflowX = getComputedStyle(scrollEl).overflowX;
      if (overflowX === 'hidden' || overflowX === 'clip' || scrollEl.scrollWidth <= scrollEl.clientWidth) return;
    }

    e.preventDefault();
    e.stopPropagation();
    dragAxis = axisDir;
    dragPointerId = e.pointerId;
    setScrollbarsVisible(true);
    applyDraggingStyles(true);

    const thumb = axisDir === 'v' ? vThumb! : hThumb!;
    thumb.classList.add(axisDir === 'v' ? 'ui-scroll-area__v-thumb--active' : 'ui-scroll-area__h-thumb--active');
    if (opts.grabOffsetRatio != null) {
      dragGrabOffsetRatio = opts.grabOffsetRatio;
    } else {
      const thumbRect = thumb.getBoundingClientRect();
      if (axisDir === 'v') {
        dragGrabOffsetRatio = thumbRect.height > 0 ? (e.clientY - thumbRect.top) / thumbRect.height : 0;
      } else {
        dragGrabOffsetRatio = thumbRect.width > 0 ? (e.clientX - thumbRect.left) / thumbRect.width : 0;
      }
    }
    if (axisDir === 'v') {
      isDraggingV = true;
    } else {
      isDraggingH = true;
    }
    const captureEl = opts.captureEl ?? thumb;
    dragThumbEl = captureEl;
    captureEl.setPointerCapture?.(e.pointerId);
    captureEl.addEventListener('lostpointercapture', onLostPointerCapture, { once: true });

    if (opts.animateTo != null) {
      // Клик по треку — мгновенно; плавность только у стрелок карусели.
      const prop = axisDir === 'v' ? 'scrollTop' : 'scrollLeft';
      scrollEl[prop] = opts.animateTo;
      updateScrollbars();
    }

    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerUp, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', cancelDrag);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  function onMouseMove(e: MouseEvent) {
    const rect = root.getBoundingClientRect();
    const nearRight = e.clientX >= rect.right - SCROLLBAR_PROXIMITY;
    const nearBottom = e.clientY >= rect.bottom - SCROLLBAR_PROXIMITY;
    const onScrollbar =
      !!(vTrack?.contains(e.target as Node)) ||
      !!(hTrack?.contains(e.target as Node));
    setScrollbarsVisible(nearRight || nearBottom || onScrollbar);
  }

  function onMouseLeave(e: MouseEvent) {
    const related = e.relatedTarget as Node | null;
    const leavingToScrollbar =
      related &&
      ((vTrack?.contains(related) ?? false) || (hTrack?.contains(related) ?? false));
    if (!leavingToScrollbar && !isDraggingV && !isDraggingH) setScrollbarsVisible(false);
  }

  function onWheel() {
    setScrollbarsVisible(true);
    scheduleScrollbarHide();
  }

  function onVTrackWheel(e: WheelEvent) {
    if (!scrollEl) return;
    scrollEl.scrollTop += e.deltaY;
    e.preventDefault();
    setScrollbarsVisible(true);
    scheduleScrollbarHide();
  }

  function onHTrackWheel(e: WheelEvent) {
    if (!scrollEl) return;
    scrollEl.scrollLeft += e.deltaX || e.deltaY;
    e.preventDefault();
    setScrollbarsVisible(true);
    scheduleScrollbarHide();
  }

  function onScrollShow() {
    if (!showOnScroll) return;
    setScrollbarsVisible(true);
    scheduleScrollbarHide();
  }

  function attachListeners() {
    if (!scrollEl) return;

    scrollEl.addEventListener('scroll', updateScrollbars);
    scrollEl.addEventListener('scroll', onScrollShow, { passive: true });
    scrollEl.addEventListener('wheel', onWheel, { passive: true });
    vTrack?.addEventListener('wheel', onVTrackWheel, { passive: false });
    hTrack?.addEventListener('wheel', onHTrackWheel, { passive: false });
    root.addEventListener('mousemove', onMouseMove);
    root.addEventListener('mouseleave', onMouseLeave);
    vThumb?.addEventListener('pointerdown', onVThumbPointerDown);
    hThumb?.addEventListener('pointerdown', onHThumbPointerDown);
    vTrack?.addEventListener('pointerdown', onVTrackPointerDown);
    hTrack?.addEventListener('pointerdown', onHTrackPointerDown);

    ro = new ResizeObserver(updateScrollbars);
    ro.observe(scrollEl);
    if (scrollEl.parentElement) ro.observe(scrollEl.parentElement);
    for (const child of Array.from(scrollEl.children)) {
      if (child instanceof HTMLElement) ro.observe(child);
    }

    mo = new MutationObserver(() => {
      if (ro && scrollEl) {
        for (const child of Array.from(scrollEl.children)) {
          if (child instanceof HTMLElement) ro.observe(child);
        }
      }
      updateScrollbars();
    });
    mo.observe(scrollEl, { childList: true, subtree: true });

    const drawer = root.closest<HTMLElement>('.schedule-panel-shell--left');
    if (drawer) {
      drawerMo = new MutationObserver(() => {
        if (drawerMoRaf) return;
        drawerMoRaf = requestAnimationFrame(() => {
          drawerMoRaf = 0;
          updateScrollbars();
        });
      });
      drawerMo.observe(drawer, {
        attributes: true,
        subtree: true,
        attributeFilter: ['aria-hidden', 'inert'],
      });
    }

    window.addEventListener('resize', updateScrollbars);

    requestAnimationFrame(updateScrollbars);
  }

  function detachListeners() {
    cancelDrag();
    destroyJogDom();
    if (scrollbarHideTimeout) clearTimeout(scrollbarHideTimeout);

    if (scrollEl) {
      scrollEl.removeEventListener('scroll', updateScrollbars);
      scrollEl.removeEventListener('scroll', onScrollShow);
      scrollEl.removeEventListener('wheel', onWheel);
    }
    vTrack?.removeEventListener('wheel', onVTrackWheel);
    hTrack?.removeEventListener('wheel', onHTrackWheel);
    root.removeEventListener('mousemove', onMouseMove);
    root.removeEventListener('mouseleave', onMouseLeave);
    vThumb?.removeEventListener('pointerdown', onVThumbPointerDown);
    hThumb?.removeEventListener('pointerdown', onHThumbPointerDown);
    vTrack?.removeEventListener('pointerdown', onVTrackPointerDown);
    hTrack?.removeEventListener('pointerdown', onHTrackPointerDown);
    window.removeEventListener('resize', updateScrollbars);
    ro?.disconnect();
    mo?.disconnect();
    drawerMo?.disconnect();
    if (drawerMoRaf) {
      cancelAnimationFrame(drawerMoRaf);
      drawerMoRaf = 0;
    }
    ro = null;
    mo = null;
    drawerMo = null;
    root.classList.remove('ui-scroll-area--dragging');
    document.body.classList.remove('ui-scroll-dragging');
    document.body.style.userSelect = '';
  }

  function mount(next: UiCustomScrollOptions) {
    axis = next.axis ?? 'y';
    viewportSelector = next.viewportSelector ?? DEFAULT_VIEWPORT;
    showOnScroll = next.showOnScroll ?? false;
    applyAxisClasses();
    detachListeners();
    if (!bindViewport()) return;
    attachListeners();
  }

  mount(options);

  return {
    update(next: UiCustomScrollOptions) {
      mount({ axis, viewportSelector, showOnScroll, ...next });
    },
    destroy() {
      detachListeners();
      scrollEl = null;
    },
  };
}
