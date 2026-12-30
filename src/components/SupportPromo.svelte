<script lang="ts">
  import { uiDuration } from '../utils/ui-motion';
  /**
   * Уведомление «можно поддержать проект и получить значок навсегда».
   * - ПК / Web / Mobile: одноразовое, рядом с алмазом в боковой панели (или в углу).
   * - Android TV / tv.anixapp.com: один раз в календарный день, над нижней панелью
   *   подсказок пульта, с QR-кодом на https://anixapp.com/plus и авто-закрытием через 30 с.
   */
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { fade } from 'svelte/transition';
  import UiButton from './uikit-v3/UiButton.svelte';
  import { portal } from '../actions/portal';
  import { isTvMode } from '../platform/tv';
  import { isAuthenticated } from '../stores/auth';
  import { watchModalOpen } from '../stores/modals';
  import {
    SUPPORT_PAGE_URL,
    isSupportPromoSeen,
    isTvSupportPromoShownToday,
    markSupportPromoSeen,
    markTvSupportPromoShownToday,
    openSupportModal,
  } from '../stores/support-promo';
  import { renderSVG } from '../vendor/uqr.mjs';
  import teer3 from '../assets/media/Teer 3.png';

  const SHOW_DELAY_MS = 4000;
  const TV_AUTO_CLOSE_SEC = 30;
  const GAP = 12;

  const tv = isTvMode();
  const tvQrSvg = tv
    ? renderSVG(SUPPORT_PAGE_URL, {
        pixelSize: 4,
        whiteColor: '#ffffff',
        blackColor: '#111111',
      })
    : '';

  let visible = $state(false);
  let tvSecondsLeft = $state(TV_AUTO_CLOSE_SEC);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let tvCountdownTimer: ReturnType<typeof setInterval> | null = null;
  /** Anchored next to the sidebar diamond; null → fallback corner. */
  let anchor = $state<{ side: 'right' | 'left'; x: number; bottom: number; arrowBottom: number; maxWidth: number } | null>(null);

  function shouldSkip(): boolean {
    return tv ? isTvSupportPromoShownToday() : isSupportPromoSeen();
  }

  function stopTvCountdown() {
    if (tvCountdownTimer) {
      clearInterval(tvCountdownTimer);
      tvCountdownTimer = null;
    }
  }

  function startTvCountdown() {
    stopTvCountdown();
    tvSecondsLeft = TV_AUTO_CLOSE_SEC;
    markTvSupportPromoShownToday();
    tvCountdownTimer = setInterval(() => {
      tvSecondsLeft -= 1;
      if (tvSecondsLeft <= 0) {
        stopTvCountdown();
        visible = false;
      }
    }, 1000);
  }

  function place() {
    if (tv) {
      anchor = null;
      return;
    }
    const btn = document.querySelector<HTMLElement>('.sidebar__link--support');
    const r = btn?.getBoundingClientRect();
    if (!r || r.width === 0) {
      anchor = null;
      return;
    }
    // Sidebar on the left → popover to the right of the diamond, and vice versa.
    const side = r.left < window.innerWidth / 2 ? 'right' : 'left';
    const bottom = Math.max(GAP, window.innerHeight - r.bottom - 6);
    anchor = {
      side,
      x: side === 'right' ? r.right + GAP : window.innerWidth - r.left + GAP,
      bottom,
      arrowBottom: window.innerHeight - (r.top + r.height / 2) - bottom - 7,
      maxWidth: side === 'right' ? window.innerWidth - r.right - GAP * 2 : r.left - GAP * 2,
    };
    // Not enough room next to the sidebar (narrow window) → corner placement.
    if (anchor.maxWidth < 240) anchor = null;
  }

  function schedule() {
    if (visible || timer || shouldSkip() || !get(isAuthenticated)) return;
    timer = setTimeout(() => {
      timer = null;
      if (shouldSkip() || !get(isAuthenticated)) return;
      place();
      visible = true;
      if (tv) startTvCountdown();
    }, SHOW_DELAY_MS);
  }

  function dismiss() {
    stopTvCountdown();
    visible = false;
    if (tv) markTvSupportPromoShownToday();
    else markSupportPromoSeen();
  }

  function details() {
    stopTvCountdown();
    visible = false;
    openSupportModal();
  }

  onMount(() => {
    // Fires right away and again after login.
    const unsub = isAuthenticated.subscribe(() => schedule());
    const onResize = () => visible && place();
    window.addEventListener('resize', onResize);
    return () => {
      unsub();
      window.removeEventListener('resize', onResize);
      if (timer) clearTimeout(timer);
      stopTvCountdown();
    };
  });
</script>

{#if visible}
  {#if tv}
    <aside
      class="support-promo support-promo--tv"
      class:support-promo--beside-watch={$watchModalOpen}
      aria-label="Поддержать AnixApp"
      use:portal={{ lock: false }}
      transition:fade={{ duration: uiDuration(220) }}
    >
      <div class="support-promo__tv-content">
        <div class="support-promo__tv-head">
          <span class="support-promo__badge support-promo__badge--static" aria-hidden="true">
            <img src={teer3} alt="" width="24" height="24" />
          </span>
          <div class="support-promo__tv-titles">
            <p class="support-promo__title">Значок Supporter+ навсегда</p>
            <span class="support-promo__tv-url">anixapp.com/plus</span>
          </div>
        </div>
        <p class="support-promo__text">
          Поддержите AnixApp — и у вашего ника появится значок, который увидят все.
        </p>
        <p class="support-promo__tv-timer">Закроется через {tvSecondsLeft} с</p>
      </div>
      <div class="support-promo__tv-qr" aria-label="QR-код на https://anixapp.com/plus">
        {@html tvQrSvg}
      </div>
      <div class="support-promo__tv-progress" aria-hidden="true">
        <span style:width={`${Math.max(0, (tvSecondsLeft / TV_AUTO_CLOSE_SEC) * 100)}%`}></span>
      </div>
    </aside>
  {:else}
    <aside
      class="support-promo"
      class:support-promo--anchored={!!anchor}
      class:support-promo--left={anchor?.side === 'left'}
      style:left={anchor?.side === 'right' ? `${anchor.x}px` : undefined}
      style:right={anchor?.side === 'left' ? `${anchor.x}px` : undefined}
      style:bottom={anchor ? `${anchor.bottom}px` : undefined}
      style:--arrow-bottom={anchor ? `${anchor.arrowBottom}px` : undefined}
      style:max-width={anchor ? `${anchor.maxWidth}px` : undefined}
      aria-label="Поддержать AnixApp"
      use:portal={{ lock: false }}
      transition:fade={{ duration: uiDuration(180) }}
    >
      <button type="button" class="support-promo__badge" aria-label="Подробнее о Supporter+" onclick={details}>
        <img src={teer3} alt="" width="28" height="28" />
      </button>
      <div class="support-promo__body">
        <p class="support-promo__title">Значок Supporter+ навсегда</p>
        <p class="support-promo__text">Поддержите AnixApp — и у вашего ника появится значок, который увидят все.</p>
        <div class="support-promo__actions">
          <UiButton label="Подробнее" size="sm" variant="primary" onclick={details} />
          <UiButton label="Не сейчас" size="sm" variant="ghost" onclick={dismiss} />
        </div>
      </div>
      <button type="button" class="support-promo__close" aria-label="Закрыть и больше не показывать" onclick={dismiss}>
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </aside>
  {/if}
{/if}

<style>
  .support-promo {
    position: fixed;
    right: 1.25rem;
    bottom: calc(var(--shell-bottom, 0px) + 1.25rem);
    z-index: 10030;
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    width: min(calc(100vw - 2rem), 20rem);
    padding: 0.85rem 2.2rem 0.85rem 0.85rem;
    border-radius: var(--ui-radius-lg);
    border: none;
    /* Сплошной фон: лежит поверх контента без затемнения */
    background: var(--ui-surface-2, #1c1c1e);
    box-shadow: var(--ui-popup-shadow, var(--ui-panel-shadow));
  }

  :global(html.mobile-mode) .support-promo:not(.support-promo--anchored) {
    right: 1rem;
    bottom: calc(var(--shell-bottom, 0px) + 4.5rem + var(--safe-bottom, 0px));
  }

  /* Стрелка к алмазу в боковой панели */
  .support-promo--anchored::before {
    content: '';
    position: absolute;
    left: -7px;
    bottom: var(--arrow-bottom, 1rem);
    width: 12px;
    height: 12px;
    background: var(--ui-surface-2, #1c1c1e);
    transform: rotate(45deg);
  }

  .support-promo--anchored.support-promo--left::before {
    left: auto;
    right: -7px;
    transform: rotate(-135deg);
  }

  .support-promo__badge {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.6rem;
    height: 2.6rem;
    border: none;
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface-subtle);
    cursor: pointer;
  }

  .support-promo__badge:hover {
    background: var(--ui-hover-bg);
  }

  .support-promo__badge img {
    object-fit: contain;
  }

  .support-promo__body {
    min-width: 0;
  }

  .support-promo__title {
    margin: 0 0 0.2rem;
    font-weight: 650;
    font-size: 0.93rem;
    color: var(--ui-text);
  }

  .support-promo__text {
    margin: 0 0 0.65rem;
    font-size: 0.83rem;
    line-height: 1.4;
    color: var(--ui-fg-muted);
  }

  .support-promo__actions {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .support-promo__close {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    display: grid;
    place-items: center;
    width: 1.6rem;
    height: 1.6rem;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: var(--ui-fg-muted);
    cursor: pointer;
  }

  .support-promo__close:hover {
    background: var(--ui-hover-bg);
    color: var(--ui-text);
  }

  .support-promo__close svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }

  .support-promo__badge:focus-visible,
  .support-promo__close:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }

  /* ── ТВ-версия: карточка с QR-кодом над панелью подсказок пульта ─────────── */
  .support-promo--tv {
    right: 1.5rem;
    z-index: 12050;
    align-items: center;
    gap: 1rem;
    width: min(calc(100vw - 3rem), 26.5rem);
    padding: 0.95rem 1rem 1.05rem;
    overflow: hidden;
    pointer-events: none;
  }

  .support-promo--beside-watch {
    right: auto;
    left: calc(var(--sidebar-width, 3.5rem) + 1.5rem);
  }

  .support-promo__tv-content {
    flex: 1 1 auto;
    min-width: 0;
  }

  .support-promo__tv-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    margin-bottom: 0.5rem;
  }

  .support-promo__badge--static {
    width: 2.3rem;
    height: 2.3rem;
    border-radius: var(--ui-radius-md);
    cursor: default;
  }

  .support-promo__tv-titles {
    min-width: 0;
  }

  .support-promo--tv .support-promo__title {
    margin: 0;
    font-size: 0.96rem;
    line-height: 1.25;
  }

  .support-promo__tv-url {
    display: inline-block;
    margin-top: 0.12rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--ui-accent);
    letter-spacing: 0.01em;
  }

  .support-promo--tv .support-promo__text {
    margin: 0 0 0.5rem;
    font-size: 0.82rem;
    line-height: 1.38;
  }

  .support-promo__tv-timer {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--ui-fg-muted);
  }

  .support-promo__tv-qr {
    flex: none;
    width: 96px;
    height: 96px;
    padding: 6px;
    border-radius: var(--ui-radius-md);
    background: #ffffff;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .support-promo__tv-qr :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }

  .support-promo__tv-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 3px;
    background: color-mix(in srgb, var(--ui-text) 12%, transparent);
  }

  .support-promo__tv-progress span {
    display: block;
    height: 100%;
    background: var(--ui-accent);
    transition: width 1s linear;
  }
</style>
