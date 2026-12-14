import { writable } from 'svelte/store';

export interface TitleBarPageDockTab {
  id: string;
  label: string;
  /** Компактный счётчик справа от подписи (например, число тайтлов во вкладке). */
  badge?: string | number;
  /** Визуальный разделитель перед вкладкой (разделяет группы вкладок). */
  dividerBefore?: boolean;
}

export interface TitleBarPageDockProfile {
  label: string;
  avatarUrl?: string;
  title?: string;
  onClick: (event: MouseEvent) => void;
}

export interface TitleBarPageDockSearch {
  open: boolean;
  value: string;
  placeholder: string;
  /** Подсказка автозаполнения (Tab для применения). */
  ghostText?: string;
  /** Короткий тег подсказки (например, 'keyfix' при исправлении раскладки). */
  ghostTag?: string;
  onOpenChange: (open: boolean) => void;
  onInput: (value: string) => void;
  onClear: () => void;
  onFocusChange?: (focused: boolean) => void;
  onKeydown?: (event: KeyboardEvent) => void;
}

export interface TitleBarPageDockAction {
  id: string;
  label: string;
  icon: string;
  position?: 'left' | 'right';
  active?: boolean;
  /** Компактный счётчик справа от иконки (новые записи в ленте). */
  badge?: string | number;
  /** Короткая текстовая подпись справа от иконки (нейтральная, например выбор источника). */
  text?: string;
  /** Компактная акцентная точка-индикатор (например, при активном фильтре или скрытом поиске). */
  accentDot?: boolean;
  disabled?: boolean;
  ariaHaspopup?: 'menu';
  ariaExpanded?: boolean;
  /** Оставлять кнопку доступной справа при открытом встроенном поиске островка. */
  keepInSearch?: boolean;
  onClick: (event: MouseEvent, anchorEl: HTMLButtonElement) => void;
}

export interface TitleBarPageDock {
  /** Название текущей страницы (например, «Главная», «Закладки»). */
  pageTitle: string;
  /** Дополнительный подзаголовок рядом с названием (например, «Франшиза и спин-оффы»). */
  subtitle?: string;
  /** Компактный индикатор загрузки в динамическом островке (например, «Загрузка тайтла»). */
  loading?: boolean;
  /** Компактный профиль-переключатель слева (например, для чужих закладок). */
  profile?: TitleBarPageDockProfile;
  /** Скрыть дублирующую компактную кнопку глобального поиска слева (например, на самой странице /search). */
  hideCompactSearch?: boolean;
  /** Встроенный поиск по текущей странице прямо в островке. */
  search?: TitleBarPageDockSearch;
  /** Вкладки текущей страницы — рендерятся кликабельной полосой прямо в верхней капсуле. */
  tabs?: TitleBarPageDockTab[];
  activeTabId?: string;
  onSelectTab?: (id: string) => void;
  onTabContextMenu?: (id: string, event: MouseEvent) => void;
  /** Контекстные кнопки действий слева или справа от вкладок. */
  actions?: TitleBarPageDockAction[];
}

export const titlebarPageDock = writable<TitleBarPageDock | null>(null);

export interface TitleBarSearchFilterAction {
  active: boolean;
  hasFilters: boolean;
  label?: string;
  onClick: () => void;
}

/** Кнопка фильтров справа внутри островка глобального поиска (на странице /search). */
export const titlebarSearchFilterAction = writable<TitleBarSearchFilterAction | null>(null);
