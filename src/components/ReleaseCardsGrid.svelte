<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { getCardLayout } from '../prefs';
  import type { ReleaseCardData } from '../types/release';
  import { segmentedGrid } from '../utils/segmented-grid';
  import ReleaseCard from './anime/ReleaseCard.svelte';

  export type GridLayoutMode = 'auto' | 'wide' | 'mini';

  interface Props {
    items: ReleaseCardData[];
    layout?: GridLayoutMode;
    className?: string;
    variant?: 'default' | 'history';
    onDeleteFromHistory?: (id: number) => void;
    onVote?: (id: number, stars: number) => void;
    onDeleteVote?: (id: number) => void;
    /** id релизов, оценка которых сейчас отправляется */
    voteBusyIds?: ReadonlySet<number>;
  }

  let {
    items,
    layout = 'auto',
    className = '',
    variant = 'default',
    onDeleteFromHistory,
    onVote,
    onDeleteVote,
    voteBusyIds,
  }: Props = $props();

  function resolveLayout(mode: GridLayoutMode): 'mini' | 'wide' {
    if (mode === 'auto') return getCardLayout();
    return mode === 'mini' ? 'mini' : 'wide';
  }

  let effectiveLayout = $state(untrack(() => resolveLayout(layout)));

  function syncLayout() {
    effectiveLayout = resolveLayout(layout);
  }

  $effect(() => {
    layout;
    syncLayout();
  });

  function handleLayoutChanged(e: Event) {
    const detail = (e as CustomEvent<{ layout: 'mini' | 'wide' }>).detail;
    if (layout === 'auto') {
      effectiveLayout = detail?.layout ?? getCardLayout();
    } else {
      syncLayout();
    }
  }

  onMount(() => {
    window.addEventListener('anix:cardLayoutChanged', handleLayoutChanged);
  });

  onDestroy(() => {
    window.removeEventListener('anix:cardLayoutChanged', handleLayoutChanged);
  });

  const rootClass = $derived(
    [
      'release-cards-grid-root',
      effectiveLayout === 'mini' ? 'release-cards-grid' : 'release-cards-grid-root--wide',
      className,
    ]
      .filter(Boolean)
      .join(' '),
  );
  const uniqueItems = $derived.by(() => {
    const seen = new Set<number>();
    const out: { key: string; item: ReleaseCardData }[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (typeof item.id === 'number') {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        out.push({ key: `id:${item.id}`, item });
      } else {
        out.push({ key: `idx:${i}`, item });
      }
    }
    return out;
  });
</script>

<div class={rootClass} use:segmentedGrid={effectiveLayout === 'mini'}>
  {#each uniqueItems as entry (entry.key)}
    <!-- Отслеживаем сам item: при догрузке страницы все обёртки entry создаются заново. -->
    {@const item = entry.item}
    <ReleaseCard
      data={item}
      variant={effectiveLayout === 'mini' ? 'vertical' : 'horizontal'}
      cardVariant={variant}
      {onDeleteFromHistory}
      {onVote}
      {onDeleteVote}
      voteBusy={!!item.id && !!voteBusyIds?.has(item.id)}
    />
  {/each}
</div>
