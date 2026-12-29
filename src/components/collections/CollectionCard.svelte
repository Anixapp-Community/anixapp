<script lang="ts" module>
  export type CollectionCardData = import('./types').CollectionCardData;
</script>

<script lang="ts">
  import { navigate } from '../../stores/navigation';
  import { requireAuth } from '../../stores/auth';
  import { notifyBookmarksChanged } from '../../utils/favorites-events';
  import CollectionCover from './CollectionCover.svelte';

  interface Props {
    data: CollectionCardData;
    /** Обложка с подписью поверх (по умолчанию) или постер с подписью снизу — для хаба коллекций */
    layout?: 'overlay' | 'poster';
    /** Для layout="poster": широкая карточка (карусель и сетка) или компактная («Созданные вами») */
    variant?: 'wide' | 'small';
    showMenu?: boolean;
  }

  let { data, layout = 'poster', variant = 'wide', showMenu = true }: Props = $props();

  function handleClick() {
    navigate(`/collection/${data.id}`);
  }

  function handleFavoriteChange(next: boolean) {
    if (!requireAuth() || !data.id) return;
    const api = window.anixApi;
    if (!api) return;
    (next ? api.collection.addFavorite(data.id) : api.collection.removeFavorite(data.id))
      .then(() => notifyBookmarksChanged({ kind: 'collections' }))
      .catch(() => {});
  }
</script>

<CollectionCover
  data={{
    id: data.id,
    title: data.title,
    image: data.image,
    releaseCount: data.releaseCount ?? data.bookmarksCount,
    notesCount: data.notesCount,
    commentCount: data.commentCount,
    favoritesCount: data.favoritesCount,
    watchedCount: data.watchedCount,
    creatorId: data.creatorId,
    creatorLogin: data.creatorLogin,
    creatorAvatar: data.creatorAvatar,
    isFavorite: data.isFavorite,
    isPrivate: data.isPrivate,
  }}
  {layout}
  {variant}
  {showMenu}
  onclick={handleClick}
  onFavoriteChange={handleFavoriteChange}
/>
