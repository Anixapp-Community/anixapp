import { getPath, getSearchParams } from '../router';

export type SidebarTabId =
  | 'home'
  | 'overview'
  | 'aniai'
  | 'fluo'
  | 'feed'
  | 'popular'
  | 'collections'
  | 'bookmarks'
  | 'downloads';

export const SIDEBAR_TAB_ROOTS: Record<SidebarTabId, string> = {
  home: '/',
  overview: '/overview',
  aniai: '/aniai',
  fluo: '/fluo',
  feed: '/feed',
  popular: '/overview/popular',
  collections: '/collections',
  bookmarks: '/bookmarks',
  downloads: '/downloads',
};

const HREF_TO_TAB = new Map(
  Object.entries(SIDEBAR_TAB_ROOTS).map(([id, root]) => [root, id as SidebarTabId]),
);

let activeSidebarTab: SidebarTabId = 'home';
const lastPaths = new Map<SidebarTabId, string>();

function getCurrentRoute(): string {
  const path = getPath();
  const query = getSearchParams().toString();
  return query ? `${path}?${query}` : path;
}

/** Путь явно принадлежит корню секции сайдбара (не release/search и т.п.) */
export function resolveTabFromPath(path: string): SidebarTabId | null {
  const pathname = path.split('?')[0] || '/';
  if (pathname === '/' || pathname === '') return 'home';
  if (pathname === '/overview') return 'overview';
  if (pathname === '/aniai' || pathname.startsWith('/aniai/')) return 'aniai';
  if (pathname === '/fluo' || pathname.startsWith('/fluo/')) return 'fluo';
  if (pathname === '/feed' || pathname.startsWith('/feed/')) return 'feed';
  if (pathname === '/overview/popular' || pathname.startsWith('/overview/popular/')) return 'popular';
  if (pathname === '/collections' || pathname.startsWith('/collections/') || pathname.startsWith('/collection/')) {
    return 'collections';
  }
  if (pathname === '/bookmarks' || pathname.startsWith('/bookmarks/')) return 'bookmarks';
  if (pathname === '/downloads' || pathname.startsWith('/downloads/')) return 'downloads';
  return null;
}

export function tabIdFromHref(href: string): SidebarTabId | null {
  return HREF_TO_TAB.get(href) ?? null;
}

function findTabOwningPath(path: string): SidebarTabId | null {
  if (lastPaths.get(activeSidebarTab) === path) return activeSidebarTab;
  for (const [id, saved] of lastPaths) {
    if (saved === path) return id;
  }
  return null;
}

export function initTabNavigation(path: string = getPath()): void {
  for (const [root, tab] of HREF_TO_TAB) lastPaths.set(tab, root);
  const initialPath = path.includes('?') || path !== getPath() ? path : getCurrentRoute();
  activeSidebarTab = resolveTabFromPath(initialPath) ?? 'home';
  lastPaths.set(activeSidebarTab, initialPath);
}

/** Вызывается после смены URL (navigate, popstate, hashchange). */
export function recordTabNavigation(to: string): void {
  const effectiveTo = to.includes('?') || to !== getPath() ? to : getCurrentRoute();
  activeSidebarTab = resolveTabFromPath(effectiveTo) ?? findTabOwningPath(effectiveTo) ?? activeSidebarTab;
  lastPaths.set(activeSidebarTab, effectiveTo);
}

export function prepareSidebarTabSwitch(href: string): string | null {
  const tabId = tabIdFromHref(href);
  if (!tabId) return null;

  const root = SIDEBAR_TAB_ROOTS[tabId];
  if (activeSidebarTab === tabId) {
    lastPaths.set(tabId, root);
    return root;
  }

  lastPaths.set(activeSidebarTab, getCurrentRoute());
  activeSidebarTab = tabId;
  return lastPaths.get(tabId) ?? root;
}

export function isSidebarTabActive(href: string, path: string = getPath()): boolean {
  const tabId = tabIdFromHref(href);
  if (!tabId) return false;

  const explicitTab = resolveTabFromPath(path);
  if (explicitTab !== null) return explicitTab === tabId;

  return activeSidebarTab === tabId;
}
