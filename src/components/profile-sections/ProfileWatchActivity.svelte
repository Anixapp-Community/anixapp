<script lang="ts">
  /** Единый блок активности, как в Android 11: столбцы по дням и недавно просмотренное. */
  import UiButton from '../uikit-v3/UiButton.svelte';
  import UiChoiceSheet from '../uikit-v3/UiChoiceSheet.svelte';
  import UiIcon from '../uikit-v3/UiIcon.svelte';
  import UiIconButton from '../uikit-v3/UiIconButton.svelte';
  import UiIslandBar from '../uikit-v3/UiIslandBar.svelte';
  import ProfileHistorySection from '../../views/Profile/v2/components/ProfileHistorySection.svelte';

  interface Props {
    watchDynamics: unknown[];
    history: Record<string, unknown>[];
    /** Встроено внутрь раздела «Статистика» (тональные bento-подкарточки без лишнего внешнего отступа). */
    embedded?: boolean;
  }

  let { watchDynamics, history, embedded = false }: Props = $props();

  const HINT = 'Динамика просмотра серий за текущий день станет доступна только на следующий день.';

  const days = $derived(
    watchDynamics
      .map((raw) => {
        const row = raw as { count?: number; timestamp?: number };
        return { count: Number(row.count ?? 0), timestamp: Number(row.timestamp ?? 0) };
      })
      .filter((d) => Number.isFinite(d.count) && d.timestamp > 0),
  );
  const peak = $derived(days.reduce((best, d) => Math.max(best, d.count), 0));
  const total = $derived(days.reduce((sum, d) => sum + d.count, 0));

  let hintOpen = $state(false);

  function dayLabel(ts: number): string {
    const date = new Date(ts < 1e12 ? ts * 1000 : ts);
    return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  // ── Вид: столбцы как в Android или сетка по дням ──
  const VIEW_KEY = 'profile-watch-activity-view';
  const VIEW_TABS = [
    { id: 'bars', label: 'Столбцы', icon: 'chart-column' },
    { id: 'grid', label: 'Активность', icon: 'calendar' },
  ] as const;

  function storedView(): string {
    try {
      return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'bars';
    } catch {
      return 'bars';
    }
  }

  let view = $state(storedView());

  function setView(id: string) {
    view = id;
    try {
      localStorage.setItem(VIEW_KEY, id);
    } catch {
      /* выбор просто не запомнится */
    }
  }

  // ── Полосы графиков: листаются пальцем, колёсиком или перетаскиванием мышью ──
  /** Как в приложении, сначала видны последние дни */
  function trackChart(node: HTMLElement) {
    node.scrollLeft = node.scrollWidth;

    // Мышью полосу тащат «рукой», как карту; пальцы и так листают нативно
    let dragFrom: { x: number; left: number; id: number } | null = null;
    let dragged = false;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      dragFrom = { x: e.clientX, left: node.scrollLeft, id: e.pointerId };
      dragged = false;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragFrom || e.pointerId !== dragFrom.id) return;
      const dx = e.clientX - dragFrom.x;
      if (!dragged) {
        if (Math.abs(dx) < 4) return;
        dragged = true;
        node.setPointerCapture(e.pointerId);
        node.classList.add('watch-activity--dragging');
      }
      node.scrollLeft = dragFrom.left - dx;
    };
    const onUp = (e: PointerEvent) => {
      if (!dragFrom || e.pointerId !== dragFrom.id) return;
      dragFrom = null;
      node.classList.remove('watch-activity--dragging');
      if (node.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
    };
    // Отпускание после перетаскивания — не клик по дню
    const onClick = (e: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    };
    node.addEventListener('pointerdown', onDown);
    node.addEventListener('pointermove', onMove);
    node.addEventListener('pointerup', onUp);
    node.addEventListener('pointercancel', onUp);
    node.addEventListener('click', onClick, true);

    return {
      destroy() {
        node.removeEventListener('pointerdown', onDown);
        node.removeEventListener('pointermove', onMove);
        node.removeEventListener('pointerup', onUp);
        node.removeEventListener('pointercancel', onUp);
        node.removeEventListener('click', onClick, true);
      },
    };
  }

  // ── Сетка последних 30 дней ──

  function dayStart(ts: number): number {
    const date = new Date(ts < 1e12 ? ts * 1000 : ts);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  }

  const byDay = $derived.by(() => {
    const map = new Map<number, number>();
    for (const d of days) {
      const key = dayStart(d.timestamp);
      map.set(key, (map.get(key) ?? 0) + d.count);
    }
    return map;
  });
  const dayKeys = $derived([...byDay.keys()].sort((a, b) => a - b));
  const gridPeak = $derived(Math.max(0, ...byDay.values()));

  const MONTH_DAYS = 30;

  /** Последний месяц (30 дней) компактными ячейками по дням — без горизонтальной прокрутки */
  const monthDays = $derived.by(() => {
    const now = new Date();
    const list: { key: number; dayNum: number; count: number; level: number }[] = [];
    for (let i = MONTH_DAYS - 1; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = d.getTime();
      const count = byDay.get(key) ?? 0;
      list.push({
        key,
        dayNum: d.getDate(),
        count,
        level: level(count),
      });
    }
    return list;
  });

  function level(count: number): number {
    return count > 0 && gridPeak ? Math.ceil((count / gridPeak) * 4) : 0;
  }

  let pickedDay = $state<number | null>(null);
  const shownDay = $derived(pickedDay != null && byDay.has(pickedDay) ? pickedDay : (dayKeys[dayKeys.length - 1] ?? null));

  function fullDate(key: number): string {
    return new Date(key).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }

  function episodes(count: number): string {
    if (!count) return 'нет просмотров';
    const tens = count % 100;
    const ones = count % 10;
    const word = tens >= 11 && tens <= 14 ? 'серий' : ones === 1 ? 'серия' : ones >= 2 && ones <= 4 ? 'серии' : 'серий';
    return `${count} ${word}`;
  }
</script>

{#if days.length}
  <section class={embedded ? "watch-activity watch-activity--embedded" : "watch-activity ui-card"} aria-label="Динамика просмотра">
      <header class="watch-activity__head">
        <div class="watch-activity__head-text">
          <h3 class="watch-activity__title">Динамика просмотра</h3>
          <span class="watch-activity__summary">{total.toLocaleString('ru-RU')} за период · макс. {peak} в день</span>
        </div>
        <UiIconButton
          size="sm"
          class="watch-activity__info"
          label="О динамике просмотра"
          ariaHaspopup="dialog"
          onclick={() => (hintOpen = true)}
        >
          <UiIcon name="info" size={17} />
        </UiIconButton>
      </header>

      <UiIslandBar compact class="watch-activity__chips" ariaLabel="Вид графика">
        {#each VIEW_TABS as tab (tab.id)}
          <UiButton
            size="sm"
            variant="ghost"
            label={tab.label}
            class="watch-activity__chip{tab.id === view ? ' watch-activity__chip--on' : ''}"
            ariaPressed={tab.id === view}
            onclick={() => setView(tab.id)}
          >
            {#snippet icon()}<UiIcon name={tab.icon} size={18} />{/snippet}
          </UiButton>
        {/each}
      </UiIslandBar>

      {#if view === 'bars'}
        <div class="watch-activity__bars">
          <div class="watch-activity__chart" use:trackChart>
            {#each days as day (day.timestamp)}
              <div class="watch-activity__day">
                <span class="watch-activity__count" class:watch-activity__count--zero={day.count <= 0}>{day.count}</span>
                <span
                  class="watch-activity__bar"
                  class:watch-activity__bar--empty={day.count <= 0}
                  style={`height:${day.count > 0 && peak ? Math.max(16, Math.round((day.count / peak) * 88)) : 6}px`}
                ></span>
                <span class="watch-activity__date">{dayLabel(day.timestamp)}</span>
              </div>
            {/each}
          </div>
        </div>
      {:else}
        <div class="watch-activity__month-grid" role="grid" aria-label="Активность за последние 30 дней">
          {#each monthDays as d (d.key)}
            <button
              type="button"
              class="watch-activity__day-cell"
              class:watch-activity__day-cell--picked={d.key === shownDay}
              data-level={d.level}
              aria-label={`${fullDate(d.key)}: ${episodes(d.count)}`}
              title={`${fullDate(d.key)}: ${episodes(d.count)}`}
              onmouseenter={() => (pickedDay = d.key)}
              onclick={() => (pickedDay = d.key)}
            >
              <span class="watch-activity__day-num">{d.dayNum}</span>
            </button>
          {/each}
        </div>
        <div class="watch-activity__heat-foot">
          <span class="watch-activity__picked">
            {#if shownDay != null}{fullDate(shownDay)} · {episodes(byDay.get(shownDay) ?? 0)}{/if}
          </span>
          <span class="watch-activity__legend" aria-hidden="true">
            Меньше
            {#each [0, 1, 2, 3, 4] as l (l)}<i class="watch-activity__cell" data-level={l}></i>{/each}
            Больше
          </span>
        </div>
      {/if}

  </section>
{/if}

{#if history.length}
  <section class={embedded ? "watch-activity watch-activity--recent watch-activity--embedded" : "watch-activity watch-activity--recent ui-card"} aria-label="Просмотрено недавно">
    <header class="watch-activity__head">
      <h3 class="watch-activity__title">Просмотрено недавно</h3>
    </header>
    <div class="profile-panel__recent">
      <ProfileHistorySection items={history} layout="carousel" />
    </div>
  </section>
{/if}

{#if hintOpen}
  <UiChoiceSheet
    title="Динамика просмотра серий"
    summary={HINT}
    options={[]}
    value=""
    cancelLabel="Понятно"
    onClose={() => (hintOpen = false)}
  />
{/if}

<style lang="scss">
  .watch-activity {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    margin-top: 0.6rem;
    padding: 0.85rem 0.9rem 0.8rem;
    border-radius: var(--ui-radius-xl);
    content-visibility: auto;
    contain-intrinsic-size: auto 220px;
  }

  .watch-activity__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .watch-activity__head-text {
    display: flex;
    flex-direction: column;
    gap: 0.12rem;
    min-width: 0;
  }

  .watch-activity__title {
    margin: 0;
    color: var(--ui-text);
    font-size: 0.98rem;
    font-weight: 600;
  }

  .watch-activity__summary {
    color: var(--ui-fg-muted);
    font-size: 0.76rem;
    font-variant-numeric: tabular-nums;
  }

  .watch-activity__head :global(.watch-activity__info) {
    width: var(--ui-target);
    height: var(--ui-target);
    margin: -0.2rem -0.25rem 0 0;
    background: transparent;
    box-shadow: none;
    color: var(--ui-fg-muted);

    &:hover {
      color: var(--ui-text);
      background: color-mix(in srgb, var(--ui-text) 8%, transparent);
    }
  }

  .watch-activity--recent {
    overflow: hidden;
    gap: 0.7rem;
  }

  .watch-activity :global(.watch-activity__chips) {
    align-self: flex-start;
    padding: 0.2rem;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--ui-text) 5%, transparent);
    box-shadow: none;
  }

  .watch-activity :global(.watch-activity__chip) {
    --ui-btn-icon: 1.125rem;
    gap: 0.35rem;
    min-height: var(--ui-target);
    padding: 0 0.68rem;
    border-radius: var(--ui-radius-sm);
    color: var(--ui-fg-muted);
    font-size: 0.8rem;
    font-weight: 500;

    &:hover {
      color: var(--ui-text);
    }
  }

  .watch-activity :global(.watch-activity__chip--on) {
    background: color-mix(in srgb, var(--ui-text) 13%, transparent);
    color: var(--ui-text);
    font-weight: 600;

    &:hover {
      background: color-mix(in srgb, var(--ui-text) 16%, transparent);
    }
  }

  .watch-activity__chart {
    display: flex;
    align-items: flex-end;
    overflow-x: auto;
    padding: 0.35rem 0.55rem 0.1rem 0.8rem;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .watch-activity__bars {
    position: relative;
  }

  /* Курсор-рука: полосу можно тащить мышью */
  @media (pointer: fine) {
    .watch-activity__chart {
      cursor: grab;
      user-select: none;
    }

    .watch-activity__chart :global(*) {
      cursor: inherit !important;
    }

    .watch-activity__chart:global(.watch-activity--dragging) {
      cursor: grabbing;
    }
  }

  .watch-activity--embedded {
    margin-top: 0;
    padding: 0.78rem 0.88rem;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-surface-raised, rgba(255, 255, 255, 0.045));
    content-visibility: visible;
    contain-intrinsic-size: none;
  }

  .watch-activity__month-grid {
    display: grid;
    grid-template-columns: repeat(10, minmax(0, 1fr));
    gap: 4px;
    width: 100%;
    padding-top: 0.1rem;
  }

  .watch-activity__day-cell {
    display: flex;
    align-items: center;
    justify-content: center;
    aspect-ratio: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: color-mix(in srgb, var(--ui-text) 7%, transparent);
    color: color-mix(in srgb, var(--ui-text) 48%, transparent);
    font: inherit;
    font-size: 0.7rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: transform var(--ui-duration) ease, background var(--ui-duration) ease, color var(--ui-duration) ease;

    &:hover {
      transform: scale(1.06);
      color: var(--ui-text);
    }

    &[data-level='1'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--ui-accent)) 32%, transparent);
      color: var(--ui-text);
    }

    &[data-level='2'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--ui-accent)) 52%, transparent);
      color: var(--ui-text);
    }

    &[data-level='3'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--ui-accent)) 76%, transparent);
      color: #fff;
    }

    &[data-level='4'] {
      background: var(--showcase-accent, var(--ui-accent));
      color: #fff;
      font-weight: 600;
    }
  }

  .watch-activity__day-cell--picked {
    outline: 1.5px solid color-mix(in srgb, var(--ui-text) 85%, transparent);
    outline-offset: 1px;
  }

  .watch-activity__day-num {
    line-height: 1;
    pointer-events: none;
  }

  .watch-activity__cell {
    display: block;
    aspect-ratio: 1;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-xs);
    background: color-mix(in srgb, var(--ui-text) 7%, transparent);
    cursor: pointer;

    &[data-level='1'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--ui-accent)) 35%, transparent);
    }

    &[data-level='2'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--ui-accent)) 55%, transparent);
    }

    &[data-level='3'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--ui-accent)) 80%, transparent);
    }

    &[data-level='4'] {
      background: var(--showcase-accent, var(--ui-accent));
    }
  }

  .watch-activity__heat-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1.5rem;
    font-size: 0.8125rem;
  }

  .watch-activity__picked {
    color: var(--ui-text);
    font-variant-numeric: tabular-nums;
  }

  .watch-activity__legend {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--ui-fg-muted);
    font-size: 0.75rem;

    .watch-activity__cell {
      width: 0.75rem;
      cursor: default;
    }
  }

  .watch-activity__day {
    display: flex;
    flex: 1 0 2.25rem;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    min-width: 2.25rem;
  }

  .watch-activity__count {
    color: var(--ui-text);
    font-size: 0.78rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .watch-activity__count--zero {
    color: color-mix(in srgb, var(--ui-text) 35%, transparent);
    font-weight: 500;
  }

  .watch-activity__bar {
    width: 1.15rem;
    border-radius: var(--ui-radius-md) var(--ui-radius-md) var(--ui-radius-xs) var(--ui-radius-xs);
    background: linear-gradient(
      to bottom,
      var(--showcase-accent, var(--ui-accent)) 0%,
      color-mix(in srgb, var(--showcase-accent, var(--ui-accent)) 45%, transparent) 100%
    );
    transition: opacity var(--ui-duration) ease;
  }

  .watch-activity__bar--empty {
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--ui-text) 12%, transparent);
  }

  .watch-activity__date {
    height: 2.15rem;
    margin-top: 0.45rem;
    color: var(--ui-fg-muted);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transform: rotate(-55deg);
    transform-origin: center 0.45rem;
  }

</style>
