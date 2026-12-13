<script lang="ts">
  /** Результаты поиска по фильтру (POST /filter/{page}), как FilteredFragment в Anixart. */
  import { onDestroy, onMount, untrack } from 'svelte';
  import DiscoverHero from '../components/DiscoverHero.svelte';
  import ReleaseCardsGrid from '../components/ReleaseCardsGrid.svelte';
  import ReleaseCardsGridSkeleton from '../components/ReleaseCardsGridSkeleton.svelte';
  import ReleaseFilterPanel from '../components/ReleaseFilterPanel.svelte';
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import { iconFilm, iconX } from '../components/icons';
  import { shellIconSliders } from '../components/shell-icons';
  import { isMobileMode } from '../platform/mobile';
  import { titlebarPageDock, titlebarSearchFilterAction } from '../stores/titlebar-page-dock';
  import type { ReleaseCardData } from '../types/release';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { DEFAULT_CUSTOM_FILTER, toFilterRequest, type CustomFilterStorage } from '../utils/homeCustomTab';
  import { toIpcArgs } from '../utils/ipc-args';
  import { mapReleaseRawToCard } from '../utils/release-card';
  import { describeFilter, FILTER_SEARCH_EVENT, loadSearchFilter, saveSearchFilter } from '../utils/searchFilter';

  let {
    embedded = false,
    externalFilter,
  }: {
    embedded?: boolean;
    externalFilter?: CustomFilterStorage;
  } = $props();
  let filter = $state<CustomFilterStorage>(untrack(() => externalFilter ?? loadSearchFilter()));
  let mounted = false;
  let lastExternalKey = untrack(() => JSON.stringify(externalFilter ? toFilterRequest(externalFilter) : null));
  const desktopLayout = $derived(!isMobileMode());
  let filterDrawerOpen = $state(false);
  let filterRevision = $state(0);
  let items = $state<ReleaseCardData[]>([]);
  let page = 0;
  let hasMore = true;
  let isLoading = $state(false);
  let loadState = $state<'loading' | 'ready' | 'empty' | 'error'>('loading');
  let errorMsg = $state('');
  /** Ответ на старый фильтр не должен попасть в новый список. */
  let requestSeq = 0;
  let wrapEl = $state<HTMLElement | undefined>();
  let scrollEl: HTMLElement | null = null;

  const summary = $derived(describeFilter(filter));
  const hasActiveFilters = $derived(
    Object.keys(toFilterRequest(filter)).length > 1 || filter.selected_sort !== 0,
  );

  async function loadPage() {
    if (isLoading || !hasMore || !window.anixApi) return;
    const seq = ++requestSeq;
    isLoading = true;
    const current = page;
    if (current === 0) loadState = 'loading';
    try {
      const data = await window.anixApi.release.filter(current, toIpcArgs(toFilterRequest(filter)), true) as { content?: Record<string, unknown>[] };
      if (seq !== requestSeq) return;
      const content = data?.content ?? [];
      if (!content.length) {
        hasMore = false;
        if (current === 0) loadState = 'empty';
        return;
      }
      items = [...items, ...content.map((row) => mapReleaseRawToCard(row))];
      page = current + 1;
      loadState = 'ready';
      requestAnimationFrame(checkIfNeedsMore);
    } catch (err) {
      if (seq === requestSeq && current === 0) {
        errorMsg = headlineFromLoadError(err);
        loadState = 'error';
      }
    } finally {
      if (seq === requestSeq) isLoading = false;
    }
  }

  function checkIfNeedsMore() {
    if (!scrollEl || !hasMore || isLoading) return;
    if (scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 300) void loadPage();
  }

  function restart() {
    requestSeq += 1;
    isLoading = false;
    items = [];
    page = 0;
    hasMore = true;
    if (scrollEl) scrollEl.scrollTop = 0;
    void loadPage();
  }

  function applyFilter(next: CustomFilterStorage) {
    filter = next;
    saveSearchFilter(filter);
    restart();
  }

  function resetFilters() {
    applyFilter({ ...DEFAULT_CUSTOM_FILTER });
    filterRevision += 1;
  }

  $effect(() => {
    if (!embedded || !externalFilter) return;
    const nextKey = JSON.stringify(toFilterRequest(externalFilter));
    if (nextKey === lastExternalKey) return;
    lastExternalKey = nextKey;
    filter = externalFilter;
    if (mounted) restart();
  });

  $effect(() => {
    if (embedded && desktopLayout) return;
    if (!desktopLayout) {
      if (embedded) titlebarSearchFilterAction.set(null);
      else titlebarPageDock.set(null);
      return;
    }
    const open = filterDrawerOpen;
    const active = hasActiveFilters;
    const curSummary = summary;
    titlebarPageDock.set({
      pageTitle: 'Каталог',
      subtitle: curSummary || 'Все релизы',
      actions: [
        {
          id: 'filters',
          label: 'Фильтры',
          icon: shellIconSliders(15),
          position: 'right',
          active: open,
          accentDot: active,
          onClick: () => {
            filterDrawerOpen = !filterDrawerOpen;
          },
        },
      ],
    });
  });

  onMount(() => {
    mounted = true;
    scrollEl = wrapEl?.closest<HTMLElement>('.page__scroll') ?? document.getElementById('content');
    scrollEl?.addEventListener('scroll', checkIfNeedsMore, { passive: true });
    const refreshFilter = () => {
      if (embedded && externalFilter) return;
      filter = loadSearchFilter();
      filterRevision += 1;
      restart();
    };
    window.addEventListener(FILTER_SEARCH_EVENT, refreshFilter);
    void loadPage();
    return () => window.removeEventListener(FILTER_SEARCH_EVENT, refreshFilter);
  });

  onDestroy(() => {
    if (desktopLayout && !embedded) {
      titlebarPageDock.set(null);
    }
    requestSeq += 1;
    scrollEl?.removeEventListener('scroll', checkIfNeedsMore);
  });
</script>

<div class="filtered-catalog" class:discover-page={!embedded} class:view={!embedded} bind:this={wrapEl}>
  {#if !embedded && !desktopLayout}
    <DiscoverHero title="Результаты фильтра" subtitle={summary || 'Все релизы'} />
  {/if}

  <div class="filtered-catalog__layout">
    {#if !desktopLayout}
      <aside class="filtered-catalog__filters" aria-label="Фильтры каталога">
        {#key filterRevision}
          <ReleaseFilterPanel title="Фильтры" presentation="inline" gridLayout initial={filter} onApply={applyFilter} />
        {/key}
      </aside>
    {:else if !embedded && hasActiveFilters && summary}
      <div class="filtered-catalog__active-bar">
        <button
          type="button"
          class="filtered-catalog__active-pill"
          onclick={() => { filterDrawerOpen = true; }}
        >
          <span class="filtered-catalog__active-ic" aria-hidden="true">{@html shellIconSliders(14)}</span>
          <span class="filtered-catalog__active-text">{summary}</span>
        </button>
        <button
          type="button"
          class="filtered-catalog__reset-btn"
          aria-label="Сбросить фильтры"
          onclick={resetFilters}
        >
          {@html iconX(13)}
          <span>Сбросить</span>
        </button>
      </div>
    {/if}

    <section class="filtered-catalog__results" aria-labelledby="filtered-catalog-heading">
      {#if !desktopLayout}
        <h2 id="filtered-catalog-heading">Поиск</h2>
      {:else}
        <h2 id="filtered-catalog-heading" class="filtered-catalog__sr-heading">Поиск</h2>
      {/if}

      {#if loadState === 'loading'}
        <div class="bookmarks__grid"><ReleaseCardsGridSkeleton /></div>
      {:else if loadState === 'error'}
        <UiV2ContentRetryOverlay message={errorMsg} onRetry={restart} />
      {:else if loadState === 'empty'}
        <div class="discover-empty">
          <span class="discover-empty__icon" aria-hidden="true">{@html iconFilm(26)}</span>
          <p class="discover-empty__title">Ничего не найдено</p>
          <p class="discover-empty__text">Попробуйте убрать часть условий</p>
        </div>
      {:else}
        <div class="bookmarks__grid"><ReleaseCardsGrid {items} /></div>
        {#if isLoading}
          <div class="bookmarks__grid"><ReleaseCardsGridSkeleton count={4} /></div>
        {/if}
      {/if}
    </section>
  </div>

  {#if desktopLayout && !embedded && filterDrawerOpen}
    {#key filterRevision}
      <ReleaseFilterPanel
        title="Фильтры"
        presentation="sheet"
        initial={filter}
        onApply={(next) => {
          applyFilter(next);
          filterDrawerOpen = false;
        }}
        onClose={() => { filterDrawerOpen = false; }}
      />
    {/key}
  {/if}
</div>

<style>
  .filtered-catalog__layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: clamp(0.75rem, 2vw, 1.5rem);
    align-items: start;
  }
  :global(html.mobile-mode) .filtered-catalog:not(.view) .filtered-catalog__filters {
    padding-inline: var(--m-gutter);
  }

  .filtered-catalog__active-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .filtered-catalog__active-pill,
  .filtered-catalog__reset-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    height: 1.9rem;
    padding: 0 0.65rem;
    border: 0;
    border-radius: 8px;
    background: var(--uiv2-surface-subtle);
    color: var(--uikit-v2-text);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 550;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .filtered-catalog__active-pill:hover,
  .filtered-catalog__reset-btn:hover {
    background: var(--uiv2-hover-bg);
  }

  .filtered-catalog__active-ic {
    display: inline-flex;
    color: var(--uikit-v2-accent);
  }

  .filtered-catalog__reset-btn {
    color: var(--uiv2-fg-muted);
  }

  .filtered-catalog__sr-heading {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .filtered-catalog__results {
    min-width: 0;
  }
  :global(html.mobile-mode) .filtered-catalog:not(.view) .filtered-catalog__results > h2 {
    margin-inline: var(--m-gutter);
  }
  .filtered-catalog__results > h2 {
    margin: 0 0 0.6rem;
    font-size: 1rem;
    font-weight: 650;
  }
</style>
