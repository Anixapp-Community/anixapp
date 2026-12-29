<script lang="ts" module>
  export type FeedMedia = import('./types').FeedMedia;
  export type UiFeedPostChannel = import('./types').UiFeedPostChannel;
  export type UiFeedPostTextBlock = import('./types').UiFeedPostTextBlock;
  export type UiFeedPostBodyBlock = import('./types').UiFeedPostBodyBlock;
  export type UiFeedPostRepost = import('./types').UiFeedPostRepost;
  export type UiFeedPostLastComment = import('./types').UiFeedPostLastComment;
  export type UiFeedPostSignedAuthor = import('./types').UiFeedPostSignedAuthor;
  export type UiFeedPostData = import('./types').UiFeedPostData;
</script>

<script lang="ts">
  import { uiDuration } from '../../utils/ui-motion';
  import type { Snippet } from 'svelte';
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import UiFeedPostMediaView from './FeedMedia.svelte';
  import ArticleBlocks from './ArticleBlocks.svelte';
  import FeedPostEmbed from './FeedPostEmbed.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../uikit-v3/UiPopupMenu.svelte';
  import UiIconButton from '../uikit-v3/UiIconButton.svelte';
  import UiTooltip from '../uikit-v3/UiTooltip.svelte';
  import UserAvatar from '../UserAvatar.svelte';
  import UserBadge from '../UserBadge.svelte';
  import AppBadges from '../AppBadges.svelte';
  import {
    iconMoreHorizontal,
    iconMessageCircle,
    iconRepost,
    iconChevronDown,
    iconChevronUp,
    iconPlus,
    iconPin,
    iconVerifiedSeal,
  } from '../uikit-v3/icons';
  import {
    ARTICLE_VOTE_MINUS,
    ARTICLE_VOTE_PLUS,
    normalizeArticleVote,
    type ArticleVoteValue,
  } from '../../utils/feed-article';
  import type { ArticleFormatBlock } from '../../utils/article-block-format';
  import { formatCommentsCountShort } from '../../utils/feed-top-comment';
  import { openFeedMediaLightbox } from '../../utils/feed-media-lightbox';

  function ruRepostLabel(count: number): string {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    const abs = n % 100;
    const d = abs % 10;
    if (abs > 10 && abs < 20) return `${n} репостов`;
    if (d === 1) return `${n} репост`;
    if (d >= 2 && d <= 4) return `${n} репоста`;
    return `${n} репостов`;
  }

  type Props = {
    data: UiFeedPostData;
    showSubscribe?: boolean;
    voteBusy?: boolean;
    subscribeBusy?: boolean;
    onclick?: (data: UiFeedPostData) => void;
    onAuthor?: (data: UiFeedPostData, e: MouseEvent) => void;
    onChannel?: (channelId: number) => void;
    onVote?: (data: UiFeedPostData, nextVote: ArticleVoteValue) => void | Promise<void>;
    onSubscribe?: (channelId: number, nextSubscribed: boolean) => void | Promise<void>;
    onShare?: (data: UiFeedPostData) => void | Promise<void>;
    /** Содержимое подменю для пунктов с customSubmenu (оценили, репостнули). */
    menuSubmenu?: Snippet<[UiPopupMenuItem]>;
    onRepostClick?: (data: UiFeedPostData) => void;
    onRepostChannel?: (channelId: number) => void;
    onSignedAuthor?: (authorId: number, e: MouseEvent) => void;
    menuItems?: UiPopupMenuItem[];
    onMenuSelect?: (id: string) => void | Promise<void>;
    /** Подгрузить полный payload, если в ленте только превью. */
    onNeedMore?: () => void | Promise<void>;
    /** Раскрыты ли комментарии под постом. */
    commentsExpanded?: boolean;
    /** Аватар текущего пользователя для пустого превью. */
    selfAvatar?: string | null;
    /** Открыть комментарии под постом (`write` — сразу фокус в поле). */
    onOpenComments?: (mode?: 'view' | 'write') => void;
    /** Только просмотр: без голосов, репоста и комментариев. */
    staticPreview?: boolean;
    /** `card` — обычная карточка с большим медиа; `compact` — компактная строка. */
    density?: 'card' | 'compact';
    /** Полный режим чтения поста (текст выделяется, без обрезки и клика по карточке). */
    readingMode?: boolean;
    class?: string;
  };

  let {
    data,
    showSubscribe = false,
    voteBusy = false,
    subscribeBusy = false,
    onclick,
    onAuthor,
    onChannel,
    onVote,
    onSubscribe,
    onShare,
    menuSubmenu,
    onRepostClick,
    onRepostChannel,
    onSignedAuthor,
    menuItems = [],
    onMenuSelect,
    onNeedMore,
    commentsExpanded = false,
    selfAvatar = null,
    onOpenComments,
    staticPreview = false,
    density = 'card',
    readingMode = false,
    class: className = '',
  }: Props = $props();

  let menuOpen = $state(false);
  let menuX = $state(0);
  let menuY = $state(0);
  let menuPlacement = $state<'point' | 'anchor'>('anchor');
  let menuAnchorEl = $state<HTMLElement | null>(null);
  let moreBusy = $state(false);
  let fetchedMoreForId = $state<string | number | null>(null);

  const channel = $derived(data.channel);
  const displayName = $derived(channel.title?.trim() || 'Канал');
  const media = $derived(data.media ?? []);
  const votes = $derived(Number(data.voteCount ?? 0));
  const comments = $derived(Math.max(0, Number(data.commentCount ?? 0)));
  const shares = $derived(Math.max(0, Number(data.repostCount ?? 0)));
  const myVote = $derived(
    data.vote === ARTICLE_VOTE_PLUS || data.vote === ARTICLE_VOTE_MINUS
      ? data.vote
      : normalizeArticleVote(data.voted ? ARTICLE_VOTE_PLUS : 0),
  );
  const subscribed = $derived(!!channel.isSubscribed);
  const showFollowBadge = $derived(
    showSubscribe && !subscribed && !!channel.id && onSubscribe != null,
  );
  const hasMenu = $derived(menuItems.length > 0 && onMenuSelect != null);
  const headHasActions = $derived(hasMenu || showFollowBadge);
  const preview = $derived((data.preview ?? '').trim());
  const moreText = $derived((data.moreText ?? '').trim());
  const beforeBlocks = $derived(data.beforeBlocks ?? []);
  const afterBlocks = $derived(data.afterBlocks ?? []);
  const bodyBlocks = $derived(data.bodyBlocks ?? []);
  const hasBodyBlocks = $derived(bodyBlocks.length > 0);
  const hasStructuredBefore = $derived(beforeBlocks.length > 0);
  const hasStructuredAfter = $derived(afterBlocks.length > 0);
  const signedAuthor = $derived(data.signedAuthor ?? null);
  function blockPlainLength(block: UiFeedPostBodyBlock): number {
    if (block.kind === 'media' || block.kind === 'embed' || block.kind === 'delimiter') return 0;
    if (block.kind === 'list') {
      return block.itemsPlain.join(' ').trim().length;
    }
    return block.plain.trim().length;
  }

  const feedBodySlice = $derived.by(() => {
    if (readingMode || !hasBodyBlocks) {
      return { blocks: bodyBlocks, truncated: false, clampLastText: false };
    }
    const out: UiFeedPostBodyBlock[] = [];
    let textCount = 0;
    let mediaCount = 0;
    let charCount = 0;
    let truncated = false;
    let clampLastText = false;

    for (let i = 0; i < bodyBlocks.length; i += 1) {
      const b = bodyBlocks[i];
      if (b.kind === 'delimiter') {
        if (out.length > 0) {
          truncated = true;
          break;
        }
        continue;
      }
      if (b.kind === 'media' || b.kind === 'embed') {
        if (mediaCount >= 1) {
          truncated = true;
          break;
        }
        out.push(b);
        mediaCount += 1;
        continue;
      }
      // Текст после уже показанного медиа в ленте убираем в «Читать полностью»
      if (mediaCount >= 1 && textCount >= 1) {
        truncated = true;
        break;
      }
      const len = blockPlainLength(b);
      if (textCount >= 2 || (textCount >= 1 && charCount + len > 340)) {
        truncated = true;
        break;
      }
      out.push(b);
      textCount += 1;
      charCount += len;
      if (len > 380) {
        clampLastText = true;
        truncated = true;
        break;
      }
    }

    return { blocks: out, truncated, clampLastText };
  });

  const renderedBodyBlocks = $derived(feedBodySlice.blocks);
  const shownPreview = $derived(hasBodyBlocks || hasStructuredBefore ? '' : preview);
  const shownMoreText = $derived(hasBodyBlocks || hasStructuredAfter ? '' : moreText);
  const showExpandControl = $derived(
    !readingMode && (!!data.canExpand || feedBodySlice.truncated || (!hasBodyBlocks && (hasStructuredAfter || !!shownMoreText)) || moreBusy),
  );
  const lastComment = $derived(data.lastComment ?? null);

  const repost = $derived(data.repost ?? null);
  const hasRepost = $derived(!!repost || !!data.containsRepost);
  const repostChannel = $derived(repost?.channel ?? null);
  const repostChannelTitle = $derived(repostChannel?.title?.trim() || 'Канал');
  const repostAvatar = $derived(repostChannel?.avatar?.trim() || '');
  const repostMedia = $derived(repost?.media ?? []);
  const repostBefore = $derived(repost?.beforeBlocks ?? []);
  const repostAfter = $derived(repost?.afterBlocks ?? []);
  const repostBodyBlocks = $derived(repost?.bodyBlocks ?? []);
  const hasRepostBodyBlocks = $derived(repostBodyBlocks.length > 0);
  const renderedRepostBodyBlocks = $derived.by(() => {
    if (readingMode || !hasRepostBodyBlocks) return repostBodyBlocks;
    const out: UiFeedPostBodyBlock[] = [];
    let textCount = 0;
    let mediaCount = 0;
    let charCount = 0;
    for (const b of repostBodyBlocks) {
      if (b.kind === 'delimiter') {
        if (out.length > 0) break;
        continue;
      }
      if (b.kind === 'media' || b.kind === 'embed') {
        if (mediaCount >= 1) break;
        out.push(b);
        mediaCount += 1;
        continue;
      }
      if (mediaCount >= 1 && textCount >= 1) break;
      const len = blockPlainLength(b);
      if (textCount >= 2 || (textCount >= 1 && charCount + len > 260)) break;
      out.push(b);
      textCount += 1;
      charCount += len;
    }
    return out;
  });
  const hasRepostBlocks = $derived(
    hasRepostBodyBlocks || repostBefore.length > 0 || repostAfter.length > 0,
  );

  function openPost() {
    onclick?.(data);
  }

  function openAuthor(e: MouseEvent) {
    e.stopPropagation();
    if (onAuthor) {
      onAuthor(data, e);
      return;
    }
    if (channel.id) onChannel?.(channel.id);
  }

  function openRepost(e: MouseEvent) {
    e.stopPropagation();
    if (repost && !repost.missing) onRepostClick?.(data);
    else openPost();
  }

  function openRepostChannel(e: MouseEvent) {
    e.stopPropagation();
    // Нет обработчика канала (или канала нет) — ведём себя как клик по репосту.
    if (!repostChannel?.id || !onRepostChannel) {
      openRepost(e);
      return;
    }
    onRepostChannel(repostChannel.id);
  }

  async function setVote(e: MouseEvent, next: ArticleVoteValue) {
    e.stopPropagation();
    if (voteBusy || !onVote) {
      openPost();
      return;
    }
    const resolved = myVote === next ? 0 : next;
    await onVote(data, resolved);
  }

  async function toggleSubscribe(e: MouseEvent) {
    e.stopPropagation();
    if (!channel.id || subscribeBusy || !onSubscribe) return;
    await onSubscribe(channel.id, !subscribed);
  }

  async function sharePost(e: MouseEvent) {
    e.stopPropagation();
    if (onShare) {
      await onShare(data);
      return;
    }
    // Заглушка: создание репоста ещё не подключено.
  }

  async function togglePreview(e: MouseEvent) {
    e.stopPropagation();
    if (!readingMode && onclick) {
      openPost();
      return;
    }
    if (!onNeedMore || moreBusy) return;
    moreBusy = true;
    fetchedMoreForId = data.id;
    try {
      await onNeedMore();
    } finally {
      moreBusy = false;
    }
  }

  $effect(() => {
    const id = data.id;
    if (!readingMode || !data.canExpand || !onNeedMore) return;
    if (fetchedMoreForId === id) return;
    fetchedMoreForId = id;
    moreBusy = true;
    void Promise.resolve(onNeedMore()).finally(() => {
      moreBusy = false;
    });
  });

  function openComments(e: MouseEvent, mode: 'view' | 'write' = 'view') {
    e.stopPropagation();
    if (onOpenComments) {
      onOpenComments(mode);
      return;
    }
    openPost();
  }

  function openSignedAuthor(e: MouseEvent) {
    e.stopPropagation();
    if (signedAuthor?.id) onSignedAuthor?.(signedAuthor.id, e);
  }

  function openMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget as HTMLElement;
    menuAnchorEl = btn;
    const r = btn.getBoundingClientRect();
    menuX = r.left + r.width / 2;
    menuY = r.bottom + 4;
    menuPlacement = 'anchor';
    menuOpen = true;
  }

  function onContextMenu(e: MouseEvent) {
    if (!hasMenu) return;
    e.preventDefault();
    e.stopPropagation();
    menuAnchorEl = null;
    menuX = e.clientX;
    menuY = e.clientY;
    menuPlacement = 'point';
    menuOpen = true;
  }

  /** Закрыть меню снаружи (например, после перехода из подменю «Репостнули») */
  export function closeMenu() {
    menuOpen = false;
  }

  async function handleMenuSelect(id: string) {
    menuOpen = false;
    await onMenuSelect?.(id);
  }

  function onOpenKeydown(e: KeyboardEvent) {
    if (!onclick) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPost();
    }
  }

  function onCardClick(e: MouseEvent) {
    if (!onclick) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, a, [data-post-action], .ui-feed-post__repost')) return;
    openPost();
  }
  function onlyTextBlocks(blocks: readonly UiFeedPostBodyBlock[] | undefined): ArticleFormatBlock[] {
    if (!blocks?.length) return [];
    return blocks.filter((b): b is ArticleFormatBlock => {
      if (b.kind === 'media' || b.kind === 'embed' || b.kind === 'delimiter') return false;
      if (b.kind === 'list') return (b.itemsPlain?.some((x) => x.trim().length > 0)) ?? false;
      return Boolean(b.plain?.trim());
    });
  }

  const postCaption = $derived.by(() => {
    const headline = data.headline?.trim() || undefined;
    const blocks: ArticleFormatBlock[] = bodyBlocks.length > 0
      ? onlyTextBlocks(bodyBlocks)
      : [
          ...(hasStructuredBefore ? beforeBlocks : []),
          ...(hasStructuredAfter ? afterBlocks : []),
        ];
    const fallbackText = blocks.length === 0
      ? [shownPreview?.trim(), shownMoreText?.trim()].filter(Boolean).join('\n') || undefined
      : undefined;
    const tags = data.tags?.length ? data.tags : undefined;
    if (!headline && !blocks.length && !fallbackText && !tags?.length) return undefined;
    return {
      headline,
      blocks: blocks.length ? blocks : undefined,
      text: fallbackText,
      tags,
    };
  });

  const repostCaption = $derived.by(() => {
    if (!repost || repost.missing) return undefined;
    const blocks: ArticleFormatBlock[] = hasRepostBodyBlocks
      ? onlyTextBlocks(repostBodyBlocks)
      : hasRepostBlocks
        ? [...repostBefore, ...repostAfter]
        : [];
    const fallbackText = blocks.length === 0 ? repost.preview?.trim() || undefined : undefined;
    if (!blocks.length && !fallbackText) return undefined;
    return {
      blocks: blocks.length ? blocks : undefined,
      text: fallbackText,
    };
  });
  const isCompact = $derived(density === 'compact' && !staticPreview);

  const compactMediaInfo = $derived.by(() => {
    const items: FeedMedia[] = [];
    for (const m of media) {
      if (m?.url) items.push(m);
    }
    if (items.length === 0) {
      for (const b of bodyBlocks) {
        if (b.kind === 'media') {
          for (const m of b.items) {
            if (m?.url) items.push(m);
          }
        }
      }
    }
    if (items.length === 0) {
      for (const m of repostMedia) {
        if (m?.url) items.push(m);
      }
    }
    if (items.length === 0) {
      for (const b of repostBodyBlocks) {
        if (b.kind === 'media') {
          for (const m of b.items) {
            if (m?.url) items.push(m);
          }
        }
      }
    }
    if (items.length > 0) {
      const first = items[0];
      return {
        url: first.kind === 'video' ? '' : first.url,
        count: items.length,
        badge: first.kind === 'gif' ? 'GIF' : first.kind === 'video' ? 'VIDEO' : '',
        items,
      };
    }
    for (const b of bodyBlocks) {
      if (b.kind === 'embed' && b.image) {
        const embedItem: FeedMedia = { url: b.image, kind: 'image' };
        return { url: b.image, count: 1, badge: '', items: [embedItem] };
      }
    }
    return { url: '', count: 0, badge: '', items: [] as FeedMedia[] };
  });

  function openCompactMedia(e: MouseEvent) {
    if (compactMediaInfo.items.length === 0) return;
    e.stopPropagation();
    e.preventDefault();
    openFeedMediaLightbox(
      compactMediaInfo.items,
      0,
      e.currentTarget as HTMLElement,
      postCaption,
    );
  }

  const compactSummary = $derived.by(() => {
    const h = data.headline?.trim();
    if (h) return h;
    const textBlocks = bodyBlocks.length > 0
      ? onlyTextBlocks(bodyBlocks)
      : [...beforeBlocks, ...afterBlocks];
    for (const b of textBlocks) {
      if (b.kind === 'delimiter') continue;
      const s = b.kind === 'list'
        ? (b.itemsPlain?.find((x) => x.trim()) ?? '').trim()
        : (b.plain ?? '').trim();
      if (s) return s;
    }
    if (preview) return preview;
    if (moreText) return moreText;
    if (repost?.headline?.trim()) return repost.headline.trim();
    if (repost?.preview?.trim()) return repost.preview.trim();
    if (compactMediaInfo.count > 0) return 'Медиа-запись';
    if (hasRepost) return `Репост · ${repostChannelTitle}`;
    return 'Запись';
  });

  const compactTags = $derived((data.tags ?? []).slice(0, 3));
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex a11y_no_noninteractive_element_interactions -->
<article data-ukv3="FeedPost"
  class="ui-feed-post {className}"
  class:ui-feed-post--openable={!!onclick && !staticPreview && !readingMode}
  class:ui-feed-post--static={staticPreview}
  class:ui-feed-post--compact={isCompact}
  class:ui-feed-post--reading={readingMode}
  class:ui-feed-post--menu-open={menuOpen}
  oncontextmenu={onContextMenu}
  onclick={readingMode ? undefined : onCardClick}
  onkeydown={readingMode ? undefined : onOpenKeydown}
  tabindex={onclick && !readingMode ? 0 : undefined}
  role={onclick && !readingMode ? 'link' : undefined}
>
  {#if isCompact}
    <div class="ui-feed-post__compact">
      {#if compactMediaInfo.items.length > 0}
        <button
          type="button"
          class="ui-feed-post__compact-thumb ui-feed-post__compact-thumb--interactive"
          class:ui-feed-post__compact-thumb--empty={!compactMediaInfo.url}
          data-post-action
          aria-label={compactMediaInfo.count > 1 ? `Открыть медиа (${compactMediaInfo.count})` : 'Открыть медиа'}
          onclick={openCompactMedia}
        >
          {#if compactMediaInfo.url}
            <img
              src={compactMediaInfo.url}
              alt=""
              loading="lazy"
              decoding="async"
            />
            {#if compactMediaInfo.badge}
              <span class="ui-feed-post__compact-thumb-badge">{compactMediaInfo.badge}</span>
            {:else if compactMediaInfo.count > 1}
              <span class="ui-feed-post__compact-thumb-badge">+{compactMediaInfo.count - 1}</span>
            {/if}
          {:else}
            <span class="ui-feed-post__compact-thumb-icon">
              {@html hasRepost ? iconRepost(18) : iconMessageCircle(18)}
            </span>
            {#if compactMediaInfo.badge}
              <span class="ui-feed-post__compact-thumb-badge">{compactMediaInfo.badge}</span>
            {/if}
          {/if}
        </button>
      {:else}
        <div
          class="ui-feed-post__compact-thumb ui-feed-post__compact-thumb--empty"
          aria-hidden="true"
        >
          <span class="ui-feed-post__compact-thumb-icon">
            {@html hasRepost ? iconRepost(18) : iconMessageCircle(18)}
          </span>
        </div>
      {/if}

      <div class="ui-feed-post__compact-main">
        <div class="ui-feed-post__compact-meta">
          <button
            type="button"
            class="ui-feed-post__compact-author"
            onclick={openAuthor}
          >
            <span
              class="ui-feed-post__compact-avatar"
              class:ui-feed-post__compact-avatar--channel={!channel.isBlog}
              aria-hidden="true"
            >
              <UserAvatar
                src={channel.avatar}
                label={displayName}
                shape={channel.isBlog ? 'circle' : 'channel'}
              />
            </span>
            <span class="ui-feed-post__compact-name">{displayName}</span>
            {#if channel.isVerified}
              <span class="ui-feed-post__verified ui-feed-post__verified--xs" title="Подтверждённый канал" aria-hidden="true">{@html iconVerifiedSeal(14)}</span>
            {/if}
          </button>
          {#if data.timeStr}
            <span class="ui-feed-post__meta-sep" aria-hidden="true">·</span>
            <time class="ui-feed-post__time">{data.timeStr}</time>
          {/if}
          {#if data.isPinned}
            <span class="ui-feed-post__meta-sep" aria-hidden="true">·</span>
            <span class="ui-feed-post__pinned" title="Закреплено">
              <span class="ui-feed-post__pinned-icon" aria-hidden="true">{@html iconPin(11)}</span>
            </span>
          {/if}
          {#if showFollowBadge}
            <button
              type="button"
              class="ui-feed-post__compact-follow"
              title="Подписаться"
              aria-label="Подписаться"
              disabled={subscribeBusy}
              onclick={toggleSubscribe}
            >
              {@html iconPlus(13)}
            </button>
          {/if}
        </div>

        <h3 class="ui-feed-post__compact-title">{compactSummary}</h3>

        {#if compactTags.length > 0}
          <div class="ui-feed-post__compact-tags">
            {#each compactTags as tag (tag)}
              <span class="ui-feed-post__compact-tag">#{tag}</span>
            {/each}
          </div>
        {/if}

        <div class="ui-feed-post__compact-actions" data-post-action>
          <div class="ui-feed-post__compact-vote">
            <button
              type="button"
              class="ui-comment__vote-btn"
              class:ui-comment__vote-btn--down={myVote === ARTICLE_VOTE_MINUS}
              aria-pressed={myVote === ARTICLE_VOTE_MINUS}
              aria-label="Минус"
              disabled={voteBusy}
              onclick={(e) => setVote(e, ARTICLE_VOTE_MINUS)}
            >
              {@html iconChevronDown(15)}
            </button>
            <span class="ui-comment__vote-count ui-comment__vote-count--{votes > 0 ? 'positive' : votes < 0 ? 'negative' : 'neutral'}">
              {String(votes).replace('-', '–')}
            </span>
            <button
              type="button"
              class="ui-comment__vote-btn"
              class:ui-comment__vote-btn--up={myVote === ARTICLE_VOTE_PLUS}
              aria-pressed={myVote === ARTICLE_VOTE_PLUS}
              aria-label="Плюс"
              disabled={voteBusy}
              onclick={(e) => setVote(e, ARTICLE_VOTE_PLUS)}
            >
              {@html iconChevronUp(15)}
            </button>
          </div>

          <button
            type="button"
            class="ui-feed-post__compact-act"
            aria-expanded={commentsExpanded}
            onclick={(e) => openComments(e, comments > 0 ? 'view' : 'write')}
          >
            {@html iconMessageCircle(13)}
            <span>{comments > 0 ? formatCommentsCountShort(comments) : '0'}</span>
          </button>

          <button
            type="button"
            class="ui-feed-post__compact-act"
            aria-label={ruRepostLabel(shares)}
            onclick={sharePost}
          >
            {@html iconRepost(13)}
            {#if shares > 0}<span>{shares}</span>{/if}
          </button>

          {#if hasMenu}
            <button
              type="button"
              class="ui-feed-post__compact-act ui-feed-post__compact-act--more"
              aria-label="Ещё"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onclick={openMenu}
            >
              {@html iconMoreHorizontal(14)}
            </button>
          {/if}
        </div>
      </div>
    </div>
  {:else}
  <header
    class="ui-feed-post__head"
    class:ui-feed-post__head--with-menu={hasMenu}
  >
    <div class="ui-feed-post__avatar-wrap">
      <button
        type="button"
        class="ui-feed-post__avatar"
        class:ui-feed-post__avatar--channel={!channel.isBlog}
        aria-label={displayName}
        onclick={openAuthor}
      >
        <UserAvatar
          src={channel.avatar}
          label={displayName}
          shape={channel.isBlog ? 'circle' : 'channel'}
        />
      </button>
      {#if showFollowBadge}
        <UiTooltip
          text="подписаться"
          tone="danger"
          placement="bottom"
          showDelay={80}
          class="ui-feed-post__follow-tip"
        >
          <button
            type="button"
            class="ui-feed-post__follow"
            aria-label="Подписаться"
            disabled={subscribeBusy}
            onclick={toggleSubscribe}
          >
            {@html iconPlus(12)}
          </button>
        </UiTooltip>
      {/if}
    </div>

    <div class="ui-feed-post__head-start">
      <button type="button" class="ui-feed-post__author" onclick={openAuthor}>
        <span class="ui-feed-post__author-name">{displayName}</span>
        <UserBadge
          url={channel.badgeUrl}
          name={channel.badgeName}
          size="sm"
          class="ui-feed-post__badge"
        />
        {#if channel.profileId}
          <AppBadges userId={channel.profileId} size="sm" class="ui-feed-post__badge" />
        {/if}
        {#if channel.isVerified}
          <span class="ui-feed-post__verified" title="Подтверждённый канал" aria-hidden="true">{@html iconVerifiedSeal(16)}</span>
        {/if}
      </button>
      {#if data.isPinned || data.timeStr}
        <div class="ui-feed-post__meta">
          {#if data.isPinned}
            <span class="ui-feed-post__pinned" title="Закреплено">
              <span class="ui-feed-post__pinned-icon" aria-hidden="true">{@html iconPin(12)}</span>
              <span>Закреплено</span>
            </span>
          {/if}
          {#if data.isPinned && data.timeStr}
            <span class="ui-feed-post__meta-sep" aria-hidden="true">·</span>
          {/if}
          {#if data.timeStr}
            <time class="ui-feed-post__time">{data.timeStr}</time>
          {/if}
        </div>
      {/if}
    </div>

    {#if headHasActions}
      <div class="ui-feed-post__head-actions" data-post-action>
        {#if showFollowBadge}
          <button
            type="button"
            class="ui-feed-post__head-follow"
            disabled={subscribeBusy}
            onclick={toggleSubscribe}
          >
            Подписаться
          </button>
        {/if}
        {#if hasMenu}
          <span class="ui-feed-post__more-slot">
            <UiIconButton
              size="sm"
              label="Ещё"
              class="ui-feed-post__more"
              ariaHaspopup="menu"
              ariaExpanded={menuOpen}
              onclick={openMenu}
            >
              {@html iconMoreHorizontal(16)}
            </UiIconButton>
          </span>
        {/if}
      </div>
    {/if}
  </header>

  <div class="ui-feed-post__body">
    {#if hasBodyBlocks}
      {#if data.headline}
        <div class="ui-feed-post__text-copy">
          <p class="ui-feed-post__headline">{data.headline}</p>
        </div>
      {/if}
      {#each renderedBodyBlocks as block, i (i)}
        {#if block.kind === 'media'}
          <UiFeedPostMediaView items={block.items} caption={postCaption} />
        {:else if block.kind === 'embed'}
          <div class="ui-feed-post__embed-wrap">
            <FeedPostEmbed
              title={block.title}
              description={block.description}
              image={block.image}
              url={block.url}
              siteName={block.siteName}
            />
          </div>
        {:else}
          <div
            class="ui-feed-post__text-copy"
            class:ui-feed-post__text-copy--clamped={feedBodySlice.clampLastText && i === renderedBodyBlocks.length - 1}
          >
            <ArticleBlocks blocks={[block]} />
          </div>
        {/if}
      {/each}
      {#if showExpandControl}
        <div class="ui-feed-post__text-copy">
          <button
            type="button"
            class="ui-feed-post__more-link"
            disabled={moreBusy}
            onclick={togglePreview}
          >
            {moreBusy ? 'Загрузка…' : 'Читать полностью'}
          </button>
        </div>
      {/if}
    {:else}
      {#if data.headline || hasStructuredBefore || shownPreview || showExpandControl}
        <div class="ui-feed-post__text-copy">
          {#if data.headline}
            <p class="ui-feed-post__headline">{data.headline}</p>
          {/if}
          {#if hasStructuredBefore}
            <ArticleBlocks blocks={beforeBlocks} />
          {:else if shownPreview}
            <p class="ui-feed-post__text">{shownPreview}</p>
          {/if}
          {#if showExpandControl}
            <button
              type="button"
              class="ui-feed-post__more-link"
              disabled={moreBusy}
              onclick={togglePreview}
            >
              {moreBusy ? 'Загрузка…' : 'Читать полностью'}
            </button>
          {/if}
        </div>
      {/if}

      {#if media.length > 0}
        <UiFeedPostMediaView items={media} caption={postCaption} />
      {/if}

      {#if readingMode}
        {#if hasStructuredAfter}
          <div class="ui-feed-post__text-copy">
            <ArticleBlocks blocks={afterBlocks} />
          </div>
        {:else if shownMoreText}
          <div class="ui-feed-post__text-copy">
            <p class="ui-feed-post__text">{shownMoreText}</p>
          </div>
        {/if}
      {/if}
    {/if}

    {#if signedAuthor?.login}
      <div class="ui-feed-post__signed" data-post-action>
        <span class="ui-feed-post__signed-label">Автор:</span>
        <button
          type="button"
          class="ui-feed-post__signed-name"
          onclick={openSignedAuthor}
        >{signedAuthor.login}</button>
      </div>
    {/if}

    {#if hasRepost}
      <div class="ui-feed-post__repost">
        {#if repost && !repost.missing}
          <div class="ui-feed-post__repost-meta">
            <button
              type="button"
              class="ui-feed-post__repost-channel"
              onclick={openRepostChannel}
            >
              <span
                class="ui-feed-post__repost-avatar"
                class:ui-feed-post__repost-avatar--channel={!repostChannel?.isBlog}
                class:ui-feed-post__repost-avatar--empty={!repostAvatar}
                style={repostAvatar ? `background-image:url('${repostAvatar}')` : undefined}
                aria-hidden="true"
              ></span>
              <span class="ui-feed-post__repost-title">{repostChannelTitle}</span>
              {#if repostChannel?.isVerified}
                <span class="ui-feed-post__verified ui-feed-post__verified--xs" aria-hidden="true">{@html iconVerifiedSeal(14)}</span>
              {/if}
            </button>
            {#if repost.timeStr}
              <span class="ui-feed-post__repost-dot" aria-hidden="true">·</span>
              <span class="ui-feed-post__repost-time">{repost.timeStr}</span>
            {/if}
            <button
              type="button"
              class="ui-feed-post__repost-open"
              title="Открыть репост"
              aria-label="Открыть репост"
              onclick={openRepost}
            >
              <span class="ui-feed-post__repost-pill" aria-hidden="true">
                {@html iconRepost(12)}
                <span>Репост</span>
              </span>
            </button>
          </div>
          <div class="ui-feed-post__repost-body">
            {#if hasRepostBodyBlocks}
              {#each renderedRepostBodyBlocks as block, i (i)}
                {#if block.kind === 'media'}
                  <UiFeedPostMediaView items={block.items} caption={repostCaption} />
                {:else if block.kind === 'embed'}
                  <FeedPostEmbed
                    title={block.title}
                    description={block.description}
                    image={block.image}
                    url={block.url}
                    siteName={block.siteName}
                  />
                {:else}
                  <button type="button" class="ui-feed-post__repost-copy" onclick={openRepost}>
                    <ArticleBlocks blocks={[block]} />
                  </button>
                {/if}
              {/each}
            {:else if hasRepostBlocks}
              {#if repostBefore.length > 0}
                <button type="button" class="ui-feed-post__repost-copy" onclick={openRepost}>
                  <ArticleBlocks blocks={repostBefore} />
                </button>
              {/if}
              {#if repostMedia.length > 0}
                <UiFeedPostMediaView items={repostMedia} caption={repostCaption} />
              {/if}
              {#if repostAfter.length > 0}
                <button type="button" class="ui-feed-post__repost-copy" onclick={openRepost}>
                  <ArticleBlocks blocks={repostAfter} />
                </button>
              {/if}
            {:else if repost?.preview}
              <button type="button" class="ui-feed-post__repost-copy" onclick={openRepost}>
                <p class="ui-feed-post__text">{repost.preview}</p>
              </button>
              {#if repostMedia.length > 0}
                <UiFeedPostMediaView items={repostMedia} caption={repostCaption} />
              {/if}
            {:else if repostMedia.length > 0}
              <UiFeedPostMediaView items={repostMedia} caption={repostCaption} />
            {/if}
          </div>
        {:else}
          <p class="ui-feed-post__repost-missing">Репост недоступен</p>
        {/if}
      </div>
    {/if}
  </div>

  {#if !staticPreview}
  <footer class="ui-feed-post__foot" data-post-action>
    <!-- Голоса — как у комментариев: стрелки «вниз · счёт · вверх» -->
    <div class="ui-comment__vote ui-feed-post__arrows">
      <button
        type="button"
        class="ui-comment__vote-btn"
        class:ui-comment__vote-btn--down={myVote === ARTICLE_VOTE_MINUS}
        aria-pressed={myVote === ARTICLE_VOTE_MINUS}
        aria-label="Минус"
        disabled={voteBusy}
        onclick={(e) => setVote(e, ARTICLE_VOTE_MINUS)}
      >
        {@html iconChevronDown(17)}
      </button>
      <span class="ui-comment__vote-count ui-comment__vote-count--{votes > 0 ? 'positive' : votes < 0 ? 'negative' : 'neutral'}">
        {String(votes).replace('-', '–')}
      </span>
      <button
        type="button"
        class="ui-comment__vote-btn"
        class:ui-comment__vote-btn--up={myVote === ARTICLE_VOTE_PLUS}
        aria-pressed={myVote === ARTICLE_VOTE_PLUS}
        aria-label="Плюс"
        disabled={voteBusy}
        onclick={(e) => setVote(e, ARTICLE_VOTE_PLUS)}
      >
        {@html iconChevronUp(17)}
      </button>
    </div>

    <button
      type="button"
      class="ui-feed-post__foot-comments"
      aria-expanded={commentsExpanded}
      aria-label={comments > 0 ? `Комментарии: ${comments}` : 'Написать комментарий'}
      title={comments > 0 ? `Комментарии (${comments})` : 'Написать комментарий'}
      onclick={(e) => openComments(e, comments > 0 ? 'view' : 'write')}
    >
      {@html iconMessageCircle(15)}
      {#if comments > 0}
        <span>{formatCommentsCountShort(comments)}</span>
      {/if}
    </button>

    <button
      type="button"
      class="ui-feed-post__repost-count"
      title={ruRepostLabel(shares)}
      aria-label={ruRepostLabel(shares)}
      onclick={sharePost}
    >
      {@html iconRepost(15)}
      {#if shares > 0}
        <span class="ui-feed-post__repost-num">{shares}</span>
      {/if}
      <span class="ui-feed-post__repost-word">{ruRepostLabel(shares)}</span>
    </button>
  </footer>

  {#if !commentsExpanded}
    <button
      type="button"
      class="ui-feed-post__comments-teaser"
      class:ui-feed-post__comments-teaser--has-preview={!!(lastComment && comments > 0)}
      class:ui-feed-post__comments-teaser--empty={!(lastComment && comments > 0)}
      data-post-action
      aria-expanded="false"
      transition:slide={{ duration: uiDuration(180), easing: cubicOut }}
      onclick={(e) => openComments(e, lastComment && comments > 0 ? 'view' : 'write')}
    >
      <span class="ui-feed-post__comments-teaser-head">
        <span class="ui-feed-post__comments-teaser-title">Комментарии</span>
        {#if comments > 0}
          <span class="ui-feed-post__comments-teaser-count">{formatCommentsCountShort(comments)}</span>
        {/if}
      </span>
      {#if lastComment && comments > 0}
        <span class="ui-feed-post__comments-teaser-preview">
          <span class="ui-feed-post__comments-teaser-avatar" aria-hidden="true">
            <UserAvatar src={lastComment.avatar} label={lastComment.author} />
          </span>
          {#if lastComment.author}
            <span class="ui-feed-post__comments-teaser-author">{lastComment.author}</span>
          {/if}
          <span class="ui-feed-post__comments-teaser-text" class:is-spoiler={lastComment.isSpoiler}>
            {lastComment.text}
          </span>
        </span>
      {:else if comments > 0}
        <span class="ui-feed-post__comments-teaser-preview ui-feed-post__comments-teaser-preview--write">
          <span class="ui-feed-post__comments-teaser-placeholder">Открыть комментарии</span>
        </span>
      {:else}
        <span class="ui-feed-post__comments-teaser-preview ui-feed-post__comments-teaser-preview--write">
          <span class="ui-feed-post__comments-teaser-avatar" aria-hidden="true">
            <UserAvatar src={selfAvatar} label="Вы" />
          </span>
          <span class="ui-feed-post__comments-teaser-placeholder">Написать комментарий</span>
        </span>
      {/if}
    </button>
  {/if}
  {/if}
  {/if}
</article>

<UiPopupMenu
  open={menuOpen}
  x={menuX}
  y={menuY}
  placement={menuPlacement}
  items={menuItems}
  anchor={menuAnchorEl}
  onClose={() => {
    menuOpen = false;
  }}
  onSelect={handleMenuSelect}
  submenuContent={menuSubmenu}
/>
