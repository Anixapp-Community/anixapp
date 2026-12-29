<script lang="ts">
  import {
    UiBadge, UiEmptyState, UiIcon, UiIconButton, UiSearchField, UiSegmentedControl, UiScrollArea,
    iconNames, type IconName,
  } from '../../components/uikit-v3';
  import { showToast } from '../../stores/toast';
  import { copyTextToClipboard } from '../../utils/release-menu';

  let { dynamic }: { dynamic: boolean } = $props();
  let query = $state('');
  let mode = $state('dynamic');
  const needle = $derived(query.trim().toLowerCase());
  const matches = $derived(iconNames.filter((name) => name.includes(needle)));
  const animated = $derived(dynamic && mode === 'dynamic');
  const modes = $derived([
    { value: 'static', label: 'Статичные' },
    { value: 'dynamic', label: 'Динамичные', disabled: !dynamic },
  ]);

  async function copy(name: IconName) {
    const ok = await copyTextToClipboard(name);
    if (ok) showToast(`Скопировано: ${name}`);
    else showToast(`Нет доступа к буферу обмена. Имя: ${name}`, 'err');
  }
</script>

<div class="tools">
  <UiSearchField label="Поиск иконок" type="search" bind:value={query} class="kit-search">
    {#snippet icon()}<UiIcon name="search" size={18} />{/snippet}
  </UiSearchField>
  <UiBadge label="{matches.length} / {iconNames.length}" />
  <UiSegmentedControl options={modes} value={animated ? 'dynamic' : 'static'}
    onChange={(value) => mode = value} ariaLabel="Режим иконок" />
</div>
{#if matches.length}
  <p>Нажмите, чтобы скопировать имя.{!dynamic ? ' Для этого профиля динамика отключена.' : ''}</p>
  <UiScrollArea class="kit-library" viewportClass="kit-icon-viewport" padding="0.25rem">
    <div class="icons">
      {#each matches as name (name)}
        <UiIconButton label={name} title="Скопировать {name}" class="kit-icon" onclick={() => copy(name)}>
          <UiIcon {name} {animated} size={24} />
          <span>{name}</span>
        </UiIconButton>
      {/each}
    </div>
  </UiScrollArea>
{:else}
  <UiEmptyState title="Иконок не найдено" description="Попробуйте другое название, например play." />
{/if}

<style>
  .tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
  .tools :global(.kit-search) { flex: 1 1 12rem; min-width: 0; }
  p { color: var(--kit-copy); font-size: 0.9em; margin: 0.75rem 0 0.5rem; }
  :global(.ui-showcase .kit-library) { max-height: min(22rem, 55vh); }
  :global(.ui-showcase .kit-icon-viewport) { overscroll-behavior: auto; }
  .icons {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(6.8em, 100%), 1fr));
    gap: 0.4rem;
  }
  .icons :global(.kit-icon) {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: auto;
    min-height: 5.25rem;
    gap: 0.55rem;
    padding: 0.65rem 0.22rem;
    border-radius: var(--ui-radius-md);
    background-color: var(--ui-surface-1);
    color: var(--ui-text);
    scroll-margin: 0.3rem;
  }
  .icons :global(.kit-icon:is(:hover, :focus-visible)) { background-color: var(--ui-tint); color: var(--ui-accent); }
  .icons span {
    font: 500 0.78rem/1.1 var(--font-sans);
    color: var(--kit-copy);
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  @container showcase (max-width: 27rem) {
    .icons { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
</style>
