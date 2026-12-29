export interface UiTabItem {
  id: string;
  label: string;
  badge?: number | string;
  /** Вертикальный разделитель перед вкладкой */
  dividerBefore?: boolean;
}

export type UiIslandTabItem = UiTabItem;

export type UiSelectStatus = 'good' | 'medium' | 'bad' | 'offline' | 'neutral';

export type UiSelectOption = {
  value: string;
  label: string;
  /** Подпись под label */
  desc?: string;
  /** Мета справа (ping, «42 ms») */
  hint?: string;
  /** HTML-иконка */
  icon?: string;
  /** Цветовой индикатор слева */
  status?: UiSelectStatus;
  /** Предупреждение под desc */
  warning?: string;
  disabled?: boolean;
};

export type UiTooltipStatus = UiSelectStatus;

export type UiTooltipLine = {
  label: string;
  value: string;
};

export type UiPopupMenuItemType = 'action' | 'toggle' | 'radio' | 'slider' | 'label';

export type UiPopupMenuItem = {
  id: string;
  label: string;
  /** HTML иконки из локального пула */
  icon?: string;
  thumbnail?: string;
  blurThumbnail?: boolean;
  subtitle?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Разделитель перед пунктом */
  dividerBefore?: boolean;
  /** Вложенное меню (hover → панель рядом) */
  children?: UiPopupMenuItem[];
  /** Широкая панель подменю (длинные названия и т.п.) */
  submenuWide?: boolean;
  /** Кастомное подменю через snippet submenuContent */
  customSubmenu?: boolean;
  /** @deprecated используйте children / customSubmenu */
  hasSubmenu?: boolean;
  type?: UiPopupMenuItemType;
  /** Состояние toggle / radio */
  checked?: boolean;
  /** Не закрывать меню после клика */
  keepOpen?: boolean;
  /** Текущее значение для type: slider */
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  /** Подпись значения: у слайдера «1.00×», у обычного пункта — текущий выбор справа («Любой год») */
  valueText?: string;
  badgeText?: string;
  badgeTone?: 'accent';
  minLabel?: string;
  maxLabel?: string;
  /** Порог «быстрого» режима / предупреждения */
  warnAt?: number;
  warnText?: string;
  showReset?: boolean;
  resetValue?: number;
  resetLabel?: string;
  /** Кнопка справа от пункта (вне основного button — валидный HTML) */
  trailingIcon?: string;
  trailingLabel?: string;
  trailingActive?: boolean;
};

export type UiBackBarSegment = {
  label: string;
  /** Подсвеченная «текущая» секция */
  active?: boolean;
};

export type UiChoiceOption = {
  value: string | number;
  label: string;
  /** Необязательное пояснение под названием пункта. */
  description?: string;
  /** Предупреждение под пунктом (акцентная плашка). */
  warning?: string;
};
