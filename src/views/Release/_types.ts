export const LIST_STATUSES = [
  { id: 'watching',  label: 'Смотрю' },
  { id: 'planned',   label: 'В планах' },
  { id: 'completed', label: 'Просмотрено' },
  { id: 'on_hold',   label: 'Отложено' },
  { id: 'dropped',   label: 'Брошено' },
] as const;

export type ListStatusId = (typeof LIST_STATUSES)[number]['id'];

/** Строка титров на TV-странице релиза: «Источник: манга», «Студия: …». */
export interface ReleaseCreditRow {
  label: string;
  value: string;
  /** TV «О тайтле»: строка на всю ширину сетки (длинные значения). */
  wide?: boolean;
}
