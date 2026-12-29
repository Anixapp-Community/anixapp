import { canDownloadTitles } from '../platform/downloads';
import * as Icons from '../components/uikit-v3/icons';

export type SidebarNavId =
  | 'home'
  | 'overview'
  | 'aniai'
  | 'fluo'
  | 'feed'
  | 'popular'
  | 'collections'
  | 'bookmarks'
  | 'downloads';

export interface SidebarNavItemDef {
  id: SidebarNavId;
  href: string;
  label: string;
  icon: string;
  /** Показать бейдж beta у пункта (например Лента). */
  beta?: boolean;
}

export const SIDEBAR_NAV_ITEMS: readonly SidebarNavItemDef[] = [
  { id: 'home', href: '/', label: 'Главная', icon: Icons.iconHome(18) },
  { id: 'overview', href: '/overview', label: 'Обзор', icon: Icons.iconCompass(18) },
  { id: 'aniai', href: '/aniai', label: 'AniAI', icon: Icons.iconSparkles(18), beta: true },
  { id: 'fluo', href: '/fluo', label: 'Fluo', icon: Icons.iconSignal(18) },
  { id: 'feed', href: '/feed', label: 'Лента', icon: Icons.iconNewspaper(18), beta: true },
  { id: 'popular', href: '/overview/popular', label: 'Популярное', icon: Icons.iconFlame(18) },
  { id: 'collections', href: '/collections', label: 'Коллекции', icon: Icons.iconLayoutGrid(18) },
  { id: 'bookmarks', href: '/bookmarks', label: 'Закладки', icon: Icons.iconBookmark(18) },
  ...(canDownloadTitles() ? [{ id: 'downloads' as const, href: '/downloads', label: 'Загрузки', icon: Icons.iconDownload(18) }] : []),
];

export const SIDEBAR_NAV_IDS: readonly SidebarNavId[] = SIDEBAR_NAV_ITEMS.map((item) => item.id);
