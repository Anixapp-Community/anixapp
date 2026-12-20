<script lang="ts">
  /** Единый блок активности, как в Android 11: столбцы по дням и недавно просмотренное. */
  import UiV2ChoiceSheet from '../uikit-v2/UiV2ChoiceSheet.svelte';
  import ProfileHistorySection from '../../views/Profile/v2/components/ProfileHistorySection.svelte';
  import { iconCalendar, iconInfo } from '../icons';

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
    {
      id: 'bars',
      label: 'Столбцы',
      icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 20v-6"/><path d="M12 20V6"/><path d="M18 20v-10"/></svg>',
    },
    { id: 'grid', label: 'Активность', icon: iconCalendar(18) },
  ];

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

  // ── Сетка: колонка — неделя, строка — день недели ──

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
  const WEEKDAY_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

  /** Последний месяц (30 дней) компактными ячейками по дням — без горизонтальной прокрутки */
  const monthDays = $derived.by(() => {
    const now = new Date();
    const list: { key: number; dayNum: number; label: string; count: number; level: number }[] = [];
    for (let i = MONTH_DAYS - 1; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = d.getTime();
      const count = byDay.get(key) ?? 0;
      list.push({
        key,
        dayNum: d.getDate(),
        label: WEEKDAY_SHORT[d.getDay()],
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
  <section class={embedded ? "watch-activity watch-activity--embedded" : "watch-activity uiv2-card"} aria-label="Динамика просмотра">
      <header class="watch-activity__head">
        <div class="watch-activity__head-text">
          <h3 class="watch-activity__title">Динамика просмотра</h3>
          <span class="watch-activity__summary">{total.toLocaleString('ru-RU')} за период · макс. {peak} в день</span>
        </div>
        <button
          type="button"
          class="watch-activity__info"
          aria-label="О динамике просмотра"
          onclick={() => (hintOpen = true)}
        >{@html iconInfo(17)}</button>
      </header>

      <div class="watch-activity__chips" role="tablist">
        {#each VIEW_TABS as tab (tab.id)}
          <button
            type="button"
            class="watch-activity__chip"
            class:watch-activity__chip--on={tab.id === view}
            role="tab"
            aria-selected={tab.id === view}
            onclick={() => setView(tab.id)}
          >
            <span class="watch-activity__chip-icon" aria-hidden="true">{@html tab.icon}</span>
            {tab.label}
          </button>
        {/each}
      </div>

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
  <section class={embedded ? "watch-activity watch-activity--recent watch-activity--embedded" : "watch-activity watch-activity--recent uiv2-card"} aria-label="Просмотрено недавно">
    <header class="watch-activity__head">
      <h3 class="watch-activity__title">Просмотрено недавно</h3>
    </header>
    <div class="profile-panel__recent">
      <ProfileHistorySection items={history} layout="carousel" />
    </div>
  </section>
{/if}

{#if hintOpen}
  <UiV2ChoiceSheet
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
    border-radius: 20px;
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
    color: var(--uikit-v2-text);
    font-size: 0.98rem;
    font-weight: 600;
  }

  .watch-activity__summary {
    color: var(--uiv2-fg-muted);
    font-size: 0.76rem;
    font-variant-numeric: tabular-nums;
  }

  .watch-activity__info {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 1.75rem;
    height: 1.75rem;
    margin: -0.2rem -0.25rem 0 0;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--uiv2-fg-muted);
    cursor: pointer;
    transition: color 0.15s ease, background 0.15s ease;

    &:hover {
      color: var(--uikit-v2-text);
      background: color-mix(in srgb, var(--uikit-v2-text) 8%, transparent);
    }
  }

  .watch-activity--recent {
    overflow: hidden;
    gap: 0.7rem;
  }

  /* Тональные пилюли в стиле нового дизайна */
  .watch-activity__chips {
    display: inline-flex;
    align-self: flex-start;
    gap: 0.25rem;
    padding: 0.2rem;
    border-radius: 12px;
    background: color-mix(in srgb, var(--uikit-v2-text) 5%, transparent);
  }

  .watch-activity__chip {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.35rem;
    height: 1.9rem;
    padding: 0 0.68rem;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--uiv2-fg-muted);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 500;
    cursor: pointer;
    transition: color 0.15s ease, background 0.15s ease;

    &:hover {
      color: var(--uikit-v2-text);
      background: color-mix(in srgb, var(--uikit-v2-text) 6%, transparent);
    }
  }

  .watch-activity__chip--on {
    background: color-mix(in srgb, var(--uikit-v2-text) 13%, transparent);
    color: var(--uikit-v2-text);
    font-weight: 600;

    &:hover {
      background: color-mix(in srgb, var(--uikit-v2-text) 16%, transparent);
    }
  }

  .watch-activity__chip-icon {
    display: inline-flex;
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
    border-radius: 5px;
    background: var(--uiv2-surface-raised, rgba(255, 255, 255, 0.045));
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
    border-radius: 7px;
    background: color-mix(in srgb, var(--uikit-v2-text) 7%, transparent);
    color: color-mix(in srgb, var(--uikit-v2-text) 48%, transparent);
    font: inherit;
    font-size: 0.7rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: transform 0.12s ease, background 0.12s ease, color 0.12s ease;

    &:hover {
      transform: scale(1.06);
      color: var(--uikit-v2-text);
    }

    &[data-level='1'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--uikit-v2-accent)) 32%, transparent);
      color: var(--uikit-v2-text);
    }

    &[data-level='2'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--uikit-v2-accent)) 52%, transparent);
      color: var(--uikit-v2-text);
    }

    &[data-level='3'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--uikit-v2-accent)) 76%, transparent);
      color: #fff;
    }

    &[data-level='4'] {
      background: var(--showcase-accent, var(--uikit-v2-accent));
      color: #fff;
      font-weight: 600;
    }
  }

  .watch-activity__day-cell--picked {
    outline: 1.5px solid color-mix(in srgb, var(--uikit-v2-text) 85%, transparent);
    outline-offset: 1px;
  }

  .watch-activity__day-num {
    line-height: 1;
    pointer-events: none;
  }

  .watch-activity__grid {
    display: grid;
    gap: 3px;
  }

  /* Дни недели остаются на месте, пока год листается */
  .watch-activity__axis {
    position: sticky;
    left: 0;
    z-index: 1;
    align-self: center;
    background: var(--uiv2-card-bg);
    color: var(--uiv2-fg-muted);
    font-size: 0.75rem;
    line-height: 1;
    white-space: nowrap;
  }

  .watch-activity__axis--month {
    position: static;
    height: 1.25rem;
    background: none;
  }

  .watch-activity__cell {
    display: block;
    aspect-ratio: 1;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: color-mix(in srgb, var(--uikit-v2-text) 7%, transparent);
    cursor: pointer;

    &[data-level='1'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--uikit-v2-accent)) 35%, transparent);
    }

    &[data-level='2'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--uikit-v2-accent)) 55%, transparent);
    }

    &[data-level='3'] {
      background: color-mix(in srgb, var(--showcase-accent, var(--uikit-v2-accent)) 80%, transparent);
    }

    &[data-level='4'] {
      background: var(--showcase-accent, var(--uikit-v2-accent));
    }
  }

  .watch-activity__cell--none {
    cursor: default;
  }

  .watch-activity__cell--picked {
    outline: 1px solid var(--uikit-v2-text);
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
    color: var(--uikit-v2-text);
    font-variant-numeric: tabular-nums;
  }

  .watch-activity__legend {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--uiv2-fg-muted);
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
    color: var(--uikit-v2-text);
    font-size: 0.78rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .watch-activity__count--zero {
    color: color-mix(in srgb, var(--uikit-v2-text) 35%, transparent);
    font-weight: 500;
  }

  .watch-activity__bar {
    width: 1.15rem;
    border-radius: 999px 999px 4px 4px;
    background: linear-gradient(
      to bottom,
      var(--showcase-accent, var(--uikit-v2-accent)) 0%,
      color-mix(in srgb, var(--showcase-accent, var(--uikit-v2-accent)) 45%, transparent) 100%
    );
    transition: opacity 0.15s ease;
  }

  .watch-activity__bar--empty {
    border-radius: 999px;
    background: color-mix(in srgb, var(--uikit-v2-text) 12%, transparent);
  }

  .watch-activity__date {
    height: 2.15rem;
    margin-top: 0.45rem;
    color: var(--uiv2-fg-muted);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transform: rotate(-55deg);
    transform-origin: center 0.45rem;
  }

  .watch-activity__more {
    align-self: center;
    padding: 0.35rem 0.85rem;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--uiv2-fg-muted);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 500;
    cursor: pointer;
    transition: color 0.15s ease, background 0.15s ease;

    &:hover {
      color: var(--uikit-v2-text);
      background: color-mix(in srgb, var(--uikit-v2-text) 6%, transparent);
    }
  }

  .watch-activity__divider {
    width: 100%;
    margin: 0;
    border: 0;
    border-top: 1px solid color-mix(in srgb, var(--uikit-v2-text) 10%, transparent);
  }
</style>
