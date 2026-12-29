<script lang="ts">
  import {
    UiAngleDial, UiBadge, UiButton, UiCard, UiChoiceSheet, UiColorPicker, UiDrawer,
    UiEmptyState, UiIcon, UiIconButton, UiInput, UiModal, UiPopupMenu, UiRetryOverlay,
    UiScrollArea, UiSelect, UiSettingsKey, UiSettingsNumber, UiSettingsRow,
    UiSettingsSlider, UiSettingsToggle, UiSidePanel, UiSkeleton, UiTextarea, UiToast, UiTooltip,
  } from '../../components/uikit-v3';

  const visibility = [
    { value: 'public', label: 'Видна всем' },
    { value: 'friends', label: 'Только друзьям' },
    { value: 'private', label: 'Только мне' },
  ];
  const initialTitle = 'На летние каникулы';
  const initialDescription = 'Море, старые друзья и долгие вечера у костра.';
  let title = $state(initialTitle);
  let description = $state(initialDescription);
  let access = $state('friends');
  let overlay = $state<'preview' | 'choice' | 'drawer' | 'panel' | null>(null);
  let anchor = $state<HTMLElement | null>(null);
  let skeleton = $state(true);
  let notice = $state('');
  let sideWidth = $state(420);
  let settingEnabled = $state(true);
  let settingQuality = $state(1080);
  let settingLimit = $state(12);
  let settingKey = $state('Ctrl + Shift + ;');
  let capturingKey = $state(false);
  let pickerColor = $state('#63a355');
  let dialAngle = $state(135);
  let retryHits = $state(0);
  const accessLabel = $derived(visibility.find((item) => item.value === access)?.label);
  const scrollItems = Array.from({ length: 14 }, (_, i) => `Элемент списка #${i + 1}`);

  function chooseAction(id: string) {
    anchor = null;
    if (id === 'clear') {
      title = '';
      description = '';
    } else {
      title = initialTitle;
      description = initialDescription;
      access = 'friends';
    }
  }
</script>

{#snippet preview()}
  <div class="preview">
    <h3>{title.trim() || 'Без названия'}</h3>
    {#if description.trim()}<p>{description}</p>{/if}
    <UiBadge label={accessLabel} />
  </div>
{/snippet}

<div class="editor">
  <UiCard label="Редактор коллекции">
    <div class="fields">
      <UiInput label="Название коллекции" bind:value={title} maxlength={64} required />
      <UiSelect label="Доступ" ariaLabel="Доступ к коллекции" options={visibility} value={access} onChange={(value) => access = value} />
      <UiTextarea label="Описание" bind:value={description} rows={2} />
      <div class="actions">
        <UiButton label="Предпросмотр" variant="primary" disabled={!title.trim()} ariaHaspopup="dialog" onclick={() => overlay = 'preview'} />
        <UiButton label="Выбор" ariaHaspopup="dialog" onclick={() => overlay = 'choice'} />
        <UiButton label="Drawer" ariaHaspopup="dialog" onclick={() => overlay = 'drawer'} />
        <UiButton label="Боковая панель" ariaHaspopup="dialog" onclick={() => overlay = 'panel'} />
        <UiTooltip text="Действия с коллекцией">
          <UiIconButton label="Меню коллекции" ariaHaspopup="menu" ariaExpanded={!!anchor}
            onclick={(event) => anchor = anchor ? null : event.currentTarget as HTMLElement}>
            <UiIcon name="more-horizontal" />
          </UiIconButton>
        </UiTooltip>
        <UiPopupMenu open={!!anchor} {anchor} x={0} y={0} dropdown
          items={[{ id: 'template', label: 'Заполнить по шаблону' }, { id: 'clear', label: 'Очистить поля', danger: true }]}
          onClose={() => anchor = null} onSelect={chooseAction} />
      </div>
    </div>
  </UiCard>
  <UiCard label="Загрузка и уведомления">
    <div class="fields">
      <div class="actions">
        <UiButton label={skeleton ? 'Показать результат' : 'Показать скелетон'} onclick={() => skeleton = !skeleton} />
        <UiButton label="Тост" variant="ghost" onclick={() => notice = 'Это пример уведомления.'} />
      </div>
      {#if skeleton}
        <div class="loading">
          <UiSkeleton class="kit-loading-title" />
          <UiSkeleton />
          <UiSkeleton />
          <UiSkeleton class="kit-loading-tag" />
        </div>
      {:else}
        {@render preview()}
      {/if}
      {#if notice}<UiToast message={notice} tone="accent" onClose={() => notice = ''} />{/if}
    </div>
  </UiCard>

  <UiCard label="Настройки и спецконтролы">
    <div class="fields">
      <UiSettingsRow title="Параметры интерфейса" desc="Пример строки настройки UiSettingsRow">
        <UiBadge label={settingEnabled ? 'Вкл' : 'Выкл'} tone={settingEnabled ? 'accent' : 'neutral'} />
      </UiSettingsRow>
      <UiSettingsToggle
        label="Автопропуск опенинга"
        description="Переключатель UiSettingsToggle"
        checked={settingEnabled}
        onChange={(value) => settingEnabled = value}
      />
      <UiSettingsSlider
        label="Лимит качества"
        value={settingQuality}
        valueText="{settingQuality}p"
        min={360}
        max={2160}
        defaultValue={1080}
        defaultText="1080p"
        onChange={(value) => settingQuality = value}
      />
      <UiSettingsNumber label="Серий на странице" unit="шт." bind:value={settingLimit} min={4} max={48} />
      <UiSettingsKey
        label="Инспектор UIKit v3"
        description="Нажмите и задайте сочетание"
        value={settingKey}
        capturing={capturingKey}
        onclick={() => capturingKey = !capturingKey}
        onkeydown={(e) => {
          if (!capturingKey) return;
          e.preventDefault();
          const parts: string[] = [];
          if (e.ctrlKey) parts.push('Ctrl');
          if (e.shiftKey) parts.push('Shift');
          if (e.altKey) parts.push('Alt');
          if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
            parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
            settingKey = parts.join(' + ');
            capturingKey = false;
          }
        }}
        onblur={() => capturingKey = false}
      />
      <div class="picker-pair">
        <UiColorPicker value={pickerColor} onChange={(hex) => pickerColor = hex} />
        <UiAngleDial label="Угол градиента" description="Для фона и акцентов" value={dialAngle} defaultValue={135} onChange={(a) => dialAngle = a} />
      </div>
    </div>
  </UiCard>

  <UiCard label="Состояния и прокрутка">
    <div class="fields">
      <UiScrollArea class="kit-scroll-demo" fade>
        <ul class="scroll-list">
          {#each scrollItems as item (item)}
            <li>{item}</li>
          {/each}
        </ul>
      </UiScrollArea>
      <div class="state-box">
        <UiEmptyState title="Здесь пока пусто" description="Пример пустого состояния с понятной подсказкой для пользователя." />
      </div>
      <UiRetryOverlay
        compact
        headline="Не удалось загрузить данные"
        message={retryHits > 0 ? `Повторных попыток: ${retryHits}` : 'Проверьте соединение и повторите запрос.'}
        onRetry={() => { retryHits += 1; }}
      />
    </div>
  </UiCard>
</div>

<UiModal open={overlay === 'preview'} title="Предпросмотр коллекции" onClose={() => overlay = null}>
  {@render preview()}
  {#snippet actions()}
    <UiButton label="Готово" variant="primary" onclick={() => {
      overlay = null;
      skeleton = false;
      notice = 'Превью обновлено. Коллекция не опубликована.';
    }} />
  {/snippet}
</UiModal>

{#if overlay === 'choice'}
  <UiChoiceSheet
    title="Кто увидит коллекцию?"
    summary="Выберите уровень видимости списка."
    options={visibility}
    value={access}
    onSelect={(val) => { access = String(val); overlay = null; }}
    onClose={() => overlay = null}
  />
{/if}

<UiDrawer open={overlay === 'drawer'} title="Мобильное меню" side="right" onClose={() => overlay = null}>
  <div class="fields">
    <p class="drawer-copy">Пример боковой шторки на базе нативного <code>dialog</code>.</p>
    <UiButton label="Закрыть" variant="chrome" block onclick={() => overlay = null} />
  </div>
</UiDrawer>

{#if overlay === 'panel'}
  <button
    type="button"
    class="schedule-panel-backdrop schedule-panel-backdrop--open"
    aria-label="Закрыть боковую панель"
    onclick={() => overlay = null}
  ></button>
  <UiSidePanel
    side="right"
    open={true}
    wrapClass="schedule-panel-wrap--comments"
    shellClass="schedule-panel-shell--comments"
    widthPx={sideWidth}
    ariaLabel="Демо боковой панели"
    resizeLabel="Ширина демо-панели"
    onWidthChange={(w) => sideWidth = w}
  >
    <div class="panel-demo">
      <div class="panel-demo__head">
        <h3>UiSidePanel</h3>
        <UiIconButton label="Закрыть" onclick={() => overlay = null}>
          <UiIcon name="x" size={18} />
        </UiIconButton>
      </div>
      <p>Та же выдвижная панель с перетаскиваемым краем, которая используется для Комментариев, Смотреть, Расписания, Профиля, Уведомлений и Настроек.</p>
      <UiBadge label="{sideWidth} px" tone="accent" />
    </div>
  </UiSidePanel>
{/if}

<style>
  .editor { --ui-card-bg: var(--ui-surface-1); display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--kit-gap); }
  .editor :global(article) { min-width: 0; }
  .fields, .preview, .loading { display: grid; gap: 0.8rem; min-width: 0; }
  .fields { padding-block: 0.25rem; }
  .fields :global([data-ukv3='UiInput']) { margin-bottom: 0; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
  .loading, .preview { border-radius: var(--ui-radius-md); padding: 1rem; background: var(--ui-surface-2); }
  .preview { justify-items: start; overflow-wrap: anywhere; }
  .preview h3, .preview p { margin: 0; white-space: pre-line; }
  .preview p { color: var(--kit-copy); }
  .loading :global([data-ukv3='UiSkeleton']) { display: block; height: 0.85rem; }
  .loading :global(.kit-loading-title) { width: 65%; height: 1.25rem; }
  .loading :global(.kit-loading-tag) { width: 6rem; height: 1.25rem; }
  .picker-pair { display: grid; gap: 0.75rem; }
  .editor :global(.kit-scroll-demo) { height: 9.5rem; border-radius: var(--ui-radius-md); background: var(--ui-surface-2); }
  .scroll-list { list-style: none; margin: 0; padding: 0.45rem; display: grid; gap: 0.25rem; }
  .scroll-list li { padding: 0.42rem 0.65rem; border-radius: var(--ui-radius-sm); background: var(--ui-surface-1); font-size: 0.85rem; }
  .state-box { border-radius: var(--ui-radius-md); background: var(--ui-surface-2); }
  .drawer-copy { margin: 0; color: var(--kit-copy); line-height: 1.45; }
  .panel-demo { padding: 1rem 1.15rem; display: grid; gap: 0.8rem; justify-items: start; }
  .panel-demo__head { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .panel-demo__head h3 { margin: 0; font-size: 1.1rem; }
  .panel-demo p { margin: 0; color: var(--kit-copy); line-height: 1.45; }
  @container showcase (max-width: 50rem) {
    .editor { grid-template-columns: minmax(0, 1fr); }
  }
</style>
