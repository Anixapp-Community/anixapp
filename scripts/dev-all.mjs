/**
 * Дизайн-режим: ПК, телефон, планшет и ТВ одновременно на едином адаптивном интерфейсе.
 *
 *   npm run dev:all
 *   npm run dev:all -- --cdp   # ещё и порты отладки Chromium: 9391 ПК, 9392 телефон, 9393 ТВ, 9394 планшет
 *
 * Один общий Vite-сервер (порт 5191) и 4 окна разных размеров с отдельными профилями.
 * Вход копируется из профиля AnixApp при первом запуске (см. electron/lib/dev-prev-profile.js).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import concurrently from 'concurrently';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cdp = process.argv.includes('--cdp');
const DEV_PORT = 5191;

const windows = [
  { id: 'pc', cdpPort: 9391, delayMs: 0 },
  { id: 'tablet', cdpPort: 9394, delayMs: 2000 },
  { id: 'mobile', cdpPort: 9392, delayMs: 4000 },
  { id: 'tv', cdpPort: 9393, delayMs: 6000 },
];

const { commands, result } = concurrently(
  [
    {
      name: 'vite',
      command: 'vite',
      env: {
        ANIXAPP_DEV_PORT: String(DEV_PORT),
        ANIXAPP_VITE_CACHE_DIR: 'node_modules/.vite-dev-all',
      },
    },
    ...windows.map(({ id, cdpPort, delayMs }) => ({
      name: id,
      // Ступенчатый старт окон: 4 процесса разом получают от Anixart 429 Too Many Requests.
      command: `wait-on http://127.0.0.1:${DEV_PORT} && node -e "setTimeout(()=>{},${delayMs})" && electron .${cdp ? ` --remote-debugging-port=${cdpPort}` : ''}`,
      env: {
        NODE_ENV: 'development',
        ANIXAPP_DEV_PORT: String(DEV_PORT),
        ANIXAPP_DEV_PREV: '1',
        ANIXAPP_DEV_PROFILE: `anixapp-dev-all-${id}`,
        ANIXAPP_DEV_WINDOW: id,
      },
    })),
  ],
  { cwd: root, prefix: 'name' },
);

const stopAll = () => commands.forEach((c) => c.kill());
let openWindows = windows.length;
for (const c of commands) {
  c.close.subscribe(() => {
    // Окна можно закрывать по одному; Vite без окон и окно без Vite не нужны.
    if (c.name === 'vite' || --openWindows === 0) stopAll();
  });
}

await result.catch(() => {});
