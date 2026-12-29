<script lang="ts">
  import { onMount } from 'svelte';
  import {
    type LobbyActionEntry,
    type LobbyActionOrigin,
    subscribeLobbyActionLog,
    formatLobbyActionLine,
    downloadLobbyActionLog,
  } from '../../../services/lobby-action-log';
  import { iconDownload, iconSearch, iconX } from '../../../components/icons';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import { uiv2CustomScroll } from '../../../actions/uiv2CustomScroll';
  import { chatBack, focusPanel } from './fluo-chat/chat-actions';

  type Props = {
    onclose: () => void;
  };

  let { onclose }: Props = $props();

  const filters = [
    { id: 'all', label: 'Все' },
    { id: 'local', label: 'Вы' },
    { id: 'server', label: 'Сервер' },
    { id: 'peer', label: 'Другие' },
    { id: 'system', label: 'Система' },
  ] as const;

  let entries = $state<LobbyActionEntry[]>([]);
  let filterOrigin = $state<'all' | LobbyActionOrigin>('all');
  let filterText = $state('');
  let logViewport: HTMLDivElement | null = $state(null);
  let downloadDone = $state(false);
  const downloadLabel = $derived(downloadDone ? 'Скачано' : 'Скачать журнал');

  const filtered = $derived(
    entries.filter((e) => {
      if (filterOrigin !== 'all' && e.origin !== filterOrigin) return false;
      if (!filterText.trim()) return true;
      const q = filterText.trim().toLowerCase();
      const line = formatLobbyActionLine(e).toLowerCase();
      return line.includes(q) || e.action.toLowerCase().includes(q);
    }),
  );

  $effect(() => {
    filtered.length;
    queueMicrotask(() => {
      const el = logViewport;
      if (el) el.scrollTop = el.scrollHeight;
    });
  });

  async function handleDownload() {
    await downloadLobbyActionLog();
    downloadDone = true;
    window.setTimeout(() => { downloadDone = false; }, 1800);
  }

  onMount(() => subscribeLobbyActionLog((list) => { entries = list; }));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  class="watch-lobby-log"
  aria-label="Журнал действий"
  use:focusPanel
  use:chatBack={onclose}
  onkeydown={(e) => {
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
    if (e.target instanceof HTMLInputElement && filterText) return;
    e.preventDefault();
    onclose();
  }}
>
  <header class="watch-lobby-log__header">
    <div>
      <h3 class="watch-lobby-log__title">Журнал действий</h3>
      <p class="watch-lobby-log__hint">Локальные, серверные и действия других участников</p>
    </div>
    <button type="button" class="watch-lobby-log__close" onclick={onclose} aria-label="Закрыть журнал">
      {@html iconX(18)}
    </button>
  </header>

  <div class="watch-lobby-log__controls">
    <div class="watch-lobby-log__filters" role="group" aria-label="Фильтр источника">
      {#each filters as f (f.id)}
        <button
          type="button"
          class="watch-lobby-log__filter"
          aria-pressed={filterOrigin === f.id}
          onclick={() => { filterOrigin = f.id; }}
        >{f.label}</button>
      {/each}
    </div>

    <label class="watch-lobby-log__search">
      {@html iconSearch(17)}
      <input
        type="search"
        placeholder="Поиск по действию…"
        aria-label="Поиск по действию…"
        bind:value={filterText}
        autocomplete="off"
      />
    </label>
  </div>

  <div
    class="watch-lobby-log__list uiv2-scroll-area uiv2-scroll-area--y"
    use:uiv2CustomScroll={{ axis: 'y' }}
  >
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Older WebViews need tabindex for keyboard scrolling.) -->
    <div
      class="uiv2-scroll-area__viewport"
      data-uiv2-scroll
      bind:this={logViewport}
      tabindex="0"
      role="region"
      aria-label="Журнал действий"
    >
      {#if filtered.length === 0}
        <p class="watch-lobby-log__empty">Пока нет записей — начните воспроизведение или дождитесь событий комнаты.</p>
      {:else}
        {#each filtered as row (row.id)}
          <div class="watch-lobby-log__row watch-lobby-log__row--{row.origin}">
            <code class="watch-lobby-log__line">{formatLobbyActionLine(row)}</code>
          </div>
        {/each}
      {/if}
    </div>
    <div class="uiv2-scroll-area__v-track" aria-hidden="true">
      <div class="uiv2-scroll-area__v-thumb"></div>
    </div>
  </div>

  <footer class="watch-lobby-log__footer">
    <UiV2Button
      label={downloadLabel}
      title={downloadLabel}
      variant="ghost"
      onclick={handleDownload}
    >
      {#snippet icon()}{@html iconDownload(17)}{/snippet}
    </UiV2Button>
  </footer>
</section>
