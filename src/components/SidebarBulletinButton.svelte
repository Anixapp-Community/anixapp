<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { fade, fly, scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { portal } from '../actions/portal';
  import { getSidebarPopoverX } from '../utils/sidebar-popover';
  import { isAuthenticated } from '../stores/auth';
  import {
    dismissBulletinItem,
    extractBulletinYearParts,
    refreshBulletins,
    sidebarDockedBulletin,
    triggerBulletinPrimaryAction,
    undockBulletinToHome,
    type BulletinMorphSource,
  } from '../stores/bulletins';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { iconSparkles } from './icons';
  import HomeBulletinBanner from './HomeBulletinBanner.svelte';

  let btnEl = $state<HTMLButtonElement | null>(null);
  let tileEl = $state<HTMLSpanElement | null>(null);
  let hoverOpen = $state(false);
  let anchor = $state<{ x: number; y: number }>({ x: 0, y: 0 });
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let lastAuth: boolean | null = null;

  const bulletin = $derived($sidebarDockedBulletin);
  const yearParts = $derived(bulletin ? extractBulletinYearParts(bulletin) : null);
  const fallbackIconUrl = $derived(
    bulletin?.icon?.url ? resolveCdnAssetUrl(bulletin.icon.url) : '',
  );

  function parseHex(raw: string | null | undefined): string | null {
    if (!raw || typeof raw !== 'string') return null;
    const s = raw.trim().replace(/^#/, '');
    if (s.length === 6 && /^[0-9a-fA-F]+$/.test(s)) return `#${s}`;
    if (s.length === 8 && /^[0-9a-fA-F]+$/.test(s)) return `#${s.slice(2)}`;
    return null;
  }

  const badgeColors = $derived.by(() => {
    const b = bulletin;
    const strokeStart = parseHex(b?.stroke_dark?.color ?? b?.stroke?.color) ?? '#ff6b7a';
    const strokeEnd = parseHex(b?.stroke_dark?.color_end ?? b?.stroke?.color_end) ?? '#ffe082';
    const numColor = parseHex(b?.buttons?.[0]?.color_dark ?? b?.buttons?.[0]?.color_light) ?? '#fff078';
    return { strokeStart, strokeEnd, numColor };
  });

  function updateAnchor() {
    if (!btnEl) return;
    const r = btnEl.getBoundingClientRect();
    const cardEstHeight = 160;
    const maxY = Math.max(12, window.innerHeight - cardEstHeight - 12);
    anchor = {
      x: getSidebarPopoverX(btnEl),
      y: Math.min(Math.max(12, r.top - 10), maxY),
    };
  }

  function scheduleOpen() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (hoverOpen) return;
    if (openTimer) clearTimeout(openTimer);
    openTimer = setTimeout(() => {
      openTimer = null;
      updateAnchor();
      hoverOpen = true;
    }, 90);
  }

  function scheduleClose() {
    if (openTimer) {
      clearTimeout(openTimer);
      openTimer = null;
    }
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      closeTimer = null;
      hoverOpen = false;
    }, 150);
  }

  function keepOpen() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  function captureTileMorphSource(): BulletinMorphSource | null {
    const el = tileEl ?? btnEl;
    if (!el || !bulletin) return null;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return null;
    const activeTheme = bulletin.theme_dark ?? bulletin.theme ?? null;
    const bgUrl = activeTheme?.theme_background_url
      ? resolveCdnAssetUrl(activeTheme.theme_background_url)
      : null;
    return {
      rect: {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        radius: 10,
      },
      subtitle: bulletin.text?.replace(/<[^>]*>/g, '').trim() || null,
      iconUrl: fallbackIconUrl || null,
      bgImageUrl: bgUrl,
      strokeStart: badgeColors.strokeStart,
      strokeEnd: badgeColors.strokeEnd,
      yearParts,
      fromSidebarTile: true,
    };
  }

  function handleBadgeClick(e: MouseEvent) {
    if (!bulletin) return;
    const source = captureTileMorphSource();
    hoverOpen = false;
    triggerBulletinPrimaryAction(bulletin, source);
    (e.currentTarget as HTMLElement).blur();
  }

  $effect(() => {
    const authed = $isAuthenticated;
    const changed = lastAuth !== null && lastAuth !== authed;
    lastAuth = authed;
    untrack(() => {
      void refreshBulletins({
        force: changed,
        authKey: authed ? 'auth' : 'guest',
      });
    });
  });

  $effect(() => {
    if (!bulletin) hoverOpen = false;
  });

  onDestroy(() => {
    if (openTimer) clearTimeout(openTimer);
    if (closeTimer) clearTimeout(closeTimer);
  });
</script>

{#if bulletin}
  <div
    class="sidebar-bulletin"
    in:scale={{ duration: 200, start: 0.78, opacity: 0, easing: cubicOut }}
    out:fade={{ duration: 130 }}
  >
    <button
      bind:this={btnEl}
      type="button"
      class="sidebar-bulletin__btn"
      class:sidebar-bulletin__btn--active={hoverOpen}
      style:--sb-stroke-start={badgeColors.strokeStart}
      style:--sb-stroke-end={badgeColors.strokeEnd}
      style:--sb-num={badgeColors.numColor}
      aria-label={bulletin.title || 'Итоги года'}
      onpointerenter={scheduleOpen}
      onpointerleave={scheduleClose}
      onfocus={scheduleOpen}
      onblur={scheduleClose}
      onclick={handleBadgeClick}
    >
      <span class="sidebar-bulletin__tile" bind:this={tileEl} aria-hidden="true">
        {#if yearParts}
          <span class="sidebar-bulletin__year">
            <span>{yearParts[0]}</span>
            <span>{yearParts[1]}</span>
          </span>
        {:else if fallbackIconUrl}
          <img class="sidebar-bulletin__img" src={fallbackIconUrl} alt="" />
        {:else}
          <span class="sidebar-bulletin__sparkle">{@html iconSparkles(18)}</span>
        {/if}
      </span>
    </button>
  </div>

  {#if hoverOpen}
    <div
      use:portal
      class="sidebar-bulletin__popover"
      style={`left:${anchor.x}px;top:${anchor.y}px`}
      role="dialog"
      aria-label={bulletin.title || 'Итоги года'}
      tabindex="-1"
      onpointerenter={keepOpen}
      onpointerleave={scheduleClose}
      in:fly={{ x: -6, duration: 180, easing: cubicOut }}
      out:fade={{ duration: 120 }}
    >
      <HomeBulletinBanner
        {bulletin}
        variant="popover"
        onRestore={(b) => {
          hoverOpen = false;
          undockBulletinToHome(b);
        }}
        onDismiss={(b) => {
          hoverOpen = false;
          dismissBulletinItem(b);
        }}
        onActionTriggered={() => {
          hoverOpen = false;
        }}
      />
    </div>
  {/if}
{/if}

<style lang="scss">
  .sidebar-bulletin__btn {
    position: relative;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    padding: 0;
    border: 0;
    border-radius: 12px;
    background: transparent;
    cursor: pointer;
    -webkit-app-region: no-drag;
    transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);

    &:hover,
    &--active {
      transform: scale(1.06);

      .sidebar-bulletin__tile {
        box-shadow:
          0 0 0 1.5px rgba(255, 255, 255, 0.92),
          0 6px 18px color-mix(in srgb, var(--sb-stroke-start, #ff6b7a) 55%, transparent);
      }
    }

    &:active {
      transform: scale(0.96);
    }
  }

  // Квадратик в стиле Яндекса: яркая белая/градиентная окантовка + глубокий красно-оранжевый глянец + 20 / 26
  .sidebar-bulletin__tile {
    position: relative;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 10px;
    overflow: hidden;
    background:
      radial-gradient(circle at 24% 18%, rgba(255, 210, 170, 0.36) 0%, transparent 52%),
      linear-gradient(
        145deg,
        color-mix(in srgb, var(--sb-stroke-start, #ff5e73) 76%, #700818) 0%,
        #cf2436 46%,
        color-mix(in srgb, var(--sb-stroke-end, #ffbf47) 48%, #c93c14) 100%
      );
    box-shadow:
      0 0 0 1.5px rgba(255, 255, 255, 0.85),
      inset 0 1px 1px rgba(255, 255, 255, 0.42),
      inset 0 -2px 5px rgba(90, 0, 14, 0.5),
      0 4px 12px rgba(0, 0, 0, 0.38);
    transition: box-shadow 0.18s ease;
  }

  .sidebar-bulletin__year {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-weight: 900;
    font-size: 13.5px;
    line-height: 0.86;
    letter-spacing: -0.04em;
    font-variant-numeric: tabular-nums;
    color: var(--sb-num, #fff078);
    text-shadow:
      0 1px 0 rgba(125, 18, 0, 0.72),
      0 2px 6px rgba(110, 10, 0, 0.55);
    transform: translateY(0.5px);
    user-select: none;
  }

  .sidebar-bulletin__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .sidebar-bulletin__sparkle {
    display: grid;
    place-items: center;
    color: var(--sb-num, #fff078);
    filter: drop-shadow(0 1px 3px rgba(90, 10, 0, 0.5));
  }

  .sidebar-bulletin__popover {
    position: fixed;
    z-index: 12050;
    width: 21.5rem;
    -webkit-app-region: no-drag;

    // Невидимый мост между кнопкой в сайдбаре и карточкой справа
    &::before {
      content: '';
      position: absolute;
      top: -6px;
      bottom: -6px;
      left: -18px;
      width: 18px;
    }
  }
</style>
