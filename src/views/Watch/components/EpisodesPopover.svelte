<script lang="ts">
  import { releaseMedia } from '../../../services/release-media';
  import {
    episodeMetaTitle,
    fetchReleaseEpisodeMeta,
    formatEpisodeDate,
    formatEpisodeDuration,
    peekReleaseEpisodeMeta,
    type EpisodeMeta,
  } from '../../../services/episode-metadata';
  import type { EpisodeItem } from '../_types';
  import UiPopupMenu, { type UiPopupMenuItem } from '../../../components/uikit-v3/UiPopupMenu.svelte';
  import EpisodeInfoPopover from '../../../components/EpisodeInfoPopover.svelte';
  import { iconCircleCheck, iconDownload, iconMoreHorizontal } from '../../../components/uikit-v3/icons';
  import { episodeDisplayLabel } from '../../../utils/episode-display';
  import { isFillerEpisode } from '../../../utils/episode-filler';

  interface Props {
    releaseId: number;
    open: boolean;
    x: number;
    y: number;
    anchor?: HTMLElement | null;
    episodes: EpisodeItem[];
    title: string;
    currentEp: number;
    loading: boolean;
    downloadedPositions?: number[];
    localMode?: boolean;
    onselect: (ep: number) => void;
    onclose: () => void;
  }

  let {
    releaseId, open, x, y, anchor = null,
    episodes, title, currentEp, loading,
    downloadedPositions = [],
    localMode = false,
    onselect, onclose,
  }: Props = $props();

  let metaByNum = $state<Map<number, EpisodeMeta>>(new Map());
  let infoEpisode = $state<EpisodeItem | null>(null);

  $effect(() => {
    if (!open || localMode || !Number.isFinite(releaseId) || releaseId <= 0) return;
    const warm = peekReleaseEpisodeMeta(releaseId);
    if (warm) metaByNum = warm;
    let alive = true;
    void fetchReleaseEpisodeMeta(releaseId).then((map) => {
      if (alive) metaByNum = map;
    });
    return () => { alive = false; };
  });

  const frames = $derived(open && !localMode ? $releaseMedia[releaseId]?.episodes : undefined);
  const blur = $derived.by(() => {
    if (!open) return true;
    try { return localStorage.getItem('anix:episodeCoverBlur') !== '0'; } catch { return true; }
  });
  const downloadedSet = $derived(new Set(downloadedPositions));

  const baseEpisodes = $derived.by((): EpisodeItem[] => {
    if (localMode) {
      // В локальном режиме не подмешиваем онлайн-серии тайтла
      const fromApi = episodes.filter((e) => downloadedSet.has(e.position));
      if (fromApi.length > 0) {
        return [...fromApi].sort((a, b) => a.position - b.position);
      }
      return downloadedPositions
        .map((position) => ({ position, name: position > 0 ? `Серия ${position}` : 'Локальный файл' }))
        .sort((a, b) => a.position - b.position);
    }
    return episodes;
  });

  const headerTitle = $derived(
    localMode && downloadedPositions.length > 0
      ? (() => {
          const n = downloadedPositions.length;
          return `${n} ${n === 1 ? 'скачана' : n < 5 ? 'скачаны' : 'скачано'}`;
        })()
      : episodes.length > 0
        ? `Серии · ${episodes.length}`
        : 'Серии',
  );

  function episodeIcon(ep: EpisodeItem): string | undefined {
    if (localMode && downloadedSet.has(ep.position)) return iconDownload(18);
    if (ep.is_watched) {
      return `<span class="ui-popup-menu__watched">${iconCircleCheck(18)}</span>`;
    }
    return undefined;
  }

  const items = $derived.by((): UiPopupMenuItem[] => {
    if (loading) return [];
    if (localMode && downloadedPositions.length === 0) {
      return [{ id: 'empty-local', label: 'Нет скачанных серий', disabled: true }];
    }
    return baseEpisodes.map((ep) => {
      const meta = localMode ? undefined : metaByNum.get(ep.position);
      const mt = episodeMetaTitle(meta);
      const baseLabel = episodeDisplayLabel(ep, baseEpisodes);
      const label = mt ? `${baseLabel} — ${mt.text}` : baseLabel;
      const status = ep.position === currentEp ? 'Сейчас смотрите' : ep.is_watched ? 'Просмотрено' : '';
      const dur = formatEpisodeDuration(meta?.duration_sec);
      const date = formatEpisodeDate(meta?.aired_at);
      const subtitleParts = [status, dur, date, mt?.lang === 'en' ? 'EN' : ''].filter(Boolean);
      const filler = isFillerEpisode(title, ep) || meta?.is_filler === true;
      return {
        id: `ep:${ep.position}`,
        label,
        badgeText: filler ? 'Филлер' : meta?.is_recap ? 'Рекап' : undefined,
        type: 'radio' as const,
        checked: ep.position === currentEp,
        icon: episodeIcon(ep),
        thumbnail: frames?.[String(ep.position)]?.url,
        blurThumbnail: blur && !ep.is_watched,
        subtitle: subtitleParts.join(' · ') || undefined,
        trailingIcon: meta ? iconMoreHorizontal(16) : undefined,
        trailingLabel: meta ? 'Подробнее о серии' : undefined,
        keepOpen: false,
      };
    });
  });
</script>

<UiPopupMenu
  mediaMenu="episodes"
  {open}
  {x}
  {y}
  {anchor}
  {items}
  {loading}
  loadingRows={8}
  title={loading ? 'Серии' : headerTitle}
  searchable={!loading}
  searchPlaceholder="Номер или название серии…"
  searchInputMode="text"
  emptyLabel="Нет результатов"
  wide
  placement="anchor"
  onClose={onclose}
  onSelect={(id) => {
    if (!id.startsWith('ep:')) return;
    const n = Number(id.slice(3));
    if (Number.isFinite(n)) onselect(n);
  }}
  onTrailingClick={(id) => {
    if (!id.startsWith('ep:')) return;
    const n = Number(id.slice(3));
    const found = baseEpisodes.find((e) => e.position === n);
    if (found) infoEpisode = found;
  }}
/>

{#if infoEpisode}
  <EpisodeInfoPopover
    open={true}
    episodePosition={infoEpisode.position}
    fallbackTitle={infoEpisode.name}
    meta={metaByNum.get(infoEpisode.position)}
    isFiller={isFillerEpisode(title, infoEpisode)}
    onPlay={() => {
      const pos = infoEpisode?.position;
      infoEpisode = null;
      if (pos != null) onselect(pos);
    }}
    onClose={() => { infoEpisode = null; }}
  />
{/if}
