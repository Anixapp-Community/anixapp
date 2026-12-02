<script lang="ts">
  import { onMount } from 'svelte';
  import ReleaseCarouselNav from './ReleaseCarouselNav.svelte';
  import InlineVideoPlayer from '../../../components/video/InlineVideoPlayer.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../../../components/uikit-v2/UiV2PopupMenu.svelte';
  import {
    formatVideoDate,
    normalizeStreamingPlatforms,
    normalizeVideo,
    normalizeVideoBlocks,
    resolveFallbackVideoThumb,
    videoAuthor,
    videoEmbedUrl,
    type ReleaseVideoBlockData,
    type ReleaseVideoItem,
    type ReleaseStreamingPlatform,
  } from '../_videoUtils';
  import { requestOpenExternal } from '../../../utils/external-link';
  import { showToast } from '../../../stores/toast';
  import {
    iconChevronLeft,
    iconExternalLink,
    iconLink,
    iconMoreVertical,
    iconPlay,
    iconPlus,
    iconTrash2,
    iconX,
  } from '../../../components/icons';

  interface Props {
    releaseId: number;
    releaseTitle: string;
  }

  let { releaseId, releaseTitle }: Props = $props();

  let loading = $state(true);
  let blocks = $state<ReleaseVideoBlockData[]>([]);
  let streamingPlatforms = $state<ReleaseStreamingPlatform[]>([]);
  let expanded = $state(false);
  let activeCategoryId = $state<number | null>(null);
  let categoryVideos = $state<ReleaseVideoItem[]>([]);
  let categoryPage = $state(0);
  let categoryHasMore = $state(false);
  let categoryLoading = $state(false);
  let playingVideo = $state<ReleaseVideoItem | null>(null);
  let failedImages = $state<Set<string>>(new Set());
  let resolvedThumbs = $state<Record<number, string>>({});
  const thumbAttempted = new Set<number>();
  let favoriteBusyId = $state<number | null>(null);

  // Контекстное меню видео (UiV2PopupMenu)
  let menuVideo = $state<ReleaseVideoItem | null>(null);
  let menuAnchor = $state<HTMLElement | null>(null);
  let menuCoords = $state<{ x: number; y: number } | null>(null);

  function imageKey(scope: 'cat' | 'video' | 'host' | 'plat', id: number) {
    return `${scope}:${id}`;
  }

  function markImageFailed(key: string) {
    if (failedImages.has(key)) return;
    failedImages = new Set([...failedImages, key]);
  }

  function videoPosterSrc(video: ReleaseVideoItem | undefined): string {
    if (!video) return '';
    return resolvedThumbs[video.id] || video.image || '';
  }

  async function handleVideoImageError(video: ReleaseVideoItem | undefined, key: string) {
    if (!video || thumbAttempted.has(video.id)) {
      markImageFailed(key);
      return;
    }
    thumbAttempted.add(video.id);
    const fresh = await resolveFallbackVideoThumb(video);
    if (fresh) {
      resolvedThumbs = { ...resolvedThumbs, [video.id]: fresh };
      return;
    }
    markImageFailed(key);
  }

  function showPoster(image: string | undefined, key: string) {
    return Boolean(image) && !failedImages.has(key);
  }

  function detectHostKind(video: ReleaseVideoItem): 'youtube' | 'vk' | 'rutube' | 'other' {
    const raw = `${video.hosting?.name ?? ''} ${video.url ?? ''} ${video.player_url ?? ''}`.toLowerCase();
    if (raw.includes('youtube') || raw.includes('youtu.be')) return 'youtube';
    if (raw.includes('vk.com') || raw.includes('vkvideo') || raw.includes('вконтакте')) return 'vk';
    if (raw.includes('rutube')) return 'rutube';
    return 'other';
  }

  const hasContent = $derived(blocks.length > 0 || streamingPlatforms.length > 0);
  const activeBlock = $derived(blocks.find((b) => b.category.id === activeCategoryId) ?? null);
  const activeCategoryName = $derived(activeBlock?.category.name ?? '');
  const embedSrc = $derived(playingVideo ? videoEmbedUrl(playingVideo) : '');

  const menuTitle = $derived(menuVideo?.title || 'Видео');
  const menuDescription = $derived.by<string[]>(() => {
    const v = menuVideo;
    if (!v) return [];
    const meta = [videoAuthor(v), v.timestamp ? formatVideoDate(v.timestamp) : ''].filter(Boolean).join(' • ');
    const catName = v.category?.name || activeCategoryName;
    return [meta, releaseTitle, catName].filter(Boolean);
  });
  const menuItems = $derived.by<UiV2PopupMenuItem[]>(() => {
    const v = menuVideo;
    if (!v) return [];

    const items: UiV2PopupMenuItem[] = [
      {
        id: 'video-play',
        label: 'Смотреть здесь',
        icon: iconPlay(17),
      },
      {
        id: 'video-open',
        label: 'Открыть в…',
        icon: iconExternalLink(17),
        disabled: !v.url,
      },
      {
        id: 'video-copy',
        label: 'Скопировать ссылку',
        icon: iconLink(17),
        disabled: !v.url,
      },
    ];

    if (window.anixApi?.profile?.addFavoriteVideo && window.anixApi?.profile?.removeFavoriteVideo) {
      items.push({
        id: 'video-fav',
        label: v.isFavorite ? 'Удалить из своих видео' : 'Добавить к себе',
        icon: v.isFavorite ? iconTrash2(17) : iconPlus(17),
        danger: Boolean(v.isFavorite),
        dividerBefore: true,
        disabled: favoriteBusyId === v.id,
      });
    }

    return items;
  });

  function openVideoMenu(video: ReleaseVideoItem, e: MouseEvent, useCoords = false) {
    e.preventDefault();
    e.stopPropagation();
    if (menuVideo?.id === video.id && !useCoords) {
      closeVideoMenu();
      return;
    }
    menuVideo = video;
    if (useCoords) {
      menuAnchor = null;
      menuCoords = { x: e.clientX, y: e.clientY };
    } else {
      menuAnchor = e.currentTarget as HTMLElement;
      menuCoords = null;
    }
  }

  function closeVideoMenu() {
    menuVideo = null;
    menuAnchor = null;
    menuCoords = null;
  }

  function syncFavoriteState(videoId: number, isFavorite: boolean) {
    blocks = blocks.map((b) => ({
      ...b,
      videos: b.videos.map((v) => (v.id === videoId ? { ...v, isFavorite } : v)),
    }));
    categoryVideos = categoryVideos.map((v) => (v.id === videoId ? { ...v, isFavorite } : v));
    if (playingVideo?.id === videoId) {
      playingVideo = { ...playingVideo, isFavorite };
    }
    if (menuVideo?.id === videoId) {
      menuVideo = { ...menuVideo, isFavorite };
    }
  }

  async function toggleFavoriteVideo(video: ReleaseVideoItem) {
    if (!window.anixApi?.profile || favoriteBusyId === video.id) return;
    const next = !video.isFavorite;
    favoriteBusyId = video.id;
    try {
      const res = next
        ? await window.anixApi.profile.addFavoriteVideo?.(video.id)
        : await window.anixApi.profile.removeFavoriteVideo?.(video.id);
      if (res && typeof res.code === 'number' && res.code !== 0) {
        showToast(next ? 'Не удалось добавить видео' : 'Не удалось удалить видео', 'err');
        return;
      }
      syncFavoriteState(video.id, next);
      showToast(next ? 'Добавлено в ваши видео' : 'Удалено из ваших видео');
    } catch {
      showToast(next ? 'Не удалось добавить видео' : 'Не удалось удалить видео', 'err');
    } finally {
      favoriteBusyId = null;
    }
  }

  async function copyVideoLink(video: ReleaseVideoItem) {
    if (!video.url) return;
    try {
      await navigator.clipboard.writeText(video.url);
      showToast('Ссылка скопирована');
    } catch {
      showToast('Не удалось скопировать ссылку', 'err');
    }
  }

  function handleMenuSelect(id: string) {
    const v = menuVideo;
    closeVideoMenu();
    if (!v) return;
    if (id === 'video-play') {
      playVideo(v);
    } else if (id === 'video-open' && v.url) {
      requestOpenExternal(v.url);
    } else if (id === 'video-copy') {
      void copyVideoLink(v);
    } else if (id === 'video-fav') {
      void toggleFavoriteVideo(v);
    }
  }

  async function loadVideos() {
    if (!window.anixApi) return;
    loading = true;
    try {
      const data = await window.anixApi.release.getVideos(releaseId) as Record<string, unknown>;
      blocks = normalizeVideoBlocks(data.blocks);
      streamingPlatforms = normalizeStreamingPlatforms(data.streaming_platforms);
    } catch {
      blocks = [];
      streamingPlatforms = [];
    } finally {
      loading = false;
    }
  }

  async function loadCategoryPage(categoryId: number, page: number, seed: ReleaseVideoItem[] = []) {
    if (!window.anixApi) {
      if (page === 0) categoryVideos = seed;
      categoryHasMore = false;
      return;
    }
    categoryLoading = true;
    if (page === 0) {
      categoryVideos = seed;
      categoryPage = 0;
    }
    try {
      const data = await window.anixApi.release.getVideoInCategory(releaseId, categoryId, page) as Record<string, unknown>;
      const content = Array.isArray(data.content) ? data.content : [];
      const mapped = content.map((v) => normalizeVideo(v as Record<string, unknown>));
      if (page === 0) {
        categoryVideos = mapped.length ? mapped : seed;
      } else if (mapped.length) {
        const seen = new Set(categoryVideos.map((v) => v.id));
        categoryVideos = [...categoryVideos, ...mapped.filter((v) => !seen.has(v.id))];
      }
      categoryPage = page;
      categoryHasMore = content.length >= 25;
    } catch {
      if (page === 0) categoryVideos = seed;
      categoryHasMore = false;
    } finally {
      categoryLoading = false;
    }
  }

  function openCategory(categoryId: number) {
    activeCategoryId = categoryId;
    expanded = false;
    playingVideo = null;
    closeVideoMenu();
    const block = blocks.find((b) => b.category.id === categoryId);
    void loadCategoryPage(categoryId, 0, block?.videos ?? []);
  }

  function showAll() {
    expanded = true;
    activeCategoryId = null;
    playingVideo = null;
    categoryVideos = [];
    categoryHasMore = false;
    closeVideoMenu();
  }

  function closeCategory() {
    activeCategoryId = null;
    categoryVideos = [];
    categoryHasMore = false;
    playingVideo = null;
    closeVideoMenu();
  }

  function collapseAll() {
    expanded = false;
    activeCategoryId = null;
    categoryVideos = [];
    categoryHasMore = false;
    playingVideo = null;
    closeVideoMenu();
  }

  function playVideo(video: ReleaseVideoItem) {
    playingVideo = video;
  }

  function closePlayer() {
    playingVideo = null;
  }

  function openPlatform(url: string) {
    requestOpenExternal(url);
  }

  onMount(() => {
    void loadVideos();
  });
</script>

{#snippet hostBadge(video: ReleaseVideoItem)}
  {@const kind = detectHostKind(video)}
  {#if kind === 'youtube'}
    <span class="release-page__video-host-badge release-page__video-host-badge--youtube" aria-label="YouTube">
      <svg viewBox="0 0 24 17" width="22" height="16" aria-hidden="true">
        <rect width="24" height="17" rx="4.2" fill="#ff0033" />
        <path d="M9.6 4.7v7.6L16 8.5 9.6 4.7Z" fill="#fff" />
      </svg>
    </span>
  {:else if kind === 'vk'}
    <span class="release-page__video-host-badge release-page__video-host-badge--vk" aria-label="VK Видео">
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <rect width="20" height="20" rx="5" fill="#0077ff" />
        <path d="M8 6.3v7.4L14.2 10 8 6.3Z" fill="#fff" />
      </svg>
    </span>
  {:else if showPoster(video.hosting?.icon, imageKey('host', video.id))}
    <span class="release-page__video-host-badge">
      <img
        src={video.hosting?.icon}
        alt=""
        referrerpolicy="no-referrer"
        onerror={() => markImageFailed(imageKey('host', video.id))}
      />
    </span>
  {:else}
    <span class="release-page__video-host-badge release-page__video-host-badge--generic" aria-hidden="true">
      {@html iconPlay(11)}
    </span>
  {/if}
{/snippet}

{#if loading}
  <!-- skeleton omitted -->
{:else if hasContent}
  <div class="release-page__section release-page__videos">
    <div class="release-page__block-header release-page__videos-header">
      <h2 class="release-page__block-title">Видео</h2>
      {#if !expanded && !activeCategoryId && blocks.length > 0}
        <button type="button" class="release-page__block-link" onclick={showAll}>Показать все</button>
      {:else if expanded || activeCategoryId}
        <button type="button" class="release-page__block-link" onclick={collapseAll}>Свернуть</button>
      {/if}
    </div>

    {#if streamingPlatforms.length > 0 && (expanded || !activeCategoryId)}
      <div class="release-page__video-platforms">
        {#each streamingPlatforms as platform (platform.id)}
          <button
            type="button"
            class="release-page__video-platform"
            onclick={() => openPlatform(platform.url)}
          >
            {#if showPoster(platform.icon, imageKey('plat', platform.id))}
              <img
                src={platform.icon}
                alt=""
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
                onerror={() => markImageFailed(imageKey('plat', platform.id))}
              />
            {/if}
            <span>{platform.name}</span>
          </button>
        {/each}
      </div>
    {/if}

    {#if playingVideo && embedSrc}
      <div class="release-page__video-player">
        <div class="release-page__video-player-frame">
          <InlineVideoPlayer video={playingVideo} poster={videoPosterSrc(playingVideo)} />
        </div>
        <div class="release-page__video-player-meta">
          <div class="release-page__video-player-info">
            <span class="release-page__video-player-title">{playingVideo.title}</span>
            <span class="release-page__video-player-sub">
              {videoAuthor(playingVideo)}
              {#if playingVideo.timestamp}
                <span aria-hidden="true"> · </span>{formatVideoDate(playingVideo.timestamp)}
              {/if}
            </span>
          </div>
          <div class="release-page__video-player-actions">
            {#if playingVideo.url}
              <button
                type="button"
                class="release-page__video-player-btn"
                title="Открыть в браузере"
                onclick={() => playingVideo?.url && requestOpenExternal(playingVideo.url)}
              >
                {@html iconExternalLink(15)}
              </button>
              <button
                type="button"
                class="release-page__video-player-btn"
                title="Скопировать ссылку"
                onclick={() => playingVideo && void copyVideoLink(playingVideo)}
              >
                {@html iconLink(15)}
              </button>
            {/if}
            {#if window.anixApi?.profile?.addFavoriteVideo}
              <button
                type="button"
                class="release-page__video-player-btn"
                class:release-page__video-player-btn--active={playingVideo.isFavorite}
                title={playingVideo.isFavorite ? 'Удалить из своих видео' : 'Добавить к себе'}
                disabled={favoriteBusyId === playingVideo.id}
                onclick={() => playingVideo && void toggleFavoriteVideo(playingVideo)}
              >
                {@html playingVideo.isFavorite ? iconTrash2(15) : iconPlus(15)}
              </button>
            {/if}
            <button
              type="button"
              class="release-page__video-player-btn"
              title="Закрыть плеер"
              onclick={closePlayer}
            >
              {@html iconX(15)}
            </button>
          </div>
        </div>
      </div>
    {/if}

    {#if expanded}
      {#each blocks as block (block.category.id)}
        <div class="release-page__video-block">
          <div class="release-page__video-block-head">
            <h3 class="release-page__video-block-title">{block.category.name}</h3>
            <button
              type="button"
              class="release-page__block-link"
              onclick={() => openCategory(block.category.id)}
            >
              Показать все
            </button>
          </div>
          <ReleaseCarouselNav measureKey={block.videos.length} scrollClass="release-page__carousel-scroll--video-thumbs">
            {#each block.videos as video (video.id)}
              <div
                class="release-page__video-thumb"
                class:release-page__video-thumb--active={playingVideo?.id === video.id}
                role="button"
                tabindex="0"
                onclick={() => playVideo(video)}
                onkeydown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    playVideo(video);
                  }
                }}
                oncontextmenu={(e) => openVideoMenu(video, e, true)}
              >
                {#if showPoster(videoPosterSrc(video), imageKey('video', video.id))}
                  <img
                    src={videoPosterSrc(video)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerpolicy="no-referrer"
                    onerror={() => void handleVideoImageError(video, imageKey('video', video.id))}
                  />
                {:else}
                  <div class="release-page__video-poster-placeholder">
                    <span>{video.title || block.category.name}</span>
                  </div>
                {/if}
                {@render hostBadge(video)}
                <button
                  type="button"
                  class="release-page__video-more-btn"
                  class:release-page__video-more-btn--open={menuVideo?.id === video.id}
                  aria-label="Действия с видео"
                  aria-haspopup="menu"
                  aria-expanded={menuVideo?.id === video.id}
                  onclick={(e) => openVideoMenu(video, e)}
                >
                  {@html iconMoreVertical(15)}
                </button>
                <div class="release-page__video-thumb-scrim" aria-hidden="true"></div>
                <span class="release-page__video-thumb-label">{video.title}</span>
              </div>
            {/each}
          </ReleaseCarouselNav>
        </div>
      {/each}
    {:else if activeCategoryId}
      <div class="release-page__video-category-head">
        <button type="button" class="release-page__video-back" onclick={closeCategory} aria-label="Назад">
          {@html iconChevronLeft(18)}
        </button>
        <span>{activeCategoryName}</span>
      </div>

      <div class="release-page__video-list">
        {#if categoryLoading && categoryVideos.length === 0}
          <div class="release-page__video-list-loading">Загрузка…</div>
        {:else}
          {#each categoryVideos as video (video.id)}
            <div
              class="release-page__video-row"
              class:release-page__video-row--active={playingVideo?.id === video.id}
              role="button"
              tabindex="0"
              onclick={() => playVideo(video)}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  playVideo(video);
                }
              }}
              oncontextmenu={(e) => openVideoMenu(video, e, true)}
            >
              <div class="release-page__video-row-poster">
                {#if showPoster(videoPosterSrc(video), imageKey('video', video.id))}
                  <img
                    src={videoPosterSrc(video)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerpolicy="no-referrer"
                    onerror={() => void handleVideoImageError(video, imageKey('video', video.id))}
                  />
                {:else}
                  <div class="release-page__video-poster-placeholder">
                    <span>{video.title || activeCategoryName}</span>
                  </div>
                {/if}
                {@render hostBadge(video)}
              </div>
              <div class="release-page__video-row-body">
                <span class="release-page__video-row-title">{video.title}</span>
                <span class="release-page__video-row-meta">
                  {videoAuthor(video)}
                  {#if video.timestamp}
                    <span aria-hidden="true"> · </span>{formatVideoDate(video.timestamp)}
                  {/if}
                </span>
                <span class="release-page__video-row-release">{releaseTitle}</span>
                {#if video.category?.name || activeCategoryName}
                  <span class="release-page__video-row-tag">{video.category?.name || activeCategoryName}</span>
                {/if}
              </div>
              <button
                type="button"
                class="release-page__video-row-more"
                class:release-page__video-row-more--open={menuVideo?.id === video.id}
                aria-label="Действия с видео"
                aria-haspopup="menu"
                aria-expanded={menuVideo?.id === video.id}
                onclick={(e) => openVideoMenu(video, e)}
              >
                {@html iconMoreVertical(18)}
              </button>
            </div>
          {/each}

          {#if categoryHasMore}
            <button
              type="button"
              class="release-page__video-load-more"
              disabled={categoryLoading}
              onclick={() => activeCategoryId && void loadCategoryPage(activeCategoryId, categoryPage + 1)}
            >
              {categoryLoading ? 'Загрузка…' : 'Показать ещё'}
            </button>
          {/if}
        {/if}
      </div>
    {:else if blocks.length > 0}
      <ReleaseCarouselNav measureKey={blocks.length}>
        {#each blocks as block (block.category.id)}
          {@const coverVideo = block.videos[0]}
          {@const cover = videoPosterSrc(coverVideo)}
          <button
            type="button"
            class="release-page__video-category-card"
            onclick={() => openCategory(block.category.id)}
          >
            <div class="release-page__video-category-poster">
              {#if showPoster(cover, imageKey('cat', block.category.id))}
                <img
                  src={cover}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerpolicy="no-referrer"
                  onerror={() => void handleVideoImageError(coverVideo, imageKey('cat', block.category.id))}
                />
              {:else}
                <div class="release-page__video-category-placeholder">
                  <span>{block.category.name}</span>
                </div>
              {/if}
              <div class="release-page__video-category-scrim" aria-hidden="true"></div>
              <span class="release-page__video-category-overlay">
                <span class="release-page__video-category-play" aria-hidden="true">{@html iconPlay(12)}</span>
                <span class="release-page__video-category-name">{block.category.name}</span>
              </span>
            </div>
          </button>
        {/each}
      </ReleaseCarouselNav>
    {/if}

    <UiV2PopupMenu
      open={Boolean(menuVideo)}
      anchor={menuAnchor}
      x={menuCoords?.x ?? 0}
      y={menuCoords?.y ?? 0}
      dropdown={Boolean(menuAnchor)}
      placement={menuCoords ? 'point' : 'anchor'}
      title={menuTitle}
      description={menuDescription}
      items={menuItems}
      onClose={closeVideoMenu}
      onSelect={handleMenuSelect}
    />
  </div>
{/if}
