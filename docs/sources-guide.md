# Руководство по источникам видео и каталогов (`anixapp`)

Спецификация архитектуры провайдеров каталогов, экстракторов потоков, сетевых заголовков и диагностики источников.

---

## 1. Реестр всех 11 интегрированных источников

Все источники регистрируются в [source-domains.mjs](electron/lib/source-domains.mjs) и получают уникальный индекс источника в [custom-sources.mjs](electron/lib/custom-sources.mjs) по формуле:

```text
sourceId = SOURCE_BASE + dubberId * SOURCE_STRIDE + index
SOURCE_BASE = 100_000_000
SOURCE_STRIDE = 20
```

> Кроме 11 источников ниже в `custom-sources.mjs` используются встроенные/исторические индексы: `0..2` (`Aksor`, `Alloha`, `CVH`), `4` (`AnimeLib`), `5` (`AnimeVost`). Индекс `9` остаётся зарезервированным и не используется.

| Индекс | Название | Ключ (`id`) | Базовый домен (`baseUrl`) | Зеркала и плеер-хосты | По умолчанию (`enabled`) |
|---:|---|---|---|---|:---:|
| `—` | SovetRomantica | `sovetromantica` | `https://sovetromantica.com` | `sovetromantica.com`, `service.sovetromantica.com` | `false` *(изолирован)* |
| `6` | Studio Band | `sameband` | `https://sameband.studio` | `sameband.studio`, `sb.sameband.studio` | `true` |
| `7` | DreamCast | `dreamcast` | `https://dreamerscast.com` | `dreamerscast.com`, `play.dreamerscast.com` | `true` |
| `8` | AnimeGO *(+ AniBoom)* | `animego` *(плеер `aniboom`)* | `https://animego.me` | `animego.me`, `animego.org`; плеер `aniboom.one` | `true` |
| `10` | SHIZA Project | `shiza` | `https://shiza-project.com` | `shiza-project.com`, `player.shiza-project.com` | `true` |
| `11` | AniMaunt | `animaunt` | `https://animaunt.org` | `animaunt.org`, `animaunt.tv`, `player.animaunt.*`, `cdn.animaunt.*` | `true` |
| `12` | AniStar | `anistar` | `https://anistar.org` | `anistar.org`, `v2.anistar.org`, `anistar.me`, `secvideo1.online`, `csst.online`, `sstrge.online` | `true` |
| `13` | AniDUB | `anidub` | `https://anidub.pro` | `anidub.pro`, `online.anidub.com`, `player.anidub.pro`, `cdn.anidub.pro` | `true` |
| `14` | AnimeJoy | `animejoy` | `https://animejoy.ru` | `animejoy.ru`, `animejoy.org`, `cdn.animejoy.ru`, `video.animejoy.ru` | `true` |
| `15` | Telegram | `telegram` | `https://t.me` | `t.me`, `telegram.me`, `cdn-telegram.org`, `telesco.pe` | `true` |
| `16` | TorrServer | `torrserver` | `http://127.0.0.1:8090` *(`TORRSERVER_URL`)* | Задаётся через `TORRSERVER_URL` / `localhost` / `127.0.0.1` | `true` |

---

## 2. Переменные окружения, зеркала и таймауты

### Переопределение адреса TorrServer (`TORRSERVER_URL`)
- По умолчанию `TORRSERVER_URL` не задана — используется `http://127.0.0.1:8090`.
- Для подключения удалённого или нестандартного инстанса задайте переменную окружения перед запуском процесса:
  ```bash
  TORRSERVER_URL=https://torr.example.com:8090 npm run electron:dev
  ```
- Приоритет выбора URL в `getTorrServerBaseUrl(overrideUrl)` ([torrserver.mjs](electron/lib/providers/torrserver.mjs)):
  `overrideUrl` -> `process.env.TORRSERVER_URL` -> `SOURCE_DOMAINS.torrserver.baseUrl` -> `'http://127.0.0.1:8090'`.
- Функция `matchesStaticSourceHost` в [source-domains.mjs](electron/lib/source-domains.mjs) динамически распознаёт хост из `process.env.TORRSERVER_URL` во время выполнения.

### Зеркала и динамические CDN-хосты
- Список зеркал каждого провайдера описан в `SOURCE_DOMAINS[id].mirrors` ([source-domains.mjs](electron/lib/source-domains.mjs)). Сетевой хелпер `fetchWithMirrors` ([provider-utils.mjs](electron/lib/providers/provider-utils.mjs)) последовательно перебирает зеркала, передавая единый `AbortSignal`.
- Внешние CDN-домены, обнаруженные при разборе плееров в рантайме, регистрируются функцией `registerDynamicMediaHost(url, sourceId, headers)` для сквозного допуска в `matchesSourceHost`, `anix-stream://`, `media-proxy.js` и `session-headers.js`.

### Таймауты и изоляция сбоев
- Базовый таймаут на сетевой запрос в провайдерах: `DEFAULT_PROVIDER_TIMEOUT_MS = 8000` (переопределяется параметром `timeoutMs` в опциях методов `search*`, `fetch*`, `resolve*`).
- В `custom-sources.mjs` установлен общий бюджет ожидания фоновых источников для списка озвучек:
  - `EXTERNAL_DUBBERS_BUDGET_MS = 6500` и `EXTERNAL_DUBBERS_EMPTY_BUDGET_MS = 6500`;
  - `PROVIDER_COOLDOWN_MS = 60_000` через `withCooldown` (при таймауте или HTTP 5xx провайдер временно уходит на 60-секундный cooldown, не задерживая остальные источники).
- Любые сетевые сбои (таймауты без VPN / ERR=23, HTTP 4xx/5xx) изолируются внутри провайдеров: методы возвращают `[]`, `null` или `{ directUrl: null, qualityMap: {}, downloadHeaders: {}, error: '...' }`.

---

## 3. Добавление новых студий в Universal Telegram (`t.me/s/<channel>`)

Парсер публичных веб-превью Telegram описан в [telegram.mjs](electron/lib/providers/telegram.mjs).

1. **Встроенный словарь студий (`TELEGRAM_STUDIO_CHANNELS`):**
   Содержит маппинг нормализованного названия озвучки на `{ channel, studioName }`:
   `anirise`, `anilot`, `forcemedia`, `kansaistudio`, `jamclub`, `freedub`, `dreamcast_team`, `sameband`, `shizaproject`, `anilibria`, `animaunt`, `anistar`.
2. **Чтобы добавить новую студию:**
   - Добавьте нормализованный ключ (только lowercase-буквы и цифры, без пробелов и дефисов) и объект `{ channel: '<channel_slug>', studioName: '<Отображаемое имя>' }` в `TELEGRAM_STUDIO_CHANNELS` в [telegram.mjs](electron/lib/providers/telegram.mjs);
   - При необходимости сопоставления с альтернативными написаниями в Anixart добавьте запись в `TEAM_ALIASES` в [custom-sources.mjs](electron/lib/custom-sources.mjs), указав нормализованный ключ и целевой идентификатор (например, `studio: 'mystudio'`);
   - В рантайме карту можно расширить без правки кода модуля через `createTelegramClient({ channelMap: { 'My Studio': 'mystudio_tg' } })` или `resolveTelegramChannel(name, customMap)`.

---

## 4. Проксирование заголовков для плееров (Android Media3, Electron, Web)

Каждый провайдер возвращает словарь `downloadHeaders` (`User-Agent`, `Referer`, `Origin`).

### Android Media3 (`HeaderStore`)
- `MediaEngine.kt` ([MediaEngine.kt](android-mobile/app/src/main/java/com/mobileapp/anix/media/MediaEngine.kt)) хранит singleton `HeaderStore.headers` (`@Volatile var headers: Map<String, String>`) и внедряет их в `ExoPlayer` / скачивания через `ResolvingDataSource.Factory`:
  ```kotlin
  spec.withAdditionalHeaders(HeaderStore.headers)
  ```
- Перед стартом воспроизведения или постановкой загрузки `PlaybackCoordinator.kt` и `AnixPlayerPlugin.kt` записывают заголовки из поля ответа `r.headers` (сформированного из `downloadHeaders`) в `HeaderStore.headers`.

### Electron Desktop (`anix-stream://` и Chromium Session)
- В Desktop-режиме прямые ссылки источников с жёсткой проверкой `Referer`/`Origin` преобразуются через `prepareStream` в схему `anix-stream://` ([source-stream-protocol.js](electron/lib/source-stream-protocol.js)), которая добавляет заголовки из `source-domains.mjs` / `dynamicMediaHosts` при каждом запросе сегментов и манифестов HLS.
- Запросы из iframe/WebView дополнительно перехватываются в `onBeforeSendHeaders` и `onHeadersReceived` ([session-headers.js](electron/setup/session-headers.js)), где проставляются `Referer`, `Origin`, `BROWSER_UA` и CORS-заголовки; локальный трафик `127.0.0.1` получает заголовки TorrServer только при совпадении с `TORRSERVER_URL` или путями API TorrServer (`/stream`, `/play`, `/torrent`, `/torrents`, `/echo`).

### Web / Mobile Browser
- В браузере URL медиапотоков проходят через `resolveEpisodeUrl` и `toCorsSafePlayUrl` ([_utils.ts](src/views/Watch/_utils.ts)), определяя ожидаемый `Referer` через `getSourceHeaders` и сохраняя его в контексте загрузчика HLS (`hls-media-context.ts`) либо передавая прокси-серверу ([media-proxy.js](electron/lib/media-proxy.js)).

---

## 5. Диагностический CLI-раннер

```bash
# Базовая проверка контрактов, заголовков, маршрутизации и изоляции таймаутов (без сети)
node scripts/verify-all-sources.mjs --mock

# Проверка одного провайдера по ключу
node scripts/verify-all-sources.mjs --mock --source=torrserver

# Выборочная live-проверка незаблокированных источников (animego, torrserver)
node scripts/verify-all-sources.mjs --live
```
