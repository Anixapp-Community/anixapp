<script lang="ts">
  import UiSearchField from '../uikit-v3/UiSearchField.svelte';
  import UiButton from '../uikit-v3/UiButton.svelte';
  import UiIconButton from '../uikit-v3/UiIconButton.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../uikit-v3/UiPopupMenu.svelte';
  import {
    iconSearch,
    iconX,
    iconArrowUpDown,
    iconSlidersHorizontal,
    iconShuffle,
    iconChevronDown,
  } from '../uikit-v3/icons';
  import { BOOKMARK_SORT_OPTIONS, type BookmarkSortOption } from '../../constants/bookmarkSort';
  import { BOOKMARK_ANNOUNCE_FILTERS, bookmarkAnnounceFilterLabel } from '../../constants/bookmarkFilter';

  type Props = {
    /** Телефон и планшет: поле поиска стоит в верхней панели приложения. */
    hideSearch?: boolean;
    searchPlaceholder: string;
    searchValue: string;
    onSearchInput: (e: Event) => void;
    onSearchClear: () => void;
    /** Сортировка и случайный тайтл — только у списков релизов */
    showListControls: boolean;
    /** Фильтр анонсов — статусные списки и избранное */
    showFilter: boolean;
    sort: number;
    filter: number;
    randomDisabled: boolean;
    /** Свой набор сортировок (например, для «Оценок»); подпись кнопки — desc пункта */
    sortOptions?: readonly BookmarkSortOption[];
    showRandom?: boolean;
    /** Вместо кнопок на вкладках без них (телефон): строка остаётся, список не прыгает */
    note?: string;
    onSortChange: (sort: number) => void;
    onFilterChange: (filter: number) => void;
    onRandom: () => void;
  };

  let {
    hideSearch = false,
    searchPlaceholder,
    searchValue,
    onSearchInput,
    onSearchClear,
    showListControls,
    showFilter,
    sort,
    filter,
    randomDisabled,
    sortOptions,
    showRandom = true,
    note = '',
    onSortChange,
    onFilterChange,
    onRandom,
  }: Props = $props();

  type MenuKind = 'sort' | 'filter';
  let menu = $state<MenuKind | null>(null);
  let menuX = $state(0);
  let menuY = $state(0);
  let menuAnchor = $state<HTMLElement | null>(null);

  const options = $derived<readonly BookmarkSortOption[]>(sortOptions ?? BOOKMARK_SORT_OPTIONS);
  const sortMeta = $derived(options.find((o) => o.value === sort) ?? options[0]);
  /** Короткая подпись направления для кнопки — полная видна в меню */
  const SORT_SHORT: Record<number, string> = {
    1: 'новые', 2: 'старые', 3: 'новые', 4: 'старые', 5: 'А–Я', 6: 'Я–А', 7: 'высокий', 8: 'низкий',
  };
  const sortLabel = $derived(
    sortOptions ? sortMeta.desc : `${sortMeta.label} · ${SORT_SHORT[sortMeta.value] ?? ''}`,
  );

  // Группы как в Anixart: «По добавлению» → новые/старые и т.д.
  const sortItems = $derived.by((): UiPopupMenuItem[] => {
    const out: UiPopupMenuItem[] = [];
    let prev = '';
    for (const o of options) {
      if (o.label !== prev) {
        out.push({ id: `label:${o.label}`, label: o.label, type: 'label', dividerBefore: out.length > 0 });
        prev = o.label;
      }
      out.push({ id: `sort:${o.value}`, label: o.desc, type: 'radio', checked: o.value === sort, keepOpen: false });
    }
    return out;
  });

  const filterItems = $derived<UiPopupMenuItem[]>(
    BOOKMARK_ANNOUNCE_FILTERS.map((o) => ({
      id: `filter:${o.value}`,
      label: o.label,
      type: 'radio',
      checked: o.value === filter,
      keepOpen: false,
    })),
  );

  function openMenu(kind: MenuKind, e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    if (menu === kind) {
      menu = null;
      return;
    }
    const rect = el.getBoundingClientRect();
    menuX = (rect.left + rect.right) / 2;
    menuY = (rect.top + rect.bottom) / 2;
    menuAnchor = el;
    menu = kind;
  }

  function onSelect(id: string) {
    const [kind, raw] = id.split(':');
    const value = Number(raw);
    if (kind === 'sort') onSortChange(value);
    else if (kind === 'filter') onFilterChange(value);
  }

  function onSearchKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && searchValue) {
      e.preventDefault();
      onSearchClear();
    }
  }
</script>

<div class="bm-tools" role="toolbar" aria-label="Действия списка">
  {#if !hideSearch}
  <div class="bm-tools__search">
    <UiSearchField
      size="md"
      type="search"
      label={searchPlaceholder}
      value={searchValue}
      autocomplete="off"
      spellcheck={false}
      oninput={onSearchInput}
      onkeydown={onSearchKeydown}
    >
      {#snippet icon()}{@html iconSearch(16)}{/snippet}
    </UiSearchField>
    {#if searchValue}
      <button type="button" class="bm-tools__clear" aria-label="Очистить поиск" onclick={onSearchClear}>
        {@html iconX(14)}
      </button>
    {/if}
  </div>
  {/if}

  {#if hideSearch && !showListControls && note}
    <span class="bm-tools__note">{note}</span>
  {/if}

  {#if showListControls}
    <UiButton
      size="md"
      label={sortLabel}
      class="bm-tools__menu-btn"
      ariaHaspopup="menu"
      ariaExpanded={menu === 'sort'}
      onclick={(e) => openMenu('sort', e)}
    >
      {#snippet icon()}{@html iconArrowUpDown(16)}{/snippet}
      {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
    </UiButton>

    {#if showFilter}
      <UiButton
        size="md"
        label={bookmarkAnnounceFilterLabel(filter)}
        class="bm-tools__menu-btn {filter !== 0 ? 'bm-tools__menu-btn--active' : ''}"
        ariaHaspopup="menu"
        ariaExpanded={menu === 'filter'}
        onclick={(e) => openMenu('filter', e)}
      >
        {#snippet icon()}{@html iconSlidersHorizontal(16)}{/snippet}
        {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
      </UiButton>
    {/if}

    {#if showRandom}
      <UiIconButton size="md" label="Случайный тайтл из списка" disabled={randomDisabled} onclick={onRandom}>
        {@html iconShuffle(16)}
      </UiIconButton>
    {/if}
  {/if}
</div>

<UiPopupMenu
  open={menu !== null}
  x={menuX}
  y={menuY}
  placement="anchor"
  dropdown
  anchor={menuAnchor}
  items={menu === 'sort' ? sortItems : filterItems}
  onClose={() => (menu = null)}
  {onSelect}
/>
