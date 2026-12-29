import type { ArticleFormatBlock } from '../../utils/article-block-format';
import type { ArticleVoteValue } from '../../utils/feed-article';

export type FeedMedia = {
  url: string;
  kind: 'image' | 'video' | 'gif';
};

export type UiFeedPostChannel = {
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

export type UiFeedPostTextBlock = ArticleFormatBlock;

export type UiFeedPostBodyBlock =
  | UiFeedPostTextBlock
  | { kind: 'media'; items: FeedMedia[] }
  | {
      kind: 'embed';
      title?: string;
      description?: string;
      image?: string;
      url?: string;
      siteName?: string;
    };

export type UiFeedPostRepost = {
  channel: UiFeedPostChannel;
  timeStr?: string;
  headline?: string;
  preview?: string;
  beforeBlocks?: UiFeedPostTextBlock[];
  afterBlocks?: UiFeedPostTextBlock[];
  /** Текст и медиа репоста в исходном порядке. */
  bodyBlocks?: UiFeedPostBodyBlock[];
  media?: FeedMedia[];
  missing?: boolean;
};

export type UiFeedPostLastComment = {
  author: string;
  avatar?: string | null;
  text: string;
  timeStr?: string;
  isSpoiler?: boolean;
  voteCount?: number;
};

export type UiFeedPostSignedAuthor = {
  id: number;
  login: string;
  avatar?: string | null;
};

export type UiFeedPostData = {
  id: number | string;
  channel: UiFeedPostChannel;
  timeStr?: string;
  headline?: string;
  preview?: string;
  /** Текст после медиа (fallback без structured blocks). */
  moreText?: string;
  /** Структурированные блоки до медиа (цитаты, списки, абзацы). */
  beforeBlocks?: UiFeedPostTextBlock[];
  /** Структурированные блоки после медиа. */
  afterBlocks?: UiFeedPostTextBlock[];
  /** Текст и медиа поста в исходном порядке блоков. */
  bodyBlocks?: UiFeedPostBodyBlock[];
  /** Есть скрытый хвост (в т.ч. когда API не прислал остальные блоки). */
  canExpand?: boolean;
  media?: FeedMedia[];
  tags?: string[];
  voteCount?: number;
  commentCount?: number;
  repostCount?: number;
  vote?: ArticleVoteValue;
  voted?: boolean;
  lastComment?: UiFeedPostLastComment | null;
  repost?: UiFeedPostRepost | null;
  containsRepost?: boolean;
  /** Подпись автора при is_signed. */
  signedAuthor?: UiFeedPostSignedAuthor | null;
  /** Закреплённый пост канала/блога. */
  isPinned?: boolean;
};
