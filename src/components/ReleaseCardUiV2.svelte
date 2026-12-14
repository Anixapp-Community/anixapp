<script lang="ts">
  import { navigate } from '../stores/navigation';
  import { requireAuth } from '../stores/auth';
  import { isTvMode } from '../platform/tv';
  import { openTvReleaseFromCard } from '../services/tv-release-transition';
  import { toCdnProxyUrl } from '../utils/posterUrl';
  import { iconTrash2 } from './icons';
  import UiV2AnimeCard, {
    type UiV2AnimeCardListStatus,
    type UiV2AnimeCardMetaKind,
  } from './uikit-v2/UiV2AnimeCard.svelte';
  import type { UiV2PopupMenuItem } from './uikit-v2/UiV2PopupMenu.svelte';
  import { openSearchPage } from '../search-controller';
  import { RELEASE_SEARCH_BY } from '../views/Release/_metaInfo';
  import { notifyFavoritesChanged } from '../utils/favorites-events';
  import { applyReleaseListStatus } from '../utils/release-list-status';
  import { releaseListStatusOverrides, resolveReleaseListStatus } from '../stores/release-list-status';
  import type { ReleaseCardData } from '../types/release';
  import { formatReleaseEpisodes } from '../utils/release-card';
  import { isReleaseHiddenInAnixart } from '../services/hidden-releases';

  interface Props {
    data: ReleaseCardData;
    variant?: 'vertical' | 'horizontal';
    cardVariant?: 'default' | 'history';
    onDeleteFromHistory?: (id: number) => void;
    /** Не открывать релиз по клику (текущий в related-цепочке) */
    disableOpen?: boolean;
    /** ПКМ / кнопка «⋯» — на TV обычно выкл. */
    showMenu?: boolean;
    /** Подсказка «Перейти к тайтлу» при фокусе (TV home) */
    showTvOpenHint?: boolean;
    /** Звёзды для оценки прямо в карточке */
    onVote?: (id: number, stars: number) => void;
    /** Удаление личной оценки прямо в карточке */
    onDeleteVote?: (id: number) => void;
    voteBusy?: boolean;
    /** Компактная горизонтальная карточка (без панели фактов) */
    compact?: boolean;
    /** Номер места в рейтинге */
    rank?: number | null;
    /** Счётчик комментариев (для блока «Обсуждаемое сегодня») */
    discussCommentCount?: number | null;
  }

  let {
    data,
    variant = 'horizontal',
    cardVariant = 'default',
    onDeleteFromHistory,
    disableOpen = false,
    showMenu = true,
    showTvOpenHint = false,
    onVote,
    onDeleteVote,
    voteBusy = false,
    compact = false,
    rank = null,
    discussCommentCount = null,
  }: Props = $props();

  const id = $derived(data.id);
  const listStatus = $derived(resolveReleaseListStatus($releaseListStatusOverrides, data.id, data.listStatus));
  /** Пометка из каталога anixback — для карточек вне поиска (главная, подборки…). */
  let hiddenInAnixart = $state(false);
  $effect(() => {
    const releaseId = id;
    hiddenInAnixart = !!data.hiddenInAnixart;
    if (!releaseId || data.hiddenInAnixart) return;
    let alive = true;
    void isReleaseHiddenInAnixart(releaseId).then((hidden) => {
      if (alive) hiddenInAnixart = hidden;
    });
    return () => {
      alive = false;
    };
  });

  const isHistory = $derived(cardVariant === 'history' || !!data.historyView);
  const title = $derived(data.titleRu || data.titleEn || 'Без названия');
  const genres = $derived(
    data.genres
      ?.split(',')
      .map((g) => g.trim())
      .filter(Boolean) ?? [],
  );

  const historyMenu = $derived.by((): UiV2PopupMenuItem[] | undefined =>
    isHistory
      ? [
          {
            id: 'delete-history',
            label: 'Удалить из истории',
            icon: iconTrash2(18),
          },
        ]
      : undefined,
  );

  function openRelease(e: MouseEvent) {
    if (disableOpen || !id) return;
    e.preventDefault();
    const path = `/release/${id}`;
    if (isTvMode()) {
      const card = (e.currentTarget as HTMLElement).closest('.uiv2-anime-card');
      if (card instanceof HTMLElement) {
        openTvReleaseFromCard(card, id, toCdnProxyUrl(data.poster || ''), title);
        return;
      }
    }
    navigate(path);
  }

  function handleFavoriteChange(next: boolean) {
    if (!requireAuth() || !id) return;
    const api = window.anixApi;
    if (!api) return;
    (next ? api.release.addFavorite(id) : api.release.removeFavorite(id))
      .then(() => notifyFavoritesChanged({ releaseId: id, favorited: next }))
      .catch(() => {});
  }

  function handleListStatusChange(next: UiV2AnimeCardListStatus | null) {
    if (!requireAuth() || !id) return;
    applyReleaseListStatus(id, next, listStatus).catch(() => {});
  }

  function handleMenuSelect(menuId: string) {
    if (menuId === 'delete-history' && id) onDeleteFromHistory?.(id);
  }

  function handleMetaClick(kind: UiV2AnimeCardMetaKind, value: string) {
    if (isTvMode()) return;
    const searchByMap: Partial<Record<UiV2AnimeCardMetaKind, number>> = {
      studio: RELEASE_SEARCH_BY.studio,
      director: RELEASE_SEARCH_BY.director,
      author: RELEASE_SEARCH_BY.author,
      genre: RELEASE_SEARCH_BY.genre,
      source: RELEASE_SEARCH_BY.source,
    };
    const searchBy = searchByMap[kind];
    if (searchBy == null) return;
    openSearchPage(value, 'releases', searchBy);
  }
</script>

<UiV2AnimeCard
  {variant}
  {title}
  releaseId={id}
  posterUrl={toCdnProxyUrl(data.poster || '')}
  episodes={formatReleaseEpisodes(data.episodesReleased, data.episodesTotal) || null}
  year={data.year}
  country={data.country}
  rating={data.rating}
  ratingCount={data.voteCount}
  {genres}
  description={data.description}
  status={data.status}
  statusId={data.statusId}
  studio={data.studio}
  source={data.source}
  author={data.author}
  director={data.director}
  duration={data.duration}
  category={data.category}
  favoritesCount={data.favoritesCount}
  season={data.season}
  airedOnDate={data.airedOnDate}
  titleOriginal={data.titleEn}
  titleAlt={data.titleAlt}
  isFavorite={data.isFavorite}
  {listStatus}
  myVote={data.myVote ?? null}
  votedAt={data.votedAt ?? null}
  onVote={onVote && id ? (stars) => onVote(id, stars) : undefined}
  onDeleteVote={onDeleteVote && id ? () => onDeleteVote(id) : undefined}
  {voteBusy}
  historyView={data.historyView ?? null}
  onDeleteHistory={isHistory && onDeleteFromHistory && id ? () => onDeleteFromHistory(id) : undefined}
  prependMenuItems={historyMenu}
  {showMenu}
  {showTvOpenHint}
  {compact}
  {rank}
  {discussCommentCount}
  posterNote={hiddenInAnixart ? 'скрыт в Anixart' : null}
  onclick={openRelease}
  onFavoriteChange={handleFavoriteChange}
  onListStatusChange={handleListStatusChange}
  onMenuSelect={handleMenuSelect}
  onMetaClick={isTvMode() ? undefined : handleMetaClick}
/>
