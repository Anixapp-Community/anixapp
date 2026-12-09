<script lang="ts">
  import { untrack } from 'svelte';
  import UiV2Button from '../uikit-v2/UiV2Button.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../uikit-v2/UiV2PopupMenu.svelte';
  import UserAvatar from '../UserAvatar.svelte';
  import AppBadges from '../AppBadges.svelte';
  import FeedDirectoryModal from './FeedDirectoryModal.svelte';
  import ChannelSettingsModal from './ChannelSettingsModal.svelte';
  import { openProfilePanel } from '../../stores/profile-panel';
  import type { FeedChannel } from '../../types/feed';
  import {
    channelAvatarUrl,
    channelCoverUrl,
    channelSubscriberCount,
    formatCompactCount,
    formatFeedRelativeTime,
    ruSubscribersWord,
  } from '../../utils/feed-article';
  import {
    normalizeDirectoryPeople,
    pageableContent,
    type DirectoryPerson,
  } from '../../utils/feed-directory';
  import {
    iconCheck,
    iconChevronDown,
    iconMoreHorizontal,
    iconPencil,
    iconPlus,
    iconSettings,
    iconVerifiedSeal,
  } from '../icons';
  import {
    buildFeedChannelMenuItems,
    ensureChannelReportReasons,
    getChannelReportReasons,
    runFeedChannelMenuAction,
  } from '../../utils/feed-channel-menu';
  import { openFeedMediaLightbox } from '../../utils/feed-media-lightbox';

  type Props = {
    channel: FeedChannel;
    /** `full` — обычная боковая карточка; `hero` — широкая шапка группы; `aside` — правая колонка «О группе» + подписчики. */
    mode?: 'full' | 'hero' | 'aside';
    canWrite?: boolean;
    canSuggest?: boolean;
    subscribeBusy?: boolean;
    onSubscribe?: (channelId: number, next: boolean) => void | Promise<void>;
    onWrite?: () => void;
    onSuggest?: () => void;
    onMuted?: (channelId: number) => void;
    onUnmuted?: (channelId: number) => void;
    onUpdated?: (channelId: number, patch: Partial<FeedChannel>) => void;
  };

  let {
    channel,
    mode = 'full',
    canWrite = false,
    canSuggest = false,
    subscribeBusy = false,
    onSubscribe,
    onWrite,
    onSuggest,
    onMuted,
    onUnmuted,
    onUpdated,
  }: Props = $props();

  let infoOpen = $state(false);
  let moreOpen = $state(false);
  let moreX = $state(0);
  let moreY = $state(0);
  let reportTick = $state(0);
  let subscribers = $state<DirectoryPerson[]>([]);
  let directoryOpen = $state(false);
  let settingsOpen = $state(false);

  const channelId = $derived(Number(channel.id ?? 0));
  const title = $derived(channel.title?.trim() || (channel.is_blog ? 'Блог' : 'Группа'));
  const cover = $derived(channelCoverUrl(channel.cover));
  const avatar = $derived(channelAvatarUrl(channel.avatar));
  const subs = $derived(channelSubscriberCount(channel));
  const subscribed = $derived(!!channel.is_subscribed);
  /** Блог настраивается через профиль; у канала — админам и создателю. */
  const canManage = $derived(
    !channel.is_blog && (!!channel.is_creator || !!channel.is_administrator_or_higher),
  );
  const description = $derived((channel.description ?? '').trim());
  const createdLabel = $derived(formatFeedRelativeTime(channel.creation_date));
  const updatedLabel = $derived(formatFeedRelativeTime(channel.last_article_date));
  const infoKicker = $derived.by(() => {
    if (channel.is_blog) return channel.is_verified ? 'Официальный блог' : 'Блог';
    return channel.is_verified ? 'Официальная группа' : 'Группа';
  });
  const statsLabel = $derived.by(() => {
    const parts = [`${formatCompactCount(subs)} ${ruSubscribersWord(subs)}`];
    if (channel.article_count != null) {
      parts.push(`${formatCompactCount(channel.article_count)} записей`);
    }
    return parts.join(' · ');
  });

  const moreItems = $derived.by((): UiV2PopupMenuItem[] => {
    void reportTick;
    return buildFeedChannelMenuItems(channel, getChannelReportReasons());
  });

  async function loadSubscribers(channelId: number): Promise<void> {
    const api = window.anixApi?.search?.channelSubscribers;
    if (!api) {
      subscribers = [];
      return;
    }
    try {
      const res = await api(channelId, 0, '');
      subscribers = normalizeDirectoryPeople(pageableContent(res)).slice(0, 8);
    } catch {
      subscribers = [];
    }
  }

  $effect(() => {
    const id = channelId;
    const curMode = mode;
    infoOpen = false;
    moreOpen = false;
    directoryOpen = false;
    settingsOpen = false;
    if (!(id > 0) || curMode === 'hero') {
      subscribers = [];
      return;
    }
    void untrack(() => loadSubscribers(id));
  });

  let prevSubscribeBusy = false;
  $effect(() => {
    const busy = subscribeBusy;
    const id = channelId;
    const curMode = mode;
    if (prevSubscribeBusy && !busy && id > 0 && curMode !== 'hero') {
      void untrack(() => loadSubscribers(id));
    }
    prevSubscribeBusy = busy;
  });

  function openSubscriber(profileId: number) {
    if (profileId > 0) openProfilePanel(profileId);
  }

  function openMore(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    moreX = r.left + r.width / 2;
    moreY = r.bottom;
    moreOpen = !moreOpen;
    if (moreOpen) {
      void ensureChannelReportReasons().then(() => {
        reportTick += 1;
      });
    }
  }

  async function onMoreSelect(menuId: string) {
    moreOpen = false;
    const result = await runFeedChannelMenuAction(menuId, channel);
    if (result.kind === 'muted') onMuted?.(result.channelId);
    if (result.kind === 'unmuted') onUnmuted?.(result.channelId);
  }

  function previewCover(e: MouseEvent) {
    if (!cover) return;
    e.preventDefault();
    e.stopPropagation();
    openFeedMediaLightbox([{ url: cover, kind: 'image' }], 0, e.currentTarget as HTMLElement);
  }

  function previewAvatar(e: MouseEvent) {
    if (!avatar) return;
    e.preventDefault();
    e.stopPropagation();
    openFeedMediaLightbox([{ url: avatar, kind: 'image' }], 0, e.currentTarget as HTMLElement);
  }
</script>

{#if mode === 'hero'}
  <header class="feed-group-hero">
    {#if cover}
      <button
        type="button"
        class="feed-group-hero__banner feed-group-hero__banner--clickable"
        style={`background-image:url('${cover}')`}
        aria-label={`Открыть обложку ${title}`}
        onclick={previewCover}
      ></button>
    {:else}
      <div
        class="feed-group-hero__banner feed-group-hero__banner--empty"
        aria-hidden="true"
      ></div>
    {/if}
    <div class="feed-group-hero__bar">
      <div class="feed-group-hero__identity">
        {#if avatar}
          <button
            type="button"
            class="feed-group-hero__avatar feed-group-hero__avatar--clickable"
            class:feed-group-hero__avatar--channel={!channel.is_blog}
            style={`background-image:url('${avatar}')`}
            aria-label={`Открыть аватарку ${title}`}
            onclick={previewAvatar}
          ></button>
        {:else}
          <span
            class="feed-group-hero__avatar feed-group-hero__avatar--empty"
            class:feed-group-hero__avatar--channel={!channel.is_blog}
            aria-hidden="true"
          ></span>
        {/if}
        <div class="feed-group-hero__meta">
          <div class="feed-group-hero__title-row">
            <h1 class="feed-group-hero__title">{title}</h1>
            {#if channel.is_verified}
              <span class="uiv2-feed-post__verified" title="Подтверждённый канал" aria-hidden="true">{@html iconVerifiedSeal(19)}</span>
            {/if}
          </div>
          <p class="feed-group-hero__sub">
            <span>{infoKicker}</span>
            <span class="feed-group-hero__dot" aria-hidden="true">·</span>
            <span>{statsLabel}</span>
          </p>
        </div>
      </div>

      <div class="feed-group-hero__actions">
        {#if canWrite}
          <UiV2Button
            variant="chrome"
            size="sm"
            label="Написать"
            onclick={() => onWrite?.()}
          >
            {#snippet icon()}{@html iconPlus(15)}{/snippet}
          </UiV2Button>
        {:else if canSuggest}
          <UiV2Button
            variant="chrome"
            size="sm"
            label="Предложить"
            onclick={() => onSuggest?.()}
          >
            {#snippet icon()}{@html iconPlus(15)}{/snippet}
          </UiV2Button>
        {/if}

        {#if subscribed}
          <UiV2Button
            variant="chrome"
            size="sm"
            label={subscribeBusy ? 'Отписка…' : 'Вы подписаны'}
            disabled={subscribeBusy}
            onclick={() => void onSubscribe?.(channel.id, false)}
          >
            {#snippet icon()}{@html iconCheck(15)}{/snippet}
          </UiV2Button>
        {:else}
          <UiV2Button
            variant="primary"
            size="sm"
            label={subscribeBusy ? 'Подписка…' : 'Подписаться'}
            disabled={subscribeBusy}
            onclick={() => void onSubscribe?.(channel.id, true)}
          >
            {#snippet icon()}{@html iconPlus(15)}{/snippet}
          </UiV2Button>
        {/if}

        {#if canManage}
          <button
            type="button"
            class="feed-group-hero__icon-btn"
            title="Настройки группы"
            aria-label="Настройки группы"
            onclick={() => { settingsOpen = true; }}
          >
            {@html iconSettings(16)}
          </button>
        {/if}

        <button
          type="button"
          class="feed-group-hero__icon-btn"
          title="Ещё"
          aria-label="Ещё"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          onclick={openMore}
        >
          {@html iconMoreHorizontal(17)}
        </button>
      </div>
    </div>
  </header>
{:else if mode === 'aside'}
  <div class="feed-group feed-group--aside">
    <section class="feed-group__card feed-group__card--about">
      <p class="feed-group__kicker">{infoKicker}</p>
      <h3 class="feed-group__about-title">{title}</h3>
      {#if description}
        <p class="feed-group__text" class:feed-group__text--clamp={!infoOpen}>
          {description}
        </p>
      {:else}
        <p class="feed-group__text feed-group__text--muted">Описание не указано.</p>
      {/if}
      <div class="feed-group__stat-grid">
        <div class="feed-group__stat-cell">
          <span class="feed-group__stat-val">{formatCompactCount(subs)}</span>
          <span class="feed-group__stat-lbl">{ruSubscribersWord(subs)}</span>
        </div>
        {#if channel.article_count != null}
          <div class="feed-group__stat-cell">
            <span class="feed-group__stat-val">{formatCompactCount(channel.article_count)}</span>
            <span class="feed-group__stat-lbl">записей</span>
          </div>
        {/if}
      </div>
      {#if createdLabel || updatedLabel}
        <ul class="feed-group__facts">
          {#if createdLabel}
            <li>Создана {createdLabel}</li>
          {/if}
          {#if updatedLabel}
            <li>Обновлено {updatedLabel}</li>
          {/if}
        </ul>
      {/if}
      {#if description.length > 140}
        <button
          type="button"
          class="feed-group__more-info"
          aria-expanded={infoOpen}
          onclick={() => { infoOpen = !infoOpen; }}
        >
          {infoOpen ? 'Свернуть' : 'Читать полностью'}
        </button>
      {/if}
    </section>

    <section class="feed-group__card">
      <h3 class="feed-group__card-title-row">
        <span class="feed-group__card-head">
          Подписчики
          <span class="feed-group__count">{formatCompactCount(subs)}</span>
        </span>
        <button
          type="button"
          class="feed-group__all"
          onclick={() => { directoryOpen = true; }}
        >
          Все
        </button>
      </h3>
      {#if subscribers.length > 0}
        <ul class="feed-group__people">
          {#each subscribers as person (person.id)}
            <li>
              <button
                type="button"
                class="feed-group__person"
                onclick={() => openSubscriber(person.id)}
              >
                <span class="feed-group__avatar-clip">
                  <UserAvatar src={channelAvatarUrl(person.avatar)} label={person.login} />
                </span>
                <span class="feed-group__person-name">{person.login} <AppBadges userId={person.id} size="xs" /></span>
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="feed-group__text feed-group__text--muted">
          Список подписчиков пока недоступен.
        </p>
      {/if}
    </section>
  </div>
{:else}
<div class="feed-group">
  <header class="feed-group__hero">
    {#if cover}
      <button
        type="button"
        class="feed-group__cover feed-group__cover--clickable"
        style={`background-image:url('${cover}')`}
        aria-label={`Открыть обложку ${title}`}
        onclick={previewCover}
      ></button>
    {:else}
      <div
        class="feed-group__cover feed-group__cover--empty"
        aria-hidden="true"
      ></div>
    {/if}
    <div class="feed-group__body">
      {#if avatar}
        <button
          type="button"
          class="feed-group__avatar feed-group__avatar--clickable"
          class:feed-group__avatar--channel={!channel.is_blog}
          style={`background-image:url('${avatar}')`}
          aria-label={`Открыть аватарку ${title}`}
          onclick={previewAvatar}
        ></button>
      {:else}
        <span
          class="feed-group__avatar feed-group__avatar--empty"
          class:feed-group__avatar--channel={!channel.is_blog}
          aria-hidden="true"
        ></span>
      {/if}
      <p class="feed-group__kicker">{infoKicker}</p>
      <h2 class="feed-group__title">
        {title}
        {#if channel.is_verified}
          <span class="uiv2-feed-post__verified" title="Подтверждённый канал" aria-hidden="true">{@html iconVerifiedSeal(16)}</span>
        {/if}
      </h2>
      <p class="feed-group__stats">{statsLabel}</p>
      {#if description}
        <p class="feed-group__text" class:feed-group__text--clamp={!infoOpen}>
          {description}
        </p>
      {:else}
        <p class="feed-group__text feed-group__text--muted">Описание не указано.</p>
      {/if}
      {#if infoOpen}
        <ul class="feed-group__facts">
          {#if createdLabel}
            <li>Создана {createdLabel}</li>
          {/if}
          {#if updatedLabel}
            <li>Обновлено {updatedLabel}</li>
          {/if}
        </ul>
      {/if}
      <button
        type="button"
        class="feed-group__more-info"
        aria-expanded={infoOpen}
        onclick={() => { infoOpen = !infoOpen; }}
      >
        {infoOpen ? 'Свернуть' : 'Подробнее'}
      </button>
      <div class="feed-group__actions">
        {#if subscribed}
          <UiV2Button
            variant="chrome"
            size="sm"
            label={subscribeBusy ? 'Отписка…' : 'Отписаться'}
            disabled={subscribeBusy}
            onclick={() => void onSubscribe?.(channel.id, false)}
          />
        {:else}
          <UiV2Button
            variant="primary"
            size="sm"
            label={subscribeBusy ? 'Подписка…' : 'Подписаться'}
            disabled={subscribeBusy}
            onclick={() => void onSubscribe?.(channel.id, true)}
          />
        {/if}
        {#if canWrite}
          <UiV2Button
            variant="chrome"
            size="sm"
            label="Написать"
            onclick={() => onWrite?.()}
          >
            {#snippet icon()}{@html iconPencil(16)}{/snippet}
          </UiV2Button>
        {/if}
        {#if canManage}
          <UiV2Button
            variant="chrome"
            size="sm"
            label="Настройки"
            onclick={() => { settingsOpen = true; }}
          >
            {#snippet icon()}{@html iconSettings(16)}{/snippet}
          </UiV2Button>
        {/if}
        <UiV2Button
          variant="chrome"
          size="sm"
          label="Ещё"
          ariaHaspopup="menu"
          ariaExpanded={moreOpen}
          onclick={openMore}
        >
          {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
        </UiV2Button>
      </div>
    </div>
  </header>

  <section class="feed-group__card">
    <h3 class="feed-group__card-title-row">
      <span class="feed-group__card-head">
        Подписчики
        <span class="feed-group__count">{formatCompactCount(subs)}</span>
      </span>
      <button
        type="button"
        class="feed-group__all"
        onclick={() => { directoryOpen = true; }}
      >
        Все
      </button>
    </h3>
    {#if subscribers.length > 0}
      <ul class="feed-group__people">
        {#each subscribers as person (person.id)}
          <li>
            <button
              type="button"
              class="feed-group__person"
              onclick={() => openSubscriber(person.id)}
            >
              <span class="feed-group__avatar-clip">
                <UserAvatar src={channelAvatarUrl(person.avatar)} label={person.login} />
              </span>
              <span class="feed-group__person-name">{person.login} <AppBadges userId={person.id} size="xs" /></span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="feed-group__text feed-group__text--muted">
        Список подписчиков пока недоступен.
      </p>
    {/if}
  </section>
</div>
{/if}

{#if mode !== 'aside'}
<UiV2PopupMenu
  open={moreOpen}
  x={moreX}
  y={moreY}
  placement="anchor"
  items={moreItems}
  onClose={() => { moreOpen = false; }}
  onSelect={onMoreSelect}
/>

{#if canManage}
  <ChannelSettingsModal
    open={settingsOpen}
    {channel}
    onClose={() => { settingsOpen = false; }}
    onUpdated={(patch) => onUpdated?.(channel.id, patch)}
  />
{/if}
{/if}

{#if mode !== 'hero'}
<FeedDirectoryModal
  open={directoryOpen}
  kind="subscribers"
  channelId={channel.id}
  totalCount={subs}
  onClose={() => { directoryOpen = false; }}
/>
{/if}
