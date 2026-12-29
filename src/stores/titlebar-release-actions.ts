import { writable } from 'svelte/store';
import type { UiSelectOption } from '../components/uikit-v3/types';
import type { ListStatusId } from '../views/Release/_types';

export interface TitleBarReleaseActions {
  releaseId?: number;
  titleRu: string;
  titleEn: string;
  titleAlt: string;
  currentStatus: ListStatusId | null;
  statusOptions: UiSelectOption[];
  isFavorite: boolean;
  favLabel: string;
  commentsLabel: string;
  showNotify: boolean;
  notifyEnabled: boolean;
  onSetStatus: (val: string) => void;
  onToggleFavorite: () => void;
  onOpenNotify: () => void;
  onScrollToComments: () => void;
  onAddToCollection?: () => void;
  canShuffle?: boolean;
  shuffleLoading?: boolean;
  onShuffle?: () => void;
}

export const titlebarReleaseActions = writable<TitleBarReleaseActions | null>(null);
