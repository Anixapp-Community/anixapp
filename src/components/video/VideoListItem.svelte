<script lang="ts">
  /**
   * Видео строкой, как в Anixart (item_video_list): превью 16:9 со значком хостинга,
   * название в две строки и «⋮», ниже «автор • дата», релиз и категория.
   * «⋮» — меню как bottom_sheet_release_video: к релизу, открыть в…, копировать ссылку, к себе / убрать.
   */
  import UiPopupMenu, { type UiPopupMenuItem } from '../uikit-v3/UiPopupMenu.svelte';
  import InlineVideoPlayer from './InlineVideoPlayer.svelte';
  import { iconExternalLink, iconInfo, iconLink, iconMoreVertical, iconPlay, iconPlus, iconTrash2, iconX } from '../uikit-v3/icons';
  import { navigate } from '../../stores/navigation';
  import { requireAuth } from '../../stores/auth';
  import { showToast } from '../../stores/toast';
  import { requestOpenExternal } from '../../utils/external-link';
  import { formatCommentTimestamp } from '../../utils/comment';
  import { resolveFallbackVideoThumb, videoEmbedUrl, type ReleaseVideoItem } from '../../views/Release/_videoUtils';

  interface Props {
    video: ReleaseVideoItem;
    /** Видео убрано «от себя» — список может его скрыть */
    onFavoriteChange?: (video: ReleaseVideoItem, isFavorite: boolean) => void;
  }

  let { video, onFavoriteChange }: Props = $props();

  let menuOpen = $state(false);
  let menuCoords = $state<{ x: number; y: number } | null>(null);
  let moreEl = $state<HTMLButtonElement | null>(null);
  let favorite = $state<boolean | null>(null);
  let busy = $state(false);
  let playingInline = $state(false);
  let hostIconFailed = $state(false);
  let fallbackThumb = $state<string | null>(null);
  let thumbFailed = $state(false);
  let thumbTriedFallback = false;

  const posterSrc = $derived(fallbackThumb || video.image || '');

  async function handleThumbError() {
    if (thumbTriedFallback) {
      thumbFailed = true;
      return;
    }
    thumbTriedFallback = true;
    const fresh = await resolveFallbackVideoThumb(video);
    if (fresh) {
      fallbackThumb = fresh;
      return;
    }
    thumbFailed = true;
  }

  const isFavorite = $derived(favorite ?? !!video.isFavorite);
  const title = $derived(video.title.trim() || 'Без названия');
  const author = $derived(video.profile?.login || video.profile?.nickname || '');
  const date = $derived(video.timestamp ? formatCommentTimestamp(video.timestamp) : '');
  const metaLine = $derived([author, date].filter(Boolean).join(' • '));
  const embedSrc = $derived(videoEmbedUrl(video));

  const hostKind = $derived.by<'youtube' | 'vk' | 'other'>(() => {
    const raw = `${video.hosting?.name ?? ''} ${video.url ?? ''} ${video.player_url ?? ''}`.toLowerCase();
    if (raw.includes('youtube') || raw.includes('youtu.be')) return 'youtube';
    if (raw.includes('vk.com') || raw.includes('vkvideo') || raw.includes('вконтакте')) return 'vk';
    return 'other';
  });

  const description = $derived(
    [metaLine, video.release?.title ?? '', video.category?.name ?? ''].filter(Boolean),
  );

  const menuItems = $derived<UiPopupMenuItem[]>([
    ...(embedSrc ? [{ id: 'play', label: 'Смотреть здесь', icon: iconPlay(17) }] : []),
    ...(video.release ? [{ id: 'release', label: 'Перейти к релизу', icon: iconInfo(17) }] : []),
    { id: 'open', label: 'Открыть в…', icon: iconExternalLink(17), disabled: !video.url },
    { id: 'copy', label: 'Скопировать ссылку', icon: iconLink(17), disabled: !video.url },
    isFavorite
      ? { id: 'unfav', label: 'Удалить из своих видео', icon: iconTrash2(17), danger: true, dividerBefore: true, disabled: busy }
      : { id: 'fav', label: 'Добавить к себе', icon: iconPlus(17), dividerBefore: true, disabled: busy },
  ]);

  function openExternal() {
    if (video.url) requestOpenExternal(video.url);
  }

  function handleMainClick() {
    if (embedSrc) playingInline = !playingInline;
    else openExternal();
  }

  function openContextMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    menuCoords = { x: e.clientX, y: e.clientY };
    menuOpen = true;
  }

  function toggleAnchorMenu() {
    menuCoords = null;
    menuOpen = !menuOpen;
  }

  async function toggleFavorite(next: boolean) {
    if (!requireAuth() || busy) return;
    const api = window.anixApi?.profile;
    const call = next ? api?.addFavoriteVideo : api?.removeFavoriteVideo;
    if (!call) {
      showToast('Недоступно в этой версии', 'err');
      return;
    }
    busy = true;
    try {
      const res = await call(video.id);
      if (res && res.code != null && res.code !== 0) throw new Error(String(res.code));
      favorite = next;
      onFavoriteChange?.(video, next);
      showToast(next ? 'Добавлено в ваши видео' : 'Удалено из ваших видео');
    } catch {
      showToast('Не удалось изменить', 'err');
    } finally {
      busy = false;
    }
  }

  async function onSelect(id: string) {
    menuOpen = false;
    menuCoords = null;
    if (id === 'play' && embedSrc) playingInline = true;
    else if (id === 'release' && video.release) navigate(`/release/${video.release.id}`);
    else if (id === 'open') openExternal();
    else if (id === 'copy') {
      try {
        await navigator.clipboard.writeText(video.url);
        showToast('Ссылка скопирована');
      } catch {
        showToast('Не удалось скопировать ссылку', 'err');
      }
    } else if (id === 'fav') void toggleFavorite(true);
    else if (id === 'unfav') void toggleFavorite(false);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="video-row" oncontextmenu={openContextMenu}>
  <button type="button" class="video-row__main" onclick={handleMainClick}>
    <span class="video-row__thumb">
      {#if posterSrc && !thumbFailed}
        <img
          src={posterSrc}
          alt=""
          loading="lazy"
          referrerpolicy="no-referrer"
          onerror={() => void handleThumbError()}
        />
      {/if}
      {#if hostKind === 'youtube'}
        <span class="video-row__hosting video-row__hosting--svg" aria-label="YouTube">
          <svg viewBox="0 0 24 17" width="22" height="16" aria-hidden="true">
            <rect width="24" height="17" rx="4.2" fill="#ff0033" />
            <path d="M9.6 4.7v7.6L16 8.5 9.6 4.7Z" fill="#fff" />
          </svg>
        </span>
      {:else if hostKind === 'vk'}
        <span class="video-row__hosting video-row__hosting--svg" aria-label="VK Видео">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <rect width="20" height="20" rx="5" fill="#0077ff" />
            <path d="M8 6.3v7.4L14.2 10 8 6.3Z" fill="#fff" />
          </svg>
        </span>
      {:else if video.hosting?.icon && !hostIconFailed}
        <img
          class="video-row__hosting"
          src={video.hosting.icon}
          alt={video.hosting.name}
          loading="lazy"
          referrerpolicy="no-referrer"
          onerror={() => { hostIconFailed = true; }}
        />
      {/if}
    </span>
    <span class="video-row__info">
      <span class="video-row__title">{title}</span>
      {#if metaLine}<span class="video-row__meta">{metaLine}</span>{/if}
      {#if video.release?.title}<span class="video-row__meta">{video.release.title}</span>{/if}
      {#if video.category?.name}<span class="video-row__meta">{video.category.name}</span>{/if}
    </span>
  </button>
  <button
    bind:this={moreEl}
    type="button"
    class="video-row__more"
    aria-label="Действия с видео"
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    onclick={toggleAnchorMenu}
  >{@html iconMoreVertical(20)}</button>
</div>

{#if playingInline && embedSrc}
  <div class="video-row__player">
    <div class="video-row__player-frame">
      <InlineVideoPlayer {video} poster={posterSrc} />
    </div>
    <button
      type="button"
      class="video-row__player-close"
      aria-label="Закрыть плеер"
      onclick={() => { playingInline = false; }}
    >
      {@html iconX(15)}
      <span>Скрыть плеер</span>
    </button>
  </div>
{/if}

<UiPopupMenu
  open={menuOpen}
  x={menuCoords?.x ?? 0}
  y={menuCoords?.y ?? 0}
  dropdown={!menuCoords}
  placement={menuCoords ? 'point' : 'anchor'}
  anchor={menuCoords ? null : moreEl}
  {title}
  {description}
  items={menuItems}
  onClose={() => { menuOpen = false; menuCoords = null; }}
  onSelect={(id) => void onSelect(id)}
/>

<style lang="scss">
  .video-row {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 0.25rem;
    min-width: 0;
  }

  .video-row__main {
    display: flex;
    flex: 1;
    align-items: flex-start;
    gap: 1rem;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;

    &:hover .video-row__title {
      color: var(--ui-text);
    }
  }

  .video-row__hosting--svg {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: auto;
    height: auto;
    filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.55));
  }

  .video-row__player {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    margin-top: 0.55rem;
  }

  .video-row__player-frame {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: var(--ui-radius-md);
    overflow: hidden;
    background: #000;

    :global(iframe) {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
    }
  }

  .video-row__player-close {
    align-self: flex-end;
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.65rem;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: color-mix(in srgb, var(--ui-text) 8%, transparent);
    color: var(--color-text-muted);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;

    &:hover {
      background: color-mix(in srgb, var(--ui-text) 14%, transparent);
      color: var(--ui-text);
    }
  }

  .video-row__thumb {
    position: relative;
    flex: none;
    width: 168px;
    aspect-ratio: 168 / 93;
    overflow: hidden;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--ui-text) 8%, transparent);
    transition: transform 0.15s ease;

    > img:first-child {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
  }

  .video-row__hosting {
    position: absolute;
    top: 8px;
    left: 8px;
    width: 20px;
    height: 20px;
    object-fit: contain;
  }

  .video-row__info {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
    padding-top: 0.1rem;
  }

  .video-row__title {
    display: -webkit-box;
    overflow: hidden;
    margin-bottom: 0.3rem;
    color: var(--ui-text);
    font-size: 1rem;
    font-weight: 500;
    line-height: 1.3;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    word-break: break-word;
  }

  .video-row__meta {
    overflow: hidden;
    color: var(--ui-fg-muted);
    font-size: 0.75rem;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .video-row__more {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    margin: -0.2rem -0.4rem 0 0;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: none;
    color: var(--ui-fg-muted);
    cursor: pointer;

    &:hover,
    &[aria-expanded='true'] {
      background: color-mix(in srgb, var(--ui-text) 8%, transparent);
      color: var(--ui-text);
    }
  }

  :global(html.mobile-mode) {
    .video-row__thumb {
      width: 42%;
      max-width: 200px;
      border-radius: var(--ui-radius-lg);
    }

    .video-row__title {
      font: 400 16px/1.3 var(--m-font);
      color: var(--m-text);
    }

    .video-row__meta {
      font: 400 13px/1.35 var(--m-font);
      color: var(--m-text-2);
    }

    .video-row__more {
      width: 40px;
      height: 40px;
      margin: -8px -10px 0 0;
      color: var(--m-text-2);
    }
  }
</style>
