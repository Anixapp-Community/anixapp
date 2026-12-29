import { glyphs } from './glyphs';
import { shellGlyphs } from './shell';

type Glyph = {
  body: string;
  filled?: boolean;
  selected?: { body?: string; filled?: boolean; color?: string };
};

const pool = { ...glyphs, ...shellGlyphs, home: shellGlyphs['shell-home'] };
export type IconName = keyof typeof pool;
export const iconNames = Object.freeze((Object.keys(pool) as IconName[]).sort());

export function isIconName(name: string): name is IconName {
  return Object.prototype.hasOwnProperty.call(pool, name);
}

const toggles: Partial<Record<IconName, IconName>> = {
  play: 'pause', search: 'x', fullscreen: 'minimize', 'maximize-2': 'minimize-2',
  'chevron-down': 'chevron-up', 'chevron-right': 'chevron-down',
  volume: 'volume-x', 'volume-1': 'volume-x', 'volume-2': 'volume-x',
  bell: 'bell-ring', 'eye': 'eye-off', lock: 'lock-open',
};

/** Пары используют один цвет и тип заливки, поэтому могут меняться в одном SVG. */
export function iconPair(name: IconName) {
  const next = toggles[name];
  return next && isIconName(name) ? [pool[name].body, pool[next].body] : undefined;
}

export function iconParts(name: IconName, active = false) {
  if (!isIconName(name)) name = 'circle-help';
  const id = active ? toggles[name] ?? name : name;
  const glyph: Glyph = pool[id];
  const selected = active ? glyph.selected : undefined;
  const filled = selected?.filled ?? glyph.filled;
  let classes = 'ui-icon';
  if (id.startsWith('shell-')) {
    classes += ` si si--${id.slice(6)}`;
    if (selected || filled) classes += ' si--filled';
    if (selected && id === 'shell-pin') classes += ' si--pin-active';
  }
  if (id === 'verified-seal') classes += ' anix-verified-svg';
  return {
    id, classes,
    body: selected?.body ?? glyph.body,
    fill: filled ? 'currentColor' : 'none',
    stroke: filled ? 'none' : 'currentColor',
    color: selected?.color,
  };
}

/** Строка для пунктов меню. В разметку попадают только данные пула и проверенные числа/цвета. */
export function renderIcon(name: IconName, size = 20, active = false, tint?: string): string {
  const { id, classes, body, fill, stroke, color } = iconParts(name, active);
  const px = Number.isFinite(size) && size > 0 ? size : 20;
  const ink = tint && /^#[\da-f]{6}$/i.test(tint) ? tint : color;
  const attr = ink ? ` color="${ink}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" data-ukv3="UiIcon" data-icon="${id}" class="${classes}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="${fill}" stroke="${stroke}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"${attr} aria-hidden="true">${body}</svg>`;
}
