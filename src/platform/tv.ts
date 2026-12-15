/**
 * Единый адаптивный интерфейс: отдельный Android TV / Big Picture дизайн удалён.
 * Заглушка оставлена на переходный период для совместимости импортов.
 */
import { toCdnProxyUrl } from '../utils/posterUrl';

export function isTvBuild(): boolean {
  return false;
}

export function isBigPictureMode(): boolean {
  return false;
}

export function isTvMode(): boolean {
  return false;
}

export function getTvUiScale(): number {
  return 1;
}

export function tvPosterThumbUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return toCdnProxyUrl(url) || undefined;
}
