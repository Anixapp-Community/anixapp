<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { portal } from '../actions/portal';
  import { getCssZoom } from '../platform/tv';
  import { uiDuration } from '../utils/ui-motion';
  import { navigate } from '../stores/navigation';
  import { shortcutLabel } from '../utils/platform';
  import { getPath, getSearchParams } from '../router';
  import {
    iconX,
    iconClock,
    iconFilm,
    iconLayoutGrid,
    iconUsers,
    iconArrowRight,
  } from './uikit-v3/icons';
  import { shellIconSearch, shellIconSliders } from './uikit-v3/icons';
  import UiTooltip from './uikit-v3/UiTooltip.svelte';
  import { titlebarSearchFilterAction } from '../stores/titlebar-page-dock';
  import {
    addSearchHistory,
    getSearchHistory,
    removeSearchHistory,
    clearSearchHistory,
  } from '../utils/search-history';
  import {
    openSearchPage,
    isSearchTab,
    LIVE_SEARCH_DELAY,
    LIVE_SEARCH_HISTORY_DELAY,
    updateLiveSearch,
    RELEASE_SEARCH_BY_OPTIONS,
    type SearchTab,
  } from '../search-controller';

  type Option =
    | { kind: 'scope'; tab: SearchTab; by: number; label: string; hint?: string; icon: string }
    | { kind: 'by'; by: number; label: string }
    | { kind: 'history'; value: string };

  const HISTORY_LIMIT = 8;

  let query = $state('');
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let historyTimer: ReturnType<typeof setTimeout> | undefined;
  let focused = $state(false);
  let open = $state(false);
  let activeIndex = $state(-1);
  let recent = $state<string[]>(getSearchHistory());
  let inputEl = $state<HTMLInputElement | null>(null);
  let wrapEl = $state<HTMLDivElement | null>(null);
  let dropEl = $state<HTMLDivElement | null>(null);
  let dropTop = $state(0);
  let dropLeft = $state(0);
  let dropWidth = $state(0);

  const trimmed = $derived(query.trim());

  const scopeOptions = $derived.by((): Option[] => {
    if (!trimmed) return [];
    return [
      { kind: 'scope', tab: 'releases', by: 0, label: 'Тайтлы', hint: 'по названию', icon: iconFilm(16) },
      { kind: 'scope', tab: 'collections', by: 0, label: 'Коллекции', icon: iconLayoutGrid(16) },
      { kind: 'scope', tab: 'profiles', by: 0, label: 'Пользователи', icon: iconUsers(16) },
    ];
  });

  const byOptions = $derived.by((): Option[] => {
    if (!trimmed) return [];
    return RELEASE_SEARCH_BY_OPTIONS
      .filter((o) => Number(o.value) > 0)
      .map((o) => ({ kind: 'by', by: Number(o.value), label: o.label }));
  });

  const historyOptions = $derived.by((): Option[] => {
    const needle = trimmed.toLocaleLowerCase('ru-RU');
    return recent
      .filter((item) => item !== trimmed && (!needle || item.toLocaleLowerCase('ru-RU').includes(needle)))
      .slice(0, HISTORY_LIMIT)
      .map((value) => ({ kind: 'history', value }));
  });

  /** Порядок как в разметке — для стрелок. */
  const options = $derived([...scopeOptions, ...byOptions, ...historyOptions]);
  const showDrop = $derived(open && options.length > 0);

  function indexOf(opt: Option): number {
    return options.indexOf(opt);
  }

  function positionDrop() {
    if (!wrapEl) return;
    const rect = wrapEl.getBoundingClientRect();
    const zoom = getCssZoom();
    const viewport = window.visualViewport;
    const start = (viewport?.offsetLeft ?? 0) / zoom + 8;
    const available = Math.max(0, (viewport?.width ?? window.innerWidth) / zoom - 16);
    dropWidth = Math.min(available, Math.max(rect.width / zoom, 400));
    const centered = (rect.left + rect.width / 2) / zoom - dropWidth / 2;
    dropLeft = Math.max(start, Math.min(centered, start + available - dropWidth));
    dropTop = rect.bottom / zoom + 6;
  }

  $effect(() => {
    if (!wrapEl || !showDrop) return;
    const observer = new ResizeObserver(positionDrop);
    observer.observe(wrapEl);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', positionDrop);
    viewport?.addEventListener('scroll', positionDrop);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener('resize', positionDrop);
      viewport?.removeEventListener('scroll', positionDrop);
    };
  });

  function openDrop() {
    recent = getSearchHistory();
    activeIndex = -1;
    positionDrop();
    open = true;
  }

  function closeDrop() {
    open = false;
    activeIndex = -1;
  }

  function finish() {
    closeDrop();
    inputEl?.blur();
  }

  function submit(tab: SearchTab = 'releases', by = 0, value = trimmed) {
    clearTimeout(searchTimer);
    clearTimeout(historyTimer);
    const q = value.trim();
    query = q;
    openSearchPage(q, tab, by);
    finish();
  }

  function choose(opt: Option) {
    if (opt.kind === 'scope') submit(opt.tab, opt.by);
    else if (opt.kind === 'by') submit('releases', opt.by);
    else submit('releases', 0, opt.value);
  }

  function removeRecent(value: string) {
    removeSearchHistory(value);
    recent = getSearchHistory();
    activeIndex = -1;
  }

  function clearRecent() {
    clearSearchHistory();
    recent = [];
    activeIndex = -1;
  }

  function onFocus() {
    focused = true;
    if (getPath() !== '/search') {
      (window as unknown as { __anixOpenSearchDock?: boolean }).__anixOpenSearchDock = true;
      navigate('/search');
      return;
    }
    openDrop();
  }

  function onBlur() {
    focused = false;
    closeDrop();
  }

  function scheduleSearch(event?: Event) {
    clearTimeout(searchTimer);
    clearTimeout(historyTimer);
    if (event instanceof InputEvent && event.isComposing) return;
    searchTimer = setTimeout(() => {
      if (getPath() !== '/search') return;
      const params = getSearchParams();
      const scope = params.get('tab');
      updateLiveSearch(query, isSearchTab(scope) ? scope : 'releases', Number(params.get('by')) || 0);
      closeDrop();
    }, LIVE_SEARCH_DELAY);
    historyTimer = setTimeout(() => {
      const params = getSearchParams();
      if (!trimmed || getPath() !== '/search' || params.get('q') !== trimmed) return;
      const scope = params.get('tab');
      const tab = isSearchTab(scope) ? scope : 'releases';
      addSearchHistory(trimmed, tab);
      recent = getSearchHistory();
    }, LIVE_SEARCH_HISTORY_DELAY);
  }

  function onInput(event: Event) {
    activeIndex = -1;
    if (!open) openDrop();
    scheduleSearch(event);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (open && options.length) closeDrop();
      else finish();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!options.length) return;
      e.preventDefault();
      if (!open) openDrop();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      activeIndex = (activeIndex + step + options.length + 1) % (options.length + 1);
      if (activeIndex === options.length) activeIndex = -1;
      void tick().then(() => {
        dropEl?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
      });
      return;
    }
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const opt = activeIndex >= 0 ? options[activeIndex] : null;
      if (opt) choose(opt);
      else submit();
    }
  }

  function clearQuery() {
    query = '';
    scheduleSearch();
    activeIndex = -1;
    inputEl?.focus();
  }

  /** Текст поля следует за страницей поиска; на других страницах — пусто. */
  function syncFromRoute(route?: string) {
    if (focused) return;
    let pathname = getPath();
    let params = getSearchParams();
    if (typeof route === 'string' && route.startsWith('/')) {
      const qi = route.indexOf('?');
      pathname = qi >= 0 ? route.slice(0, qi) : route;
      params = new URLSearchParams(qi >= 0 ? route.slice(qi + 1) : '');
      // detail без query — тот же маршрут, параметры уже в URL
      if (qi < 0 && pathname === getPath()) params = getSearchParams();
    }
    query = pathname === '/search' ? params.get('q') ?? '' : '';
  }

  /** Не терять фокус поля при клике по пунктам. */
  function keepFocus(e: MouseEvent) {
    e.preventDefault();
  }

  onMount(() => {
    syncFromRoute();
    const onOpen = async (e: Event) => {
      const q = (e as CustomEvent<{ q?: string }>).detail?.q;
      if (typeof q === 'string' && q) query = q;
      // Родитель сначала показывает строку и снимает inert с островка.
      await tick();
      inputEl?.focus();
      inputEl?.select();
    };
    const onNavigate = (e: Event) => {
      const detail = (e as CustomEvent<unknown>).detail;
      syncFromRoute(typeof detail === 'string' ? detail : undefined);
    };
    const onPop = () => {
      clearTimeout(searchTimer);
      clearTimeout(historyTimer);
      syncFromRoute();
    };
    const onResize = () => {
      if (open) positionDrop();
    };
    window.addEventListener('anix:openSearchIsland', onOpen as EventListener);
    window.addEventListener('anix:navigate', onNavigate);
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(searchTimer);
      clearTimeout(historyTimer);
      window.removeEventListener('anix:openSearchIsland', onOpen as EventListener);
      window.removeEventListener('anix:navigate', onNavigate);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
      window.removeEventListener('resize', onResize);
    };
  });
</script>

<div class="titlebar-island" class:titlebar-island--focused={focused} bind:this={wrapEl}>
  <form
    class="titlebar-island__field"
    role="search"
    onsubmit={(e) => {
      e.preventDefault();
      submit();
    }}
  >
    <span class="titlebar-island__field-icon" aria-hidden="true">{@html shellIconSearch(15)}</span>
    <input
      id="titlebar-search-input"
      class="titlebar-island__input"
      type="search"
      role="combobox"
      placeholder="Поиск тайтлов, коллекций, пользователей"
      autocomplete="off"
      spellcheck="false"
      aria-label="Поиск"
      aria-autocomplete="list"
      aria-expanded={showDrop}
      aria-controls={showDrop ? "titlebar-search-drop" : undefined}
      aria-activedescendant={showDrop && options[activeIndex] ? `titlebar-search-option-${activeIndex}` : undefined}
      bind:this={inputEl}
      bind:value={query}
      onfocus={onFocus}
      onblur={onBlur}
      oninput={onInput}
      oncompositionend={() => scheduleSearch()}
      onkeydown={onKeydown}
    />
    {#if trimmed}
      <button
        type="button"
        class="titlebar-island__clear"
        aria-label="Очистить"
        onmousedown={keepFocus}
        onclick={clearQuery}
      >
        {@html iconX(13)}
      </button>
    {:else if !focused}
      <kbd class="titlebar-island__kbd">
        {shortcutLabel('Ctrl+K')}
      </kbd>
    {/if}
    {#if $titlebarSearchFilterAction}
      {@const filterAct = $titlebarSearchFilterAction}
      <span class="titlebar-island__sep" aria-hidden="true"></span>
      <UiTooltip text={filterAct.label || 'Фильтры'}>
        <button
          type="button"
          class="titlebar-island__filter-btn"
          class:titlebar-island__filter-btn--active={filterAct.active}
          aria-label={filterAct.label || 'Фильтры'}
          aria-pressed={filterAct.active}
          onmousedown={(e) => e.preventDefault()}
          onclick={() => filterAct.onClick()}
        >
          {@html shellIconSliders(15)}
          {#if filterAct.hasFilters}
            <span class="titlebar-island__filter-dot" aria-hidden="true"></span>
          {/if}
        </button>
      </UiTooltip>
    {/if}
  </form>
</div>

{#if showDrop}
  <div
    id="titlebar-search-drop"
    class="titlebar-island__drop"
    role="listbox"
    aria-label="Подсказки поиска"
    tabindex="-1"
    style:--drop-top={`${dropTop}px`}
    style:left={`${dropLeft}px`}
    style:width={`${dropWidth}px`}
    bind:this={dropEl}
    use:portal={{ lock: false }}
    onmousedown={keepFocus}
    transition:fly={{ y: -4, duration: uiDuration(140), easing: cubicOut }}
  >
    {#if scopeOptions.length}
      <section class="titlebar-island__group" aria-label="Где искать">
        <h3 class="titlebar-island__group-title">Искать «{trimmed}»</h3>
        {#each scopeOptions as opt (opt)}
          {#if opt.kind === 'scope'}
            {@const i = indexOf(opt)}
            <button
              type="button"
              class="titlebar-island__row"
              class:titlebar-island__row--active={activeIndex === i}
              id={`titlebar-search-option-${i}`}
              tabindex="-1"
              role="option"
              aria-selected={activeIndex === i}
              data-active={activeIndex === i}
              onmouseenter={() => (activeIndex = i)}
              onclick={() => choose(opt)}
            >
              <span class="titlebar-island__row-icon" aria-hidden="true">{@html opt.icon}</span>
              <span class="titlebar-island__row-text">{opt.label}</span>
              {#if opt.hint}
                <span class="titlebar-island__row-hint">{opt.hint}</span>
              {/if}
              <span class="titlebar-island__row-go" aria-hidden="true">{@html iconArrowRight(14)}</span>
            </button>
          {/if}
        {/each}

        <div class="titlebar-island__by">
          <span class="titlebar-island__by-label">Тайтлы по</span>
          {#each byOptions as opt (opt)}
            {#if opt.kind === 'by'}
              {@const i = indexOf(opt)}
              <button
                type="button"
                class="titlebar-island__chip"
                class:titlebar-island__chip--active={activeIndex === i}
                id={`titlebar-search-option-${i}`}
                tabindex="-1"
                role="option"
                aria-selected={activeIndex === i}
                data-active={activeIndex === i}
                onmouseenter={() => (activeIndex = i)}
                onclick={() => choose(opt)}
              >{opt.label.toLowerCase()}</button>
            {/if}
          {/each}
        </div>
      </section>
    {/if}

    {#if historyOptions.length}
      <section class="titlebar-island__group" aria-label="Недавние запросы">
        <div class="titlebar-island__group-head">
          <h3 class="titlebar-island__group-title">Недавние</h3>
          {#if !trimmed}
            <button type="button" class="titlebar-island__group-action" onclick={clearRecent}>
              Очистить
            </button>
          {/if}
        </div>
        {#each historyOptions as opt (opt)}
          {#if opt.kind === 'history'}
            {@const i = indexOf(opt)}
            <div
              class="titlebar-island__row titlebar-island__row--history"
              class:titlebar-island__row--active={activeIndex === i}
              data-active={activeIndex === i}
              role="presentation"
              onmouseenter={() => (activeIndex = i)}
            >
              <button
                type="button"
                class="titlebar-island__row-main"
                id={`titlebar-search-option-${i}`}
                tabindex="-1"
                role="option"
                aria-selected={activeIndex === i}
                onclick={() => choose(opt)}
              >
                <span class="titlebar-island__row-icon" aria-hidden="true">{@html iconClock(15)}</span>
                <span class="titlebar-island__row-text">{opt.value}</span>
              </button>
              <button
                type="button"
                class="titlebar-island__row-remove"
                aria-label="Удалить из истории"
                onclick={() => removeRecent(opt.value)}
              >
                {@html iconX(13)}
              </button>
            </div>
          {/if}
        {/each}
      </section>
    {/if}
  </div>
{/if}
