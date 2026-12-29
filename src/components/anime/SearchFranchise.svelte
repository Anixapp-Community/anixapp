<script lang="ts">
  import { navigate } from '../../stores/navigation';
  import { iconChevronRight } from '../uikit-v3/icons';
  import { resolveCdnAssetUrl } from '../../utils/posterUrl';

  export type UiSearchFranchiseData = {
    images: string[];
    name: string;
    releaseCount?: number;
    firstReleaseId?: number;
    relatedId?: number;
  };

  type Props = {
    data: UiSearchFranchiseData;
    actionLabel?: string;
    onclick?: () => void;
    class?: string;
  };

  let { data, actionLabel = 'Перейти', onclick, class: className = '' }: Props = $props();

  function releaseWord(count: number): string {
    const tens = count % 100;
    const ones = count % 10;
    if (tens >= 11 && tens <= 14) return 'связанных релизов';
    if (ones === 1) return 'связанный релиз';
    return ones >= 2 && ones <= 4 ? 'связанных релиза' : 'связанных релизов';
  }

  const targetId = $derived(
    typeof data.relatedId === 'number' ? data.relatedId : data.firstReleaseId,
  );

  const thumbs = $derived(data.images.slice(0, 3));

  const metaLabel = $derived.by(() => {
    const count = data.releaseCount;
    if (typeof count === 'number' && count > 0) {
      return `${count} ${releaseWord(count)}`;
    }
    return 'Все связанные релизы';
  });

  const canNavigate = $derived(typeof targetId === 'number');

  function handleClick() {
    if (onclick) {
      onclick();
      return;
    }
    if (typeof targetId === 'number') {
      navigate(`/release/${targetId}/related`);
    }
  }
</script>

{#if data.images.length || data.name}
  <button data-ukv3="SearchFranchise"
    type="button"
    class="ui-franchise {className}"
    onclick={handleClick}
    disabled={!canNavigate && !onclick}
    aria-label={`Связанные релизы: ${data.name || 'подборка'}. ${metaLabel}`}
  >
    <div class="ui-franchise__deck" aria-hidden="true">
      {#each thumbs as url, index (url + index)}
        <div
          class="ui-franchise__poster"
          style={`background-image:url('${resolveCdnAssetUrl(url)}')`}
        ></div>
      {:else}
        <div class="ui-franchise__poster ui-franchise__poster--fallback"></div>
        <div class="ui-franchise__poster ui-franchise__poster--fallback"></div>
        <div class="ui-franchise__poster ui-franchise__poster--fallback"></div>
      {/each}
    </div>

    <div class="ui-franchise__body">
      <span class="ui-franchise__eyebrow">Связанные релизы</span>
      <span class="ui-franchise__title">{data.name || 'Связанные'}</span>
      <span class="ui-franchise__meta">{metaLabel}</span>
    </div>

    <span class="ui-franchise__action">
      <span class="ui-franchise__action-label">{actionLabel}</span>
      <span class="ui-franchise__action-icon" aria-hidden="true">{@html iconChevronRight(18)}</span>
    </span>
  </button>
{/if}
