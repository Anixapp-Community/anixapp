<script lang="ts">
  import { canDownloadTitles } from '../platform/downloads';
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

  type KeyShape = 'round' | 'lb' | 'rb' | 'lt' | 'rt' | 'menu' | 'pill' | 'dpad';
  type KeyIcon = 'dpad' | 'back' | 'menu' | 'up' | 'down' | 'left' | 'right';

  interface KeyCap {
    text: string;
    icon?: KeyIcon;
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
    if (p.startsWith('/downloads') && canDownloadTitles()) return 'Загрузки';
    return 'AnixApp';
  }

  function readActiveTitlebarTab(): string {
    const dock = $titlebarPageDock;
    if (dock?.tabs?.length && dock.activeTabId) {
      const found = dock.tabs.find((t) => t.id === dock.activeTabId);
      if (found?.label) return found.label;
    }
    if (typeof document === 'undefined') return '';
    const el = document.querySelector<HTMLElement>('.titlebar__page-tabs .ui-island-tabs__item--active');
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
        : { text: 'OK', tone: 'accent', shape: 'round', ids: ['confirm'] };

    const backCap: KeyCap = isPs
      ? { text: '○', tone: 'ps-circle', shape: 'round', ids: ['back'] }
      : isGp
        ? { text: 'B', tone: 'xb-b', shape: 'round', ids: ['back'] }
        : { text: 'back', icon: 'back', tone: 'neutral', shape: 'round', ids: ['back'] };

    const optionsCap: KeyCap = isPs
      ? { text: '□', tone: 'ps-square', shape: 'round', ids: ['options'] }
      : isGp
        ? { text: 'X', tone: 'xb-x', shape: 'round', ids: ['options'] }
        : { text: 'menu', icon: 'menu', tone: 'neutral', shape: 'round', ids: ['options'] };

    const dpadGroup: HintGroup = {
      keys: [
        { text: 'dpad', icon: 'dpad', tone: 'neutral', shape: 'dpad', ids: ['up', 'down', 'left', 'right'] },
      ],
      label: 'Навигация',
    };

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
        { text: 'up', icon: 'up', tone: 'neutral', shape: 'round', ids: ['up'] },
        { text: 'down', icon: 'down', tone: 'neutral', shape: 'round', ids: ['down'] },
      ],
      label,
    });

    const leftRightGroup = (label: string): HintGroup => ({
      keys: [
        { text: 'left', icon: 'left', tone: 'accent', shape: 'round', ids: ['left'] },
        { text: 'right', icon: 'right', tone: 'accent', shape: 'round', ids: ['right'] },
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
        { keys: [okCap], label: 'Искать' },
        { keys: [{ text: 'down', icon: 'down', tone: 'neutral', shape: 'round', ids: ['down'] }], label: 'К результатам' },
        { keys: [backCap], label: 'Скрыть ввод' },
      ];
    }

    // Левые / правые панели (Профиль, Уведомления, Настройки, Расписание, Комментарии)
    if (ov || ctx === 'drawer') {
      return [
        ...(!isGp ? [dpadGroup] : []),
        { keys: [okCap], label: 'Выбрать' },
        ...(caps.optionsLabel ? [{ keys: [optionsCap], label: caps.optionsLabel }] : []),
        ...(isGp && caps.hasTabs ? [tabsGroup] : []),
        ...(isGp && caps.canScroll ? [scrollGroup] : []),
        { keys: [backCap], label: 'Закрыть' },
      ];
    }

    if (ctx === 'sidebar') {
      return [
        upDownGroup('Выбор'),
        { keys: [okCap], label: 'Перейти' },
        { keys: [{ text: 'right', icon: 'right', tone: 'neutral', shape: 'round', ids: ['right'] }], label: 'К контенту' },
        { keys: [backCap], label: 'Закрыть' },
      ];
    }

    if (ctx === 'titlebar') {
      return [
        { keys: [okCap], label: 'Выбрать' },
        { keys: [{ text: 'down', icon: 'down', tone: 'neutral', shape: 'round', ids: ['down'] }], label: 'К контенту' },
        { keys: [backCap], label: 'Назад' },
        ...(isGp && caps.hasTabs ? [tabsGroup] : []),
        ...(isGp && caps.canScroll ? [scrollGroup] : []),
      ];
    }

    // Обычная страница (карточка или элемент контента): показываем только реально доступные действия
    const list: HintGroup[] = [
      ...(!isGp ? [dpadGroup] : []),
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
      list.push({ keys: [{ text: 'left', icon: 'left', tone: 'neutral', shape: 'round', ids: ['left'] }], label: 'Меню' });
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
              >
                {#if cap.icon === 'dpad'}
                  <svg class="controller-bar__key-svg controller-bar__key-svg--dpad" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M10 2.5 12.2 5.2H7.8L10 2.5Z" fill="currentColor" />
                    <path d="M10 17.5 12.2 14.8H7.8L10 17.5Z" fill="currentColor" />
                    <path d="M2.5 10 5.2 7.8v4.4L2.5 10Z" fill="currentColor" />
                    <path d="M17.5 10 14.8 7.8v4.4L17.5 10Z" fill="currentColor" />
                    <circle cx="10" cy="10" r="2.1" fill="currentColor" opacity="0.5" />
                  </svg>
                {:else if cap.icon === 'back'}
                  <svg class="controller-bar__key-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M6.8 4.2 3 8l3.8 3.8M3.4 8h6.2a3.2 3.2 0 1 1 0 6.4H7.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                {:else if cap.icon === 'menu'}
                  <svg class="controller-bar__key-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3 4.5h10M3 8h10M3 11.5h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                  </svg>
                {:else if cap.icon === 'up'}
                  <svg class="controller-bar__key-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M4.2 10 8 6.2 11.8 10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                {:else if cap.icon === 'down'}
                  <svg class="controller-bar__key-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M4.2 6.2 8 10 11.8 6.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                {:else if cap.icon === 'left'}
                  <svg class="controller-bar__key-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M10 4.2 6.2 8 10 11.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                {:else if cap.icon === 'right'}
                  <svg class="controller-bar__key-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M6.2 4.2 10 8 6.2 11.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                {:else}
                  {cap.text}
                {/if}
              </kbd>
            {/each}
          </span>
          <span class="controller-bar__label">{group.label}</span>
        </span>
      {/each}
    </div>
  </footer>
{/if}
