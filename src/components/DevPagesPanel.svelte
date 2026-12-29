<script lang="ts">
  import { untrack } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { navigate } from '../stores/navigation';
  import { AGENT_ENABLED } from '../constants/sidebar-nav';
  import { openSettingsModal, notificationsModalOpen } from '../stores/modals';
  import { connectionKind, setConnectionOk, type ConnectionKind } from '../stores/connection';
  import { showToast } from '../stores/toast';
  import { isMac } from '../utils/platform';
  import {
    platformPreview,
    fullscreenPreview,
    testUpdateState,
    setPlatformPreview,
    setFullscreenPreview,
    resetPlatformPreview,
    showTestUpdate,
    setTestUpdatePhase,
    simulateTestUpdateDownload,
    clearTestUpdate,
    type PlatformPreviewMode,
  } from '../stores/admin-helper';
  import UiV2Card from './uikit-v2/UiV2Card.svelte';
  import UiV2ScrollArea from './uikit-v2/UiV2ScrollArea.svelte';
  import UiV2Button from './uikit-v2/UiV2Button.svelte';
  import UiV2Toggle from './uikit-v2/UiV2Toggle.svelte';

  type Props = { currentPath: string; onClose: () => void };
  let { currentPath, onClose }: Props = $props();

  type PanelTab = 'tests' | 'pages';
  let activeTab = $state<PanelTab>('tests');
  let testVersionInput = $state($testUpdateState.version || '9.9.9-test');

  const nativeOsLabel = isMac ? 'macOS' : 'Windows';

  const osPill = $derived.by(() => {
    if ($platformPreview === 'mac') return 'macOS (превью)';
    if ($platformPreview === 'win') return 'Windows (превью)';
    return `Авто · ${nativeOsLabel}`;
  });

  const updatePill = $derived.by(() => {
    const s = $testUpdateState;
    if (s.phase === 'off') return 'выкл';
    if (s.phase === 'available') return `v${s.version}`;
    if (s.phase === 'downloading') return `${s.percent}%`;
    if (s.phase === 'ready') return 'готово';
    if (s.phase === 'installing') return 'установка…';
    if (s.phase === 'error') return 'ошибка';
    return 'выкл';
  });

  const hasActiveOverrides = $derived(
    $platformPreview !== 'auto'
    || $fullscreenPreview
    || $testUpdateState.phase !== 'off'
    || $connectionKind !== 'ok',
  );

  function resetAllTests() {
    resetPlatformPreview();
    clearTestUpdate();
    setConnectionOk();
    showToast('Все тестовые режимы сброшены', 'info');
  }

  /**
   * Расширяемый список быстрых тестов и действий админа.
   * Новые тесты можно добавлять прямо в этот массив.
   */
  interface AdminQuickTest {
    id: string;
    label: string;
    hint?: string;
    badge?: () => string | null;
    run: () => void;
  }

  const CONNECTION_CYCLE: ConnectionKind[] = ['ok', 'server', 'net', 'checking'];
  function cycleConnectionBanner() {
    const idx = CONNECTION_CYCLE.indexOf($connectionKind);
    const next = CONNECTION_CYCLE[(idx + 1) % CONNECTION_CYCLE.length];
    connectionKind.set(next);
  }

  const quickTests: AdminQuickTest[] = [
    {
      id: 'conn-banner',
      label: 'Баннер связи (TitleBar)',
      hint: 'Переключить: ok → server → net → checking',
      badge: () => ($connectionKind === 'ok' ? null : $connectionKind),
      run: cycleConnectionBanner,
    },
    {
      id: 'toast-test',
      label: 'Показать тестовый тост',
      hint: 'Проверка всплывающего уведомления',
      run: () => showToast('Тестовое уведомление из панели админа', 'info'),
    },
    {
      id: 'open-notifications',
      label: 'Открыть уведомления',
      hint: 'NotificationsModal (в т.ч. карточка обновления)',
      run: () => notificationsModalOpen.set(true),
    },
    {
      id: 'open-settings',
      label: 'Открыть настройки',
      hint: 'SettingsModal',
      run: () => openSettingsModal(),
    },
    {
      id: 'open-admin-panel',
      label: 'Админ-панель',
      hint: '/admin/panel',
      run: () => navigate('/admin/panel'),
    },
    {
      id: 'open-uikit',
      label: 'UIKit v2',
      hint: '/uikit-v2',
      run: () => navigate('/uikit-v2'),
    },
  ];

  // --- Вкладка «Страницы» (сохранена для быстрой навигации и разметки маршрутов) ---
  type PageItem = { route: string; name: string; open?: () => void };
  type PageGroup = { title: string; items: PageItem[] };

  const PARAM_LABELS: Record<string, string> = {
    release: 'ID релиза',
    comment: 'ID комментария',
    profile: 'ID профиля',
    collection: 'ID коллекции',
    article: 'ID записи',
    channel: 'ID канала',
    announcement: 'ID объявления',
  };
  const STRING_PARAMS = new Set(['announcement']);

  const groups: PageGroup[] = [
    {
      title: 'Главные',
      items: [
        { route: '/', name: 'Home' },
        { route: '/overview', name: 'Overview' },
        { route: '/schedule', name: 'Overview (расписание)' },
        { route: '/overview/popular', name: 'Popular' },
        { route: '/catalog', name: 'Catalog' },
        { route: '/feed', name: 'Feed' },
        { route: '/article/:article', name: 'Feed (статья)' },
        { route: '/channel/:channel', name: 'Feed (канал)' },
        { route: '/downloads', name: 'Downloads' },
        { route: '/fluo', name: 'Fluo' },
        ...(AGENT_ENABLED ? [{ route: '/agent', name: 'Agent' }] : []),
      ],
    },
    {
      title: 'Релиз',
      items: [
        { route: '/release/:release', name: 'Release' },
        { route: '/release/:release/related', name: 'Related' },
        { route: '/release/:release/comments', name: 'ReleaseComments' },
        { route: '/release/:release/comment/:comment/replies', name: 'ReleaseCommentReplies' },
        { route: '/watch', name: 'Watch (плеер)' },
        { route: '/announcement/:announcement/chat', name: 'AnnouncementChat' },
      ],
    },
    {
      title: 'Коллекции',
      items: [
        { route: '/collections', name: 'CollectionsList' },
        { route: '/collections/my', name: 'MyCollections' },
        { route: '/collections/create', name: 'CollectionEditor (создание)' },
        { route: '/collections/edit/:collection', name: 'CollectionEditor (правка)' },
        { route: '/collection/:collection', name: 'Collection' },
      ],
    },
    {
      title: 'Профиль',
      items: [
        { route: '/bookmarks', name: 'Bookmarks' },
        { route: '/profile/votes', name: 'Bookmarks (оценки)' },
        { route: '/profile/lists', name: 'Bookmarks (списки)' },
        { route: '/profile/:profile/votes', name: 'Bookmarks (оценки юзера)' },
        { route: '/profile/:profile/lists', name: 'Bookmarks (списки юзера)' },
        { route: '/profile/:profile/friends', name: 'ProfileFriends' },
        { route: '/profile/:profile/collections', name: 'CollectionsList (пользователь)' },
        { route: '/profile/:profile/comments', name: 'ProfileComments' },
        { route: '/profile/:profile/videos', name: 'ProfileVideos' },
      ],
    },
    {
      title: 'Служебные',
      items: [
        { route: '/admin', name: 'AdminLogin' },
        { route: '/admin/panel', name: 'AdminPanel' },
        { route: '/uikit', name: 'Uikit' },
        { route: '/uikit-v2', name: 'UikitV2' },
        { route: '/feed/composer', name: 'FeedComposerWindow' },
      ],
    },
    {
      title: 'Модалки',
      items: [
        { route: 'modal:settings', name: 'SettingsModal', open: () => openSettingsModal() },
        { route: 'modal:notifications', name: 'NotificationsModal', open: () => notificationsModalOpen.set(true) },
      ],
    },
  ];

  const MARKS_KEY = 'anix:dev-pages-marks';
  const PARAMS_KEY = 'anix:dev-pages-params';

  function loadJson<T>(key: string, fallback: T, valid: (v: unknown) => v is T): T {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : fallback;
      return valid(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key: string, value: unknown) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  }

  function paramNames(route: string): string[] {
    return [...route.matchAll(/:(\w+)/g)].map((m) => m[1]);
  }

  function routeRegex(route: string): RegExp {
    const body = route.replace(/:(\w+)/g, (_, name: string) => (STRING_PARAMS.has(name) ? '([^/]+)' : '(\\d+)'));
    return new RegExp('^' + body + '$');
  }

  function paramsFromPath(path: string): Record<string, string> {
    for (const item of groups.flatMap((g) => g.items)) {
      const names = paramNames(item.route);
      if (!names.length) continue;
      const m = path.match(routeRegex(item.route));
      if (m) return Object.fromEntries(names.map((n, i) => [n, m[i + 1]]));
    }
    return {};
  }

  let marks = $state<string[]>(
    loadJson<string[]>(MARKS_KEY, [], (v): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')),
  );
  let params = $state<Record<string, string>>({
    ...loadJson<Record<string, string>>(
      PARAMS_KEY,
      {},
      (v): v is Record<string, string> => !!v && typeof v === 'object' && !Array.isArray(v),
    ),
    ...untrack(() => paramsFromPath(currentPath)),
  });
  let expanded = $state<string | null>(null);
  let copied = $state(false);

  $effect(() => saveJson(MARKS_KEY, marks));
  $effect(() => saveJson(PARAMS_KEY, params));

  function toggleMark(route: string, next: boolean) {
    marks = next ? [...marks, route] : marks.filter((r) => r !== route);
  }

  function paramValid(name: string): boolean {
    const v = (params[name] ?? '').trim();
    return STRING_PARAMS.has(name) ? v.length > 0 : /^\d+$/.test(v);
  }

  function resolveRoute(route: string): string | null {
    const names = paramNames(route);
    if (!names.every(paramValid)) return null;
    return route.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name].trim()));
  }

  function matchesCurrent(route: string): boolean {
    return routeRegex(route).test(currentPath);
  }

  function openItem(item: PageItem) {
    if (item.open) {
      item.open();
      return;
    }
    const target = resolveRoute(item.route);
    if (target) navigate(target);
  }

  function onRowClick(item: PageItem) {
    if (!item.open && paramNames(item.route).length) {
      expanded = expanded === item.route ? null : item.route;
      return;
    }
    openItem(item);
  }

  async function copyMarks() {
    const text = groups
      .flatMap((g) => g.items)
      .filter((i) => marks.includes(i.route))
      .map((i) => `${i.route} — ${i.name}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      window.setTimeout(() => (copied = false), 1500);
    } catch {
      /* ignore */
    }
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }

  const osModes: { id: PlatformPreviewMode; label: string }[] = [
    { id: 'auto', label: 'Авто' },
    { id: 'win', label: 'Windows' },
    { id: 'mac', label: 'macOS' },
  ];
</script>

<svelte:window onkeydown={onKeydown} />

<aside
  class="admin-helper"
  aria-label="Панель помощи админу"
  in:fly={{ x: -18, duration: 190, easing: cubicOut }}
  out:fly={{ x: -14, duration: 140, easing: cubicOut }}
>
  <div class="admin-helper__header">
    <div class="admin-helper__title-row">
      <span class="admin-helper__title">Панель админа</span>
      <kbd class="admin-helper__kbd">{isMac ? '⌘/' : 'Ctrl+/'}</kbd>
      <button type="button" class="admin-helper__close" aria-label="Закрыть панель" onclick={onClose}>
        ✕
      </button>
    </div>

    <div class="admin-helper__tabs" role="tablist" aria-label="Разделы панели">
      <button
        type="button"
        role="tab"
        class="admin-helper__tab"
        class:admin-helper__tab--active={activeTab === 'tests'}
        aria-selected={activeTab === 'tests'}
        onclick={() => (activeTab = 'tests')}
      >
        Тесты
        {#if hasActiveOverrides}
          <span class="admin-helper__tab-dot" aria-hidden="true"></span>
        {/if}
      </button>
      <button
        type="button"
        role="tab"
        class="admin-helper__tab"
        class:admin-helper__tab--active={activeTab === 'pages'}
        aria-selected={activeTab === 'pages'}
        onclick={() => (activeTab = 'pages')}
      >
        Страницы
        {#if marks.length > 0}
          <span class="admin-helper__tab-badge">{marks.length}</span>
        {/if}
      </button>
    </div>
  </div>

  <UiV2ScrollArea class="admin-helper__scroll">
    {#if activeTab === 'tests'}
      <div class="admin-helper__stack">
        <!-- 1. Предпросмотр интерфейса ОС (Windows / macOS) -->
        <UiV2Card title="Интерфейс ОС" pill={osPill}>
          <div class="admin-helper__segment" role="radiogroup" aria-label="Предпросмотр ОС">
            {#each osModes as m (m.id)}
              <button
                type="button"
                role="radio"
                class="admin-helper__seg-btn"
                class:admin-helper__seg-btn--active={$platformPreview === m.id}
                aria-checked={$platformPreview === m.id}
                onclick={() => setPlatformPreview(m.id)}
              >
                {m.label}
              </button>
            {/each}
          </div>

          <div class="admin-helper__toggle-row">
            <div class="admin-helper__toggle-meta">
              <span class="admin-helper__toggle-label">Полноэкранный (превью)</span>
              <span class="admin-helper__toggle-hint">Скрывает отступ под светофоры macOS</span>
            </div>
            <UiV2Toggle
              label="Полноэкранный режим превью"
              checked={$fullscreenPreview}
              onChange={(next) => setFullscreenPreview(next)}
            />
          </div>

          <p class="admin-helper__note">
            Переключает кнопки окна (Win ↔ macOS светофоры), отступ боковой панели и подписи горячих клавиш (Ctrl ↔ ⌘).
          </p>
        </UiV2Card>

        <!-- 2. Тестовое обновление -->
        <UiV2Card title="Тестовое обновление" pill={updatePill}>
          <div class="admin-helper__version-row">
            <input
              class="admin-helper__input"
              type="text"
              bind:value={testVersionInput}
              placeholder="9.9.9-test"
              aria-label="Версия тестового обновления"
            />
            <UiV2Button
              size="sm"
              variant="primary"
              label="Показать"
              onclick={() => showTestUpdate(testVersionInput)}
            />
          </div>

          <div class="admin-helper__btn-grid">
            <UiV2Button
              size="sm"
              label="Загрузка 0→100%"
              onclick={() => simulateTestUpdateDownload()}
            />
            <UiV2Button
              size="sm"
              label="Готово"
              onclick={() => setTestUpdatePhase('ready', 100)}
            />
            <UiV2Button
              size="sm"
              label="Установка"
              onclick={() => setTestUpdatePhase('installing', 100)}
            />
            <UiV2Button
              size="sm"
              label="Ошибка"
              onclick={() => setTestUpdatePhase('error', 35)}
            />
          </div>

          <div class="admin-helper__row-actions">
            <UiV2Button
              size="sm"
              variant="ghost"
              label="Открыть «Обновление»"
              onclick={() => openSettingsModal('update')}
            />
            <UiV2Button
              size="sm"
              variant="ghost"
              label="Скрыть"
              disabled={$testUpdateState.phase === 'off'}
              onclick={() => clearTestUpdate()}
            />
          </div>

          <p class="admin-helper__note">
            Отображает кнопку обновления в сайдбаре и отправляет события прогресса без запуска реального установщика.
          </p>
        </UiV2Card>

        <!-- 3. Быстрые тесты (расширяемый блок) -->
        <UiV2Card title="Быстрые тесты" pill={`${quickTests.length}`}>
          <div class="admin-helper__quick-list">
            {#each quickTests as test (test.id)}
              {@const badgeText = test.badge?.()}
              <button type="button" class="admin-helper__quick-item" onclick={test.run}>
                <span class="admin-helper__quick-main">
                  <span class="admin-helper__quick-label">{test.label}</span>
                  {#if test.hint}
                    <span class="admin-helper__quick-hint">{test.hint}</span>
                  {/if}
                </span>
                {#if badgeText}
                  <span class="admin-helper__quick-badge">{badgeText}</span>
                {/if}
              </button>
            {/each}
          </div>
        </UiV2Card>

        {#if hasActiveOverrides}
          <div class="admin-helper__footer">
            <UiV2Button
              size="sm"
              variant="ghost"
              label="Сбросить все активные тесты"
              onclick={resetAllTests}
            />
          </div>
        {/if}
      </div>
    {:else}
      <div class="admin-helper__stack">
        <UiV2Card title="Разметка страниц" pill={`к удалению: ${marks.length}`}>
          <div class="dev-pages__tools">
            <UiV2Button
              size="sm"
              label={copied ? 'Скопировано' : 'Копировать'}
              disabled={marks.length === 0}
              onclick={copyMarks}
            />
            <UiV2Button
              size="sm"
              variant="ghost"
              label="Сброс"
              disabled={marks.length === 0}
              onclick={() => (marks = [])}
            />
          </div>
        </UiV2Card>

        {#each groups as group (group.title)}
          <UiV2Card title={group.title} spaced>
            <ul class="dev-pages__list">
              {#each group.items as item (item.route)}
                {@const marked = marks.includes(item.route)}
                {@const names = item.open ? [] : paramNames(item.route)}
                {@const isOpen = expanded === item.route}
                <li
                  class="dev-pages__row"
                  class:dev-pages__row--current={!item.open && matchesCurrent(item.route)}
                  class:dev-pages__row--marked={marked}
                >
                  <div class="dev-pages__line">
                    <button
                      type="button"
                      class="dev-pages__link"
                      aria-expanded={names.length ? isOpen : undefined}
                      onclick={() => onRowClick(item)}
                    >
                      <span class="dev-pages__name">{item.name}</span>
                      <span class="dev-pages__route">{item.route}</span>
                    </button>
                    <UiV2Toggle
                      label={`Удалить ${item.name}`}
                      checked={marked}
                      onChange={(next) => toggleMark(item.route, next)}
                    />
                  </div>
                  {#if isOpen}
                    <div class="dev-pages__params">
                      {#each names as name, i (name)}
                        <!-- svelte-ignore a11y_autofocus -->
                        <input
                          class="dev-pages__param"
                          type="text"
                          inputmode={STRING_PARAMS.has(name) ? 'text' : 'numeric'}
                          placeholder={PARAM_LABELS[name] ?? name}
                          aria-label={PARAM_LABELS[name] ?? name}
                          autofocus={i === 0}
                          bind:value={params[name]}
                          onkeydown={(e) => {
                            if (e.key === 'Enter') openItem(item);
                          }}
                        />
                      {/each}
                      <UiV2Button
                        size="sm"
                        variant="primary"
                        label="Открыть"
                        disabled={resolveRoute(item.route) == null}
                        onclick={() => openItem(item)}
                      />
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>
          </UiV2Card>
        {/each}
      </div>
    {/if}
  </UiV2ScrollArea>
</aside>

<style>
  .admin-helper {
    position: fixed;
    top: 0.5rem;
    bottom: 0.5rem;
    left: 0.5rem;
    z-index: 10000;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: min(376px, calc(100vw - 1rem));
    padding: 0.55rem;
    border-radius: 22px;
    background: var(--uiv2-panel-bg);
    border: 1px solid color-mix(in srgb, var(--color-text, #fff) 8%, transparent);
    box-shadow: 0 14px 42px rgb(0 0 0 / 0.5);
    backdrop-filter: blur(22px) saturate(1.2);
    -webkit-backdrop-filter: blur(22px) saturate(1.2);
  }

  .admin-helper__header {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.35rem 0.4rem 0.2rem;
  }

  .admin-helper__title-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .admin-helper__title {
    font-size: 0.92rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--color-text);
  }

  .admin-helper__kbd {
    padding: 0.12rem 0.42rem;
    border-radius: 6px;
    background: var(--uiv2-surface-raised);
    color: var(--uiv2-fg-muted);
    font-size: 0.68rem;
    font-family: inherit;
    font-weight: 600;
  }

  .admin-helper__close {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--uiv2-fg-muted);
    font-size: 0.8rem;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .admin-helper__close:hover {
    background: var(--uiv2-surface-raised);
    color: var(--color-text);
  }

  .admin-helper__tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.25rem;
    padding: 0.22rem;
    border-radius: 12px;
    background: var(--uiv2-surface-raised);
  }

  .admin-helper__tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    height: 30px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--uiv2-fg-muted);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.16s ease, color 0.16s ease;
  }

  .admin-helper__tab:hover {
    color: var(--color-text);
  }

  .admin-helper__tab--active {
    background: color-mix(in srgb, var(--color-text, #fff) 12%, transparent);
    color: var(--color-text);
  }

  .admin-helper__tab-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-accent);
  }

  .admin-helper__tab-badge {
    padding: 0.05rem 0.36rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 22%, transparent);
    color: var(--color-accent);
    font-size: 0.68rem;
    font-weight: 700;
  }

  .admin-helper :global(.admin-helper__scroll) {
    flex: 1;
    min-height: 0;
  }

  .admin-helper__stack {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-bottom: 0.25rem;
  }

  .admin-helper__segment {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.25rem;
    padding: 0.22rem;
    border-radius: 12px;
    background: var(--uiv2-surface-raised);
  }

  .admin-helper__seg-btn {
    height: 30px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--uiv2-fg-muted);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.15s ease, color 0.15s ease;
  }

  .admin-helper__seg-btn:hover {
    color: var(--color-text);
  }

  .admin-helper__seg-btn--active {
    background: var(--color-accent);
    color: #fff;
  }

  .admin-helper__toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    margin-top: 0.65rem;
    padding: 0.4rem 0.45rem;
    border-radius: 11px;
    background: color-mix(in srgb, var(--color-text, #fff) 3.5%, transparent);
  }

  .admin-helper__toggle-meta {
    display: flex;
    flex-direction: column;
    gap: 0.08rem;
    min-width: 0;
  }

  .admin-helper__toggle-label {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--color-text);
  }

  .admin-helper__toggle-hint {
    font-size: 0.69rem;
    color: var(--uiv2-fg-muted);
  }

  .admin-helper__version-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .admin-helper__input {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 0.7rem;
    border: 1px solid color-mix(in srgb, var(--color-text, #fff) 8%, transparent);
    border-radius: 10px;
    background: var(--uiv2-surface-raised);
    color: var(--color-text);
    font: inherit;
    font-size: 0.8rem;
    outline: none;
  }

  .admin-helper__input:focus {
    border-color: color-mix(in srgb, var(--color-accent) 60%, transparent);
  }

  .admin-helper__btn-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.35rem;
    margin-top: 0.5rem;
  }

  .admin-helper__btn-grid :global(button) {
    width: 100%;
    justify-content: center;
  }

  .admin-helper__row-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
    margin-top: 0.45rem;
  }

  .admin-helper__note {
    margin: 0.55rem 0 0;
    font-size: 0.71rem;
    line-height: 1.38;
    color: var(--uiv2-fg-muted);
  }

  .admin-helper__quick-list {
    display: flex;
    flex-direction: column;
    gap: 0.22rem;
  }

  .admin-helper__quick-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    padding: 0.46rem 0.55rem;
    border: 0;
    border-radius: 11px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.14s ease;
  }

  .admin-helper__quick-item:hover {
    background: var(--uiv2-surface-raised);
  }

  .admin-helper__quick-main {
    display: flex;
    flex-direction: column;
    gap: 0.08rem;
    min-width: 0;
  }

  .admin-helper__quick-label {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--color-text);
  }

  .admin-helper__quick-hint {
    font-size: 0.69rem;
    color: var(--uiv2-fg-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .admin-helper__quick-badge {
    flex-shrink: 0;
    padding: 0.12rem 0.45rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 20%, transparent);
    color: var(--color-accent);
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .admin-helper__footer {
    display: flex;
    justify-content: center;
    padding-top: 0.15rem;
  }

  /* Вкладка «Страницы» */
  .dev-pages__tools {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .dev-pages__list {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .dev-pages__row {
    padding: 0.2rem 0.3rem;
    border-radius: 12px;
  }

  .dev-pages__line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .dev-pages__row--current {
    background: var(--uiv2-surface-raised);
  }

  .dev-pages__row--marked .dev-pages__name {
    color: #ff6b6b;
    text-decoration: line-through;
  }

  .dev-pages__link {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding: 0.15rem 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .dev-pages__name {
    font-size: 0.85rem;
  }

  .dev-pages__route {
    overflow: hidden;
    max-width: 100%;
    color: var(--uiv2-fg-muted);
    font-size: 0.7rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dev-pages__params {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0 0.2rem;
  }

  .dev-pages__param {
    flex: 1 1 7rem;
    min-width: 0;
    padding: 0.35rem 0.6rem;
    border: 0;
    border-radius: 999px;
    background: var(--uiv2-surface-raised);
    color: inherit;
    font: inherit;
    font-size: 0.8rem;
    outline: none;
  }
</style>
