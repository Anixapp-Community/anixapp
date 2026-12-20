import { derived, get, writable } from 'svelte/store';
import type { ApiBulletin, ApiBulletinAction } from '../types/api';
import {
  BULLETIN_ACTION,
  dismissBulletin as persistDismissBulletin,
  fetchActiveBulletins,
  filterActiveBulletins,
  normalizeBulletinWebUrl,
  resolveBulletinInternalPath,
} from '../services/bulletins';
import { navigate } from './navigation';
import { showToast } from './toast';

const DOCKED_STORAGE_KEY = 'anixapp:docked-bulletins';

function readDockedIds(): number[] {
  try {
    const raw = localStorage.getItem(DOCKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    return [];
  }
}

function writeDockedIds(ids: number[]): void {
  try {
    localStorage.setItem(DOCKED_STORAGE_KEY, JSON.stringify([...new Set(ids)].slice(0, 30)));
  } catch { /* ignore */ }
}

export const bulletinsStore = writable<ApiBulletin[]>([]);
export const dockedBulletinIds = writable<number[]>(readDockedIds());

export interface BulletinMorphRect {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
}

export interface BulletinMorphSource {
  rect: BulletinMorphRect;
  subtitle?: string | null;
  iconUrl?: string | null;
  bgImageUrl?: string | null;
  strokeStart?: string | null;
  strokeEnd?: string | null;
  yearParts?: [string, string] | null;
  fromSidebarTile?: boolean;
}

export const bulletinWebModal = writable<{
  open: boolean;
  url: string;
  title: string;
  source: BulletinMorphSource | null;
}>({
  open: false,
  url: '',
  title: 'Итоги года',
  source: null,
});

export const bulletinDialogText = writable<{
  title: string;
  body: string;
} | null>(null);

/** Первый активный бюллетень, который должен показываться на «Главной» (не свёрнутый в сайдбар). */
export const homeBulletin = derived(
  [bulletinsStore, dockedBulletinIds],
  ([$list, $docked]) => {
    const dockedSet = new Set($docked);
    return $list.find((b) => !dockedSet.has(b.id)) ?? null;
  },
);

/** Первый свёрнутый в боковую панель активный бюллетень (показывается под «Продолжить просмотр»). */
export const sidebarDockedBulletin = derived(
  [bulletinsStore, dockedBulletinIds],
  ([$list, $docked]) => {
    const dockedSet = new Set($docked);
    return $list.find((b) => dockedSet.has(b.id)) ?? null;
  },
);

export async function refreshBulletins(opts?: {
  force?: boolean;
  authKey?: string;
}): Promise<void> {
  const list = await fetchActiveBulletins(opts);
  bulletinsStore.set(list);
}

export function dockBulletinToSidebar(bulletin: ApiBulletin): void {
  dockedBulletinIds.update((ids) => {
    if (ids.includes(bulletin.id)) return ids;
    const next = [...ids, bulletin.id];
    writeDockedIds(next);
    return next;
  });
}

export function undockBulletinToHome(bulletin: ApiBulletin): void {
  dockedBulletinIds.update((ids) => {
    const next = ids.filter((id) => id !== bulletin.id);
    writeDockedIds(next);
    return next;
  });
}

export function dismissBulletinItem(bulletin: ApiBulletin): void {
  persistDismissBulletin(bulletin);
  dockedBulletinIds.update((ids) => {
    const next = ids.filter((id) => id !== bulletin.id);
    writeDockedIds(next);
    return next;
  });
  bulletinsStore.update((list) => filterActiveBulletins(list));
}

export function openBulletinWeb(
  url: string,
  title = 'Итоги года',
  source: BulletinMorphSource | null = null,
): void {
  bulletinWebModal.set({
    open: true,
    url,
    title: title.trim() || 'Итоги года',
    source,
  });
}

export function closeBulletinWeb(): void {
  bulletinWebModal.update((s) => ({ ...s, open: false }));
}

export function closeBulletinDialog(): void {
  bulletinDialogText.set(null);
}

/** Извлекает 4-значный год (например, `2026` → `['20', '26']`) из заголовка/текста бюллетеня. */
export function extractBulletinYearParts(bulletin: ApiBulletin): [string, string] | null {
  const haystack = `${bulletin.title ?? ''} ${bulletin.text ?? ''}`;
  const m = haystack.match(/\b(20\d{2})\b/);
  if (!m) return null;
  return [m[1].slice(0, 2), m[1].slice(2, 4)];
}

/** Выполняет действие бюллетеня или кнопки. Возвращает `true`, если действие выполнено. */
export function executeBulletinAction(
  bulletin: ApiBulletin,
  action: ApiBulletinAction | null | undefined,
  source: BulletinMorphSource | null = null,
): boolean {
  if (!action) return false;
  const value = String(action.value ?? '').trim();

  switch (action.type) {
    case BULLETIN_ACTION.DIALOG: {
      if (value) {
        bulletinDialogText.set({
          title: bulletin.title?.trim() || 'Информация',
          body: value,
        });
      }
      return true;
    }
    case BULLETIN_ACTION.TOAST: {
      if (value) showToast(value);
      return true;
    }
    case BULLETIN_ACTION.RELEASE: {
      const id = Number(value);
      if (Number.isFinite(id) && id > 0) {
        navigate(`/release/${id}`);
        return true;
      }
      return false;
    }
    case BULLETIN_ACTION.COLLECTION: {
      const id = Number(value);
      if (Number.isFinite(id) && id > 0) {
        navigate(`/collection/${id}`);
        return true;
      }
      return false;
    }
    case BULLETIN_ACTION.LINK: {
      if (!value) return false;
      const internal = resolveBulletinInternalPath(value);
      if (internal) {
        navigate(internal);
        return true;
      }
      const webUrl = normalizeBulletinWebUrl(value);
      if (webUrl) {
        openBulletinWeb(webUrl, bulletin.title?.trim() || 'Итоги года', source);
        return true;
      }
      return false;
    }
    case BULLETIN_ACTION.DISMISS: {
      dismissBulletinItem(bulletin);
      return true;
    }
    case BULLETIN_ACTION.APP_ICON: {
      showToast('Смена иконки приложения поддерживается в Android-приложении Anixart');
      return true;
    }
    default:
      return false;
  }
}

export function triggerBulletinPrimaryAction(
  bulletin: ApiBulletin,
  source: BulletinMorphSource | null = null,
): boolean {
  const firstBtnAction = bulletin.buttons?.[0]?.action;
  if (firstBtnAction) return executeBulletinAction(bulletin, firstBtnAction, source);
  if (bulletin.action) return executeBulletinAction(bulletin, bulletin.action, source);
  return false;
}

export function isBulletinDocked(id: number): boolean {
  return get(dockedBulletinIds).includes(id);
}
