import { writable } from 'svelte/store';

export interface TitleBarPageDockTab {
  id: string;
  label: string;
}

export interface TitleBarPageDockAction {
  id: string;
  label: string;
  icon: string;
  position?: 'left' | 'right';
  active?: boolean;
  disabled?: boolean;
  onClick: (event: MouseEvent, anchorEl: HTMLButtonElement) => void;
}

export interface TitleBarPageDock {
  /** Название текущей страницы (например, «Главная», «Закладки»). */
  pageTitle: string;
  /** Дополнительный подзаголовок рядом с названием (например, «Франшиза и спин-оффы»). */
  subtitle?: string;
  /** Компактный индикатор загрузки в динамическом островке (например, «Загрузка тайтла»). */
  loading?: boolean;
  /** Вкладки текущей страницы — рендерятся кликабельной полосой прямо в верхней капсуле. */
  tabs?: TitleBarPageDockTab[];
  activeTabId?: string;
  onSelectTab?: (id: string) => void;
  onTabContextMenu?: (id: string, event: MouseEvent) => void;
  /** Контекстные кнопки действий слева или справа от вкладок. */
  actions?: TitleBarPageDockAction[];
}

export const titlebarPageDock = writable<TitleBarPageDock | null>(null);
