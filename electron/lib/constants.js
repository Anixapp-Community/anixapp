'use strict';

const { BookmarkType } = require('anixapi');
const { getConfiguredVideoHosts } = require('./source-domains.mjs');

const AUTH_FILE = 'auth.json';
const DEFAULT_BASE_URL = 'https://api-s.anixsekai.com';
/** Хост редактора статей (картинки и embed), не основной API. */
const EDITOR_ORIGIN = 'https://editor.anixsekai.com';
/** Нерезолвящийся хост — только dev, не сохранять в проде. */
const DEV_DOWN_API_ENDPOINT = 'https://api-down.anixart.invalid';
const LOG_DIR = 'logs';

/** Anixart 10.0. В anixapi по умолчанию всё ещё 9.0 — передаём явно при new Anixart(...). */
const ANIXART_UA = 'AnixartApp/10.5-26101718 (Android 14; SDK 34; x86_64; ROG ASUS AI2201_B; ru)';

const VIDEO_HOSTS = [...new Set([
  'anixis.com', 'aniqart.com', 'aniqit.com', 'video.sibnet.ru', 'sibnet.ru',
  'kodikplayer.com', 'kodik-cdn.com', 'kodik-storage.com', 'solodcdn.com', 'collaps.io',
  'aniliberty.top', 'anilibria.tv', 'anilibria.top', 'libria.fun', 'cache.libria.fun',
  'vkuservideo.net', 'okcdn.ru', 'userapi.com', 'mycdn.me', 'rutubelist.ru', 'rutube.ru',
  'studiomir.club', 'animedia.tv', 'zerocdn.com',
  'mail.ru', 'imgsmail.ru', 'myvi.top', 'myvi.tv',
  'secvideo1.online', 'csst.online', 'sstrge.online',
  'cdnlibs.org', 'imglib.info', 'tut-video.net',
  ...getConfiguredVideoHosts(),
])];

/** Не подменять CORS-заголовки — ломает YouTube/Rutube embed */
const EMBED_MEDIA_HOSTS = [
  'youtube.com', 'youtu.be', 'googlevideo.com', 'ytimg.com', 'ggpht.com',
  'googleapis.com', 'gstatic.com', 'google.com', 'rutube.ru',
];

const LIST_STATUS_TO_TYPE = {
  watching: BookmarkType.Watching,
  planned: BookmarkType.InPlans,
  completed: BookmarkType.Completed,
  on_hold: BookmarkType.HoldOn,
  dropped: BookmarkType.Dropped,
};

const UI_ZOOM_LEVELS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

const DISCORD_RPC_PAGE_KEYS = [
  'discordRpcPageHome', 'discordRpcPageOverview', 'discordRpcPagePopular',
  'discordRpcPageCollections', 'discordRpcPageMyCollections', 'discordRpcPageCollection',
  'discordRpcPageCollectionEdit', 'discordRpcPageRelease', 'discordRpcPageReleaseComments',
  'discordRpcPageReleaseRelated', 'discordRpcPageProfile', 'discordRpcPageProfileFriends',
  'discordRpcPageProfileVotes', 'discordRpcPageBookmarks', 'discordRpcPageSearch',
  'discordRpcPageDownloads', 'discordRpcPageAnnouncement', 'discordRpcPageOther',
];

function directApiBase(value) {
  const url = String(value || '').trim().replace(/\/$/, '');
  return [DEFAULT_BASE_URL, 'https://api.anixart.app', 'https://api.anixart.tv'].includes(url)
    ? url : DEFAULT_BASE_URL;
}

module.exports = {
  directApiBase,
  AUTH_FILE,
  DEFAULT_BASE_URL,
  EDITOR_ORIGIN,
  DEV_DOWN_API_ENDPOINT,
  LOG_DIR,
  ANIXART_UA,
  VIDEO_HOSTS,
  EMBED_MEDIA_HOSTS,
  LIST_STATUS_TO_TYPE,
  UI_ZOOM_LEVELS,
  DISCORD_RPC_PAGE_KEYS,
};
