<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    ApiBulletin,
    ApiBulletinAction,
    ApiBulletinButton,
    ApiBulletinStroke,
    ApiBulletinTheme,
  } from '../types/api';
  import {
    normalizeBulletinWebUrl,
    resolveBulletinInternalPath,
  } from '../services/bulletins';
  import {
    executeBulletinAction,
    extractBulletinYearParts,
    openBulletinWeb,
    type BulletinMorphSource,
  } from '../stores/bulletins';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { navigate } from '../stores/navigation';
  import { isTvMode } from '../platform/tv';
  import { iconChevronRight, iconPin, iconX } from './uikit-v3/icons';

  interface Props {
    bulletin: ApiBulletin;
    variant?: 'home' | 'popover';
    canDock?: boolean;
    allowDismiss?: boolean;
    onDock?: (bulletin: ApiBulletin) => void;
    onRestore?: (bulletin: ApiBulletin) => void;
    onDismiss?: (bulletin: ApiBulletin) => void;
    onActionTriggered?: () => void;
  }

  let {
    bulletin,
    variant = 'home',
    canDock = false,
    allowDismiss = true,
    onDock,
    onRestore,
    onDismiss,
    onActionTriggered,
  }: Props = $props();

  let isDark = $state(
    typeof document !== 'undefined'
      ? document.documentElement.dataset.themeMode !== 'light'
      : true,
  );
  let cardEl = $state<HTMLElement | null>(null);
  let cardW = $state(0);
  let cardH = $state(0);

  onMount(() => {
    const readTheme = () => {
      isDark = document.documentElement.dataset.themeMode !== 'light';
    };
    readTheme();

    const mo = new MutationObserver(readTheme);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme-mode'],
    });

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        cardW = Math.round(rect.width);
        cardH = Math.round(rect.height);
      }
    });
    if (cardEl) ro.observe(cardEl);

    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  });

  type Rgba = { r: number; g: number; b: number; a: number };

  function parseColor(raw: string | null | undefined, forceOpaque = false): Rgba | null {
    if (!raw || typeof raw !== 'string') return null;
    const s = raw.trim().replace(/^#/, '');
    if (s.length === 6 && /^[0-9a-fA-F]+$/.test(s)) {
      return {
        r: parseInt(s.slice(0, 2), 16),
        g: parseInt(s.slice(2, 4), 16),
        b: parseInt(s.slice(4, 6), 16),
        a: 1,
      };
    }
    if (s.length === 8 && /^[0-9a-fA-F]+$/.test(s)) {
      return {
        a: forceOpaque ? 1 : parseInt(s.slice(0, 2), 16) / 255,
        r: parseInt(s.slice(2, 4), 16),
        g: parseInt(s.slice(4, 6), 16),
        b: parseInt(s.slice(6, 8), 16),
      };
    }
    return null;
  }

  function toCss(c: Rgba, alphaOverride?: number): string {
    const a = alphaOverride !== undefined ? alphaOverride : c.a;
    if (a >= 0.999) return `rgb(${c.r}, ${c.g}, ${c.b})`;
    return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.round(a * 1000) / 1000})`;
  }

  function relativeLuminance(c: Rgba): number {
    const lin = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  }

  function contrastOn(c: Rgba): string {
    return relativeLuminance(c) > 0.5 ? '#121212' : '#ffffff';
  }

  const accentRgba = $derived.by(() => {
    const dark = isDark ? parseColor(bulletin.accent_dark, true) : null;
    const light = parseColor(bulletin.accent_light, true);
    return dark ?? light ?? { r: 227, g: 84, b: 84, a: 1 };
  });

  const surfaceKind = $derived.by(() => {
    const raw = (isDark ? bulletin.surface_dark : null) ?? bulletin.surface ?? 'tonal';
    return raw === 'solid' || raw === 'outline' ? raw : 'tonal';
  });

  const palette = $derived.by(() => {
    const accentCss = toCss(accentRgba);
    const onAccent = contrastOn(accentRgba);
    const basePrimary = isDark ? '#f2f2f2' : '#1b1b1f';
    const baseSecondary = isDark ? 'rgba(242, 242, 242, 0.74)' : 'rgba(27, 27, 31, 0.72)';

    let bg: string;
    let defaultBorder: string | null = null;
    let titleColor: string;
    let textColor: string;
    let singleTextColor: string;
    let btnFilledBg: string;
    let btnFilledText: string;
    let badgeBg: string;

    if (surfaceKind === 'solid') {
      bg = accentCss;
      titleColor = onAccent;
      textColor = onAccent === '#ffffff' ? 'rgba(255,255,255,0.84)' : 'rgba(18,18,18,0.82)';
      singleTextColor = onAccent;
      btnFilledBg = onAccent;
      btnFilledText = accentCss;
      badgeBg = onAccent === '#ffffff' ? 'rgba(255,255,255,0.20)' : 'rgba(18,18,18,0.16)';
    } else if (surfaceKind === 'outline') {
      bg = 'var(--ui-surface-1, #1a1a1d)';
      defaultBorder = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
      titleColor = basePrimary;
      textColor = baseSecondary;
      singleTextColor = basePrimary;
      btnFilledBg = accentCss;
      btnFilledText = onAccent;
      badgeBg = toCss(accentRgba, 0.16);
    } else {
      bg = `color-mix(in srgb, ${accentCss} 13%, var(--ui-surface-1, #161618))`;
      titleColor = basePrimary;
      textColor = baseSecondary;
      singleTextColor = basePrimary;
      btnFilledBg = accentCss;
      btnFilledText = onAccent;
      badgeBg = toCss(accentRgba, 0.22);
    }

    const customTitle = parseColor(isDark ? bulletin.title_color_dark : bulletin.title_color_light, true);
    const customText = parseColor(isDark ? bulletin.text_color_dark : bulletin.text_color_light, true);
    if (customTitle) titleColor = toCss(customTitle);
    if (customText) {
      textColor = toCss(customText);
      singleTextColor = toCss(customText);
    }

    return {
      accentCss,
      bg,
      defaultBorder,
      titleColor,
      textColor,
      singleTextColor,
      btnFilledBg,
      btnFilledText,
      badgeBg,
      mutedIcon: customText ? toCss(customText) : textColor,
    };
  });

  const activeTheme = $derived<ApiBulletinTheme | null>(
    (isDark ? bulletin.theme_dark : null) ?? bulletin.theme ?? null,
  );

  const themeGradientCss = $derived.by(() => {
    const t = activeTheme;
    if (!t || t.theme_enabled === false) return null;
    const start = parseColor(t.theme_gradient_start_color);
    if (!start) return null;
    const end = parseColor(t.theme_gradient_end_color);
    const startCss = toCss(start);
    const endCss = end ? toCss(end) : 'rgba(0,0,0,0)';
    const angle = String(t.theme_gradient_angle ?? 'top_to_bottom').toLowerCase();
    if (angle === 'radial_from_center') {
      return `radial-gradient(circle at center, ${startCss}, ${endCss})`;
    }
    const dirMap: Record<string, string> = {
      left_to_right: 'to right',
      top_to_bottom: 'to bottom',
      bottom_to_top: 'to top',
      diagonal_tl_br: 'to bottom right',
      diagonal_tr_bl: 'to bottom left',
    };
    const dir = dirMap[angle] ?? 'to bottom';
    return `linear-gradient(${dir}, ${startCss}, ${endCss})`;
  });

  const themeBgImage = $derived.by(() => {
    const t = activeTheme;
    if (!t || t.theme_enabled === false || !t.theme_background_url) return null;
    const url = resolveCdnAssetUrl(t.theme_background_url);
    if (!url) return null;
    const mode = String(t.theme_background_mode ?? 'center_crop').toLowerCase();
    const alphaRaw = Number(t.theme_background_alpha);
    const opacity = Number.isFinite(alphaRaw) ? Math.min(1, Math.max(0, alphaRaw)) : 1;
    return {
      url,
      size: mode === 'fit_xy' ? '100% 100%' : mode === 'tile' ? 'auto' : 'cover',
      repeat: mode === 'tile' ? 'repeat' : 'no-repeat',
      opacity,
    };
  });

  const activeStroke = $derived.by<ApiBulletinStroke | null>(() => {
    const s = (isDark ? bulletin.stroke_dark : null) ?? bulletin.stroke ?? null;
    if (!s || !(Number(s.width) > 0)) return null;
    return s;
  });

  const strokeConfig = $derived.by(() => {
    const s = activeStroke;
    if (!s) {
      if (!palette.defaultBorder) return null;
      return {
        width: 1,
        colorStart: palette.defaultBorder,
        colorEnd: null as string | null,
        gradCoords: { x1: '0%', y1: '0%', x2: '100%', y2: '0%' },
        dasharray: undefined as string | undefined,
        linecap: 'butt' as 'butt' | 'round',
      };
    }

    const width = Math.min(12, Math.max(0.5, Number(s.width) || 1));
    const cStart = parseColor(s.color);
    const cEnd = parseColor(s.color_end);
    const colorStart = cStart ? toCss(cStart) : palette.accentCss;
    const colorEnd = cEnd ? toCss(cEnd) : null;

    const angle = String(s.angle ?? 'left_to_right').toLowerCase();
    let gradCoords = { x1: '0%', y1: '0%', x2: '100%', y2: '0%' };
    if (angle === 'top_to_bottom') gradCoords = { x1: '0%', y1: '0%', x2: '0%', y2: '100%' };
    else if (angle === 'bottom_to_top') gradCoords = { x1: '0%', y1: '100%', x2: '0%', y2: '0%' };
    else if (angle === 'diagonal_tl_br') gradCoords = { x1: '0%', y1: '0%', x2: '100%', y2: '100%' };
    else if (angle === 'diagonal_tr_bl') gradCoords = { x1: '100%', y1: '0%', x2: '0%', y2: '100%' };

    const style = String(s.style ?? 'solid').toLowerCase();
    let dasharray: string | undefined;
    let linecap: 'butt' | 'round' = 'butt';
    if (style === 'dashed') {
      const dash = Math.min(96, Math.max(0.5, Number(s.dash) || 8));
      const gap = Math.min(96, Math.max(0.5, Number(s.gap) || 4));
      dasharray = `${dash} ${gap}`;
    } else if (style === 'dotted') {
      const gap = Math.min(96, Math.max(0.5, Number(s.gap) || 4)) + width;
      dasharray = `0.01 ${gap}`;
      linecap = 'round';
    }

    return {
      width,
      colorStart,
      colorEnd,
      gradCoords,
      dasharray,
      linecap,
    };
  });

  const strokeGradId = $derived(`bulletin-stroke-grad-${variant}-${bulletin.id}`);
  const cornerRadius = $derived(variant === 'popover' ? 16 : 14);

  const iconUrl = $derived(bulletin.icon?.url ? resolveCdnAssetUrl(bulletin.icon.url) : '');
  const iconTinted = $derived(bulletin.icon?.tint !== false);
  const iconBadged = $derived(iconTinted && bulletin.icon?.badge !== false);

  const buttons = $derived((bulletin.buttons ?? []).slice(0, 2));
  const hasTitle = $derived(Boolean(bulletin.title?.trim()));
  const hasText = $derived(Boolean(bulletin.text?.trim()));
  const showCloseBtn = $derived(
    variant === 'home'
      ? (canDock || (allowDismiss && bulletin.dismissible !== false))
      : false,
  );
  const showRestoreBtn = $derived(variant === 'popover' && Boolean(onRestore));
  const showPopoverDismissBtn = $derived(
    variant === 'popover' && bulletin.dismissible !== false && Boolean(onDismiss),
  );
  const showChevron = $derived(
    variant === 'home'
      && Boolean(bulletin.action)
      && !showCloseBtn
      && buttons.length === 0,
  );

  function computeButtonStyle(btn: ApiBulletinButton, index: number): { bg: string; color: string } {
    const customBg = parseColor(isDark ? btn.color_dark : btn.color_light, true);
    const customText = parseColor(isDark ? btn.text_color_dark : btn.text_color_light, true);

    if (index === 1) {
      if (customBg) {
        return {
          bg: toCss(customBg),
          color: customText ? toCss(customText) : contrastOn(customBg),
        };
      }
      return {
        bg: 'transparent',
        color: customText ? toCss(customText) : palette.textColor,
      };
    }

    if (customBg) {
      return {
        bg: toCss(customBg),
        color: customText ? toCss(customText) : contrastOn(customBg),
      };
    }

    const style = btn.style ?? 'filled';
    if (style === 'tonal') {
      return {
        bg: toCss(accentRgba, 0.18),
        color: customText ? toCss(customText) : palette.accentCss,
      };
    }
    if (style === 'text') {
      return {
        bg: 'transparent',
        color: customText ? toCss(customText) : palette.accentCss,
      };
    }
    return {
      bg: palette.btnFilledBg,
      color: customText ? toCss(customText) : palette.btnFilledText,
    };
  }

  function sanitizeBulletinHtml(raw: string): string {
    if (typeof document === 'undefined') return raw;
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${raw}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';

    const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'A', 'SPAN']);

    const walk = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        return (node.textContent ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const el = node as HTMLElement;
      const tag = el.tagName.toUpperCase();
      const children = Array.from(el.childNodes).map(walk).join('');
      if (!ALLOWED.has(tag)) return children;
      if (tag === 'BR') return '<br>';
      if (tag === 'A') {
        const href = normalizeBulletinWebUrl(el.getAttribute('href') ?? '');
        if (!href) return children;
        const safeHref = href.replace(/"/g, '&quot;');
        return `<a href="${safeHref}" data-bulletin-link="${safeHref}">${children}</a>`;
      }
      const lower = tag.toLowerCase();
      return `<${lower}>${children}</${lower}>`;
    };

    return Array.from(root.childNodes).map(walk).join('');
  }

  const renderedTextHtml = $derived(bulletin.text ? sanitizeBulletinHtml(bulletin.text) : '');

  function captureMorphSource(): BulletinMorphSource | null {
    if (!cardEl) return null;
    const r = cardEl.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return null;
    return {
      rect: {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        radius: cornerRadius,
      },
      subtitle: bulletin.text?.replace(/<[^>]*>/g, '').trim() || null,
      iconUrl: iconUrl || null,
      bgImageUrl: themeBgImage?.url || null,
      strokeStart: strokeConfig?.colorStart ?? palette.accentCss,
      strokeEnd: strokeConfig?.colorEnd ?? null,
      yearParts: extractBulletinYearParts(bulletin),
      fromSidebarTile: false,
    };
  }

  function runAction(action: ApiBulletinAction | null | undefined) {
    if (!action) return;
    const ok = executeBulletinAction(bulletin, action, captureMorphSource());
    if (ok) onActionTriggered?.();
  }

  function handleCloseClick(e: MouseEvent) {
    e.stopPropagation();
    if (canDock && onDock) {
      onDock(bulletin);
    } else if (onDismiss) {
      onDismiss(bulletin);
    }
  }

  const tvMode = isTvMode();
  const primaryTvAction = $derived(buttons[0]?.action ?? bulletin.action ?? null);

  function handleCardClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;
    const action = tvMode ? primaryTvAction : bulletin.action;
    if (action) {
      runAction(action);
    }
  }

  function handleTextClick(e: MouseEvent) {
    const link = (e.target as HTMLElement | null)?.closest('a[data-bulletin-link]') as HTMLAnchorElement | null;
    if (!link) return;
    e.preventDefault();
    e.stopPropagation();
    const href = link.getAttribute('data-bulletin-link') ?? '';
    if (!href) return;
    const internal = resolveBulletinInternalPath(href);
    if (internal) {
      navigate(internal);
      onActionTriggered?.();
      return;
    }
    const webUrl = normalizeBulletinWebUrl(href);
    if (webUrl) {
      openBulletinWeb(webUrl, bulletin.title?.trim() || 'Обзор', captureMorphSource());
      onActionTriggered?.();
    }
  }

  function handleCardKeyDown(e: KeyboardEvent) {
    const action = tvMode ? primaryTvAction : bulletin.action;
    if (!action) return;
    if (e.key === 'Enter' || e.key === ' ') {
      const target = e.target as HTMLElement | null;
      if (target && target !== e.currentTarget) return;
      e.preventDefault();
      runAction(action);
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<article
  class="home-bulletin"
  class:home-bulletin--popover={variant === 'popover'}
  class:home-bulletin--clickable={Boolean(tvMode ? primaryTvAction : bulletin.action)}
  class:home-bulletin--has-art={Boolean(themeBgImage)}
  style:--bulletin-bg={palette.bg}
  style:--bulletin-title={palette.titleColor}
  style:--bulletin-text={hasTitle ? palette.textColor : palette.singleTextColor}
  style:--bulletin-muted={palette.mutedIcon}
  style:--bulletin-accent={palette.accentCss}
  style:--bulletin-radius={`${cornerRadius}px`}
  bind:this={cardEl}
  role={(tvMode ? primaryTvAction : bulletin.action) ? 'button' : 'region'}
  tabindex={(tvMode ? primaryTvAction : bulletin.action) ? 0 : undefined}
  aria-label={bulletin.title || 'Объявление'}
  data-tv-focusable={(tvMode ? primaryTvAction : (bulletin.action && buttons.length === 0)) ? true : undefined}
  onclick={handleCardClick}
  onkeydown={handleCardKeyDown}
>
  {#if themeGradientCss}
    <div class="home-bulletin__layer" style:background={themeGradientCss} aria-hidden="true"></div>
  {/if}

  {#if themeBgImage}
    <div
      class="home-bulletin__layer home-bulletin__layer--bg"
      style:background-image={`url('${themeBgImage.url}')`}
      style:background-size={themeBgImage.size}
      style:background-repeat={themeBgImage.repeat}
      style:opacity={themeBgImage.opacity}
      aria-hidden="true"
    ></div>
    <div class="home-bulletin__layer home-bulletin__layer--scrim" aria-hidden="true"></div>
  {/if}

  <div class="home-bulletin__inner">
    {#if iconUrl}
      <div
        class="home-bulletin__icon-wrap"
        class:home-bulletin__icon-wrap--picture={!iconTinted}
        class:home-bulletin__icon-wrap--badge={iconBadged}
        class:home-bulletin__icon-wrap--bare={iconTinted && !iconBadged}
        style:background={iconBadged ? palette.badgeBg : undefined}
      >
        {#if !iconTinted}
          <img class="home-bulletin__picture" src={iconUrl} alt="" loading="lazy" decoding="async" />
        {:else}
          <span
            class="home-bulletin__tinted-icon"
            style:background-color={palette.accentCss}
            style:-webkit-mask-image={`url('${iconUrl}')`}
            style:mask-image={`url('${iconUrl}')`}
            aria-hidden="true"
          ></span>
        {/if}
      </div>
    {/if}

    <div class="home-bulletin__main">
      <div class="home-bulletin__copy">
        {#if hasTitle}
          <h3 class="home-bulletin__title">{bulletin.title}</h3>
        {/if}

        {#if hasText}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <p
            class="home-bulletin__text"
            class:home-bulletin__text--solo={!hasTitle}
            onclick={handleTextClick}
          >
            {@html renderedTextHtml}
          </p>
        {/if}
      </div>

      {#if buttons.length > 0 && !tvMode}
        <div class="home-bulletin__buttons">
          {#each buttons as btn, idx (idx)}
            {@const bStyle = computeButtonStyle(btn, idx)}
            <button
              type="button"
              class="home-bulletin__btn"
              class:home-bulletin__btn--ghost={bStyle.bg === 'transparent'}
              style:background={bStyle.bg}
              style:color={bStyle.color}
              tabindex={tvMode ? -1 : undefined}
              data-nav-skip={tvMode ? 'true' : undefined}
              data-tv-focusable={tvMode ? undefined : true}
              onclick={(e) => {
                e.stopPropagation();
                runAction(btn.action);
              }}
            >
              {btn.text}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    {#if showCloseBtn}
      <button
        type="button"
        class="home-bulletin__icon-action"
        title={canDock ? 'Свернуть в боковую панель' : 'Скрыть'}
        aria-label={canDock ? 'Свернуть в боковую панель' : 'Скрыть объявление'}
        data-tv-focusable
        onclick={handleCloseClick}
      >
        {@html iconX(15)}
      </button>
    {:else if showRestoreBtn || showPopoverDismissBtn}
      <div class="home-bulletin__corner-actions">
        {#if showRestoreBtn}
          <button
            type="button"
            class="home-bulletin__icon-action"
            title="Вернуть на главную"
            aria-label="Вернуть на главную"
            onclick={(e) => {
              e.stopPropagation();
              onRestore?.(bulletin);
            }}
          >
            {@html iconPin(14)}
          </button>
        {/if}
        {#if showPopoverDismissBtn}
          <button
            type="button"
            class="home-bulletin__icon-action"
            title="Скрыть навсегда"
            aria-label="Скрыть объявление"
            onclick={(e) => {
              e.stopPropagation();
              onDismiss?.(bulletin);
            }}
          >
            {@html iconX(14)}
          </button>
        {/if}
      </div>
    {:else if showChevron}
      <span class="home-bulletin__chevron" aria-hidden="true">
        {@html iconChevronRight(18)}
      </span>
    {/if}
  </div>

  {#if strokeConfig && cardW > 0 && cardH > 0}
    {@const sw = strokeConfig.width}
    {@const half = sw / 2}
    {@const rx = Math.max(0, cornerRadius - half)}
    <svg
      class="home-bulletin__stroke"
      width={cardW}
      height={cardH}
      viewBox={`0 0 ${cardW} ${cardH}`}
      fill="none"
      aria-hidden="true"
    >
      {#if strokeConfig.colorEnd}
        <defs>
          <linearGradient
            id={strokeGradId}
            x1={strokeConfig.gradCoords.x1}
            y1={strokeConfig.gradCoords.y1}
            x2={strokeConfig.gradCoords.x2}
            y2={strokeConfig.gradCoords.y2}
          >
            <stop offset="0%" stop-color={strokeConfig.colorStart} />
            <stop offset="100%" stop-color={strokeConfig.colorEnd} />
          </linearGradient>
        </defs>
      {/if}
      <rect
        x={half}
        y={half}
        width={Math.max(0, cardW - sw)}
        height={Math.max(0, cardH - sw)}
        rx={rx}
        ry={rx}
        stroke={strokeConfig.colorEnd ? `url(#${strokeGradId})` : strokeConfig.colorStart}
        stroke-width={sw}
        stroke-dasharray={strokeConfig.dasharray}
        stroke-linecap={strokeConfig.linecap}
      />
    </svg>
  {/if}
</article>

<style lang="scss">
  .home-bulletin {
    position: relative;
    border-radius: var(--bulletin-radius, 14px);
    overflow: hidden;
    background: var(--bulletin-bg);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.24);
    transition: transform 0.14s ease, filter 0.14s ease, box-shadow 0.18s ease;
    isolation: isolate;

    &--clickable {
      cursor: pointer;

      &:hover {
        filter: brightness(1.04);
      }

      &:active {
        transform: scale(0.996);
      }
    }

    &--popover {
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.56);
    }
  }

  .home-bulletin__layer {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;

    &--bg {
      background-position: right center;
    }

    &--scrim {
      background: linear-gradient(
        90deg,
        rgba(8, 8, 10, 0.58) 0%,
        rgba(8, 8, 10, 0.28) 52%,
        rgba(8, 8, 10, 0.08) 100%
      );
    }
  }

  .home-bulletin--popover .home-bulletin__layer--scrim {
    background: linear-gradient(
      180deg,
      rgba(8, 8, 10, 0.48) 0%,
      rgba(8, 8, 10, 0.34) 60%,
      rgba(8, 8, 10, 0.18) 100%
    );
  }

  .home-bulletin__stroke {
    position: absolute;
    inset: 0;
    z-index: 3;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .home-bulletin__inner {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.62rem 0.85rem;
  }

  .home-bulletin--popover .home-bulletin__inner {
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.85rem 0.9rem;
  }

  .home-bulletin__icon-wrap {
    flex: 0 0 auto;
    display: grid;
    place-items: center;

    &--picture {
      width: 44px;
      height: 44px;
      border-radius: var(--ui-radius-md);
      overflow: hidden;
      box-shadow: 0 3px 12px rgba(0, 0, 0, 0.36);
    }

    &--badge {
      width: 40px;
      height: 40px;
      border-radius: var(--ui-radius-xs);
    }

    &--bare {
      width: 24px;
      height: 24px;
    }
  }

  .home-bulletin__picture {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .home-bulletin__tinted-icon {
    display: block;
    width: 20px;
    height: 20px;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-position: center;
    mask-position: center;
    -webkit-mask-size: contain;
    mask-size: contain;
  }

  .home-bulletin__icon-wrap--bare .home-bulletin__tinted-icon {
    width: 24px;
    height: 24px;
  }

  // На ПК: текст слева + кнопки справа в одну компактную строку
  .home-bulletin__main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.85rem;
  }

  .home-bulletin--popover .home-bulletin__main {
    flex-direction: column;
    align-items: stretch;
    gap: 0.65rem;
  }

  .home-bulletin__copy {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .home-bulletin__title {
    margin: 0;
    font-size: 0.93rem;
    font-weight: 600;
    line-height: 1.25;
    color: var(--bulletin-title);
    display: -webkit-box;
    -webkit-line-clamp: 1;
    line-clamp: 1;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .home-bulletin--popover .home-bulletin__title {
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .home-bulletin__text {
    margin: 0.14rem 0 0;
    font-size: 0.8rem;
    line-height: 1.36;
    color: var(--bulletin-text);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;

    &--solo {
      margin-top: 0;
      font-size: 0.85rem;
    }

    :global(a) {
      color: var(--bulletin-accent);
      text-decoration: underline;
      text-underline-offset: 2px;
    }
  }

  .home-bulletin--popover .home-bulletin__text {
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }

  .home-bulletin__buttons {
    flex: 0 0 auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .home-bulletin__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 33px;
    padding: 0 0.95rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    font-family: inherit;
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.22);
    transition: opacity 0.14s ease, transform 0.12s ease, filter 0.14s ease;

    &:hover {
      filter: brightness(1.05);
    }

    &:active {
      transform: scale(0.97);
    }

    &--ghost {
      padding: 0 0.7rem;
      box-shadow: none;
    }
  }

  .home-bulletin__corner-actions {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 0.15rem;
    margin: -0.2rem -0.25rem 0 0;
  }

  .home-bulletin__icon-action {
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: rgba(255, 255, 255, 0.08);
    color: var(--bulletin-muted);
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease, transform 0.12s ease;

    &:hover {
      background: rgba(255, 255, 255, 0.18);
      color: var(--bulletin-title);
    }

    &:active {
      transform: scale(0.93);
    }
  }

  .home-bulletin__chevron {
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    color: var(--bulletin-muted);
  }

  @media (max-width: 640px) {
    .home-bulletin__layer--bg {
      background-position: right 28%;
    }

    .home-bulletin__layer--scrim {
      background: linear-gradient(
        90deg,
        rgba(8, 8, 10, 0.72) 0%,
        rgba(8, 8, 10, 0.48) 58%,
        rgba(8, 8, 10, 0.34) 100%
      );
    }

    .home-bulletin__inner {
      align-items: center;
      gap: 0.65rem;
      padding: 0.62rem 0.72rem;
    }

    .home-bulletin__icon-wrap--picture {
      width: 40px;
      height: 40px;
      border-radius: var(--ui-radius-md);
    }

    .home-bulletin__main {
      flex-direction: row;
      align-items: center;
      gap: 0.65rem;
    }

    .home-bulletin__title {
      font-size: 0.89rem;
      -webkit-line-clamp: 1;
      line-clamp: 1;
    }

    .home-bulletin__text {
      margin-top: 0.12rem;
      font-size: 0.75rem;
      line-height: 1.28;
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }

    .home-bulletin__buttons {
      flex-direction: column;
      align-items: flex-end;
      gap: 0.35rem;
    }

    .home-bulletin__btn {
      height: 32px;
      padding: 0 0.85rem;
      border-radius: var(--ui-radius-md);
      font-size: 0.79rem;
    }
  }

  :global(html.tv-mode) {
    .home-bulletin__btn:focus-visible,
    .home-bulletin__icon-action:focus-visible,
    .home-bulletin:focus-visible {
      outline: 2px solid var(--ui-accent, #e35454);
      outline-offset: 2px;
    }
  }
</style>
