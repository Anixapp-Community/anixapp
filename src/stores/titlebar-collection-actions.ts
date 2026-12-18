import { writable } from 'svelte/store';

export interface TitleBarCollectionActions {
  collectionId: number;
  title: string;
  authorId: number;
  authorName: string;
  authorAvatar?: string | null;
  isFavorite: boolean;
  favLabel: string;
  commentsLabel: string;
  canRandom: boolean;
  moreOpen: boolean;
  onAuthorClick: (event: MouseEvent) => void;
  onToggleFavorite: () => void;
  onScrollToComments: () => void;
  onRandomRelease: () => void;
  onOpenMore: (event: MouseEvent) => void;
}

export const titlebarCollectionActions = writable<TitleBarCollectionActions | null>(null);
