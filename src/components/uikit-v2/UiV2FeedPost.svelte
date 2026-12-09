<script lang="ts">
  import type { Snippet } from 'svelte';
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import UiV2FeedPostMediaView from './UiV2FeedPostMedia.svelte';
  import UiV2ArticleBlocks from './UiV2ArticleBlocks.svelte';
  import UiV2FeedPostEmbed from './UiV2FeedPostEmbed.svelte';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from './UiV2PopupMenu.svelte';
  import UiV2RoundButton from './UiV2RoundButton.svelte';
  import UiV2Tooltip from './UiV2Tooltip.svelte';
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
  } from '../icons';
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

  export type UiV2FeedPostMedia = {
    url: string;
    kind: 'image' | 'video' | 'gif';
  };

  export type UiV2FeedPostChannel = {
    id?: number;
    title: string;
    avatar?: string | null;
    badgeUrl?: string | null;
    badgeName?: string | null;
    /** Blog owner's Anixart profile (Anixapp badges); null for channels. */
    profileId?: number | null;
    isVerified?: boolean;
    isSubscribed?: boolean;
    isBlog?: boolean;
  };

  export type UiV2FeedPostTextBlock = ArticleFormatBlock;

  export type UiV2FeedPostBodyBlock =
    | UiV2FeedPostTextBlock
    | { kind: 'media'; items: UiV2FeedPostMedia[] }
    | {
        kind: 'embed';
        title?: string;
        description?: string;
        image?: string;
        url?: string;
        siteName?: string;
      };

  export type UiV2FeedPostRepost = {
    channel: UiV2FeedPostChannel;
    timeStr?: string;
    headline?: string;
    preview?: string;
    beforeBlocks?: UiV2FeedPostTextBlock[];
    afterBlocks?: UiV2FeedPostTextBlock[];
    /** Текст и медиа репоста в исходном порядке. */
    bodyBlocks?: UiV2FeedPostBodyBlock[];
    media?: UiV2FeedPostMedia[];
    missing?: boolean;
  };

  export type UiV2FeedPostLastComment = {
    author: string;
    avatar?: string | null;
    text: string;
    timeStr?: string;
    isSpoiler?: boolean;
    voteCount?: number;
  };

  export type UiV2FeedPostSignedAuthor = {
    id: number;
    login: string;
    avatar?: string | null;
  };

  export type UiV2FeedPostData = {
    id: number | string;
    channel: UiV2FeedPostChannel;
    timeStr?: string;
    headline?: string;
    preview?: string;
    /** Текст после медиа (fallback без structured blocks). */
    moreText?: string;
    /** Структурированные блоки до медиа (цитаты, списки, абзацы). */
    beforeBlocks?: UiV2FeedPostTextBlock[];
    /** Структурированные блоки после медиа. */
    afterBlocks?: UiV2FeedPostTextBlock[];
    /** Текст и медиа поста в исходном порядке блоков. */
    bodyBlocks?: UiV2FeedPostBodyBlock[];
    /** Есть скрытый хвост (в т.ч. когда API не прислал остальные блоки). */
    canExpand?: boolean;
    media?: UiV2FeedPostMedia[];
    tags?: string[];
    voteCount?: number;
    commentCount?: number;
    repostCount?: number;
    vote?: ArticleVoteValue;
    voted?: boolean;
    lastComment?: UiV2FeedPostLastComment | null;
    repost?: UiV2FeedPostRepost | null;
    containsRepost?: boolean;
    /** Подпись автора при is_signed. */
    signedAuthor?: UiV2FeedPostSignedAuthor | null;
    /** Закреплённый пост канала/блога. */
    isPinned?: boolean;
  };

  type Props = {
    data: UiV2FeedPostData;
    showSubscribe?: boolean;
    voteBusy?: boolean;
    subscribeBusy?: boolean;
    onclick?: (data: UiV2FeedPostData) => void;
    onAuthor?: (data: UiV2FeedPostData, e: MouseEvent) => void;
    onChannel?: (channelId: number) => void;
    onVote?: (data: UiV2FeedPostData, nextVote: ArticleVoteValue) => void | Promise<void>;
    onSubscribe?: (channelId: number, nextSubscribed: boolean) => void | Promise<void>;
    onShare?: (data: UiV2FeedPostData) => void | Promise<void>;
    /** Содержимое подменю для пунктов с customSubmenu (оценили, репостнули). */
    menuSubmenu?: Snippet<[UiV2PopupMenuItem]>;
    onRepostClick?: (data: UiV2FeedPostData) => void;
    onRepostChannel?: (channelId: number) => void;
    onSignedAuthor?: (authorId: number, e: MouseEvent) => void;
    menuItems?: UiV2PopupMenuItem[];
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
  function blockPlainLength(block: UiV2FeedPostBodyBlock): number {
    if (block.kind === 'media' || block.kind === 'embed' || block.kind === 'delimiter') return 0;
    if (block.kind === 'list') {
      return block.items.join(' ').replace(/<[^>]+>/g, '').trim().length;
    }
    return String(block.text ?? '').replace(/<[^>]+>/g, '').trim().length;
  }

  const feedBodySlice = $derived.by(() => {
    if (readingMode || !hasBodyBlocks) {
      return { blocks: bodyBlocks, truncated: false, clampLastText: false };
    }
    const out: UiV2FeedPostBodyBlock[] = [];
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
        if (i + 1 < bodyBlocks.length) truncated = true;
        else truncated = true;
        break;
      }
    }

    return { blocks: out, truncated, clampLastText };
  });

  const renderedBodyBlocks = $derived(feedBodySlice.blocks);
  const showExpandControl = $derived(
    !readingMode && (!!data.canExpand || feedBodySlice.truncated || (!hasBodyBlocks && (hasStructuredAfter || !!shownMoreText)) || moreBusy),
  );
  const shownPreview = $derived(hasBodyBlocks || hasStructuredBefore ? '' : preview);
  const shownMoreText = $derived(hasBodyBlocks || hasStructuredAfter ? '' : moreText);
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
    const out: UiV2FeedPostBodyBlock[] = [];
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
    if (target.closest('button, a, [data-post-action], .uiv2-feed-post__repost')) return;
    openPost();
  }
  function onlyTextBlocks(blocks: readonly UiV2FeedPostBodyBlock[] | undefined): ArticleFormatBlock[] {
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
    const items: UiV2FeedPostMedia[] = [];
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
        const embedItem: UiV2FeedPostMedia = { url: b.image, kind: 'image' };
        return { url: b.image, count: 1, badge: '', items: [embedItem] };
      }
    }
    return { url: '', count: 0, badge: '', items: [] as UiV2FeedPostMedia[] };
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
<article
  class="uiv2-feed-post {className}"
  class:uiv2-feed-post--openable={!!onclick && !staticPreview && !readingMode}
  class:uiv2-feed-post--static={staticPreview}
  class:uiv2-feed-post--compact={isCompact}
  class:uiv2-feed-post--reading={readingMode}
  class:uiv2-feed-post--menu-open={menuOpen}
  oncontextmenu={onContextMenu}
  onclick={readingMode ? undefined : onCardClick}
  onkeydown={readingMode ? undefined : onOpenKeydown}
  tabindex={onclick && !readingMode ? 0 : undefined}
  role={onclick && !readingMode ? 'link' : undefined}
>
  {#if isCompact}
    <div class="uiv2-feed-post__compact">
      {#if compactMediaInfo.items.length > 0}
        <button
          type="button"
          class="uiv2-feed-post__compact-thumb uiv2-feed-post__compact-thumb--interactive"
          class:uiv2-feed-post__compact-thumb--empty={!compactMediaInfo.url}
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
              <span class="uiv2-feed-post__compact-thumb-badge">{compactMediaInfo.badge}</span>
            {:else if compactMediaInfo.count > 1}
              <span class="uiv2-feed-post__compact-thumb-badge">+{compactMediaInfo.count - 1}</span>
            {/if}
          {:else}
            <span class="uiv2-feed-post__compact-thumb-icon">
              {@html hasRepost ? iconRepost(18) : iconMessageCircle(18)}
            </span>
            {#if compactMediaInfo.badge}
              <span class="uiv2-feed-post__compact-thumb-badge">{compactMediaInfo.badge}</span>
            {/if}
          {/if}
        </button>
      {:else}
        <div
          class="uiv2-feed-post__compact-thumb uiv2-feed-post__compact-thumb--empty"
          aria-hidden="true"
        >
          <span class="uiv2-feed-post__compact-thumb-icon">
            {@html hasRepost ? iconRepost(18) : iconMessageCircle(18)}
          </span>
        </div>
      {/if}

      <div class="uiv2-feed-post__compact-main">
        <div class="uiv2-feed-post__compact-meta">
          <button
            type="button"
            class="uiv2-feed-post__compact-author"
            onclick={openAuthor}
          >
            <span
              class="uiv2-feed-post__compact-avatar"
              class:uiv2-feed-post__compact-avatar--channel={!channel.isBlog}
              aria-hidden="true"
            >
              <UserAvatar
                src={channel.avatar}
                label={displayName}
                shape={channel.isBlog ? 'circle' : 'channel'}
              />
            </span>
            <span class="uiv2-feed-post__compact-name">{displayName}</span>
            {#if channel.isVerified}
              <span class="uiv2-feed-post__verified uiv2-feed-post__verified--xs" title="Подтверждённый канал" aria-hidden="true">{@html iconVerifiedSeal(14)}</span>
            {/if}
          </button>
          {#if data.timeStr}
            <span class="uiv2-feed-post__meta-sep" aria-hidden="true">·</span>
            <time class="uiv2-feed-post__time">{data.timeStr}</time>
          {/if}
          {#if data.isPinned}
            <span class="uiv2-feed-post__meta-sep" aria-hidden="true">·</span>
            <span class="uiv2-feed-post__pinned" title="Закреплено">
              <span class="uiv2-feed-post__pinned-icon" aria-hidden="true">{@html iconPin(11)}</span>
            </span>
          {/if}
          {#if showFollowBadge}
            <button
              type="button"
              class="uiv2-feed-post__compact-follow"
              title="Подписаться"
              aria-label="Подписаться"
              disabled={subscribeBusy}
              onclick={toggleSubscribe}
            >
              {@html iconPlus(13)}
            </button>
          {/if}
        </div>

        <h3 class="uiv2-feed-post__compact-title">{compactSummary}</h3>

        {#if compactTags.length > 0}
          <div class="uiv2-feed-post__compact-tags">
            {#each compactTags as tag (tag)}
              <span class="uiv2-feed-post__compact-tag">#{tag}</span>
            {/each}
          </div>
        {/if}

        <div class="uiv2-feed-post__compact-actions" data-post-action>
          <div class="uiv2-feed-post__compact-vote">
            <button
              type="button"
              class="uiv2-comment__vote-btn"
              class:uiv2-comment__vote-btn--down={myVote === ARTICLE_VOTE_MINUS}
              aria-pressed={myVote === ARTICLE_VOTE_MINUS}
              aria-label="Минус"
              disabled={voteBusy}
              onclick={(e) => setVote(e, ARTICLE_VOTE_MINUS)}
            >
              {@html iconChevronDown(15)}
            </button>
            <span class="uiv2-comment__vote-count uiv2-comment__vote-count--{votes > 0 ? 'positive' : votes < 0 ? 'negative' : 'neutral'}">
              {String(votes).replace('-', '–')}
            </span>
            <button
              type="button"
              class="uiv2-comment__vote-btn"
              class:uiv2-comment__vote-btn--up={myVote === ARTICLE_VOTE_PLUS}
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
            class="uiv2-feed-post__compact-act"
            aria-expanded={commentsExpanded}
            onclick={(e) => openComments(e, comments > 0 ? 'view' : 'write')}
          >
            {@html iconMessageCircle(13)}
            <span>{comments > 0 ? formatCommentsCountShort(comments) : '0'}</span>
          </button>

          <button
            type="button"
            class="uiv2-feed-post__compact-act"
            aria-label={ruRepostLabel(shares)}
            onclick={sharePost}
          >
            {@html iconRepost(13)}
            {#if shares > 0}<span>{shares}</span>{/if}
          </button>

          {#if hasMenu}
            <button
              type="button"
              class="uiv2-feed-post__compact-act uiv2-feed-post__compact-act--more"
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
    class="uiv2-feed-post__head"
    class:uiv2-feed-post__head--with-menu={hasMenu}
  >
    <div class="uiv2-feed-post__avatar-wrap">
      <button
        type="button"
        class="uiv2-feed-post__avatar"
        class:uiv2-feed-post__avatar--channel={!channel.isBlog}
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
        <UiV2Tooltip
          text="подписаться"
          tone="danger"
          placement="bottom"
          showDelay={80}
          class="uiv2-feed-post__follow-tip"
        >
          <button
            type="button"
            class="uiv2-feed-post__follow"
            aria-label="Подписаться"
            disabled={subscribeBusy}
            onclick={toggleSubscribe}
          >
            {@html iconPlus(12)}
          </button>
        </UiV2Tooltip>
      {/if}
    </div>

    <div class="uiv2-feed-post__head-start">
      <button type="button" class="uiv2-feed-post__author" onclick={openAuthor}>
        <span class="uiv2-feed-post__author-name">{displayName}</span>
        <UserBadge
          url={channel.badgeUrl}
          name={channel.badgeName}
          size="sm"
          class="uiv2-feed-post__badge"
        />
        {#if channel.profileId}
          <AppBadges userId={channel.profileId} size="sm" class="uiv2-feed-post__badge" />
        {/if}
        {#if channel.isVerified}
          <span class="uiv2-feed-post__verified" title="Подтверждённый канал" aria-hidden="true">{@html iconVerifiedSeal(16)}</span>
        {/if}
      </button>
      {#if data.isPinned || data.timeStr}
        <div class="uiv2-feed-post__meta">
          {#if data.isPinned}
            <span class="uiv2-feed-post__pinned" title="Закреплено">
              <span class="uiv2-feed-post__pinned-icon" aria-hidden="true">{@html iconPin(12)}</span>
              <span>Закреплено</span>
            </span>
          {/if}
          {#if data.isPinned && data.timeStr}
            <span class="uiv2-feed-post__meta-sep" aria-hidden="true">·</span>
          {/if}
          {#if data.timeStr}
            <time class="uiv2-feed-post__time">{data.timeStr}</time>
          {/if}
        </div>
      {/if}
    </div>

    {#if headHasActions}
      <div class="uiv2-feed-post__head-actions" data-post-action>
        {#if showFollowBadge}
          <button
            type="button"
            class="uiv2-feed-post__head-follow"
            disabled={subscribeBusy}
            onclick={toggleSubscribe}
          >
            Подписаться
          </button>
        {/if}
        {#if hasMenu}
          <span class="uiv2-feed-post__more-slot">
            <UiV2RoundButton
              size="sm"
              label="Ещё"
              class="uiv2-feed-post__more"
              ariaHaspopup="menu"
              ariaExpanded={menuOpen}
              onclick={openMenu}
            >
              {@html iconMoreHorizontal(16)}
            </UiV2RoundButton>
          </span>
        {/if}
      </div>
    {/if}
  </header>

  <div class="uiv2-feed-post__body">
    {#if hasBodyBlocks}
      {#if data.headline}
        <div class="uiv2-feed-post__text-copy">
          <p class="uiv2-feed-post__headline">{data.headline}</p>
        </div>
      {/if}
      {#each renderedBodyBlocks as block, i (i)}
        {#if block.kind === 'media'}
          <UiV2FeedPostMediaView items={block.items} caption={postCaption} />
        {:else if block.kind === 'embed'}
          <div class="uiv2-feed-post__embed-wrap">
            <UiV2FeedPostEmbed
              title={block.title}
              description={block.description}
              image={block.image}
              url={block.url}
              siteName={block.siteName}
            />
          </div>
        {:else}
          <div
            class="uiv2-feed-post__text-copy"
            class:uiv2-feed-post__text-copy--clamped={feedBodySlice.clampLastText && i === renderedBodyBlocks.length - 1}
          >
            <UiV2ArticleBlocks blocks={[block]} />
          </div>
        {/if}
      {/each}
      {#if showExpandControl}
        <div class="uiv2-feed-post__text-copy">
          <button
            type="button"
            class="uiv2-feed-post__more-link"
            disabled={moreBusy}
            onclick={togglePreview}
          >
            {moreBusy ? 'Загрузка…' : 'Читать полностью'}
          </button>
        </div>
      {/if}
    {:else}
      {#if data.headline || hasStructuredBefore || shownPreview || showExpandControl}
        <div class="uiv2-feed-post__text-copy">
          {#if data.headline}
            <p class="uiv2-feed-post__headline">{data.headline}</p>
          {/if}
          {#if hasStructuredBefore}
            <UiV2ArticleBlocks blocks={beforeBlocks} />
          {:else if shownPreview}
            <p class="uiv2-feed-post__text">{shownPreview}</p>
          {/if}
          {#if showExpandControl}
            <button
              type="button"
              class="uiv2-feed-post__more-link"
              disabled={moreBusy}
              onclick={togglePreview}
            >
              {moreBusy ? 'Загрузка…' : 'Читать полностью'}
            </button>
          {/if}
        </div>
      {/if}

      {#if media.length > 0}
        <UiV2FeedPostMediaView items={media} caption={postCaption} />
      {/if}

      {#if readingMode}
        {#if hasStructuredAfter}
          <div class="uiv2-feed-post__text-copy">
            <UiV2ArticleBlocks blocks={afterBlocks} />
          </div>
        {:else if shownMoreText}
          <div class="uiv2-feed-post__text-copy">
            <p class="uiv2-feed-post__text">{shownMoreText}</p>
          </div>
        {/if}
      {/if}
    {/if}

    {#if signedAuthor?.login}
      <div class="uiv2-feed-post__signed" data-post-action>
        <span class="uiv2-feed-post__signed-label">Автор:</span>
        <button
          type="button"
          class="uiv2-feed-post__signed-name"
          onclick={openSignedAuthor}
        >{signedAuthor.login}</button>
      </div>
    {/if}

    {#if hasRepost}
      <div class="uiv2-feed-post__repost">
        {#if repost && !repost.missing}
          <div class="uiv2-feed-post__repost-meta">
            <button
              type="button"
              class="uiv2-feed-post__repost-channel"
              onclick={openRepostChannel}
            >
              <span
                class="uiv2-feed-post__repost-avatar"
                class:uiv2-feed-post__repost-avatar--channel={!repostChannel?.isBlog}
                class:uiv2-feed-post__repost-avatar--empty={!repostAvatar}
                style={repostAvatar ? `background-image:url('${repostAvatar}')` : undefined}
                aria-hidden="true"
              ></span>
              <span class="uiv2-feed-post__repost-title">{repostChannelTitle}</span>
              {#if repostChannel?.isVerified}
                <span class="uiv2-feed-post__verified uiv2-feed-post__verified--xs" aria-hidden="true">{@html iconVerifiedSeal(14)}</span>
              {/if}
            </button>
            {#if repost.timeStr}
              <span class="uiv2-feed-post__repost-dot" aria-hidden="true">·</span>
              <span class="uiv2-feed-post__repost-time">{repost.timeStr}</span>
            {/if}
            <button
              type="button"
              class="uiv2-feed-post__repost-open"
              title="Открыть репост"
              aria-label="Открыть репост"
              onclick={openRepost}
            >
              <span class="uiv2-feed-post__repost-pill" aria-hidden="true">
                {@html iconRepost(12)}
                <span>Репост</span>
              </span>
            </button>
          </div>
          <div class="uiv2-feed-post__repost-body">
            {#if hasRepostBodyBlocks}
              {#each renderedRepostBodyBlocks as block, i (i)}
                {#if block.kind === 'media'}
                  <UiV2FeedPostMediaView items={block.items} caption={repostCaption} />
                {:else if block.kind === 'embed'}
                  <UiV2FeedPostEmbed
                    title={block.title}
                    description={block.description}
                    image={block.image}
                    url={block.url}
                    siteName={block.siteName}
                  />
                {:else}
                  <button type="button" class="uiv2-feed-post__repost-copy" onclick={openRepost}>
                    <UiV2ArticleBlocks blocks={[block]} />
                  </button>
                {/if}
              {/each}
            {:else if hasRepostBlocks}
              {#if repostBefore.length > 0}
                <button type="button" class="uiv2-feed-post__repost-copy" onclick={openRepost}>
                  <UiV2ArticleBlocks blocks={repostBefore} />
                </button>
              {/if}
              {#if repostMedia.length > 0}
                <UiV2FeedPostMediaView items={repostMedia} caption={repostCaption} />
              {/if}
              {#if repostAfter.length > 0}
                <button type="button" class="uiv2-feed-post__repost-copy" onclick={openRepost}>
                  <UiV2ArticleBlocks blocks={repostAfter} />
                </button>
              {/if}
            {:else if repost?.preview}
              <button type="button" class="uiv2-feed-post__repost-copy" onclick={openRepost}>
                <p class="uiv2-feed-post__text">{repost.preview}</p>
              </button>
              {#if repostMedia.length > 0}
                <UiV2FeedPostMediaView items={repostMedia} caption={repostCaption} />
              {/if}
            {:else if repostMedia.length > 0}
              <UiV2FeedPostMediaView items={repostMedia} caption={repostCaption} />
            {/if}
          </div>
        {:else}
          <p class="uiv2-feed-post__repost-missing">Репост недоступен</p>
        {/if}
      </div>
    {/if}
  </div>

  {#if !staticPreview}
  <footer class="uiv2-feed-post__foot" data-post-action>
    <!-- Голоса — как у комментариев: стрелки «вниз · счёт · вверх» -->
    <div class="uiv2-comment__vote uiv2-feed-post__arrows">
      <button
        type="button"
        class="uiv2-comment__vote-btn"
        class:uiv2-comment__vote-btn--down={myVote === ARTICLE_VOTE_MINUS}
        aria-pressed={myVote === ARTICLE_VOTE_MINUS}
        aria-label="Минус"
        disabled={voteBusy}
        onclick={(e) => setVote(e, ARTICLE_VOTE_MINUS)}
      >
        {@html iconChevronDown(17)}
      </button>
      <span class="uiv2-comment__vote-count uiv2-comment__vote-count--{votes > 0 ? 'positive' : votes < 0 ? 'negative' : 'neutral'}">
        {String(votes).replace('-', '–')}
      </span>
      <button
        type="button"
        class="uiv2-comment__vote-btn"
        class:uiv2-comment__vote-btn--up={myVote === ARTICLE_VOTE_PLUS}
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
      class="uiv2-feed-post__foot-comments"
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
      class="uiv2-feed-post__repost-count"
      title={ruRepostLabel(shares)}
      aria-label={ruRepostLabel(shares)}
      onclick={sharePost}
    >
      {@html iconRepost(15)}
      {#if shares > 0}
        <span class="uiv2-feed-post__repost-num">{shares}</span>
      {/if}
      <span class="uiv2-feed-post__repost-word">{ruRepostLabel(shares)}</span>
    </button>
  </footer>

  {#if !commentsExpanded}
    <button
      type="button"
      class="uiv2-feed-post__comments-teaser"
      class:uiv2-feed-post__comments-teaser--has-preview={!!(lastComment && comments > 0)}
      class:uiv2-feed-post__comments-teaser--empty={!(lastComment && comments > 0)}
      data-post-action
      aria-expanded="false"
      transition:slide={{ duration: 180, easing: cubicOut }}
      onclick={(e) => openComments(e, lastComment && comments > 0 ? 'view' : 'write')}
    >
      <span class="uiv2-feed-post__comments-teaser-head">
        <span class="uiv2-feed-post__comments-teaser-title">Комментарии</span>
        {#if comments > 0}
          <span class="uiv2-feed-post__comments-teaser-count">{formatCommentsCountShort(comments)}</span>
        {/if}
      </span>
      {#if lastComment && comments > 0}
        <span class="uiv2-feed-post__comments-teaser-preview">
          <span class="uiv2-feed-post__comments-teaser-avatar" aria-hidden="true">
            <UserAvatar src={lastComment.avatar} label={lastComment.author} />
          </span>
          {#if lastComment.author}
            <span class="uiv2-feed-post__comments-teaser-author">{lastComment.author}</span>
          {/if}
          <span class="uiv2-feed-post__comments-teaser-text" class:is-spoiler={lastComment.isSpoiler}>
            {lastComment.text}
          </span>
        </span>
      {:else if comments > 0}
        <span class="uiv2-feed-post__comments-teaser-preview uiv2-feed-post__comments-teaser-preview--write">
          <span class="uiv2-feed-post__comments-teaser-placeholder">Открыть комментарии</span>
        </span>
      {:else}
        <span class="uiv2-feed-post__comments-teaser-preview uiv2-feed-post__comments-teaser-preview--write">
          <span class="uiv2-feed-post__comments-teaser-avatar" aria-hidden="true">
            <UserAvatar src={selfAvatar} label="Вы" />
          </span>
          <span class="uiv2-feed-post__comments-teaser-placeholder">Написать комментарий</span>
        </span>
      {/if}
    </button>
  {/if}
  {/if}
  {/if}
</article>

<UiV2PopupMenu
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
