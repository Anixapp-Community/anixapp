<script lang="ts">
  import { isTvMode } from '../platform/tv';
  import { currentPath } from '../stores/navigation';
  import { titlebarPageDock } from '../stores/titlebar-page-dock';
  import {
    activeOverlayInfo,
    focusContext,
    focusedEntityLabel,
    inputMode,
    pageCapabilities,
    pressedControllerKeys,
    type ActiveOverlayInfo,
    type ControllerKeyId,
    type FocusContext,
    type InputMode,
    type PageCapabilities,
  } from '../stores/input-mode';

  type KeyTone =
    | 'ps-cross'
    | 'ps-circle'
    | 'ps-triangle'
    | 'ps-square'
    | 'xb-a'
    | 'xb-b'
    | 'xb-y'
    | 'xb-x'
    | 'accent'
    | 'neutral';

  type KeyShape = 'round' | 'lb' | 'rb' | 'lt' | 'rt' | 'menu' | 'pill';

  interface KeyCap {
    text: string;
    tone: KeyTone;
    shape: KeyShape;
    ids: ControllerKeyId[];
  }

  interface HintGroup {
    keys: KeyCap[];
    label: string;
  }

  const visible = $derived(isTvMode() || $inputMode.startsWith('gamepad-'));

  $effect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('has-controller-bar', visible);
    return () => document.documentElement.classList.remove('has-controller-bar');
  });

  function routeSectionName(path: string): string {
    const p = (path || '/').split('?')[0];
    if (p === '/' || p === '') return 'Главная';
    if (p.startsWith('/overview/popular')) return 'Популярное';
    if (p.startsWith('/overview')) return 'Обзор';
    if (p.startsWith('/collections')) return 'Коллекции';
    if (p.startsWith('/collection/')) return 'Коллекция';
    if (p.startsWith('/bookmarks')) return 'Закладки';
    if (p.startsWith('/feed')) return 'Лента';
    if (p.startsWith('/fluo')) return 'Fluo';
    if (p.startsWith('/aniai')) return 'AniAI';
    if (p.startsWith('/search')) return 'Поиск';
    if (p.startsWith('/release/')) return 'Тайтл';
    if (p.startsWith('/downloads')) return 'Загрузки';
    return 'AnixApp';
  }

  function readActiveTitlebarTab(): string {
    const dock = $titlebarPageDock;
    if (dock?.tabs?.length && dock.activeTabId) {
      const found = dock.tabs.find((t) => t.id === dock.activeTabId);
      if (found?.label) return found.label;
    }
    if (typeof document === 'undefined') return '';
    const el = document.querySelector<HTMLElement>('.titlebar__page-tab-item--active');
    if (!el) return '';
    return (el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  const breadcrumb = $derived.by((): { primary: string; secondary: string } => {
    const ov = $activeOverlayInfo;
    const ctx = $focusContext;
    const entity = $focusedEntityLabel;
    const section = routeSectionName($currentPath);

    if (ov) {
      return {
        primary: ov.title,
        secondary: ov.subtitle || (ov.isSheet && entity ? entity : ''),
      };
    }

    if (ctx === 'sidebar') {
      return {
        primary: 'Меню',
        secondary: entity || section,
      };
    }

    if (ctx === 'input') {
      return {
        primary: 'Поиск',
        secondary: 'Ввод запроса',
      };
    }

    if (ctx === 'card' && entity) {
      return {
        primary: section,
        secondary: entity,
      };
    }

    const tabLabel = readActiveTitlebarTab();
    if (tabLabel && tabLabel !== section) {
      return { primary: section, secondary: tabLabel };
    }
    if (entity && entity !== section) {
      return { primary: section, secondary: entity };
    }
    return { primary: section, secondary: '' };
  });

  function buildHints(
    mode: InputMode,
    ctx: FocusContext,
    ov: ActiveOverlayInfo | null,
    caps: PageCapabilities,
  ): HintGroup[] {
    const isPs = mode === 'gamepad-playstation';
    const isGp = isPs || mode === 'gamepad-xbox' || mode === 'gamepad-generic';

    const okCap: KeyCap = isPs
      ? { text: '✕', tone: 'ps-cross', shape: 'round', ids: ['confirm'] }
      : isGp
        ? { text: 'A', tone: 'xb-a', shape: 'round', ids: ['confirm'] }
        : { text: 'OK', tone: 'accent', shape: 'pill', ids: ['confirm'] };

    const backCap: KeyCap = isPs
      ? { text: '○', tone: 'ps-circle', shape: 'round', ids: ['back'] }
      : isGp
        ? { text: 'B', tone: 'xb-b', shape: 'round', ids: ['back'] }
        : { text: '←', tone: 'neutral', shape: 'pill', ids: ['back'] };

    const optionsCap: KeyCap = isPs
      ? { text: '□', tone: 'ps-square', shape: 'round', ids: ['options'] }
      : isGp
        ? { text: 'X', tone: 'xb-x', shape: 'round', ids: ['options'] }
        : { text: 'Меню', tone: 'neutral', shape: 'pill', ids: ['options'] };

    const searchCap: KeyCap = isPs
      ? { text: '△', tone: 'ps-triangle', shape: 'round', ids: ['search'] }
      : isGp
        ? { text: 'Y', tone: 'xb-y', shape: 'round', ids: ['search'] }
        : { text: 'Поиск', tone: 'neutral', shape: 'pill', ids: ['search'] };

    const menuCap: KeyCap = isPs
      ? { text: 'OPT', tone: 'neutral', shape: 'menu', ids: ['menu'] }
      : { text: '≡', tone: 'neutral', shape: 'menu', ids: ['menu'] };

    const tabsGroup: HintGroup = isPs
      ? {
          keys: [
            { text: 'L1', tone: 'neutral', shape: 'lb', ids: ['lb'] },
            { text: 'R1', tone: 'neutral', shape: 'rb', ids: ['rb'] },
          ],
          label: 'Вкладки',
        }
      : isGp
        ? {
            keys: [
              { text: 'LB', tone: 'neutral', shape: 'lb', ids: ['lb'] },
              { text: 'RB', tone: 'neutral', shape: 'rb', ids: ['rb'] },
            ],
            label: 'Вкладки',
          }
        : {
            keys: [
              { text: 'PgUp', tone: 'neutral', shape: 'lb', ids: ['lb'] },
              { text: 'PgDn', tone: 'neutral', shape: 'rb', ids: ['rb'] },
            ],
            label: 'Вкладки',
          };

    const scrollGroup: HintGroup = isPs
      ? {
          keys: [
            { text: 'L2', tone: 'neutral', shape: 'lt', ids: ['lt'] },
            { text: 'R2', tone: 'neutral', shape: 'rt', ids: ['rt'] },
          ],
          label: 'Листать',
        }
      : {
          keys: [
            { text: 'LT', tone: 'neutral', shape: 'lt', ids: ['lt'] },
            { text: 'RT', tone: 'neutral', shape: 'rt', ids: ['rt'] },
          ],
          label: 'Листать',
        };

    const upDownGroup = (label: string): HintGroup => ({
      keys: [
        { text: '▲', tone: 'neutral', shape: 'pill', ids: ['up'] },
        { text: '▼', tone: 'neutral', shape: 'pill', ids: ['down'] },
      ],
      label,
    });

    const leftRightGroup = (label: string): HintGroup => ({
      keys: [
        { text: '◀', tone: 'accent', shape: 'pill', ids: ['left'] },
        { text: '▶', tone: 'accent', shape: 'pill', ids: ['right'] },
      ],
      label,
    });

    // Открытая шторка опций
    if (ov?.isSheet || ctx === 'sheet') {
      return [
        { keys: [okCap], label: 'Выбрать' },
        upDownGroup('Выбор'),
        { keys: [backCap], label: ov?.inSubmenu ? 'Назад' : 'Закрыть' },
      ];
    }

    if (ctx === 'slider') {
      return [
        leftRightGroup('Значение'),
        upDownGroup('Пункт'),
        { keys: [backCap], label: 'Закрыть' },
      ];
    }

    if (ctx === 'input') {
      return [
        { keys: [{ text: 'Enter', tone: 'accent', shape: 'pill', ids: ['confirm'] }], label: 'Искать' },
        { keys: [{ text: '▼', tone: 'neutral', shape: 'pill', ids: ['down'] }], label: 'К результатам' },
        { keys: [backCap], label: 'Скрыть ввод' },
      ];
    }

    // Левые / правые панели (Профиль, Уведомления, Настройки, Расписание, Комментарии)
    if (ov || ctx === 'drawer') {
      return [
        { keys: [okCap], label: 'Выбрать' },
        ...(caps.optionsLabel ? [{ keys: [optionsCap], label: caps.optionsLabel }] : []),
        ...(caps.hasTabs ? [tabsGroup] : []),
        ...(isGp && caps.canScroll ? [scrollGroup] : []),
        { keys: [backCap], label: 'Закрыть' },
      ];
    }

    if (ctx === 'sidebar') {
      return [
        { keys: [okCap], label: 'Перейти' },
        { keys: [{ text: '▶', tone: 'neutral', shape: 'pill', ids: ['right'] }], label: 'К контенту' },
        { keys: [backCap], label: 'Закрыть' },
      ];
    }

    if (ctx === 'titlebar') {
      return [
        { keys: [okCap], label: 'Выбрать' },
        { keys: [{ text: '▼', tone: 'neutral', shape: 'pill', ids: ['down'] }], label: 'К контенту' },
        { keys: [backCap], label: 'Назад' },
        ...(caps.hasTabs ? [tabsGroup] : []),
        ...(isGp && caps.canScroll ? [scrollGroup] : []),
      ];
    }

    // Обычная страница (карточка или элемент контента): показываем только реально доступные действия
    const list: HintGroup[] = [
      { keys: [okCap], label: ctx === 'card' ? 'Открыть' : 'Выбрать' },
      { keys: [backCap], label: 'Назад' },
    ];

    if (caps.optionsLabel) {
      list.push({ keys: [optionsCap], label: caps.optionsLabel });
    }

    if (isGp) {
      list.push({ keys: [searchCap], label: 'Поиск' });
      if (caps.hasTabs) list.push(tabsGroup);
      if (caps.canScroll) list.push(scrollGroup);
      list.push({ keys: [menuCap], label: 'Меню' });
    } else {
      if (caps.hasTabs) list.push(tabsGroup);
      list.push({ keys: [{ text: '◀', tone: 'neutral', shape: 'pill', ids: ['left'] }], label: 'Меню' });
    }

    return list;
  }

  const hints = $derived(buildHints($inputMode, $focusContext, $activeOverlayInfo, $pageCapabilities));
  const pressed = $derived($pressedControllerKeys);

  function isCapPressed(cap: KeyCap): boolean {
    for (const id of cap.ids) {
      if (pressed.has(id)) return true;
    }
    return false;
  }

  function isGroupPressed(group: HintGroup): boolean {
    return group.keys.some(isCapPressed);
  }
</script>

{#if visible}
  <footer class="controller-bar" aria-hidden="true">
    <div class="controller-bar__left">
      <span class="controller-bar__primary">{breadcrumb.primary}</span>
      {#if breadcrumb.secondary}
        <span class="controller-bar__sep">·</span>
        <span class="controller-bar__secondary">{breadcrumb.secondary}</span>
      {/if}
    </div>

    <div class="controller-bar__hints">
      {#each hints as group (group.label + group.keys.map((k) => k.text).join())}
        <span class="controller-bar__item" class:controller-bar__item--pressed={isGroupPressed(group)}>
          <span class="controller-bar__keys">
            {#each group.keys as cap (cap.text)}
              <kbd
                class="controller-bar__key controller-bar__key--{cap.tone} controller-bar__key--{cap.shape}"
                class:controller-bar__key--pressed={isCapPressed(cap)}
              >{cap.text}</kbd>
            {/each}
          </span>
          <span class="controller-bar__label">{group.label}</span>
        </span>
      {/each}
    </div>
  </footer>
{/if}
