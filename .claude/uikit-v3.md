# UIKit v3 — правило интерфейса AnixApp

Применяется ко всем окнам и платформам. **Эталон — само приложение**: композиция [Release](../src/views/Release/page.svelte), [Home](../src/views/Home.svelte), [Bookmarks](../src/views/Bookmarks.svelte), [панели профиля](../src/components/profile-sections/ProfileSectionsCard.svelte) и островки [TitleBar](../src/components/TitleBar.svelte). Не применяй unslop, чужие дизайн-системы и шаблоны. Не меняй структуру экрана ради демонстрации библиотеки.

## Визуальный контракт

- Без Liquid Glass, бликов и тяжёлых `backdrop-filter`: иерархия строится на тональном контрасте поверхностей (`surface-1/2/3`), отступах и коротких разделителях. Размытие (`--ui-blur`, `0..24 px`) применяется только через `var(--ui-backdrop)` и автоматически отключается (`none`) при `blur = 0`, `opacity = 100%` или на ТВ.
- Обычная поверхность без рамки. Не имитируй обводку тенью, не добавляй градиент на каждую кнопку. Не убирай видимый фокус, индикатор прогресса или значимый цвет статуса.
- Кнопки, карточки и панели — скруглённые прямоугольники с единым масштабируемым `border-radius` (`0..2`, т. е. `0%..200%`). Не используй `corner-shape: squircle` избирательно — все вложенные кнопки и hover-элементы масштабируются равномерно. Аватары, точки статуса и круговые шкалы сохраняют геометрию.
- Спокойный hover (только цвет/фон, без подъёма и масштабирования). Тактильный отклик при нажатии: лёгкое отдаление (`scale(0.96)`) и увеличение скругления с мягким баунс-возвратом при отпускании.
- Иконки всегда статичные и минималистичные — без анимаций наведения, нажатия и морфинга пар.
- Островок объединяет связанные действия или вкладки. Не заворачивай каждый элемент в отдельный островок. В существующей шапке с собственной прокруткой допустим `UiIslandBar bare`. Вкладки поддерживают стрелки, Home и End, на телефоне — свайп с соседней панелью. Колесо на краю возвращает прокрутку странице.
- **Watch и Fluo остаются на своих местах.** Не добавляй островки, не перегруппировывай кнопки, не переноси чат, таймлайн, оверлеи и меню. Не меняй горячие клавиши и зоны касания. Обновляй сами компоненты и токены на месте.

## Токены

Источник — [SCSS](../src/styles/uikit-v3/_tokens.scss). В таблице к каждому имени добавляется `--ui-`, например `surface-2` означает `var(--ui-surface-2)`. Палитра поступает из `--color-*`, в том числе из пользовательской и адаптивной тем. Не дублируй её в компонентах. Для локального предпросмотра переопредели входы темы на узле `data-ui-theme` или `data-ui-profile`, не на `documentElement`.

| Имена после `--ui-` | Назначение |
| --- | --- |
| `canvas`, `tone-1/2/3`, `surface-1/2/3` | Холст, три непрозрачных тона и те же слои с учётом непрозрачности. 1 — панель, 2 — вложенный контрол, 3 — поднятая/активная область. |
| `text`, `muted`, `fg-muted`, `fg-soft`, `fg-strong`, `ghost-fg`, `font`, `mono` | Основной текст, вторичные подписи и гарнитуры. |
| `app-accent`, `accent`, `accent-hover`, `on-accent`, `on-accent-hover`, `tint`, `success`, `danger`, `danger-bg`, `danger-bg-hover`, `danger-fg` | Акцент приложения и локальной темы, контрастный текст на акценте и при наведении, статусы и опасные действия. |
| `divider`, `border-subtle`, `border-strong`, `surface-subtle`, `surface-raised`, `hover-bg`, `hover-subtle`, `selected-bg` | Разделители, структурные риски, тон при наведении и выборе. Не для рамок карточек. |
| `radius-scale`, `radius-xs/sm/md/lg/xl` | Масштаб × 6/8/11/16/20 px. Не масштабируй второй раз. |
| `surface-opacity`, `blur`, `backdrop`, `overlay-backdrop`, `shadow` | Непрозрачность (60–100%), размытие (0–24 px), `var(--ui-backdrop)` (отключается при `blur = 0` или `opacity = 100%`), `var(--ui-overlay-backdrop)` (для `dialog::backdrop`). |
| `overlay`, `panel-bg`, `panel-shadow`, `card-bg`, `tooltip-bg`, `tooltip-fg` | Подложка, панель, карточка, подсказка. |
| `target`, `viewport-height`, `viewport-top` | Плотность 34/44/52 px для ПК/телефона/ТВ; видимая часть экрана с учётом клавиатуры. |
| `duration`, `ease`, `spring` | Длительность и кривые переходов. Для JS используй [uiDuration](../src/utils/ui-motion.ts) и `uiScrollBehavior()`. |
| `ink`, `on-image-fg`, `on-image-fg-muted`, `on-image-shadow`, `media-control-bg`, `media-control-bg-hover`, `media-control-fg`, `media-control-shadow` | Надписи и кнопки поверх постеров или видео независимо от светлой/тёмной темы. |
| `chrome-bg`, `chrome-bg-hover`, `chrome-fg`, `chrome-fg-muted`, `chrome-fg-hover`, `chrome-active-bg`, `chrome-active-fg`, `chrome-separator`, `chrome-shadow`, `chrome-on-accent-fg` | Оформление навигации и действий. |
| `popup-bg`, `popup-fg`, `popup-fg-muted`, `popup-fg-hover`, `popup-item-hover-bg`, `popup-checked-fg`, `popup-danger-fg`, `popup-danger-hover-bg`, `popup-danger-hover-fg`, `popup-thumb-bg`, `popup-shadow` | Выпадающие меню и их состояния. |
| `choice-hover`, `choice-on-bg`, `choice-radio-dot`, `choice-warning-bg`, `choice-warning-fg` | Выбор из списка, предупреждения. |
| `skeleton-base`, `skeleton-highlight`, `scroll-offset`, `scroll-track-size`, `scroll-thumb`, `scroll-thumb-hover`, `scroll-thumb-active` | Загрузка и прокрутка. |
| `status-good/medium/bad/offline`, `retry-knob`, `retry-warn-fg/bg`, `retry-danger-fg/bg` | Качество соединения и повтор запроса. |

`--shell-*`, `--pp-*`, `--badge-rarity-*` принадлежат оболочке, профилю и значкам. Размеры конкретного компонента объявляй на его собственном корне, не в глобальной теме.

## Каталог и границы

[Публичный вход](../src/components/uikit-v3/index.ts) — Svelte 5, `Ui*`, никаких параллельных версий и прокладок к старым библиотекам. Прямой импорт конкретного компонента допустим. Полный каталог:

| Группа | Компоненты |
| --- | --- |
| Действия | `UiButton`, `UiIconButton`, `UiIcon`, `UiChip`, `UiBadge` |
| Навигация | `UiIslandBar`, `UiIslandTabs`, `UiTabs`, `UiSegmentedControl`, `UiBreadcrumbs`, `UiBackBar`, `UiSectionHeader` |
| Поверхность | `UiSurface`, `UiCard`, `UiCallout`, `UiScrollArea` |
| Ввод | `UiInput`, `UiSearchField`, `UiTextarea`, `UiSelect`, `UiCheckbox`, `UiToggle`, `UiSlider`, `UiColorPicker`, `UiAngleDial` |
| Слои | `UiPopupMenu`, `UiTooltip`, `UiModal`, `UiSheet`, `UiChoiceSheet`, `UiDrawer` |
| Состояния | `UiToast`, `UiSkeleton`, `UiEmptyState`, `UiRetryOverlay` |
| Настройки | `UiSettingsRow`, `UiSettingsToggle`, `UiSettingsSlider`, `UiSettingsNumber`, `UiSettingsKey` |

В [пуле SVG](../src/components/uikit-v3/icons/registry.ts) `iconNames` — список, `IconName` — тип, `isIconName()` — проверка. Статические контуры и фирменные варианты лежат в `icons/glyphs.ts` и `icons/shell.ts`, пары — в `toggles`, реакции — в [стилях SVG](../src/components/uikit-v3/icons/_motion.scss). В Svelte используй `UiIcon`, для строковых пунктов меню — `renderIcon()` из `uikit-v3/icons`. Не передавай в `{@html}` строки пользователя. Не импортируй набор иконок со страницы. Если нужна новая иконка, добавь её в пул и проверь оба состояния в галерее.

```svelte
<script lang="ts">
  import { UiIcon, UiIconButton } from '../components/uikit-v3';
  let playing = $state(false);
</script>

<UiIconButton label={playing ? 'Пауза' : 'Воспроизвести'} onclick={() => playing = !playing}>
  <UiIcon name="play" active={playing} />
</UiIconButton>
```

## Настройки и инспектор

**Настройки → Внешний вид → Оформление и отклик** и верх [каталога](../src/views/uikit-v3/page.svelte) используют один [store](../src/stores/ui-appearance.ts). Параметры `motion`, `opacity` (60–100, 100 — непрозрачный), `blur` (0–24 px, плавный ползунок), `radius` (0–2, т. е. 0%–200%, плавный ползунок) обновляются сразу. Ключ `anixapp.ui.appearance` синхронизируется между окнами; устаревшее поле `liquid` автоматически мигрируется в `blur`; при повреждённых данных работают значения по умолчанию. Сброс не меняет тему и аккаунт. Системное сокращение движения, слабое устройство и ТВ важнее сохранённого флага движения; ТВ также отключает размытие.

**Настройки → Разработчик → Открыть UIKit v3** — единственная ссылка на `/uikit-v3`. Восемь секций: Палитра, Иконки, Кнопки, Островки, Карточки, Формы, Плеер, ТВ-фокус. Локальные пробы темы, акцента и устройства не меняют приложение. Плеер и чат в каталоге работают с локальными данными.

**Ctrl + Shift + ;** проверяет `event.code === 'Semicolon'`, а не `key` (работает и на Ж). Переключатель разработчика управляет тем же состоянием. [Инспектор](../src/utils/ukv3-inspector.ts) подсвечивает `[data-ukv3]` жёлтым и рисует подписи `UKV3`, не перехватывая нажатия. Его состояние не хранится между запусками. Нельзя помечать чужую разметку как примитив ради покрытия.

## Проверка

1. До добавления примитива проверь каталог. Для нового: `$props()` с типами и callback-пропсами, `$state`/`$derived`, `Snippet`, очистка подписок. Поставь `data-ukv3="UiИмя"` на реальный корень, в том числе в портале. У диалогов проверь возврат фокуса. Обнови публичный экспорт, раздел каталога и тест.
2. Проверь светлую, тёмную и адаптивную темы, 60% и 100%, Liquid 0 и 3, все радиусы и отключение движения. После перезапуска настройки должны сохраниться. У кнопки-иконки обязательно доступное имя; клавиатурный фокус не маскируют фон, тень или `overflow`.
3. На Electron и Web проверь Tab, Enter, Escape, стрелки и колесо. На Android Mobile — касание, свайп, отмену жеста, обе ориентации, системную клавиатуру и безопасные отступы. На Android TV — D-pad, OK и Back; перемещение фокуса не выбирает вкладку до OK. Не полагайся только на эмуляцию железа.
4. Из корня `anixapp` запусти `node --test tests/*.test.mjs`, `npm run check` и `node scripts/check-uikit-v3.mjs`. Для снимков задай `UKV3_SCREENSHOTS`, для нестандартного Chromium — `CHROMIUM`. Проверка использует изолированный гостевой профиль без рабочего сервиса. В `svelte-check` используй совместимую версию TypeScript, не отключай диагностики.
5. Проверь `npm run build:vite` для Electron, тот же скрипт с `ANIXAPP_WEB_BASE=/` для Web; Android — `npm run build:android-mobile` и `npm run build:android-tv` в подготовленной среде Android SDK. Сравни с эталонами, включая геометрию Watch и Fluo. Не публикуй артефакты и не устанавливай APK без отдельного запроса.
