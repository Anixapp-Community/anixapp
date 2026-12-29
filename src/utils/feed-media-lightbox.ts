import { writable } from 'svelte/store';
import type { ArticleFormatBlock } from './article-block-format';

export type FeedLightboxItem = {
  url: string;
  kind: 'image' | 'video' | 'gif';
};

export type FeedLightboxCaption = {
  headline?: string;
  blocks?: ArticleFormatBlock[];
  text?: string;
  tags?: string[];
};

export type FeedLightboxOrigin = {
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: string;
};

export type FeedLightboxState = {
  items: FeedLightboxItem[];
  index: number;
  origin: FeedLightboxOrigin | null;
  caption?: FeedLightboxCaption;
};

export const feedMediaLightbox = writable<FeedLightboxState | null>(null);

function normalizeCaption(caption?: string | FeedLightboxCaption): FeedLightboxCaption | undefined {
  if (!caption) return undefined;
  if (typeof caption === 'string') {
    const t = caption.trim();
    return t ? { text: t } : undefined;
  }
  const headline = caption.headline?.trim() || undefined;
  const blocks = caption.blocks?.length ? caption.blocks : undefined;
  const text = caption.text?.trim() || undefined;
  const tags = caption.tags?.map((t) => t.trim()).filter(Boolean);
  if (!headline && !blocks && !text && !tags?.length) return undefined;
  return { headline, blocks, text, tags: tags?.length ? tags : undefined };
}

export function openFeedMediaLightbox(
  items: FeedLightboxItem[],
  index: number,
  originEl?: HTMLElement | null,
  caption?: string | FeedLightboxCaption,
): void {
  const usable = items.filter((item) => item.kind !== 'video' || !!item.url);
  if (usable.length === 0) return;
  const safeIndex = Math.max(0, Math.min(index, usable.length - 1));
  const rect = originEl?.getBoundingClientRect();
  const borderRadius = originEl ? getComputedStyle(originEl).borderRadius || '12px' : '12px';
  const cleanCaption = normalizeCaption(caption);
  feedMediaLightbox.set({
    items: usable,
    index: safeIndex,
    caption: cleanCaption,
    origin: rect
      ? {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          borderRadius,
        }
      : null,
  });
}

export function closeFeedMediaLightbox(): void {
  feedMediaLightbox.set(null);
}

export function stepFeedMediaLightbox(delta: number): void {
  feedMediaLightbox.update((state) => {
    if (!state || state.items.length < 2) return state;
    const next = (state.index + delta + state.items.length) % state.items.length;
    return { ...state, index: next, origin: null };
  });
}

export function setFeedMediaLightboxIndex(index: number): void {
  feedMediaLightbox.update((state) => {
    if (!state || state.items.length === 0) return state;
    const safe = Math.max(0, Math.min(index, state.items.length - 1));
    if (safe === state.index) return state;
    return { ...state, index: safe, origin: null };
  });
}
