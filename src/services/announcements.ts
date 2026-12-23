export type AnnouncementType = 'NOTE' | 'TIP' | 'IMPORTANT' | 'WARNING' | 'CAUTION' | 'DISCUSSION';
export type Reaction = 'like' | 'dislike';
/** all — всем; below — версиям ниже audienceVersion (и старым сборкам без версии); from — от audienceVersion. */
export type AnnouncementAudience = 'all' | 'below' | 'from';

export interface Announcement {
  id: string;
  type: AnnouncementType;
  message: string;
  link?: { url: string; label: string } | null;
  createdAt: string;
  active: boolean;
  commentsEnabled: boolean;
  commentsLocked: boolean;
  audience?: AnnouncementAudience;
  audienceVersion?: string | null;
  commentCount?: number;
  lastCommenterIds?: number[];
  lastMessage?: string | null;
}

export interface ReactionsResult {
  likes: number;
  dislikes: number;
  userReaction: Reaction | null;
}

export interface Comment {
  id: string;
  announcementId: string;
  userId: number;
  message: string;
  createdAt: string;
}

import { getApiBase } from './anixback-endpoint';
import { authedFetch } from './app-session';

function apiBase(): string {
  return getApiBase();
}

export interface UserRole {
  id: number;
  name: string;
  color: string;
}

export interface UserRolesResult {
  permissions: string[];
  roles: UserRole[];
}

export async function fetchUserRoles(userId: number): Promise<UserRolesResult> {
  try {
    const res = await fetch(`${getApiBase()}/users/${userId}/roles`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { permissions: [], roles: [] };
    const data = await res.json();
    return {
      permissions: Array.isArray(data.permissions) ? data.permissions : [],
      roles: Array.isArray(data.roles)
        ? data.roles.map((r: UserRole) => ({ id: r.id, name: r.name, color: r.color }))
        : [],
    };
  } catch {
    return { permissions: [], roles: [] };
  }
}

export async function fetchUserPermissions(userId: number): Promise<string[]> {
  const data = await fetchUserRoles(userId);
  return data.permissions;
}

export async function fetchAnnouncements(): Promise<Announcement[]> {
  try {
    // anixback filters by version: «обновитесь» for old builds, news for current ones.
    const v = typeof __ANIXAPP_VERSION__ === 'string' && __ANIXAPP_VERSION__ ? __ANIXAPP_VERSION__ : '';
    const res = await fetch(`${apiBase()}/announcements${v ? `?v=${encodeURIComponent(v)}` : ''}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.filter((a: Announcement) => a && a.active !== false);
  } catch {
    return [];
  }
}

/**
 * Who reacts / comments: newer anixback proves it with the app session (Bearer, issued after the
 * bridge verified the Anixart token) and ignores user_id; older anixback still reads user_id.
 * Both are sent so the app works against either server during the rollout.
 */
async function userFetch(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await authedFetch(path, init);
  } catch {
    // No app session (not signed in / no bridge): plain request — enough for older servers.
    return fetch(`${apiBase()}${path}`, init);
  }
}

export async function fetchReactions(announcementId: string, userId?: number): Promise<ReactionsResult> {
  const path = userId
    ? `/announcements/${announcementId}/reactions?user_id=${userId}`
    : `/announcements/${announcementId}/reactions`;
  const res = userId ? await userFetch(path) : await fetch(`${apiBase()}${path}`);
  if (!res.ok) return { likes: 0, dislikes: 0, userReaction: null };
  return res.json();
}

export async function sendReaction(
  announcementId: string,
  userId: number,
  reaction: Reaction
): Promise<ReactionsResult> {
  const res = await userFetch(`/announcements/${announcementId}/reactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, reaction }),
  });
  if (!res.ok) throw new Error('Failed to send reaction');
  return res.json();
}

export async function fetchComments(announcementId: string): Promise<Comment[]> {
  const res = await fetch(`${apiBase()}/announcements/${announcementId}/comments`);
  if (!res.ok) return [];
  return res.json();
}

export async function sendComment(
  announcementId: string,
  userId: number,
  message: string
): Promise<Comment> {
  const res = await userFetch(`/announcements/${announcementId}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, message }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to send comment' }));
    throw new Error(err.error ?? 'Failed to send comment');
  }
  return res.json();
}

export async function deleteComment(
  announcementId: string,
  commentId: string,
  userId: number
): Promise<void> {
  const res = await userFetch(`/announcements/${announcementId}/comments/${commentId}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId }),
  });
  if (!res.ok && res.status !== 204) {
    const err = await res.json().catch(() => ({ error: 'Failed to delete comment' }));
    throw new Error(err.error ?? 'Failed to delete comment');
  }
}
