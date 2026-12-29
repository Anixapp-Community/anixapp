<script lang="ts">
  import { uiDuration } from '../../utils/ui-motion';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';
  import { navigate } from '../../stores/navigation';
  import { requireAuth } from '../../stores/auth';
  import { showToast } from '../../stores/toast';
  import { handleUserProfileClick } from '../../stores/user-profile';
  import { notifyBookmarksChanged } from '../../utils/favorites-events';
  import { copyTextToClipboard } from '../../utils/release-menu';
  import type { CollectionCardData } from './CollectionCard.svelte';
  import UiBadge from '../uikit-v3/UiBadge.svelte';
  import UiIcon from '../uikit-v3/UiIcon.svelte';
  import UiIconButton from '../uikit-v3/UiIconButton.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../uikit-v3/UiPopupMenu.svelte';
  import { iconBookmark, iconCopy, iconExternalLink } from '../uikit-v3/icons';

  interface Props {
    items: CollectionCardData[];
    badgeLabel?: string;
    initialActiveIndex?: number;
    onActiveIndexChange?: (index: number) => void;
  }

  let {
    items,
    badgeLabel = 'Популярное за неделю',
    initialActiveIndex = 0,
    onActiveIndexChange,
  }: Props = $props();

  const SLIDE_DURATION_MS = 5000;
  const VISIBLE_QUEUE = 5;
  const CROSSFADE_MS = 440;

  let activeIndex = $state(0);
  let prevItem = $state<CollectionCardData | null>(null);
  let slideDir = $state<1 | -1>(1);
  let initialApplied = false;
  let progress = $state(0);
  let hovered = $state(false);
  let tabHidden = $state(false);
  let rafId: number | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let elapsedMs = 0;
  let lastTickTs = 0;

  // Favorite overrides so toggling updates UI instantly
  let favOverrides = $state<Record<number, boolean>>({});
  let favCountDelta = $state<Record<number, number>>({});

  // Context menu state
  let menuOpen = $state(false);
  let menuX = $state(0);
  let menuY = $state(0);
  let menuItem = $state<CollectionCardData | null>(null);

  const count = $derived(items.length);
  const activeItem = $derived(items[activeIndex] ?? null);
  const paused = $derived(hovered || tabHidden || menuOpen || count <= 1);
  const counterText = $derived(
    count > 0 ? `${String(activeIndex + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}` : '',
  );

  const queueEntries = $derived.by(() => {
    if (count === 0) return [] as Array<{ item: CollectionCardData; index: number }>;
    const size = Math.min(count, VISIBLE_QUEUE);
    const result: Array<{ item: CollectionCardData; index: number }> = [];
    for (let i = 0; i < size; i++) {
      const idx = (activeIndex + i) % count;
      const item = items[idx];
      if (item) result.push({ item, index: idx });
    }
    return result;
  });

  function isFav(item: CollectionCardData | null): boolean {
    if (!item) return false;
    return item.id in favOverrides ? favOverrides[item.id] : Boolean(item.isFavorite);
  }

  function favCountOf(item: CollectionCardData | null): number {
    if (!item) return 0;
    const base = item.favoritesCount ?? 0;
    return Math.max(0, base + (favCountDelta[item.id] ?? 0));
  }

  function formatCompact(n?: number | null): string {
    const val = Math.max(0, Math.floor(n ?? 0));
    if (val >= 1000) return `${(val / 1000).toFixed(val >= 10000 ? 0 : 1).replace(/\.0$/, '')}K`;
    return String(val);
  }

  function releaseCountLabel(n?: number | null): string {
    const val = Math.max(0, Math.floor(n ?? 0));
    const m10 = val % 10;
    const m100 = val % 100;
    const word = m10 === 1 && m100 !== 11 ? 'релиз'
      : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? 'релиза'
        : 'релизов';
    return `${val} ${word}`;
  }

  function openCollection(item: CollectionCardData | null) {
    if (!item?.id) return;
    navigate(`/collection/${item.id}`);
  }

  function toggleFavorite(item: CollectionCardData | null) {
    if (!item?.id) return;
    if (!requireAuth()) return;
    const api = window.anixApi;
    if (!api?.collection) return;
    const prev = isFav(item);
    const next = !prev;
    favOverrides = { ...favOverrides, [item.id]: next };
    favCountDelta = {
      ...favCountDelta,
      [item.id]: (favCountDelta[item.id] ?? 0) + (next ? 1 : -1),
    };
    (next ? api.collection.addFavorite(item.id) : api.collection.removeFavorite(item.id))
      .then(() => {
        notifyBookmarksChanged({ kind: 'collections' });
        showToast(next ? 'Коллекция добавлена в избранное' : 'Убрано из избранного', 'ok', 2000);
      })
      .catch(() => {
        favOverrides = { ...favOverrides, [item.id]: prev };
        favCountDelta = {
          ...favCountDelta,
          [item.id]: (favCountDelta[item.id] ?? 0) + (next ? -1 : 1),
        };
        showToast('Не удалось обновить избранное', 'err', 2200);
      });
  }

  function openContextMenu(item: CollectionCardData | null, e: MouseEvent) {
    if (!item) return;
    e.preventDefault();
    e.stopPropagation();
    menuItem = item;
    menuX = e.clientX;
    menuY = e.clientY;
    menuOpen = true;
  }

  function openMoreMenu(e: MouseEvent) {
    if (!activeItem) return;
    e.stopPropagation();
    const btn = e.currentTarget as HTMLElement | null;
    const rect = btn?.getBoundingClientRect();
    menuItem = activeItem;
    menuX = rect ? rect.right : e.clientX;
    menuY = rect ? rect.bottom + 6 : e.clientY;
    menuOpen = true;
  }

  const menuItems = $derived.by((): UiPopupMenuItem[] => {
    const it = menuItem;
    if (!it) return [];
    const fav = isFav(it);
    return [
      {
        id: 'open',
        label: 'Открыть коллекцию',
        icon: iconExternalLink(16),
      },
      {
        id: 'fav',
        label: fav ? 'Убрать из избранного' : 'В избранное',
        icon: iconBookmark(16),
      },
      {
        id: 'copy-link',
        label: 'Копировать ссылку',
        icon: iconCopy(16),
        dividerBefore: true,
      },
    ];
  });

  async function handleMenuSelect(id: string) {
    const it = menuItem;
    menuOpen = false;
    if (!it) return;
    if (id === 'open') {
      openCollection(it);
    } else if (id === 'fav') {
      toggleFavorite(it);
    } else if (id === 'copy-link') {
      const ok = await copyTextToClipboard(`https://anixart.tv/collection/${it.id}`);
      showToast(ok ? 'Ссылка скопирована' : 'Не удалось скопировать', ok ? 'ok' : 'err', 2000);
    }
  }

  function goTo(index: number, dir?: 1 | -1) {
    if (count === 0) return;
    const wrapped = ((index % count) + count) % count;
    if (wrapped === activeIndex) {
      elapsedMs = 0;
      progress = 0;
      lastTickTs = performance.now();
      return;
    }
    const current = items[activeIndex] ?? null;
    if (dir != null) {
      slideDir = dir;
    } else {
      const forwardDist = (wrapped - activeIndex + count) % count;
      const backwardDist = (activeIndex - wrapped + count) % count;
      slideDir = forwardDist <= backwardDist ? 1 : -1;
    }
    prevItem = current;
    if (fadeTimer) clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => {
      prevItem = null;
      fadeTimer = null;
    }, CROSSFADE_MS);

    activeIndex = wrapped;
    elapsedMs = 0;
    progress = 0;
    lastTickTs = performance.now();
    onActiveIndexChange?.(wrapped);
  }

  function step(delta: 1 | -1) {
    goTo(activeIndex + delta, delta);
  }

  function stopLoop() {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function startLoop() {
    if (import.meta.env.VITE_TV_MODE === '1') return;
    stopLoop();
    if (paused) return;
    lastTickTs = performance.now();
    const tick = (now: number) => {
      if (paused) {
        rafId = null;
        return;
      }
      const dt = Math.min(250, Math.max(0, now - lastTickTs));
      lastTickTs = now;
      elapsedMs += dt;
      if (elapsedMs >= SLIDE_DURATION_MS) {
        step(1);
      } else {
        progress = elapsedMs / SLIDE_DURATION_MS;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  $effect(() => {
    const len = items.length;
    if (len === 0) {
      activeIndex = 0;
      prevItem = null;
      elapsedMs = 0;
      progress = 0;
      return;
    }
    if (!initialApplied) {
      initialApplied = true;
      activeIndex = Math.max(0, Math.min(initialActiveIndex, len - 1));
    } else if (activeIndex >= len) {
      activeIndex = 0;
    }
  });

  $effect(() => {
    const isPaused = paused;
    untrack(() => {
      if (isPaused) stopLoop();
      else startLoop();
    });
  });

  onMount(() => {
    const onVis = () => {
      tabHidden = document.hidden;
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
    };
  });

  onDestroy(() => {
    stopLoop();
    if (fadeTimer) clearTimeout(fadeTimer);
  });

  function onStageKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    }
  }
</script>

{#if activeItem}
  {@const activeFav = isFav(activeItem)}
  {@const releaseCount = activeItem.releaseCount ?? activeItem.bookmarksCount ?? 0}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <section
    class="overview-spotlight collections-spotlight"
    class:overview-spotlight--single={count <= 1}
    aria-label={badgeLabel}
    onmouseenter={() => { hovered = true; }}
    onmouseleave={() => { hovered = false; }}
    onkeydown={onStageKeydown}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="overview-spotlight__main"
      oncontextmenu={(e) => openContextMenu(activeItem, e)}
    >
      <button
        type="button"
        class="overview-spotlight__media-btn"
        onclick={() => openCollection(activeItem)}
        aria-label={`Открыть коллекцию «${activeItem.title}»`}
      >
        {#if prevItem && prevItem.id !== activeItem.id}
          <span class="overview-spotlight__media overview-spotlight__media--out" aria-hidden="true">
            {#if prevItem.image}
              <img class="overview-spotlight__img" src={prevItem.image} alt="" decoding="async" />
            {:else}
              <span class="overview-spotlight__placeholder"></span>
            {/if}
          </span>
        {/if}

        {#key activeItem.id}
          <span
            class="overview-spotlight__media overview-spotlight__media--in"
            class:overview-spotlight__media--in-prev={slideDir === -1}
          >
            {#if activeItem.image}
              <img
                class="overview-spotlight__img"
                src={activeItem.image}
                alt={activeItem.title}
                decoding="async"
                fetchpriority="high"
              />
            {:else}
              <span class="overview-spotlight__placeholder"></span>
            {/if}
          </span>
        {/key}

        <UiBadge class="collections-spotlight__pill collections-spotlight__pill--tag" aria-hidden="true">
          <span class="collections-spotlight__pill-ic"><UiIcon name="flame" size={13} /></span>
          <span>{badgeLabel}</span>
        </UiBadge>

        <UiBadge class="collections-spotlight__pill collections-spotlight__pill--stats" aria-hidden="true">
          <span>{releaseCountLabel(releaseCount)}</span>
          {#if favCountOf(activeItem) > 0}
            <span class="collections-spotlight__pill-dot">·</span>
            <span class="collections-spotlight__pill-stat">
              <UiIcon name="bookmark" size={12} />
              {formatCompact(favCountOf(activeItem))}
            </span>
          {/if}
          {#if (activeItem.commentCount ?? 0) > 0}
            <span class="collections-spotlight__pill-dot">·</span>
            <span class="collections-spotlight__pill-stat">
              <UiIcon name="message-circle" size={12} />
              {formatCompact(activeItem.commentCount)}
            </span>
          {/if}
        </UiBadge>
      </button>

      <div class="overview-spotlight__caption">
        {#key activeItem.id}
          <div class="overview-spotlight__copy">
            <h2 class="overview-spotlight__title">{activeItem.title}</h2>
            <div class="collections-spotlight__sub">
              {#if activeItem.creatorLogin}
                {#if activeItem.creatorId && activeItem.creatorId > 0}
                  <button
                    type="button"
                    class="collections-spotlight__author collections-spotlight__author--clickable"
                    aria-label={`Профиль ${activeItem.creatorLogin}`}
                    onclick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleUserProfileClick(activeItem.creatorId, e);
                    }}
                  >
                    {#if activeItem.creatorAvatar}
                      <img class="collections-spotlight__avatar" src={activeItem.creatorAvatar} alt="" loading="lazy" />
                    {/if}
                    <span>{activeItem.creatorLogin}</span>
                  </button>
                {:else}
                  <span class="collections-spotlight__author">
                    {#if activeItem.creatorAvatar}
                      <img class="collections-spotlight__avatar" src={activeItem.creatorAvatar} alt="" loading="lazy" />
                    {/if}
                    <span>{activeItem.creatorLogin}</span>
                  </span>
                {/if}
              {/if}
              {#if activeItem.description}
                {#if activeItem.creatorLogin}<span class="collections-spotlight__sep" aria-hidden="true">·</span>{/if}
                <span class="collections-spotlight__desc">{activeItem.description}</span>
              {/if}
            </div>
          </div>
        {/key}

        <div class="overview-spotlight__actions">
          <button
            type="button"
            class="overview-spotlight__btn overview-spotlight__btn--primary"
            onclick={() => openCollection(activeItem)}
          >
            <span>Открыть</span>
          </button>
          <button
            type="button"
            class="overview-spotlight__btn overview-spotlight__btn--ghost"
            class:collections-spotlight__btn--fav-on={activeFav}
            aria-pressed={activeFav}
            onclick={() => toggleFavorite(activeItem)}
          >
            <span class="overview-spotlight__btn-icon" aria-hidden="true"><UiIcon name="bookmark" size={14} active={activeFav} /></span>
            <span>{activeFav ? 'В избранном' : 'В избранное'}</span>
          </button>
          <UiIconButton
            size="sm"
            class="overview-spotlight__btn overview-spotlight__btn--icon"
            label="Действия с коллекцией"
            ariaHaspopup="menu"
            ariaExpanded={menuOpen && menuItem?.id === activeItem.id}
            title="Действия"
            onclick={openMoreMenu}
          >
            <UiIcon name="more-horizontal" size={15} />
          </UiIconButton>
        </div>
      </div>
    </div>

    {#if count > 1}
      <div class="overview-spotlight__rail" role="tablist" aria-label="Популярные коллекции недели">
        <div class="overview-spotlight__rail-head">
          <span class="overview-spotlight__counter">{counterText}</span>
          <div class="overview-spotlight__nav">
            <UiIconButton
              size="sm"
              class="overview-spotlight__nav-btn"
              label="Предыдущая коллекция"
              onclick={() => step(-1)}
            >
              <UiIcon name="chevron-left" size={15} />
            </UiIconButton>
            <UiIconButton
              size="sm"
              class="overview-spotlight__nav-btn"
              label="Следующая коллекция"
              onclick={() => step(1)}
            >
              <UiIcon name="chevron-right" size={15} />
            </UiIconButton>
          </div>
        </div>

        <div class="overview-spotlight__queue">
          {#each queueEntries as entry (entry.item.id)}
            {@const isCurrent = entry.index === activeIndex}
            <button
              type="button"
              role="tab"
              aria-selected={isCurrent}
              class="overview-spotlight__qitem"
              class:overview-spotlight__qitem--active={isCurrent}
              animate:flip={{ duration: uiDuration(360), easing: cubicOut }}
              onclick={() => goTo(entry.index)}
              oncontextmenu={(e) => openContextMenu(entry.item, e)}
            >
              <span class="overview-spotlight__qthumb" aria-hidden="true">
                {#if entry.item.image}
                  <img src={entry.item.image} alt="" loading="lazy" decoding="async" />
                {/if}
              </span>
              <span class="collections-spotlight__item-copy">
                <span class="overview-spotlight__qtitle">{entry.item.title}</span>
                <span class="collections-spotlight__item-meta">
                  {releaseCountLabel(entry.item.releaseCount ?? entry.item.bookmarksCount ?? 0)}
                </span>
              </span>
              {#if isCurrent}
                <span class="overview-spotlight__qprogress" aria-hidden="true">
                  <span
                    class="overview-spotlight__qprogress-fill"
                    style={`transform: scaleX(${progress.toFixed(4)})`}
                  ></span>
                </span>
              {/if}
            </button>
          {/each}
        </div>
      </div>
    {/if}
  </section>

  <UiPopupMenu
    open={menuOpen}
    x={menuX}
    y={menuY}
    align="right"
    items={menuItems}
    onSelect={(id) => void handleMenuSelect(id)}
    onClose={() => { menuOpen = false; }}
  />
{/if}
