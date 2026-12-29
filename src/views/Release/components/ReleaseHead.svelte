<script lang="ts">
  import { on } from 'svelte/events';
  import { onDestroy, type Snippet } from 'svelte';
  import { titlebarReleaseActions } from '../../../stores/titlebar-release-actions';
  import { randomReleaseId, shuffleRandomRelease } from '../../../stores/random-release';
  import type { UiSelectOption } from '../../../components/uikit-v3/types';
  import { canDownloadTitles } from '../../../platform/downloads';
  import { shellIconStatus } from '../../../components/uikit-v3/icons';
  import UiBadge from '../../../components/uikit-v3/UiBadge.svelte';
  import UiButton from '../../../components/uikit-v3/UiButton.svelte';
  import UiIcon from '../../../components/uikit-v3/UiIcon.svelte';
  import UiIslandBar from '../../../components/uikit-v3/UiIslandBar.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../../../components/uikit-v3/UiPopupMenu.svelte';
  import TitleInfoTrigger from '../../../components/TitleInfoTrigger.svelte';
  import ReleaseMetaInfoIcon from './ReleaseMetaInfoIcon.svelte';
  import type { ReleaseMetaInfoRow } from '../_metaInfo';
  import type { ListStatusId } from '../_types';
  import { openImageLightbox, openImageLightboxGallery, formatVoteCount } from '../_utils';
  import { requestOpenExternal } from '../../../utils/external-link';
  import { toPosterDisplayUrl } from '../../../utils/posterUrl';
  import PosterImage from '../../../components/PosterImage.svelte';
  import AnimatedMediaOverlay from '../../../components/AnimatedMediaOverlay.svelte';
  import { isMobileMode } from '../../../platform/mobile';
  import { uiScrollBehavior, isTvMode } from '../../../platform/tv';
  import { openSearchPage } from '../../../search-controller';

  interface Props {
    releaseId?:      number;
    posterUrl:       string;
    /** Anixart 11+: анимированный постер (видео) */
    posterAnimation?: string;
    title:           string;
    titleRu:         string;
    titleOriginal:   string;
    titleAlt:        string;
    ageRateText:     string;
    ageIsRestricted: boolean;
    isFavorite:      boolean;
    favoritesCount:  number;
    commentCount?:   number;
    isViewBlocked:   boolean;
    noteHtml:        string;
    descHtml:        string;
    descClean:       string;
    descNeedsTruncate: boolean;
    descCollapsed:   boolean;
    metaInfoRows:    ReleaseMetaInfoRow[];
    heroStats?:      Array<{ primary: string; secondary: string; star?: boolean; action?: 'ratings' }>;
    playBtnText:     string;
    playBtnDisabled: boolean;
    episodeAddedText: string | null;
    currentStatus:   ListStatusId | null;
    selectOptions:   UiSelectOption[];
    notifyEnabled?:  boolean;
    showNotify?:     boolean;
    onToggleFavorite: () => void;
    onWatch:          () => void;
    onSetStatus:      (v: string) => void;
    onToggleDesc:     () => void;
    onOpenNotify?:    () => void;
    onAddToCollection?: () => void;
    airDate?:          Snippet;
    /** TV: широкая шапка, управление списком в верхней панели */
    tvMode?:           boolean;
    /** Кадры для фона шапки на телефоне и планшете. */
    backdropImages?: string[];
  }

  let {
    releaseId,
    posterUrl, posterAnimation, title, titleRu, titleOriginal, titleAlt, ageRateText, ageIsRestricted,
    isFavorite, favoritesCount, commentCount = 0,
    isViewBlocked,
    noteHtml, descHtml, descClean, descNeedsTruncate, descCollapsed,
    metaInfoRows, heroStats = [], playBtnText, playBtnDisabled, episodeAddedText,
    currentStatus, selectOptions,
    notifyEnabled = false,
    showNotify = false,
    onToggleFavorite, onWatch, onSetStatus, onToggleDesc,
    onOpenNotify,
    onAddToCollection,
    airDate,
    tvMode = false,
    backdropImages = [],
  }: Props = $props();

  const displayPosterUrl = $derived(toPosterDisplayUrl(posterUrl, 'releaseHero'));

  /** Постер слева и описание справа: на планшете с той же ширины, что и его левая панель. */
  const WIDE_QUERY = isMobileMode() ? '(min-width: 600px)' : '(min-width: 961px)';

  let mqWide = $state(
    typeof window !== 'undefined' ? window.matchMedia(WIDE_QUERY).matches : true,
  );
  const isTvLayout = $derived(tvMode || isTvMode());
  const isWide = $derived(isTvLayout || mqWide);

  const favLabel = $derived(
    favoritesCount > 0 ? formatVoteCount(favoritesCount).replace(/\s/g, ' ') : '',
  );
  const commentsLabel = $derived(
    commentCount > 0 ? formatVoteCount(commentCount).replace(/\s/g, ' ') : '',
  );

  $effect(() => {
    if (isTvLayout) return;
    const mq = window.matchMedia(WIDE_QUERY);
    const update = () => {
      mqWide = mq.matches;
    };
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  });

  // Липкая колонка «постер + Смотреть»: прилипает целиком у верхнего края; если не влезает
  // по высоте — нижним краем к низу окна (кнопка всегда видна, постер обрезается сверху).
  let asideEl = $state<HTMLElement | null>(null);
  $effect(() => {
    const aside = asideEl;
    if (!aside) return;
    const scroller = aside.closest<HTMLElement>('.page__scroll') ?? document.documentElement;
    const GAP = 12;
    const update = () => {
      const top = Math.min(GAP, scroller.clientHeight - aside.offsetHeight - GAP);
      aside.style.setProperty('--release-aside-sticky-top', `${top}px`);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(aside);
    ro.observe(scroller);
    return () => ro.disconnect();
  });

  /** Цвета статусов — те же, что у пилюли селекта (uikit-v3.scss) */
  const STATUS_COLORS: Record<string, string> = {
    watching: '#6fa873',
    planned: '#a76fac',
    completed: '#6974ac',
    on_hold: '#d29742',
    dropped: '#c24e4d',
  };

  const statusOptions = $derived(
    selectOptions.map((o) => ({
      ...o,
      icon: `<span class="release-status-dot" style="--release-status-color:${STATUS_COLORS[o.value] ?? 'color-mix(in srgb, var(--ui-text) 35%, transparent)'}"></span>`,
    })),
  );

  let mobileStatusMenuOpen = $state(false);
  let mobileStatusBtnEl = $state<HTMLButtonElement | null>(null);

  const mobileStatusColor = $derived(
    currentStatus ? (STATUS_COLORS[currentStatus] ?? '#8f8f8f') : '#7a7a85',
  );

  const mobileStatusLabel = $derived(
    statusOptions.find((o) => o.value === (currentStatus ?? ''))?.label ?? 'Не в списке',
  );
  const mobileStatusIcon = $derived(`shell-status-${currentStatus === 'on_hold' ? 'on-hold' : currentStatus ?? 'none'}` as const);

  const mobileStatusMenuItems = $derived<UiPopupMenuItem[]>(
    statusOptions.map((opt) => ({
      id: `status:${opt.value}`,
      label: opt.label,
      type: 'radio',
      icon: shellIconStatus(opt.value, 18, opt.value ? (STATUS_COLORS[opt.value] ?? '#8f8f8f') : '#8f8f99'),
      checked: opt.value === (currentStatus ?? ''),
    })),
  );

  function handleMobileStatusSelect(id: string) {
    if (!id.startsWith('status:')) return;
    onSetStatus(id.slice('status:'.length));
  }

  const titleLength = $derived((titleRu || title).length);
  let titleEl = $state<HTMLElement | null>(null);
  let titleClamped = $state(false);

  // Полное название — в нативной подсказке, только если заголовок обрезан line-clamp
  $effect(() => {
    const el = titleEl;
    void titleLength;
    if (!el) return;
    const check = () => {
      titleClamped = el.scrollHeight - el.clientHeight > 2;
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  });

  /** На телефоне и планшете от обложки можно листать дальше, по кадрам из фона. */
  function openPoster(origin: HTMLElement) {
    const poster = displayPosterUrl || posterUrl;
    if (isMobileMode() && backdropImages.length) openImageLightboxGallery([poster, ...backdropImages], 0, origin);
    else openImageLightbox(poster, origin);
  }

  function scrollToComments() {
    document.getElementById('comments')?.scrollIntoView({ behavior: uiScrollBehavior(), block: 'start' });
  }

  function scrollToRatings() {
    document.getElementById('release-rating')?.scrollIntoView({ behavior: uiScrollBehavior(), block: 'start' });
  }

  /** На узком экране часть характеристик уже показана в heroStats — убираем дубли из мета-строк. */
  const visibleMetaInfoRows = $derived.by((): ReleaseMetaInfoRow[] => {
    if (isWide || heroStats.length === 0) return metaInfoRows;
    const out: ReleaseMetaInfoRow[] = [];
    for (const row of metaInfoRows) {
      if (row.kind === 'episodes') continue;
      if (row.kind === 'country') {
        if (row.country) {
          out.push({ ...row, segments: [{ text: row.country }] });
        }
        continue;
      }
      if (row.kind === 'category') {
        const airSegments = row.segments.filter((s) => s.airCalendar);
        if (airSegments.length > 0) {
          out.push({ ...row, segments: airSegments });
        }
        continue;
      }
      out.push(row);
    }
    return out;
  });

  let descEl = $state<HTMLDivElement | null>(null);
  let descCollapsedMaxPx = $state<number | null>(null);
  let descFullHeightPx = $state<number | null>(null);
  let descOverflows = $state(false);

  const showDescToggle = $derived(isWide && !isTvLayout ? descOverflows : descNeedsTruncate);
  const descMaxHeightStyle = $derived.by(() => {
    if (!showDescToggle) return undefined;
    if (descCollapsed) {
      return descCollapsedMaxPx ? `max-height: ${descCollapsedMaxPx}px` : undefined;
    }
    return descFullHeightPx ? `max-height: ${descFullHeightPx}px` : undefined;
  });

  $effect(() => {
    void descClean;
    const el = descEl;
    const aside = asideEl;
    if (!el) return;

    const measure = () => {
      const fullHeight = el.scrollHeight;
      if (fullHeight > 0) descFullHeightPx = fullHeight;

      if (!isWide || isTvLayout || !aside) {
        descCollapsedMaxPx = null;
        descOverflows = descNeedsTruncate;
        return;
      }

      const asideRect = aside.getBoundingClientRect();
      const descRect = el.getBoundingClientRect();
      if (asideRect.height <= 0) return;
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
      const available = Math.max(lineHeight * 4, asideRect.bottom - descRect.top);
      if (fullHeight <= available + 4) {
        descOverflows = false;
        descCollapsedMaxPx = null;
      } else {
        const lines = Math.max(4, Math.floor((available - 28) / lineHeight));
        descCollapsedMaxPx = Math.round(lines * lineHeight);
        descOverflows = true;
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    if (aside) ro.observe(aside);
    ro.observe(el);
    return () => ro.disconnect();
  });

  const parsedEpisodeSub = $derived.by(() => {
    if (!episodeAddedText || playBtnDisabled) return null;
    const raw = episodeAddedText.trim();
    if (!raw) return null;
    const isAdded = /^Добавлено:\s*/i.test(raw);
    const body = isAdded ? raw.replace(/^Добавлено:\s*/i, '') : raw;
    const parts = body
      .split(/\s*[|·]\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return null;
    return { isAdded, parts };
  });
  /** Переносим кнопки действий релиза в верхнюю панель на ПК, планшете и ТВ; на мобилке показываем островком под кнопкой «Воспроизвести». */
  const useTopbarActions = $derived(isWide);
  const canShuffle = $derived(releaseId != null && $randomReleaseId === releaseId);
  let shuffleLoading = $state(false);

  async function handleShuffle() {
    if (shuffleLoading) return;
    shuffleLoading = true;
    try {
      await shuffleRandomRelease();
    } finally {
      shuffleLoading = false;
    }
  }

  $effect(() => {
    if (!useTopbarActions) {
      titlebarReleaseActions.set(null);
      return;
    }
    titlebarReleaseActions.set({
      releaseId,
      titleRu: titleRu || title,
      titleEn: titleOriginal,
      titleAlt,
      currentStatus,
      statusOptions,
      isFavorite,
      favLabel,
      commentsLabel,
      showNotify,
      notifyEnabled,
      onSetStatus,
      onToggleFavorite,
      onOpenNotify: () => onOpenNotify?.(),
      onScrollToComments: scrollToComments,
      onAddToCollection,
      canShuffle,
      shuffleLoading,
      onShuffle: handleShuffle,
    });
  });

  onDestroy(() => {
    titlebarReleaseActions.set(null);
  });

  /**
   * Ссылки внутри описания/примечания (сырой HTML от API) перехватываем и отдаём
   * в `requestOpenExternal`: доверенные — модалка подтверждения, остальные — тост.
   * Без этого клик уходил в навигацию фрейма, и Electron открывал сайт во внешнем
   * браузере в обход проверки хостов.
   */
  function openRichTextLinks(node: HTMLElement) {
    return { destroy: on(node, 'click', onRichTextClick) };
  }

  function onRichTextClick(e: MouseEvent) {
    const target = e.target instanceof Element ? e.target.closest('a') : null;
    if (!target) return;
    const href = target.getAttribute('href');
    e.preventDefault();
    e.stopPropagation();
    if (!href) return;
    requestOpenExternal(href);
  }
</script>

{#snippet posterBlock()}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    class="release-page__poster{posterUrl ? ' release-page__poster--clickable' : ''}"
    data-tv-release-poster
    role={posterUrl ? 'button' : undefined}
    tabindex={posterUrl ? 0 : undefined}
    onclick={(e) => posterUrl && openPoster(e.currentTarget as HTMLElement)}
    onkeydown={(e) => {
      if ((e.key === 'Enter' || e.key === ' ') && posterUrl) {
        e.preventDefault();
        openPoster(e.currentTarget as HTMLElement);
      }
    }}
  >
    {#if displayPosterUrl}
      <PosterImage src={posterUrl} thumb="releaseHero" alt={title} loading="eager" />
      <AnimatedMediaOverlay src={posterAnimation} />
    {:else}
      <span class="poster-image__fallback release-page__poster-placeholder" aria-hidden="true"></span>
    {/if}
  </div>
{/snippet}

{#snippet briefBlock()}
  <div class="release-page__head-brief">
    <div class="release-page__title-row">
      <h1
        class="release-page__title"
        class:release-page__title--long={titleLength > 48}
        class:release-page__title--xlong={titleLength > 90}
        title={titleClamped ? (titleRu || title) : undefined}
        bind:this={titleEl}
      >{titleRu || title}</h1>
    </div>

    <p class="release-page__title-en">
      {#if titleOriginal && titleOriginal !== titleRu}
        <span class="release-page__title-en-text">{titleOriginal}</span>
      {/if}
      <UiBadge
        class={['release-page__age', ageIsRestricted && 'release-page__age--restricted']}
        label={ageRateText}
      />
    </p>
  </div>
{/snippet}

{#snippet playBlock()}
  {@const hasEpisodeSub = !!parsedEpisodeSub}
  <div class="release-page__play-slot">
    <div class="release-page__play-card" class:release-page__play-card--with-sub={hasEpisodeSub}>
      <div class="release-page__play-bar">
        <div class="release-page__play-row">
          <UiButton
            label={playBtnText}
            size="lg"
            variant={playBtnDisabled ? 'chrome' : 'primary'}
            block
            class="release-page__btn release-page__btn--play{playBtnDisabled ? ' release-page__btn--disabled' : ''}"
            disabled={playBtnDisabled}
            onclick={onWatch}
            data-tv-focus-priority="play"
          >
            {#snippet icon()}<UiIcon name={playBtnDisabled ? 'clock' : 'play'} />{/snippet}
          </UiButton>
        </div>
      </div>

      {#if parsedEpisodeSub}
        <p class="release-page__episode-added">
          {#if parsedEpisodeSub.isAdded}
            <UiBadge class="release-page__episode-tag" label="Новая" />
          {/if}
          <span class="release-page__episode-parts">
            {#each parsedEpisodeSub.parts as part, i (i)}
              {#if i > 0}
                <span class="release-page__episode-dot" aria-hidden="true">·</span>
              {/if}
              <span>{part}</span>
            {/each}
          </span>
        </p>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet bodyBlock()}
  <div class="release-page__head-body">
    {#if visibleMetaInfoRows.length > 0}
      <div class="release-page__meta-info release-page__meta-info--flat">
        {#each visibleMetaInfoRows as row (row.kind)}
          <div class="release-page__meta-info-row">
            <ReleaseMetaInfoIcon kind={row.kind} country={row.country} />
            <span class="release-page__meta-info-text">
              {#each row.segments as segment, index (index)}
                {#if segment.airCalendar}
                  {@render airDate?.()}
                {:else if segment.query}
                  <button
                    type="button"
                    class="release-page__meta-info-link"
                    onclick={() => openSearchPage(segment.query!, 'releases', segment.searchBy ?? 0)}
                  >{segment.text}</button>
                {:else}
                  {segment.text}
                {/if}
              {/each}
            </span>
          </div>
        {/each}
      </div>
    {/if}

    {#if isViewBlocked}
      <div class="release-page__note release-page__note--geo-warning" role="note">
        <span class="release-page__note-icon"><UiIcon name="triangle-alert" size={18} /></span>
        <div class="release-page__note-body">
          <strong>Недоступно в РФ.</strong>
          Этот тайтл официально заблокирован для просмотра в России. Вы можете попробовать воспроизвести
          на свой страх и риск — видео может не открыться или быть ограничено источником.
        </div>
      </div>
    {:else if noteHtml}
      <div class="release-page__note" role="note">
        <span class="release-page__note-icon"><UiIcon name="info" size={18} /></span>
        <div class="release-page__note-body" use:openRichTextLinks>{@html noteHtml}</div>
      </div>
    {/if}

    {#if descClean}
      <div
        bind:this={descEl}
        class="release-page__desc{descCollapsed && showDescToggle ? ' release-page__desc--collapsed' : ''}"
        style={descMaxHeightStyle}
        use:openRichTextLinks
      >
        {@html descHtml}
      </div>
      {#if showDescToggle}
        <button type="button" class="release-page__desc-toggle" aria-expanded={!descCollapsed} onclick={onToggleDesc}>
          {descCollapsed ? 'Показать полностью' : 'Свернуть'}
        </button>
      {/if}
    {/if}
  </div>
{/snippet}

{#snippet mobileDockBlock()}
  <UiIslandBar class="release-page__mobile-dock" ariaLabel="Действия с релизом">
    <button
      bind:this={mobileStatusBtnEl}
      type="button"
      class="release-page__mobile-dock-btn release-page__mobile-dock-btn--status"
      class:release-page__mobile-dock-btn--status-set={!!currentStatus}
      class:release-page__mobile-dock-btn--status-open={mobileStatusMenuOpen}
      style={currentStatus ? `--status-color: ${mobileStatusColor}` : undefined}
      aria-haspopup="menu"
      aria-expanded={mobileStatusMenuOpen}
      aria-label="Статус в списке: {mobileStatusLabel}"
      onclick={() => { mobileStatusMenuOpen = !mobileStatusMenuOpen; }}
    >
      <span class="release-page__mobile-dock-icon" aria-hidden="true">
        <UiIcon name={mobileStatusIcon} size={16} />
      </span>
      <span class="release-page__mobile-dock-status-label">{mobileStatusLabel}</span>
      <span class="release-page__mobile-dock-chevron"><UiIcon name="chevron-down" size={14} /></span>
    </button>

    <UiPopupMenu
      open={mobileStatusMenuOpen}
      dropdown
      anchor={mobileStatusBtnEl}
      items={mobileStatusMenuItems}
      onSelect={handleMobileStatusSelect}
      onClose={() => { mobileStatusMenuOpen = false; }}
      ariaLabel="Статус в списке"
    />

    <span role="separator" aria-orientation="vertical"></span>

    <div class="release-page__mobile-dock-right">
      <button
        type="button"
        class="release-page__mobile-dock-btn release-page__mobile-dock-btn--fav"
        class:release-page__mobile-dock-btn--active={isFavorite}
        aria-label={isFavorite ? 'Убрать из избранного' : 'Добавить в избранное'}
        aria-pressed={isFavorite}
        onclick={onToggleFavorite}
      >
        <span class="release-page__mobile-dock-top">
          <span class="release-page__mobile-dock-icon" aria-hidden="true">
            <UiIcon name="shell-bookmarks" active={isFavorite} size={16} />
          </span>
          {#if favLabel}
            <span class="release-page__mobile-dock-label">{favLabel}</span>
          {/if}
        </span>
        <span class="release-page__mobile-dock-caption">Избранное</span>
      </button>

      <button
        type="button"
        class="release-page__mobile-dock-btn"
        aria-label="Комментарии"
        onclick={scrollToComments}
      >
        <span class="release-page__mobile-dock-top">
          <span class="release-page__mobile-dock-icon" aria-hidden="true">
            <UiIcon name="shell-comments" size={16} />
          </span>
          {#if commentsLabel}
            <span class="release-page__mobile-dock-label">{commentsLabel}</span>
          {/if}
        </span>
        <span class="release-page__mobile-dock-caption">Комментарии</span>
      </button>

      {#if showNotify}
        <button
          type="button"
          class="release-page__mobile-dock-btn"
          class:release-page__mobile-dock-btn--active={notifyEnabled}
          aria-label={notifyEnabled ? 'Уведомления о сериях включены' : 'Уведомления о сериях'}
          onclick={() => onOpenNotify?.()}
        >
          <span class="release-page__mobile-dock-top">
            <span class="release-page__mobile-dock-icon" aria-hidden="true">
              <UiIcon name="shell-bell" active={notifyEnabled} size={16} />
            </span>
          </span>
          <span class="release-page__mobile-dock-caption">Уведомления</span>
        </button>
      {/if}

      {#if onAddToCollection}
        <button
          type="button"
          class="release-page__mobile-dock-btn"
          aria-label="Добавить в коллекцию"
          onclick={onAddToCollection}
        >
          <span class="release-page__mobile-dock-top">
            <span class="release-page__mobile-dock-icon" aria-hidden="true">
              <UiIcon name="shell-collection-add" size={16} />
            </span>
          </span>
          <span class="release-page__mobile-dock-caption">Коллекция</span>
        </button>
      {/if}

      {#if canShuffle}
        <button
          type="button"
          class="release-page__mobile-dock-btn"
          aria-label="Следующий случайный релиз"
          disabled={shuffleLoading}
          onclick={handleShuffle}
        >
          <span class="release-page__mobile-dock-top">
            <span class="release-page__mobile-dock-icon" aria-hidden="true">
              <UiIcon name="shuffle" size={16} />
            </span>
          </span>
          <span class="release-page__mobile-dock-caption">Случайный</span>
        </button>
      {/if}

      <div class="release-page__mobile-dock-more">
        <TitleInfoTrigger
          titleRu={titleRu || title}
          titleEn={titleOriginal}
          {titleAlt}
          {releaseId}
          onDownload={canDownloadTitles() && !playBtnDisabled ? onWatch : undefined}
        />
      </div>
    </div>
  </UiIslandBar>
{/snippet}

<div class="release-page__head" class:release-page__head--narrow={!isWide}>
  <div class="release-page__head-top">
    <div class="release-page__head-intro">
      {#if !isWide}
        <div class="release-page__head-hero">
          {@render posterBlock()}
        </div>
      {/if}
      {@render briefBlock()}
      {#if !isWide && heroStats.length > 0}
        <div class="release-page__hero-stats">
          {#each heroStats as stat, i (i)}
            {#if i > 0}
              <span class="release-page__hero-stats-sep" aria-hidden="true"></span>
            {/if}
            {#if stat.action === 'ratings'}
              <button
                type="button"
                class="release-page__hero-stat release-page__hero-stat--clickable"
                onclick={scrollToRatings}
                aria-label="Перейти к оценкам"
              >
                <span class="release-page__hero-stat-main">
                  <span>{stat.primary}</span>{#if stat.star}<span class="release-page__hero-stat-star" aria-hidden="true">★</span>{/if}
                </span>
                <span class="release-page__hero-stat-sub">{stat.secondary}</span>
              </button>
            {:else}
              <div class="release-page__hero-stat">
                <span class="release-page__hero-stat-main">
                  <span>{stat.primary}</span>{#if stat.star}<span class="release-page__hero-stat-star" aria-hidden="true">★</span>{/if}
                </span>
                <span class="release-page__hero-stat-sub">{stat.secondary}</span>
              </div>
            {/if}
          {/each}
        </div>
      {/if}
    </div>

    {#if !isWide}
      {@render playBlock()}
      {#if !isTvLayout}
        {@render mobileDockBlock()}
      {/if}
    {/if}

    {#if isWide}
      {@render bodyBlock()}
      {#if isTvLayout}
        {@render playBlock()}
      {/if}
    {/if}
  </div>

  {#if isWide}
    <div class="release-page__head-aside-play" bind:this={asideEl}>
      {@render posterBlock()}
      {#if !isTvLayout}
        {@render playBlock()}
      {/if}
    </div>
  {/if}

  {#if !isWide}
    {@render bodyBlock()}
  {/if}
</div>

<style>
  /* Под обложкой 2:3 оставляем место для заголовка, кнопки и нижней навигации. */
  .release-page__head--narrow .release-page__head-hero {
    max-width: clamp(7rem, (var(--ui-viewport-height) - var(--page-top-inset, 4rem) - 25rem - var(--safe-bottom, 0px)) / 1.5, 16rem);
  }

  @media (orientation: landscape) and (min-width: 520px) and (max-height: 540px) {
    .release-page__head--narrow .release-page__head-top {
      display: grid;
      grid-template-columns: clamp(7rem, (var(--ui-viewport-height) - var(--page-top-inset, 4rem) - 9rem - var(--safe-bottom, 0px)) / 1.5, 16rem) minmax(0, 1fr);
      gap: 0.25rem 1rem;
    }

    .release-page__head--narrow .release-page__head-intro {
      display: contents;
    }

    .release-page__head--narrow .release-page__head-hero {
      grid-column: 1;
      grid-row: 1 / span 4;
      max-width: none;
    }

    .release-page__head--narrow .release-page__hero-stats {
      padding: 0;
      margin: 0;
    }

    .release-page__head--narrow :global(.release-page__mobile-dock) {
      margin: 0;
    }
  }

  .release-page__play-row :global(.release-page__btn--play) {
    --ui-btn-icon: 1.25rem;
    min-height: max(2.9rem, var(--ui-target));
    border-radius: var(--ui-radius-md);
    font-weight: 650;
    font-size: 1rem;
  }

  .release-page__play-card--with-sub :global(.release-page__btn--play) {
    border-radius: var(--ui-radius-lg);
  }

  .release-page__play-row :global(.ui-btn__label) {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .release-page__play-row :global(.release-page__btn--disabled .ui-btn__label) {
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: 1.25;
  }

  /* Группа не сжимает счётчики и подписи: при нехватке места скроллится сам островок. */
  .release-page__mobile-dock-right {
    min-width: max-content;
  }

  .release-page__mobile-dock-btn,
  .release-page__mobile-dock-more :global(button) {
    min-width: var(--ui-target);
    min-height: var(--ui-target);
    transition-duration: var(--ui-duration);
  }

  .release-page__mobile-dock-chevron {
    transition-duration: var(--ui-duration);
  }
</style>
