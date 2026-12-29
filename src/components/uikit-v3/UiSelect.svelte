<script lang="ts" module>
  export type UiSelectOption = import('./types').UiSelectOption;
  export type UiSelectStatus = import('./types').UiSelectStatus;
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import { scale, slide } from 'svelte/transition';
  import { cubicIn, cubicOut, quintOut } from 'svelte/easing';
  import { revealFilterList } from '../../utils/revealFilterList';
  import { uiDuration } from '../../utils/ui-motion';
  import { portal } from '../../actions/portal';
  import { scaledRect, shellViewport } from '../../utils/shell-viewport';
  import { uiCustomScroll } from '../../actions/uiCustomScroll';
  import { iconArrowUpDown, iconCheck, iconChevronDown } from './icons';

  type Props = {
    label?: string;
    description?: string;
    placeholder?: string;
    options?: UiSelectOption[];
    value?: string | null;
    disabled?: boolean;
    id?: string;
    class?: string;
    /** Доп. класс списка вариантов */
    panelClass?: string;
    /** Компактный триггер — только иконка (тулбары) */
    compact?: boolean;
    /** Крупный заголовок без рамки (сортировка ленты как на Android). */
    appearance?: 'default' | 'title' | 'row';
    listPlacement?: 'inline' | 'overlay';
    showSelectedDetails?: boolean;
    /** Доступное имя, если нет видимого label */
    ariaLabel?: string;
    onChange?: (value: string) => void;
  };

  let {
    label,
    description,
    placeholder = 'Выберите…',
    options = [],
    value = $bindable(null),
    disabled = false,
    id = `ui-select-${Math.random().toString(36).slice(2, 9)}`,
    class: className = '',
    panelClass = '',
    compact = false,
    appearance = 'default',
    listPlacement,
    showSelectedDetails = true,
    ariaLabel,
    onChange,
  }: Props = $props();

  const isTitle = $derived(appearance === 'title');
  const isRow = $derived(appearance === 'row' && !compact);
  const isInline = $derived(listPlacement ? listPlacement === 'inline' : isRow);

  const GAP = 8;
  const EDGE = 10;

  let triggerEl = $state<HTMLButtonElement | null>(null);
  let panelEl = $state<HTMLDivElement | null>(null);
  let open = $state(false);
  let panelLeft = $state(0);
  let panelTop = $state(0);
  let panelWidth = $state(0);
  let panelMaxHeight = $state(264);
  let openDown = $state(true);
  let overlayFromRight = $state(false);
  let originY = $state('0%');

  const selected = $derived(options.find((o) => o.value === value) ?? null);
  const listboxId = $derived(`${id}-listbox`);
  const showLeading = $derived(options.some((o) => o.status || o.icon));
  const compactTitle = $derived(
    selected?.desc ? `${selected.label} · ${selected.desc}` : (selected?.label ?? placeholder),
  );

  function animateOverlayList(node: HTMLElement, { closing = false } = {}) {
    if (listPlacement === 'overlay') return revealFilterList(node, { upward: !openDown, fromRight: overlayFromRight, closing });
    return scale(node, { duration: uiDuration(200), start: 0.97, easing: cubicOut });
  }

  function animateInlineList(node: HTMLElement, { closing = false } = {}) {
    const layout = slide(node, {
      duration: uiDuration(closing ? 150 : 260),
      easing: closing ? cubicIn : quintOut,
    });

    return {
      ...layout,
      css: (progress: number, remaining: number) =>
        `${layout.css?.(progress, remaining) ?? ''}opacity:${progress ** 2};transform:translateY(${-5 * remaining}px);`,
    };
  }

  function isTriggerVisible(): boolean {
    if (!triggerEl) return false;
    const { z, width, height } = shellViewport();
    const r = scaledRect(triggerEl, z);
    return r.bottom > 0 && r.top < height && r.right > 0 && r.left < width;
  }

  function positionOverlay(trigger: HTMLElement) {
    const { z, width, height, fullHeight } = shellViewport();
    const rect = scaledRect(trigger, z);
    const below = height - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    openDown = below >= above;
    originY = openDown ? '0%' : '100%';
    panelMaxHeight = Math.max(0, openDown ? below : above);
    panelWidth = Math.min(width - EDGE * 2, Math.max(rect.width, 240));
    overlayFromRight = rect.left > width - rect.right;
    const left = overlayFromRight ? rect.right - panelWidth : rect.left;
    panelLeft = Math.max(EDGE, Math.min(left, width - EDGE - panelWidth));
    // Upward overlays use bottom relative to the physical viewport, not the content area.
    panelTop = openDown ? rect.bottom + GAP : fullHeight - rect.top + GAP;
  }

  async function updatePanelPosition() {
    await tick();
    if (!triggerEl || !panelEl) return;
    if (listPlacement === 'overlay') {
      positionOverlay(triggerEl);
      return;
    }
    const { z, width, height } = shellViewport();
    const rect = scaledRect(triggerEl, z);
    panelWidth = compact || isTitle ? 0 : rect.width;

    const spaceBelow = height - rect.bottom - GAP - EDGE;
    const spaceAbove = rect.top - GAP - EDGE;
    // Предпочитаем вниз, чтобы панель реже накрывала поля выше (поиск)
    const listEl = panelEl.querySelector<HTMLElement>('.ui-select__list');
    const need = Math.min(listEl?.scrollHeight || panelEl.scrollHeight || 180, 260);
    openDown = spaceBelow >= Math.min(need, 140) || spaceBelow >= spaceAbove;
    originY = openDown ? '0%' : '100%';
    panelMaxHeight = Math.max(0, openDown ? spaceBelow : spaceAbove);
    await tick();
    if (!panelEl) return;
    const left = compact ? rect.right - panelEl.offsetWidth : rect.left;
    panelLeft = Math.max(EDGE, Math.min(left, width - EDGE - panelEl.offsetWidth));
    panelTop = Math.max(EDGE, openDown ? rect.bottom + GAP : rect.top - GAP - panelEl.offsetHeight);
  }

  async function openPanel() {
    if (disabled || open) return;
    if (listPlacement === 'overlay' && triggerEl) positionOverlay(triggerEl);
    open = true;
    if (isInline) return;
    await tick();
    await updatePanelPosition();
    requestAnimationFrame(() => updatePanelPosition());
  }

  function closePanel() {
    open = false;
  }

  function togglePanel(e: MouseEvent) {
    e.stopPropagation();
    if (disabled) return;
    if (open) closePanel();
    else openPanel();
  }

  function selectOption(opt: UiSelectOption) {
    if (opt.disabled) return;
    value = opt.value;
    onChange?.(opt.value);
    closePanel();
    if (isRow || import.meta.env.VITE_TV_MODE === '1') triggerEl?.focus({ preventScroll: true });
  }

  function onOverlayClick(e: MouseEvent) {
    if (e.target === e.currentTarget) closePanel();
  }

  function onDocumentClick(e: MouseEvent) {
    const target = e.target as Node;
    if (triggerEl?.contains(target) || panelEl?.contains(target)) return;
    closePanel();
  }

  function onDocumentKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      closePanel();
      triggerEl?.focus();
    }
  }

  function onScrollOrResize(e: Event) {
    if (!open) return;
    // Своя прокрутка списка положение панели не меняет; пересчёт на каждый шаг заставлял её дёргаться
    if (e.target instanceof Node && panelEl?.contains(e.target)) return;
    if (!isTriggerVisible()) {
      closePanel();
      return;
    }
    updatePanelPosition();
  }

  $effect(() => {
    if (!open) return;
    const floating = !isInline;
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('keydown', onDocumentKeydown, true);
    if (floating) {
      window.addEventListener('scroll', onScrollOrResize, true);
      window.addEventListener('resize', onScrollOrResize);
    }
    return () => {
      document.removeEventListener('click', onDocumentClick, true);
      document.removeEventListener('keydown', onDocumentKeydown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  });
</script>

{#snippet optionList()}
  <div
    class="ui-select__scroll ui-scroll-area ui-scroll-area--y"
    use:uiCustomScroll={{ axis: 'y', viewportSelector: '.ui-select__list' }}
  >
    <ul class="ui-select__list ui-scroll-area__viewport" data-ui-scroll>
      {#each options as opt (opt.value)}
        <li class="ui-select__item">
          <button
            type="button"
            class="ui-select__option"
            class:ui-select__option--selected={value === opt.value}
            class:ui-select__option--disabled={opt.disabled}
            class:ui-select__option--with-desc={!!opt.desc || !!opt.warning}
            role="option"
            aria-selected={value === opt.value}
            disabled={opt.disabled}
            onclick={() => selectOption(opt)}
          >
            {#if showLeading}
              <span class="ui-select__option-leading">
                {#if opt.status}
                  <span class="ui-status-dot ui-status-dot--{opt.status}" aria-hidden="true"></span>
                {/if}
                {#if opt.icon}
                  <span class="ui-select__option-icon">{@html opt.icon}</span>
                {/if}
              </span>
            {/if}
            <span class="ui-select__option-body">
              <span class="ui-select__option-label">{opt.label}</span>
              {#if opt.desc}
                <span class="ui-select__option-desc">{opt.desc}</span>
              {/if}
              {#if opt.warning}
                <span class="ui-select__option-warning">{opt.warning}</span>
              {/if}
            </span>
            <span class="ui-select__option-trailing">
              {#if value !== opt.value && opt.hint}
                <span class="ui-select__option-hint">{opt.hint}</span>
              {/if}
              {#if value === opt.value}
                <span class="ui-select__option-check" aria-hidden="true">
                  {@html iconCheck(16)}
                </span>
              {/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
    <div class="ui-scroll-area__v-track" aria-hidden="true">
      <div class="ui-scroll-area__v-thumb"></div>
    </div>
  </div>
{/snippet}

<div data-ukv3="UiSelect"
  class="ui-select {className}"
  class:ui-select--disabled={disabled}
  class:ui-select--open={open}
  class:ui-select--compact={compact}
  class:ui-select--title={isTitle}
  class:ui-select--row={isRow}
>
  {#if label && !compact && !isRow}
    <label class="ui-select__label" for="{id}-trigger">{label}</label>
  {/if}

  <div class="ui-select__field">
    <button
      bind:this={triggerEl}
      id="{id}-trigger"
      type="button"
      class="ui-select__trigger"
      class:ui-select__trigger--with-desc={showSelectedDetails && !!selected?.desc && !compact}
      class:ui-select__trigger--compact={compact}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listboxId : undefined}
      aria-label={isRow && (ariaLabel || label)
        ? `${ariaLabel || label}, ${selected?.label ?? placeholder}`
        : ariaLabel ?? (compact ? compactTitle : undefined)}
      aria-describedby={isRow && description ? `${id}-description` : undefined}
      title={compact ? compactTitle : undefined}
      {disabled}
      onclick={togglePanel}
    >
      {#if compact}
        <span class="ui-select__compact-icon" aria-hidden="true">
          {@html iconArrowUpDown(18)}
        </span>
      {:else}
        {#if isRow && label}
          <span class="ui-select__row-copy">
            <span class="ui-select__row-label">{label}</span>
            {#if description}<span id="{id}-description" class="ui-select__row-description">{description}</span>{/if}
          </span>
        {/if}
        <span class="ui-select__value">
          {#if selected}
            <span class="ui-select__value-main">
              {#if showSelectedDetails && (selected.status || selected.icon)}
                <span class="ui-select__value-leading">
                  {#if selected.status}
                    <span class="ui-status-dot ui-status-dot--{selected.status}" aria-hidden="true"></span>
                  {/if}
                  {#if selected.icon}
                    <span class="ui-select__option-icon">{@html selected.icon}</span>
                  {/if}
                </span>
              {/if}
              <span class="ui-select__value-label">{selected.label}</span>
              {#if selected.hint}
                <span class="ui-select__value-hint">{selected.hint}</span>
              {/if}
            </span>
            {#if showSelectedDetails && selected.desc}
              <span class="ui-select__value-desc">{selected.desc}</span>
            {/if}
          {:else}
            <span class="ui-select__value-label ui-select__value-label--placeholder">{placeholder}</span>
          {/if}
        </span>
        <span class="ui-select__chevron" aria-hidden="true">
          {@html iconChevronDown(16)}
        </span>
      {/if}
    </button>
  </div>
  {#if open && isInline}
    <div
      class="ui-select__inline"
      in:animateInlineList
      out:animateInlineList={{ closing: true }}
    >
      <div
        bind:this={panelEl}
        id={listboxId}
        data-ukv3="UiSelect" class="ui-select__panel ui-select__panel--inline {panelClass}"
        class:ui-select__panel--with-leading={showLeading}
        role="listbox"
        tabindex="-1"
        aria-labelledby="{id}-trigger"
        inert={!open}
      >
        {@render optionList()}
      </div>
    </div>
  {/if}
</div>

{#if open && !isInline}
  <div
    class="ui-select__overlay"
    style:pointer-events={listPlacement === 'overlay' ? 'none' : undefined}
    data-ui-select-portal
    use:portal
    role="presentation"
    onclick={onOverlayClick}
  >
    <div
      bind:this={panelEl}
      id={listboxId}
      data-ukv3="UiSelect" class="ui-select__panel {panelClass}"
      class:ui-select__panel--up={!openDown}
      class:ui-select__panel--filter={listPlacement === 'overlay'}
      class:ui-select__panel--with-leading={showLeading}
      class:ui-select__panel--title={isTitle}
      role="listbox"
      tabindex="-1"
      aria-labelledby="{id}-trigger"
      style:left="{panelLeft}px"
      style:top={listPlacement === 'overlay' && !openDown ? undefined : `${panelTop}px`}
      style:bottom={listPlacement === 'overlay' && !openDown ? `${panelTop}px` : undefined}
      style:width={compact || isTitle ? undefined : `${panelWidth}px`}
      style:min-width={compact ? '15rem' : isTitle ? '13rem' : undefined}
      style:max-height="{panelMaxHeight}px"
      style:transform-origin="50% {originY}"
      in:animateOverlayList
      out:animateOverlayList={{ closing: true }}
      inert={!open}
      onpointerdown={(e) => e.stopPropagation()}
    >
      {@render optionList()}
    </div>
  </div>
{/if}
