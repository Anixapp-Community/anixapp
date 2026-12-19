<script lang="ts">
  import { navigate } from '../../../../stores/navigation';
  import { toPosterDisplayUrl } from '../../../../utils/posterUrl';
  import { fmtHistoryEpisodeMeta } from '../../_utils';
  import { extractHistoryEpisodeInfo } from '../../../../utils/historyFormat';
  import UiV2ReleaseCarousel from '../../../../components/uikit-v2/UiV2ReleaseCarousel.svelte';

  interface Props {
    items: Record<string, unknown>[];
    layout?: 'list' | 'carousel';
  }
  let { items, layout = 'list' }: Props = $props();

  const SHORT_MONTHS = ['янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.'];

  function shortEpisode(item: Record<string, unknown>): string {
    const ep = item.last_view_episode as Record<string, unknown> | undefined;
    const { episodeLabel } = extractHistoryEpisodeInfo(ep);
    if (!episodeLabel) return '';
    return episodeLabel.replace(/\s*серия$/i, ' с.');
  }

  function shortDate(item: Record<string, unknown>): string {
    const ts = Number(item.last_view_timestamp ?? 0);
    if (!ts) return '';
    const date = new Date(ts < 1e12 ? ts * 1000 : ts);
    const now = new Date();
    const sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    if (sameDay) {
      return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (
      date.getFullYear() === yest.getFullYear() &&
      date.getMonth() === yest.getMonth() &&
      date.getDate() === yest.getDate()
    ) {
      return 'вчера';
    }
    return `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]}`;
  }
</script>

{#if layout === 'carousel'}
  <section class="profile-v2__recent profile-v2__recent--carousel">
    <UiV2ReleaseCarousel measureKey={items.length} class="pp-recent-carousel" scrollbar={false}>
      {#each items as item (item.id)}
        {@const thumb = item.image ? toPosterDisplayUrl(String(item.image), 'cardVertical') : ''}
        {@const epBadge = shortEpisode(item)}
        {@const dateText = shortDate(item)}
        <div class="uiv2-carousel__item pp-recent-carousel__item">
          <button type="button" class="profile-v2__recent-card" onclick={() => navigate(`/release/${item.id}`)}>
            <span class="profile-v2__recent-card-poster">
              {#if thumb}
                <img src={thumb} alt="" loading="lazy" decoding="async" />
              {/if}
              {#if epBadge}
                <span class="profile-v2__recent-card-scrim" aria-hidden="true"></span>
                <span class="profile-v2__recent-card-ep">{epBadge}</span>
              {/if}
            </span>
            <span class="profile-v2__recent-card-title">{item.title_ru || item.title_original || 'Без названия'}</span>
            {#if dateText}
              <span class="profile-v2__recent-card-meta">{dateText}</span>
            {/if}
          </button>
        </div>
      {/each}
    </UiV2ReleaseCarousel>
  </section>
{:else}
  <section class="profile-v2__recent">
    <ul class="profile-v2__recent-list">
      {#each items as item (item.id)}
        {@const thumb = item.image ? toPosterDisplayUrl(String(item.image), 'profileRecent') : ''}
        <li>
          <button type="button" class="profile-v2__recent-row" onclick={() => navigate(`/release/${item.id}`)}>
            {#if thumb}
              <span class="profile-v2__recent-poster">
                <img src={thumb} alt="" loading="lazy" decoding="async" />
              </span>
            {:else}
              <span class="profile-v2__recent-poster"></span>
            {/if}
            <span class="profile-v2__recent-body">
              <span class="profile-v2__recent-title">{item.title_ru || item.title_original || 'Без названия'}</span>
              <span class="profile-v2__recent-meta">{fmtHistoryEpisodeMeta(item)}</span>
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style lang="scss">
  .profile-v2__recent--carousel {
    margin: 0 -0.88rem;
    --carousel-fade-color: transparent;
  }

  /* Убираем перекрытие заголовка «Просмотрено недавно»: сдвигаем колёсико вправо */
  .profile-v2__recent--carousel :global(.uiv2-carousel-jog) {
    left: auto;
    right: 0.88rem;
    top: -31px;
    padding: 4px 0 10px;
    transform: translateX(var(--jog-shift-x)) translateY(4px) scale(0.92);
  }

  .profile-v2__recent--carousel :global(.uiv2-carousel-jog--visible),
  .profile-v2__recent--carousel :global(.uiv2-carousel-jog--dragging) {
    transform: translateX(var(--jog-shift-x)) translateY(0) scale(0.92);
  }

  .profile-v2__recent--carousel :global(.uiv2-carousel__scroll) {
    padding: 0 0.88rem 0.15rem;
    scroll-padding-inline: 0.88rem;
    gap: 0.6rem;
    mask-image: none;
    -webkit-mask-image: none;
  }

  .profile-v2__recent--carousel :global(.pp-recent-carousel__item) {
    flex: 0 0 6.65rem;
    width: 6.65rem;
  }

  .profile-v2__recent-card {
    display: flex;
    flex-direction: column;
    gap: 0.32rem;
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;

    &:hover .profile-v2__recent-card-poster img {
      transform: scale(1.04);
    }

    &:hover .profile-v2__recent-card-title {
      color: var(--uikit-v2-text);
    }
  }

  .profile-v2__recent-card-poster {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: 11px;
    overflow: hidden;
    background: color-mix(in srgb, var(--uikit-v2-text) 7%, transparent);

    img {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1);
    }
  }

  .profile-v2__recent-card-scrim {
    position: absolute;
    inset: auto 0 0;
    height: 44%;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.72), transparent);
    pointer-events: none;
  }

  .profile-v2__recent-card-ep {
    position: absolute;
    left: 6px;
    bottom: 6px;
    padding: 2px 6px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.58);
    backdrop-filter: blur(6px);
    color: rgba(255, 255, 255, 0.94);
    font-size: 0.68rem;
    font-weight: 600;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }

  .profile-v2__recent-card-title {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.24;
    color: color-mix(in srgb, var(--uikit-v2-text) 92%, transparent);
    transition: color 0.15s ease;
  }

  .profile-v2__recent-card-meta {
    font-size: 0.69rem;
    color: var(--uiv2-fg-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
