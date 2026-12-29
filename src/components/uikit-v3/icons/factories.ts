// Строковые фабрики нужны в данных меню и в шаблонах с готовым SVG.
import { renderIcon, isIconName } from './registry';

export const iconArrowDown = (size = 20) => renderIcon('arrow-down', size);
export const iconArrowLeft = (size = 20) => renderIcon('arrow-left', size);
export const iconArrowRight = (size = 20) => renderIcon('arrow-right', size);
export const iconArrowUp = (size = 20) => renderIcon('arrow-up', size);
export const iconArrowUpDown = (size = 18) => renderIcon('arrow-up-down', size);
export const iconAtSign = (size = 18) => renderIcon('at-sign', size);
export const iconAudioLines = (size = 18) => renderIcon('audio-lines', size);
export const iconAward = (size = 18) => renderIcon('award', size);
export const iconBan = (size = 18) => renderIcon('ban', size);
export const iconBell = (size = 20) => renderIcon('bell', size);
export const iconBellFilled = (size = 20) => renderIcon('bell-filled', size);
export const iconBellPlus = (size = 20) => renderIcon('bell-plus', size);
export const iconBellRing = (size = 20, accent = false) => renderIcon('bell-ring', size, accent);
export const iconBold = (size = 16) => renderIcon('bold', size);
export const iconBookOpen = (size = 16) => renderIcon('book-open', size);
export const iconBookmark = (size = 20) => renderIcon('bookmark', size);
export const iconCalendar = (size = 18) => renderIcon('calendar', size);
export const iconCheck = (size = 18) => renderIcon('check', size);
export const iconChevronDown = (size = 20) => renderIcon('chevron-down', size);
export const iconChevronLeft = (size = 20) => renderIcon('chevron-left', size);
export const iconChevronRight = (size = 20) => renderIcon('chevron-right', size);
export const iconChevronUp = (size = 20) => renderIcon('chevron-up', size);
export const iconCircleCheck = (size = 14) => renderIcon('circle-check', size);
export const iconCircleUser = (size = 16) => renderIcon('circle-user', size);
export const iconClipboardList = (size = 18) => renderIcon('clipboard-list', size);
export const iconClock = (size = 14) => renderIcon('clock', size);
export const iconCodeXml = (size = 16) => renderIcon('code-xml', size);
export const iconCompass = (size = 20) => renderIcon('compass', size);
export const iconCopy = (size = 16) => renderIcon('copy', size);
export const iconDownload = (size = 20) => renderIcon('download', size);
export const iconExternalLink = (size = 16) => renderIcon('external-link', size);
export const iconEye = (size = 18) => renderIcon('eye', size);
export const iconEyeOff = (size = 18) => renderIcon('eye-off', size);
export const iconFastRewindTime = (size = 18) => renderIcon('fast-rewind-time', size);
export const iconFileVideo = (size = 18) => renderIcon('file-video', size);
export const iconFilm = (size = 20) => renderIcon('film', size);
export const iconFlag = (size = 18, filled = false) => renderIcon('bookmark', size, filled);
export const iconFlame = (size = 18) => renderIcon('flame', size);
export const iconFolder = (size = 18) => renderIcon('folder', size);
export const iconGauge = (size = 18) => renderIcon('gauge', size);
export const iconGift = (size = 18) => renderIcon('gift', size);
export const iconGlobe = (size = 16) => renderIcon('globe', size);
export const iconGripVertical = (size = 18) => renderIcon('grip-vertical', size);
export const iconHash = (size = 16) => renderIcon('hash', size);
export const iconHeading = (size = 16) => renderIcon('heading', size);
export const iconHeart = (size = 18, filled = false) => renderIcon('heart', size, filled);
export const iconHome = (size = 20) => renderIcon('home', size);
export const iconHomeNav = (size = 24) => renderIcon('home-nav', size);
export const iconImage = (size = 18) => renderIcon('image', size);
export const iconInfo = (size = 16) => renderIcon('info', size);
export const iconItalic = (size = 16) => renderIcon('italic', size);
export const iconKeyRound = (size = 18) => renderIcon('key-round', size);
export const iconLayoutGrid = (size = 20) => renderIcon('layout-grid', size);
export const iconLayoutList = (size = 20) => renderIcon('layout-list', size);
export const iconLink = (size = 16) => renderIcon('link', size);
export const iconList = (size = 16) => renderIcon('list', size);
export const iconListChecks = (size = 20) => renderIcon('list-checks', size);
export const iconListOrdered = (size = 16) => renderIcon('list-ordered', size);
export const iconListVideo = (size = 18) => renderIcon('list-video', size);
export const iconLobbyCollapse = (size = 20) => renderIcon('lobby-collapse', size);
export const iconLobbyCreate = (size = 20) => renderIcon('lobby-create', size);
export const iconLobbyExpand = (size = 20) => renderIcon('lobby-expand', size);
export const iconLock = (size = 18) => renderIcon('lock', size);
export const iconLockOpen = (size = 18) => renderIcon('lock-open', size);
export const iconLogOut = (size = 20) => renderIcon('log-out', size);
export const iconLoginHistory = (size = 18) => renderIcon('login-history', size);
export const iconMail = (size = 18) => renderIcon('mail', size);
export const iconMaximize2 = (size = 20) => renderIcon('maximize-2', size);
export const iconMessageCircle = (size = 16) => renderIcon('message-circle', size);
export const iconMessageSquareX = (size = 18) => renderIcon('message-square-x', size);
export const iconMic = (size = 18) => renderIcon('mic', size);
export const iconMinimize2 = (size = 20) => renderIcon('minimize-2', size);
export const iconMinus = (size = 16) => renderIcon('minus', size);
export const iconMoon = (size = 16) => renderIcon('moon', size);
export const iconMoreHorizontal = (size = 20) => renderIcon('more-horizontal', size);
export const iconMoreVertical = (size = 20) => renderIcon('more-vertical', size);
export const iconNewspaper = (size = 18) => renderIcon('newspaper', size);
export const iconPalette = (size = 16) => renderIcon('palette', size);
export const iconPanelTop = (size = 16) => renderIcon('panel-top', size);
export const iconPaperclip = (size = 16) => renderIcon('paperclip', size);
export const iconPause = (size = 20) => renderIcon('pause', size);
export const iconPencil = (size = 18) => renderIcon('pencil', size);
export const iconPictureInPicture = (size = 20) => renderIcon('picture-in-picture', size);
export const iconPin = (size = 16) => renderIcon('pin', size);
export const iconPlay = (size = 20) => renderIcon('play', size);
export const iconPlus = (size = 18) => renderIcon('plus', size);
export const iconPopular = (size = 24) => renderIcon('popular', size);
export const iconQrCode = (size = 20) => renderIcon('qr-code', size);
export const iconQuote = (size = 16) => renderIcon('quote', size);
export const iconRefreshCw = (size = 18) => renderIcon('refresh-cw', size);
export const iconReply = (size = 16) => renderIcon('reply', size);
export const iconRepost = (size = 18) => renderIcon('repost', size);
export const iconRotateCcw = (size = 16) => renderIcon('rotate-ccw', size);
export const iconRotateCw = (size = 16) => renderIcon('rotate-cw', size);
export const iconSearch = (size = 20) => renderIcon('search', size);
export const iconSettings = (size = 20) => renderIcon('settings', size);
export const iconShare = (size = 18) => renderIcon('share', size);
export const iconShieldCheck = (size = 18) => renderIcon('shield-check', size);
export const iconShuffle = (size = 18) => renderIcon('shuffle', size);
export const iconSignal = (size = 18) => renderIcon('signal', size);
export const iconSkipBack = (size = 20) => renderIcon('skip-back', size);
export const iconSkipForward = (size = 20) => renderIcon('skip-forward', size);
export const iconSlidersHorizontal = (size = 18) => renderIcon('sliders-horizontal', size);
export const iconSmile = (size = 18) => renderIcon('smile', size);
export const iconSparkles = (size = 18) => renderIcon('sparkles', size);
export const iconStar = (size = 18, filled = true) => renderIcon('star', size, filled);
export const iconSun = (size = 18) => renderIcon('sun', size);
export const iconTags = (size = 16) => renderIcon('tags', size);
export const iconThumbsDown = (size = 18) => renderIcon('thumbs-down', size);
export const iconThumbsUp = (size = 18) => renderIcon('thumbs-up', size);
export const iconTrash2 = (size = 18) => renderIcon('trash-2', size);
export const iconTriangleAlert = (size = 16) => renderIcon('triangle-alert', size);
export const iconTv = (size = 16) => renderIcon('tv', size);
export const iconType = (size = 16) => renderIcon('type', size);
export const iconUser = (size = 20, filled = false) => renderIcon('user', size, filled);
export const iconUserPlus = (size = 20) => renderIcon('user-plus', size);
export const iconUserX = (size = 18) => renderIcon('user-x', size);
export const iconUsers = (size = 20) => renderIcon('users', size);
export const iconVerifiedSeal = (size = 16) => renderIcon('verified-seal', size);
export const iconVolume = (size = 20) => renderIcon('volume', size);
export const iconVolume1 = (size = 20) => renderIcon('volume-1', size);
export const iconVolume2 = (size = 20) => renderIcon('volume-2', size);
export const iconVolumeX = (size = 20) => renderIcon('volume-x', size);
export const iconVote = (size = 16) => renderIcon('vote', size);
export const iconX = (size = 18) => renderIcon('x', size);

export const shellIconBack = (size = 19) => renderIcon('chevron-left', size);
export const shellIconBell = (size = 20, filled = false) => renderIcon(filled ? 'bell-filled' : 'bell', size);
export const shellIconCalendar = (size = 20) => renderIcon('calendar', size);
export const shellIconChangelog = (size = 19) => renderIcon('clock', size);
export const shellIconCollectionAdd = (size = 17) => renderIcon('shell-collection-add', size);
export const shellIconComments = (size = 17) => renderIcon('message-circle', size);
export const shellIconDiamond = (size = 22) => renderIcon('shell-diamond', size);
export const shellIconDiscord = (size = 22) => renderIcon('shell-discord', size);
export const shellIconDownload = (size = 20) => renderIcon('download', size);
export const shellIconEdit = (size = 19) => renderIcon('pencil', size);
export const shellIconForward = (size = 19) => renderIcon('chevron-right', size);
export const shellIconLobby = (size = 22) => renderIcon('users', size);
export const shellIconMore = (size = 22) => renderIcon('more-horizontal', size);
export const shellIconPin = (pinned = false, size = 16) => renderIcon('pin', size, pinned);
export const shellIconPlay = (size = 22) => renderIcon('play', size);
export const shellIconPlus = (size = 19) => renderIcon('plus', size);
export const shellIconRefresh = (size = 19) => renderIcon('refresh-cw', size);
export const shellIconRules = (size = 16) => renderIcon('clipboard-list', size);
export const shellIconSearch = (size = 17) => renderIcon('search', size);
export const shellIconSettings = (size = 20) => renderIcon('settings', size);
export const shellIconShield = (size = 19) => renderIcon('shield-check', size);
export const shellIconShuffle = (size = 18) => renderIcon('shuffle', size);
export const shellIconSliders = (size = 18) => renderIcon('sliders-horizontal', size);
export const shellIconSpoiler = (size = 16) => renderIcon('eye', size);
export const shellIconSpoilerOff = (size = 16) => renderIcon('eye-off', size);
export const shellIconSwitch = (size = 19) => renderIcon('shell-switch', size);
export const shellIconTelegram = (size = 22) => renderIcon('shell-telegram', size);
export const shellIconTv = (size = 20) => renderIcon('tv', size);
export const shellIconUser = (size = 19) => renderIcon('user', size);

const SHELL_NAV_ICON_MAP = {
  home: 'shell-home',
  overview: 'compass',
  aniai: 'sparkles',
  fluo: 'shell-fluo',
  feed: 'shell-feed',
  popular: 'flame',
  collections: 'layout-grid',
  bookmarks: 'bookmark',
  downloads: 'download',
} as const;

export function shellNavIcon(id: string, active = false, size = 22): string {
  const mapped = SHELL_NAV_ICON_MAP[id as keyof typeof SHELL_NAV_ICON_MAP];
  if (mapped) return renderIcon(mapped, size, active);
  const name = `shell-${id}`;
  return renderIcon(isIconName(name) ? name : 'shell-home', size, active);
}

export function shellIconStatus(status: string, size = 17, color?: string): string {
  const name = `shell-status-${status.replace('_', '-')}`;
  return renderIcon(isIconName(name) ? name : 'shell-status-none', size, false, color);
}
