<script lang="ts">
  import { isMobileMode } from "../platform/mobile";
  import RelatedReleaseRow from "../components/RelatedReleaseRow.svelte";
  import UiV2ContentRetryOverlay from '../components/uikit-v2/UiV2ContentRetryOverlay.svelte';
  import { onMount, tick } from 'svelte';
  import { getSearchParams } from '../router';
  import type { ReleaseCardData } from '../types/release';
  import { mapReleaseRawToCard } from '../utils/release-card';
  import { resolveCdnAssetUrl } from '../utils/posterUrl';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import { infiniteScroll } from '../actions/infiniteScroll';
  import { titlebarPageDock } from '../stores/titlebar-page-dock';

  interface Props {
    /** Franchise related id (GET /related/{id}/{page}) */
    id: number;
  }

  interface RelatedHeroInfo {
    name: string;
    description: string;
    image: string;
    releaseCount: number;
  }

  let { id }: Props = $props();

  let currentReleaseId = $state<number | undefined>(undefined);

  $effect(() => {
    id;
    const from = getSearchParams().get('from');
    const parsed = from ? parseInt(from, 10) : NaN;
    currentReleaseId = Number.isFinite(parsed) ? parsed : undefined;
  });

  function mapReleaseToCardData(raw: Record<string, unknown>): ReleaseCardData {
    return {
      ...mapReleaseRawToCard(raw),
      myVote: typeof raw.your_vote === 'number' ? raw.your_vote : undefined,
    };
  }

  function extractRelatedInfo(data: any, content: any[]): RelatedHeroInfo | null {
    const rel = data?.related ?? content.find((row) => row?.related && typeof row.related === 'object')?.related;
    if (!rel || typeof rel !== 'object') return null;
    const name = String(rel.name_ru || rel.name || '').trim();
    const description = String(rel.description || '').trim();
    const rawImg = typeof rel.image === 'string' && rel.image.trim() ? rel.image.trim() : '';
    const image = rawImg ? resolveCdnAssetUrl(rawImg) : '';
    const releaseCount = Number(rel.release_count ?? data?.total_count ?? 0) || 0;
    if (!name && !description && !image) return null;
    return { name, description, image, releaseCount };
  }

  function releaseCountWord(n: number): string {
    const tens = n % 100;
    const ones = n % 10;
    if (tens >= 11 && tens <= 14) return 'релизов';
    if (ones === 1) return 'релиз';
    return ones >= 2 && ones <= 4 ? 'релиза' : 'релизов';
  }

  let items = $state<ReleaseCardData[]>([]);
  let hero = $state<RelatedHeroInfo | null>(null);
  let page = $state(0);
  let loading = $state(false);
  let hasMore = $state(true);
  let loadState = $state<'loading' | 'error' | 'empty' | 'ready'>('loading');
  let errorMsg = $state('');
  let wrapEl: HTMLElement | undefined = $state();

  let currentRowEl = $state<HTMLElement | undefined>();

  $effect(() => {
    if (isMobileMode()) return;
    if (loadState === 'loading') {
      titlebarPageDock.set({ pageTitle: 'Загрузка связанных релизов', loading: true });
    } else {
      const count = hero?.releaseCount || items.length;
      titlebarPageDock.set({
        pageTitle: hero?.name || 'Связанные релизы',
        subtitle: count > 0 ? `${count} ${releaseCountWord(count)}` : undefined,
      });
    }
    return () => {
      titlebarPageDock.set(null);
    };
  });

  function relatedRowRef(node: HTMLElement, isCurrent: boolean) {
    function apply(active: boolean) {
      if (active) currentRowEl = node;
      else if (currentRowEl === node) currentRowEl = undefined;
    }

    apply(isCurrent);

    return {
      update(active: boolean) {
        apply(active);
      },
      destroy() {
        if (currentRowEl === node) currentRowEl = undefined;
      },
    };
  }

  async function loadPage() {
    if (loading || !hasMore) return;
    loading = true;
    if (page === 0 && loadState !== 'error') loadState = 'loading';

    try {
      const data = await window.anixApi!.release.related(id, page) as any;
      const content = (data?.content ?? data?.releases ?? []) as any[];

      if (!hero) {
        const extracted = extractRelatedInfo(data, content);
        if (extracted) hero = extracted;
      }

      if (!content.length) {
        if (page === 0) loadState = 'empty';
        hasMore = false;
        loading = false;
        return;
      }

      items = [...items, ...content.map((raw: any) => mapReleaseToCardData(raw as Record<string, unknown>))];
      page += 1;
      hasMore = !!content.length;
      loadState = 'ready';
    } catch (err) {
      errorMsg = headlineFromLoadError(err);
      loadState = 'error';
    } finally {
      loading = false;
    }
  }

  /** Сколько страниц догружать подряд, чтобы найти релиз, с которого пришли (у длинных франшиз он не на первой). */
  const MAX_PAGES_TO_FIND_CURRENT = 10;

  /** Догружаем страницы до текущего релиза и прокручиваем к нему — иначе его подсветку просто не видно. */
  async function revealCurrent() {
    if (currentReleaseId == null) return;
    let guard = 0;
    while (!items.some((it) => it.id === currentReleaseId) && hasMore && loadState === 'ready' && guard < MAX_PAGES_TO_FIND_CURRENT) {
      guard += 1;
      await loadPage();
    }
    await tick();
    currentRowEl?.scrollIntoView({ block: 'center' });
  }

  onMount(() => {
    if (!window.anixApi) {
      errorMsg = 'API доступно только в приложении.';
      loadState = 'error';
      return;
    }
    void loadPage().then(revealCurrent);
  });
</script>

<div class="view view-related" bind:this={wrapEl}>
  {#if isMobileMode()}
    <div class="view-header">
      <h1 class="view-header__title">{hero?.name || 'Связанные релизы'}</h1>
    </div>
  {/if}

  {#if loadState === 'ready' && hero && (hero.image || hero.description)}
    <header class="related-hero" class:related-hero--with-cover={!!hero.image}>
      {#if hero.image}
        <div class="related-hero__cover" aria-hidden="true">
          <img class="related-hero__cover-img" src={hero.image} alt="" loading="eager" />
          <div class="related-hero__cover-fade"></div>
        </div>
      {/if}
      <div class="related-hero__body">
        <div class="related-hero__badges">
          <span class="related-hero__badge related-hero__badge--accent">Связанные релизы</span>
          {#if hero.releaseCount > 0}
            <span class="related-hero__badge">{hero.releaseCount} {releaseCountWord(hero.releaseCount)}</span>
          {/if}
        </div>
        {#if hero.name}
          <h1 class="related-hero__title">{hero.name}</h1>
        {/if}
        {#if hero.description}
          <p class="related-hero__desc">{hero.description}</p>
        {/if}
      </div>
    </header>
  {/if}

  <div class="related__content">
    <div class="related__list">
      {#if loadState === 'loading'}
        {#if isMobileMode()}
          <div class="related__loading">Загрузка…</div>
        {/if}
      {:else if loadState === 'error'}
        <UiV2ContentRetryOverlay message={errorMsg} onRetry={() => void loadPage()} />
      {:else if loadState === 'empty'}
        <p class="related__empty">Связанных релизов не найдено.</p>
      {:else}
        {#each items as item, index (item.id)}
          {@const isCurrent = currentReleaseId != null && item.id === currentReleaseId}
          <div class="related__row" use:relatedRowRef={isCurrent}>
            <RelatedReleaseRow
              data={item}
              order={index + 1}
              isFirst={index === 0}
              isLast={index === items.length - 1 && !hasMore}
              isCurrent={isCurrent}
              mobileCard={isMobileMode()}
            />
          </div>
        {/each}
        {#if hasMore}
          {#key items.length}
            <div class="related__sentinel" aria-hidden="true" use:infiniteScroll={{ onLoad: () => void loadPage(), rootMargin: '400px' }}></div>
          {/key}
        {/if}
        {#if loading}
          <div class="related__loading">Загрузка…</div>
        {/if}
      {/if}
    </div>
  </div>
</div>
