<script lang="ts">
  import ReleaseCardUiV2 from '../../../components/ReleaseCardUiV2.svelte';
  import UiV2ReleaseCarousel from '../../../components/uikit-v2/UiV2ReleaseCarousel.svelte';
  import type { ReleaseCardData } from '../../../types/release';

  interface Props {
    items: ReleaseCardData[];
    tvMode?: boolean;
  }

  let { items, tvMode = false }: Props = $props();
</script>

{#if items.length > 0}
  {#if tvMode}
    <section
      class="tv-home-row tv-release-page__recommended-row"
      aria-label="Рекомендуем также"
      data-tv-release-section="recommended"
    >
      <h2 class="tv-home-row__title">Рекомендуем также</h2>

      <UiV2ReleaseCarousel measureKey={items.length} class="tv-release-carousel">
        {#each items as item (item.id)}
          <div class="uiv2-carousel__item" data-tv-release-id={item.id}>
            <ReleaseCardUiV2 data={item} variant="vertical" showMenu={false} />
          </div>
        {/each}
      </UiV2ReleaseCarousel>
    </section>
  {:else}
    <div class="release-page__recommended">
      <div class="release-page__recommended-panel">
        <h2 class="release-page__block-title">Рекомендуем также</h2>

        <UiV2ReleaseCarousel measureKey={items.length}>
          {#each items as item (item.id)}
            <div class="uiv2-carousel__item">
              <ReleaseCardUiV2 data={item} variant="vertical" />
            </div>
          {/each}
        </UiV2ReleaseCarousel>
      </div>
    </div>
  {/if}
{/if}
