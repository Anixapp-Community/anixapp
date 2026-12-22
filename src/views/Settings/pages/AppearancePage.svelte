<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { navigate } from '../../../stores/navigation';
  import { isTvMode } from '../../../platform/tv';
  import {
    getActiveThemeId,
    applyThemeById,
    BUILT_IN_THEMES,
  } from '../../../services/themes';
  import {
    getCardLayout,
    setCardLayout,
    getDefaultBookmarksTab,
    setDefaultBookmarksTab,
    getReleaseAdaptiveTheme,
    setReleaseAdaptiveTheme,
    getThemePaletteColor,
    getTransparentSidebar,
    setTransparentSidebar,
    getCustomBgEnabled,
    setCustomBgEnabled,
    getCustomBgOpacity,
    setCustomBgOpacity,
    getCustomBgOpacityEnd,
    setCustomBgOpacityEnd,
    getCustomBgBlur,
    setCustomBgBlur,
    getCustomBgAutoColor,
    setCustomBgAutoColor,
    getCustomBgExtractedColor,
    setCustomBgExtractedColor,
    getCustomBgPaletteColors,
    setCustomBgPaletteColors,
    getCustomBgLayout,
    setCustomBgLayout,
    getCustomBgGradient,
    setCustomBgGradient,
    getCustomBgGradientAngle,
    setCustomBgGradientAngle,
    getCustomBgPosY,
    setCustomBgPosY,
    getPageMaxWidthPx,
    setPageMaxWidthPx,
    DEFAULT_PAGE_MAX_WIDTH_PX,
    PAGE_MAX_WIDTH_MIN_PX,
    PAGE_MAX_WIDTH_MAX_PX,
    type CustomBgLayout,
    type BookmarksTabId,
    type CardLayout,
  } from '../../../prefs';
  import {
    applyUserPaletteColor,
    cancelReleaseDynamicThemeAnimation,
  } from '../../../utils/poster-theme-sync';
  import {
    saveCustomWallpaperBlob,
    loadCustomWallpaperBlob,
    clearCustomWallpaperBlob,
    extractWallpaperPaletteHexes,
  } from '../../../utils/custom-wallpaper';
  import UiV2Select, { type UiV2SelectOption } from '../../../components/uikit-v2/UiV2Select.svelte';
  import UiV2SettingsToggle from '../../../components/uikit-v2/UiV2SettingsToggle.svelte';
  import UiV2SettingsSlider from '../../../components/uikit-v2/UiV2SettingsSlider.svelte';
  import UiV2AngleDial from '../../../components/uikit-v2/UiV2AngleDial.svelte';
  import UiV2ZoomScaleSlider from '../../../components/uikit-v2/UiV2ZoomScaleSlider.svelte';
  import UiV2ColorPicker from '../../../components/uikit-v2/UiV2ColorPicker.svelte';
  import { DEFAULT_ZOOM, normalizeZoom, type ZoomLevel } from '../../../utils/zoom';
  import { isMac } from '../../../utils/platform';
  import { isMobileMode } from '../../../platform/mobile';

  const modKey = isMac ? '⌘' : 'Ctrl';
  const touchOnly = isMobileMode();

  let cardLayout = $state<CardLayout>(getCardLayout());
  let bookmarksTab = $state<BookmarksTabId>(getDefaultBookmarksTab());
  let releaseAdaptiveTheme = $state(getReleaseAdaptiveTheme());
  let paletteColor = $state(getThemePaletteColor());
  let pickerOpen = $state(false);

  // Фон окна и прозрачная боковая панель (только ПК)
  let transparentSidebar = $state(getTransparentSidebar());
  let customBgEnabled = $state(getCustomBgEnabled());
  let customBgOpacity = $state(getCustomBgOpacity());
  let customBgOpacityEnd = $state(getCustomBgOpacityEnd());
  let customBgBlur = $state(getCustomBgBlur());
  let customBgLayout = $state<CustomBgLayout>(getCustomBgLayout());
  let customBgGradient = $state(getCustomBgGradient());
  let customBgGradientAngle = $state(getCustomBgGradientAngle());
  let customBgPosY = $state(getCustomBgPosY());
  let customBgAutoColor = $state(getCustomBgAutoColor());
  let pageMaxWidthPx = $state(getPageMaxWidthPx());

  const CUSTOM_BG_LAYOUT_OPTIONS: UiV2SelectOption[] = [
    { value: 'full', label: 'На всё окно' },
    { value: 'top-fixed', label: 'Сверху (фиксированный)' },
    { value: 'top-scroll', label: 'Сверху (при прокрутке)' },
  ];
  let customBgExtractedColor = $state(getCustomBgExtractedColor());
  let customBgPaletteColors = $state<string[]>(getCustomBgPaletteColors());
  let wallpaperPreviewUrl = $state<string | null>(null);
  let wallpaperBusy = $state(false);
  let wallpaperFileInput = $state<HTMLInputElement | null>(null);
  let activePreviewControl = $state<'angle' | 'opacity' | 'opacityEnd' | 'blur' | 'posY' | 'pageWidth' | null>(null);
  let elevatedPreviewControl = $state<'angle' | 'opacity' | 'opacityEnd' | 'blur' | 'posY' | 'pageWidth' | null>(null);
  let elevateClearTimer: ReturnType<typeof setTimeout> | null = null;
  let posYTrackEl = $state<HTMLDivElement | null>(null);
  let posYDragging = $state(false);
  let posYResetRaf: number | null = null;

  function setPreviewDrag(id: 'angle' | 'opacity' | 'opacityEnd' | 'blur' | 'posY' | 'pageWidth', active: boolean) {
    if (active) {
      if (elevateClearTimer !== null) {
        clearTimeout(elevateClearTimer);
        elevateClearTimer = null;
      }
      activePreviewControl = id;
      elevatedPreviewControl = id;
    } else if (activePreviewControl === id) {
      activePreviewControl = null;
      if (elevateClearTimer !== null) clearTimeout(elevateClearTimer);
      elevateClearTimer = setTimeout(() => {
        elevateClearTimer = null;
        if (activePreviewControl === null && elevatedPreviewControl === id) {
          elevatedPreviewControl = null;
        }
      }, 280);
    }
  }

  function cancelPosYReset() {
    if (posYResetRaf !== null) {
      cancelAnimationFrame(posYResetRaf);
      posYResetRaf = null;
    }
  }

  function updatePosYFromPointer(e: PointerEvent) {
    if (!posYTrackEl) return;
    cancelPosYReset();
    const rect = posYTrackEl.getBoundingClientRect();
    const pad = 8;
    const usable = Math.max(1, rect.height - pad * 2);
    const t = Math.max(0, Math.min(1, (e.clientY - rect.top - pad) / usable));
    customBgPosY = setCustomBgPosY(t * 100);
  }

  function onPosYPointerDown(e: PointerEvent) {
    if (e.button !== 0 || !customBgEnabled) return;
    e.preventDefault();
    posYDragging = true;
    setPreviewDrag('posY', true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updatePosYFromPointer(e);
  }

  function onPosYPointerMove(e: PointerEvent) {
    if (!posYDragging) return;
    updatePosYFromPointer(e);
  }

  function onPosYPointerUp(e: PointerEvent) {
    if (!posYDragging) return;
    posYDragging = false;
    setPreviewDrag('posY', false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function onPosYWheel(e: WheelEvent) {
    if (!customBgEnabled) return;
    e.preventDefault();
    cancelPosYReset();
    const step = e.shiftKey ? 10 : 4;
    const dir = e.deltaY > 0 ? 1 : -1;
    customBgPosY = setCustomBgPosY(customBgPosY + dir * step);
  }

  function onPosYKeyDown(e: KeyboardEvent) {
    if (!customBgEnabled) return;
    const step = e.shiftKey ? 10 : 4;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      cancelPosYReset();
      customBgPosY = setCustomBgPosY(customBgPosY + step);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      cancelPosYReset();
      customBgPosY = setCustomBgPosY(customBgPosY - step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      smoothResetPosY();
    }
  }

  function smoothResetPosY() {
    cancelPosYReset();
    const from = customBgPosY;
    const to = 25;
    if (from === to) return;
    const startedAt = performance.now();
    const duration = 300;
    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      customBgPosY = setCustomBgPosY(t < 1 ? from + (to - from) * eased : to);
      if (t < 1) {
        posYResetRaf = requestAnimationFrame(step);
      } else {
        posYResetRaf = null;
      }
    };
    posYResetRaf = requestAnimationFrame(step);
  }

  $effect(() => {
    if (typeof document === 'undefined') return;
    const on = activePreviewControl !== null;
    document.documentElement.classList.toggle('appearance-bg-preview', on);
    return () => {
      document.documentElement.classList.remove('appearance-bg-preview');
    };
  });

  const PALETTE_PRESETS: ReadonlyArray<{ hex: string; name: string }> = [
    { hex: '', name: 'По умолчанию' },
    { hex: '#e35454', name: 'Коралловый' },
    { hex: '#e58b3a', name: 'Янтарный' },
    { hex: '#34c77b', name: 'Изумрудный' },
    { hex: '#2ec4b6', name: 'Бирюзовый' },
    { hex: '#4f8cff', name: 'Сапфировый' },
    { hex: '#6366f1', name: 'Индиго' },
    { hex: '#9b6dff', name: 'Фиолетовый' },
    { hex: '#e85d99', name: 'Розовый' },
  ];

  const isCustomPaletteColor = $derived(
    !!paletteColor && !PALETTE_PRESETS.some((p) => p.hex === paletteColor)
  );

  /** Тот же список, что в настройках телефона. */
  const BOOKMARKS_OPTIONS: UiV2SelectOption[] = [
    { value: 'watching', label: 'Смотрю' },
    { value: 'planned', label: 'В планах' },
    { value: 'completed', label: 'Просмотрено' },
    { value: 'on_hold', label: 'Отложено' },
    { value: 'dropped', label: 'Брошено' },
    { value: 'collections', label: 'Коллекции' },
    { value: 'history', label: 'История' },
    { value: 'votes', label: 'Оценки' },
    { value: 'favorites', label: 'Избранное' },
  ];

  const resolvedThemeId = () => {
    const id = getActiveThemeId();
    return BUILT_IN_THEMES.some((t) => t.id === id) ? id : 'auto';
  };

  let activeThemeId = $state(resolvedThemeId());
  const isAmoledTheme = $derived(activeThemeId === 'amoled');
  let uiZoom = $state<ZoomLevel>(DEFAULT_ZOOM);
  let zoomLoaded = $state(false);

  function selectTheme(themeId: string) {
    if (themeId === 'amoled') {
      pickerOpen = false;
      cancelReleaseDynamicThemeAnimation();
    }
    applyThemeById(themeId);
    activeThemeId = themeId;
  }

  function selectPalette(hex: string, immediate = false) {
    if (isAmoledTheme) return;
    paletteColor = applyUserPaletteColor(hex, immediate);
  }

  async function refreshWallpaperPreview() {
    const blob = await loadCustomWallpaperBlob();
    const prev = wallpaperPreviewUrl;
    wallpaperPreviewUrl = blob ? URL.createObjectURL(blob) : null;
    if (prev) URL.revokeObjectURL(prev);
    if (blob && customBgPaletteColors.length === 0) {
      const palette = await extractWallpaperPaletteHexes(blob, 6);
      customBgPaletteColors = setCustomBgPaletteColors(palette);
    }
  }

  async function applyWallpaperFile(file: File | null | undefined) {
    if (!file || !file.type.startsWith('image/')) return;
    wallpaperBusy = true;
    try {
      const wasUsingWallpaperColor = !!paletteColor && customBgPaletteColors.includes(paletteColor);
      await saveCustomWallpaperBlob(file);
      customBgEnabled = setCustomBgEnabled(true);
      const palette = await extractWallpaperPaletteHexes(file, 6);
      customBgPaletteColors = setCustomBgPaletteColors(palette);
      await refreshWallpaperPreview();
      if (wasUsingWallpaperColor && palette[0] && !isAmoledTheme) {
        paletteColor = applyUserPaletteColor(palette[0]);
      }
    } finally {
      wallpaperBusy = false;
    }
  }

  function selectWallpaperColor(hex: string) {
    if (isAmoledTheme) return;
    const next = paletteColor === hex ? '' : hex;
    paletteColor = applyUserPaletteColor(next);
  }

  async function handleWallpaperInputChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    await applyWallpaperFile(file);
  }

  async function handleWallpaperDrop(e: DragEvent) {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    await applyWallpaperFile(file);
  }

  async function handleRemoveWallpaper() {
    wallpaperBusy = true;
    try {
      const wasUsingWallpaperColor = !!paletteColor && customBgPaletteColors.includes(paletteColor);
      await clearCustomWallpaperBlob();
      customBgEnabled = setCustomBgEnabled(false);
      customBgPaletteColors = setCustomBgPaletteColors([]);
      if (wasUsingWallpaperColor) {
        paletteColor = applyUserPaletteColor('');
      }
      await refreshWallpaperPreview();
    } finally {
      wallpaperBusy = false;
    }
  }

  function selectLayout(layout: CardLayout) {
    setCardLayout(layout);
    cardLayout = layout;
    const p = typeof window !== 'undefined' ? window.location.pathname + window.location.search : '';
    if (p === '/' || p.startsWith('/catalog') || p.startsWith('/bookmarks')) {
      navigate(p);
    }
  }

  function saveZoom(next: ZoomLevel) {
    uiZoom = next;
    window.electron?.saveSettings?.({ uiZoom: next });
    window.dispatchEvent(new CustomEvent('anix:uiZoomChanged', { detail: { uiZoom: next } }));
  }

  function onUiZoomChanged(e: Event) {
    const next = (e as CustomEvent<{ uiZoom?: number }>).detail?.uiZoom;
    if (typeof next === 'number') uiZoom = normalizeZoom(next);
  }

  function onPaletteChanged(e: Event) {
    const next = (e as CustomEvent<{ color?: string }>).detail?.color;
    if (typeof next === 'string') paletteColor = next;
  }

  onMount(() => {
    activeThemeId = resolvedThemeId();
    if (!touchOnly) void refreshWallpaperPreview();
    void window.electron?.getSettings?.().then((settings) => {
      uiZoom = normalizeZoom(settings?.uiZoom ?? DEFAULT_ZOOM);
      zoomLoaded = true;
    });
    window.addEventListener('anix:uiZoomChanged', onUiZoomChanged);
    window.addEventListener('anix:themePaletteChanged', onPaletteChanged);
  });

  onDestroy(() => {
    if (elevateClearTimer !== null) {
      clearTimeout(elevateClearTimer);
      elevateClearTimer = null;
    }
    window.removeEventListener('anix:uiZoomChanged', onUiZoomChanged);
    window.removeEventListener('anix:themePaletteChanged', onPaletteChanged);
    if (wallpaperPreviewUrl) {
      URL.revokeObjectURL(wallpaperPreviewUrl);
      wallpaperPreviewUrl = null;
    }
  });
</script>

<div class="uiv2-settings uiv2-settings--appearance">
  <!-- Тема — то, что меняют чаще всего, поэтому первой -->
  <section class="uiv2-settings__block">
    <div class="uiv2-settings__group">
      <UiV2Select
        appearance="row"
        label="Тема оформления"
        options={BUILT_IN_THEMES.map(({ id, name }) => ({ value: id, label: name }))}
        value={activeThemeId}
        onChange={selectTheme}
      />
      {#if !touchOnly && !isAmoledTheme}
        <UiV2SettingsToggle
          label="Цвета темы под страницу релиза"
          description="Плавно подстраивать цвета интерфейса и акцентов под обложку открытого тайтла"
          checked={releaseAdaptiveTheme}
          onChange={(checked) => {
            releaseAdaptiveTheme = setReleaseAdaptiveTheme(checked);
          }}
        />
      {/if}
    </div>
  </section>

  {#if !touchOnly}
    {#if !isAmoledTheme}
    <section class="uiv2-settings__block">
      <h3 class="uiv2-settings__title">Палитра темы</h3>
      <div class="theme-palette-card">
        <div class="theme-palette-grid" role="radiogroup" aria-label="Палитра темы">
          {#each PALETTE_PRESETS as preset (preset.hex || 'default')}
            {@const active = paletteColor === preset.hex}
            <button
              type="button"
              class="theme-palette-swatch"
              class:theme-palette-swatch--default={!preset.hex}
              class:theme-palette-swatch--active={active}
              style={preset.hex ? `--swatch: ${preset.hex}` : undefined}
              role="radio"
              aria-checked={active}
              aria-label={preset.name}
              title={preset.name}
              onclick={() => {
                pickerOpen = false;
                selectPalette(preset.hex);
              }}
            >
              {#if !preset.hex}
                <svg class="theme-palette-swatch__reset" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                  <circle cx="9" cy="9" r="5.5" stroke="currentColor" stroke-width="1.6" />
                  <path d="M5.2 12.8L12.8 5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                </svg>
              {:else if active}
                <svg class="theme-palette-swatch__check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M3.5 8.5L6.5 11.5L12.5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              {/if}
            </button>
          {/each}

          {#if !isTvMode()}
            <button
              type="button"
              class="theme-palette-swatch theme-palette-swatch--custom"
              class:theme-palette-swatch--active={isCustomPaletteColor || pickerOpen}
              style={isCustomPaletteColor ? `--swatch: ${paletteColor}` : undefined}
              aria-expanded={pickerOpen}
              aria-label="Свой цвет"
              title="Свой цвет"
              onclick={() => { pickerOpen = !pickerOpen; }}
            >
              {#if isCustomPaletteColor}
                <svg class="theme-palette-swatch__check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M3.5 8.5L6.5 11.5L12.5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              {:else}
                <svg class="theme-palette-swatch__plus" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M8 3.5V12.5M3.5 8H12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                </svg>
              {/if}
            </button>
          {/if}
        </div>

        {#if pickerOpen}
          <div transition:slide={{ duration: 220, easing: cubicOut }}>
            <UiV2ColorPicker
              value={paletteColor || '#4f8cff'}
              onChange={(hex, live) => selectPalette(hex, !!live)}
            />
          </div>
        {/if}

        <p class="theme-palette-card__hint">
          Подбирает оттенки выбранного цвета под текущую тему (тёмную или светлую).
        </p>
      </div>
    </section>
    {/if}

    {#if !isTvMode()}
    <section class="uiv2-settings__block">
      <h3 class="uiv2-settings__title">Фон и боковая панель</h3>
      <div class="uiv2-settings__group">
        <UiV2SettingsToggle
          label="Прозрачная боковая панель"
          description="Убрать фон и границу левой панели на всех страницах, как на странице релиза"
          checked={transparentSidebar}
          onChange={(checked) => {
            transparentSidebar = setTransparentSidebar(checked);
          }}
        />
      </div>

      <div
        class="custom-bg-card"
        role="region"
        aria-label="Фоновая картинка"
        ondragover={(e) => e.preventDefault()}
        ondrop={(e) => { void handleWallpaperDrop(e); }}
      >
        <input
          bind:this={wallpaperFileInput}
          type="file"
          accept="image/*"
          class="custom-bg-card__file-input"
          onchange={(e) => { void handleWallpaperInputChange(e); }}
        />

        {#if wallpaperPreviewUrl}
          <div
            class="custom-bg-card__preview-row bg-preview-item"
            class:bg-preview-item--active={activePreviewControl === 'posY'}
            class:bg-preview-item--elevated={elevatedPreviewControl === 'posY'}
          >
            <div class="custom-bg-card__preview-wrap">
              <img
                src={wallpaperPreviewUrl}
                alt="Фон приложения"
                class="custom-bg-card__preview"
                style={`object-position: center ${customBgPosY}%;`}
              />
              <div class="custom-bg-card__preview-actions">
                <button
                  type="button"
                  class="custom-bg-card__btn"
                  disabled={wallpaperBusy}
                  onclick={() => wallpaperFileInput?.click()}
                >
                  Заменить
                </button>
                <button
                  type="button"
                  class="custom-bg-card__btn custom-bg-card__btn--danger"
                  disabled={wallpaperBusy}
                  onclick={() => { void handleRemoveWallpaper(); }}
                >
                  Убрать
                </button>
              </div>
            </div>

            <div
              bind:this={posYTrackEl}
              class="custom-bg-vslider"
              class:custom-bg-vslider--dragging={posYDragging}
              class:custom-bg-vslider--disabled={!customBgEnabled}
              style={`--vslider-fill: ${customBgPosY / 100}; --vslider-default: 0.25;`}
              role="slider"
              tabindex={customBgEnabled ? 0 : -1}
              aria-label="Позиция фона по вертикали"
              aria-orientation="vertical"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={customBgPosY}
              aria-valuetext={`${customBgPosY}%`}
              aria-disabled={!customBgEnabled}
              title={posYDragging ? undefined : `Позиция фона: ${customBgPosY}% (двойной клик — сбросить до 25%)`}
              onpointerdown={onPosYPointerDown}
              onpointermove={onPosYPointerMove}
              onpointerup={onPosYPointerUp}
              onpointercancel={onPosYPointerUp}
              onwheel={onPosYWheel}
              onkeydown={onPosYKeyDown}
              ondblclick={smoothResetPosY}
            >
              <span class="custom-bg-vslider__fill" aria-hidden="true"></span>
              <span class="custom-bg-vslider__default" aria-hidden="true"></span>
              <span class="custom-bg-vslider__thumb" aria-hidden="true"></span>
            </div>
          </div>

          <div class="custom-bg-card__controls" transition:slide={{ duration: 220, easing: cubicOut }}>
            <UiV2SettingsToggle
              label="Показывать фоновую картинку"
              checked={customBgEnabled}
              onChange={(checked) => {
                customBgEnabled = setCustomBgEnabled(checked);
              }}
            />

            {#if !isAmoledTheme && customBgPaletteColors.length > 0}
              <div class="custom-bg-palette" transition:slide={{ duration: 200, easing: cubicOut }}>
                <span class="custom-bg-palette__label">Оттенки с картинки</span>
                <div class="theme-palette-grid" role="radiogroup" aria-label="Оттенки с фоновой картинки">
                  {#each customBgPaletteColors as hex, idx (hex)}
                    {@const active = paletteColor === hex}
                    <button
                      type="button"
                      class="theme-palette-swatch"
                      class:theme-palette-swatch--active={active}
                      style={`--swatch: ${hex}`}
                      role="radio"
                      aria-checked={active}
                      aria-label={idx === 0 ? `Основной цвет (${hex})` : `Оттенок ${idx + 1} (${hex})`}
                      title={idx === 0 ? `Основной цвет ${hex.toUpperCase()}` : `Оттенок ${hex.toUpperCase()}`}
                      onclick={() => selectWallpaperColor(hex)}
                    >
                      {#if active}
                        <svg class="theme-palette-swatch__check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path d="M3.5 8.5L6.5 11.5L12.5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                      {/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}

            <UiV2Select
              appearance="row"
              label="Расположение фона"
              options={CUSTOM_BG_LAYOUT_OPTIONS}
              value={customBgLayout}
              disabled={!customBgEnabled}
              onChange={(v) => {
                customBgLayout = setCustomBgLayout(v as CustomBgLayout);
              }}
            />

            <UiV2SettingsToggle
              label="Градиентная яркость"
              description="Плавное затухание яркости фона в выбранном направлении"
              checked={customBgGradient}
              disabled={!customBgEnabled}
              onChange={(checked) => {
                customBgGradient = setCustomBgGradient(checked);
              }}
            />

            {#if customBgGradient}
              <div
                class="bg-preview-item"
                class:bg-preview-item--active={activePreviewControl === 'angle'}
                class:bg-preview-item--elevated={elevatedPreviewControl === 'angle'}
                transition:slide={{ duration: 200, easing: cubicOut }}
              >
                <UiV2AngleDial
                  label="Направление градиента"
                  description="Потяните по кругу или прокрутите колесом (Shift — шаг 15°)"
                  value={customBgGradientAngle}
                  defaultValue={180}
                  disabled={!customBgEnabled}
                  onChange={(deg) => {
                    customBgGradientAngle = setCustomBgGradientAngle(deg);
                  }}
                  onDragStateChange={(d) => setPreviewDrag('angle', d)}
                />
              </div>
            {/if}

            <div
              class="bg-preview-item"
              class:bg-preview-item--active={activePreviewControl === 'opacity'}
              class:bg-preview-item--elevated={elevatedPreviewControl === 'opacity'}
            >
              <UiV2SettingsSlider
                label={customBgGradient ? 'Яркость (начало)' : 'Яркость фона'}
                min={customBgGradient ? 0 : 1}
                max={85}
                defaultValue={28}
                defaultText="28%"
                value={Math.round(customBgOpacity * 100)}
                valueText={`${Math.round(customBgOpacity * 100)}%`}
                disabled={!customBgEnabled}
                onChange={(v) => {
                  customBgOpacity = setCustomBgOpacity(v / 100);
                }}
                onDragStateChange={(d) => setPreviewDrag('opacity', d)}
              />
            </div>

            {#if customBgGradient}
              <div
                class="bg-preview-item"
                class:bg-preview-item--active={activePreviewControl === 'opacityEnd'}
                class:bg-preview-item--elevated={elevatedPreviewControl === 'opacityEnd'}
                transition:slide={{ duration: 200, easing: cubicOut }}
              >
                <UiV2SettingsSlider
                  label="Яркость (конец)"
                  min={0}
                  max={85}
                  defaultValue={0}
                  defaultText="0%"
                  value={Math.round(customBgOpacityEnd * 100)}
                  valueText={`${Math.round(customBgOpacityEnd * 100)}%`}
                  disabled={!customBgEnabled}
                  onChange={(v) => {
                    customBgOpacityEnd = setCustomBgOpacityEnd(v / 100);
                  }}
                  onDragStateChange={(d) => setPreviewDrag('opacityEnd', d)}
                />
              </div>
            {/if}

            <div
              class="bg-preview-item"
              class:bg-preview-item--active={activePreviewControl === 'blur'}
              class:bg-preview-item--elevated={elevatedPreviewControl === 'blur'}
            >
              <UiV2SettingsSlider
                label="Размытие фона"
                min={0}
                max={40}
                defaultValue={8}
                defaultText="8 px"
                value={customBgBlur}
                valueText={`${customBgBlur} px`}
                disabled={!customBgEnabled}
                onChange={(v) => {
                  customBgBlur = setCustomBgBlur(v);
                }}
                onDragStateChange={(d) => setPreviewDrag('blur', d)}
              />
            </div>
          </div>
        {:else}
          <button
            type="button"
            class="custom-bg-card__dropzone"
            disabled={wallpaperBusy}
            onclick={() => wallpaperFileInput?.click()}
          >
            <span class="custom-bg-card__dropzone-title">Выбрать картинку на фон</span>
            <span class="custom-bg-card__dropzone-sub">Нажмите или перетащите изображение (PNG, JPG, WebP, GIF)</span>
          </button>
        {/if}
      </div>
    </section>
    {/if}
  {/if}

  <section class="uiv2-settings__block">
    <div class="uiv2-settings__group">
      <UiV2Select
        appearance="row"
        label="Списки релизов"
        options={[{ value: 'wide', label: 'Списком' }, { value: 'mini', label: 'Карточками' }]}
        value={cardLayout}
        onChange={(value) => selectLayout(value as CardLayout)}
      />
    </div>
  </section>

  <section class="uiv2-settings__block">
    <h3 class="uiv2-settings__title">Закладки</h3>
    <div class="uiv2-settings__group">
      <UiV2Select
        appearance="row"
        label="Вкладка по умолчанию"
        description="Какой список открывать первым в разделе «Закладки»"
        options={BOOKMARKS_OPTIONS}
        value={bookmarksTab}
        onChange={(v) => { bookmarksTab = setDefaultBookmarksTab(v); }}
      />
    </div>
  </section>

  <section class="uiv2-settings__block">
    <h3 class="uiv2-settings__title">Интерфейс</h3>
    <div class="uiv2-settings__group">
      <div
        class="bg-preview-item"
        class:bg-preview-item--active={activePreviewControl === 'pageWidth'}
        class:bg-preview-item--elevated={elevatedPreviewControl === 'pageWidth'}
      >
        <UiV2SettingsSlider
          label="Ширина страниц"
          value={pageMaxWidthPx}
          valueText={`${pageMaxWidthPx} px`}
          min={PAGE_MAX_WIDTH_MIN_PX}
          max={PAGE_MAX_WIDTH_MAX_PX}
          defaultValue={DEFAULT_PAGE_MAX_WIDTH_PX}
          defaultText={`${DEFAULT_PAGE_MAX_WIDTH_PX} px`}
          onChange={(v) => { pageMaxWidthPx = setPageMaxWidthPx(v); }}
          onDragStateChange={(d) => setPreviewDrag('pageWidth', d)}
        />
      </div>
      {#if !isTvMode()}
        {#if zoomLoaded}
          <UiV2ZoomScaleSlider
            value={uiZoom}
            onChange={(next) => { uiZoom = next; }}
            onCommit={saveZoom}
          />
        {:else}
          <div class="uiv2-settings__row">
            <div class="uiv2-settings__row-info">
              <p class="uiv2-settings__row-title">Масштаб интерфейса</p>
              <p class="uiv2-settings__row-desc">Загрузка…</p>
            </div>
          </div>
        {/if}
      {/if}
    </div>
    {#if !isTvMode() && zoomLoaded}
      <p class="uiv2-settings__hint">Также можно нажать {modKey} + / {modKey} − / {modKey} 0.</p>
    {/if}
  </section>
</div>

<style lang="scss">
  .theme-palette-card {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.85rem 0.95rem;
    border-radius: 14px;
    background: var(--uiv2-surface-subtle, color-mix(in srgb, var(--color-text) 4%, transparent));
    border: 0;
  }

  .theme-palette-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .theme-palette-swatch {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2.15rem;
    height: 2.15rem;
    padding: 0;
    border: 1px solid color-mix(in srgb, var(--color-text) 14%, transparent);
    border-radius: 10px;
    background: var(--swatch, var(--color-surface));
    color: #fff;
    cursor: pointer;
    transition:
      border-color 0.16s ease,
      box-shadow 0.16s ease,
      filter 0.16s ease;

    &:hover {
      filter: brightness(1.1);
      border-color: color-mix(in srgb, var(--color-text) 36%, transparent);
    }

    &:focus-visible {
      outline: 2px solid color-mix(in srgb, var(--color-accent) 70%, white);
      outline-offset: 2px;
    }

    &--default {
      background: color-mix(in srgb, var(--color-text) 8%, var(--color-surface));
      color: var(--color-text-muted);

      &.theme-palette-swatch--active {
        color: var(--color-text);
      }
    }

    &--custom {
      background:
        var(--swatch, conic-gradient(from 0deg, #e35454, #e5a039, #34c77b, #2ec4b6, #4f8cff, #9b6dff, #e85d99, #e35454));
      overflow: hidden;
    }

    &--active {
      border-color: color-mix(in srgb, var(--color-text) 85%, #fff);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-text) 24%, transparent);
    }
  }

  .theme-palette-swatch__reset {
    width: 17px;
    height: 17px;
    pointer-events: none;
  }

  .theme-palette-swatch__check,
  .theme-palette-swatch__plus {
    width: 15px;
    height: 15px;
    pointer-events: none;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.45));
  }

  .theme-palette-card__hint {
    margin: 0;
    font-size: 0.76rem;
    line-height: 1.4;
    color: var(--color-text-muted);
  }

  .custom-bg-card {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.85rem 0.95rem;
    border-radius: 14px;
    background: var(--uiv2-surface-subtle, color-mix(in srgb, var(--color-text) 4%, transparent));
    border: 0;
  }

  .custom-bg-card__file-input {
    display: none;
  }

  .custom-bg-card__dropzone {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    width: 100%;
    min-height: 84px;
    padding: 0.9rem 1rem;
    border: 1px dashed color-mix(in srgb, var(--color-text) 18%, transparent);
    border-radius: 11px;
    background: color-mix(in srgb, var(--color-text) 3%, transparent);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
    transition: background 0.16s ease, border-color 0.16s ease;

    &:hover:not(:disabled) {
      background: color-mix(in srgb, var(--color-text) 6%, transparent);
      border-color: color-mix(in srgb, var(--color-accent) 55%, transparent);
    }
  }

  .custom-bg-card__dropzone-title {
    font-size: 0.86rem;
    font-weight: 600;
  }

  .custom-bg-card__dropzone-sub {
    font-size: 0.74rem;
    color: var(--color-text-muted);
    text-align: center;
  }

  .custom-bg-card__preview-row {
    display: flex;
    align-items: stretch;
    gap: 0.5rem;
    width: 100%;
  }

  .custom-bg-card__preview-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 112px;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--color-text) 10%, transparent);
    background: var(--color-bg);
  }

  .custom-bg-vslider {
    --vslider-thumb: 13px;
    position: relative;
    flex: 0 0 28px;
    width: 28px;
    height: 112px;
    border-radius: 9px;
    overflow: hidden;
    background: var(--uiv2-chrome-bg, color-mix(in srgb, var(--color-text) 8%, var(--color-surface)));
    border: 1px solid color-mix(in srgb, var(--color-text) 10%, transparent);
    cursor: ns-resize;
    touch-action: none;
    user-select: none;
    outline: none;
    box-sizing: border-box;

    &:focus-visible {
      outline: 2px solid var(--color-accent);
      outline-offset: -2px;
    }

    &--disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .custom-bg-vslider__fill {
    position: absolute;
    inset: 0 0 auto 0;
    height: calc(var(--vslider-thumb) / 2 + (100% - var(--vslider-thumb)) * var(--vslider-fill, 0.25));
    background: color-mix(in srgb, var(--color-accent) 35%, transparent);
    pointer-events: none;
  }

  .custom-bg-vslider__default {
    position: absolute;
    left: 50%;
    top: calc(var(--vslider-thumb) / 2 + (100% - var(--vslider-thumb)) * var(--vslider-default, 0.25));
    width: 10px;
    height: 2px;
    border-radius: 2px;
    background: var(--uiv2-fg-muted, var(--color-text-muted));
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .custom-bg-vslider__thumb {
    position: absolute;
    left: 3px;
    right: 3px;
    top: calc((100% - var(--vslider-thumb) - 6px) * var(--vslider-fill, 0.25) + 3px);
    height: var(--vslider-thumb);
    border-radius: 5px;
    background: var(--color-accent);
    pointer-events: none;
  }

  .custom-bg-card__preview {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .custom-bg-card__preview-actions {
    position: absolute;
    right: 0.5rem;
    bottom: 0.5rem;
    display: flex;
    gap: 0.35rem;
  }

  .custom-bg-card__btn {
    padding: 0.34rem 0.7rem;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 8px;
    background: rgba(16, 16, 20, 0.72);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: #fff;
    font: inherit;
    font-size: 0.76rem;
    font-weight: 550;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;

    &:hover:not(:disabled) {
      background: rgba(28, 28, 36, 0.86);
      border-color: rgba(255, 255, 255, 0.28);
    }

    &--danger:hover:not(:disabled) {
      background: color-mix(in srgb, var(--color-accent) 82%, #000);
      border-color: color-mix(in srgb, var(--color-accent) 92%, #fff);
    }
  }

  .custom-bg-card__controls {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .custom-bg-palette {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.25rem 0.2rem 0.35rem;
  }

  .custom-bg-palette__label {
    font-size: 0.78rem;
    font-weight: 500;
    color: var(--color-text-muted);
  }
</style>
