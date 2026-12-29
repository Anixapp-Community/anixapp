# Архитектура интерфейса AnixApp

Обязательный контракт UI — [UIKit v3](uikit-v3.md). Svelte 5 и TypeScript обслуживают один интерфейс для Electron, Web, Android Mobile и Android TV.

- [App](../src/App.svelte) выбирает маршрут, [Layout](../src/layout/Layout.svelte) собирает оболочку и панели. Страницы передают сценарии и данные доменным компонентам. Превью не подключают рабочие API и не меняют медиасессию.
- [Общие примитивы](../src/components/uikit-v3/index.ts) не знают о релизах, списках, профилях или сетевом API. Общие типы импортируй из [types](../src/components/uikit-v3/types.ts), в том числе из обычных TS-модулей. Контуры и состояния SVG собраны в [реестре](../src/components/uikit-v3/icons/registry.ts).
- Карточка аниме, ветка комментариев, публикация, коллекция и раздел профиля — композиции в `src/components/{anime,comments,feed,collections,profile-sections}`. Модели живут в домене. Не добавляй в `UiCard` пропсы вроде `releaseId`, `vote` или `isFavorite`.
- [Тема](../src/services/themes.ts) поставляет палитру. [Токены](../src/styles/uikit-v3/_tokens.scss) преобразуют её в материал. [Хранилище](../src/stores/ui-appearance.ts) применяет пользовательские параметры в каждом окне до отрисовки. [Настройки](../src/views/Settings/AppearanceControls.svelte) переиспользуются в каталоге, не копируются.
- Адаптация экрана и жестов идёт через [мобильный профиль](../src/stores/mobile-viewport.ts), [ТВ](../src/platform/tv.ts) и [пространственную навигацию](../src/utils/spatial-nav.ts). Расположение элементов плеера и совместной комнаты принадлежит самим экранам, не оболочке UIKit.
