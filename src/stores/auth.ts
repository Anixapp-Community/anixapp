import { get, writable } from 'svelte/store';
import { isAndroidWatchStats, setNativeWatchStatsProfile } from '../native/anix-watch-stats';

export type AppScreen = 'offline' | 'login' | 'main';

/** Стартуем в main — проблемы сети показываем баннером в titlebar, не fullscreen. */
export const appScreen = writable<AppScreen>('main');

/** Есть сохранённый токен Anixart */
export const isAuthenticated = writable(false);
export const activeProfileId = writable<number | null>(null);
let nativeProfileId: number | null | undefined;
let profileUpdate = Promise.resolve();

function updateActiveProfile(hasToken: boolean, profileId?: number | null): Promise<void> {
  const id = hasToken && typeof profileId === 'number' && Number.isSafeInteger(profileId) && profileId > 0
    ? profileId : null;
  activeProfileId.set(id);
  if (!isAndroidWatchStats()) return Promise.resolve();
  profileUpdate = profileUpdate.then(async () => {
    if (id === nativeProfileId) return;
    try {
      await setNativeWatchStatsProfile(id);
      nativeProfileId = id;
    } catch {
      // Сборки без плагина статистики по-прежнему могут авторизоваться.
    }
  });
  return profileUpdate;
}

/**
 * false, пока getStatus не завершился.
 * До этого isAuthenticated=false не значит «гость» — страницы не должны рисовать «нужен вход».
 */
export const authReady = writable(false);

/** Модалка входа поверх приложения (гость открыл защищённый раздел) */
export const loginPromptOpen = writable(false);

export async function syncAuthStatus(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.anixApi?.auth?.getStatus) {
    isAuthenticated.set(false);
    activeProfileId.set(null);
    return false;
  }
  try {
    const { hasToken, profileId } = await window.anixApi.auth.getStatus();
    const ok = !!hasToken;
    isAuthenticated.set(ok);
    await updateActiveProfile(ok, profileId);
    return ok;
  } catch {
    // Плохое соединение / сбой IPC — не считаем «гость» и не триггерим окно входа
    return get(isAuthenticated);
  }
}

/** Первый boot: узнать токен и разрешить монтирование маршрутов. */
export async function resolveAuth(): Promise<{ known: boolean; hasToken: boolean }> {
  try {
    if (typeof window === 'undefined' || !window.anixApi?.auth?.getStatus) {
      isAuthenticated.set(false);
      activeProfileId.set(null);
      return { known: true, hasToken: false };
    }
    const status = await window.anixApi.auth.getStatus();
    const hasToken = !!status?.hasToken;
    isAuthenticated.set(hasToken);
    await updateActiveProfile(hasToken, status?.profileId);
    return { known: true, hasToken };
  } catch {
    return { known: false, hasToken: get(isAuthenticated) };
  } finally {
    authReady.set(true);
  }
}

export function openLoginPrompt(): void {
  loginPromptOpen.set(true);
}

export function closeLoginPrompt(): void {
  loginPromptOpen.set(false);
}

/** true — можно продолжать; false — показан логин (или сессия ещё не известна) */
export function requireAuth(): boolean {
  if (!get(authReady)) return false;
  if (get(isAuthenticated)) return true;
  openLoginPrompt();
  return false;
}

/** Разделы, которым нужен аккаунт (гости смотрят главную/каталог/релизы) */
export function pathRequiresAuth(path: string): boolean {
  const p = (path.split('?')[0] || '/').replace(/\/+$/, '') || '/';
  if (p === '/bookmarks' || p.startsWith('/bookmarks/')) return true;
  if (p === '/notifications') return true;
  if (p === '/feed/write') return true;
  if (
    p === '/collections/my'
    || p === '/collections/create'
    || p.startsWith('/collections/edit/')
  ) {
    return true;
  }
  if (/^\/profile\/(votes|lists)$/.test(p)) return true;
  return false;
}

/** После входа/выхода — обновить профиль в UI */
export function notifyAuthChanged(): void {
  window.dispatchEvent(new CustomEvent('anix:authChanged'));
}

/**
 * Смена / выход из аккаунта: синхронизация + полная перезагрузка,
 * чтобы все экраны подтянули данные нового профиля.
 */
export async function applyAccountSessionChange(): Promise<void> {
  await syncAuthStatus();
  notifyAuthChanged();
  try {
    window.location.reload();
  } catch {
    /* ignore */
  }
}
