<script lang="ts">
  import {
    UiBadge, UiButton, UiCard, UiIcon, UiIconButton, UiInput, UiModal, UiPopupMenu,
    UiSelect, UiSheet, UiSkeleton, UiTextarea, UiToast, UiTooltip,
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
  let overlay = $state<'preview' | 'visibility' | null>(null);
  let anchor = $state<HTMLElement | null>(null);
  let skeleton = $state(true);
  let notice = $state('');
  const accessLabel = $derived(visibility.find((item) => item.value === access)?.label);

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
        <UiButton label="Шторка" ariaHaspopup="dialog" onclick={() => overlay = 'visibility'} />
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

<UiSheet open={overlay === 'visibility'} title="Кто увидит коллекцию?" onClose={() => overlay = null}>
  <div class="fields">
    {#each visibility as item (item.value)}
      <UiButton label={item.label} variant={access === item.value ? 'primary' : 'chrome'}
        ariaPressed={access === item.value} block onclick={() => { access = item.value; overlay = null; }} />
    {/each}
  </div>
</UiSheet>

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
  @container showcase (max-width: 50rem) {
    .editor { grid-template-columns: minmax(0, 1fr); }
  }
</style>
