<script lang="ts">
  import { onDestroy } from 'svelte';
  import { iconTags } from '../uikit-v3/icons';
  import UiBadge from '../uikit-v3/UiBadge.svelte';
  import UiIcon from '../uikit-v3/UiIcon.svelte';
  import UiIconButton from '../uikit-v3/UiIconButton.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../uikit-v3/UiPopupMenu.svelte';
  import { showToast } from '../../stores/toast';
  import { isMobileMode } from '../../platform/mobile';
  import {
    buildReleaseDefaultMenuItems,
    copyTextToClipboard,
    releasePublicUrl,
    type ReleaseMenuListStatus,
  } from '../../utils/release-menu';
  import { parseAltTitles } from '../../utils/titleInfo';
  import { formatHistoryViewTime, formatHistoryViewTimeShort } from '../../utils/historyFormat';
  import { isReleaseAnnounce } from '../../utils/release-card';
  import { isTvMode } from '../../platform/tv';
  import PosterImage from '../PosterImage.svelte';

  export type UiAnimeCardVariant = 'vertical' | 'horizontal';

  export type UiAnimeCardMetaKind =
    | 'category'
    | 'source'
    | 'studio'
    | 'author'
    | 'director'
    | 'season'
    | 'genre';

  export type UiAnimeCardListStatus = ReleaseMenuListStatus;

  const STATUS_BADGE: Record<UiAnimeCardListStatus, { label: string; tone: string }> = {
    watching: { label: 'смотрю', tone: 'watching' },
    planned: { label: 'в планах', tone: 'planned' },
    completed: { label: 'просмотрено', tone: 'completed' },
    on_hold: { label: 'отложено', tone: 'on-hold' },
    dropped: { label: 'брошено', tone: 'dropped' },
  };

  type Props = {
    variant?: UiAnimeCardVariant;
    title: string;
    posterUrl?: string | null;
    /** id релиза — для «Копировать ссылку» */
    releaseId?: number | string | null;
    /** Число серий или готовая строка («6 эп.») */
    episodes?: number | string | null;
    year?: number | string | null;
    rating?: number | string | null;
    ratingCount?: number | string | null;
    country?: string | null;
    genres?: string[];
    description?: string | null;
    /** Доп. факты для широкой горизонтальной карточки */
    status?: string | null;
    /** ReleaseStatus id: 3 = анонс */
    statusId?: number | null;
    studio?: string | null;
    source?: string | null;
    author?: string | null;
    director?: string | null;
    duration?: number | string | null;
    category?: string | null;
    favoritesCount?: number | null;
    titleOriginal?: string | null;
    /** Альтернативные названия (title_alt) */
    titleAlt?: string | null;
    /** 1 зима … 4 осень */
    season?: number | null;
    /** unix sec, для вычисления сезона если season пустой */
    airedOnDate?: number | null;
    isFavorite?: boolean;
    listStatus?: UiAnimeCardListStatus | null;
    /** Личная оценка 1–5 — для вкладки «Оценки» */
    myVote?: number | null;
    /** Дата оценки (unix sec, voted_at из API) */
    votedAt?: number | null;
    /** Выбор или изменение оценки звёздами прямо в карточке */
    onVote?: (stars: number) => void;
    /** Удаление личной оценки прямо в карточке */
    onDeleteVote?: () => void;
    voteBusy?: boolean;
    /** Последний просмотр — для вкладки «История» */
    historyView?: {
      episodeLabel?: string | null;
      dubberLabel?: string | null;
      viewedAt?: number | null;
    } | null;
    /** Быстрое удаление записи из истории */
    onDeleteHistory?: () => void;
    moreLabel?: string;
    /** Показывать ⋯ / ПКМ. По умолчанию да. */
    showMenu?: boolean;
    /** Кастомные пункты меню. Если не заданы — стандартное меню. */
    menuItems?: UiPopupMenuItem[];
    /** Доп. пункты перед стандартным меню (например «Удалить из истории») */
    prependMenuItems?: UiPopupMenuItem[];
    /** Показывать подсказку «Перейти к тайтлу» на TV при фокусе */
    showTvOpenHint?: boolean;
    /** Горизонтальная: без панели фактов, жанры — чипами (топы, рейтинги) */
    compact?: boolean;
    /** Плашка в углу постера («скрыт в Anixart») */
    posterNote?: string | null;
    /** Номер места в рейтинге (например, на странице «Популярное») */
    rank?: number | null;
    /** Счётчик комментариев за сегодня (для блока «Обсуждаемое сегодня») */
    discussCommentCount?: number | null;
    class?: string;
    onclick?: (e: MouseEvent) => void;
    onMore?: (e: MouseEvent) => void;
    onMenuSelect?: (id: string) => void;
    onFavoriteChange?: (next: boolean) => void;
    onListStatusChange?: (next: UiAnimeCardListStatus | null) => void;
    onGenreClick?: (genre: string, e: MouseEvent) => void;
    onMetaClick?: (kind: UiAnimeCardMetaKind, value: string, e: MouseEvent) => void;
  };

  let {
    variant = 'vertical',
    title,
    posterUrl = null,
    releaseId = null,
    episodes = null,
    year = null,
    rating = null,
    ratingCount = null,
    country = null,
    genres = [],
    description = null,
    status = null,
    statusId = null,
    studio = null,
    source = null,
    author = null,
    director = null,
    duration = null,
    category = null,
    favoritesCount = null,
    titleOriginal = null,
    titleAlt = null,
    season = null,
    airedOnDate = null,
    isFavorite = false,
    listStatus = null,
    myVote = null,
    votedAt = null,
    onVote,
    onDeleteVote,
    voteBusy = false,
    historyView = null,
    onDeleteHistory,
    moreLabel = 'Ещё',
    showMenu = true,
    menuItems,
    prependMenuItems,
    showTvOpenHint = false,
    compact = false,
    posterNote = null,
    rank = null,
    discussCommentCount = null,
    class: className = '',
    onclick,
    onMore,
    onMenuSelect,
    onFavoriteChange,
    onListStatusChange,
    onGenreClick,
    onMetaClick,
  }: Props = $props();

  let menuOpen = $state(false);
  let menuX = $state(0);
  let menuY = $state(0);
  let copiedTitleId = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  // Действия меню обновляют карточку сразу, до следующего обновления списка.
  let localFavorite = $derived(!!isFavorite);
  let localListStatus = $derived(listStatus ?? null);

  let moreGenresOpen = $state(false);
  let moreGenresTriggerEl = $state<HTMLElement | null>(null);
  let moreGenresX = $state(0);
  let moreGenresY = $state(0);

  const discussCommentInfo = $derived.by(() => {
    if (discussCommentCount == null || !Number.isFinite(discussCommentCount)) return null;
    const n = Math.max(0, Math.floor(discussCommentCount));
    const abs = n % 100;
    const last = abs % 10;
    let word = 'комментариев';
    if (abs > 10 && abs < 20) word = 'комментариев';
    else if (last === 1) word = 'комментарий';
    else if (last >= 2 && last <= 4) word = 'комментария';
    return {
      count: n.toLocaleString('ru-RU'),
      word,
    };
  });

  function toggleMoreGenres(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (moreGenresOpen) {
      moreGenresOpen = false;
      return;
    }
    const el = (e.currentTarget as HTMLElement) ?? moreGenresTriggerEl;
    if (el) {
      moreGenresTriggerEl = el;
      const r = el.getBoundingClientRect();
      moreGenresX = r.left + r.width / 2;
      moreGenresY = r.bottom;
    }
    moreGenresOpen = true;
  }

  function handleHiddenGenreSelect(genre: string) {
    moreGenresOpen = false;
    const synthetic = new MouseEvent('click');
    onGenreClick?.(genre, synthetic);
    onMetaClick?.('genre', genre, synthetic);
  }

  onDestroy(() => {
    if (copyTimer) clearTimeout(copyTimer);
  });

  const titleOriginalClean = $derived(
    titleOriginal?.trim() && titleOriginal.trim() !== title.trim() ? titleOriginal.trim() : null,
  );
  const altTitles = $derived(
    parseAltTitles(titleAlt).filter((t) => {
      const ru = title.trim();
      return t !== ru && t !== titleOriginalClean;
    }),
  );

  const defaultMenuItems = $derived(
    buildReleaseDefaultMenuItems({
      isFavorite: localFavorite,
      listStatus: localListStatus,
      releaseId,
      title,
      titleOriginal,
      titleAlt,
      copiedId: copiedTitleId,
    }),
  );

  const posterStatusBadge = $derived(
    localListStatus ? STATUS_BADGE[localListStatus] : null,
  );

  const resolvedMenu = $derived(
    !showMenu
      ? []
      : (menuItems ?? [...(prependMenuItems ?? []), ...defaultMenuItems]),
  );
  // Default actions are always available. Build their icons and submenus on demand.
  const hasMenu = $derived(showMenu && (menuItems == null || menuItems.length > 0));

  function episodesLabel(value: number | string | null | undefined): string | null {
    if (value == null || value === '') return null;
    if (typeof value === 'string') {
      return /эп/i.test(value) ? value : `${value} эп.`;
    }
    return `${value} эп.`;
  }

  function ratingLabel(value: number | string | null | undefined): string | null {
    if (value == null || value === '') return null;
    if (typeof value === 'number') {
      return Number.isInteger(value) ? value.toFixed(1) : String(Math.round(value * 100) / 100);
    }
    return String(value);
  }

  function durationLabel(value: number | string | null | undefined): string | null {
    if (value == null || value === '') return null;
    if (typeof value === 'string') return value;
    return `${value} мин`;
  }

  function formatCount(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 10_000) return `${Math.round(n / 1000)}K`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
    return String(n);
  }

  function seasonName(value: number | null | undefined): string {
    switch (value) {
      case 1: return 'зима';
      case 2: return 'весна';
      case 3: return 'лето';
      case 4: return 'осень';
      default: return '';
    }
  }

  function seasonFromAiredOn(ts: number | null | undefined): number | null {
    if (ts == null || ts <= 0) return null;
    const m = new Date(ts * 1000).getUTCMonth();
    if (m === 11 || m <= 1) return 1;
    if (m <= 4) return 2;
    if (m <= 7) return 3;
    return 4;
  }

  function withEllipsis(text: string): string {
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t) return t;
    if (/(?:\.\.\.|…)$/.test(t)) return t;
    return `${t}...`;
  }

  const isAnnounce = $derived(isReleaseAnnounce(status, statusId));

  const resolvedSeason = $derived.by(() => {
    if (season != null && season >= 1 && season <= 4) return season;
    const fromAired = seasonFromAiredOn(airedOnDate);
    if (fromAired != null) return fromAired;
    // Анонс без season в API — чаще указывают зиму ближайшего года
    if (isAnnounce && year != null && year !== '') return 1;
    return null;
  });

  const seasonLabel = $derived.by(() => {
    const name = seasonName(resolvedSeason);
    const y = year != null && year !== '' ? String(year) : '';
    if (name && y) return `${name} ${y} г.`;
    if (y) return `${y} г.`;
    if (name) return name;
    return null;
  });

  const ep = $derived(episodesLabel(episodes));
  const rate = $derived(ratingLabel(rating));
  const dur = $derived(durationLabel(duration));
  const descriptionText = $derived(description ? withEllipsis(description) : null);
  const deferPoster = isTvMode();
  const useDesktopVertical = $derived(!isMobileMode());
  const myVoteValue = $derived(
    typeof myVote === 'number' && myVote > 0 ? Math.min(5, Math.round(myVote)) : null,
  );

  const historyEpisode = $derived(historyView?.episodeLabel?.trim() || null);
  const historyDubber = $derived(historyView?.dubberLabel?.trim() || null);
  const historyTimeFull = $derived(
    typeof historyView?.viewedAt === 'number' && historyView.viewedAt > 0
      ? formatHistoryViewTime(historyView.viewedAt)
      : null,
  );
  const historyTimeShort = $derived(
    typeof historyView?.viewedAt === 'number' && historyView.viewedAt > 0
      ? formatHistoryViewTimeShort(historyView.viewedAt)
      : null,
  );
  const historyMetaParts = $derived.by((): string[] => {
    if (!historyView) return [];
    const parts: string[] = [];
    if (historyEpisode) parts.push(historyEpisode);
    if (historyDubber) parts.push(historyDubber);
    if (historyTimeFull) parts.push(historyTimeFull);
    return parts;
  });
  const hasHistoryView = $derived(historyMetaParts.length > 0);

  const verticalMetaLeft = $derived.by((): string[] => {
    if (historyMetaParts.length) return historyMetaParts;
    return [ep, year != null && year !== '' ? String(year) : null].filter(Boolean) as string[];
  });

  const desktopVerticalMeta = $derived.by((): string[] => {
    if (hasHistoryView) {
      if (historyDubber) return [historyDubber];
      const primary = ep || category?.trim() || null;
      return [primary, year != null && year !== '' ? String(year) : null].filter(Boolean) as string[];
    }
    const primary = ep || category?.trim() || null;
    return [primary, year != null && year !== '' ? String(year) : null].filter(Boolean) as string[];
  });

  const horizontalMeta = $derived.by((): string => {
    if (historyMetaParts.length) return historyMetaParts.join(' · ');
    // Мобильный список: коротко, как в референсе («19 эп • 4.9★»); год/страна/статус — на странице релиза.
    if (isMobileMode()) return ep || status || '';
    return [
      ep,
      year != null && year !== '' ? String(year) : null,
      country ? String(country) : null,
      status,
      dur,
    ]
      .filter(Boolean)
      .join(' · ');
  });

  const showSiteRating = $derived(!historyMetaParts.length && myVoteValue == null);

  const isOngoing = $derived(
    typeof status === 'string' && /выход|онгоинг|ongoing/i.test(status),
  );

  function pluralRu(n: number, one: string, few: string, many: string): string {
    const abs = Math.abs(n) % 100;
    const mod10 = abs % 10;
    if (abs > 10 && abs < 20) return many;
    if (mod10 > 1 && mod10 < 5) return few;
    if (mod10 === 1) return one;
    return many;
  }

  const ratingCountLabel = $derived.by((): string | null => {
    if (ratingCount == null || ratingCount === '') return null;
    if (typeof ratingCount === 'number') {
      if (ratingCount <= 0) return null;
      return `${formatCount(ratingCount)} ${pluralRu(ratingCount, 'оценка', 'оценки', 'оценок')}`;
    }
    const raw = String(ratingCount).trim();
    if (!raw) return null;
    const num = Number(raw.replace(/\s+/g, ''));
    if (Number.isFinite(num) && /^\d+$/.test(raw.replace(/\s+/g, ''))) {
      return `${formatCount(num)} ${pluralRu(num, 'оценка', 'оценки', 'оценок')}`;
    }
    return `${raw} оценок`;
  });

  function splitCsv(value: string | null | undefined): string[] {
    if (!value) return [];
    return value
      .split(/,\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  type CreditGroup = {
    kind: UiAnimeCardMetaKind;
    prefix: string;
    items: string[];
  };

  const creditGroups = $derived.by((): CreditGroup[] => {
    const groups: CreditGroup[] = [];
    const studios = splitCsv(studio);
    const authors = splitCsv(author);
    const directors = splitCsv(director);
    if (studios.length) {
      groups.push({ kind: 'studio', prefix: 'Студия', items: studios });
    }
    if (authors.length) {
      groups.push({ kind: 'author', prefix: groups.length ? 'автор' : 'Автор', items: authors });
    }
    if (directors.length) {
      groups.push({ kind: 'director', prefix: groups.length ? 'реж.' : 'Реж.', items: directors });
    }
    return groups;
  });

  const sourceClean = $derived(source?.trim() || null);
  const hasCreditsOrSource = $derived(creditGroups.length > 0 || !!sourceClean);

  const desktopSpecParts = $derived.by((): string[] => {
    const parts: string[] = [];
    if (category?.trim()) parts.push(category.trim());
    if (ep) parts.push(ep);
    if (dur) parts.push(dur);
    if (year != null && year !== '') parts.push(String(year));
    if (country?.trim()) parts.push(country.trim());
    return parts;
  });

  const MAX_WIDE_GENRES = 6;
  const MAX_COMPACT_GENRES = 4;
  const isUnvotedPicker = $derived(!!onVote && myVoteValue == null);
  const canEditVote = $derived(!!onVote && myVoteValue != null);
  const maxGenres = $derived(
    compact || (isUnvotedPicker && !isMobileMode()) ? MAX_COMPACT_GENRES : MAX_WIDE_GENRES,
  );
  const visibleGenres = $derived(genres.slice(0, maxGenres));
  const hiddenGenres = $derived(genres.slice(maxGenres));
  const hiddenGenreMenuItems = $derived(
    hiddenGenres.map(
      (genre): UiPopupMenuItem => ({
        id: genre,
        label: genre,
        icon: iconTags(16),
        disabled: !canLinkGenre,
      }),
    ),
  );

  const favoritesLabel = $derived(
    favoritesCount != null && favoritesCount > 0 ? formatCount(favoritesCount) : null,
  );

  const RU_MONTHS_SHORT = [
    'янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.',
    'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.',
  ];

  function formatVotedAt(ts: number | null | undefined, includeTime = true): string | null {
    if (typeof ts !== 'number' || ts <= 0) return null;
    const ms = ts > 1e12 ? ts : ts * 1000;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    const now = new Date();
    const day = d.getDate();
    const mon = RU_MONTHS_SHORT[d.getMonth()] ?? '';
    if (!includeTime) {
      return d.getFullYear() === now.getFullYear()
        ? `${day} ${mon}`
        : `${day} ${mon} ${String(d.getFullYear()).slice(-2)}`;
    }
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (d.getFullYear() === now.getFullYear()) {
      return `${day} ${mon} в ${hh}:${mm}`;
    }
    return `${day} ${mon} ${d.getFullYear()} в ${hh}:${mm}`;
  }

  const votedAtFull = $derived(formatVotedAt(votedAt, true));
  const votedAtShort = $derived(formatVotedAt(votedAt, false));

  let voteHover = $state(0);
  let editingVote = $state(false);

  $effect(() => {
    void myVoteValue;
    if (!voteBusy) {
      editingVote = false;
      voteHover = 0;
    }
  });

  function startEditVote(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!canEditVote || voteBusy) return;
    voteHover = 0;
    editingVote = true;
  }

  function cancelEditVote(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    editingVote = false;
    voteHover = 0;
  }

  function pickVote(stars: number, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (voteBusy) return;
    if (editingVote && myVoteValue === stars) {
      editingVote = false;
      voteHover = 0;
      return;
    }
    onVote?.(stars);
  }

  function removeVote(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (voteBusy) return;
    onDeleteVote?.();
  }

  function removeHistory(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    onDeleteHistory?.();
  }

  function onCardKeydown(e: KeyboardEvent) {
    if (!onclick || e.defaultPrevented || e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onclick(e as unknown as MouseEvent);
    }
  }

  function openMenuAt(clientX: number, clientY: number) {
    menuX = clientX;
    menuY = clientY;
    menuOpen = true;
  }

  function stopMore(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    onMore?.(e);
    if (hasMenu) {
      const btn = e.currentTarget as HTMLElement;
      const r = btn.getBoundingClientRect();
      openMenuAt(r.left + r.width / 2, r.bottom + 4);
    }
  }

  function onContextMenu(e: MouseEvent) {
    if (!hasMenu) return;
    e.preventDefault();
    e.stopPropagation();
    openMenuAt(e.clientX, e.clientY);
  }

  async function copyText(text: string) {
    return copyTextToClipboard(text);
  }

  function markCopied(id: string) {
    copiedTitleId = id;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedTitleId === id) copiedTitleId = null;
      copyTimer = null;
    }, 1400);
  }

  async function handleMenuSelect(id: string) {
    if (id === 'favorite') {
      const next = !localFavorite;
      localFavorite = next;
      onFavoriteChange?.(next);
      onMenuSelect?.(id);
      return;
    }

    if (id === 'status-none') {
      localListStatus = null;
      onListStatusChange?.(null);
      onMenuSelect?.(id);
      return;
    }

    const statusMatch = /^status-(watching|planned|completed|dropped|on_hold)$/.exec(id);
    if (statusMatch) {
      const next = statusMatch[1] as UiAnimeCardListStatus;
      localListStatus = next;
      onListStatusChange?.(next);
      onMenuSelect?.(id);
      return;
    }

    if (id === 'copy-link') {
      if (releaseId != null && String(releaseId).trim() !== '') {
        const ok = await copyText(releasePublicUrl(releaseId));
        if (ok) {
          markCopied('copy-link');
          showToast('Ссылка скопирована');
        }
      }
      onMenuSelect?.(id);
      return;
    }

    if (id === 'copy-title' || id === 'copy-title-ru') {
      const ok = await copyText(title.trim());
      if (ok) {
        markCopied(id === 'copy-title' ? 'copy-title-ru' : id);
        showToast('Название скопировано');
      }
      onMenuSelect?.(id);
      return;
    }
    if (id === 'copy-title-orig' && titleOriginalClean) {
      const ok = await copyText(titleOriginalClean);
      if (ok) {
        markCopied(id);
        showToast('Оригинальное название скопировано');
      }
      onMenuSelect?.(id);
      return;
    }
    const altMatch = /^copy-title-alt-(\d+)$/.exec(id);
    if (altMatch) {
      const value = altTitles[Number(altMatch[1])];
      if (value) {
        const ok = await copyText(value);
        if (ok) {
          markCopied(id);
          showToast('Альтернативное название скопировано');
        }
      }
      onMenuSelect?.(id);
      return;
    }
    onMenuSelect?.(id);
  }

  function stopGenre(genre: string, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    onGenreClick?.(genre, e);
    onMetaClick?.('genre', genre, e);
  }

  function stopMeta(kind: UiAnimeCardMetaKind, value: string, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    onMetaClick?.(kind, value, e);
  }

  const canLinkMeta = $derived(!!onMetaClick);
  const canLinkGenre = $derived(!!(onGenreClick || onMetaClick));
</script>

{#snippet votePicker()}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="ui-anime-card__rate"
    class:ui-anime-card__rate--busy={voteBusy}
    role="group"
    aria-label="Оценка"
    onmouseleave={() => (voteHover = 0)}
    onkeydown={(e) => e.stopPropagation()}
  >
    {#each [1, 2, 3, 4, 5] as n (n)}
      <button
        type="button"
        class="ui-anime-card__rate-star"
        class:ui-anime-card__rate-star--on={n <= voteHover}
        aria-label="{n} из 5"
        disabled={voteBusy}
        onmouseenter={() => (voteHover = n)}
        onfocus={() => (voteHover = n)}
        onblur={() => (voteHover = 0)}
        onclick={(e) => pickVote(n, e)}
      ><UiIcon name="star" size={variant === 'vertical' ? 20 : 26} active={n <= voteHover} /></button>
    {/each}
  </div>
{/snippet}

{#snippet posterBadges()}
  {#if rank != null && rank > 0}
    <UiBadge
      class={['ui-anime-card__rank', rank <= 3 && `ui-anime-card__rank--${rank}`]}
      label="#{rank}"
    />
  {/if}
  {#if posterNote}
    <UiBadge
      class={['ui-anime-card__poster-note', rank != null && rank > 0 && 'ui-anime-card__poster-note--below-rank']}
      label={posterNote}
    />
  {/if}
{/snippet}

{#snippet statusBadge()}
  {#if posterStatusBadge}
    <UiBadge
      class={[
        'ui-anime-card__status-badge',
        variant === 'horizontal' && 'ui-anime-card__status-badge--below',
        `ui-anime-card__status-badge--${posterStatusBadge.tone}`,
      ]}
      label={posterStatusBadge.label}
    />
  {/if}
{/snippet}

{#if variant === 'vertical'}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div data-ukv3="AnimeCard"
    class="ui-anime-card ui-anime-card--vertical {className}"
    class:ui-anime-card--menu-open={menuOpen}
    role={onclick ? 'button' : 'group'}
    tabindex={onclick ? 0 : undefined}
    aria-label={onclick ? title : undefined}
    onclick={onclick}
    onkeydown={onCardKeydown}
    oncontextmenu={onContextMenu}
  >
    <div class="ui-anime-card__poster">
      {#if posterUrl}
        <PosterImage src={posterUrl} thumb="cardVertical" adaptive alt="" loading="lazy" />
      {:else}
        <span class="ui-anime-card__poster-fallback" aria-hidden="true"></span>
      {/if}
      <span class="ui-anime-card__poster-veil" aria-hidden="true"></span>
      {@render posterBadges()}
      {#if hasMenu}
        <span class="ui-anime-card__more-slot">
          <UiIconButton
            size="sm"
            label={moreLabel}
            class="ui-anime-card__more"
            ariaHaspopup="menu"
            ariaExpanded={menuOpen}
            onclick={stopMore}
          >
            <UiIcon name="more-horizontal" size={16} />
          </UiIconButton>
        </span>
      {/if}
      {@render statusBadge()}
      {#if showTvOpenHint}
        <span class="ui-anime-card__tv-open-hint" aria-hidden="true">
          <span class="ui-anime-card__tv-open-hint-scrim"></span>
          <span class="ui-anime-card__tv-open-hint-content">
            <span class="ui-anime-card__tv-open-hint-icon"><UiIcon name="chevron-right" size={28} /></span>
            <span class="ui-anime-card__tv-open-hint-label">Перейти к тайтлу</span>
          </span>
        </span>
      {/if}
    </div>
    <div class="ui-anime-card__body">
      <h3 class="ui-anime-card__title">{title}</h3>
      {#if useDesktopVertical}
        <div class="ui-anime-card__v-bottom">
          {#if isAnnounce}
            <p class="ui-anime-card__meta ui-anime-card__v-facts">
              <span class="ui-anime-card__meta-left">
                <span class="ui-anime-card__meta-text">{seasonLabel ? seasonLabel : 'Скоро'}</span>
              </span>
            </p>
          {:else if desktopVerticalMeta.length || ((hasHistoryView || myVoteValue != null || isUnvotedPicker) && rate)}
            <p class="ui-anime-card__meta ui-anime-card__v-facts">
              <span class="ui-anime-card__meta-left">
                {#each desktopVerticalMeta as part, i (part)}
                  {#if i > 0}<span class="ui-anime-card__v-sep" aria-hidden="true">·</span>{/if}
                  <span class="ui-anime-card__meta-text">{part}</span>
                {/each}
                {#if (hasHistoryView || myVoteValue != null || isUnvotedPicker) && rate}
                  {#if desktopVerticalMeta.length}
                    <span class="ui-anime-card__v-sep" aria-hidden="true">·</span>
                  {/if}
                  <span class="ui-anime-card__v-site-rate" title="Рейтинг на сайте">
                    <span class="ui-anime-card__rating-star" aria-hidden="true"><UiIcon name="star" size={10} active /></span>
                    <span>{rate}</span>
                  </span>
                {/if}
              </span>
            </p>
          {/if}

          {#if hasHistoryView}
            <div class="ui-anime-card__v-footer">
              {#if historyEpisode}
                <UiBadge
                  class="ui-anime-card__v-pill ui-anime-card__v-pill--history"
                  title={historyDubber ? `${historyEpisode} · ${historyDubber}` : historyEpisode}
                >
                  <span class="ui-anime-card__v-history-ico" aria-hidden="true"><UiIcon name="play" size={9} /></span>
                  <span class="ui-anime-card__v-pill-text">{historyEpisode}</span>
                </UiBadge>
              {/if}
              {#if historyTimeShort}
                <span class="ui-anime-card__v-vote-date" title={historyTimeFull ?? undefined}>
                  {historyTimeShort}
                </span>
              {:else if favoritesLabel}
                <span
                  class="ui-anime-card__fav-stat ui-anime-card__fav-stat--v"
                  class:ui-anime-card__fav-stat--active={localFavorite}
                  title="В избранном"
                >
                  <span class="ui-anime-card__fav-stat-icon" aria-hidden="true"><UiIcon name="bookmark" size={12} active={localFavorite} /></span>
                  <span>{favoritesLabel}</span>
                </span>
              {/if}
            </div>
          {:else if isUnvotedPicker}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div
              class="ui-anime-card__v-rate-tray"
              class:ui-anime-card__rate--busy={voteBusy}
              role="group"
              aria-label="Оценить релиз"
              onmouseleave={() => (voteHover = 0)}
              onclick={(e) => e.stopPropagation()}
              onkeydown={(e) => e.stopPropagation()}
            >
              {#each [1, 2, 3, 4, 5] as n (n)}
                <button
                  type="button"
                  class="ui-anime-card__v-rate-star"
                  class:ui-anime-card__v-rate-star--on={n <= voteHover}
                  aria-label="Оценка {n} из 5"
                  disabled={voteBusy}
                  onmouseenter={() => (voteHover = n)}
                  onfocus={() => (voteHover = n)}
                  onblur={() => (voteHover = 0)}
                  onclick={(e) => pickVote(n, e)}
                ><UiIcon name="star" size={15} active={n <= voteHover} /></button>
              {/each}
            </div>
          {:else if isAnnounce || myVoteValue != null || (showSiteRating && rate) || favoritesLabel || localFavorite}
            <div class="ui-anime-card__v-footer">
              {#if isAnnounce}
                <UiBadge class="ui-anime-card__v-pill ui-anime-card__v-pill--announce" label="Анонс" />
              {:else if myVoteValue != null}
                {#if editingVote}
                  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                  <div
                    class="ui-anime-card__v-vote-edit"
                    class:ui-anime-card__rate--busy={voteBusy}
                    role="group"
                    aria-label="Изменить оценку"
                    onmouseleave={() => (voteHover = 0)}
                    onclick={(e) => e.stopPropagation()}
                    onkeydown={(e) => e.stopPropagation()}
                  >
                    <div class="ui-anime-card__v-vote-edit-stars">
                      {#each [1, 2, 3, 4, 5] as n (n)}
                        {@const filled = voteHover > 0 ? n <= voteHover : n <= myVoteValue}
                        <button
                          type="button"
                          class="ui-anime-card__v-edit-star"
                          class:ui-anime-card__v-edit-star--on={filled}
                          aria-label="Поставить {n} из 5"
                          disabled={voteBusy}
                          onmouseenter={() => (voteHover = n)}
                          onfocus={() => (voteHover = n)}
                          onblur={() => (voteHover = 0)}
                          onclick={(e) => pickVote(n, e)}
                        ><UiIcon name="star" size={12} active={filled} /></button>
                      {/each}
                    </div>
                    <div class="ui-anime-card__v-vote-edit-actions">
                      {#if onDeleteVote}
                        <button
                          type="button"
                          class="ui-anime-card__vote-icon-btn ui-anime-card__vote-icon-btn--danger"
                          title="Удалить оценку"
                          aria-label="Удалить оценку"
                          disabled={voteBusy}
                          onclick={removeVote}
                        ><UiIcon name="trash-2" size={11} /></button>
                      {/if}
                      <button
                        type="button"
                        class="ui-anime-card__vote-icon-btn"
                        title="Отмена"
                        aria-label="Отменить изменение оценки"
                        disabled={voteBusy}
                        onclick={cancelEditVote}
                      ><UiIcon name="x" size={11} /></button>
                    </div>
                  </div>
                {:else}
                  {#if canEditVote}
                    <button
                      type="button"
                      class="ui-anime-card__v-pill ui-anime-card__v-pill--vote ui-anime-card__v-pill--editable"
                      title="Изменить оценку"
                      aria-label="Оценка {myVoteValue} из 5 — изменить"
                      onclick={startEditVote}
                    >
                      <span class="ui-anime-card__my-vote-stars">
                        {#each [1, 2, 3, 4, 5] as n (n)}
                          <span
                            class="ui-anime-card__my-vote-star"
                            class:ui-anime-card__my-vote-star--on={n <= myVoteValue}
                            aria-hidden="true"
                          ><UiIcon name="star" size={11} active /></span>
                        {/each}
                      </span>
                      <span class="ui-anime-card__v-edit-ico" aria-hidden="true"><UiIcon name="pencil" size={10} /></span>
                    </button>
                  {:else}
                    <span
                      class="ui-anime-card__v-pill ui-anime-card__v-pill--vote"
                      title="Оценка {myVoteValue} из 5"
                      aria-label="Оценка {myVoteValue} из 5"
                    >
                      <span class="ui-anime-card__my-vote-stars">
                        {#each [1, 2, 3, 4, 5] as n (n)}
                          <span
                            class="ui-anime-card__my-vote-star"
                            class:ui-anime-card__my-vote-star--on={n <= myVoteValue}
                            aria-hidden="true"
                          ><UiIcon name="star" size={11} active /></span>
                        {/each}
                      </span>
                    </span>
                  {/if}
                  {#if votedAtShort}
                    <span class="ui-anime-card__v-vote-date" title={votedAtFull ?? undefined}>
                      {votedAtShort}
                    </span>
                  {:else if favoritesLabel}
                    <span
                      class="ui-anime-card__fav-stat ui-anime-card__fav-stat--v"
                      class:ui-anime-card__fav-stat--active={localFavorite}
                      title="В избранном"
                    >
                      <span class="ui-anime-card__fav-stat-icon" aria-hidden="true"><UiIcon name="bookmark" size={12} active={localFavorite} /></span>
                      <span>{favoritesLabel}</span>
                    </span>
                  {:else if localFavorite}
                    <span
                      class="ui-anime-card__fav-stat ui-anime-card__fav-stat--v ui-anime-card__fav-stat--active"
                      role="img" aria-label="В избранном"
                    >
                      <span class="ui-anime-card__fav-stat-icon" aria-hidden="true"><UiIcon name="bookmark" size={12} active /></span>
                    </span>
                  {/if}
                {/if}
              {:else if showSiteRating && rate}
                <UiBadge class="ui-anime-card__v-pill ui-anime-card__v-pill--rating">
                  <span class="ui-anime-card__rating-star" aria-hidden="true"><UiIcon name="star" size={11} active /></span>
                  <span class="ui-anime-card__v-rating-val">{rate}</span>
                </UiBadge>
              {/if}

              {#if myVoteValue == null}
                {#if favoritesLabel}
                  <span
                    class="ui-anime-card__fav-stat ui-anime-card__fav-stat--v"
                    class:ui-anime-card__fav-stat--active={localFavorite}
                    title="В избранном"
                  >
                    <span class="ui-anime-card__fav-stat-icon" aria-hidden="true"><UiIcon name="bookmark" size={12} active={localFavorite} /></span>
                    <span>{favoritesLabel}</span>
                  </span>
                {:else if localFavorite}
                  <span
                    class="ui-anime-card__fav-stat ui-anime-card__fav-stat--v ui-anime-card__fav-stat--active"
                    role="img" aria-label="В избранном"
                  >
                    <span class="ui-anime-card__fav-stat-icon" aria-hidden="true"><UiIcon name="bookmark" size={12} active /></span>
                  </span>
                {/if}
              {/if}
            </div>
          {/if}
        </div>
      {:else if isAnnounce}
        <p class="ui-anime-card__meta">
          <span class="ui-anime-card__meta-left">
            <span class="ui-anime-card__meta-text">
              Анонс{seasonLabel ? ` ${seasonLabel}` : ''}
            </span>
          </span>
          {#if localFavorite}
            <span class="ui-anime-card__favorite" role="img" aria-label="В избранном"><UiIcon name="bookmark" size={12} active /></span>
          {/if}
        </p>
      {:else if verticalMetaLeft.length || showSiteRating || myVoteValue != null || localFavorite}
        <p class="ui-anime-card__meta">
          {#if verticalMetaLeft.length}
            <span class="ui-anime-card__meta-left">
              {#each verticalMetaLeft as part, i (part)}
                {#if i > 0}<span class="ui-anime-card__meta-sep" aria-hidden="true">·</span>{/if}
                <span class="ui-anime-card__meta-text">{part}</span>
              {/each}
            </span>
          {/if}
          {#if myVoteValue != null}
            <span class="ui-anime-card__my-vote" title="Моя оценка" aria-label="Оценка {myVoteValue} из 5">
              <span class="ui-anime-card__my-vote-stars">
                {#each [1, 2, 3, 4, 5] as n (n)}
                  <span
                    class="ui-anime-card__my-vote-star"
                    class:ui-anime-card__my-vote-star--on={n <= myVoteValue}
                    aria-hidden="true"
                  ><UiIcon name="star" size={11} active /></span>
                {/each}
              </span>
            </span>
          {:else if showSiteRating && rate}
            <span class="ui-anime-card__score ui-anime-card__score--inline">
              <span class="ui-anime-card__score-star" aria-hidden="true"><UiIcon name="star" size={11} active /></span>
              <span class="ui-anime-card__score-value">{rate}</span>
            </span>
          {/if}
          {#if localFavorite}
            <span class="ui-anime-card__favorite" role="img" aria-label="В избранном"><UiIcon name="bookmark" size={12} active /></span>
          {/if}
        </p>
      {/if}
      {#if !useDesktopVertical && isUnvotedPicker}{@render votePicker()}{/if}
    </div>
  </div>
{:else}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div data-ukv3="AnimeCard"
    class="ui-anime-card ui-anime-card--horizontal {className}"
    class:ui-anime-card--compact={compact}
    class:ui-anime-card--menu-open={menuOpen}
    role={onclick ? 'button' : 'group'}
    tabindex={onclick ? 0 : undefined}
    aria-label={onclick ? title : undefined}
    onclick={onclick}
    onkeydown={onCardKeydown}
    oncontextmenu={onContextMenu}
  >
    <div class="ui-anime-card__media">
      <div class="ui-anime-card__poster ui-anime-card__poster--h">
        {#if posterUrl}
          <PosterImage src={posterUrl} thumb="cardHorizontal" adaptive alt="" loading="lazy" />
        {:else}
          <span class="ui-anime-card__poster-fallback" aria-hidden="true"></span>
        {/if}
        <span class="ui-anime-card__poster-veil" aria-hidden="true"></span>
        {@render posterBadges()}
      </div>
      {@render statusBadge()}
    </div>

    <div class="ui-anime-card__content">
      <div class="ui-anime-card__title-row">
        <div class="ui-anime-card__titles">
          <h3 class="ui-anime-card__title ui-anime-card__title--h">{title}</h3>
          {#if titleOriginal}
            <p class="ui-anime-card__title-orig">{titleOriginal}</p>
          {/if}
        </div>
        {#if !isMobileMode()}
          <div
            class="ui-anime-card__head-right"
            class:ui-anime-card__head-right--dual-actions={hasHistoryView && !!onDeleteHistory && hasMenu}
          >
            {#if discussCommentInfo}
              <div class="ui-anime-card__discuss-col" title="Комментарии за сегодня">
                <span class="ui-anime-card__discuss-big">
                  <span class="ui-anime-card__discuss-icon" aria-hidden="true"><UiIcon name="message-circle" size={14} /></span>
                  <span class="ui-anime-card__discuss-val">{discussCommentInfo.count}</span>
                </span>
                <span class="ui-anime-card__discuss-sub">{discussCommentInfo.word}</span>
              </div>
            {:else if hasHistoryView}
              <div class="ui-anime-card__history-col">
                {#if historyEpisode || historyDubber}
                  <span class="ui-anime-card__history-pill">
                    {#if historyEpisode}
                      <span class="ui-anime-card__history-ep">
                        <span class="ui-anime-card__history-ep-ico" aria-hidden="true"><UiIcon name="play" size={10} /></span>
                        <span>{historyEpisode}</span>
                      </span>
                    {/if}
                    {#if historyDubber}
                      <span
                        class="ui-anime-card__history-dub"
                        class:ui-anime-card__history-dub--sep={!!historyEpisode}
                      >{historyDubber}</span>
                    {/if}
                  </span>
                {/if}
                {#if historyTimeFull}
                  <span class="ui-anime-card__history-time">
                    <span class="ui-anime-card__history-time-ico" aria-hidden="true"><UiIcon name="clock" size={11} /></span>
                    <span>{historyTimeFull}</span>
                  </span>
                {/if}
              </div>
            {:else if isAnnounce}
              <span class="ui-anime-card__season-chip">
                <span class="ui-anime-card__season-chip-icon" aria-hidden="true"><UiIcon name="calendar" size={13} /></span>
                <span class="ui-anime-card__season-chip-text">
                  Анонс{seasonLabel ? ` ${seasonLabel}` : ''}
                </span>
              </span>
            {:else if myVoteValue != null}
              <div class="ui-anime-card__vote-col">
                {#if editingVote}
                  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                  <div
                    class="ui-anime-card__h-vote-edit"
                    class:ui-anime-card__rate--busy={voteBusy}
                    role="group"
                    aria-label="Изменить оценку"
                    onmouseleave={() => (voteHover = 0)}
                    onclick={(e) => e.stopPropagation()}
                    onkeydown={(e) => e.stopPropagation()}
                  >
                    <div class="ui-anime-card__h-vote-edit-stars">
                      {#each [1, 2, 3, 4, 5] as n (n)}
                        {@const filled = voteHover > 0 ? n <= voteHover : n <= myVoteValue}
                        <button
                          type="button"
                          class="ui-anime-card__h-edit-star"
                          class:ui-anime-card__h-edit-star--on={filled}
                          aria-label="Поставить {n} из 5"
                          disabled={voteBusy}
                          onmouseenter={() => (voteHover = n)}
                          onfocus={() => (voteHover = n)}
                          onblur={() => (voteHover = 0)}
                          onclick={(e) => pickVote(n, e)}
                        ><UiIcon name="star" size={15} active={filled} /></button>
                      {/each}
                    </div>
                    {#if onDeleteVote}
                      <button
                        type="button"
                        class="ui-anime-card__vote-icon-btn ui-anime-card__vote-icon-btn--danger"
                        title="Удалить оценку"
                        aria-label="Удалить оценку"
                        disabled={voteBusy}
                        onclick={removeVote}
                      ><UiIcon name="trash-2" size={13} /></button>
                    {/if}
                    <button
                      type="button"
                      class="ui-anime-card__vote-icon-btn"
                      title="Отмена"
                      aria-label="Отменить изменение оценки"
                      disabled={voteBusy}
                      onclick={cancelEditVote}
                    ><UiIcon name="x" size={13} /></button>
                  </div>
                {:else}
                  <div class="ui-anime-card__vote-top">
                    {#if canEditVote}
                      <button
                        type="button"
                        class="ui-anime-card__vote-pill ui-anime-card__vote-pill--editable"
                        title="Изменить оценку"
                        aria-label="Оценка {myVoteValue} из 5 — изменить"
                        onclick={startEditVote}
                      >
                        <span class="ui-anime-card__my-vote-stars">
                          {#each [1, 2, 3, 4, 5] as n (n)}
                            <span
                              class="ui-anime-card__my-vote-star"
                              class:ui-anime-card__my-vote-star--on={n <= myVoteValue}
                              aria-hidden="true"
                            ><UiIcon name="star" size={13} active /></span>
                          {/each}
                        </span>
                        <span class="ui-anime-card__vote-edit-label">
                          <span class="ui-anime-card__vote-edit-icon" aria-hidden="true"><UiIcon name="pencil" size={11} /></span>
                          <span>Изм.</span>
                        </span>
                      </button>
                    {:else}
                      <span
                        class="ui-anime-card__vote-pill"
                        title="Оценка {myVoteValue} из 5"
                        aria-label="Оценка {myVoteValue} из 5"
                      >
                        <span class="ui-anime-card__my-vote-stars">
                          {#each [1, 2, 3, 4, 5] as n (n)}
                            <span
                              class="ui-anime-card__my-vote-star"
                              class:ui-anime-card__my-vote-star--on={n <= myVoteValue}
                              aria-hidden="true"
                            ><UiIcon name="star" size={13} active /></span>
                          {/each}
                        </span>
                      </span>
                    {/if}
                  </div>
                {/if}
                {#if votedAtFull}
                  <span class="ui-anime-card__rating-sub">{votedAtFull}</span>
                {/if}
              </div>
            {:else if showSiteRating && rate}
              <div class="ui-anime-card__rating-col">
                <span class="ui-anime-card__rating-big">
                  <span class="ui-anime-card__rating-star" aria-hidden="true"><UiIcon name="star" size={13} active /></span>
                  <span class="ui-anime-card__rating-val">{rate}</span>
                </span>
                {#if ratingCountLabel}
                  <span class="ui-anime-card__rating-sub">{ratingCountLabel}</span>
                {/if}
              </div>
            {/if}

            {#if hasMenu || (hasHistoryView && onDeleteHistory)}
              <span class="ui-anime-card__more-slot ui-anime-card__more-slot--inline">
                {#if hasHistoryView && onDeleteHistory}
                  <UiIconButton
                    size="sm"
                    label="Удалить из истории"
                    class="ui-anime-card__more ui-anime-card__more--plain ui-anime-card__more--danger"
                    onclick={removeHistory}
                  >
                    <UiIcon name="trash-2" size={14} />
                  </UiIconButton>
                {/if}
                {#if hasMenu}
                  <UiIconButton
                    size="sm"
                    label={moreLabel}
                    class="ui-anime-card__more ui-anime-card__more--plain"
                    ariaHaspopup="menu"
                    ariaExpanded={menuOpen}
                    onclick={stopMore}
                  >
                    <UiIcon name="more-horizontal" size={16} />
                  </UiIconButton>
                {/if}
              </span>
            {/if}
          </div>
        {:else if hasMenu}
          <span class="ui-anime-card__more-slot ui-anime-card__more-slot--inline">
            <UiIconButton
              size="sm"
              label={moreLabel}
              class="ui-anime-card__more ui-anime-card__more--plain"
              ariaHaspopup="menu"
              ariaExpanded={menuOpen}
              onclick={stopMore}
            >
              <UiIcon name="more-horizontal" size={16} />
            </UiIconButton>
          </span>
        {/if}
      </div>

      {#if isMobileMode()}
        <div class="ui-anime-card__stats">
          {#if isAnnounce}
            <span class="ui-anime-card__season-chip">
              <span class="ui-anime-card__season-chip-icon" aria-hidden="true"><UiIcon name="calendar" size={13} /></span>
              <span class="ui-anime-card__season-chip-text">
                Анонс{seasonLabel ? ` ${seasonLabel}` : ''}
              </span>
            </span>
            {#if localFavorite}
              <span class="ui-anime-card__favorite ui-anime-card__favorite--h" role="img" aria-label="В избранном"><UiIcon name="bookmark" size={16} active /></span>
            {/if}
          {:else}
            {#if myVoteValue != null}
              <span class="ui-anime-card__my-vote ui-anime-card__my-vote--h" title="Моя оценка" aria-label="Оценка {myVoteValue} из 5">
                <span class="ui-anime-card__my-vote-stars">
                  {#each [1, 2, 3, 4, 5] as n (n)}
                    <span
                      class="ui-anime-card__my-vote-star"
                      class:ui-anime-card__my-vote-star--on={n <= myVoteValue}
                      aria-hidden="true"
                    ><UiIcon name="star" size={12} active /></span>
                  {/each}
                </span>
              </span>
            {:else if showSiteRating && rate}
              <span class="ui-anime-card__score">
                <span class="ui-anime-card__score-star" aria-hidden="true"><UiIcon name="star" size={12} active /></span>
                <span class="ui-anime-card__score-value">{rate}</span>
                {#if ratingCount != null && ratingCount !== ''}
                  <span class="ui-anime-card__score-count">{ratingCount}</span>
                {/if}
              </span>
            {/if}
            {#if localFavorite}
              <span class="ui-anime-card__favorite ui-anime-card__favorite--h" role="img" aria-label="В избранном"><UiIcon name="bookmark" size={16} active /></span>
            {/if}
            {#if horizontalMeta}
              <span class="ui-anime-card__meta ui-anime-card__meta--inline">{horizontalMeta}</span>
            {/if}
          {/if}
        </div>
      {:else if desktopSpecParts.length || (!isAnnounce && status) || ((hasHistoryView || myVoteValue != null) && rate)}
        <div class="ui-anime-card__stats">
          <span class="ui-anime-card__meta ui-anime-card__meta--inline ui-anime-card__facts">
            {#each desktopSpecParts as part, idx (part + idx)}
              {#if idx > 0}
                <span class="ui-anime-card__fact-sep" aria-hidden="true">·</span>
              {/if}
              <span class="ui-anime-card__fact">{part}</span>
            {/each}
            {#if !isAnnounce && status}
              {#if desktopSpecParts.length}
                <span class="ui-anime-card__fact-sep" aria-hidden="true">·</span>
              {/if}
              <span class="ui-anime-card__fact" class:ui-anime-card__fact--ongoing={isOngoing}>
                {#if isOngoing}
                  <span class="ui-anime-card__status-dot" aria-hidden="true"></span>
                {/if}
                <span>{status}</span>
              </span>
            {/if}
            {#if (hasHistoryView || myVoteValue != null || discussCommentInfo != null) && rate && !isAnnounce}
              {#if desktopSpecParts.length || status}
                <span class="ui-anime-card__fact-sep" aria-hidden="true">·</span>
              {/if}
              <span class="ui-anime-card__fact ui-anime-card__fact--rate" title="Рейтинг на сайте">
                <span class="ui-anime-card__rating-star" aria-hidden="true"><UiIcon name="star" size={11} active /></span>
                <span>{rate}</span>
              </span>
            {:else if discussCommentInfo != null && isAnnounce}
              {#if desktopSpecParts.length || status}
                <span class="ui-anime-card__fact-sep" aria-hidden="true">·</span>
              {/if}
              <span class="ui-anime-card__fact">Анонс{seasonLabel ? ` ${seasonLabel}` : ''}</span>
            {/if}
          </span>
        </div>
      {/if}

      {#if isMobileMode() && isUnvotedPicker}{@render votePicker()}{/if}

      {#if descriptionText}
        <p class="ui-anime-card__desc">{descriptionText}</p>
      {/if}

      {#if !compact && hasCreditsOrSource}
        <p class="ui-anime-card__credits">
          {#each creditGroups as group, gi (group.kind)}
            {#if gi > 0}<span class="ui-anime-card__credit-sep"> · </span>{/if}
            <span class="ui-anime-card__credit-label">{group.prefix} </span>
            {#each group.items as item, ii (item)}
              {#if ii > 0}<span class="ui-anime-card__credit-sep">, </span>{/if}
              {#if canLinkMeta}
                <button
                  type="button"
                  class="ui-anime-card__link"
                  onclick={(e) => stopMeta(group.kind, item, e)}
                >{item}</button>
              {:else}
                <span class="ui-anime-card__link ui-anime-card__link--static">{item}</span>
              {/if}
            {/each}
          {/each}
          {#if sourceClean}
            {#if creditGroups.length}<span class="ui-anime-card__credit-sep"> · </span>{/if}
            <span class="ui-anime-card__credit-label">источник: </span>
            {#if canLinkMeta}
              <button
                type="button"
                class="ui-anime-card__link"
                onclick={(e) => stopMeta('source', sourceClean, e)}
              >{sourceClean}</button>
            {:else}
              <span class="ui-anime-card__link ui-anime-card__link--static">{sourceClean}</span>
            {/if}
          {/if}
        </p>
      {/if}

      {#if genres.length || (!isMobileMode() && (isUnvotedPicker || favoritesLabel || localFavorite))}
        <div class="ui-anime-card__meta-panel">
          {#if genres.length}
            <div class="ui-anime-card__chips">
              {#each visibleGenres as genre (genre)}
                {#if canLinkGenre}
                  <button
                    type="button"
                    class="ui-anime-card__chip"
                    onclick={(e) => stopGenre(genre, e)}
                  >{genre}</button>
                {:else}
                  <span class="ui-anime-card__chip">{genre}</span>
                {/if}
              {/each}
              {#if hiddenGenres.length}
                <button
                  type="button"
                  bind:this={moreGenresTriggerEl}
                  class="ui-anime-card__chip ui-anime-card__chip--more"
                  class:ui-anime-card__chip--more-open={moreGenresOpen}
                  aria-haspopup="menu"
                  aria-expanded={moreGenresOpen}
                  onclick={toggleMoreGenres}
                >+{hiddenGenres.length}</button>
              {/if}
            </div>
          {/if}

          {#if !isMobileMode() && isUnvotedPicker}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div
              class="ui-anime-card__h-rate-pill"
              class:ui-anime-card__rate--busy={voteBusy}
              role="group"
              aria-label="Оценить релиз"
              onmouseleave={() => (voteHover = 0)}
              onclick={(e) => e.stopPropagation()}
              onkeydown={(e) => e.stopPropagation()}
            >
              <span class="ui-anime-card__h-rate-label">
                {voteHover > 0 ? `${voteHover} / 5` : 'Оценить'}
              </span>
              <span class="ui-anime-card__h-rate-stars">
                {#each [1, 2, 3, 4, 5] as n (n)}
                  <button
                    type="button"
                    class="ui-anime-card__h-edit-star"
                    class:ui-anime-card__h-edit-star--on={n <= voteHover}
                    aria-label="Оценка {n} из 5"
                    disabled={voteBusy}
                    onmouseenter={() => (voteHover = n)}
                    onfocus={() => (voteHover = n)}
                    onblur={() => (voteHover = 0)}
                    onclick={(e) => pickVote(n, e)}
                  ><UiIcon name="star" size={15} active={n <= voteHover} /></button>
                {/each}
              </span>
            </div>
          {/if}

          {#if !isMobileMode() && favoritesLabel}
            <span
              class="ui-anime-card__fav-stat"
              class:ui-anime-card__fav-stat--active={localFavorite}
              title="В избранном"
            >
              <span class="ui-anime-card__fav-stat-icon" aria-hidden="true"><UiIcon name="bookmark" size={13} active={localFavorite} /></span>
              <span>{favoritesLabel}</span>
            </span>
          {:else if !isMobileMode() && localFavorite}
            <span class="ui-anime-card__fav-stat ui-anime-card__fav-stat--active" role="img" aria-label="В избранном">
              <span class="ui-anime-card__fav-stat-icon" aria-hidden="true"><UiIcon name="bookmark" size={13} active /></span>
            </span>
          {/if}
        </div>
      {/if}
    </div>
  </div>
{/if}

{#if (moreGenresOpen || !deferPoster) && hiddenGenreMenuItems.length}
  <UiPopupMenu
    open={moreGenresOpen}
    x={moreGenresX}
    y={moreGenresY}
    placement="anchor"
    anchor={moreGenresTriggerEl}
    dropdown={true}
    items={hiddenGenreMenuItems}
    onClose={() => { moreGenresOpen = false; }}
    onSelect={handleHiddenGenreSelect}
  />
{/if}

{#if hasMenu && (menuOpen || import.meta.env.VITE_TV_MODE !== '1')}
  <UiPopupMenu
    open={menuOpen}
    x={menuX}
    y={menuY}
    items={resolvedMenu}
    onClose={() => { menuOpen = false; }}
    onSelect={handleMenuSelect}
  />
{/if}
