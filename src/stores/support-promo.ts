import { writable } from 'svelte/store';
import { requestOpenExternal } from '../utils/external-link';

/**
 * «Поддержать AnixApp» (Supporter+): переход на сайт и одноразовое уведомление после входа.
 * Флаги живут в localStorage — промо показывается один раз на установку.
 */

const PROMO_SEEN_KEY = 'anixapp.supportPromo.seen.v1';
const TV_PROMO_DAY_KEY = 'anixapp.supportPromo.tvDay.v1';
const MODAL_SEEN_KEY = 'anixapp.supportModal.seen.v1';

/** Страница поддержки Supporter+ на сайте AnixApp. */
export const SUPPORT_PAGE_URL = 'https://anixapp.com/plus';
/** Telegram-бот, через который оформляется поддержка (тот же, что в anixback BADGE_BOT_USERNAME). */
export const SUPPORT_BOT_USERNAME = 'anixapp_bot';

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, '1');
  } catch {
    /* private mode — покажем ещё раз, не страшно */
  }
}

export const supportModalOpen = writable(false);

/** true, пока страницу поддержки ни разу не открывали — подсвечиваем алмаз в боковой панели. */
export const supportModalUnseen = writable(!readFlag(MODAL_SEEN_KEY));

export function openSupportModal(): void {
  supportModalOpen.set(false);
  supportModalUnseen.set(false);
  writeFlag(MODAL_SEEN_KEY);
  // Страницу поддержки уже открыли — уведомление больше не нужно.
  writeFlag(PROMO_SEEN_KEY);
  requestOpenExternal(SUPPORT_PAGE_URL);
}

export function closeSupportModal(): void {
  supportModalOpen.set(false);
}

export function isSupportPromoSeen(): boolean {
  return readFlag(PROMO_SEEN_KEY);
}

export function markSupportPromoSeen(): void {
  writeFlag(PROMO_SEEN_KEY);
}

function getLocalDayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** ТВ-версия: показываем уведомление один раз в календарный день. */
export function isTvSupportPromoShownToday(): boolean {
  try {
    return localStorage.getItem(TV_PROMO_DAY_KEY) === getLocalDayKey();
  } catch {
    return false;
  }
}

export function markTvSupportPromoShownToday(): void {
  try {
    localStorage.setItem(TV_PROMO_DAY_KEY, getLocalDayKey());
  } catch {
    /* ignore */
  }
}

/** Supporter+ tier badges (teer-1…3) open the support page when clicked anywhere. */
export function isSupportBadge(slug: string): boolean {
  return /^teer-\d+$/.test(slug);
}

/** Click/keyboard handler for a Supporter+ badge: open the support page, don't trigger the parent (profile link). */
export function onSupportBadgeActivate(e: MouseEvent | KeyboardEvent): void {
  if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  e.stopPropagation();
  openSupportModal();
}
