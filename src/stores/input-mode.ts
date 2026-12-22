/**
 * Единое состояние активного устройства ввода (мышь, пульт ТВ, геймпад Sony / Xbox).
 * Синхронизирует `data-input-mode` и класс `input-nav-active` на `<html>`
 * для отображения фокус-кольца и корректных подсказок кнопок.
 */
import { writable, derived, get } from 'svelte/store';
import { isTvMode } from '../platform/tv';

export type GamepadFamily = 'xbox' | 'playstation' | 'generic';
export type InputMode = 'pointer' | 'remote' | 'gamepad-xbox' | 'gamepad-playstation' | 'gamepad-generic';
export type FocusContext = 'content' | 'card' | 'sidebar' | 'titlebar' | 'drawer' | 'sheet' | 'slider' | 'input';

export type ControllerKeyId =
  | 'confirm'
  | 'back'
  | 'options'
  | 'search'
  | 'lb'
  | 'rb'
  | 'lt'
  | 'rt'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'menu';

export interface ActiveOverlayInfo {
  title: string;
  subtitle?: string;
  hasTabs: boolean;
  isSheet: boolean;
  inSubmenu: boolean;
}

export interface PageCapabilities {
  /** Метка для кнопки X/□ (например «Опции», «Фильтры», «Параметры») или пустая строка, если действия нет. */
  optionsLabel: string;
  /** Есть ли на текущей странице / в активном оверлее переключаемые вкладки (LB/RB, L1/R1). */
  hasTabs: boolean;
  /** Можно ли прокручивать текущий контейнер (LT/RT, L2/R2). */
  canScroll: boolean;
}

const initialMode: InputMode = isTvMode() ? 'remote' : 'pointer';

export const inputMode = writable<InputMode>(initialMode);
export const focusContext = writable<FocusContext>('content');
export const activeOverlayInfo = writable<ActiveOverlayInfo | null>(null);
export const focusedEntityLabel = writable<string>('');
export const pageCapabilities = writable<PageCapabilities>({
  optionsLabel: '',
  hasTabs: false,
  canScroll: false,
});
export const pressedControllerKeys = writable<ReadonlySet<ControllerKeyId>>(new Set());
export const connectedGamepadFamily = writable<GamepadFamily | null>(null);

export function setPressedControllerKeys(next: Set<ControllerKeyId>): void {
  const prev = get(pressedControllerKeys);
  if (prev.size === next.size) {
    let same = true;
    for (const k of next) {
      if (!prev.has(k)) {
        same = false;
        break;
      }
    }
    if (same) return;
  }
  pressedControllerKeys.set(new Set(next));
}

export function setControllerKeyPressed(key: ControllerKeyId, pressed: boolean): void {
  const prev = get(pressedControllerKeys);
  if (pressed === prev.has(key)) return;
  const next = new Set(prev);
  if (pressed) next.add(key);
  else next.delete(key);
  pressedControllerKeys.set(next);
}
export const connectedGamepadName = writable<string>('');
export const gamepadConnected = derived(connectedGamepadFamily, ($f) => $f !== null);

/** Показывать ли фокус-кольцо и подсказки навигации (всегда на ТВ, либо при вводе с пульта/геймпада на ПК). */
export const navActive = derived(inputMode, ($mode) => isTvMode() || $mode !== 'pointer');

export function syncInputModeDom(mode: InputMode = get(inputMode)): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root.dataset.inputMode !== mode) root.dataset.inputMode = mode;
  root.classList.toggle('input-nav-active', isTvMode() || mode !== 'pointer');
}

export function setInputMode(mode: InputMode): void {
  if (get(inputMode) === mode) {
    syncInputModeDom(mode);
    return;
  }
  inputMode.set(mode);
  syncInputModeDom(mode);
}

export function setConnectedGamepad(family: GamepadFamily | null, name = ''): void {
  connectedGamepadFamily.set(family);
  connectedGamepadName.set(name);
  // Не переключаем режим ввода при пассивном подключении (на ТВ это часто перебивало пульт на Xbox);
  // переход в `gamepad-*` происходит только при реальном нажатии кнопок/стиков геймпада.
  if (!family && get(inputMode).startsWith('gamepad-')) {
    setInputMode(isTvMode() ? 'remote' : 'pointer');
  }
}

export function detectGamepadFamily(id: string): GamepadFamily {
  const s = (id || '').toLowerCase();
  if (
    /sony|playstation|dualsense|dualshock|ps[345]|054c|wireless controller/.test(s)
  ) {
    return 'playstation';
  }
  if (/xbox|xinput|microsoft|045e|x-box/.test(s)) {
    return 'xbox';
  }
  return 'generic';
}

export function gamepadFamilyLabel(family: GamepadFamily): string {
  if (family === 'playstation') return 'PlayStation';
  if (family === 'xbox') return 'Xbox';
  return 'Геймпад';
}
