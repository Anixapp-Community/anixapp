import type { CommentData, CommentVoteValue } from '../types/comment';
import type { UiCommentNode } from '../components/comments/types';

export function commentDataToUiNode(
  c: CommentData,
  releaseMeta?: { id: number; title?: string },
): UiCommentNode {
  return {
    id: c.id,
    message: c.message,
    timestamp: c.timestamp,
    voteCount: c.voteCount,
    userVote: c.userVote,
    isSpoiler: c.isSpoiler,
    isEdited: c.isEdited,
    isDeleted: c.isDeleted,
    postedAtEpisode: c.postedAtEpisode,
    replyCount: c.replyCount,
    profile: {
      id: c.profile.id,
      login: c.profile.login,
      avatar: c.profile.avatar,
      badgeUrl: c.profile.badgeUrl,
      badgeName: c.profile.badgeName,
    },
    releaseId: releaseMeta?.id,
    releaseTitle: releaseMeta?.title,
    releaseHint: releaseMeta?.title ? 'к релизу' : null,
  };
}

export function uiNodeToCommentData(node: UiCommentNode): CommentData {
  return {
    id: typeof node.id === 'number' ? node.id : Number(node.id) || 0,
    message: node.message,
    timestamp: node.timestamp,
    voteCount: node.voteCount,
    userVote: (node.userVote ?? 0) as CommentVoteValue,
    isSpoiler: !!node.isSpoiler,
    isEdited: !!node.isEdited,
    isDeleted: !!node.isDeleted,
    replyCount: Math.max(node.replyCount ?? 0, node.replies?.length ?? 0),
    parentCommentId: null,
    postedAtEpisode: node.postedAtEpisode ?? null,
    profile: {
      id: node.profile.id,
      login: node.profile.login,
      avatar: node.profile.avatar ?? '',
      badgeUrl: node.profile.badgeUrl ?? undefined,
      badgeName: node.profile.badgeName ?? undefined,
    },
  };
}

export function patchUiCommentNode(
  nodes: UiCommentNode[],
  id: number | string,
  patch: Partial<UiCommentNode> | ((n: UiCommentNode) => UiCommentNode),
): UiCommentNode[] {
  return nodes.map((node) => {
    if (node.id === id) {
      return typeof patch === 'function' ? patch(node) : { ...node, ...patch };
    }
    if (node.replies?.length) {
      return { ...node, replies: patchUiCommentNode(node.replies, id, patch) };
    }
    return node;
  });
}

export function setUiCommentReplies(
  nodes: UiCommentNode[],
  parentId: number | string,
  replies: UiCommentNode[],
): UiCommentNode[] {
  return patchUiCommentNode(nodes, parentId, (node) => ({
    ...node,
    replies,
    replyCount: Math.max(node.replyCount ?? 0, replies.length),
  }));
}

export function appendUiCommentReply(
  nodes: UiCommentNode[],
  parentId: number | string,
  reply: UiCommentNode,
): UiCommentNode[] {
  return patchUiCommentNode(nodes, parentId, (node) => {
    const replies = [...(node.replies ?? []), reply];
    return {
      ...node,
      replies,
      replyCount: Math.max(node.replyCount ?? 0, replies.length),
    };
  });
}

/** Flatten tree back to top-level CommentData[] (replies discarded for parent sync). */
export function uiNodesToCommentDataList(nodes: UiCommentNode[]): CommentData[] {
  return nodes.map((n) => {
    const base = uiNodeToCommentData(n);
    return {
      ...base,
      replyCount: Math.max(base.replyCount, n.replies?.length ?? 0),
    };
  });
}
