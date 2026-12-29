<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import {
    UiBackBar, UiBadge, UiBreadcrumbs, UiButton, UiCallout, UiCard, UiCheckbox, UiChip, UiIcon,
    UiIconButton, UiIslandBar, UiIslandTabs, UiSearchField, UiSectionHeader,
    UiSettingsSlider, UiSurface, UiTabs, UiToggle, UiTooltip,
  } from '../../components/uikit-v3';
  import AnimeCard from '../../components/anime/AnimeCard.svelte';
  import poster from '../../assets/media/notifbanner.png';

  let { devices, profile, playing = $bindable(), volume = $bindable(), autoNext = $bindable(), onPlay }: {
    devices: { id: string; label: string }[];
    profile: string;
    playing: boolean;
    volume: number;
    autoNext: boolean;
    onPlay: () => void;
  } = $props();

  let favorite = $state(true);
  let status = $state<ComponentProps<typeof AnimeCard>['listStatus']>('planned');
  const bookmarks = $derived([
    { id: 'favorites', label: 'Избранное', badge: favorite ? 32 : 31 },
    { id: 'watching', label: 'Смотрю', badge: status === 'watching' ? 8 : 7 },
    { id: 'planned', label: 'В планах', badge: status === 'planned' ? 179 : 178 },
    { id: 'completed', label: 'Просмотрено', badge: 114 },
    { id: 'postponed', label: 'Отложено', badge: 16 },
  ]);
  let exampleProfile = $derived(profile);
  let list = $state('planned');
  let previous = $state('favorites');
  let query = $state('');
  let search = $state(false);
  let sorted = $state(false);
  let notify = $state(true);
  let standardTab = $state('overview');
  let crumbIndex = $state(2);
  let sectionHint = $state('12 серий · 2026');
  const crumbs = [
    { id: 'home', label: 'Главная' },
    { id: 'release', label: 'Лето у моря' },
    { id: 'episodes', label: 'Серии' },
  ];
  const standardTabs = [
    { id: 'overview', label: 'Обзор' },
    { id: 'episodes', label: 'Серии', count: 12 },
    { id: 'related', label: 'Связанные', count: 3 },
  ];
  const tabs = $derived.by(() => {
    const visible = bookmarks.filter(({ label }) => !search || label.toLowerCase().includes(query.trim().toLowerCase()));
    return sorted ? visible.sort((a, b) => b.badge - a.badge) : visible;
  });
  const active = $derived(tabs.find((tab) => tab.id === list) ?? tabs[0]);

  function choose(id: string) {
    if (list !== id) previous = list;
    list = id;
  }
</script>

<section id="kit-buttons" data-kit-section>
  <h2>Кнопки и тактильные контролы</h2>
  <div class="pair">
    <UiSurface>
      <div class="stack">
        <div class="row">
          <UiButton label={playing ? 'Пауза' : 'Воспроизвести'} variant="primary" size="lg" onclick={() => playing = !playing}>
            {#snippet icon()}<UiIcon name="play" active={playing} size={18} />{/snippet}
          </UiButton>
          <UiButton label="В планах" ariaPressed={status === 'planned'}
            onclick={() => status = status === 'planned' ? null : 'planned'}>
            {#snippet icon()}<UiIcon name="bookmark" active={status === 'planned'} size={18} />{/snippet}
          </UiButton>
          <UiTooltip text={favorite ? 'Убрать из избранного' : 'Добавить в избранное'}>
            <UiIconButton label="Избранное" ariaPressed={favorite} onclick={() => favorite = !favorite}>
              <UiIcon name="heart" active={favorite} />
            </UiIconButton>
          </UiTooltip>
        </div>
        <div class="row">
          <UiButton label="К плееру" size="sm" variant="light" onclick={onPlay} />
          <UiButton label="Смотрю" size="sm" variant="ghost" ariaPressed={status === 'watching'} onclick={() => status = 'watching'} />
          <UiButton label="Удалить из списка" size="sm" variant="danger" disabled={!status} onclick={() => status = null} />
          <UiButton label="Скоро" size="sm" disabled />
        </div>
      </div>
    </UiSurface>
    <UiSurface>
      <div class="stack">
        <div class="row">
          <UiCheckbox label="Следующая серия" checked={autoNext} onChange={(value) => autoNext = value} />
          <div class="row switch">
            <UiIcon name="bell" active={notify} size={17} /> Уведомления
            <UiToggle label="Уведомления о сериях" checked={notify} onChange={(value) => notify = value} />
          </div>
        </div>
        <UiSettingsSlider label="Громкость" value={volume} valueText="{volume}%" min={0} max={100}
          defaultValue={72} defaultText="72%" onChange={(value) => volume = value} />
      </div>
    </UiSurface>
  </div>
</section>

<section id="kit-islands" data-kit-section>
  <h2>Фирменные островки и навигация</h2>
  <div class="row spread">
    <UiBackBar backLabel="К предыдущему списку" segments={[
      { label: 'Закладки' }, { label: active?.label ?? 'Поиск', active: true },
    ]} onBack={() => { search = false; choose(previous); }} />
    <UiIslandBar ariaLabel="Размер островка" compact>
      <UiIslandTabs tabs={devices} activeId={exampleProfile} ariaLabel="Размер островка" onChange={(value) => exampleProfile = value} />
    </UiIslandBar>
  </div>
  <div class="example" data-ui-profile={exampleProfile}>
    <UiIslandBar ariaLabel="Панель закладок">
      <UiIconButton label="Поиск по спискам" ariaExpanded={search} onclick={() => search = !search}>
        <UiIcon name="search" active={search} />
      </UiIconButton>
      <span role="separator" aria-orientation="vertical"></span>
      {#if active}
        <UiIslandTabs {tabs} activeId={active.id} activeOnlyBadge onChange={choose} ariaLabel="Списки закладок" />
      {:else}
        <span class="no-lists">Нет списков</span>
      {/if}
      <span role="separator" aria-orientation="vertical"></span>
      <UiIconButton label="Сначала большие списки" ariaPressed={sorted} onclick={() => sorted = !sorted}>
        <UiIcon name="arrow-up-down" />
      </UiIconButton>
      <UiIconButton label="Случайный список" disabled={tabs.length < 2} onclick={() => {
        const rest = tabs.filter((tab) => tab.id !== active.id);
        choose(rest[Math.floor(Math.random() * rest.length)].id);
      }}>
        <UiIcon name="shuffle" />
      </UiIconButton>
    </UiIslandBar>
    {#if search}<UiSearchField label="Название списка" type="search" bind:value={query} />{/if}
  </div>
  <div class="pair nav-extras">
    <UiCard label="Вкладки и хлебные крошки">
      <div class="stack">
        <UiTabs tabs={standardTabs} activeId={standardTab} onChange={(id) => standardTab = id} />
        <UiBreadcrumbs
          items={crumbs}
          activeIndex={crumbIndex}
          alwaysShowArrows
          onBack={() => crumbIndex = Math.max(0, crumbIndex - 1)}
          onForward={() => crumbIndex = Math.min(crumbs.length - 1, crumbIndex + 1)}
          onSelect={(index) => crumbIndex = index}
        />
      </div>
    </UiCard>
    <UiCard label="Заголовок секции">
      <UiSectionHeader
        title="Популярное сейчас"
        subtitle={sectionHint}
        moreLabel="Показать всё"
        onShowAll={() => sectionHint = sectionHint === '12 серий · 2026' ? 'Открыт полный список' : '12 серий · 2026'}
      />
    </UiCard>
  </div>
</section>

<section id="kit-cards" data-kit-section>
  <h2>Карточки и бейджи</h2>
  <div class="pair cards">
    <UiCard label="Карточка релиза">
      <AnimeCard variant="horizontal" compact title="Лето у моря" titleOriginal="Natsu no umi"
        posterUrl={poster} posterNote="Новая" episodes={12} year={2026} rating="4.8" duration={24}
        genres={['Повседневность', 'Комедия']} isFavorite={favorite} listStatus={status}
        menuItems={[
          { id: 'favorite', label: favorite ? 'Убрать из избранного' : 'В избранное' },
          { id: 'status-watching', label: 'Смотрю' },
          { id: 'status-planned', label: 'В планах' },
          { id: 'copy-title', label: 'Копировать название' },
        ]}
        onFavoriteChange={(value) => favorite = value} onListStatusChange={(value) => status = value}
        onclick={onPlay} />
      <div class="row">
        <UiChip label="Избранное" active={favorite} onclick={() => favorite = !favorite}>
          {#snippet icon()}<UiIcon name="heart" size={17} active={favorite} />{/snippet}
        </UiChip>
        <UiChip label="Смотрю" active={status === 'watching'} onclick={() => status = status === 'watching' ? null : 'watching'} />
        <UiChip label="В планах" active={status === 'planned'} onclick={() => status = status === 'planned' ? null : 'planned'} />
      </div>
    </UiCard>
    <div class="stack">
      <UiCard label="Статистика профиля">
        <div class="row spread">
          <h3>Мои просмотры</h3>
          <UiBadge label="Уровень 10" tone="accent" />
        </div>
        <dl>
          {#each bookmarks.slice(0, 3) as item (item.id)}
            <div><dt>{item.label}</dt><dd>{item.badge}</dd></div>
          {/each}
        </dl>
      </UiCard>
      <UiCallout tone={notify ? 'accent' : 'neutral'}>
        {notify ? 'Сообщим о новой серии «Лета у моря».' : 'Уведомления о сериях отключены.'}
      </UiCallout>
    </div>
  </div>
</section>

<style>
  .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--kit-gap); }
  .cards { --ui-card-bg: var(--ui-surface-1); grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
  .stack { display: grid; gap: 0.75rem; align-content: center; min-width: 0; height: 100%; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem; min-width: 0; }
  .row.switch { gap: 0.4rem; margin-left: auto; }
  .spread { justify-content: space-between; }
  .example { display: grid; gap: 0.65rem; margin-top: var(--kit-gap); }
  .example[data-ui-profile='mobile'] { max-width: 25rem; }
  .example[data-ui-profile='tv'] { font-size: 1.2rem; }
  .example :global([data-ukv3='UiIslandTabs']) { background: none; }
  .nav-extras { --ui-card-bg: var(--ui-surface-1); margin-top: var(--kit-gap); }
  .no-lists { min-width: 0; flex: 1; text-align: center; font-size: 0.9em; }
  .cards :global(article) { min-width: 0; }
  .cards .row { margin: 0.5rem 0.15rem; }
  h3 { margin: 0; font-size: 1.1em; }
  dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.45rem; margin: 1rem 0 0.25rem; }
  dl div { display: flex; flex-direction: column-reverse; gap: 0.25rem; padding: 0.7rem 0.25rem; text-align: center; background: var(--ui-surface-2); border-radius: var(--ui-radius-md); }
  dt { color: var(--kit-copy); font-size: 0.82em; overflow-wrap: anywhere; }
  dd { margin: 0; font-size: 1.55em; font-weight: 700; font-variant-numeric: tabular-nums; }
  @container showcase (max-width: 54rem) {
    .pair { grid-template-columns: minmax(0, 1fr); }
    .row.switch { margin-left: 0; }
  }
</style>
