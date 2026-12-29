import type { CommentVoteValue } from '../../types/comment';

export type UiCommentProfile = {
  id: number;
  login: string;
  avatar?: string | null;
  isVerified?: boolean;
  badgeUrl?: string | null;
  badgeName?: string | null;
};

/** Узел дерева комментариев (глубокая вложенность через `replies`). */
export type UiCommentNode = {
  id: number | string;
  message: string;
  timestamp: number;
  voteCount: number;
  userVote?: CommentVoteValue;
  isSpoiler?: boolean;
  isEdited?: boolean;
  isDeleted?: boolean;
  postedAtEpisode?: number | null;
  profile: UiCommentProfile;
  /** Уже загруженные ответы (дерево). */
  replies?: UiCommentNode[];
  /** Число ответов с API, даже если `replies` ещё не подгружены. */
  replyCount?: number;
  /** Для «комментариев недели» и любых кросс-релизных лент */
  releaseId?: number | null;
  releaseTitle?: string | null;
  releaseHint?: string | null;
};
