/**
 * Нативный движок геймпадов Sony (DualSense / DualShock 4 / DualShock 3)
 * и Xbox (360 / One / Series X|S) на базе Web Gamepad API.
 *
 * Работает на ПК (Electron + окно плеера) и ТВ (Android TV WebView, dev:all, Smart TV).
 * Поддерживает:
 * - Standard Gamepad mapping + fallback для raw Sony HID (hat-switch на оси 9).
 * - Автоопределение Sony vs Xbox с показом корректных подсказок кнопок.
 * - Повтор нажатий с ускорением для крестовины и левого стика.
 * - Плавный скролл правым стиком и триггерами L2/R2 (LT/RT).
 * - Переключение вкладок L1/R1 (LB/RB), быстрый поиск △/Y, меню Options/Menu.
 * - Прямое управление видеоплеером (пауза, перемотка, серии, фуллскрин, громкость).
 */
import { showToast } from '../stores/toast';
import {
  detectGamepadFamily,
  gamepadFamilyLabel,
  setConnectedGamepad,
  setInputMode,
  setPressedControllerKeys,
  type ControllerKeyId,
  type GamepadFamily,
} from '../stores/input-mode';
import {
  activateFocused,
  dispatchControllerAction,
  focusTitlebarOptions,
  handleBackAction,
  moveFocus,
  openFocusedOptions,
  scrollActiveContainer,
  switchActiveTabs,
  toggleSidebarFocus,
  type NavDirection,
} from './spatial-nav';
import { navigate } from '../stores/navigation';
import { openSearch } from '../search-controller';

const STICK_DEADZONE = 0.44;
const SCROLL_STICK_DEADZONE = 0.22;
const INITIAL_REPEAT_MS = 260;
const REPEAT_MS = 135;
const FAST_REPEAT_MS = 95;
const FAST_AFTER_MS = 520;

interface RepeatState {
  dir: NavDirection | null;
  startedAt: number;
  lastFiredAt: number;
}

interface MappedButtons {
  confirm: boolean; // Cross / A
  back: boolean; // Circle / B
  actionX: boolean; // Square / X
  actionY: boolean; // Triangle / Y
  lb: boolean; // L1 / LB
  rb: boolean; // R1 / RB
  lt: boolean; // L2 / LT
  rt: boolean; // R2 / RT
  select: boolean; // Share / View
  start: boolean; // Options / Menu
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  lsX: number;
  lsY: number;
  rsX: number;
  rsY: number;
}

function isPressed(btn: GamepadButton | undefined, threshold = 0.5): boolean {
  if (!btn) return false;
  return btn.pressed || btn.value >= threshold;
}

/**
 * Преобразует сырое состояние Gamepad в унифицированные кнопки.
 * Учитывает стандартный маппинг и raw HID раскладку DualShock 4 / DualSense.
 */
function readGamepadState(gp: Gamepad, family: GamepadFamily): MappedButtons {
  const b = gp.buttons;
  const a = gp.axes;

  const isRawSony = family === 'playstation' && gp.mapping !== 'standard' && b.length >= 10;

  if (isRawSony) {
    // Raw HID DualShock 4 / DualSense: 0=Square, 1=Cross, 2=Circle, 3=Triangle, 4=L1, 5=R1, 6=L2, 7=R2, 8=Share, 9=Options
    // Крестовина часто закодирована на оси 9 как hat-switch (-1..1).
    let up = false;
    let down = false;
    let left = false;
    let right = false;
    if (a.length > 9 && Number.isFinite(a[9])) {
      const hat = a[9];
      if (hat >= -1.05 && hat <= 1.05) {
        // Стандартные 8 позиций hat-switch (-1=N, -0.71=NE, -0.43=E, -0.14=SE, 0.14=S, 0.43=SW, 0.71=W, 1=NW)
        if (hat < -0.85 || hat > 0.85) up = true;
        if (hat > -0.85 && hat < -0.05) right = true;
        if (hat > -0.25 && hat < 0.55) down = true;
        if (hat > 0.35 && hat <= 1.05) left = true;
      }
    }
    return {
      confirm: isPressed(b[1]),
      back: isPressed(b[2]),
      actionX: isPressed(b[0]),
      actionY: isPressed(b[3]),
      lb: isPressed(b[4]),
      rb: isPressed(b[5]),
      lt: isPressed(b[6], 0.45),
      rt: isPressed(b[7], 0.45),
      select: isPressed(b[8]),
      start: isPressed(b[9]),
      up: up || isPressed(b[12]),
      down: down || isPressed(b[13]),
      left: left || isPressed(b[14]),
      right: right || isPressed(b[15]),
      lsX: a[0] ?? 0,
      lsY: a[1] ?? 0,
      rsX: a[2] ?? 0,
      rsY: a[5] ?? a[3] ?? 0,
    };
  }

  return {
    confirm: isPressed(b[0]),
    back: isPressed(b[1]),
    actionX: isPressed(b[2]),
    actionY: isPressed(b[3]),
    lb: isPressed(b[4]),
    rb: isPressed(b[5]),
    lt: isPressed(b[6], 0.45),
    rt: isPressed(b[7], 0.45),
    select: isPressed(b[8]),
    start: isPressed(b[9]),
    up: isPressed(b[12]),
    down: isPressed(b[13]),
    left: isPressed(b[14]),
    right: isPressed(b[15]),
    lsX: a[0] ?? 0,
    lsY: a[1] ?? 0,
    rsX: a[2] ?? 0,
    rsY: a[3] ?? 0,
  };
}

function isPlayerScreen(): boolean {
  const el = document.querySelector<HTMLElement>('.watch-page');
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 10 && r.height > 10;
}

const NON_GAMEPAD_ID_RE =
  /remote|tv\b|hdmi|cec|\bir\b|keyboard|mouse|touch|audio|headset|voice|mic\b|airmouse|mi\s*rc|xiaomi\s*rc|sber|yandex|google\s*tv|android\s*tv|fire\s*tv|consumer\s*control|virtual/i;

/** Отсеивает ТВ-пульты, CEC/HID-устройства и клавиатуры, которые Android TV / ОС иногда отдают в Gamepad API. */
function isLikelyRealGamepad(gp: Gamepad): boolean {
  const id = (gp.id || '').trim();
  if (NON_GAMEPAD_ID_RE.test(id)) return false;
  if (gp.mapping !== 'standard' && (gp.buttons?.length ?? 0) < 10) return false;
  if ((gp.buttons?.length ?? 0) < 6) return false;
  return true;
}

function isPlayerControlsVisible(): boolean {
  const el = document.querySelector<HTMLElement>('.watch-page');
  if (!el) return false;
  if (document.querySelector('.uiv2-popup-menu, .watch-popover, [role="dialog"]')) return true;
  return !el.classList.contains('watch-page--chrome-hidden');
}

function readDirection(s: MappedButtons): NavDirection | null {
  if (s.up) return 'up';
  if (s.down) return 'down';
  if (s.left) return 'left';
  if (s.right) return 'right';
  const ax = Math.abs(s.lsX);
  const ay = Math.abs(s.lsY);
  if (ax > STICK_DEADZONE || ay > STICK_DEADZONE) {
    if (ax >= ay) return s.lsX < 0 ? 'left' : 'right';
    return s.lsY < 0 ? 'up' : 'down';
  }
  return null;
}

export function initGamepadInput(opts: { silentToast?: boolean } = {}): () => void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return () => {};
  }

  let rafId = 0;
  let running = false;
  const prevButtons = new Map<number, MappedButtons>();
  const repeatStates = new Map<number, RepeatState>();
  const knownConnected = new Map<number, { family: GamepadFamily; id: string }>();

  function setModeForFamily(family: GamepadFamily) {
    setInputMode(
      family === 'playstation'
        ? 'gamepad-playstation'
        : family === 'xbox'
          ? 'gamepad-xbox'
          : 'gamepad-generic',
    );
  }

  function handleDirection(dir: NavDirection, family: GamepadFamily) {
    setModeForFamily(family);
    if (isPlayerScreen()) {
      if (!isPlayerControlsVisible()) {
        if (dir === 'left') {
          dispatchControllerAction('seekBack', 'gamepad');
          return;
        }
        if (dir === 'right') {
          dispatchControllerAction('seekForward', 'gamepad');
          return;
        }
        if (dir === 'up' || dir === 'down') {
          dispatchControllerAction('showControls', 'gamepad');
          return;
        }
      } else {
        const active = document.activeElement as HTMLElement | null;
        if (active?.classList.contains('watch-page__progress-wrap') && (dir === 'left' || dir === 'right')) {
          dispatchControllerAction(dir === 'left' ? 'seekBack' : 'seekForward', 'gamepad');
          return;
        }
        dispatchControllerAction('keepControls', 'gamepad');
      }
    }
    moveFocus(dir);
  }

  function handleButtonPress(btn: keyof MappedButtons, family: GamepadFamily) {
    setModeForFamily(family);
    const inPlayer = isPlayerScreen();
    const playerOverlay = inPlayer && isPlayerControlsVisible();

    switch (btn) {
      case 'confirm':
        if (inPlayer && !playerOverlay) {
          dispatchControllerAction('playPause', 'gamepad');
        } else {
          activateFocused();
        }
        break;
      case 'back':
        handleBackAction('gamepad');
        break;
      case 'actionX':
        if (inPlayer) {
          dispatchControllerAction('fullscreen', 'gamepad');
        } else {
          openFocusedOptions();
        }
        break;
      case 'actionY':
        if (inPlayer) {
          dispatchControllerAction('episodes', 'gamepad');
        } else {
          (window as unknown as { __anixOpenSearchDock?: boolean }).__anixOpenSearchDock = true;
          navigate('/search');
          window.setTimeout(() => openSearch(), 60);
        }
        break;
      case 'lb':
        if (inPlayer) {
          dispatchControllerAction('seekBack', 'gamepad');
        } else {
          switchActiveTabs(-1);
        }
        break;
      case 'rb':
        if (inPlayer) {
          dispatchControllerAction('seekForward', 'gamepad');
        } else {
          switchActiveTabs(1);
        }
        break;
      case 'lt':
        if (inPlayer) {
          dispatchControllerAction('prevEp', 'gamepad');
        } else {
          scrollActiveContainer(-420);
        }
        break;
      case 'rt':
        if (inPlayer) {
          dispatchControllerAction('nextEp', 'gamepad');
        } else {
          scrollActiveContainer(420);
        }
        break;
      case 'start':
        if (inPlayer) {
          dispatchControllerAction('playPause', 'gamepad');
        } else {
          toggleSidebarFocus();
        }
        break;
      case 'select':
        if (inPlayer) {
          dispatchControllerAction('episodes', 'gamepad');
        } else if (!focusTitlebarOptions()) {
          toggleSidebarFocus();
        }
        break;
      default:
        break;
    }
  }

  function syncConnectedList(silent = false) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const activeIndices = new Set<number>();
    let firstConnected: { family: GamepadFamily; id: string } | null = null;

    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected || !isLikelyRealGamepad(gp)) continue;
      activeIndices.add(gp.index);
      const family = detectGamepadFamily(gp.id);
      if (!firstConnected) firstConnected = { family, id: gp.id };
      if (!knownConnected.has(gp.index)) {
        knownConnected.set(gp.index, { family, id: gp.id });
        if (!silent && !opts.silentToast) {
          showToast(`Подключён геймпад ${gamepadFamilyLabel(family)}`, 'ok');
        }
      }
    }

    for (const idx of [...knownConnected.keys()]) {
      if (!activeIndices.has(idx)) {
        knownConnected.delete(idx);
        prevButtons.delete(idx);
        repeatStates.delete(idx);
      }
    }

    if (firstConnected) {
      setConnectedGamepad(firstConnected.family, firstConnected.id);
      startLoop();
    } else {
      setConnectedGamepad(null, '');
      stopLoop();
    }
  }

  const discreteButtons: (keyof MappedButtons)[] = [
    'confirm',
    'back',
    'actionX',
    'actionY',
    'lb',
    'rb',
    'lt',
    'rt',
    'select',
    'start',
  ];

  function poll(now: number) {
    if (!running) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let anyActive = false;
    const heldKeys = new Set<ControllerKeyId>();

    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected || !isLikelyRealGamepad(gp)) continue;
      anyActive = true;

      const info = knownConnected.get(gp.index) ?? { family: detectGamepadFamily(gp.id), id: gp.id };
      const cur = readGamepadState(gp, info.family);
      const prev = prevButtons.get(gp.index);

      if (cur.confirm) heldKeys.add('confirm');
      if (cur.back) heldKeys.add('back');
      if (cur.actionX) heldKeys.add('options');
      if (cur.actionY) heldKeys.add('search');
      if (cur.lb) heldKeys.add('lb');
      if (cur.rb) heldKeys.add('rb');
      if (cur.lt) heldKeys.add('lt');
      if (cur.rt) heldKeys.add('rt');
      if (cur.start || cur.select) heldKeys.add('menu');

      // Дискретные кнопки (по фронту нажатия)
      if (prev) {
        for (const key of discreteButtons) {
          if (cur[key] && !prev[key]) {
            handleButtonPress(key, info.family);
          }
        }
      }
      prevButtons.set(gp.index, cur);

      // Направления (крестовина + левый стик) с плавным контролируемым автоповтором
      const dir = readDirection(cur);
      if (dir) heldKeys.add(dir);
      const rep = repeatStates.get(gp.index) ?? { dir: null, startedAt: 0, lastFiredAt: 0 };
      if (dir !== rep.dir) {
        rep.dir = dir;
        rep.startedAt = now;
        rep.lastFiredAt = now;
        if (dir) {
          handleDirection(dir, info.family);
        }
      } else if (dir) {
        const heldMs = now - rep.startedAt;
        const interval = heldMs >= FAST_AFTER_MS
          ? FAST_REPEAT_MS
          : heldMs >= INITIAL_REPEAT_MS
            ? REPEAT_MS
            : INITIAL_REPEAT_MS;
        if (now - rep.lastFiredAt >= interval) {
          rep.lastFiredAt = now;
          handleDirection(dir, info.family);
        }
      }
      repeatStates.set(gp.index, rep);

      // Правый стик — плавный аналоговый скролл
      if (Math.abs(cur.rsY) > SCROLL_STICK_DEADZONE && !isPlayerScreen()) {
        setModeForFamily(info.family);
        const norm = (Math.abs(cur.rsY) - SCROLL_STICK_DEADZONE) / (1 - SCROLL_STICK_DEADZONE);
        const delta = Math.sign(cur.rsY) * norm * norm * 28;
        if (Math.abs(delta) > 0.5) {
          const el = document.getElementById('content') ?? document.querySelector<HTMLElement>('[data-page-scroll]');
          if (el) el.scrollTop += delta;
        }
      }
    }

    setPressedControllerKeys(heldKeys);

    if (anyActive) {
      rafId = requestAnimationFrame(poll);
    } else {
      stopLoop();
    }
  }

  function startLoop() {
    if (running) return;
    running = true;
    rafId = requestAnimationFrame(poll);
  }

  function stopLoop() {
    running = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const onConnected = () => syncConnectedList(false);
  const onDisconnected = () => {
    syncConnectedList(false);
    if (knownConnected.size === 0 && !opts.silentToast) {
      showToast('Геймпад отключён', 'info');
    }
  };

  window.addEventListener('gamepadconnected', onConnected);
  window.addEventListener('gamepaddisconnected', onDisconnected);

  // Проверяем уже подключённые контроллеры на старте (тихо, без лишнего тоста)
  syncConnectedList(true);

  return () => {
    stopLoop();
    window.removeEventListener('gamepadconnected', onConnected);
    window.removeEventListener('gamepaddisconnected', onDisconnected);
  };
}
