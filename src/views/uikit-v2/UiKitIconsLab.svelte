<script lang="ts">
  import UiV2SettingsSlider from '../../components/uikit-v2/UiV2SettingsSlider.svelte';
  import {
    shellNavIcon,
    shellIconMore,
    shellIconPin,
    shellIconBack,
    shellIconForward,
    shellIconRefresh,
    shellIconChangelog,
    shellIconTv,
    shellIconCalendar,
    shellIconBell,
    shellIconSettings,
    shellIconUser,
    shellIconDownload,
    shellIconEdit,
    shellIconSwitch,
    shellIconPlus,
    shellIconShield,
    shellIconSearch,
    shellIconComments,
    shellIconCollectionAdd,
    shellIconStatus,
  } from '../../components/shell-icons';
  import type { SidebarNavId } from '../../constants/sidebar-nav';

  interface IconEntry {
    id: string;
    name: string;
    fnName: string;
    group: 'nav' | 'shell' | 'status';
    hasFilled?: boolean;
    render: (size: number, filled: boolean) => string;
  }

  const NAV_DEFS: { id: SidebarNavId; name: string }[] = [
    { id: 'home', name: 'Главная' },
    { id: 'overview', name: 'Обзор' },
    { id: 'agent', name: 'Агент' },
    { id: 'fluo', name: 'Fluo' },
    { id: 'feed', name: 'Лента' },
    { id: 'popular', name: 'Популярное' },
    { id: 'collections', name: 'Коллекции' },
    { id: 'bookmarks', name: 'Закладки' },
    { id: 'downloads', name: 'Загрузки' },
  ];

  const ICONS: IconEntry[] = [
    ...NAV_DEFS.map((n): IconEntry => ({
      id: `nav-${n.id}`,
      name: n.name,
      fnName: `shellNavIcon('${n.id}')`,
      group: 'nav',
      hasFilled: true,
      render: (s, filled) => shellNavIcon(n.id, filled, s),
    })),
    {
      id: 'more',
      name: 'Ещё',
      fnName: 'shellIconMore()',
      group: 'nav',
      render: (s) => shellIconMore(s),
    },
    {
      id: 'pin',
      name: 'Закрепить',
      fnName: 'shellIconPin()',
      group: 'nav',
      hasFilled: true,
      render: (s, filled) => shellIconPin(filled, s),
    },
    { id: 'back', name: 'Назад', fnName: 'shellIconBack()', group: 'shell', render: (s) => shellIconBack(s) },
    { id: 'forward', name: 'Вперёд', fnName: 'shellIconForward()', group: 'shell', render: (s) => shellIconForward(s) },
    { id: 'refresh', name: 'Обновить', fnName: 'shellIconRefresh()', group: 'shell', render: (s) => shellIconRefresh(s) },
    { id: 'changelog', name: 'История изменений', fnName: 'shellIconChangelog()', group: 'shell', render: (s) => shellIconChangelog(s) },
    { id: 'search', name: 'Поиск', fnName: 'shellIconSearch()', group: 'shell', render: (s) => shellIconSearch(s) },
    { id: 'calendar', name: 'Расписание', fnName: 'shellIconCalendar()', group: 'shell', render: (s) => shellIconCalendar(s) },
    {
      id: 'bell',
      name: 'Уведомления',
      fnName: 'shellIconBell()',
      group: 'shell',
      hasFilled: true,
      render: (s, filled) => shellIconBell(s, filled),
    },
    { id: 'settings', name: 'Настройки', fnName: 'shellIconSettings()', group: 'shell', render: (s) => shellIconSettings(s) },
    { id: 'tv', name: 'ТВ', fnName: 'shellIconTv()', group: 'shell', render: (s) => shellIconTv(s) },
    { id: 'user', name: 'Профиль', fnName: 'shellIconUser()', group: 'shell', render: (s) => shellIconUser(s) },
    { id: 'download', name: 'Скачать', fnName: 'shellIconDownload()', group: 'shell', render: (s) => shellIconDownload(s) },
    { id: 'edit', name: 'Редактировать', fnName: 'shellIconEdit()', group: 'shell', render: (s) => shellIconEdit(s) },
    { id: 'switch', name: 'Сменить аккаунт', fnName: 'shellIconSwitch()', group: 'shell', render: (s) => shellIconSwitch(s) },
    { id: 'plus', name: 'Добавить', fnName: 'shellIconPlus()', group: 'shell', render: (s) => shellIconPlus(s) },
    { id: 'shield', name: 'Админ / Защита', fnName: 'shellIconShield()', group: 'shell', render: (s) => shellIconShield(s) },
    { id: 'comments', name: 'Комментарии', fnName: 'shellIconComments()', group: 'shell', render: (s) => shellIconComments(s) },
    { id: 'collection-add', name: 'В коллекцию', fnName: 'shellIconCollectionAdd()', group: 'shell', render: (s) => shellIconCollectionAdd(s) },
    { id: 'status-watching', name: 'Смотрю', fnName: "shellIconStatus('watching')", group: 'status', render: (s) => shellIconStatus('watching', s) },
    { id: 'status-planned', name: 'В планах', fnName: "shellIconStatus('planned')", group: 'status', render: (s) => shellIconStatus('planned', s) },
    { id: 'status-completed', name: 'Просмотрено', fnName: "shellIconStatus('completed')", group: 'status', render: (s) => shellIconStatus('completed', s) },
    { id: 'status-on-hold', name: 'Отложено', fnName: "shellIconStatus('on_hold')", group: 'status', render: (s) => shellIconStatus('on_hold', s) },
    { id: 'status-dropped', name: 'Брошено', fnName: "shellIconStatus('dropped')", group: 'status', render: (s) => shellIconStatus('dropped', s) },
    { id: 'status-none', name: 'Не в списке', fnName: "shellIconStatus('none')", group: 'status', render: (s) => shellIconStatus('none', s) },
  ];

  const GROUPS: { id: 'nav' | 'shell' | 'status'; title: string; desc: string }[] = [
    { id: 'nav', title: 'Навигация (боковая панель)', desc: 'Единая сетка 24×24, оптическая зона 18×18 (3..21), outline и filled с одинаковым силуэтом.' },
    { id: 'shell', title: 'Верхняя панель и действия', desc: 'Иконки заголовка, профиля, поиска и действий релиза с цикличными hover-анимациями.' },
    { id: 'status', title: 'Статусы просмотра', desc: 'Иконки списка релиза в шапке и выпадающем меню статусов.' },
  ];

  let iconSize = $state(72);
  let showPixelGrid = $state(true);
  let showKeylines = $state(true);
  let filledMode = $state(false);
  let alwaysAnimate = $state(false);
  let inspectedId = $state<string | null>(null);

  const inspected = $derived(inspectedId ? ICONS.find((i) => i.id === inspectedId) ?? null : null);
  const stageSize = $derived(Math.max(48, iconSize));
</script>

<div class="uikit-icon-lab">
  <div class="uikit-icon-lab__toolbar">
    <div class="uikit-icon-lab__slider-wrap">
      <UiV2SettingsSlider
        label="Размер иконки"
        description="Масштабирует все иконки и их 24×24 сетку (16–160 px)"
        min={16}
        max={160}
        step={4}
        value={iconSize}
        defaultValue={72}
        formatValue={(v) => `${Math.round(v)} px`}
        onChange={(v) => { iconSize = Math.round(v); }}
      />
    </div>

    <div class="uikit-icon-lab__toggles" role="group" aria-label="Параметры отображения сетки">
      <button
        type="button"
        class="uikit-icon-lab__pill"
        class:uikit-icon-lab__pill--active={showPixelGrid}
        onclick={() => { showPixelGrid = !showPixelGrid; }}
      >
        Сетка 24×24
      </button>
      <button
        type="button"
        class="uikit-icon-lab__pill"
        class:uikit-icon-lab__pill--active={showKeylines}
        onclick={() => { showKeylines = !showKeylines; }}
      >
        Направляющие
      </button>
      <button
        type="button"
        class="uikit-icon-lab__pill"
        class:uikit-icon-lab__pill--active={filledMode}
        onclick={() => { filledMode = !filledMode; }}
      >
        Заливка (Filled)
      </button>
      <button
        type="button"
        class="uikit-icon-lab__pill"
        class:uikit-icon-lab__pill--active={alwaysAnimate}
        onclick={() => { alwaysAnimate = !alwaysAnimate; }}
      >
        Анимация всегда
      </button>
    </div>
  </div>

  {#if inspected}
    <div class="uikit-icon-lab__inspector">
      <div class="uikit-icon-lab__inspector-head">
        <div>
          <span class="uikit-icon-lab__inspector-title">{inspected.name}</span>
          <code class="uikit-icon-lab__inspector-code">{inspected.fnName}</code>
        </div>
        <button
          type="button"
          class="uikit-icon-lab__pill"
          onclick={() => { inspectedId = null; }}
        >
          Закрыть
        </button>
      </div>

      <div class="uikit-icon-lab__inspector-stages">
        <div class="uikit-icon-lab__inspect-col">
          <div
            class="uikit-icon-lab__inspect-stage"
            class:si-hover={alwaysAnimate}
          >
            <div class="uikit-icon-lab__canvas uikit-icon-lab__canvas--lg">
              {#if showPixelGrid}
                <div class="uikit-icon-lab__pixel-grid" aria-hidden="true"></div>
              {/if}
              {#if showKeylines}
                <svg class="uikit-icon-lab__keylines" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="0.1" y="0.1" width="23.8" height="23.8" class="kl-frame" />
                  <rect x="3" y="3" width="18" height="18" class="kl-safe" />
                  <line x1="12" y1="0" x2="12" y2="24" class="kl-center" />
                  <line x1="0" y1="12" x2="24" y2="12" class="kl-center" />
                  <line x1="6" y1="0" x2="6" y2="24" class="kl-sub" />
                  <line x1="18" y1="0" x2="18" y2="24" class="kl-sub" />
                  <line x1="0" y1="6" x2="24" y2="6" class="kl-sub" />
                  <line x1="0" y1="18" x2="24" y2="18" class="kl-sub" />
                </svg>
              {/if}
              <span class="uikit-icon-lab__svg">{@html inspected.render(192, false)}</span>
            </div>
            <span class="uikit-icon-lab__dim-badge">24 × 24</span>
          </div>
          <span class="uikit-icon-lab__inspect-label">Outline</span>
        </div>

        {#if inspected.hasFilled}
          <div class="uikit-icon-lab__inspect-col">
            <div
              class="uikit-icon-lab__inspect-stage"
              class:si-hover={alwaysAnimate}
            >
              <div class="uikit-icon-lab__canvas uikit-icon-lab__canvas--lg">
                {#if showPixelGrid}
                  <div class="uikit-icon-lab__pixel-grid" aria-hidden="true"></div>
                {/if}
                {#if showKeylines}
                  <svg class="uikit-icon-lab__keylines" viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="0.1" y="0.1" width="23.8" height="23.8" class="kl-frame" />
                    <rect x="3" y="3" width="18" height="18" class="kl-safe" />
                    <line x1="12" y1="0" x2="12" y2="24" class="kl-center" />
                    <line x1="0" y1="12" x2="24" y2="12" class="kl-center" />
                    <line x1="6" y1="0" x2="6" y2="24" class="kl-sub" />
                    <line x1="18" y1="0" x2="18" y2="24" class="kl-sub" />
                    <line x1="0" y1="6" x2="24" y2="6" class="kl-sub" />
                    <line x1="0" y1="18" x2="24" y2="18" class="kl-sub" />
                  </svg>
                {/if}
                <span class="uikit-icon-lab__svg">{@html inspected.render(192, true)}</span>
              </div>
              <span class="uikit-icon-lab__dim-badge">24 × 24</span>
            </div>
            <span class="uikit-icon-lab__inspect-label">Filled</span>
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#each GROUPS as group (group.id)}
    {@const list = ICONS.filter((i) => i.group === group.id)}
    <div class="uikit-icon-lab__group">
      <div class="uikit-icon-lab__group-head">
        <h3 class="uikit-icon-lab__group-title">{group.title}</h3>
        <p class="uikit-icon-lab__group-desc">{group.desc}</p>
      </div>

      <div
        class="uikit-icon-lab__grid"
        style={`--icon-stage:${stageSize}px; --card-min:${Math.max(124, stageSize + 44)}px;`}
      >
        {#each list as icon (icon.id)}
          <button
            type="button"
            class="uikit-icon-lab__card"
            class:uikit-icon-lab__card--selected={inspectedId === icon.id}
            class:si-hover={alwaysAnimate}
            onclick={() => { inspectedId = inspectedId === icon.id ? null : icon.id; }}
          >
            <div class="uikit-icon-lab__canvas">
              {#if showPixelGrid}
                <div class="uikit-icon-lab__pixel-grid" aria-hidden="true"></div>
              {/if}
              {#if showKeylines}
                <svg class="uikit-icon-lab__keylines" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="0.12" y="0.12" width="23.76" height="23.76" class="kl-frame" />
                  <rect x="3" y="3" width="18" height="18" class="kl-safe" />
                  <line x1="12" y1="0" x2="12" y2="24" class="kl-center" />
                  <line x1="0" y1="12" x2="24" y2="12" class="kl-center" />
                  <line x1="6" y1="0" x2="6" y2="24" class="kl-sub" />
                  <line x1="18" y1="0" x2="18" y2="24" class="kl-sub" />
                  <line x1="0" y1="6" x2="24" y2="6" class="kl-sub" />
                  <line x1="0" y1="18" x2="24" y2="18" class="kl-sub" />
                </svg>
              {/if}
              <span class="uikit-icon-lab__svg">{@html icon.render(iconSize, filledMode)}</span>
            </div>
            <span class="uikit-icon-lab__name">{icon.name}</span>
            <span class="uikit-icon-lab__fn">{icon.id}</span>
          </button>
        {/each}
      </div>
    </div>
  {/each}
</div>

<style lang="scss">
  .uikit-icon-lab {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .uikit-icon-lab__toolbar {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .uikit-icon-lab__slider-wrap {
    width: 100%;
  }

  .uikit-icon-lab__toggles {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .uikit-icon-lab__pill {
    height: 32px;
    padding: 0 0.8rem;
    border: 0;
    border-radius: 9px;
    background: var(--uiv2-surface-subtle);
    color: var(--uiv2-fg-muted);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 550;
    cursor: pointer;
    transition: background 0.16s ease, color 0.16s ease;

    &:hover {
      background: var(--uiv2-hover-bg);
      color: var(--uiv2-fg-strong);
    }

    &--active {
      background: color-mix(in srgb, var(--color-accent) 18%, transparent);
      color: var(--color-accent);

      &:hover {
        background: color-mix(in srgb, var(--color-accent) 24%, transparent);
        color: var(--color-accent);
      }
    }
  }

  .uikit-icon-lab__inspector {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1rem 1.15rem;
    border-radius: 14px;
    background: var(--uiv2-surface-subtle);
  }

  .uikit-icon-lab__inspector-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;

    > div {
      display: flex;
      align-items: baseline;
      gap: 0.6rem;
      flex-wrap: wrap;
    }
  }

  .uikit-icon-lab__inspector-title {
    font-size: 0.95rem;
    font-weight: 650;
    color: var(--uiv2-fg-strong);
  }

  .uikit-icon-lab__inspector-code {
    font-size: 0.76rem;
    padding: 2px 7px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--uiv2-fg-muted);
  }

  .uikit-icon-lab__inspector-stages {
    display: flex;
    flex-wrap: wrap;
    gap: 1.5rem;
    align-items: flex-start;
  }

  .uikit-icon-lab__inspect-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.55rem;
  }

  .uikit-icon-lab__inspect-stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
    padding: 1rem;
    border-radius: 12px;
    background: color-mix(in srgb, var(--color-bg) 55%, transparent);
    color: var(--uiv2-fg-strong);
    cursor: pointer;
  }

  .uikit-icon-lab__dim-badge {
    font-size: 0.68rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    padding: 2px 7px;
    border-radius: 6px;
    background: #8b5cf6;
    color: #fff;
    line-height: 1.3;
  }

  .uikit-icon-lab__inspect-label {
    font-size: 0.76rem;
    font-weight: 550;
    color: var(--uiv2-fg-muted);
  }

  .uikit-icon-lab__group {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .uikit-icon-lab__group-head {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .uikit-icon-lab__group-title {
    margin: 0;
    font-size: 0.92rem;
    font-weight: 650;
    color: var(--uiv2-fg-strong);
  }

  .uikit-icon-lab__group-desc {
    margin: 0;
    font-size: 0.78rem;
    color: var(--uiv2-fg-muted);
  }

  .uikit-icon-lab__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--card-min, 128px), 1fr));
    gap: 0.65rem;
  }

  .uikit-icon-lab__card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.55rem;
    padding: 0.9rem 0.65rem 0.75rem;
    border: 0;
    border-radius: 13px;
    background: var(--uiv2-surface-subtle);
    color: var(--uiv2-fg-soft);
    font: inherit;
    cursor: pointer;
    transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;

    &:hover {
      background: var(--uiv2-hover-bg);
      color: var(--uiv2-fg-strong);
    }

    &--selected {
      background: color-mix(in srgb, var(--color-accent) 12%, var(--uiv2-surface-subtle));
      color: var(--uiv2-fg-strong);
      box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--color-accent) 55%, transparent);
    }
  }

  .uikit-icon-lab__canvas {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--icon-stage, 72px);
    height: var(--icon-stage, 72px);
    flex-shrink: 0;

    &--lg {
      width: 192px;
      height: 192px;
    }
  }

  .uikit-icon-lab__pixel-grid {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background-image:
      linear-gradient(to right, color-mix(in srgb, var(--color-text) 11%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in srgb, var(--color-text) 11%, transparent) 1px, transparent 1px);
    background-size: calc(100% / 24) calc(100% / 24);
  }

  .uikit-icon-lab__keylines {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    overflow: visible;

    .kl-frame {
      fill: none;
      stroke: rgba(168, 85, 247, 0.72);
      stroke-width: 0.28;
      vector-effect: non-scaling-stroke;
    }

    .kl-safe {
      fill: none;
      stroke: rgba(244, 63, 94, 0.42);
      stroke-width: 0.2;
      vector-effect: non-scaling-stroke;
    }

    .kl-center {
      stroke: rgba(244, 63, 94, 0.62);
      stroke-width: 0.24;
      vector-effect: non-scaling-stroke;
    }

    .kl-sub {
      stroke: rgba(244, 63, 94, 0.26);
      stroke-width: 0.18;
      vector-effect: non-scaling-stroke;
    }
  }

  .uikit-icon-lab__svg {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 0;

    :global(svg) {
      display: block;
    }
  }

  .uikit-icon-lab__name {
    font-size: 0.78rem;
    font-weight: 550;
    color: var(--uiv2-fg-strong);
    text-align: center;
    line-height: 1.2;
  }

  .uikit-icon-lab__fn {
    font-size: 0.66rem;
    color: var(--uiv2-fg-muted);
    font-family: var(--uikit-v2-mono, monospace);
    opacity: 0.78;
  }

  /* Полный набор hover-анимаций .si для проверки в лаборатории иконок */
  :global(.uikit-icon-lab__card.si-hover .si--overview .si__needle),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--overview .si__needle) {
    animation: si-compass-seek 1.6s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--agent .si__spark),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--agent .si__spark) {
    animation: si-spark-pulse 1.3s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--fluo .si__core),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--fluo .si__core) {
    animation: si-core-pulse 1.4s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--fluo .si__wave-1),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--fluo .si__wave-1) {
    animation: si-wave-pulse 1.4s ease-in-out infinite 0ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--fluo .si__wave-2),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--fluo .si__wave-2) {
    animation: si-wave-pulse 1.4s ease-in-out infinite 260ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--feed .si__line-1),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--feed .si__line-1) {
    animation: si-line-glide 1.3s ease-in-out infinite 0ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--feed .si__line-2),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--feed .si__line-2) {
    animation: si-line-glide 1.3s ease-in-out infinite 160ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--feed .si__line-3),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--feed .si__line-3) {
    animation: si-line-glide 1.3s ease-in-out infinite 320ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--popular .si__flame),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--popular .si__flame) {
    transform-origin: 50% 85%;
    animation: si-flame-dance 1.15s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--collections .si__tile-tl),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--collections .si__tile-tl) {
    animation: si-tile-tl 1.3s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--collections .si__tile-tr),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--collections .si__tile-tr) {
    animation: si-tile-tr 1.3s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--collections .si__tile-bl),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--collections .si__tile-bl) {
    animation: si-tile-bl 1.3s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--collections .si__tile-br),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--collections .si__tile-br) {
    animation: si-tile-br 1.3s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--bookmarks .si__ribbon),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--bookmarks .si__ribbon) {
    transform-origin: 50% 12%;
    animation: si-ribbon-sway 1.35s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--downloads .si__arrow),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--downloads .si__arrow) {
    animation: si-download-flow 1.15s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--more .si__dot-1),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--more .si__dot-1) {
    animation: si-dot-hop 1.05s ease-in-out infinite 0ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--more .si__dot-2),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--more .si__dot-2) {
    animation: si-dot-hop 1.05s ease-in-out infinite 150ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--more .si__dot-3),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--more .si__dot-3) {
    animation: si-dot-hop 1.05s ease-in-out infinite 300ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--pin),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--pin) {
    animation: si-pin-wiggle 1.2s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--back),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--back) {
    animation: si-nudge-left 1.05s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--forward),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--forward) {
    animation: si-nudge-right 1.05s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--refresh),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--refresh) {
    animation: si-spin-slow 1.6s linear infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--calendar),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--calendar) {
    animation: si-tilt-sway 1.3s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--bell .si__bell-body),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--bell .si__bell-body) {
    transform-origin: 50% 12%;
    animation: si-bell-cycle 1.5s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--bell .si__bell-waves),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--bell .si__bell-waves) {
    animation: si-wave-pulse 1.5s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--settings .si__gear),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--settings .si__gear) {
    animation: si-spin-slow 3.2s linear infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--search .si__lens),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--search .si__lens) {
    animation: si-search-scan 1.45s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--comments .si__bubble),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--comments .si__bubble) {
    animation: si-comment-tilt 1.45s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--comments .si__msg-1),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--comments .si__msg-1) {
    animation: si-line-glide 1.3s ease-in-out infinite 0ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--comments .si__msg-2),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--comments .si__msg-2) {
    animation: si-line-glide 1.3s ease-in-out infinite 200ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--collection-add .si__plus-cross),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--collection-add .si__plus-cross),
  :global(.uikit-icon-lab__card.si-hover .si--plus .si__plus-cross),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--plus .si__plus-cross),
  :global(.uikit-icon-lab__card.si-hover .si--status-none .si__plus-cross),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-none .si__plus-cross) {
    animation: si-plus-turn 1.4s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--edit .si__pen),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--edit .si__pen) {
    animation: si-edit-write 1.35s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--switch .si__sw-top),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--switch .si__sw-top) {
    animation: si-nudge-right 1.2s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--switch .si__sw-bot),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--switch .si__sw-bot) {
    animation: si-nudge-left 1.2s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--shield .si__shield-body),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--shield .si__shield-body) {
    animation: si-tilt-sway 1.35s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--status-watching .si__eye-pupil),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-watching .si__eye-pupil) {
    animation: si-eye-look 1.65s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--status-planned .si__clock-min),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-planned .si__clock-min),
  :global(.uikit-icon-lab__card.si-hover .si--changelog .si__clock-min),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--changelog .si__clock-min) {
    transform-box: view-box;
    transform-origin: 12px 12px;
    animation: si-spin-slow 2.2s linear infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--status-planned .si__clock-hr),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-planned .si__clock-hr),
  :global(.uikit-icon-lab__card.si-hover .si--changelog .si__clock-hr),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--changelog .si__clock-hr) {
    transform-box: view-box;
    transform-origin: 12px 12px;
    animation: si-spin-slow 8.8s linear infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--changelog .si__hist-arc),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--changelog .si__hist-arc) {
    transform-box: view-box;
    transform-origin: 12px 12px;
    animation: si-spin-slow 4.2s linear infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--status-completed .si__check),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-completed .si__check) {
    animation: si-check-nod 1.25s ease-in-out infinite;
  }

  :global(.uikit-icon-lab__card.si-hover .si--status-on-hold .si__pause-l),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-on-hold .si__pause-l) {
    animation: si-pause-bar 1.2s ease-in-out infinite 0ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--status-on-hold .si__pause-r),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-on-hold .si__pause-r) {
    animation: si-pause-bar 1.2s ease-in-out infinite 240ms;
  }

  :global(.uikit-icon-lab__card.si-hover .si--status-dropped .si__cross-x),
  :global(.uikit-icon-lab__inspect-stage.si-hover .si--status-dropped .si__cross-x) {
    animation: si-cross-rock 1.3s ease-in-out infinite;
  }
</style>
