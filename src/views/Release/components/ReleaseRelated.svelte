<script lang="ts">
  import { isMobileMode } from '../../../platform/mobile';
  import { navigate } from '../../../stores/navigation';
  import { iconChevronRight } from '../../../components/uikit-v3/icons';
  import RelatedReleaseRow from '../../../components/RelatedReleaseRow.svelte';
  import type { ReleaseCardData } from '../../../types/release';

  const PREVIEW_COUNT = 3;

  interface Props {
    releaseId: number;
    relatedId: number;
    items: ReleaseCardData[];
    totalCount?: number;
    tvMode?: boolean;
  }

  let { releaseId, relatedId, items, totalCount, tvMode = false }: Props = $props();

  const preview = $derived(items.slice(0, PREVIEW_COUNT));
  const total = $derived(Math.max(items.length, totalCount ?? 0));
  const showMore = $derived(relatedId > 0 && total > preview.length);

  function pluralParts(n: number): string {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'часть';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'части';
    return 'частей';
  }
</script>

{#if preview.length > 0}
  <div
    class="release-page__section release-page__related"
    class:tv-release-page__related-section={tvMode}
    data-tv-release-section={tvMode ? 'related' : undefined}
  >
    <div class="release-page__block-header">
      <div class="release-page__block-title-row">
        <h2 class="release-page__block-title">Связанные релизы</h2>
        {#if total > 0}
          <span class="release-page__block-count">{total}</span>
        {/if}
      </div>
    </div>

    <div class="release-page__related-list" class:related__content={!tvMode}>
      {#each preview as item, index (item.id)}
        {@const isCurrent = item.id === releaseId}
        <div
          class="release-page__related-row"
          class:release-page__related-row--current={tvMode && isCurrent}
        >
          <RelatedReleaseRow
            data={item}
            isCurrent={isCurrent}
            isFirst={index === 0}
            isLast={index === preview.length - 1}
            fadeTail={showMore && index === preview.length - 1}
            compact={isMobileMode()}
          />
        </div>
      {/each}
      {#if showMore}
        <button
          type="button"
          class="release-page__related-more"
          onclick={() => navigate(`/release/${relatedId}/related?from=${releaseId}`)}
        >
          <span>Все {total} {pluralParts(total)}</span>
          <span class="release-page__related-more-icon" aria-hidden="true">{@html iconChevronRight(18)}</span>
        </button>
      {/if}
    </div>
  </div>
{/if}
