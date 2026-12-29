<script lang="ts">
  import UiSkeleton from '../uikit-v3/UiSkeleton.svelte';
</script>

<div data-ukv3="OverviewSkeleton" class="overview-skeleton" aria-busy="true" aria-label="Загрузка обзора">
  <div class="overview-page__content">
    <section class="overview-section overview-section--banners" aria-hidden="true">
      <div class="overview-skeleton__spotlight">
        <UiSkeleton tag="div" class="overview-skeleton__spotlight-media" />
        <div class="overview-skeleton__spotlight-aside">
          <UiSkeleton tag="div" class="overview-skeleton__spotlight-title" />
          <UiSkeleton tag="div" class="overview-skeleton__spotlight-desc" />
          <UiSkeleton tag="div" class="overview-skeleton__spotlight-bar" />
        </div>
      </div>
    </section>

    <section class="overview-section" aria-hidden="true">
      <header class="overview-section-head overview-skeleton__section-head">
        <UiSkeleton tag="div" class="overview-skeleton__section-title" />
        <UiSkeleton tag="div" class="overview-skeleton__head-more" />
      </header>
      <div class="overview-carousel">
        <div class="overview-skeleton__carousel">
          {#each [0, 1, 2, 3, 4, 5] as i (i)}
            <div class="overview-skeleton__poster-card">
              <UiSkeleton tag="div" class="overview-skeleton__poster" />
              <UiSkeleton tag="div" class="overview-skeleton__poster-title" />
            </div>
          {/each}
        </div>
      </div>
    </section>

    <section class="overview-section" aria-hidden="true">
      <header class="overview-section-head">
        <UiSkeleton tag="div" class="overview-skeleton__section-title" />
      </header>
      <div class="overview-skeleton__discuss-list">
        {#each [0, 1, 2, 3] as i (i)}
          <div class="overview-skeleton__discuss-row">
            <UiSkeleton tag="div" class="overview-skeleton__discuss-poster" />
            <div class="overview-skeleton__discuss-body">
              <UiSkeleton tag="div" class="overview-skeleton__discuss-title" />
              <UiSkeleton tag="div" class="overview-skeleton__discuss-meta" />
              <UiSkeleton tag="div" class="overview-skeleton__discuss-comments" />
            </div>
          </div>
        {/each}
      </div>
    </section>

    <section class="overview-section" aria-hidden="true">
      <header class="overview-section-head overview-skeleton__section-head">
        <div class="overview-skeleton__head-text">
          <UiSkeleton tag="div" class="overview-skeleton__head-title" />
          <UiSkeleton tag="div" class="overview-skeleton__head-sub" />
        </div>
        <UiSkeleton tag="div" class="overview-skeleton__head-more" />
      </header>
      <div class="overview-carousel">
        <div class="overview-skeleton__carousel">
          {#each [0, 1, 2, 3, 4, 5] as i (i)}
            <div class="overview-skeleton__poster-card">
              <UiSkeleton tag="div" class="overview-skeleton__poster" />
              <UiSkeleton tag="div" class="overview-skeleton__poster-title" />
            </div>
          {/each}
        </div>
      </div>
    </section>
  </div>
</div>
