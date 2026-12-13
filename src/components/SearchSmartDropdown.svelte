<script lang="ts">
  import { fly, slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { portal } from '../actions/portal';
  import { uiv2CustomScroll } from '../actions/uiv2CustomScroll';
  import { ALL_GENRES, STUDIOS } from '../data/filterOptions';
  import { RELEASE_SEARCH_BY_OPTIONS, type SearchTab } from '../search-controller';
  import { searchCatalog } from '../services/catalog-search';
  import type { SearchHistoryEntry } from '../utils/search-history';
  import {
    iconChevronDown,
    iconClock,
    iconFilm,
    iconTags,
    iconX,
  } from './icons';
  import { shellIconSearch, shellIconSliders } from './shell-icons';

  interface PhraseSuggestion {
    text: string;
    kind: 'query' | 'genre' | 'studio';
  }

  type NavItem =
    | { kind: 'history'; entry: SearchHistoryEntry }
    | { kind: 'phrase'; suggestion: PhraseSuggestion };

  interface Props {
    open: boolean;
    query: string;
    activeTab: SearchTab;
    searchBy?: number;
    history: SearchHistoryEntry[];
    onSelectHistory: (entry: SearchHistoryEntry) => void;
    onRemoveHistory: (entry: SearchHistoryEntry) => void;
    onClearHistory: () => void;
    onSelectQuery: (q: string, by?: number) => void;
    onSelectGenre: (genre: string) => void;
    onSuggestionChange?: (ghost: string) => void;
  }

  let {
    open,
    query,
    activeTab,
    searchBy = 0,
    history,
    onSelectHistory,
    onRemoveHistory,
    onClearHistory,
    onSelectQuery,
    onSelectGenre,
    onSuggestionChange,
  }: Props = $props();

  const COLLAPSED_HISTORY_LIMIT = 4;

  let dropTop = $state(50);
  let dropLeft = $state(0);
  let dropWidth = $state(480);
  let dropBg = $state('');
  let activeIndex = $state(-1);
  let historyExpanded = $state(false);

  let remotePhrases = $state<string[]>([]);
  let fetching = $state(false);
  let fetchSeq = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const trimmed = $derived(query.trim());
  const needle = $derived(trimmed.toLocaleLowerCase('ru-RU'));

  const canExpandHistory = $derived(!needle && history.length > COLLAPSED_HISTORY_LIMIT);

  const matchingHistory = $derived.by(() => {
    if (!needle) {
      return historyExpanded ? history : history.slice(0, COLLAPSED_HISTORY_LIMIT);
    }
    return history
      .filter((h) => h.query.toLocaleLowerCase('ru-RU').includes(needle))
      .slice(0, 3);
  });

  const matchingGenres = $derived.by(() => {
    if (activeTab !== 'releases' || needle.length < 2) return [];
    return ALL_GENRES
      .filter((g) => g.toLocaleLowerCase('ru-RU').includes(needle))
      .slice(0, 3);
  });

  const matchingStudios = $derived.by(() => {
    if (activeTab !== 'releases' || needle.length < 2) return [];
    return STUDIOS
      .filter((s) => s.toLocaleLowerCase('ru-RU').includes(needle))
      .slice(0, 2);
  });

  /** Чистые дедуплицированные фразы-подсказки (сначала совпадения по префиксу). */
  const phraseSuggestions = $derived.by((): PhraseSuggestion[] => {
    if (!trimmed) return [];
    const seen = new Set<string>([needle]);
    for (const h of matchingHistory) {
      if (h.query) seen.add(h.query.toLocaleLowerCase('ru-RU'));
    }

    const prefixMatches: PhraseSuggestion[] = [];
    const otherMatches: PhraseSuggestion[] = [];

    const push = (rawText: string, kind: PhraseSuggestion['kind']) => {
      const text = rawText.trim();
      if (!text) return;
      const lower = text.toLocaleLowerCase('ru-RU');
      if (seen.has(lower)) return;
      seen.add(lower);
      if (lower.startsWith(needle)) prefixMatches.push({ text, kind });
      else otherMatches.push({ text, kind });
    };

    for (const p of remotePhrases) push(p, 'query');
    if (activeTab === 'releases') {
      for (const g of matchingGenres) push(cap(g), 'genre');
      for (const s of matchingStudios) push(s, 'studio');
    }

    return [...prefixMatches, ...otherMatches].slice(0, 6);
  });

  /** Главная подсказка для инлайн-автозаполнения в строке поиска (Tab). */
  const defaultGhostSuggestion = $derived.by((): string => {
    if (!open || !trimmed) return '';
    const histPrefix = matchingHistory.find(
      (h) => h.query && h.query.toLocaleLowerCase('ru-RU').startsWith(needle) && h.query.length > trimmed.length,
    );
    if (histPrefix) return histPrefix.query;

    const phrasePrefix = phraseSuggestions.find(
      (s) => s.text.toLocaleLowerCase('ru-RU').startsWith(needle) && s.text.length > trimmed.length,
    );
    if (phrasePrefix) return phrasePrefix.text;

    const firstFix = phraseSuggestions.find((s) => s.kind === 'query');
    return firstFix?.text ?? '';
  });

  const navItems = $derived.by((): NavItem[] => {
    const out: NavItem[] = [];
    for (const entry of matchingHistory) out.push({ kind: 'history', entry });
    for (const suggestion of phraseSuggestions) out.push({ kind: 'phrase', suggestion });
    return out;
  });

  /** Если пользователь выбрал пункт стрелками ↑/↓ — автозаполнение и бейдж Tab переходят на него. */
  const activeGhostSuggestion = $derived.by((): string => {
    if (!open) return '';
    if (activeIndex >= 0 && activeIndex < navItems.length) {
      const item = navItems[activeIndex];
      return item.kind === 'history' ? item.entry.query : item.suggestion.text;
    }
    return defaultGhostSuggestion;
  });

  $effect(() => {
    onSuggestionChange?.(activeGhostSuggestion);
  });

  const hasContent = $derived(
    matchingHistory.length > 0
    || phraseSuggestions.length > 0
    || fetching,
  );

  function syncWithIsland() {
    const island = document.querySelector('.titlebar__dynamic-island') as HTMLElement | null;
    const vw = document.documentElement.clientWidth;
    if (island) {
      const rect = island.getBoundingClientRect();
      dropWidth = Math.round(rect.width);
      dropLeft = Math.round(rect.left);
      dropTop = Math.round(rect.bottom + 6);
      const bg = getComputedStyle(island).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        dropBg = bg;
      }
    } else {
      const w = Math.min(496, vw - 24);
      dropWidth = w;
      dropLeft = Math.round((vw - w) / 2);
      dropTop = 50;
    }
  }

  $effect(() => {
    if (!open) {
      historyExpanded = false;
      return;
    }
    syncWithIsland();
    const island = document.querySelector('.titlebar__dynamic-island') as HTMLElement | null;
    const ro = island && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => syncWithIsland())
      : null;
    if (island && ro) ro.observe(island);
    const onResize = () => syncWithIsland();
    window.addEventListener('resize', onResize);
    // Доп. замер после завершения width-transition островка
    const t = setTimeout(syncWithIsland, 240);
    return () => {
      clearTimeout(t);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  });

  $effect(() => {
    const q = trimmed;
    const curTab = activeTab;
    const by = searchBy;
    const isOpen = open;
    activeIndex = -1;
    if (q) historyExpanded = false;

    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    if (!isOpen || !q) {
      fetchSeq += 1;
      remotePhrases = [];
      fetching = false;
      return;
    }

    const seq = ++fetchSeq;
    fetching = true;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void runAutocomplete(q, curTab, by, seq);
    }, 130);

    return () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    };
  });

  function extractCleanPhrases(titles: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of titles) {
      const clean = raw.trim();
      if (!clean) continue;
      const base = clean.split(/[:—–]/)[0]?.trim();
      if (base && base.length >= 3 && base.length < clean.length) {
        const baseKey = base.toLocaleLowerCase('ru-RU');
        if (!seen.has(baseKey)) {
          seen.add(baseKey);
          out.push(base);
        }
      }
      const key = clean.toLocaleLowerCase('ru-RU');
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
    return out;
  }

  async function runAutocomplete(q: string, curTab: SearchTab, by: number, seq: number) {
    try {
      if (curTab === 'releases') {
        const res = await searchCatalog(q, { by, limit: 8 });
        if (seq !== fetchSeq) return;
        const rawTitles = (res?.hits ?? [])
          .map((h) => h.card.titleRu || h.card.titleEn || '')
          .filter(Boolean);
        remotePhrases = extractCleanPhrases(rawTitles);
      } else if (curTab === 'collections') {
        const data = (await window.anixApi?.search?.collections(q, 0)) as { content?: Record<string, unknown>[] } | null;
        if (seq !== fetchSeq) return;
        const rows = Array.isArray(data?.content) ? data.content : [];
        remotePhrases = extractCleanPhrases(rows.slice(0, 8).map((r) => String(r.title ?? '')));
      } else {
        const data = (await window.anixApi?.search?.profiles(q, 0)) as { content?: Record<string, unknown>[] } | null;
        if (seq !== fetchSeq) return;
        const rows = Array.isArray(data?.content) ? data.content : [];
        remotePhrases = rows
          .slice(0, 8)
          .map((r) => String(r.login ?? '').trim())
          .filter(Boolean);
      }
    } catch {
      if (seq !== fetchSeq) return;
      remotePhrases = [];
    } finally {
      if (seq === fetchSeq) fetching = false;
    }
  }

  export function moveSelection(dir: 1 | -1) {
    const len = navItems.length;
    if (len === 0) return;
    if (activeIndex < 0) {
      activeIndex = dir === 1 ? 0 : len - 1;
    } else {
      activeIndex = (activeIndex + dir + len) % len;
    }
  }

  export function activateSelection(): boolean {
    if (activeIndex < 0 || activeIndex >= navItems.length) return false;
    const item = navItems[activeIndex];
    if (item.kind === 'history') {
      onSelectHistory(item.entry);
    } else if (item.suggestion.kind === 'genre') {
      onSelectGenre(item.suggestion.text.toLocaleLowerCase('ru-RU'));
    } else if (item.suggestion.kind === 'studio') {
      onSelectQuery(item.suggestion.text, 1);
    } else {
      onSelectQuery(item.suggestion.text, searchBy);
    }
    return true;
  }

  function applySuggestion(s: PhraseSuggestion) {
    if (s.kind === 'genre') onSelectGenre(s.text.toLocaleLowerCase('ru-RU'));
    else if (s.kind === 'studio') onSelectQuery(s.text, 1);
    else onSelectQuery(s.text, searchBy);
  }

  function filterPills(entry: SearchHistoryEntry): string[] {
    const pills: string[] = [];
    if (entry.searchBy && entry.searchBy > 0) {
      const lbl = RELEASE_SEARCH_BY_OPTIONS.find((o) => Number(o.value) === entry.searchBy)?.label;
      if (lbl) pills.push(`по полю «${lbl.toLowerCase()}»`);
    }
    if (entry.filterSummary) {
      for (const part of entry.filterSummary.split(' · ')) {
        const clean = part.trim();
        if (clean) pills.push(clean);
      }
    }
    return pills.slice(0, 4);
  }

  function navIndexOfHistory(entry: SearchHistoryEntry): number {
    const key = `${entry.query}|${entry.filterSummary ?? ''}|${entry.searchBy ?? 0}`;
    return navItems.findIndex(
      (it) => it.kind === 'history' && `${it.entry.query}|${it.entry.filterSummary ?? ''}|${it.entry.searchBy ?? 0}` === key,
    );
  }

  function navIndexOfPhrase(text: string): number {
    return navItems.findIndex((it) => it.kind === 'phrase' && it.suggestion.text === text);
  }

  function splitHighlight(text: string): { before: string; match: string; after: string } {
    if (!needle) return { before: text, match: '', after: '' };
    const idx = text.toLocaleLowerCase('ru-RU').indexOf(needle);
    if (idx < 0) return { before: '', match: '', after: text };
    return {
      before: text.slice(0, idx),
      match: text.slice(idx, idx + trimmed.length),
      after: text.slice(idx + trimmed.length),
    };
  }

  function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
</script>

{#if open && hasContent}
  <div
    class="search-smart-drop"
    class:search-smart-drop--expanded={historyExpanded}
    use:portal
    style={`top:${dropTop}px;left:${dropLeft}px;width:${dropWidth}px;${dropBg ? `background:${dropBg};` : ''}`}
    role="listbox"
    tabindex="-1"
    aria-label="Подсказки и история поиска"
    onpointerdown={(e) => e.preventDefault()}
    in:fly={{ y: -8, duration: 200, easing: cubicOut }}
    out:fly={{ y: -6, duration: 150, easing: cubicOut }}
  >
    {#if matchingHistory.length > 0}
      <div class="search-smart-drop__section" transition:slide={{ duration: 180, easing: cubicOut }}>
        <div class="search-smart-drop__head">
          <span class="search-smart-drop__label">{trimmed ? 'Из истории' : 'История поиска'}</span>
          {#if !trimmed}
            <button
              type="button"
              class="search-smart-drop__clear-all"
              onclick={onClearHistory}
            >Очистить</button>
          {/if}
        </div>
        <div
          class="search-smart-drop__scroll uiv2-scroll-area uiv2-scroll-area--y"
          class:search-smart-drop__scroll--expanded={historyExpanded}
          use:uiv2CustomScroll={{ axis: 'y', viewportSelector: '.search-smart-drop__scroll-viewport' }}
        >
          <div class="search-smart-drop__scroll-viewport uiv2-scroll-area__viewport" data-uiv2-scroll>
            <div class="search-smart-drop__list">
              {#each matchingHistory as entry (`${entry.query}|${entry.filterSummary ?? ''}|${entry.searchBy ?? 0}`)}
                {@const pills = filterPills(entry)}
                {@const idx = navIndexOfHistory(entry)}
                {@const isGhost = activeIndex >= 0
                  ? idx === activeIndex
                  : (!!activeGhostSuggestion && entry.query === activeGhostSuggestion)}
                <div
                  class="search-smart-drop__row"
                  class:search-smart-drop__row--active={idx === activeIndex}
                  role="option"
                  aria-selected={idx === activeIndex}
                  tabindex="-1"
                  onpointerenter={() => { activeIndex = idx; }}
                  onclick={() => onSelectHistory(entry)}
                  onkeydown={(e) => { if (e.key === 'Enter') onSelectHistory(entry); }}
                  transition:slide={{ duration: 170, easing: cubicOut }}
                >
                  <span class="search-smart-drop__ico" aria-hidden="true">{@html iconClock(14)}</span>
                  <div class="search-smart-drop__main">
                    <span class="search-smart-drop__title">
                      {entry.query || 'Каталог по фильтрам'}
                    </span>
                    {#if pills.length > 0}
                      <div class="search-smart-drop__pills">
                        <span class="search-smart-drop__pills-ic" aria-hidden="true">{@html shellIconSliders(11)}</span>
                        {#each pills as p (p)}
                          <span class="search-smart-drop__pill">{p}</span>
                        {/each}
                      </div>
                    {/if}
                  </div>
                  {#if isGhost}
                    <kbd class="search-smart-drop__kbd">Tab</kbd>
                  {/if}
                  <button
                    type="button"
                    class="search-smart-drop__del"
                    aria-label="Удалить из истории"
                    onclick={(e) => {
                      e.stopPropagation();
                      onRemoveHistory(entry);
                    }}
                  >{@html iconX(13)}</button>
                </div>
              {/each}
            </div>
          </div>
          <div class="uiv2-scroll-area__v-track" aria-hidden="true">
            <div class="uiv2-scroll-area__v-thumb"></div>
          </div>
        </div>

        {#if canExpandHistory}
          <button
            type="button"
            class="search-smart-drop__expand"
            aria-expanded={historyExpanded}
            onclick={() => { historyExpanded = !historyExpanded; }}
          >
            <span>
              {historyExpanded
                ? 'Свернуть историю'
                : `Показать всю историю (${history.length})`}
            </span>
            <span
              class="search-smart-drop__expand-chev"
              class:search-smart-drop__expand-chev--up={historyExpanded}
              aria-hidden="true"
            >{@html iconChevronDown(14)}</span>
          </button>
        {/if}
      </div>
    {/if}

    {#if trimmed && (phraseSuggestions.length > 0 || fetching)}
      <div class="search-smart-drop__section" transition:slide={{ duration: 180, easing: cubicOut }}>
        <div class="search-smart-drop__head">
          <span class="search-smart-drop__label">Подсказки</span>
          {#if fetching}
            <span class="search-smart-drop__spinner" aria-hidden="true"></span>
          {/if}
        </div>

        {#if phraseSuggestions.length > 0}
          <div class="search-smart-drop__list">
            {#each phraseSuggestions as s (s.text)}
              {@const idx = navIndexOfPhrase(s.text)}
              {@const parts = splitHighlight(s.text)}
              {@const isGhost = activeIndex >= 0
                ? idx === activeIndex
                : (!!activeGhostSuggestion && s.text === activeGhostSuggestion)}
              <div
                class="search-smart-drop__row"
                class:search-smart-drop__row--active={idx === activeIndex}
                role="option"
                aria-selected={idx === activeIndex}
                tabindex="-1"
                onpointerenter={() => { activeIndex = idx; }}
                onclick={() => applySuggestion(s)}
                onkeydown={(e) => { if (e.key === 'Enter') applySuggestion(s); }}
              >
                <span class="search-smart-drop__ico" aria-hidden="true">
                  {#if s.kind === 'genre'}
                    {@html iconTags(14)}
                  {:else if s.kind === 'studio'}
                    {@html iconFilm(14)}
                  {:else}
                    {@html shellIconSearch(14)}
                  {/if}
                </span>
                <div class="search-smart-drop__main">
                  <span class="search-smart-drop__phrase">
                    {#if parts.match}
                      <span class="search-smart-drop__phrase-match">{parts.before}{parts.match}</span><span class="search-smart-drop__phrase-rest">{parts.after}</span>
                    {:else}
                      <span class="search-smart-drop__phrase-rest">{s.text}</span>
                    {/if}
                  </span>
                </div>
                {#if s.kind === 'genre'}
                  <span class="search-smart-drop__tag">жанр</span>
                {:else if s.kind === 'studio'}
                  <span class="search-smart-drop__tag">студия</span>
                {/if}
                {#if isGhost}
                  <kbd class="search-smart-drop__kbd">Tab</kbd>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}
