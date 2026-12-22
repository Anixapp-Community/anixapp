<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';
  import { navigate } from '../../stores/navigation';
  import { openWatchModal } from '../../stores/modals';
  import { requireAuth } from '../../stores/auth';
  import { showToast } from '../../stores/toast';
  import type { OverviewBanner } from '../../utils/overview';
  import { parseBannerReleaseId } from '../../utils/heroPlayback';
  import {
    resolveCustomBgUrl,
    type OverviewOverride,
  } from '../../services/overview-overrides';
  import AnimatedMediaOverlay from '../AnimatedMediaOverlay.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../uikit-v2/UiV2PopupMenu.svelte';
  import {
    buildReleaseDefaultMenuItems,
    copyTextToClipboard,
    releasePublicUrl,
    type ReleaseMenuListStatus,
  } from '../../utils/release-menu-v2';
  import { notifyFavoritesChanged } from '../../utils/favorites-events';
  import { applyReleaseListStatus } from '../../utils/release-list-status';
  import {
    releaseListStatusOverrides,
    resolveReleaseListStatus,
  } from '../../stores/release-list-status';
  import { iconChevronLeft, iconChevronRight, iconMoreHorizontal, iconPlay } from '../icons';
  import { requestOpenExternal } from '../../utils/external-link';

  interface Props {
    items: OverviewBanner[];
    overrides?: OverviewOverride[];
    initialActiveIndex?: number;
    onActiveIndexChange?: (index: number) => void;
  }

  let {
    items,
    overrides = [],
    initialActiveIndex = 0,
    onActiveIndexChange,
  }: Props = $props();

  const SLIDE_DURATION_MS = 5000;
  const VISIBLE_QUEUE = 5;
  const CROSSFADE_MS = 440;

  let activeIndex = $state(0);
  let prevBanner = $state<OverviewBanner | null>(null);
  let slideDir = $state<1 | -1>(1);
  let initialApplied = false;
  let progress = $state(0);
  let hovered = $state(false);
  let tabHidden = $state(false);
  let rafId: number | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let elapsedMs = 0;
  let lastTickTs = 0;

  // Context menu state for banner releases
  let menuOpen = $state(false);
  let menuX = $state(0);
  let menuY = $state(0);
  let menuBanner = $state<OverviewBanner | null>(null);
  let copiedId = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let favoriteByRelease = $state<Record<number, boolean>>({});
  let statusByRelease = $state<Record<number, ReleaseMenuListStatus | null>>({});
  const fetchedReleaseMeta = new Set<number>();

  const count = $derived(items.length);
  const activeBanner = $derived(items[activeIndex] ?? null);
  const paused = $derived(hovered || tabHidden || menuOpen || count <= 1);

  const overrideById = $derived.by(() => {
    const map = new Map<number, OverviewOverride>();
    for (const row of overrides) map.set(row.bannerId, row);
    return map;
  });

  function resolveBannerImage(banner: OverviewBanner | null): string {
    if (!banner) return '';
    const customBg = resolveCustomBgUrl(overrideById.get(banner.id) ?? null);
    return customBg || banner.image || '';
  }

  function resolveBannerAnimation(banner: OverviewBanner | null): string {
    if (!banner) return '';
    const customBg = resolveCustomBgUrl(overrideById.get(banner.id) ?? null);
    if (customBg) return '';
    return import.meta.env.VITE_TV_MODE === '1' ? '' : banner.imageAnimation || '';
  }

  const activeImage = $derived(resolveBannerImage(activeBanner));
  const prevImage = $derived(resolveBannerImage(prevBanner));
  const activeAnim = $derived(resolveBannerAnimation(activeBanner));
  const activeReleaseId = $derived(activeBanner ? parseBannerReleaseId(activeBanner) : null);
  const counterText = $derived(
    count > 0 ? `${String(activeIndex + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}` : '',
  );

  /** Цикличное окно из 5 карточек: активная всегда сверху, за 16-й сразу идут 1, 2, 3… */
  const queueEntries = $derived.by(() => {
    if (count === 0) return [] as Array<{ banner: OverviewBanner; index: number }>;
    const size = Math.min(count, VISIBLE_QUEUE);
    const result: Array<{ banner: OverviewBanner; index: number }> = [];
    for (let i = 0; i < size; i++) {
      const idx = (activeIndex + i) % count;
      const banner = items[idx];
      if (banner) result.push({ banner, index: idx });
    }
    return result;
  });

  function mapProfileListStatus(raw: unknown): ReleaseMenuListStatus | null {
    const n = Number(raw ?? 0);
    if (n === 1) return 'watching';
    if (n === 2) return 'planned';
    if (n === 3) return 'completed';
    if (n === 4) return 'on_hold';
    if (n === 5) return 'dropped';
    return null;
  }

  async function hydrateReleaseMeta(releaseId: number) {
    if (!releaseId || fetchedReleaseMeta.has(releaseId) || !window.anixApi?.release?.info) return;
    fetchedReleaseMeta.add(releaseId);
    try {
      const data = (await window.anixApi.release.info(releaseId, false)) as {
        release?: {
          is_favorite?: boolean;
          isFavorite?: boolean;
          profile_list_status?: number;
        };
      } | null;
      const rel = data?.release;
      if (!rel) return;
      if (!(releaseId in favoriteByRelease)) {
        favoriteByRelease = {
          ...favoriteByRelease,
          [releaseId]: Boolean(rel.is_favorite ?? rel.isFavorite),
        };
      }
      if (!(releaseId in statusByRelease)) {
        statusByRelease = {
          ...statusByRelease,
          [releaseId]: mapProfileListStatus(rel.profile_list_status),
        };
      }
    } catch {
      fetchedReleaseMeta.delete(releaseId);
    }
  }

  const menuReleaseId = $derived(menuBanner ? parseBannerReleaseId(menuBanner) : null);

  const menuItems = $derived.by((): UiV2PopupMenuItem[] => {
    if (!menuBanner || !menuReleaseId) return [];
    const listStatus = resolveReleaseListStatus(
      $releaseListStatusOverrides,
      menuReleaseId,
      statusByRelease[menuReleaseId] ?? null,
    );
    return buildReleaseDefaultMenuItems({
      isFavorite: !!favoriteByRelease[menuReleaseId],
      listStatus,
      releaseId: menuReleaseId,
      title: menuBanner.title || '',
      copiedId,
    });
  });

  function openContextMenu(banner: OverviewBanner, x: number, y: number) {
    const rid = parseBannerReleaseId(banner);
    if (!rid) return;
    menuBanner = banner;
    menuX = x;
    menuY = y;
    menuOpen = true;
    void hydrateReleaseMeta(rid);
  }

  function onBannerContextMenu(banner: OverviewBanner, e: MouseEvent) {
    const rid = parseBannerReleaseId(banner);
    if (!rid) return;
    e.preventDefault();
    e.stopPropagation();
    openContextMenu(banner, e.clientX, e.clientY);
  }

  function onMoreClick(banner: OverviewBanner, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget as HTMLElement;
    const rect = btn.getBoundingClientRect();
    openContextMenu(banner, rect.right, rect.bottom + 6);
  }

  function markCopied(id: string) {
    copiedId = id;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedId === id) copiedId = null;
      copyTimer = null;
    }, 1400);
  }

  async function handleMenuSelect(id: string) {
    const banner = menuBanner;
    const rid = menuReleaseId;
    if (!banner || !rid) return;

    if (id === 'favorite') {
      if (!requireAuth()) return;
      const next = !favoriteByRelease[rid];
      favoriteByRelease = { ...favoriteByRelease, [rid]: next };
      const api = window.anixApi;
      if (api) {
        (next ? api.release.addFavorite(rid) : api.release.removeFavorite(rid))
          .then(() => notifyFavoritesChanged({ releaseId: rid, favorited: next }))
          .catch(() => {
            favoriteByRelease = { ...favoriteByRelease, [rid]: !next };
          });
      }
      return;
    }

    if (id === 'status-none') {
      if (!requireAuth()) return;
      const prev = resolveReleaseListStatus($releaseListStatusOverrides, rid, statusByRelease[rid] ?? null);
      statusByRelease = { ...statusByRelease, [rid]: null };
      applyReleaseListStatus(rid, null, prev).catch(() => {});
      return;
    }

    const statusMatch = /^status-(watching|planned|completed|dropped|on_hold)$/.exec(id);
    if (statusMatch) {
      if (!requireAuth()) return;
      const next = statusMatch[1] as ReleaseMenuListStatus;
      const prev = resolveReleaseListStatus($releaseListStatusOverrides, rid, statusByRelease[rid] ?? null);
      statusByRelease = { ...statusByRelease, [rid]: next };
      applyReleaseListStatus(rid, next, prev).catch(() => {});
      return;
    }

    if (id === 'copy-link') {
      const ok = await copyTextToClipboard(releasePublicUrl(rid));
      if (ok) {
        markCopied('copy-link');
        showToast('Ссылка скопирована');
      }
      return;
    }

    if (id === 'copy-title' || id === 'copy-title-ru') {
      const title = banner.title.trim();
      if (title) {
        const ok = await copyTextToClipboard(title);
        if (ok) {
          markCopied(id === 'copy-title' ? 'copy-title-ru' : id);
          showToast('Название скопировано');
        }
      }
    }
  }

  function goTo(index: number, explicitDir?: 1 | -1) {
    if (count === 0) return;
    const next = ((index % count) + count) % count;
    if (next === activeIndex) {
      elapsedMs = 0;
      progress = 0;
      lastTickTs = performance.now();
      return;
    }
    const outgoing = items[activeIndex] ?? null;
    if (explicitDir) {
      slideDir = explicitDir;
    } else {
      const fwdDist = (next - activeIndex + count) % count;
      slideDir = fwdDist <= count / 2 ? 1 : -1;
    }
    prevBanner = import.meta.env.VITE_TV_MODE === '1' ? null : outgoing;
    if (fadeTimer) clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => {
      prevBanner = null;
      fadeTimer = null;
    }, CROSSFADE_MS);

    activeIndex = next;
    elapsedMs = 0;
    progress = 0;
    lastTickTs = performance.now();
    onActiveIndexChange?.(next);
  }

  function goNext(e?: MouseEvent) {
    e?.stopPropagation();
    goTo(activeIndex + 1, 1);
  }

  function goPrev(e?: MouseEvent) {
    e?.stopPropagation();
    goTo(activeIndex - 1, -1);
  }

  function openBanner(banner: OverviewBanner) {
    const action = banner.action.trim();
    if (!action) return;

    if (banner.type === 1) {
      const id = parseInt(action, 10);
      if (id) navigate(`/release/${id}`);
      return;
    }
    if (banner.type === 2) {
      requestOpenExternal(action);
      return;
    }
    if (banner.type === 3) {
      const id = parseInt(action, 10);
      if (id) navigate(`/collection/${id}`);
      return;
    }
    const fallbackId = parseBannerReleaseId(banner);
    if (fallbackId) navigate(`/release/${fallbackId}`);
  }

  function watchBanner(banner: OverviewBanner, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const id = parseBannerReleaseId(banner);
    if (!id) {
      openBanner(banner);
      return;
    }
    openWatchModal(id, banner.title || 'Просмотр');
  }

  function onCardKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    }
  }

  function stopRaf() {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function tick(now: number) {
    if (paused || count <= 1) {
      lastTickTs = now;
      rafId = null;
      return;
    }
    if (lastTickTs > 0) {
      elapsedMs += Math.min(now - lastTickTs, 250);
    }
    lastTickTs = now;

    if (elapsedMs >= SLIDE_DURATION_MS) {
      goTo(activeIndex + 1, 1);
    } else {
      progress = Math.min(1, elapsedMs / SLIDE_DURATION_MS);
    }
    rafId = requestAnimationFrame(tick);
  }

  function startRaf() {
    if (import.meta.env.VITE_TV_MODE === '1') return;
    if (rafId != null || paused || count <= 1) return;
    lastTickTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  $effect(() => {
    if (count > 0 && !initialApplied) {
      initialApplied = true;
      const clamped = ((initialActiveIndex % count) + count) % count;
      untrack(() => {
        activeIndex = clamped;
        elapsedMs = 0;
        progress = 0;
      });
    } else if (activeIndex >= count && count > 0) {
      activeIndex = 0;
    }
  });

  $effect(() => {
    if (count <= 1) return;
    const nextIdx = (activeIndex + 1) % count;
    const prevIdx = (activeIndex - 1 + count) % count;
    for (const idx of [nextIdx, prevIdx]) {
      const url = resolveBannerImage(items[idx] ?? null);
      if (url) {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      }
    }
  });

  $effect(() => {
    if (paused) {
      stopRaf();
    } else {
      startRaf();
    }
  });

  function onVisibilityChange() {
    tabHidden = document.hidden;
  }

  onMount(() => {
    tabHidden = document.hidden;
    document.addEventListener('visibilitychange', onVisibilityChange);
  });

  onDestroy(() => {
    stopRaf();
    if (fadeTimer) clearTimeout(fadeTimer);
    if (copyTimer) clearTimeout(copyTimer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  });
</script>

{#if activeBanner}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="overview-spotlight"
    class:overview-spotlight--single={count <= 1}
    role="region"
    aria-roledescription="carousel"
    aria-label="Подборка баннеров"
    onmouseenter={() => { hovered = true; }}
    onmouseleave={() => { hovered = false; }}
    onkeydown={onCardKeydown}
  >
    <div
      class="overview-spotlight__main"
      role="group"
      oncontextmenu={(e) => onBannerContextMenu(activeBanner, e)}
    >
      <button
        type="button"
        class="overview-spotlight__media-btn"
        aria-label={`Открыть «${activeBanner.title || 'баннер'}»`}
        onclick={() => openBanner(activeBanner)}
      >
        {#if prevBanner && prevImage}
          <span class="overview-spotlight__media overview-spotlight__media--out" aria-hidden="true">
            <img class="overview-spotlight__img" src={prevImage} alt="" decoding="async" />
          </span>
        {/if}

        {#key activeBanner.id}
          <span
            class="overview-spotlight__media overview-spotlight__media--in"
            class:overview-spotlight__media--in-prev={slideDir === -1}
          >
            {#if activeImage}
              <img
                class="overview-spotlight__img"
                src={activeImage}
                alt=""
                decoding="async"
                fetchpriority="high"
              />
            {:else}
              <span class="overview-spotlight__placeholder"></span>
            {/if}
            {#if activeAnim}
              <AnimatedMediaOverlay src={activeAnim} class="overview-spotlight__anim" />
            {/if}
          </span>
        {/key}
      </button>

      <div class="overview-spotlight__caption">
        {#key activeBanner.id}
          <div class="overview-spotlight__copy">
            {#if activeBanner.title}
              <h2 class="overview-spotlight__title">{activeBanner.title}</h2>
            {/if}
            {#if activeBanner.description}
              <p class="overview-spotlight__desc">{activeBanner.description}</p>
            {/if}
          </div>
        {/key}

        <div class="overview-spotlight__actions">
          {#if activeReleaseId}
            <button
              type="button"
              class="overview-spotlight__btn overview-spotlight__btn--primary"
              onclick={(e) => watchBanner(activeBanner, e)}
            >
              <span class="overview-spotlight__btn-icon" aria-hidden="true">{@html iconPlay(13)}</span>
              <span>Смотреть</span>
            </button>
          {/if}
          <button
            type="button"
            class="overview-spotlight__btn overview-spotlight__btn--ghost"
            onclick={() => openBanner(activeBanner)}
          >
            Подробнее
          </button>
          {#if activeReleaseId}
            <button
              type="button"
              class="overview-spotlight__btn overview-spotlight__btn--icon"
              aria-label="Опции релиза"
              aria-haspopup="menu"
              aria-expanded={menuOpen && menuBanner?.id === activeBanner.id}
              onclick={(e) => onMoreClick(activeBanner, e)}
            >
              {@html iconMoreHorizontal(16)}
            </button>
          {/if}
        </div>
      </div>
    </div>

    {#if count > 1}
      <aside class="overview-spotlight__rail" aria-label="Список баннеров">
        <div class="overview-spotlight__rail-head">
          <span class="overview-spotlight__counter">{counterText}</span>
          <div class="overview-spotlight__nav">
            <button
              type="button"
              class="overview-spotlight__nav-btn"
              aria-label="Предыдущий баннер"
              onclick={goPrev}
            >
              {@html iconChevronLeft(15)}
            </button>
            <button
              type="button"
              class="overview-spotlight__nav-btn"
              aria-label="Следующий баннер"
              onclick={goNext}
            >
              {@html iconChevronRight(15)}
            </button>
          </div>
        </div>

        <div class="overview-spotlight__queue">
          {#each queueEntries as entry (entry.banner.id)}
            {@const isCurrent = entry.index === activeIndex}
            {@const thumb = resolveBannerImage(entry.banner)}
            <button
              type="button"
              class="overview-spotlight__qitem"
              class:overview-spotlight__qitem--active={isCurrent}
              class:overview-spotlight__qitem--menu-open={menuOpen && menuBanner?.id === entry.banner.id}
              aria-current={isCurrent ? 'true' : undefined}
              animate:flip={{ duration: 320, easing: cubicOut }}
              onclick={() => goTo(entry.index)}
              oncontextmenu={(e) => onBannerContextMenu(entry.banner, e)}
            >
              <span class="overview-spotlight__qthumb">
                {#if thumb}
                  <img src={thumb} alt="" loading="lazy" decoding="async" />
                {/if}
              </span>
              <span class="overview-spotlight__qtitle">
                {entry.banner.title || `Слайд ${entry.index + 1}`}
              </span>
              {#if isCurrent}
                <span class="overview-spotlight__qprogress" aria-hidden="true">
                  <span
                    class="overview-spotlight__qprogress-fill"
                    style:transform={`scaleX(${progress})`}
                  ></span>
                </span>
              {/if}
            </button>
          {/each}
        </div>
      </aside>
    {/if}
  </div>

  <UiV2PopupMenu
    open={menuOpen}
    x={menuX}
    y={menuY}
    items={menuItems}
    onClose={() => {
      menuOpen = false;
      menuBanner = null;
    }}
    onSelect={handleMenuSelect}
  />
{/if}
