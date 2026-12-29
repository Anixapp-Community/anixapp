<script lang="ts">
  import { uiScrollBehavior } from '../../platform/tv';
  import { isMobileMode } from '../../platform/mobile';
  import { onMount, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import {
    closeFeedMediaLightbox,
    feedMediaLightbox,
    setFeedMediaLightboxIndex,
    stepFeedMediaLightbox,
  } from '../../utils/feed-media-lightbox';
  import { titlebarMediaDock } from '../../stores/titlebar-media-dock';
  import UiV2ArticleBlocks from './UiV2ArticleBlocks.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './UiV2PopupMenu.svelte';
  import { shellIconSliders } from '../shell-icons';
  import { toCdnProxyUrl, unwrapCdnUrl } from '../../utils/posterUrl';
  import { showToast } from '../../stores/toast';
  import { forceDarkSystemBars } from '../../native/anix-system-bars';
  import {
    iconChevronLeft,
    iconChevronRight,
    iconCopy,
    iconDownload,
    iconSparkles,
    iconX,
  } from '../icons';
  import type { Anime4kSession } from '../../utils/anime4kUpscale';
  import { isGpuAvailable, probeWebGpuAvailable } from '../../utils/webgpu-availability.svelte';
  import {
    ANIME4K_INTENSITIES,
    ANIME4K_TARGET_RES,
    ANIME4K_TYPES,
    anime4kTargetHeight,
    mapAnime4kPreset,
    normalizeAnime4kPreset,
    normalizeAnime4kTargetRes,
    type Anime4kIntensity,
    type Anime4kTargetRes,
    type Anime4kType,
  } from '../../views/Watch/core/anime4k-presets';

  const lightbox = $derived($feedMediaLightbox);
  const item = $derived(lightbox?.items[lightbox.index] ?? null);
  const total = $derived(lightbox?.items.length ?? 0);
  const canNav = $derived(total > 1);
  const canUpscale = $derived(!!item && item.kind !== 'video' && !isMobileMode());
  const gpuOk = $derived(isGpuAvailable());

  let overlayEl = $state<HTMLDivElement | null>(null);
  let stageEl = $state<HTMLElement | null>(null);
  let upscaleCanvasEl = $state<HTMLCanvasElement | null>(null);
  let closing = $state(false);
  let openedKey = $state('');
  let downloadBusy = $state(false);
  let copyBusy = $state(false);

  // Desktop zoom / pan / wheel navigation & auto-hiding filmstrip state
  let desktopPanning = $state(false);
  let desktopPanStart = { x: 0, y: 0, panX: 0, panY: 0 };
  let lastWheelNavAt = 0;
  let filmstripEl = $state<HTMLDivElement | null>(null);
  let filmstripVisible = $state(false);
  let filmstripHovered = $state(false);
  let filmstripHideTimer: number | null = null;

  function revealFilmstrip() {
    if (mobile || !canNav) return;
    filmstripVisible = true;
    if (filmstripHideTimer !== null) {
      window.clearTimeout(filmstripHideTimer);
      filmstripHideTimer = null;
    }
    if (!filmstripHovered) {
      filmstripHideTimer = window.setTimeout(() => {
        filmstripHideTimer = null;
        if (!filmstripHovered) filmstripVisible = false;
      }, 1500);
    }
  }

  function onDesktopMouseMove() {
    if (mobile || !canNav || closing) return;
    revealFilmstrip();
  }

  function onFilmstripEnter() {
    filmstripHovered = true;
    filmstripVisible = true;
    if (filmstripHideTimer !== null) {
      window.clearTimeout(filmstripHideTimer);
      filmstripHideTimer = null;
    }
  }

  function onFilmstripLeave() {
    filmstripHovered = false;
    revealFilmstrip();
  }

  let upscalePanelOpen = $state(false);
  let upscaleAnchorEl = $state<HTMLElement | null>(null);
  let downloadMenuOpen = $state(false);
  let downloadAnchorEl = $state<HTMLElement | null>(null);
  let upscaleBusy = $state(false);
  let upscaleActive = $state(false);
  let upscaleCompareOriginal = $state(false);
  const upscaleShowing = $derived(upscaleActive && !upscaleCompareOriginal);
  let upscaleType = $state<Anime4kType>('balance');
  let upscaleIntensity = $state<Anime4kIntensity>('optimal');
  let upscaleTargetRes = $state<Anime4kTargetRes>('1080');
  let upscaleSession: Anime4kSession | null = null;
  let upscaleToken = 0;

  const a4kTypes = ANIME4K_TYPES.filter((t) => t.id !== 'off');

  const currentTypeLabel = $derived(a4kTypes.find((t) => t.id === upscaleType)?.label ?? 'Баланс');
  const currentIntensityLabel = $derived(ANIME4K_INTENSITIES.find((t) => t.id === upscaleIntensity)?.label ?? 'Оптимально');
  const currentResLabel = $derived(ANIME4K_TARGET_RES.find((t) => t.id === upscaleTargetRes)?.label ?? '1080p');

  const upscaleMenuItems = $derived.by<UiV2PopupMenuItem[]>(() => {
    const items: UiV2PopupMenuItem[] = [
      {
        id: 'a4k-type',
        label: 'Режим',
        icon: shellIconSliders(17),
        valueText: currentTypeLabel,
        children: a4kTypes.map((opt) => ({
          id: `type:${opt.id}`,
          label: opt.recommended ? `${opt.label} ★` : opt.label,
          type: 'radio' as const,
          checked: upscaleType === opt.id,
          keepOpen: true,
        })),
      },
      {
        id: 'a4k-intensity',
        label: 'Нагрузка',
        valueText: currentIntensityLabel,
        children: ANIME4K_INTENSITIES.map((opt) => ({
          id: `int:${opt.id}`,
          label: opt.label,
          type: 'radio' as const,
          checked: upscaleIntensity === opt.id,
          keepOpen: true,
        })),
      },
      {
        id: 'a4k-res',
        label: 'Разрешение',
        valueText: currentResLabel,
        children: ANIME4K_TARGET_RES.map((opt) => ({
          id: `res:${opt.id}`,
          label: opt.label,
          type: 'radio' as const,
          checked: upscaleTargetRes === opt.id,
          keepOpen: true,
        })),
      },
      {
        id: 'a4k-apply',
        label: upscaleBusy ? 'Обработка…' : upscaleActive ? 'Применить снова' : 'Применить улучшение',
        icon: iconSparkles(17),
        dividerBefore: true,
        disabled: upscaleBusy || !gpuOk,
      },
    ];
    if (upscaleActive) {
      items.push(
        {
          id: 'a4k-toggle-view',
          label: upscaleShowing ? 'Показать оригинал' : 'Показать Anime4K',
          valueText: 'Пробел',
          disabled: upscaleBusy,
        },
        {
          id: 'a4k-reset',
          label: 'Сбросить апскейл',
          disabled: upscaleBusy,
        },
      );
    }
    return items;
  });

  function toggleUpscaleView() {
    if (!upscaleActive || upscaleBusy) return;
    upscaleCompareOriginal = !upscaleCompareOriginal;
  }

  function handleUpscaleMenuSelect(id: string) {
    if (id.startsWith('type:')) {
      upscaleType = id.slice(5) as Anime4kType;
      return;
    }
    if (id.startsWith('int:')) {
      upscaleIntensity = id.slice(4) as Anime4kIntensity;
      return;
    }
    if (id.startsWith('res:')) {
      upscaleTargetRes = id.slice(4) as Anime4kTargetRes;
      return;
    }
    if (id === 'a4k-apply') {
      void applyUpscale();
      return;
    }
    if (id === 'a4k-toggle-view') {
      toggleUpscaleView();
      upscalePanelOpen = false;
      return;
    }
    if (id === 'a4k-reset') {
      stopUpscale();
      upscalePanelOpen = false;
    }
  }

  const downloadMenuItems = $derived.by<UiV2PopupMenuItem[]>(() => {
    const origExt = item ? fileNameFromUrl(item.url).split('.').pop()?.toUpperCase() || 'IMG' : 'IMG';
    return [
      {
        id: 'save-upscaled',
        label: 'Сохранить улучшенное',
        icon: iconSparkles(17),
        valueText: 'PNG',
        disabled: downloadBusy,
      },
      {
        id: 'save-original',
        label: 'Сохранить оригинал',
        icon: iconDownload(17),
        valueText: origExt,
        disabled: downloadBusy,
      },
    ];
  });

  function handleDownloadMenuSelect(id: string) {
    downloadMenuOpen = false;
    if (id === 'save-upscaled') void downloadUpscaled();
    else if (id === 'save-original') void downloadOriginal();
  }

  // ── Мобильный просмотр: на весь экран, жесты пальцами ──
  const mobile = isMobileMode();
  const MAX_ZOOM = 5;
  const DOUBLE_TAP_ZOOM = 2.5;
  const PEEK_GAP = 16;
  let zoom = $state(1);
  let panX = $state(0);
  let panY = $state(0);
  let swipeX = $state(0);
  let dragY = $state(0);
  let gesturing = $state(false);
  let chromeHidden = $state(false);
  const pointers = new Map<number, { x: number; y: number }>();
  type GestureMode = 'none' | 'pending' | 'pan' | 'pinch' | 'swipe' | 'dismiss';
  let gesture = {
    mode: 'none' as GestureMode,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startZoom: 1,
    startDist: 1,
    startMidX: 0,
    startMidY: 0,
    lastX: 0,
    lastT: 0,
    vx: 0,
    moved: false,
  };
  let lastTapAt = 0;
  let tapTimer = 0;

  const imgTransform = $derived(
    zoom !== 1 || panX || panY || swipeX
      ? `translate3d(${panX + swipeX}px, ${panY}px, 0) scale(${zoom})`
      : undefined,
  );
  const dragProgress = $derived(Math.min(1, Math.abs(dragY) / 320));

  // gesturing не трогаем: при перелистывании он держит transition выключенным, пока новый кадр встаёт на место
  function resetMobileView() {
    zoom = 1;
    panX = 0;
    panY = 0;
    swipeX = 0;
    dragY = 0;
    pointers.clear();
    gesture.mode = 'none';
  }

  function viewCenter(): { cx: number; cy: number } {
    if (!mobile && stageEl) {
      const r = stageEl.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) {
        return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      }
    }
    const el = overlayEl;
    return { cx: (el?.clientWidth ?? window.innerWidth) / 2, cy: (el?.clientHeight ?? window.innerHeight) / 2 };
  }

  /**
   * Сдвиг не даёт увести увеличенную картинку дальше её краёв.
   * На ПК картинка расширяется на всё окно (как в Telegram), поэтому учитываем реальные размеры окна.
   */
  function clampPan(x: number, y: number, z: number): { x: number; y: number } {
    const img = stageEl?.querySelector('img');
    if (!img || z <= 1) return { x: 0, y: 0 };
    const vw = overlayEl?.clientWidth ?? window.innerWidth;
    const vh = overlayEl?.clientHeight ?? window.innerHeight;
    let w = img.offsetWidth;
    let h = img.offsetHeight;
    if (img.naturalWidth && img.naturalHeight) {
      const fit = Math.min(w / img.naturalWidth, h / img.naturalHeight);
      w = img.naturalWidth * fit;
      h = img.naturalHeight * fit;
    }
    const scaledW = w * z;
    const scaledH = h * z;
    if (!mobile) {
      const { cx, cy } = viewCenter();
      // Позволяем дотянуть любой край картинки до края окна (с небольшим запасом под верхний островок)
      const minX = Math.min(0, vw - cx - scaledW / 2);
      const maxX = Math.max(0, -cx + scaledW / 2);
      const minY = Math.min(0, vh - cy - scaledH / 2);
      const maxY = Math.max(0, 56 - cy + scaledH / 2);
      if (scaledW <= vw) x = 0;
      else x = Math.max(minX, Math.min(maxX, x));
      if (scaledH <= vh) y = 0;
      else y = Math.max(minY, Math.min(maxY, y));
      return { x, y };
    }
    const maxX = Math.max(0, (scaledW - vw) / 2);
    const maxY = Math.max(0, (scaledH - vh) / 2);
    return { x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) };
  }

  function canZoom(): boolean {
    return !!item && item.kind !== 'video';
  }

  /** Масштаб вокруг точки экрана: точка картинки под пальцем или курсором остаётся на месте */
  function zoomAround(x: number, y: number, z: number) {
    const next = Math.max(1, Math.min(MAX_ZOOM, z));
    const { cx, cy } = viewCenter();
    const qx = (x - cx - panX) / zoom;
    const qy = (y - cy - panY) / zoom;
    const p = clampPan(x - cx - qx * next, y - cy - qy * next, next);
    zoom = next;
    panX = p.x;
    panY = p.y;
  }

  function toggleZoomAt(x: number, y: number) {
    if (!canZoom()) return;
    if (zoom > 1) {
      zoom = 1;
      panX = 0;
      panY = 0;
      return;
    }
    zoomAround(x, y, DOUBLE_TAP_ZOOM);
  }

  function onMobileWheel(e: WheelEvent) {
    if (!canZoom() || closing) return;
    e.preventDefault();
    zoomAround(e.clientX, e.clientY, zoom * Math.exp(-e.deltaY * 0.0025));
  }

  function onDesktopWheel(e: WheelEvent) {
    if (closing || !lightbox) return;
    if (upscalePanelOpen || downloadMenuOpen) return;

    // Если курсор над длинным текстом поста с прокруткой — даём прокрутить текст
    const captionEl = (e.target as Element | null)?.closest('.uiv2-media-lightbox__caption') as HTMLElement | null;
    if (captionEl && captionEl.scrollHeight > captionEl.clientHeight + 2) {
      return;
    }

    // Ctrl + колёсико (или ⌘ + колёсико) — плавный зум вокруг курсора
    if (e.ctrlKey || e.metaKey) {
      if (!canZoom()) return;
      e.preventDefault();
      e.stopPropagation();
      const factor = Math.exp(-e.deltaY * 0.0022);
      zoomAround(e.clientX, e.clientY, zoom * factor);
      return;
    }

    // Обычное колёсико без Ctrl — перелистывание картинок (даже если картинка была приближена)
    if (canNav) {
      e.preventDefault();
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(delta) < 6) return;
      const now = performance.now();
      if (now - lastWheelNavAt < 140) return;
      lastWheelNavAt = now;
      stepFeedMediaLightbox(delta > 0 ? 1 : -1);
      return;
    }

    e.preventDefault();
  }

  function stepDesktopZoom(delta: number) {
    if (!canZoom()) return;
    const { cx, cy } = viewCenter();
    const next = Math.round((zoom + delta) * 100) / 100;
    zoomAround(cx, cy, next);
  }

  function resetDesktopZoom() {
    zoom = 1;
    panX = 0;
    panY = 0;
  }

  $effect(() => {
    const el = overlayEl;
    if (!el) return;
    const handler = mobile ? onMobileWheel : onDesktopWheel;
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  });

  /** Перелистывание: текущий кадр уезжает, соседний въезжает на его место, без отката назад */
  let sliding = false;
  function slideTo(dir: 1 | -1) {
    const width = overlayEl?.clientWidth ?? window.innerWidth;
    sliding = true;
    swipeX = -dir * (width + PEEK_GAP);
    window.setTimeout(() => {
      gesturing = true; // без transition: новый кадр сразу на месте
      stepFeedMediaLightbox(dir);
      swipeX = 0;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          gesturing = false;
          sliding = false;
        }),
      );
    }, prefersReducedMotion() ? 0 : 220);
  }

  function handleTap(x: number, y: number) {
    const now = performance.now();
    if (now - lastTapAt < 280) {
      window.clearTimeout(tapTimer);
      lastTapAt = 0;
      toggleZoomAt(x, y);
      return;
    }
    lastTapAt = now;
    tapTimer = window.setTimeout(() => {
      chromeHidden = !chromeHidden;
    }, 280);
  }

  function startPinch() {
    const [a, b] = [...pointers.values()];
    gesture.mode = 'pinch';
    gesture.startDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    gesture.startZoom = zoom;
    gesture.startPanX = panX;
    gesture.startPanY = panY;
    gesture.startMidX = (a.x + b.x) / 2;
    gesture.startMidY = (a.y + b.y) / 2;
    swipeX = 0;
    dragY = 0;
  }

  function startSingle(x: number, y: number) {
    gesture.mode = zoom > 1 ? 'pan' : 'pending';
    gesture.startX = x;
    gesture.startY = y;
    gesture.lastX = x;
    gesture.lastT = performance.now();
    gesture.vx = 0;
    gesture.moved = false;
    gesture.startPanX = panX;
    gesture.startPanY = panY;
  }

  function onMobilePointerDown(e: PointerEvent) {
    if (closing || sliding) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest('button, video')) return;
    try {
      overlayEl?.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesturing = true;
    if (pointers.size === 2 && canZoom()) startPinch();
    else if (pointers.size === 1) startSingle(e.clientX, e.clientY);
  }

  function onMobilePointerMove(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    const g = gesture;

    if (g.mode === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const z = Math.max(1, Math.min(MAX_ZOOM, (g.startZoom * dist) / g.startDist));
      // Точка картинки под пальцами остаётся под пальцами
      const { cx, cy } = viewCenter();
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const qx = (g.startMidX - cx - g.startPanX) / g.startZoom;
      const qy = (g.startMidY - cy - g.startPanY) / g.startZoom;
      const next = clampPan(midX - cx - qx * z, midY - cy - qy * z, z);
      zoom = z;
      panX = next.x;
      panY = next.y;
      return;
    }

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (g.mode === 'pending') {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy)) g.mode = canNav ? 'swipe' : 'none';
      else g.mode = 'dismiss';
    }
    if (g.mode === 'swipe') {
      const now = performance.now();
      const dt = now - g.lastT;
      if (dt > 0) g.vx = 0.7 * ((e.clientX - g.lastX) / dt) + 0.3 * g.vx;
      g.lastX = e.clientX;
      g.lastT = now;
      swipeX = dx;
    } else if (g.mode === 'dismiss') dragY = dy;
    else if (g.mode === 'pan') {
      if (Math.hypot(dx, dy) >= 10) g.moved = true; // уже не тап
      const next = clampPan(g.startPanX + dx, g.startPanY + dy, zoom);
      panX = next.x;
      panY = next.y;
    }
  }

  function onMobilePointerUp(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    const g = gesture;

    if (g.mode === 'pinch') {
      if (pointers.size === 1) {
        const [rest] = [...pointers.values()];
        startSingle(rest.x, rest.y);
        g.moved = true;
        return;
      }
      if (pointers.size === 0 && zoom < 1.05) {
        zoom = 1;
        panX = 0;
        panY = 0;
      }
    }
    if (pointers.size > 0) return;

    gesturing = false;
    const width = overlayEl?.clientWidth ?? window.innerWidth;
    if (g.mode === 'pending') handleTap(e.clientX, e.clientY);
    else if (g.mode === 'pan' && !g.moved) handleTap(e.clientX, e.clientY);
    else if (g.mode === 'swipe') {
      const dx = swipeX;
      // Дотянул до трети экрана или резко смахнул в ту же сторону — листаем
      const flick = Math.abs(g.vx) > 0.45 && Math.sign(g.vx) === Math.sign(dx) && Math.abs(dx) > 24;
      if (Math.abs(dx) > width * 0.33 || flick) slideTo(dx > 0 ? -1 : 1);
      else swipeX = 0;
    } else if (g.mode === 'dismiss') {
      if (Math.abs(dragY) > 110) void dismissBySwipe();
      else dragY = 0;
    }
    g.mode = 'none';
  }

  function onMobilePointerCancel() {
    pointers.clear();
    gesturing = false;
    gesture.mode = 'none';
    swipeX = 0;
    dragY = 0;
    if (zoom < 1.05) {
      zoom = 1;
      panX = 0;
      panY = 0;
    }
  }

  /** Смахивание вверх или вниз: картинка уезжает за край, фон гаснет */
  async function dismissBySwipe() {
    if (closing || !lightbox) return;
    closing = true;
    const el = stageEl;
    const from = dragY;
    const dir = from < 0 ? -1 : 1;
    if (el && !prefersReducedMotion()) {
      try {
        await el.animate(
          [
            { transform: `translate3d(0, ${from}px, 0)`, opacity: 1 },
            { transform: `translate3d(0, ${dir * window.innerHeight * 0.6}px, 0)`, opacity: 0 },
          ],
          { duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
        ).finished;
      } catch {
        /* ignore cancelled animation */
      }
    }
    closeFeedMediaLightbox();
    resetMobileView();
    gesturing = false;
    chromeHidden = false;
    closing = false;
    openedKey = '';
  }

  function currentKey(next: typeof lightbox): string {
    if (!next) return '';
    return `${next.items.map((i) => i.url).join('|')}#${next.index}#${next.origin?.left ?? ''}`;
  }

  function prefersReducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function shareableUrl(url: string): string {
    return unwrapCdnUrl(url) || url;
  }

  function fileNameFromUrl(url: string, mime = ''): string {
    const fallbackExt =
      mime.includes('gif') ? 'gif'
      : mime.includes('webp') ? 'webp'
      : mime.includes('png') ? 'png'
      : mime.includes('mp4') ? 'mp4'
      : mime.includes('webm') ? 'webm'
      : 'jpg';
    try {
      const path = new URL(shareableUrl(url), window.location.origin).pathname;
      const base = decodeURIComponent(path.split('/').pop() || 'image');
      if (/\.[a-z0-9]{2,5}$/i.test(base)) return base;
      return `${base || 'image'}.${fallbackExt}`;
    } catch {
      return `image.${fallbackExt}`;
    }
  }

  function upscaledFileName(url: string): string {
    const base = fileNameFromUrl(url, 'image/png').replace(/\.[a-z0-9]+$/i, '');
    return `${base || 'image'}-anime4k.png`;
  }

  type OriginRect = {
    left: number;
    top: number;
    width: number;
    height: number;
    borderRadius?: string;
  };

  function mediaEl(stage: HTMLElement): HTMLElement | null {
    return stage.querySelector('img, video');
  }

  function clearStageInlineStyles(stage: HTMLElement) {
    stage.getAnimations().forEach((a) => a.cancel());
    stage.style.cssText = '';
    const media = mediaEl(stage);
    if (media) media.style.cssText = '';
  }

  /** Равномерный scale + сдвиг центров — без width/height на img (не сплющивает). */
  function flipMotion(
    origin: OriginRect,
    last: DOMRect,
  ): { dx: number; dy: number; scale: number } {
    const sx = origin.width / Math.max(1, last.width);
    const sy = origin.height / Math.max(1, last.height);
    const scale = Math.max(sx, sy);
    return {
      dx: origin.left + origin.width / 2 - (last.left + last.width / 2),
      dy: origin.top + origin.height / 2 - (last.top + last.height / 2),
      scale,
    };
  }

  function playOpen(origin: OriginRect) {
    const el = stageEl;
    if (!el || prefersReducedMotion()) return;
    clearStageInlineStyles(el);
    const last = el.getBoundingClientRect();
    if (last.width < 4 || last.height < 4) return;
    const { dx, dy, scale } = flipMotion(origin, last);
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.92 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' },
    );
  }

  function syncUpscaleCanvasSize() {
    const canvas = upscaleCanvasEl;
    const img = stageEl?.querySelector('img');
    if (!canvas || canvas.width < 2 || !img || !upscaleActive) return;
    const aspect = canvas.width / Math.max(1, canvas.height);
    const boxW = img.clientWidth;
    const boxH = img.clientHeight;
    if (boxW < 4 || boxH < 4) return;
    let w = boxW;
    let h = w / aspect;
    if (h > boxH) {
      h = boxH;
      w = h * aspect;
    }
    canvas.style.width = `${Math.round(w)}px`;
    canvas.style.height = `${Math.round(h)}px`;
    canvas.style.maxWidth = 'none';
    canvas.style.maxHeight = 'none';
  }

  function stopUpscale() {
    upscaleToken += 1;
    upscaleBusy = false;
    upscaleActive = false;
    upscaleCompareOriginal = false;
    try {
      upscaleSession?.stop();
    } catch {
      /* ignore */
    }
    upscaleSession = null;
    const canvas = upscaleCanvasEl;
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
      canvas.style.width = '';
      canvas.style.height = '';
      canvas.style.maxWidth = '';
      canvas.style.maxHeight = '';
      canvas.style.aspectRatio = '';
    }
    if (stageEl) clearStageInlineStyles(stageEl);
  }

  async function applyUpscale() {
    if (!item || item.kind === 'video' || !upscaleCanvasEl || !stageEl || upscaleBusy) return;
    upscaleBusy = true;

    if (!(await probeWebGpuAvailable())) {
      upscaleBusy = false;
      showToast('WebGPU недоступен для Anime4K', 'err');
      return;
    }

    const { enabled, mode } = mapAnime4kPreset({ type: upscaleType, intensity: upscaleIntensity });
    if (!enabled) {
      stopUpscale();
      return;
    }

    const token = ++upscaleToken;
    try {
      upscaleSession?.stop();
      upscaleSession = null;
      upscaleActive = false;
      clearStageInlineStyles(stageEl);

      upscaleCanvasEl.hidden = false;
      upscaleCanvasEl.removeAttribute('hidden');

      const { startAnime4kImageUpscale } = await import('../../utils/anime4kUpscale');
      if (token !== upscaleToken) return;
      const proxied = toCdnProxyUrl(item.url) || item.url;
      const rawHttps = unwrapCdnUrl(item.url) || item.url;
      const result = await startAnime4kImageUpscale({
        imageUrl: proxied,
        imageUrls: [proxied, rawHttps, item.url],
        canvas: upscaleCanvasEl,
        mode,
        container: stageEl,
        fit: 'contain',
        targetHeight: anime4kTargetHeight(upscaleTargetRes),
        hideSourceClass: '',
        canvasVisibleClass: '',
        warmMs: 120,
      });

      if (token !== upscaleToken) {
        if (result.ok) result.session.stop();
        return;
      }
      if (!result.ok) {
        showToast(result.error || 'Не удалось запустить Anime4K', 'err');
        upscaleCanvasEl.width = 1;
        upscaleCanvasEl.height = 1;
        upscaleCanvasEl.style.width = '';
        upscaleCanvasEl.style.height = '';
        return;
      }

      upscaleSession = result.session;
      upscaleActive = true;
      upscaleCompareOriginal = false;
      upscalePanelOpen = false;
      // После показа img снова измерим и подгоним display (на случай смены layout)
      queueMicrotask(() => syncUpscaleCanvasSize());
      showToast('Anime4K применён');
    } catch (err) {
      if (token === upscaleToken) {
        const msg = err instanceof Error && err.message ? err.message : 'Ошибка Anime4K';
        showToast(msg, 'err');
      }
    } finally {
      if (token === upscaleToken) upscaleBusy = false;
    }
  }

  async function closeWithMotion() {
    if (closing || !lightbox) return;
    closing = true;
    stopUpscale();
    upscalePanelOpen = false;
    downloadMenuOpen = false;
    titlebarMediaDock.set(null);

    if (mobile) {
      const el = stageEl;
      const origin = lightbox.origin;
      if (el && origin && !prefersReducedMotion()) {
        clearStageInlineStyles(el);
        const last = el.getBoundingClientRect();
        const { dx, dy, scale } = flipMotion(origin, last);
        try {
          await el.animate(
            [
              { transform: 'none', opacity: 1 },
              { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.45 },
            ],
            { duration: 240, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'none' },
          ).finished;
        } catch {
          /* ignore cancelled animation */
        }
      }
    }

    closeFeedMediaLightbox();
    resetMobileView();
    desktopPanning = false;
    gesturing = false;
    chromeHidden = false;
    closing = false;
    openedKey = '';
  }

  function triggerBlobDownload(blob: Blob, name: string) {
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1500);
  }

  async function saveBlobWithDialog(blob: Blob, name: string): Promise<'saved' | 'canceled'> {
    const picker = (window as Window & {
      showSaveFilePicker?: (opts?: {
        suggestedName?: string;
        types?: { description?: string; accept: Record<string, string[]> }[];
      }) => Promise<{
        createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
      }>;
    }).showSaveFilePicker;

    if (!mobile && typeof picker === 'function') {
      const extMatch = name.match(/\.[a-z0-9]+$/i);
      const ext = extMatch ? extMatch[0].toLowerCase() : '.png';
      const mime = blob.type || (ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg');
      try {
        const handle = await picker({
          suggestedName: name,
          types: [{ description: 'Изображение', accept: { [mime]: [ext] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return 'saved';
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return 'canceled';
        // Если системный picker недоступен в текущем окружении — fallback на обычную загрузку
      }
    }

    triggerBlobDownload(blob, name);
    return 'saved';
  }

  async function downloadUpscaled() {
    if (!item || downloadBusy || !upscaleActive || !upscaleCanvasEl) return;
    downloadBusy = true;
    try {
      const { snapshotCanvasImage } = await import('../../utils/anime4kUpscale');
      const blob = await snapshotCanvasImage(upscaleCanvasEl, 'image/png');
      if (!blob) {
        showToast('Не удалось сохранить улучшенное изображение', 'err');
        return;
      }
      const res = await saveBlobWithDialog(blob, upscaledFileName(item.url));
      if (res === 'saved') showToast('Улучшенное изображение сохранено');
    } catch {
      showToast('Не удалось сохранить улучшенное изображение', 'err');
    } finally {
      downloadBusy = false;
    }
  }

  async function downloadOriginal() {
    if (!item || downloadBusy) return;
    downloadBusy = true;
    try {
      const fetchUrl = toCdnProxyUrl(item.url) || item.url;
      const res = await fetch(fetchUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const saved = await saveBlobWithDialog(blob, fileNameFromUrl(item.url, blob.type));
      if (saved === 'saved') showToast('Файл сохранён');
    } catch {
      try {
        const a = document.createElement('a');
        a.href = item.url;
        a.download = fileNameFromUrl(item.url);
        a.rel = 'noopener';
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast('Открываю файл для сохранения');
      } catch {
        showToast('Не удалось скачать', 'err');
      }
    } finally {
      downloadBusy = false;
    }
  }

  async function downloadCurrent() {
    if (upscaleActive) {
      await downloadUpscaled();
    } else {
      await downloadOriginal();
    }
  }

  async function copyCurrentLink() {
    if (!item || copyBusy) return;
    copyBusy = true;
    try {
      await navigator.clipboard.writeText(shareableUrl(item.url));
      showToast('Ссылка скопирована');
    } catch {
      showToast('Не удалось скопировать ссылку', 'err');
    } finally {
      copyBusy = false;
    }
  }

  function onKey(e: KeyboardEvent) {
    if (!lightbox) return;
    if (e.key === 'Escape' || e.key === 'Back' || e.key === 'BrowserBack') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (upscalePanelOpen || downloadMenuOpen) {
        upscalePanelOpen = false;
        downloadMenuOpen = false;
        return;
      }
      void closeWithMotion();
      return;
    }
    if (!mobile && canZoom()) {
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        stepDesktopZoom(0.35);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        stepDesktopZoom(-0.35);
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        resetDesktopZoom();
        return;
      }
      if ((e.key === ' ' || e.code === 'Space') && upscaleActive) {
        e.preventDefault();
        toggleUpscaleView();
        return;
      }
    }
    if (!canNav) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepFeedMediaLightbox(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepFeedMediaLightbox(1);
    }
  }

  function onDesktopPointerDown(e: PointerEvent) {
    if (mobile || closing) return;
    if (e.button !== 0) return;
    if (!canZoom() || zoom <= 1.01) return;
    e.preventDefault();
    desktopPanning = true;
    desktopPanStart = { x: e.clientX, y: e.clientY, panX, panY };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function onDesktopPointerMove(e: PointerEvent) {
    if (!desktopPanning) return;
    const dx = e.clientX - desktopPanStart.x;
    const dy = e.clientY - desktopPanStart.y;
    const next = clampPan(desktopPanStart.panX + dx, desktopPanStart.panY + dy, zoom);
    panX = next.x;
    panY = next.y;
  }

  function onDesktopPointerUp() {
    desktopPanning = false;
  }

  function onDesktopDblClick(e: MouseEvent) {
    if (mobile || !canZoom()) return;
    e.preventDefault();
    if (zoom > 1.05) {
      resetDesktopZoom();
    } else {
      zoomAround(e.clientX, e.clientY, 2);
    }
  }

  async function loadUpscaleDefaults() {
    try {
      const api = (window as Window & { electron?: { getSettings?: () => Promise<Record<string, unknown>> } })
        .electron;
      const settings = await api?.getSettings?.();
      if (!settings) return;
      const preset = normalizeAnime4kPreset(settings);
      if (preset.type !== 'off') upscaleType = preset.type;
      upscaleIntensity = preset.intensity;
      upscaleTargetRes = normalizeAnime4kTargetRes(settings.upscaleTargetRes);
    } catch {
      /* ignore */
    }
  }

  $effect(() => {
    const next = lightbox;
    if (!next || closing) return;
    const key = currentKey(next);
    if (openedKey === key) return;
    openedKey = key;
    resetMobileView();
    desktopPanning = false;
    stopUpscale();
    upscalePanelOpen = false;
    downloadMenuOpen = false;
    const origin = next.origin;
    queueMicrotask(() => {
      if (mobile && origin) playOpen(origin);
      overlayEl?.focus();
      if (!mobile && canNav) {
        revealFilmstrip();
        const activeThumb = filmstripEl?.querySelector<HTMLElement>('.uiv2-media-lightbox__thumb--active');
        activeThumb?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: uiScrollBehavior() });
      }
    });
  });

  // На ПК выносим все действия просмотра в верхний динамический островок TitleBar
  $effect(() => {
    if (mobile) return;
    const lb = lightbox;
    const cur = item;
    if (!lb || !cur || closing) {
      titlebarMediaDock.set(null);
      return;
    }
    titlebarMediaDock.set({
      index: lb.index,
      total: lb.items.length,
      zoomPct: Math.round(zoom * 100),
      canZoom: cur.kind !== 'video',
      canUpscale,
      upscaleActive,
      upscaleShowing,
      upscaleOpen: upscalePanelOpen,
      upscaleBusy,
      downloadMenuOpen,
      downloadBusy,
      copyBusy,
      onPrev: () => stepFeedMediaLightbox(-1),
      onNext: () => stepFeedMediaLightbox(1),
      onZoomOut: () => stepDesktopZoom(-0.35),
      onZoomIn: () => stepDesktopZoom(0.35),
      onZoomReset: resetDesktopZoom,
      onToggleUpscale: (anchorEl: HTMLElement) => {
        if (!gpuOk) {
          showToast('WebGPU недоступен для Anime4K', 'err');
          return;
        }
        downloadMenuOpen = false;
        upscaleAnchorEl = anchorEl;
        upscalePanelOpen = !upscalePanelOpen;
      },
      onToggleUpscaleView: toggleUpscaleView,
      onDownload: (anchorEl: HTMLElement) => {
        upscalePanelOpen = false;
        if (upscaleActive) {
          downloadAnchorEl = anchorEl;
          downloadMenuOpen = !downloadMenuOpen;
        } else {
          void downloadOriginal();
        }
      },
      onCopy: () => void copyCurrentLink(),
      onClose: () => void closeWithMotion(),
    });
  });

  $effect(() => {
    if (mobile) forceDarkSystemBars(!!lightbox);
  });

  $effect(() => {
    if (canUpscale) untrack(() => { void probeWebGpuAvailable(); });
  });

  onMount(() => {
    void loadUpscaleDefaults();
    return () => {
      window.clearTimeout(tapTimer);
      if (filmstripHideTimer !== null) window.clearTimeout(filmstripHideTimer);
      if (mobile) forceDarkSystemBars(false);
      else titlebarMediaDock.set(null);
      stopUpscale();
      document.body.style.overflow = '';
    };
  });
</script>

<svelte:window onkeydowncapture={onKey} onresize={syncUpscaleCanvasSize} />

{#if lightbox && item}
  <div
    bind:this={overlayEl}
    class="uiv2-media-lightbox"
    class:uiv2-media-lightbox--desktop={!mobile}
    class:uiv2-media-lightbox--zoomed={!mobile && zoom > 1.01}
    class:uiv2-media-lightbox--panning={!mobile && desktopPanning}
    class:uiv2-media-lightbox--closing={closing}
    class:uiv2-media-lightbox--upscaled={upscaleShowing}
    class:uiv2-media-lightbox--mobile={mobile}
    class:uiv2-media-lightbox--bare={mobile && chromeHidden}
    class:uiv2-media-lightbox--settle={mobile && !gesturing}
    style:--lightbox-drag={mobile ? dragProgress : undefined}
    role="dialog"
    aria-modal="true"
    aria-label="Просмотр изображения"
    tabindex="-1"
    in:fade={{ duration: mobile ? 0 : 150 }}
    out:fade={{ duration: mobile ? 0 : 120 }}
    onpointerdown={mobile ? onMobilePointerDown : undefined}
    onpointermove={mobile ? onMobilePointerMove : onDesktopMouseMove}
    onpointerup={mobile ? onMobilePointerUp : undefined}
    onpointercancel={mobile ? onMobilePointerCancel : undefined}
  >
    <button
      type="button"
      class="uiv2-media-lightbox__backdrop"
      aria-label="Закрыть предпросмотр"
      onclick={() => void closeWithMotion()}
    ></button>

    {#if mobile}
      <div class="uiv2-media-lightbox__toolbar">
        <button
          type="button"
          class="uiv2-media-lightbox__tool"
          aria-label="Скачать"
          title="Скачать"
          disabled={downloadBusy}
          onclick={() => void downloadCurrent()}
        >
          {@html iconDownload(18)}
        </button>
        <button
          type="button"
          class="uiv2-media-lightbox__tool"
          aria-label="Скопировать ссылку"
          title="Скопировать ссылку"
          disabled={copyBusy}
          onclick={() => void copyCurrentLink()}
        >
          {@html iconCopy(18)}
        </button>
        <button
          type="button"
          class="uiv2-media-lightbox__tool"
          aria-label="Закрыть"
          title="Закрыть"
          onclick={() => void closeWithMotion()}
        >
          {@html iconX(18)}
        </button>
      </div>
    {/if}

    {#if canUpscale}
      <UiV2PopupMenu
        x={0} y={0}
        open={upscalePanelOpen}
        anchor={upscaleAnchorEl}
        dropdown
        title="Anime4K"
        items={upscaleMenuItems}
        onClose={() => {
          upscalePanelOpen = false;
        }}
        onSelect={(id) => handleUpscaleMenuSelect(id)}
      />
    {/if}

    {#if !mobile}
      <UiV2PopupMenu
        x={0} y={0}
        open={downloadMenuOpen}
        anchor={downloadAnchorEl}
        dropdown
        items={downloadMenuItems}
        onClose={() => {
          downloadMenuOpen = false;
        }}
        onSelect={(id) => handleDownloadMenuSelect(id)}
      />
    {/if}

    {#if mobile && canNav}
      <!-- Соседние кадры стоят по бокам и едут вместе с пальцем -->
      {#each [-1, 1] as dir (dir)}
        {@const peek = lightbox.items[(lightbox.index + dir + total) % total]}
        <div
          class="uiv2-media-lightbox__peek"
          style:transform={`translate3d(calc(${dir * 100}% + ${dir * PEEK_GAP + swipeX}px), 0, 0)`}
          aria-hidden="true"
        >
          {#if peek.kind !== 'video'}
            <img src={toCdnProxyUrl(peek.url) || peek.url} alt="" decoding="async" draggable="false" />
          {/if}
        </div>
      {/each}
    {/if}

    <div
      bind:this={stageEl}
      class="uiv2-media-lightbox__stage"
      style:transform={mobile && dragY ? `translate3d(0, ${dragY}px, 0)` : undefined}
      role="group"
      aria-label="Изображение"
      onpointerdown={!mobile ? onDesktopPointerDown : undefined}
      onpointermove={!mobile ? onDesktopPointerMove : undefined}
      onpointerup={!mobile ? onDesktopPointerUp : undefined}
      onpointercancel={!mobile ? onDesktopPointerUp : undefined}
      ondblclick={!mobile ? onDesktopDblClick : undefined}
    >
      {#if item.kind === 'video'}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video src={item.url} controls playsinline autoplay></video>
      {:else}
        <img
          src={toCdnProxyUrl(item.url) || item.url}
          alt=""
          decoding="async"
          draggable="false"
          style:transform={imgTransform}
          class:uiv2-media-lightbox__source--hidden={upscaleShowing}
        />
        <canvas
          bind:this={upscaleCanvasEl}
          class="uiv2-media-lightbox__upscale"
          class:uiv2-media-lightbox__upscale--visible={upscaleShowing}
          style:transform={imgTransform}
          aria-hidden={!upscaleShowing}
        ></canvas>
      {/if}
    </div>

    {#if !mobile && lightbox.caption}
      <div
        class="uiv2-media-lightbox__caption"
        class:uiv2-media-lightbox__caption--above-strip={canNav && filmstripVisible}
        class:uiv2-media-lightbox__caption--hidden={zoom > 1.01}
      >
        {#if lightbox.caption.headline}
          <p class="uiv2-media-lightbox__caption-headline">{lightbox.caption.headline}</p>
        {/if}
        {#if lightbox.caption.blocks?.length}
          <div class="uiv2-media-lightbox__caption-body">
            <UiV2ArticleBlocks blocks={lightbox.caption.blocks} />
          </div>
        {:else if lightbox.caption.text}
          <p class="uiv2-media-lightbox__caption-text">{lightbox.caption.text}</p>
        {/if}
        {#if lightbox.caption.tags?.length}
          <div class="uiv2-media-lightbox__caption-tags">
            {#each lightbox.caption.tags as tag, ti (tag + ':' + ti)}
              <span class="uiv2-media-lightbox__caption-tag">#{tag.replace(/^#/, '')}</span>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    {#if !mobile && canNav}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        bind:this={filmstripEl}
        class="uiv2-media-lightbox__filmstrip"
        class:uiv2-media-lightbox__filmstrip--visible={filmstripVisible}
        role="tablist"
        tabindex="-1"
        aria-label="Миниатюры"
        onpointerenter={onFilmstripEnter}
        onpointerleave={onFilmstripLeave}
      >
        {#each lightbox.items as thumb, idx (thumb.url + ':' + idx)}
          <button
            type="button"
            role="tab"
            class="uiv2-media-lightbox__thumb"
            class:uiv2-media-lightbox__thumb--active={idx === lightbox.index}
            aria-selected={idx === lightbox.index}
            aria-label={`Изображение ${idx + 1} из ${total}`}
            onclick={() => setFeedMediaLightboxIndex(idx)}
          >
            {#if thumb.kind === 'video'}
              <span class="uiv2-media-lightbox__thumb-video">▶</span>
            {:else}
              <img src={toCdnProxyUrl(thumb.url) || thumb.url} alt="" loading="lazy" decoding="async" draggable="false" />
            {/if}
          </button>
        {/each}
      </div>
    {/if}

    {#if mobile && canNav}
      <p class="uiv2-media-lightbox__count">{lightbox.index + 1} / {total}</p>
    {/if}
    {#if mobile && upscaleShowing}
      <p class="uiv2-media-lightbox__badge">Anime4K</p>
    {/if}
  </div>
{/if}
