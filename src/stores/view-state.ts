import { tick } from 'svelte';
import { getPath, getSearchParams } from '../router';

/** Значимые query-параметры для ключа состояния экрана */
const STATE_QUERY_KEYS = ['tab', 'q', 'by', 'week', 'sort'] as const;

export interface ViewStateEntry<T = unknown> {
  data: T;
  scrollTop: number;
  savedAt: number;
}

const MAX_ENTRIES = 32;
const cache = new Map<string, ViewStateEntry>();

/** Пока true — saveViewState* не пишут (soft refresh remount не должен вернуть stale snapshot). */
let persistBlocked = false;

/** Активный экран регистрирует свой ключ — captureActiveScroll() сохранит scroll по нему */
let activeScrollKeyGetter: (() => string) | null = null;
let scrollRestorePending = false;

function touchKey(key: string, entry: ViewStateEntry) {
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest == null) break;
    cache.delete(oldest);
  }
}

/** Ключ маршрута с учётом значимых query-параметров */
export function buildViewStateKey(path?: string, extra?: Record<string, string | number | boolean | null | undefined>): string {
  const basePath = path ?? getPath();
  const params = getSearchParams();
  const parts: string[] = [basePath];
  for (const key of STATE_QUERY_KEYS) {
    const v = params.get(key);
    if (v) parts.push(`${key}=${v}`);
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v != null && v !== '') parts.push(`${k}=${String(v)}`);
    }
  }
  return parts.join('|');
}

export function saveViewState<T>(key: string, data: T, scrollTop = 0): void {
  if (persistBlocked) return;
  touchKey(key, { data, scrollTop, savedAt: Date.now() });
}

/** Soft refresh: не давать onDestroy/beforeNavigate вернуть устаревший снимок. */
export function blockViewStatePersist(): void {
  persistBlocked = true;
}

export function unblockViewStatePersist(): void {
  persistBlocked = false;
}

export function isViewStatePersistBlocked(): boolean {
  return persistBlocked;
}

export function getViewState<T>(key: string): ViewStateEntry<T> | null {
  const entry = cache.get(key);
  if (!entry) return null;
  touchKey(key, entry);
  return entry as ViewStateEntry<T>;
}

export function removeViewState(key: string): void {
  cache.delete(key);
}

export function invalidateViewStatePrefix(prefix: string): void {
  for (const key of [...cache.keys()]) {
    if (key === prefix || key.startsWith(`${prefix}|`)) cache.delete(key);
  }
}

export function getScrollContainer(): HTMLElement | null {
  return document.getElementById('content')
    ?? document.querySelector<HTMLElement>('[data-page-scroll]');
}

export function readScrollTop(): number {
  return getScrollContainer()?.scrollTop ?? 0;
}

/** Экран с кэшем вызывает в onMount; возвращает функцию отписки для onDestroy */
export function registerActiveScrollKey(getter: () => string): () => void {
  activeScrollKeyGetter = getter;
  return () => {
    if (activeScrollKeyGetter === getter) activeScrollKeyGetter = null;
  };
}

/** Есть ли у текущего экрана зарегистрированный ключ кэша (иначе capture запишет scroll не туда). */
export function hasActiveScrollKey(): boolean {
  return activeScrollKeyGetter != null;
}

/** Сохранить scroll уходящего экрана (до сброса DOM) */
export function captureActiveScroll(): void {
  const key = activeScrollKeyGetter?.() ?? buildViewStateKey();
  captureScrollForKey(key);
}

/** Сохранить полный снимок экрана перед навигацией (вызывать из anix:beforeNavigate) */
export function flushActiveViewState<T>(data: T): void {
  const key = activeScrollKeyGetter?.();
  if (!key) return;
  saveViewStateWithScroll(key, data);
}

/** Обновить scrollTop для существующего или пустого снимка */
export function captureScrollForKey(key: string, data?: unknown): void {
  const scrollTop = readScrollTop();
  const prev = cache.get(key);
  if (data !== undefined) {
    saveViewState(key, data, scrollTop);
    return;
  }
  if (prev) {
    touchKey(key, { ...prev, scrollTop });
  } else {
    touchKey(key, { data: null, scrollTop, savedAt: Date.now() });
  }
}

/** Номер последнего восстановления: новая вкладка отменяет то, что ещё тянет список к старой позиции. */
let restoreGen = 0;

export function resetScrollTop(): void {
  restoreGen += 1;
  scrollRestorePending = false;
  const el = getScrollContainer();
  if (el) el.scrollTop = 0;
}

export function isScrollRestorePending(): boolean {
  return scrollRestorePending;
}

/** Вызвать до отрисовки, чтобы отложенный сброс scroll не сработал раньше восстановления */
export function beginScrollRestore(): void {
  scrollRestorePending = true;
}

function hasCachedScrollForPath(path: string): boolean {
  for (const [key, entry] of cache) {
    if (!entry.scrollTop || entry.scrollTop <= 0) continue;
    if (key === path || key.startsWith(`${path}|`)) return true;
  }
  return false;
}

let resetGeneration = 0;

/** Сбросить scroll на новом маршруте, если экран не восстанавливает позицию сам */
export function resetScrollAfterRouteChange(): void {
  const generation = ++resetGeneration;
  const destPath = getPath();
  void (async () => {
    await tick();
    if (generation !== resetGeneration) return;
    await new Promise((r) => requestAnimationFrame(r));
    if (generation !== resetGeneration || destPath !== getPath()) return;
    if (scrollRestorePending || hasCachedScrollForPath(destPath)) return;
    resetScrollTop();
  })();
}

/** Восстановить scrollTop после отрисовки списка (ждёт подгрузку контента при infinite scroll) */
export async function restoreScrollTop(
  scrollTop: number,
  options: { maxWaitMs?: number } = {},
): Promise<void> {
  if (!scrollTop || scrollTop <= 0) {
    scrollRestorePending = false;
    return;
  }
  scrollRestorePending = true;
  const gen = ++restoreGen;
  const maxWaitMs = options.maxWaitMs ?? 8000;

  try {
    await tick();
    const el = getScrollContainer();
    if (!el) return;

    await new Promise<void>((resolve) => {
      const deadline = Date.now() + maxWaitMs;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        ro.disconnect();
        clearTimeout(timeoutId);
        resolve();
      };

      const apply = () => {
        if (gen !== restoreGen) {
          finish();
          return;
        }
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const target = Math.min(scrollTop, maxScroll);
        el.scrollTop = target;
        if (maxScroll >= scrollTop - 48 || Date.now() >= deadline) {
          requestAnimationFrame(() => {
            if (gen === restoreGen) el.scrollTop = target;
            finish();
          });
        }
      };

      const ro = new ResizeObserver(() => apply());
      ro.observe(el);

      const timeoutId = setTimeout(() => {
        apply();
        finish();
      }, maxWaitMs);

      apply();
    });
  } finally {
    scrollRestorePending = false;
  }
}

export function saveViewStateWithScroll<T>(key: string, data: T): void {
  const live = readScrollTop();
  const prev = cache.get(key);
  const prevScroll = prev?.scrollTop ?? 0;
  const scrollTop = live > 0 ? live : prevScroll;
  saveViewState(key, data, scrollTop);
}

/** Сохранить только данные; scroll берётся из кэша (flush/capture), не из DOM при onDestroy */
export function saveViewStateData<T>(key: string, data: T): void {
  const prev = cache.get(key);
  const scrollTop = prev?.scrollTop ?? readScrollTop();
  saveViewState(key, data, scrollTop);
}
