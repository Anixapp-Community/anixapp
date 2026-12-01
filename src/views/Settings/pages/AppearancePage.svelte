<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { navigate } from '../../../stores/navigation';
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
    type BookmarksTabId,
    type CardLayout,
  } from '../../../prefs';
  import { applyUserPaletteColor } from '../../../utils/poster-theme-sync';
  import UiV2Select, { type UiV2SelectOption } from '../../../components/uikit-v2/UiV2Select.svelte';
  import UiV2SettingsToggle from '../../../components/uikit-v2/UiV2SettingsToggle.svelte';
  import UiV2ZoomScaleSlider from '../../../components/uikit-v2/UiV2ZoomScaleSlider.svelte';
  import UiV2ColorPicker from '../../../components/uikit-v2/UiV2ColorPicker.svelte';
  import { DEFAULT_ZOOM, normalizeZoom, type ZoomLevel } from '../../../utils/zoom';
  import { isMac } from '../../../utils/platform';
  import { isMobileMode, MOBILE_UI_SCALES, getMobileUiScale, setMobileUiScale } from '../../../platform/mobile';

  const modKey = isMac ? '⌘' : 'Ctrl';
  /** Телефон: масштаб и палитра окна ПК. */
  const touchOnly = isMobileMode();
  let mobileScale = $state(touchOnly ? getMobileUiScale() : 1);

  let cardLayout = $state<CardLayout>(getCardLayout());
  let bookmarksTab = $state<BookmarksTabId>(getDefaultBookmarksTab());
  let releaseAdaptiveTheme = $state(getReleaseAdaptiveTheme());
  let paletteColor = $state(getThemePaletteColor());
  let pickerOpen = $state(false);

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
  let uiZoom = $state<ZoomLevel>(DEFAULT_ZOOM);
  let zoomLoaded = $state(false);

  function selectTheme(themeId: string) {
    applyThemeById(themeId);
    activeThemeId = themeId;
  }

  function selectPalette(hex: string, immediate = false) {
    paletteColor = applyUserPaletteColor(hex, immediate);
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
    void window.electron?.getSettings?.().then((settings) => {
      uiZoom = normalizeZoom(settings?.uiZoom ?? DEFAULT_ZOOM);
      zoomLoaded = true;
    });
    window.addEventListener('anix:uiZoomChanged', onUiZoomChanged);
    window.addEventListener('anix:themePaletteChanged', onPaletteChanged);
  });

  onDestroy(() => {
    window.removeEventListener('anix:uiZoomChanged', onUiZoomChanged);
    window.removeEventListener('anix:themePaletteChanged', onPaletteChanged);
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
      {#if !touchOnly}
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

  <section class="uiv2-settings__block">
    <UiV2Select
      appearance="row"
      label="Списки релизов"
      options={[{ value: 'wide', label: 'Списком' }, { value: 'mini', label: 'Карточками' }]}
      value={cardLayout}
      onChange={(value) => selectLayout(value as CardLayout)}
    />
  </section>

  <section class="uiv2-settings__block">
    <h3 class="uiv2-settings__title">Закладки</h3>
    <UiV2Select
      appearance="row"
      label="Вкладка по умолчанию"
      description="Какой список открывать первым в разделе «Закладки»"
      options={BOOKMARKS_OPTIONS}
      value={bookmarksTab}
      onChange={(v) => { bookmarksTab = setDefaultBookmarksTab(v); }}
    />
  </section>

  {#if touchOnly}
    <section class="uiv2-settings__block">
      <UiV2Select
        appearance="row"
        label="Масштаб интерфейса"
        description="По умолчанию — 100%."
        options={MOBILE_UI_SCALES.map(({ value, label }) => ({ value: String(value), label }))}
        value={String(mobileScale)}
        onChange={(value) => { mobileScale = setMobileUiScale(Number(value)); }}
      />
    </section>
  {:else}
    <section class="uiv2-settings__block">
      {#if zoomLoaded}
        <UiV2ZoomScaleSlider value={uiZoom} onChange={saveZoom} />
        <p class="uiv2-settings__hint">Также можно нажать {modKey} + / {modKey} −.</p>
      {:else}
        <h3 class="uiv2-settings__title">Масштаб интерфейса</h3>
        <p class="uiv2-settings__status">Загрузка…</p>
      {/if}
    </section>
  {/if}
</div>

<style lang="scss">
  .theme-palette-card {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.85rem 0.95rem;
    border-radius: 14px;
    background: var(--uiv2-surface-subtle, color-mix(in srgb, var(--color-text) 4%, transparent));
    border: 1px solid var(--uiv2-border-subtle, color-mix(in srgb, var(--color-text) 8%, transparent));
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
</style>
