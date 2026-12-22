/**
 * Вход по QR через Anixart (11+): ПК показывает QR, приложение Anixart на телефоне
 * открывает ссылку и подтверждает вход PIN-кодом.
 */
import { renderSVG } from '../vendor/uqr.mjs';

/**
 * App Link из Anixart 11.1 (`AndroidManifest.xml` + `DeepLinkUtils`):
 * https://anixart-app.com/sign-in/qr?key=…
 * Обычная камера телефона (Android/iOS) сразу распознаёт https-ссылку и открывает
 * официальное приложение Anixart на экране подтверждения входа, а встроенный
 * сканер AnixApp Mobile (`QrScanActivity.parseSignInKey`) также поддерживает этот формат.
 */
export function anixartQrLoginLink(key: string): string {
  return `https://anixart-app.com/sign-in/qr?key=${encodeURIComponent(key)}`;
}

/** Обычный QR (тёмные модули на светлом фоне): так его надёжнее читает камера телефона. */
export function anixartQrLoginSvg(key: string): string {
  return renderSVG(anixartQrLoginLink(key), {
    pixelSize: 6,
    whiteColor: '#ffffff',
    blackColor: '#111111',
  });
}
