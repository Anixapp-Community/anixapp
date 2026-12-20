<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { isMobileMode } from '../platform/mobile';
  import { getCardLayout, type CardLayout } from '../prefs';
  import { segmentedGrid } from '../utils/segmented-grid';
  import ReleaseCardUiV2 from '../components/ReleaseCardUiV2.svelte';
  import ReleaseCardsGridSkeleton from '../components/ReleaseCardsGridSkeleton.svelte';
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import type { ReleaseCardData } from '../types/release';
  import { mapReleaseRawToCard } from '../utils/release-card';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { infiniteScroll } from '../actions/infiniteScroll';
  import { titlebarPageDock } from '../stores/titlebar-page-dock';

  function mapReleaseToCardData(raw: Record<string, unknown>): ReleaseCardData {
    return {
      ...mapReleaseRawToCard(raw),
      myVote: typeof raw.your_vote === 'number' ? raw.your_vote : undefined,
    };
  }

  let cardLayout = $state<CardLayout>(getCardLayout());
  let items = $state<ReleaseCardData[]>([]);
  let page = $state(0);
  let loading = $state(false);
  let hasMore = $state(true);
  let loadState = $state<'loading' | 'error' | 'empty' | 'ready'>('loading');
  let errorMsg = $state('');

  function handleCardLayoutChanged(e: Event) {
    const next = (e as CustomEvent<CardLayout>).detail;
    if (next === 'mini' || next === 'wide' || next === 'list') {
      cardLayout = next;
    } else {
      cardLayout = getCardLayout();
    }
  }

  $effect(() => {
    if (isMobileMode()) return;
    if (loadState === 'loading') {
      titlebarPageDock.set({ pageTitle: 'Смотрят сейчас', loading: true });
    } else {
      titlebarPageDock.set({
        pageTitle: 'Смотрят сейчас',
        subtitle: items.length > 0 ? `${items.length}` : undefined,
      });
    }
    return () => {
      titlebarPageDock.set(null);
    };
  });

  async function loadPage() {
    if (loading || !hasMore) return;
    loading = true;
    if (page === 0 && loadState !== 'error') loadState = 'loading';

    try {
      const data = (await window.anixApi!.discover.watching(page)) as {
        content?: Record<string, unknown>[];
      };
      const content = Array.isArray(data?.content) ? data.content : [];

      if (!content.length) {
        if (page === 0) loadState = 'empty';
        hasMore = false;
        return;
      }

      const seen = new Set(items.map((it) => it.id));
      const next = content
        .map((raw) => mapReleaseToCardData(raw))
        .filter((it) => it.id > 0 && !seen.has(it.id));

      if (!next.length) {
        hasMore = false;
        if (page === 0) loadState = 'empty';
        return;
      }

      items = [...items, ...next];
      page += 1;
      hasMore = content.length > 0;
      loadState = 'ready';
    } catch (err) {
      errorMsg = headlineFromLoadError(err);
      if (page === 0) loadState = 'error';
      hasMore = false;
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    window.addEventListener('anix:cardLayoutChanged', handleCardLayoutChanged);
    if (!window.anixApi?.discover?.watching) {
      errorMsg = 'API доступно только в приложении.';
      loadState = 'error';
      return;
    }
    void loadPage();
  });

  onDestroy(() => {
    window.removeEventListener('anix:cardLayoutChanged', handleCardLayoutChanged);
  });
</script>

<div class="view view-watching-now discover-page">
  {#if isMobileMode()}
    <div class="view-header">
      <h1 class="view-header__title">Смотрят сейчас</h1>
    </div>
  {/if}

  {#if loadState === 'loading' && items.length === 0}
    <ReleaseCardsGridSkeleton count={cardLayout === 'mini' ? 18 : 6} />
  {:else if loadState === 'error'}
    <UiV2ContentRetryOverlay message={errorMsg} onRetry={() => { hasMore = true; page = 0; void loadPage(); }} />
  {:else if loadState === 'empty'}
    <p class="discover-empty__title" style="text-align:center; padding: 2rem 1rem;">Сейчас нет популярных релизов.</p>
  {:else}
    {#if cardLayout === 'mini'}
      <div class="release-cards-grid-root release-cards-grid" use:segmentedGrid={true}>
        {#each items as item (item.id)}
          <ReleaseCardUiV2 data={item} variant="vertical" />
        {/each}
      </div>
    {:else}
      <div class="release-cards-grid-root release-cards-grid-root--wide">
        {#each items as item (item.id)}
          <ReleaseCardUiV2 data={item} variant="horizontal" compact />
        {/each}
      </div>
    {/if}
    {#if hasMore}
      {#key items.length}
        <div
          class="related__sentinel"
          aria-hidden="true"
          use:infiniteScroll={{ onLoad: () => void loadPage(), rootMargin: '400px' }}
        ></div>
      {/key}
    {/if}
    {#if loading}
      <ReleaseCardsGridSkeleton count={cardLayout === 'mini' ? 6 : 2} className="popular-grid-more" />
    {/if}
  {/if}
</div>
