<script lang="ts">
  import { uiDuration } from '../../../utils/ui-motion';
  import AppearanceControls from '../AppearanceControls.svelte';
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
  import UiSelect, { type UiSelectOption } from '../../../components/uikit-v3/UiSelect.svelte';
  import UiSettingsToggle from '../../../components/uikit-v3/UiSettingsToggle.svelte';
  import UiSettingsSlider from '../../../components/uikit-v3/UiSettingsSlider.svelte';
  import UiAngleDial from '../../../components/uikit-v3/UiAngleDial.svelte';
  import ZoomScaleSlider from '../../../components/settings/ZoomScaleSlider.svelte';
  import UiColorPicker from '../../../components/uikit-v3/UiColorPicker.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../../../components/uikit-v3/UiPopupMenu.svelte';
  import { iconMoreVertical, iconPalette, iconDownload, iconShare, iconTrash2, iconCheck, iconStar, iconRefreshCw } from '../../../components/uikit-v3/icons';
  import { DEFAULT_ZOOM, normalizeZoom, type ZoomLevel } from '../../../utils/zoom';
  import {
    uploadUserBackground,
    removeUserBackground,
    scheduleUserSyncPush,
    listUserThemePresets,
    saveUserThemePreset,
    updateUserThemePreset,
    applyUserThemeUpdate,
    deleteUserThemePreset,
    setPrimaryUserThemePreset,
    shareUserThemePreset,
    importUserThemePreset,
    collectCurrentPresetPayload,
    applyAppearancePreset,
    MAX_THEME_PRESETS,
    type ThemePresetPayload,
    type UserThemePreset,
  } from '../../../services/user-sync';
  import { resolveAnixbackUploadUrl } from '../../../services/anixback-endpoint';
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

  const CUSTOM_BG_LAYOUT_OPTIONS: UiSelectOption[] = [
    { value: 'full', label: 'На всё окно' },
    { value: 'top-fixed', label: 'Сверху (фиксированный)' },
    { value: 'top-scroll', label: 'Сверху (при прокрутке)' },
  ];
  let customBgExtractedColor = $state(getCustomBgExtractedColor());
  let customBgPaletteColors = $state<string[]>(getCustomBgPaletteColors());
  let wallpaperPreviewUrl = $state<string | null>(null);
  let wallpaperBusy = $state(false);
  let wallpaperFileInput = $state<HTMLInputElement | null>(null);
  let savedPresets = $state<UserThemePreset[]>([]);
  let presetsLoading = $state(false);
  let presetBusy = $state(false);
  let presetNameInput = $state('');
  let importCodeInput = $state('');
  let presetStatus = $state<string | null>(null);
  let presetStatusTimer: ReturnType<typeof setTimeout> | null = null;
  let themeMenuOpen = $state(false);
  let themeMenuX = $state(0);
  let themeMenuY = $state(0);
  let tileMenuOpen = $state(false);
  let tileMenuX = $state(0);
  let tileMenuY = $state(0);
  let tileMenuItem = $state<UserThemePreset | null>(null);
  let themeModal = $state<'create' | 'save' | 'import' | null>(null);
  let selectedPresetId = $state<string | null>(null);
  let dismissedRemoteUpdates = $state<Record<string, number>>({});

  function presetSignature(p: Partial<ThemePresetPayload> | undefined | null): string {
    if (!p) return '';
    return JSON.stringify([
      p.themeId || 'auto',
      (p.paletteColor || '').toLowerCase(),
      Boolean(p.releaseAdaptiveTheme),
      Boolean(p.transparentSidebar),
      Boolean(p.customBgEnabled),
      p.customBgUrl || '',
      Math.round((p.customBgOpacity ?? 0.28) * 100),
      Math.round((p.customBgOpacityEnd ?? 0) * 100),
      Math.round(p.customBgBlur ?? 8),
      p.customBgLayout || 'full',
      Boolean(p.customBgGradient),
      Math.round(p.customBgGradientAngle ?? 180),
      Math.round(p.customBgPosY ?? 25),
      Math.round(p.pageMaxWidthPx ?? 1100),
    ]);
  }

  const editableActivePreset = $derived.by((): UserThemePreset | null => {
    if (selectedPresetId) {
      const found = savedPresets.find((p) => p.id === selectedPresetId);
      if (found) return found;
    }
    return savedPresets.find((p) => p.is_primary) ?? savedPresets[0] ?? null;
  });

  function resolvedThemeId() {
    const id = getActiveThemeId();
    return BUILT_IN_THEMES.some((t) => t.id === id) ? id : 'auto';
  }

  let activeThemeId = $state(resolvedThemeId());
  const currentAppearanceSig = $derived(
    JSON.stringify([
      activeThemeId || 'auto',
      (paletteColor || '').toLowerCase(),
      Boolean(releaseAdaptiveTheme),
      Boolean(transparentSidebar),
      Boolean(customBgEnabled),
      editableActivePreset?.preset?.customBgUrl ? (editableActivePreset.preset.customBgUrl) : '',
      Math.round((customBgOpacity ?? 0.28) * 100),
      Math.round((customBgOpacityEnd ?? 0) * 100),
      Math.round(customBgBlur ?? 8),
      customBgLayout || 'full',
      Boolean(customBgGradient),
      Math.round(customBgGradientAngle ?? 180),
      Math.round(customBgPosY ?? 25),
      Math.round(pageMaxWidthPx ?? 1100),
    ]),
  );

  const isDefaultAppearance = $derived(
    !paletteColor && !transparentSidebar && !customBgEnabled,
  );

  async function handleApplyDefaultTheme() {
    selectedPresetId = null;
    await applyAppearancePreset({
      themeId: 'dark',
      paletteColor: '',
      releaseAdaptiveTheme: true,
      transparentSidebar: false,
      customBgEnabled: false,
      customBgUrl: null,
      customBgOpacity: 0.28,
      customBgOpacityEnd: 0,
      customBgBlur: 8,
      customBgLayout: 'full',
      customBgGradient: true,
      customBgGradientAngle: 180,
      customBgPosY: 25,
      customBgPaletteColors: [],
      pageMaxWidthPx: DEFAULT_PAGE_MAX_WIDTH_PX,
    });
    activeThemeId = resolvedThemeId();
    paletteColor = getThemePaletteColor();
    releaseAdaptiveTheme = getReleaseAdaptiveTheme();
    transparentSidebar = getTransparentSidebar();
    customBgEnabled = getCustomBgEnabled();
    customBgOpacity = getCustomBgOpacity();
    customBgOpacityEnd = getCustomBgOpacityEnd();
    customBgBlur = getCustomBgBlur();
    customBgLayout = getCustomBgLayout();
    customBgGradient = getCustomBgGradient();
    customBgGradientAngle = getCustomBgGradientAngle();
    customBgPosY = getCustomBgPosY();
    customBgPaletteColors = getCustomBgPaletteColors();
    pageMaxWidthPx = getPageMaxWidthPx();
    await refreshWallpaperPreview();
    scheduleUserSyncPush({ appearance: true });
    showPresetStatus('Применено оформление по умолчанию');
  }

  const hasLocalThemeChanges = $derived.by(() => {
    const target = editableActivePreset;
    if (!target || presetsLoading || !selectedPresetId) return false;
    return currentAppearanceSig !== presetSignature(target.preset);
  });

  const remoteUpdatePresets = $derived(
    savedPresets.filter(
      (p) => p.has_update && p.latest_version && dismissedRemoteUpdates[p.id] !== p.latest_version,
    ),
  );

  async function handleUpdatePreset(item: UserThemePreset) {
    presetBusy = true;
    try {
      const res = await updateUserThemePreset(item.id, {
        name: item.name,
        preset: collectCurrentPresetPayload(),
      });
      if (res.ok && res.item) {
        savedPresets = savedPresets.map((p) => (p.id === res.item!.id ? { ...p, ...res.item! } : p));
        selectedPresetId = res.item.id;
        showPresetStatus(`Тема «${res.item.name}» обновлена (v${res.item.version ?? 1})`);
      } else {
        showPresetStatus('Не удалось обновить тему');
      }
    } finally {
      presetBusy = false;
    }
  }

  async function handleApplyRemoteUpdate(item: UserThemePreset) {
    presetBusy = true;
    try {
      const res = await applyUserThemeUpdate(item.id);
      if (res.ok && res.item) {
        savedPresets = savedPresets.map((p) =>
          p.id === res.item!.id
            ? { ...res.item!, has_update: false, latest_version: res.item!.source_version }
            : p,
        );
        await handleApplyPreset(res.item);
        showPresetStatus(`Тема «${res.item.name}» обновлена до новой версии`);
      } else {
        showPresetStatus('Не удалось применить обновление темы');
      }
    } finally {
      presetBusy = false;
    }
  }

  function dismissRemoteUpdate(item: UserThemePreset) {
    if (!item.latest_version) return;
    dismissedRemoteUpdates = { ...dismissedRemoteUpdates, [item.id]: item.latest_version };
  }

  const themeHeaderMenuItems = $derived<UiPopupMenuItem[]>([
    {
      id: 'create',
      label: 'Создать тему',
      icon: iconPalette(15),
      disabled: savedPresets.length >= MAX_THEME_PRESETS,
    },
    {
      id: 'import',
      label: 'Импортировать тему',
      icon: iconDownload(15),
      disabled: savedPresets.length >= MAX_THEME_PRESETS,
    },
  ]);

  const tileContextMenuItems = $derived.by((): UiPopupMenuItem[] => {
    const item = tileMenuItem;
    const isPrim = !!item?.is_primary;
    const out: UiPopupMenuItem[] = [
      { id: 'apply', label: 'Применить', icon: iconCheck(15) },
    ];
    if (item && hasLocalThemeChanges && editableActivePreset?.id === item.id) {
      out.push({ id: 'update', label: 'Обновить текущими параметрами', icon: iconRefreshCw(15) });
    }
    if (item?.has_update) {
      out.push({ id: 'pull-update', label: `Обновить до v${item.latest_version ?? ''}`, icon: iconRefreshCw(15) });
    }
    out.push(
      { id: 'primary', label: isPrim ? 'Основная (активна)' : 'Сделать основной для всех устройств', icon: iconStar(15, isPrim), disabled: isPrim },
      { id: 'share', label: 'Поделиться ссылкой', icon: iconShare(15) },
      { id: 'delete', label: 'Удалить', icon: iconTrash2(15), danger: true, dividerBefore: true },
    );
    return out;
  });

  function openThemeHeaderMenu(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    themeMenuX = r.right;
    themeMenuY = r.bottom + 6;
    themeMenuOpen = true;
  }

  function onThemeHeaderMenuSelect(id: string) {
    themeMenuOpen = false;
    if (id === 'create') {
      themeModal = 'create';
    } else if (id === 'import') {
      importCodeInput = '';
      themeModal = 'import';
    }
  }

  function openTileMenu(e: MouseEvent, item: UserThemePreset) {
    e.preventDefault();
    e.stopPropagation();
    tileMenuItem = item;
    if (e.type === 'contextmenu') {
      tileMenuX = e.clientX;
      tileMenuY = e.clientY;
    } else {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      tileMenuX = r.right;
      tileMenuY = r.bottom + 4;
    }
    tileMenuOpen = true;
  }

  async function handleSetPrimaryPreset(item: UserThemePreset) {
    presetBusy = true;
    try {
      const updated = await setPrimaryUserThemePreset(item.id);
      if (updated) {
        savedPresets = savedPresets.map((p) => ({
          ...p,
          is_primary: p.id === updated.id,
        }));
        await handleApplyPreset(updated);
        showPresetStatus(`«${updated.name}» теперь основная на всех устройствах`);
      } else {
        showPresetStatus('Не удалось назначить основной темой');
      }
    } finally {
      presetBusy = false;
    }
  }

  function onTileMenuSelect(id: string) {
    const item = tileMenuItem;
    tileMenuOpen = false;
    if (!item) return;
    if (id === 'apply') void handleApplyPreset(item);
    else if (id === 'update') void handleUpdatePreset(item);
    else if (id === 'pull-update') void handleApplyRemoteUpdate(item);
    else if (id === 'primary') void handleSetPrimaryPreset(item);
    else if (id === 'share') void handleSharePreset(item);
    else if (id === 'delete') void handleDeletePreset(item);
  }

  function openSaveThemeModal() {
    presetNameInput = `Тема ${savedPresets.length + 1}`;
    themeModal = 'save';
  }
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
  const BOOKMARKS_OPTIONS: UiSelectOption[] = [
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

  function showPresetStatus(text: string) {
    presetStatus = text;
    if (presetStatusTimer) clearTimeout(presetStatusTimer);
    presetStatusTimer = setTimeout(() => { presetStatus = null; presetStatusTimer = null; }, 2600);
  }

  async function refreshUserPresets() {
    presetsLoading = true;
    try {
      const res = await listUserThemePresets();
      savedPresets = res?.items ?? [];
      if (!selectedPresetId && savedPresets.length > 0) {
        selectedPresetId = (savedPresets.find((p) => p.is_primary) ?? savedPresets[0])?.id ?? null;
      }
    } finally {
      presetsLoading = false;
    }
  }

  async function handleSavePreset() {
    if (savedPresets.length >= MAX_THEME_PRESETS) {
      showPresetStatus(`Можно сохранить не более ${MAX_THEME_PRESETS} тем`);
      return;
    }
    presetBusy = true;
    try {
      const name = presetNameInput.trim() || `Тема ${savedPresets.length + 1}`;
      const res = await saveUserThemePreset(name, collectCurrentPresetPayload());
      if (res.ok && res.item) {
        savedPresets = [...savedPresets, res.item];
        presetNameInput = '';
        themeModal = null;
        showPresetStatus(`Сохранено: ${res.item.name}`);
      } else if (res.error === 'limit_reached') {
        showPresetStatus(`Лимит ${MAX_THEME_PRESETS} темы`);
      } else {
        showPresetStatus('Войдите в аккаунт для сохранения тем');
      }
    } finally {
      presetBusy = false;
    }
  }

  async function handleApplyPreset(item: UserThemePreset) {
    selectedPresetId = item.id;
    await applyAppearancePreset(item.preset);
    activeThemeId = resolvedThemeId();
    paletteColor = getThemePaletteColor();
    transparentSidebar = getTransparentSidebar();
    customBgEnabled = getCustomBgEnabled();
    customBgOpacity = getCustomBgOpacity();
    customBgOpacityEnd = getCustomBgOpacityEnd();
    customBgBlur = getCustomBgBlur();
    customBgLayout = getCustomBgLayout();
    customBgGradient = getCustomBgGradient();
    customBgGradientAngle = getCustomBgGradientAngle();
    customBgPosY = getCustomBgPosY();
    customBgPaletteColors = getCustomBgPaletteColors();
    pageMaxWidthPx = getPageMaxWidthPx();
    await refreshWallpaperPreview();
    scheduleUserSyncPush({ appearance: true });
    showPresetStatus(`Применена: ${item.name}`);
  }

  async function handleSharePreset(item: UserThemePreset) {
    const res = await shareUserThemePreset(item.id);
    if (!res) {
      showPresetStatus('Не удалось создать ссылку');
      return;
    }
    try {
      await navigator.clipboard.writeText(res.shareUrl);
      showPresetStatus(`Ссылка скопирована: ${res.shareCode}`);
    } catch {
      showPresetStatus(`Код темы: ${res.shareCode}`);
    }
  }

  async function handleDeletePreset(item: UserThemePreset) {
    presetBusy = true;
    try {
      const ok = await deleteUserThemePreset(item.id);
      if (ok) {
        savedPresets = savedPresets.filter((p) => p.id !== item.id);
        showPresetStatus('Тема удалена');
      } else {
        showPresetStatus('Не удалось удалить тему');
      }
    } finally {
      presetBusy = false;
    }
  }

  async function handleImportPreset() {
    const raw = importCodeInput.trim();
    if (!raw) return;
    presetBusy = true;
    try {
      const res = await importUserThemePreset(raw);
      if (res.ok && res.item) {
        savedPresets = [...savedPresets, res.item];
        importCodeInput = '';
        themeModal = null;
        showPresetStatus(`Импортирована: ${res.item.name}`);
      } else if (res.error === 'limit_reached') {
        showPresetStatus(`Лимит ${MAX_THEME_PRESETS} темы — удалите одну`);
      } else if (res.error === 'not_found') {
        showPresetStatus('Тема по этому коду не найдена');
      } else {
        showPresetStatus('Не удалось импортировать тему');
      }
    } finally {
      presetBusy = false;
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
      void uploadUserBackground(file).then((url) => {
        if (url) showPresetStatus('Фон синхронизирован с аккаунтом');
      });
      scheduleUserSyncPush({ appearance: true });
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
      void removeUserBackground();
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
    if (!touchOnly) {
      void refreshWallpaperPreview();
    }
    void refreshUserPresets();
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

<div class="ui-settings ui-settings--appearance">
  <section class="ui-settings__block">
    <h3 class="ui-settings__title">Материал и движение</h3>
    <div class="ui-settings__group ui-settings__group--pad">
      <AppearanceControls />
    </div>
  </section>
  <section class="ui-settings__block">
    <div class="tg-themes-head">
      <div class="tg-themes-head__left">
        <h3 class="ui-settings__title">Пользовательские темы</h3>
        <span class="tg-themes-count">{savedPresets.length}/{MAX_THEME_PRESETS}</span>
      </div>
      <button
        type="button"
        class="tg-themes-more"
        aria-label="Действия с темами"
        onclick={openThemeHeaderMenu}
      >
        {@html iconMoreVertical(16)}
      </button>
    </div>

    <div class="ui-settings__group ui-settings__group--pad tg-themes-card" class:tg-themes-card--empty={!presetsLoading && savedPresets.length === 0}>
      {#if presetStatus}
        <div class="user-presets-status" role="status">{presetStatus}</div>
      {/if}

      {#each remoteUpdatePresets as upd (upd.id)}
        <div class="tg-theme-prompt tg-theme-prompt--remote" role="status">
          <span class="tg-theme-prompt__text">
            Доступна новая версия темы «{upd.name}» (v{upd.latest_version})
          </span>
          <div class="tg-theme-prompt__actions">
            <button
              type="button"
              class="tg-modal__btn tg-modal__btn--primary tg-theme-prompt__btn"
              disabled={presetBusy}
              onclick={() => void handleApplyRemoteUpdate(upd)}
            >
              Обновить
            </button>
            <button
              type="button"
              class="tg-modal__btn tg-theme-prompt__btn"
              onclick={() => dismissRemoteUpdate(upd)}
            >
              Позже
            </button>
          </div>
        </div>
      {/each}

      {#if hasLocalThemeChanges && editableActivePreset}
        <div class="tg-theme-prompt" role="status">
          <span class="tg-theme-prompt__text">
            Параметры изменены — обновить тему «{editableActivePreset.name}»?
          </span>
          <div class="tg-theme-prompt__actions">
            <button
              type="button"
              class="tg-modal__btn tg-modal__btn--primary tg-theme-prompt__btn"
              disabled={presetBusy}
              onclick={() => void handleUpdatePreset(editableActivePreset!)}
            >
              {presetBusy ? 'Сохранение…' : 'Обновить тему'}
            </button>
            <button
              type="button"
              class="tg-modal__btn tg-theme-prompt__btn"
              disabled={presetBusy}
              onclick={() => void handleApplyPreset(editableActivePreset!)}
            >
              Сбросить
            </button>
          </div>
        </div>
      {/if}

      {#if !presetsLoading && savedPresets.length === 0}
        <div class="tg-themes-empty">
          <p class="tg-themes-empty__text">
            Сохраните текущее оформление (цвет, тему и фон), чтобы оно работало на ПК, вебе, мобилке и ТВ.
          </p>
          <div class="tg-themes-empty__actions">
            <button
              type="button"
              class="tg-modal__btn tg-modal__btn--primary"
              onclick={() => { themeModal = 'create'; }}
            >
              Создать тему
            </button>
            <button
              type="button"
              class="tg-modal__btn"
              onclick={() => { importCodeInput = ''; themeModal = 'import'; }}
            >
              Импорт по коду
            </button>
          </div>
        </div>
      {:else}
        <div class="tg-themes-strip">
          {#if presetsLoading}
            <div class="tg-theme-item tg-theme-item--skeleton" aria-hidden="true">
              <div class="tg-theme-thumb"></div>
              <span class="tg-theme-name"></span>
            </div>
            <div class="tg-theme-item tg-theme-item--skeleton" aria-hidden="true">
              <div class="tg-theme-thumb"></div>
              <span class="tg-theme-name"></span>
            </div>
          {:else}
            <div class="tg-theme-item" class:tg-theme-item--active={isDefaultAppearance}>
              <button
                type="button"
                class="tg-theme-thumb"
                style="--tg-accent: #e35454;"
                onclick={() => { void handleApplyDefaultTheme(); }}
                aria-label="По умолчанию"
              >
                <span class="tg-theme-bubbles" aria-hidden="true">
                  <i class="tg-theme-bubble tg-theme-bubble--in"></i>
                  <i class="tg-theme-bubble tg-theme-bubble--out"></i>
                </span>
                <span class="tg-theme-radio" class:tg-theme-radio--on={isDefaultAppearance} aria-hidden="true">
                  {#if isDefaultAppearance}<i></i>{/if}
                </span>
              </button>
              <span class="tg-theme-name">По умолчанию</span>
            </div>

            {#each savedPresets as item (item.id)}
              {@const bgImg = item.preset.customBgUrl ? resolveAnixbackUploadUrl(item.preset.customBgUrl) : ''}
              {@const swatch = item.preset.paletteColor || '#e35454'}
              {@const isLight = item.preset.themeId === 'light'}
              {@const isCurrent = item.preset.themeId === activeThemeId && (item.preset.paletteColor || '') === (paletteColor || '')}
              <div class="tg-theme-item" class:tg-theme-item--active={isCurrent}>
                <button
                  type="button"
                  class="tg-theme-thumb"
                  class:tg-theme-thumb--light={isLight}
                  style={`--tg-accent: ${swatch};`}
                  onclick={() => { void handleApplyPreset(item); }}
                  oncontextmenu={(e) => openTileMenu(e, item)}
                  aria-label={item.name}
                >
                  {#if bgImg}
                    <img src={bgImg} alt="" class="tg-theme-thumb__bg" loading="lazy" />
                    <span class="tg-theme-thumb__scrim" aria-hidden="true"></span>
                  {/if}
                  {#if item.is_primary}
                    <span class="tg-theme-primary-badge" aria-label="Основная">
                      {@html iconStar(10, true)}
                    </span>
                  {/if}
                  {#if item.has_update}
                    <span class="tg-theme-update-dot" aria-label={`Доступна версия v${item.latest_version ?? ''}`}></span>
                  {/if}
                  <span class="tg-theme-bubbles" aria-hidden="true">
                    <i class="tg-theme-bubble tg-theme-bubble--in"></i>
                    <i class="tg-theme-bubble tg-theme-bubble--out"></i>
                  </span>
                  <span class="tg-theme-radio" class:tg-theme-radio--on={isCurrent} aria-hidden="true">
                    {#if isCurrent}<i></i>{/if}
                  </span>
                </button>
                <button
                  type="button"
                  class="tg-theme-tile-menu"
                  aria-label="Меню темы"
                  onclick={(e) => openTileMenu(e, item)}
                >
                  {@html iconMoreVertical(12)}
                </button>
                <span class="tg-theme-name">{item.name}</span>
              </div>
            {/each}

            {#if savedPresets.length < MAX_THEME_PRESETS}
              <button
                type="button"
                class="tg-theme-item tg-theme-item--add"
                style={`--tg-accent: ${paletteColor || 'var(--color-accent)'};`}
                onclick={() => { themeModal = 'create'; }}
              >
                <span class="tg-theme-thumb tg-theme-thumb--add">
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 6v12M6 12h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                  </svg>
                </span>
                <span class="tg-theme-name">Создать</span>
              </button>
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  </section>

  <!-- Тема — то, что меняют чаще всего, поэтому сразу после пользовательских -->
  <section class="ui-settings__block">
    <div class="ui-settings__group">
      <UiSelect
        appearance="row"
        label="Тема оформления"
        options={BUILT_IN_THEMES.map(({ id, name }) => ({ value: id, label: name }))}
        value={activeThemeId}
        onChange={selectTheme}
      />
      {#if !touchOnly && !isAmoledTheme}
        <UiSettingsToggle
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
    <section class="ui-settings__block">
      <h3 class="ui-settings__title">Палитра темы</h3>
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
          <div transition:slide={{ duration: uiDuration(220), easing: cubicOut }}>
            <UiColorPicker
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
    <section class="ui-settings__block">
      <h3 class="ui-settings__title">Фон и боковая панель</h3>
      <div class="ui-settings__group">
        <UiSettingsToggle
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

          <div class="custom-bg-card__controls" transition:slide={{ duration: uiDuration(220), easing: cubicOut }}>
            <UiSettingsToggle
              label="Показывать фоновую картинку"
              checked={customBgEnabled}
              onChange={(checked) => {
                customBgEnabled = setCustomBgEnabled(checked);
              }}
            />

            {#if !isAmoledTheme && customBgPaletteColors.length > 0}
              <div class="custom-bg-palette" transition:slide={{ duration: uiDuration(200), easing: cubicOut }}>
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

            <UiSelect
              appearance="row"
              label="Расположение фона"
              options={CUSTOM_BG_LAYOUT_OPTIONS}
              value={customBgLayout}
              disabled={!customBgEnabled}
              onChange={(v) => {
                customBgLayout = setCustomBgLayout(v as CustomBgLayout);
              }}
            />

            <UiSettingsToggle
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
                transition:slide={{ duration: uiDuration(200), easing: cubicOut }}
              >
                <UiAngleDial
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
              <UiSettingsSlider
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
                transition:slide={{ duration: uiDuration(200), easing: cubicOut }}
              >
                <UiSettingsSlider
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
              <UiSettingsSlider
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

  <section class="ui-settings__block">
    <div class="ui-settings__group">
      <UiSelect
        appearance="row"
        label="Списки релизов"
        options={[{ value: 'wide', label: 'Списком' }, { value: 'mini', label: 'Карточками' }]}
        value={cardLayout}
        onChange={(value) => selectLayout(value as CardLayout)}
      />
    </div>
  </section>

  <section class="ui-settings__block">
    <h3 class="ui-settings__title">Закладки</h3>
    <div class="ui-settings__group">
      <UiSelect
        appearance="row"
        label="Вкладка по умолчанию"
        description="Какой список открывать первым в разделе «Закладки»"
        options={BOOKMARKS_OPTIONS}
        value={bookmarksTab}
        onChange={(v) => { bookmarksTab = setDefaultBookmarksTab(v); }}
      />
    </div>
  </section>

  <section class="ui-settings__block">
    <h3 class="ui-settings__title">Интерфейс</h3>
    <div class="ui-settings__group">
      <div
        class="bg-preview-item"
        class:bg-preview-item--active={activePreviewControl === 'pageWidth'}
        class:bg-preview-item--elevated={elevatedPreviewControl === 'pageWidth'}
      >
        <UiSettingsSlider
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
          <ZoomScaleSlider
            value={uiZoom}
            onChange={(next) => { uiZoom = next; }}
            onCommit={saveZoom}
          />
        {:else}
          <div class="ui-settings__row">
            <div class="ui-settings__row-info">
              <p class="ui-settings__row-title">Масштаб интерфейса</p>
              <p class="ui-settings__row-desc">Загрузка…</p>
            </div>
          </div>
        {/if}
      {/if}
    </div>
    {#if !isTvMode() && zoomLoaded}
      <p class="ui-settings__hint">Также можно нажать {modKey} + / {modKey} − / {modKey} 0.</p>
    {/if}
  </section>
</div>

<UiPopupMenu
  open={themeMenuOpen}
  x={themeMenuX}
  y={themeMenuY}
  align="right"
  items={themeHeaderMenuItems}
  onClose={() => { themeMenuOpen = false; }}
  onSelect={onThemeHeaderMenuSelect}
/>

<UiPopupMenu
  open={tileMenuOpen}
  x={tileMenuX}
  y={tileMenuY}
  align="right"
  items={tileContextMenuItems}
  onClose={() => { tileMenuOpen = false; }}
  onSelect={onTileMenuSelect}
/>

{#if themeModal}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="tg-modal-backdrop" onclick={() => { themeModal = null; }}>
    <div class="tg-modal" role="dialog" tabindex="-1" aria-modal="true" onclick={(e) => e.stopPropagation()}>
      {#if themeModal === 'create'}
        <h4 class="tg-modal__title">Создать тему</h4>
        <p class="tg-modal__text">
          По умолчанию тема будет создана на основе вашей текущей палитры, акцента и фона. Вы также можете импортировать готовую тему по коду или ссылке.
        </p>
        <button
          type="button"
          class="tg-modal__link"
          onclick={() => { importCodeInput = ''; themeModal = 'import'; }}
        >
          Импортировать готовую тему
        </button>
        <div class="tg-modal__actions">
          <button type="button" class="tg-modal__btn" onclick={() => { themeModal = null; }}>Отмена</button>
          <button type="button" class="tg-modal__btn tg-modal__btn--primary" onclick={openSaveThemeModal}>Создать</button>
        </div>
      {:else if themeModal === 'save'}
        <h4 class="tg-modal__title">Сохранить тему</h4>
        <label class="tg-modal__field">
          <span class="tg-modal__label">Название темы</span>
          <input
            type="text"
            class="tg-modal__input"
            placeholder="Например: Ночной изумруд"
            maxlength="48"
            bind:value={presetNameInput}
            onkeydown={(e) => { if (e.key === 'Enter') void handleSavePreset(); }}
          />
        </label>
        <p class="tg-modal__subtext">
          После сохранения вы сможете получить короткую ссылку для отправки друзьям через меню темы. Тема привязывается к аккаунту ({savedPresets.length}/{MAX_THEME_PRESETS}).
        </p>
        <div class="tg-modal__bg-row">
          <div class="tg-modal__bg-thumb" style={`--tg-accent: ${paletteColor || 'var(--color-accent)'};`}>
            {#if wallpaperPreviewUrl && customBgEnabled}
              <img src={wallpaperPreviewUrl} alt="" />
            {/if}
          </div>
          <div class="tg-modal__bg-info">
            <span class="tg-modal__bg-title">Фоновое изображение</span>
            <span class="tg-modal__bg-desc">{wallpaperPreviewUrl && customBgEnabled ? 'Текущий фон будет загружен в тему' : 'Без фоновой картинки'}</span>
            <button type="button" class="tg-modal__link tg-modal__link--sm" onclick={() => wallpaperFileInput?.click()}>
              Выбрать файл
            </button>
          </div>
        </div>
        <div class="tg-modal__actions">
          <button type="button" class="tg-modal__btn" onclick={() => { themeModal = null; }}>Отмена</button>
          <button type="button" class="tg-modal__btn tg-modal__btn--primary" disabled={presetBusy} onclick={() => { void handleSavePreset(); }}>
            {presetBusy ? 'Сохранение…' : 'Сохранить'}
          </button>
        </div>
      {:else if themeModal === 'import'}
        <h4 class="tg-modal__title">Импортировать тему</h4>
        <p class="tg-modal__text">Вставьте код темы или ссылку вида <code>anixapp.com/theme/...</code></p>
        <label class="tg-modal__field">
          <span class="tg-modal__label">Код или ссылка</span>
          <input
            type="text"
            class="tg-modal__input"
            placeholder="Код темы"
            bind:value={importCodeInput}
            onkeydown={(e) => { if (e.key === 'Enter') void handleImportPreset(); }}
          />
        </label>
        <div class="tg-modal__actions">
          <button type="button" class="tg-modal__btn" onclick={() => { themeModal = null; }}>Отмена</button>
          <button type="button" class="tg-modal__btn tg-modal__btn--primary" disabled={presetBusy || !importCodeInput.trim()} onclick={() => { void handleImportPreset(); }}>
            {presetBusy ? 'Импорт…' : 'Импортировать'}
          </button>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style lang="scss">
  .theme-palette-card {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.85rem 0.95rem;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-surface-subtle, color-mix(in srgb, var(--color-text) 4%, transparent));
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
    border: none;
    border-radius: var(--ui-radius-md);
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
      box-shadow: none;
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
    border-radius: var(--ui-radius-lg);
    background: var(--ui-surface-subtle, color-mix(in srgb, var(--color-text) 4%, transparent));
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
    border: none;
    border-radius: var(--ui-radius-md);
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
    border-radius: var(--ui-radius-md);
    overflow: hidden;
    border: none;
    background: var(--color-bg);
  }

  .custom-bg-vslider {
    --vslider-thumb: 13px;
    position: relative;
    flex: 0 0 28px;
    width: 28px;
    height: 112px;
    border-radius: var(--ui-radius-sm);
    overflow: hidden;
    background: var(--ui-chrome-bg, color-mix(in srgb, var(--color-text) 8%, var(--color-surface)));
    border: none;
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
    border-radius: var(--ui-radius-xs);
    background: var(--ui-fg-muted, var(--color-text-muted));
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .custom-bg-vslider__thumb {
    position: absolute;
    left: 3px;
    right: 3px;
    top: calc((100% - var(--vslider-thumb) - 6px) * var(--vslider-fill, 0.25) + 3px);
    height: var(--vslider-thumb);
    border-radius: var(--ui-radius-xs);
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
    border: none;
    border-radius: var(--ui-radius-sm);
    background: rgba(16, 16, 20, 0.72);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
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

  .tg-themes-card {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.85rem 1rem;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-surface-subtle, color-mix(in srgb, var(--color-text) 4%, transparent));

    &--empty {
      gap: 0.5rem;
    }
  }

  .tg-themes-empty {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
  }

  .tg-themes-empty__text {
    margin: 0;
    flex: 1 1 210px;
    font-size: 0.78rem;
    line-height: 1.4;
    color: var(--color-text-muted);
  }

  .tg-themes-empty__actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
  }

  .tg-theme-primary-badge {
    position: absolute;
    top: 5px;
    left: 5px;
    z-index: 2;
    width: 18px;
    height: 18px;
    border-radius: var(--ui-radius-xs);
    background: rgba(0, 0, 0, 0.58);
    color: #facc15;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .tg-themes-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0 0.2rem;
  }

  .tg-themes-head__left {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .tg-themes-count {
    padding: 0.1rem 0.45rem;
    border-radius: var(--ui-radius-xs);
    background: color-mix(in srgb, var(--color-text) 7%, transparent);
    color: var(--color-text-muted);
    font-size: 0.69rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .tg-themes-more {
    width: 1.75rem;
    height: 1.75rem;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;

    &:hover {
      background: color-mix(in srgb, var(--color-text) 10%, transparent);
      color: var(--color-text);
    }
  }

  .tg-themes-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.55rem;
  }

  @media (max-width: 480px) {
    .tg-themes-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .tg-theme-tile-menu {
      opacity: 1;
    }
  }

  .tg-theme-item {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.38rem;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-text-muted);
    font: inherit;

    &:hover .tg-theme-tile-menu {
      opacity: 1;
    }

    &--add {
      cursor: pointer;

      &:hover .tg-theme-thumb--add {
        color: var(--color-text);
        background: color-mix(in srgb, var(--tg-accent) 14%, transparent);
        box-shadow: none;
      }

      &:hover .tg-theme-name {
        color: var(--color-text);
      }
    }

    &--skeleton {
      animation: preset-pulse 1.5s ease-in-out infinite;
    }
  }

  .tg-theme-thumb {
    position: relative;
    width: 100%;
    height: 78px;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-md);
    overflow: hidden;
    cursor: pointer;
    background:
      radial-gradient(ellipse 90% 80% at 80% 10%, color-mix(in srgb, var(--tg-accent) 26%, transparent), transparent 65%),
      #14161a;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    box-shadow: none;
    transition: transform 0.14s ease, box-shadow 0.16s ease, filter 0.16s ease;

    &:hover {
      filter: brightness(1.06);
    }

    &:active {
      transform: scale(0.97);
    }

    &--light {
      background:
        radial-gradient(ellipse 90% 80% at 80% 10%, color-mix(in srgb, var(--tg-accent) 22%, transparent), transparent 65%),
        #eceef2;
    }

    &--add {
      background: color-mix(in srgb, var(--color-text) 4.5%, transparent);
      box-shadow: none;
      color: var(--color-text-muted);
      justify-content: center;

      svg {
        width: 24px;
        height: 24px;
      }
    }
  }

  .tg-theme-item--active .tg-theme-thumb {
    box-shadow: none;
  }

  .tg-theme-thumb__bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.85;
  }

  .tg-theme-thumb__scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.08) 0%, rgba(0, 0, 0, 0.5) 100%);
    pointer-events: none;
  }

  .tg-theme-bubbles {
    position: relative;
    z-index: 1;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 9px 8px 0;
    box-sizing: border-box;
  }

  .tg-theme-bubble {
    display: block;
    height: 14px;
    border-radius: var(--ui-radius-xs);
    background: rgba(255, 255, 255, 0.16);
    backdrop-filter: blur(var(--ui-blur));

    &--in {
      width: 60%;
      align-self: flex-start;
    }

    &--out {
      width: 64%;
      align-self: flex-end;
      background: color-mix(in srgb, var(--tg-accent) 42%, rgba(255, 255, 255, 0.12));
    }
  }

  .tg-theme-thumb--light .tg-theme-bubble--in {
    background: rgba(0, 0, 0, 0.1);
  }

  .tg-theme-radio {
    position: relative;
    z-index: 1;
    width: 20px;
    height: 20px;
    margin-bottom: 9px;
    border-radius: var(--ui-radius-sm);
    border: none;
    background: rgba(0, 0, 0, 0.25);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    transition: border-color 0.15s ease, background 0.15s ease;

    &--on {
      border-color: var(--color-accent);
      background: rgba(0, 0, 0, 0.4);

      i {
        width: 10px;
        height: 10px;
        border-radius: var(--ui-radius-sm);
        background: var(--color-accent);
      }
    }
  }

  .tg-theme-tile-menu {
    position: absolute;
    top: 4px;
    right: 4px;
    z-index: 2;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-xs);
    background: rgba(12, 12, 16, 0.65);
    color: rgba(255, 255, 255, 0.9);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.14s ease, background 0.14s ease;

    &:hover {
      background: rgba(12, 12, 16, 0.9);
    }
  }

  .tg-theme-name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.2;
    color: var(--color-text);
    text-align: center;
  }

  .user-presets-status {
    padding: 0.46rem 0.72rem;
    border-radius: var(--ui-radius-md);
    font-size: 0.78rem;
    font-weight: 500;
    background: color-mix(in srgb, var(--color-accent) 16%, transparent);
    color: color-mix(in srgb, var(--color-accent) 72%, var(--color-text));
  }

  .tg-theme-prompt {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    padding: 0.52rem 0.75rem;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--color-accent) 13%, transparent);
    border: none;

    &--remote {
      background: color-mix(in srgb, #3b82f6 14%, transparent);
      border-color: color-mix(in srgb, #3b82f6 32%, transparent);
    }
  }

  .tg-theme-prompt__text {
    font-size: 0.78rem;
    font-weight: 500;
    color: var(--color-text);
  }

  .tg-theme-prompt__actions {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-shrink: 0;
  }

  .tg-theme-prompt__btn {
    height: 1.85rem;
    padding: 0 0.7rem;
    font-size: 0.76rem;
    border-radius: var(--ui-radius-sm);
  }

  .tg-theme-update-dot {
    position: absolute;
    bottom: 6px;
    left: 6px;
    z-index: 2;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #3b82f6;
    box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.65);
  }

  @keyframes preset-pulse {
    0%, 100% { opacity: 0.45; }
    50% { opacity: 0.85; }
  }

  .tg-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1200;
    background: rgba(0, 0, 0, 0.62);
    backdrop-filter: var(--ui-backdrop);
    -webkit-backdrop-filter: var(--ui-backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  }

  .tg-modal {
    width: min(380px, 100%);
    padding: 1.2rem 1.25rem 1.05rem;
    border-radius: var(--ui-radius-xl);
    background: var(--color-surface);
    box-shadow: 0 22px 60px rgba(0, 0, 0, 0.55);
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
  }

  .tg-modal__title {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 650;
    color: var(--color-text);
  }

  .tg-modal__text {
    margin: 0;
    font-size: 0.84rem;
    line-height: 1.45;
    color: var(--color-text-muted);

    code {
      padding: 0.1rem 0.35rem;
      border-radius: var(--ui-radius-xs);
      background: color-mix(in srgb, var(--color-text) 8%, transparent);
      color: var(--color-text);
      font-size: 0.78rem;
    }
  }

  .tg-modal__subtext {
    margin: 0;
    font-size: 0.76rem;
    line-height: 1.42;
    color: var(--color-text-muted);
  }

  .tg-modal__link {
    align-self: flex-start;
    padding: 0;
    border: 0;
    background: transparent;
    color: color-mix(in srgb, var(--color-accent) 82%, #fff);
    font: inherit;
    font-size: 0.84rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &--sm {
      font-size: 0.78rem;
    }
  }

  .tg-modal__field {
    display: flex;
    flex-direction: column;
    gap: 0.38rem;
  }

  .tg-modal__label {
    font-size: 0.76rem;
    font-weight: 600;
    color: color-mix(in srgb, var(--color-accent) 76%, var(--color-text));
  }

  .tg-modal__input {
    height: 2.35rem;
    padding: 0 0.85rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--color-text) 7%, transparent);
    color: var(--color-text);
    font: inherit;
    font-size: 0.84rem;
    outline: none;
    transition: background 0.15s ease, box-shadow 0.15s ease;

    &:focus {
      background: color-mix(in srgb, var(--color-text) 9%, transparent);
      box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--color-accent) 70%, transparent);
    }
  }

  .tg-modal__bg-row {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }

  .tg-modal__bg-thumb {
    width: 60px;
    height: 60px;
    flex-shrink: 0;
    border-radius: var(--ui-radius-md);
    overflow: hidden;
    background:
      radial-gradient(ellipse 90% 80% at 80% 10%, color-mix(in srgb, var(--tg-accent) 28%, transparent), transparent 70%),
      color-mix(in srgb, var(--color-bg) 90%, var(--tg-accent));

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
  }

  .tg-modal__bg-info {
    display: flex;
    flex-direction: column;
    gap: 0.18rem;
    min-width: 0;
  }

  .tg-modal__bg-title {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--color-text);
  }

  .tg-modal__bg-desc {
    font-size: 0.74rem;
    color: var(--color-text-muted);
  }

  .tg-modal__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.25rem;
  }

  .tg-modal__btn {
    height: 2.2rem;
    padding: 0 0.95rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: transparent;
    color: var(--color-text-muted);
    font: inherit;
    font-size: 0.82rem;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;

    &:hover:not(:disabled) {
      background: color-mix(in srgb, var(--color-text) 8%, transparent);
      color: var(--color-text);
    }

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }

    &--primary {
      background: color-mix(in srgb, var(--color-accent) 22%, transparent);
      color: color-mix(in srgb, var(--color-accent) 76%, #fff);

      &:hover:not(:disabled) {
        background: color-mix(in srgb, var(--color-accent) 34%, transparent);
        color: #fff;
      }
    }
  }
</style>
