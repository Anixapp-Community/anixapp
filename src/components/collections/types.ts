export interface CollectionCardData {
  id: number;
  title: string;
  image?: string;
  description?: string;
  releaseCount?: number;
  notesCount?: number;
  commentCount?: number;
  bookmarksCount?: number;
  favoritesCount?: number;
  /** Сколько релизов коллекции уже просмотрено — для «Совпадение N%» */
  watchedCount?: number;
  creatorId?: number;
  creatorLogin?: string;
  creatorAvatar?: string;
  isFavorite?: boolean;
  isPrivate?: boolean;
}
