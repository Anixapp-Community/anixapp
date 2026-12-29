<script lang="ts">
  import { uiDuration } from '../utils/ui-motion';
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
  import { iconSparkles } from './uikit-v3/icons';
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
  const iconUrl = $derived(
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
      iconUrl: iconUrl || null,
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
    in:scale={{ duration: uiDuration(200), start: 0.78, opacity: 0, easing: cubicOut }}
    out:fade={{ duration: uiDuration(130) }}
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
      {#if iconUrl}
        <span class="sidebar-bulletin__avatar-wrap" bind:this={tileEl} aria-hidden="true">
          <img class="sidebar-bulletin__avatar" src={iconUrl} alt="" />
        </span>
      {:else}
        <span class="sidebar-bulletin__tile" bind:this={tileEl} aria-hidden="true">
          {#if yearParts}
            <span class="sidebar-bulletin__year">
              <span>{yearParts[0]}</span>
              <span>{yearParts[1]}</span>
            </span>
          {:else}
            <span class="sidebar-bulletin__sparkle">{@html iconSparkles(18)}</span>
          {/if}
        </span>
      {/if}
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
      in:fly={{ x: -6, duration: uiDuration(180), easing: cubicOut }}
      out:fade={{ duration: uiDuration(120) }}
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
    border-radius: var(--ui-radius-md);
    background: transparent;
    cursor: pointer;
    -webkit-app-region: no-drag;
    transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);

    &:hover,
    &--active {
      transform: scale(1.08);

      .sidebar-bulletin__avatar-wrap {
        filter: drop-shadow(
          0 0 10px color-mix(in srgb, var(--sb-stroke-end, #fce08b) 48%, transparent)
        )
        drop-shadow(0 4px 12px rgba(0, 0, 0, 0.5));
      }

      .sidebar-bulletin__tile {
        box-shadow:
          0 0 14px color-mix(in srgb, var(--sb-stroke-start, #f05a78) 46%, transparent),
          0 6px 16px rgba(0, 0, 0, 0.52);
      }
    }

    &:active {
      transform: scale(0.95);
    }
  }

  .sidebar-bulletin__avatar-wrap {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: var(--ui-radius-md);
    filter: drop-shadow(0 3px 8px rgba(0, 0, 0, 0.42));
    transition: filter 0.2s ease;
  }

  .sidebar-bulletin__avatar {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    user-select: none;
    pointer-events: none;
  }

  // Фолбэк-плитка, если у бюллетеня нет иконки
  .sidebar-bulletin__tile {
    position: relative;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: var(--ui-radius-md);
    background: #0b0a0e;
    box-shadow:
      0 4px 12px rgba(0, 0, 0, 0.45);
    transition: box-shadow 0.2s ease;
  }

  .sidebar-bulletin__year {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-weight: 900;
    font-size: 13px;
    line-height: 0.88;
    letter-spacing: -0.04em;
    color: var(--sb-num, #fde28a);
    user-select: none;
  }

  .sidebar-bulletin__sparkle {
    display: grid;
    place-items: center;
    color: var(--sb-num, #fde28a);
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
