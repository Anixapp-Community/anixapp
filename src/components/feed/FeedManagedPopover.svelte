<script lang="ts">
  import { uiDuration } from '../../utils/ui-motion';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { portal } from '../../actions/portal';
  import UserAvatar from '../UserAvatar.svelte';
  import UiScrollArea from '../uikit-v3/UiScrollArea.svelte';
  import type { FeedChannel } from '../../types/feed';
  import { channelAvatarUrl, channelSubscriberCount, formatCompactCount } from '../../utils/feed-article';
  import { iconPencil, iconPlus, iconSearch } from '../uikit-v3/icons';

  type Props = {
    open: boolean;
    x: number;
    y: number;
    anchorEl?: HTMLElement | null;
    channels: FeedChannel[];
    loading?: boolean;
    hasBlog?: boolean;
    createBusy?: boolean;
    onClose: () => void;
    onOpenChannel: (channelId: number) => void;
    onWriteChannel: (channelId: number) => void;
    onCreateChannel: () => void;
    onCreateBlog: () => void;
  };

  let {
    open,
    x,
    y,
    anchorEl = null,
    channels,
    loading = false,
    hasBlog = false,
    createBusy = false,
    onClose,
    onOpenChannel,
    onWriteChannel,
    onCreateChannel,
    onCreateBlog,
  }: Props = $props();

  let panelEl = $state<HTMLDivElement | null>(null);
  let query = $state('');

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter((ch) => (ch.title ?? '').toLowerCase().includes(q));
  });

  const panelLeft = $derived.by(() => {
    const width = 332;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const desired = x - width / 2;
    return Math.max(12, Math.min(vw - width - 12, desired));
  });

  const panelTop = $derived(Math.max(56, y));

  $effect(() => {
    if (!open) {
      query = '';
      return;
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelEl?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  });
</script>

{#if open}
  <div
    bind:this={panelEl}
    use:portal={{ lock: false }}
    class="feed-managed-pop"
    role="dialog"
    aria-label="Мои каналы и блоги"
    style="left:{panelLeft}px;top:{panelTop}px;"
    transition:fly={{ y: -8, duration: uiDuration(170), easing: cubicOut }}
  >
    <div class="feed-managed-pop__head">
      <div class="feed-managed-pop__title-row">
        <span class="feed-managed-pop__title">Мои каналы</span>
        {#if channels.length > 0}
          <span class="feed-managed-pop__count">{channels.length}</span>
        {/if}
      </div>
      <button
        type="button"
        class="feed-managed-pop__create"
        disabled={createBusy}
        onclick={() => {
          onClose();
          if (hasBlog) onCreateChannel();
          else onCreateBlog();
        }}
      >
        {@html iconPlus(13)}
        <span>{hasBlog ? 'Создать канал' : 'Создать блог'}</span>
      </button>
    </div>

    {#if channels.length > 6}
      <label class="feed-managed-pop__search">
        <span class="feed-managed-pop__search-ic" aria-hidden="true">{@html iconSearch(13)}</span>
        <input
          type="search"
          class="feed-managed-pop__search-in"
          placeholder="Фильтр каналов…"
          bind:value={query}
        />
      </label>
    {/if}

    {#if loading && channels.length === 0}
      <div class="feed-managed-pop__skel-list" aria-busy="true">
        {#each Array.from({ length: 2 }) as _, i (i)}
          <div class="feed-managed-pop__skel-row">
            <span class="feed-managed-pop__skel-av"></span>
            <span class="feed-managed-pop__skel-lines">
              <span class="feed-managed-pop__skel-l1"></span>
              <span class="feed-managed-pop__skel-l2"></span>
            </span>
          </div>
        {/each}
      </div>
    {:else if filtered.length === 0}
      <p class="feed-managed-pop__empty">
        {#if query.trim()}
          По запросу «{query.trim()}» ничего не найдено.
        {:else}
          У вас пока нет управляемых каналов и блогов.
        {/if}
      </p>
    {:else}
      <UiScrollArea
        class="feed-managed-pop__scroll"
        viewportClass="feed-managed-pop__viewport"
        axis="y"
        fade
      >
        <ul class="feed-managed-pop__list">
          {#each filtered as ch (ch.id)}
            <li class="feed-managed-pop__row">
              <button
                type="button"
                class="feed-managed-pop__item"
                onclick={() => {
                  onClose();
                  onOpenChannel(ch.id);
                }}
              >
                <span
                  class="feed-managed-pop__av"
                  class:feed-managed-pop__av--channel={!ch.is_blog}
                  aria-hidden="true"
                >
                  <UserAvatar
                    src={channelAvatarUrl(ch.avatar)}
                    label={ch.title || `Канал #${ch.id}`}
                    shape={ch.is_blog ? 'circle' : 'channel'}
                  />
                </span>
                <span class="feed-managed-pop__meta">
                  <span class="feed-managed-pop__name">{ch.title || `Канал #${ch.id}`}</span>
                  <span class="feed-managed-pop__sub">
                    {ch.is_blog ? 'Блог' : 'Канал'} · {formatCompactCount(channelSubscriberCount(ch))} подп.
                  </span>
                </span>
              </button>
              <button
                type="button"
                class="feed-managed-pop__write"
                title={`Написать в «${ch.title || `Канал #${ch.id}`}»`}
                aria-label={`Написать в «${ch.title || `Канал #${ch.id}`}»`}
                onclick={() => {
                  onClose();
                  onWriteChannel(ch.id);
                }}
              >
                {@html iconPencil(14)}
              </button>
            </li>
          {/each}
        </ul>
      </UiScrollArea>
    {/if}
  </div>
{/if}
