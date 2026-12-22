import { matchesSourceHost } from '../../../../electron/lib/source-domains.mjs';

let embedReferer = '';
let embedSourceUrl = '';
let embedCookie = '';

export function setEmbedMediaContext(sourceEmbedUrl: string, headers?: Record<string, string>): void {
  embedSourceUrl = sourceEmbedUrl || '';
  const fromHeaders = headers?.Referer || headers?.referer;
  embedReferer = fromHeaders || sourceEmbedUrl || '';
  embedCookie = headers?.Cookie || headers?.cookie || '';
}

export function clearEmbedMediaContext(): void {
  embedReferer = '';
  embedSourceUrl = '';
  embedCookie = '';
}

export function getEmbedCookie(): string {
  return embedCookie;
}

function hostNeedsEmbedReferer(host: string): boolean {
  const h = host.toLowerCase();
  return /^vkvd/i.test(h)
    || h.includes('vkuservideo')
    || h.includes('okcdn')
    || h.includes('mycdn')
    || h.includes('userapi')
    || h.includes('rutube')
    || h.includes('sibnet')
    || h.includes('solodcdn')
    || h.includes('kodik')
    || h.includes('zerocdn')
    || h.includes('animedia')
    || h.includes('libria')
    || h.includes('anilib')
    || h.includes('studiomir')
    || h.includes('mail.ru')
    || h.includes('imgsmail')
    || h.includes('myvi')
    || /secvideo1|csst\.online|sstrge/.test(h)
    || matchesSourceHost(h, 'aniboom')
    || matchesSourceHost(h, 'animego')
    || matchesSourceHost(h, 'dreamcast')
    || matchesSourceHost(h, 'sameband')
    || matchesSourceHost(h, 'shiza')
    || matchesSourceHost(h, 'animaunt')
    || matchesSourceHost(h, 'anistar')
    || matchesSourceHost(h, 'anidub')
    || matchesSourceHost(h, 'animejoy')
    || matchesSourceHost(h, 'telegram')
    || matchesSourceHost(h, 'sovetromantica');
}

export function refererForMediaUrl(url: string): string | undefined {
  if (!embedReferer) return undefined;
  try {
    const host = new URL(url.startsWith('//') ? `https:${url}` : url).host;
    if (hostNeedsEmbedReferer(host)) return embedReferer;
  } catch { /* ignore */ }
  return undefined;
}

export function getEmbedSourceUrl(): string {
  return embedSourceUrl;
}
