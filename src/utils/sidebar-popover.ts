const TRANSPARENT_SIDEBAR_SELECTOR = '.layout--sidebar-transparent, .layout--release-immersive';

/**
 * Единая X-координата левого края всех тултипов, попапов и карточек,
 * открывающихся справа от левой боковой панели (.sidebar).
 * - При скрытом фоне сайдбара (.layout--sidebar-transparent) или на странице релиза (.layout--release-immersive):
 *   ровно sidebarRight (56px = 8px от края капсулы, равно левому отступу 8px).
 * - При видимом фоне сайдбара: sidebarRight + 8 (64px = ровно 8px от границы панели, симметрично внутреннему отступу 8px).
 */
export function getSidebarPopoverX(anchorEl?: HTMLElement | null): number {
  const sidebar = anchorEl?.closest<HTMLElement>('.sidebar') ?? document.querySelector<HTMLElement>('.sidebar');
  const sidebarRight = sidebar ? Math.round(sidebar.getBoundingClientRect().right) : 56;
  const isTransparent = Boolean(
    anchorEl?.closest(TRANSPARENT_SIDEBAR_SELECTOR) ?? document.querySelector(TRANSPARENT_SIDEBAR_SELECTOR),
  );
  return sidebarRight + (isTransparent ? 0 : 8);
}
