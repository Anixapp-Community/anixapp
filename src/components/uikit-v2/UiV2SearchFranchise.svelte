<script lang="ts">
  import { navigate } from '../../stores/navigation';
  import { iconChevronRight } from '../icons';
  import { resolveCdnAssetUrl } from '../../utils/posterUrl';

  export type UiV2SearchFranchiseData = {
    images: string[];
    name: string;
    releaseCount?: number;
    firstReleaseId?: number;
    relatedId?: number;
  };

  type Props = {
    data: UiV2SearchFranchiseData;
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
  const glowUrl = $derived(thumbs[0] ? resolveCdnAssetUrl(thumbs[0]) : '');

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
  <button
    type="button"
    class="uiv2-franchise {className}"
    onclick={handleClick}
    disabled={!canNavigate && !onclick}
    aria-label={`Связанные релизы: ${data.name || 'подборка'}. ${metaLabel}`}
  >
    {#if glowUrl}
      <span class="uiv2-franchise__glow" style={`background-image:url('${glowUrl}')`} aria-hidden="true"></span>
    {/if}
    <div class="uiv2-franchise__deck" aria-hidden="true">
      {#each thumbs as url, index (url + index)}
        <div
          class="uiv2-franchise__poster"
          style={`background-image:url('${resolveCdnAssetUrl(url)}')`}
        ></div>
      {:else}
        <div class="uiv2-franchise__poster uiv2-franchise__poster--fallback"></div>
        <div class="uiv2-franchise__poster uiv2-franchise__poster--fallback"></div>
        <div class="uiv2-franchise__poster uiv2-franchise__poster--fallback"></div>
      {/each}
    </div>

    <div class="uiv2-franchise__body">
      <span class="uiv2-franchise__eyebrow">Связанные релизы</span>
      <span class="uiv2-franchise__title">{data.name || 'Связанные'}</span>
      <span class="uiv2-franchise__meta">{metaLabel}</span>
    </div>

    <span class="uiv2-franchise__action">
      <span class="uiv2-franchise__action-label">{actionLabel}</span>
      <span class="uiv2-franchise__action-icon" aria-hidden="true">{@html iconChevronRight(18)}</span>
    </span>
  </button>
{/if}
