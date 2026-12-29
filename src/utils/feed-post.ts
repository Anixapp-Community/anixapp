import type { FeedArticle, FeedChannel } from '../types/feed';
import type { UiFeedPostData, FeedMedia, UiFeedPostChannel } from '../components/feed/types';
import type { ArticleFormatBlock } from './article-block-format';
import {
  ARTICLE_VOTE_PLUS,
  articleFeedContentParts,
  articleFeedPreviewParts,
  articleMediaItems,
  articlePreviewText,
  articleRenderBlocks,
  articleTags,
  channelAvatarUrl,
  normalizeArticleVote,
} from './feed-article';
import { formatCommentTimestamp } from './comment';
import { resolveBadgeImageUrl, resolveBadgeName } from './badge';
import { mapArticleCommentToTop } from './feed-top-comment';

function mapMedia(article: FeedArticle, max = 10): FeedMedia[] {
  return articleMediaItems(article, max).map((item) => ({
    url: item.url,
    kind: item.kind,
  }));
}

/** Текст + медиа в исходном порядке блоков (как в приложении). */
function mapBodyBlocks(article: FeedArticle): NonNullable<UiFeedPostData['bodyBlocks']> {
  const out: NonNullable<UiFeedPostData['bodyBlocks']> = [];
  for (const block of articleRenderBlocks(article)) {
    if (block.kind === 'media') {
      if (!block.items.length) continue;
      const prev = out[out.length - 1];
      // Соседние media-блоки склеиваем → плитка/карусель, а не стопка одиночных.
      if (prev && prev.kind === 'media') {
        const seen = new Set(prev.items.map((item) => item.url));
        for (const item of block.items) {
          if (seen.has(item.url)) continue;
          seen.add(item.url);
          prev.items.push(item);
        }
        continue;
      }
      out.push({ kind: 'media', items: [...block.items] });
      continue;
    }
    if (block.kind === 'embed') {
      out.push({
        kind: 'embed',
        title: block.title,
        description: block.description,
        image: block.image,
        url: block.url,
        siteName: block.siteName,
      });
      continue;
    }
    out.push(block);
  }
  return out;
}

function formatPostTime(ts: number | undefined | null): string {
  if (ts == null || !Number.isFinite(ts) || ts <= 0) return '';
  const sec = ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts);
  return formatCommentTimestamp(sec);
}

function mapLastComment(article: FeedArticle): UiFeedPostData['lastComment'] {
  const mapped = mapArticleCommentToTop(article.last_comment);
  if (!mapped) return null;
  return {
    ...mapped,
    timeStr: formatPostTime(article.last_comment?.creation_date ?? article.last_comment?.date) || undefined,
  };
}

function mapChannel(channel: FeedChannel): UiFeedPostChannel {
  const title =
    channel.title?.trim() ||
    (channel.is_blog ? 'Блог' : 'Канал');
  return {
    id: channel.id,
    title,
    avatar: channelAvatarUrl(channel.avatar),
    badgeUrl: resolveBadgeImageUrl(channel.badge),
    badgeName: resolveBadgeName(channel.badge),
    profileId: channel.is_blog ? channel.blog_profile_id ?? null : null,
    isVerified: !!channel.is_verified,
    isSubscribed: !!channel.is_subscribed,
    isBlog: !!channel.is_blog,
  };
}

export function feedArticleToPost(article: FeedArticle): UiFeedPostData {
  const channel = article.channel ?? { id: 0, title: 'Канал' };
  const parts = articleFeedPreviewParts(article);
  const content = articleFeedContentParts(article);
  const beforeBlocks: ArticleFormatBlock[] = content.before;
  const afterBlocks: ArticleFormatBlock[] = content.after;
  const repostRaw =
    article.repost_article && Number(article.repost_article.id) > 0
      ? article.repost_article
      : null;
  const authorLogin = article.author?.login?.trim() || '';
  const authorId = Number(article.author?.id ?? 0);
  const signedAuthor =
    article.is_signed && authorId > 0 && authorLogin
      ? {
          id: authorId,
          login: authorLogin,
          avatar: article.author?.avatar ?? null,
        }
      : null;

  return {
    id: article.id,
    channel: mapChannel(channel),
    timeStr: formatPostTime(article.creation_date ?? article.last_update_date),
    // Заголовки рендерятся как header-блоки — отдельный headline даёт дубль.
    preview: parts.lead,
    moreText: parts.more || undefined,
    beforeBlocks,
    afterBlocks,
    bodyBlocks: mapBodyBlocks(article),
    canExpand: content.canExpand,
    media: mapMedia(article),
    tags: articleTags(article),
    voteCount: article.vote_count,
    commentCount: article.comment_count,
    repostCount: article.repost_count,
    vote: normalizeArticleVote(article.vote),
    voted: normalizeArticleVote(article.vote) === ARTICLE_VOTE_PLUS,
    lastComment: mapLastComment(article),
    containsRepost: !!article.contains_repost_article,
    signedAuthor,
    isPinned: !!article.is_pinned,
    repost: repostRaw
      ? (() => {
          const repostContent = articleFeedContentParts(repostRaw);
          return {
            channel: repostRaw.channel
              ? mapChannel(repostRaw.channel)
              : { title: 'Канал' },
            timeStr: formatPostTime(
              repostRaw.creation_date ?? repostRaw.last_update_date,
            ),
            beforeBlocks: repostContent.before,
            afterBlocks: repostContent.after,
            bodyBlocks: mapBodyBlocks(repostRaw),
            preview: articlePreviewText(repostRaw) || undefined,
            media: mapMedia(repostRaw),
          };
        })()
      : article.contains_repost_article
        ? { channel: { title: 'Канал' }, missing: true }
        : null,
  };
}
