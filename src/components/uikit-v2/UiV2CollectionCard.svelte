<script lang="ts">
  import {
    iconCheck,
    iconCopy,
    iconFlag,
    iconFilm,
    iconLayoutGrid,
    iconLock,
    iconMessageCircle,
    iconMoreHorizontal,
    iconTrash2,
  } from '../icons';
  import UiV2RoundButton from './UiV2RoundButton.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './UiV2PopupMenu.svelte';
  import { showToast } from '../../stores/toast';
  import { handleUserProfileClick } from '../../stores/user-profile';
  import { toPosterDisplayUrl } from '../../utils/posterUrl';

  export type UiV2CollectionCardData = {
    id: number | string;
    title: string;
    image?: string | null;
    releaseCount?: number | null;
    notesCount?: number | null;
    commentCount?: number | null;
    favoritesCount?: number | null;
    /** Просмотрено релизов коллекции — «Совпадение N%» */
    watchedCount?: number | null;
    creatorId?: number | null;
    creatorLogin?: string | null;
    creatorAvatar?: string | null;
    isFavorite?: boolean;
    isPrivate?: boolean;
  };

  type Props = {
    data: UiV2CollectionCardData;
    moreLabel?: string;
    /** Показывать ⋯ / ПКМ. По умолчанию да. */
    showMenu?: boolean;
    menuItems?: UiV2PopupMenuItem[];
    /** `overlay` — подпись поверх обложки (по умолчанию); `poster` — обложка сверху, подпись снизу (хаб коллекций) */
    layout?: 'overlay' | 'poster';
    /** Для `poster`: широкая карточка карусели/сетки или компактная карточка «Созданные вами» */
    variant?: 'wide' | 'small';
    onclick?: (data: UiV2CollectionCardData) => void;
    onMore?: (e: MouseEvent) => void;
    onMenuSelect?: (id: string) => void;
    onFavoriteChange?: (next: boolean) => void;
    onHide?: () => void;
    class?: string;
  };

  let {
    data,
    moreLabel = 'Ещё',
    showMenu = true,
    menuItems,
    layout = 'poster',
    variant = 'wide',
    onclick,
    onMore,
    onMenuSelect,
    onFavoriteChange,
    onHide,
    class: className = '',
  }: Props = $props();

  let menuOpen = $state(false);
  let menuX = $state(0);
  let menuY = $state(0);
  let localFavorite = $state(false);
  let localFavoritesCount = $state(0);
  let copiedId = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    localFavorite = !!data.isFavorite;
    localFavoritesCount = typeof data.favoritesCount === 'number' ? data.favoritesCount : 0;
  });

  const defaultMenuItems = $derived.by((): UiV2PopupMenuItem[] => {
    const items: UiV2PopupMenuItem[] = [
      {
        id: 'favorite',
        label: localFavorite ? 'Убрать из избранного' : 'Добавить в избранное',
        icon: iconFlag(18, localFavorite),
        keepOpen: true,
      },
      {
        id: 'copy-link',
        label: copiedId === 'copy-link' ? 'Скопировано' : 'Копировать ссылку',
        icon: copiedId === 'copy-link' ? iconCheck(18) : iconCopy(18),
        dividerBefore: true,
        keepOpen: true,
      },
      {
        id: 'copy-title',
        label: copiedId === 'copy-title' ? 'Скопировано' : 'Копировать название',
        icon: copiedId === 'copy-title' ? iconCheck(18) : iconCopy(18),
        keepOpen: true,
      },
    ];
    if (onHide) {
      items.push({
        id: 'remove',
        label: 'Скрыть',
        icon: iconTrash2(18),
        danger: true,
        dividerBefore: true,
      });
    }
    return items;
  });

  const resolvedMenu = $derived(!showMenu ? [] : (menuItems ?? defaultMenuItems));
  // Default actions are always available. Build their icons and submenus on demand.
  const hasMenu = $derived(showMenu && (menuItems == null || menuItems.length > 0));
  const displayImageUrl = $derived(
    data.image ? toPosterDisplayUrl(data.image, 'collectionCover') : '',
  );

  /** Битая ссылка на обложку: вместо иконки «сломанной картинки» показываем заглушку. */
  let imageFailed = $state(false);
  $effect(() => {
    // Сбрасываем ошибку при смене обложки
    displayImageUrl;
    imageFailed = false;
  });
  const showImage = $derived(!!displayImageUrl && !imageFailed);

  const isPoster = $derived(layout === 'poster');
  const isCompact = $derived(isPoster && variant === 'small');

  const showFavoritesMeta = $derived(
    typeof data.favoritesCount === 'number' || localFavorite || localFavoritesCount > 0,
  );

  const hasCoverMeta = $derived(
    typeof data.releaseCount === 'number' ||
      typeof data.notesCount === 'number' ||
      showFavoritesMeta,
  );

  const commentCount = $derived(
    typeof data.commentCount === 'number'
      ? data.commentCount
      : typeof data.notesCount === 'number'
        ? data.notesCount
        : null,
  );

  const hasCounters = $derived(localFavoritesCount > 0 || localFavorite || (commentCount ?? 0) > 0);

  /** «Совпадение N%»: сколько релизов коллекции уже просмотрено (как в Anixart 11). */
  const matchPercent = $derived.by((): number | null => {
    const watched = typeof data.watchedCount === 'number' ? data.watchedCount : 0;
    const total = typeof data.releaseCount === 'number' ? data.releaseCount : 0;
    if (watched <= 0 || total <= 0) return null;
    if (watched >= total) return 100;
    return Math.min(99, Math.max(1, Math.round((watched * 100) / total)));
  });

  const hasCaptionCount = $derived(typeof data.releaseCount === 'number');
  const hasDesktopAuthorRow = $derived(!isCompact && (!!data.creatorLogin || matchPercent != null));
  const hasCaptionMeta = $derived(
    !isCompact
      ? !!data.creatorLogin || matchPercent != null || hasCaptionCount
      : hasCaptionCount,
  );
  const hasDesktopFooter = $derived(
    hasCaptionCount || hasCounters || (isCompact && matchPercent != null),
  );

  function formatCount(value: number): string {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
    if (value >= 10_000) return `${Math.round(value / 1000)}K`;
    if (value >= 1_000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
    return String(value);
  }

  /** Короткий счётчик как в приложении: «2,3 тыс.», «18 тыс.». */
  function formatShort(value: number): string {
    const n = Math.max(0, Math.floor(Number(value) || 0));
    if (n < 1_000) return String(n);
    const units = n < 1_000_000
      ? { size: 1_000, suffix: ' тыс.' }
      : { size: 1_000_000, suffix: ' млн' };
    const scaled = n / units.size;
    const text = scaled >= 10 ? String(Math.round(scaled)) : scaled.toFixed(1).replace(/\.0$/, '');
    return `${text.replace('.', ',')}${units.suffix}`;
  }

  function releaseWord(n: number): string {
    const abs = Math.abs(n) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return 'релизов';
    if (last === 1) return 'релиз';
    if (last >= 2 && last <= 4) return 'релиза';
    return 'релизов';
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

  function onActivate(e: MouseEvent) {
    if (menuOpen) return;
    e.preventDefault();
    onclick?.(data);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onclick?.(data);
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  function markCopied(id: string) {
    copiedId = id;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedId === id) copiedId = null;
      copyTimer = null;
    }, 1400);
  }

  async function handleMenuSelect(id: string) {
    if (id === 'favorite') {
      const next = !localFavorite;
      localFavorite = next;
      localFavoritesCount = Math.max(0, localFavoritesCount + (next ? 1 : -1));
      onFavoriteChange?.(next);
      onMenuSelect?.(id);
      return;
    }
    if (id === 'copy-link') {
      const url = `https://anixart-app.com/collection/${data.id}`;
      const ok = await copyText(url);
      if (ok) {
        markCopied('copy-link');
        showToast('Ссылка скопирована');
      }
      onMenuSelect?.(id);
      return;
    }
    if (id === 'copy-title') {
      const ok = await copyText(data.title.trim());
      if (ok) {
        markCopied('copy-title');
        showToast('Название скопировано');
      }
      onMenuSelect?.(id);
      return;
    }
    if (id === 'remove') {
      onHide?.();
      onMenuSelect?.(id);
      return;
    }
    onMenuSelect?.(id);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<article
  class="uiv2-collection {className}"
  class:uiv2-collection--menu-open={menuOpen}
  class:uiv2-collection--poster={isPoster}
  class:uiv2-collection--small={isCompact}
  role={onclick ? 'button' : 'group'}
  tabindex={onclick ? 0 : undefined}
  aria-label={onclick ? data.title : undefined}
  onclick={onclick ? onActivate : undefined}
  onkeydown={onclick ? onKeydown : undefined}
  oncontextmenu={onContextMenu}
>
  <div class="uiv2-collection__deck" aria-hidden="true">
    <span class="uiv2-collection__sheet uiv2-collection__sheet--back"></span>
    <span class="uiv2-collection__sheet uiv2-collection__sheet--mid"></span>
  </div>

  {#if isPoster}
    <div class="uiv2-collection__media uiv2-collection__media--poster">
      {#if showImage}
        <img
          class="uiv2-collection__img"
          src={displayImageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onerror={() => { imageFailed = true; }}
        />
      {:else}
        <span class="uiv2-collection__media-fallback" aria-hidden="true">{@html iconLayoutGrid(28)}</span>
      {/if}

      <div class="uiv2-collection__top">
        {#if data.isPrivate}
          <span class="uiv2-collection__glass" aria-label="Приватная коллекция">
            {@html iconLock(13)}
            {#if !isCompact}<span>Приватная</span>{/if}
          </span>
        {:else}
          <span class="uiv2-collection__top-spacer" aria-hidden="true"></span>
        {/if}
        {#if hasMenu}
          <span class="uiv2-collection__more-slot">
            <UiV2RoundButton
              size="sm"
              label={moreLabel}
              class="uiv2-collection__more"
              ariaHaspopup="menu"
              ariaExpanded={menuOpen}
              onclick={stopMore}
            >
              {@html iconMoreHorizontal(16)}
            </UiV2RoundButton>
          </span>
        {/if}
      </div>

      {#if hasCounters}
        <div class="uiv2-collection__counters">
          {#if localFavoritesCount > 0 || localFavorite}
            <span class="uiv2-collection__counter" class:uiv2-collection__counter--fav={localFavorite}>
              <span class="uiv2-collection__counter-icon" aria-hidden="true">{@html iconFlag(13, localFavorite)}</span>
              <span>{formatShort(localFavoritesCount)}</span>
            </span>
          {/if}
          {#if (commentCount ?? 0) > 0}
            <span class="uiv2-collection__counter">
              <span class="uiv2-collection__counter-icon" aria-hidden="true">{@html iconMessageCircle(13)}</span>
              <span>{formatShort(commentCount ?? 0)}</span>
            </span>
          {/if}
        </div>
      {/if}
    </div>

    <div class="uiv2-collection__caption">
      <h3 class="uiv2-collection__caption-title">{data.title}</h3>
      {#if hasCaptionMeta || hasDesktopFooter}
        <div class="uiv2-collection__v-bottom">
          {#if hasCaptionMeta}
            <p
              class="uiv2-collection__caption-meta"
              class:uiv2-collection__caption-meta--count-only={!hasDesktopAuthorRow}
            >
              {#if !isCompact && data.creatorLogin}
                {#if data.creatorId && data.creatorId > 0}
                  <button
                    type="button"
                    class="uiv2-collection__author uiv2-collection__author--clickable"
                    aria-label={`Профиль ${data.creatorLogin}`}
                    onclick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleUserProfileClick(data.creatorId, e);
                    }}
                  >
                    {#if data.creatorAvatar}
                      <span
                        class="uiv2-collection__author-avatar"
                        style:background-image={`url('${data.creatorAvatar}')`}
                        aria-hidden="true"
                      ></span>
                    {/if}
                    <span class="uiv2-collection__author-login">{data.creatorLogin}</span>
                  </button>
                {:else}
                  <span class="uiv2-collection__author">
                    {#if data.creatorAvatar}
                      <span
                        class="uiv2-collection__author-avatar"
                        style:background-image={`url('${data.creatorAvatar}')`}
                        aria-hidden="true"
                      ></span>
                    {/if}
                    <span class="uiv2-collection__author-login">{data.creatorLogin}</span>
                  </span>
                {/if}
                {#if matchPercent != null}
                  <span class="uiv2-collection__caption-dot" aria-hidden="true">·</span>
                {:else if hasCaptionCount}
                  <span class="uiv2-collection__caption-dot uiv2-collection__caption-dot--count" aria-hidden="true">·</span>
                {/if}
              {/if}
              {#if !isCompact && matchPercent != null}
                <span class="uiv2-collection__match">Совпадение {matchPercent}%</span>
              {:else if hasCaptionCount}
                <span class="uiv2-collection__caption-count">{data.releaseCount} {releaseWord(data.releaseCount ?? 0)}</span>
              {/if}
            </p>
          {/if}

          {#if hasDesktopFooter}
            <div class="uiv2-collection__v-footer">
              {#if hasCaptionCount}
                <span class="uiv2-collection__v-pill">
                  {data.releaseCount} {releaseWord(data.releaseCount ?? 0)}
                </span>
              {:else if isCompact && matchPercent != null}
                <span class="uiv2-collection__v-pill uiv2-collection__v-pill--match">
                  Совпадение {matchPercent}%
                </span>
              {/if}

              {#if hasCounters}
                <div class="uiv2-collection__v-stats">
                  {#if localFavoritesCount > 0 || localFavorite}
                    <span
                      class="uiv2-collection__v-stat"
                      class:uiv2-collection__v-stat--fav={localFavorite}
                      title="В избранном"
                    >
                      <span class="uiv2-collection__v-stat-icon" aria-hidden="true">{@html iconFlag(12, localFavorite)}</span>
                      <span>{formatCount(localFavoritesCount)}</span>
                    </span>
                  {/if}
                  {#if (commentCount ?? 0) > 0}
                    <span class="uiv2-collection__v-stat" title="Комментарии">
                      <span class="uiv2-collection__v-stat-icon" aria-hidden="true">{@html iconMessageCircle(12)}</span>
                      <span>{formatCount(commentCount ?? 0)}</span>
                    </span>
                  {/if}
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    <div class="uiv2-collection__card">
      <div class="uiv2-collection__media">
        {#if showImage}
          <img
            class="uiv2-collection__img"
            src={displayImageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onerror={() => { imageFailed = true; }}
          />
        {:else}
          <span class="uiv2-collection__media-fallback" aria-hidden="true">{@html iconLayoutGrid(28)}</span>
        {/if}
        <span class="uiv2-collection__veil" aria-hidden="true"></span>

        <div class="uiv2-collection__top">
          {#if data.isPrivate}
            <span class="uiv2-collection__glass" aria-label="Приватная коллекция">
              {@html iconLock(13)}
              <span>Приватная</span>
            </span>
          {:else}
            <span class="uiv2-collection__top-spacer" aria-hidden="true"></span>
          {/if}
          {#if hasMenu}
            <span class="uiv2-collection__more-slot">
              <UiV2RoundButton
                size="sm"
                label={moreLabel}
                class="uiv2-collection__more"
                ariaHaspopup="menu"
                ariaExpanded={menuOpen}
                onclick={stopMore}
              >
                {@html iconMoreHorizontal(16)}
              </UiV2RoundButton>
            </span>
          {/if}
        </div>

        <div class="uiv2-collection__cover-text">
          <h3 class="uiv2-collection__title">{data.title}</h3>
          {#if hasCoverMeta}
            <p class="uiv2-collection__cover-meta">
              {#if typeof data.releaseCount === 'number'}
                <span class="uiv2-collection__meta-item">
                  <span class="uiv2-collection__meta-icon" aria-hidden="true">{@html iconFilm(13)}</span>
                  <span class="uiv2-collection__meta-text">{data.releaseCount} {releaseWord(data.releaseCount)}</span>
                </span>
              {/if}
              {#if typeof data.notesCount === 'number'}
                {#if typeof data.releaseCount === 'number'}
                  <span class="uiv2-collection__meta-sep" aria-hidden="true">·</span>
                {/if}
                <span class="uiv2-collection__meta-item">
                  <span class="uiv2-collection__meta-icon" aria-hidden="true">{@html iconMessageCircle(13)}</span>
                  <span class="uiv2-collection__meta-text">{formatCount(data.notesCount)}</span>
                </span>
              {/if}
              {#if showFavoritesMeta}
                {#if typeof data.releaseCount === 'number' || typeof data.notesCount === 'number'}
                  <span class="uiv2-collection__meta-sep" aria-hidden="true">·</span>
                {/if}
                <span
                  class="uiv2-collection__meta-item"
                  class:uiv2-collection__meta-item--fav={localFavorite}
                >
                  <span class="uiv2-collection__meta-icon" aria-hidden="true">{@html iconFlag(13, localFavorite)}</span>
                  <span class="uiv2-collection__meta-text">{formatCount(localFavoritesCount)}</span>
                </span>
              {/if}
            </p>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</article>

{#if hasMenu && (menuOpen || import.meta.env.VITE_TV_MODE !== '1')}
  <UiV2PopupMenu
    open={menuOpen}
    x={menuX}
    y={menuY}
    items={resolvedMenu}
    onClose={() => { menuOpen = false; }}
    onSelect={handleMenuSelect}
  />
{/if}
