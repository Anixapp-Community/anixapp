<script lang="ts">
  import UiButton from './uikit-v3/UiButton.svelte';
  import UiIcon from './uikit-v3/UiIcon.svelte';
  import UiIconButton from './uikit-v3/UiIconButton.svelte';
  import UiModal from './uikit-v3/UiModal.svelte';
  import {
    formatEpisodeDate,
    formatEpisodeDuration,
    type EpisodeMeta,
  } from '../services/episode-metadata';
  import { showToast } from '../stores/toast';

  interface Props {
    open: boolean;
    episodePosition: number;
    fallbackTitle?: string | null;
    meta?: EpisodeMeta | null;
    isFiller?: boolean;
    onPlay?: () => void;
    onClose: () => void;
  }

  let {
    open,
    episodePosition,
    fallbackTitle = null,
    meta = null,
    isFiller = false,
    onPlay,
    onClose,
  }: Props = $props();

  let plotLang = $state<'ru' | 'en'>('ru');

  $effect(() => {
    if (open) {
      plotLang = meta?.description_ru ? 'ru' : 'en';
    }
  });

  const titleRu = $derived(meta?.title_ru?.trim() || fallbackTitle?.trim() || '');
  const titleEn = $derived.by(() => {
    const t = meta?.title_en?.trim() || '';
    return t && t.toLowerCase() !== titleRu.toLowerCase() ? t : '';
  });
  const titleOrig = $derived.by(() => {
    const t = meta?.title_original?.trim() || '';
    if (!t) return '';
    const low = t.toLowerCase();
    return low !== titleRu.toLowerCase() && low !== titleEn.toLowerCase() ? t : '';
  });

  const hasRuPlot = $derived(!!meta?.description_ru?.trim());
  const hasEnPlot = $derived(!!meta?.description_en?.trim());
  const activePlot = $derived(
    plotLang === 'ru' && hasRuPlot
      ? meta!.description_ru!.trim()
      : hasEnPlot
        ? meta!.description_en!.trim()
        : hasRuPlot
          ? meta!.description_ru!.trim()
          : '',
  );
  const showingEnPlot = $derived(!!activePlot && (plotLang === 'en' || !hasRuPlot) && hasEnPlot);

  const dateText = $derived(formatEpisodeDate(meta?.aired_at));
  const durText = $derived(formatEpisodeDuration(meta?.duration_sec));
  const filler = $derived(isFiller || meta?.is_filler === true);
  const recap = $derived(meta?.is_recap === true);

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} скопировано`);
    } catch {
      showToast('Не удалось скопировать');
    }
  }
</script>

<UiModal
  {open}
  title={`Серия ${episodePosition}`}
  class="ep-info-modal"
  onClose={onClose}
>
  {#snippet children()}
    <div class="ep-info">
      {#if dateText || durText || meta?.mal_score || meta?.imdb_rating || filler || recap}
        <div class="ep-info__chips">
          {#if dateText}
            <span class="ep-info__chip">{dateText}</span>
          {/if}
          {#if durText}
            <span class="ep-info__chip">{durText}</span>
          {/if}
          {#if meta?.mal_score}
            <span class="ep-info__chip">MAL {meta.mal_score.toFixed(1)}</span>
          {/if}
          {#if meta?.imdb_rating}
            <span class="ep-info__chip">IMDb {meta.imdb_rating.toFixed(1)}</span>
          {/if}
          {#if filler}
            <span class="ep-info__chip ep-info__chip--warn">Филлер</span>
          {/if}
          {#if recap}
            <span class="ep-info__chip">Рекап</span>
          {/if}
        </div>
      {/if}

      <div class="ep-info__titles">
        {#if titleRu}
          <div class="ep-info__title-row">
            <div class="ep-info__title-copy">
              <span class="ep-info__label">Название</span>
              <span class="ep-info__value">{titleRu}</span>
            </div>
            <UiIconButton size="sm" label="Скопировать название" onclick={() => void copy(titleRu, 'Название')}>
              <UiIcon name="copy" size={16} />
            </UiIconButton>
          </div>
        {/if}
        {#if titleEn}
          <div class="ep-info__title-row">
            <div class="ep-info__title-copy">
              <span class="ep-info__label">Английское название</span>
              <span class="ep-info__value">{titleEn}</span>
            </div>
            <UiIconButton size="sm" label="Скопировать английское название" onclick={() => void copy(titleEn, 'Английское название')}>
              <UiIcon name="copy" size={16} />
            </UiIconButton>
          </div>
        {/if}
        {#if titleOrig}
          <div class="ep-info__title-row">
            <div class="ep-info__title-copy">
              <span class="ep-info__label">Оригинальное название</span>
              <span class="ep-info__value">{titleOrig}</span>
            </div>
            <UiIconButton size="sm" label="Скопировать оригинальное название" onclick={() => void copy(titleOrig, 'Оригинальное название')}>
              <UiIcon name="copy" size={16} />
            </UiIconButton>
          </div>
        {/if}
        {#if !titleRu && !titleEn && !titleOrig}
          <div class="ep-info__empty-box">Название для этой серии пока не добавлено.</div>
        {/if}
      </div>

      <div class="ep-info__plot-box">
        <div class="ep-info__plot-head">
          <span class="ep-info__label">
            Описание
            {#if showingEnPlot}
              <span class="ep-info__lang-pill">EN</span>
            {/if}
          </span>
          {#if hasRuPlot && hasEnPlot}
            <div class="ep-info__lang-switch" role="group" aria-label="Язык описания">
              <button
                type="button"
                class:active={plotLang === 'ru'}
                onclick={() => { plotLang = 'ru'; }}
              >RU</button>
              <button
                type="button"
                class:active={plotLang === 'en'}
                onclick={() => { plotLang = 'en'; }}
              >EN</button>
            </div>
          {/if}
        </div>
        {#if activePlot}
          <p class="ep-info__plot">{activePlot}</p>
        {:else}
          <p class="ep-info__empty">Описание серии пока не добавлено.</p>
        {/if}
      </div>
    </div>
  {/snippet}
  {#snippet actions()}
    {#if onPlay}
      <UiButton
        variant="primary"
        size="md"
        label="Смотреть серию"
        onclick={() => {
          onClose();
          onPlay();
        }}
      >
        {#snippet icon()}<UiIcon name="play" size={16} />{/snippet}
      </UiButton>
    {/if}
  {/snippet}
</UiModal>

<style>
  .ep-info {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
  }

  .ep-info__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .ep-info__chip {
    display: inline-flex;
    align-items: center;
    padding: 0.22rem 0.6rem;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-surface-2);
    color: var(--ui-fg-soft);
    font-size: 0.76rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .ep-info__chip--warn {
    background: color-mix(in srgb, var(--ui-status-medium, #f4c02a) 18%, transparent);
    color: var(--ui-status-medium, #f4c02a);
  }

  .ep-info__titles {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .ep-info__title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.65rem 0.85rem;
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface-2);
  }

  .ep-info__title-copy {
    display: flex;
    flex-direction: column;
    gap: 0.18rem;
    min-width: 0;
  }

  .ep-info__label {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.74rem;
    font-weight: 500;
    color: var(--ui-fg-muted);
  }

  .ep-info__value {
    font-size: 0.95rem;
    font-weight: 650;
    line-height: 1.3;
    color: var(--ui-text);
    overflow-wrap: anywhere;
  }

  .ep-info__plot-box {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.8rem 0.95rem;
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface-2);
  }

  .ep-info__plot-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .ep-info__lang-pill {
    padding: 0.08rem 0.35rem;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-tint);
    color: var(--ui-accent);
    font-size: 0.68rem;
    font-weight: 700;
  }

  .ep-info__lang-switch {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-surface-3);
  }

  .ep-info__lang-switch button {
    padding: 0.18rem 0.55rem;
    border: 0;
    border-radius: max(0px, calc(var(--ui-radius-sm) - 2px));
    background: transparent;
    color: var(--ui-fg-muted);
    font: inherit;
    font-size: 0.72rem;
    font-weight: 650;
    cursor: pointer;
  }

  .ep-info__lang-switch button.active {
    background: var(--ui-tint);
    color: var(--ui-accent);
  }

  .ep-info__plot {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.5;
    color: var(--ui-text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .ep-info__empty {
    margin: 0;
    font-size: 0.85rem;
    color: var(--ui-fg-muted);
  }

  .ep-info__empty-box {
    padding: 0.7rem 0.85rem;
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface-2);
    font-size: 0.85rem;
    color: var(--ui-fg-muted);
  }
</style>
