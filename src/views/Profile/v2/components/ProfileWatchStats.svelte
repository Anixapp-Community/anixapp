<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    getWatchStatsYears, heatLevel, summarizeWatchStats,
    type WatchStatsDocument,
  } from '../../../../../electron/lib/watch-stats-model.mjs';
  import UiV2Button from '../../../../components/uikit-v2/UiV2Button.svelte';
  import UiV2RoundButton from '../../../../components/uikit-v2/UiV2RoundButton.svelte';
  import UiV2SectionHeader from '../../../../components/uikit-v2/UiV2SectionHeader.svelte';
  import UiV2Select from '../../../../components/uikit-v2/UiV2Select.svelte';
  import UiV2PopupMenu from '../../../../components/uikit-v2/UiV2PopupMenu.svelte';
  import UiV2ChoiceSheet from '../../../../components/uikit-v2/UiV2ChoiceSheet.svelte';
  import { iconArrowLeft, iconArrowRight, iconMoreHorizontal } from '../../../../components/icons';
  import { activeProfileId } from '../../../../stores/auth';
  import { navigate } from '../../../../stores/navigation';
  import { showToast } from '../../../../stores/toast';
  import { isMobileMode } from '../../../../platform/mobile';
  import {
    exportWatchStats, importWatchStats, readWatchStats, transferWatchStatsCard,
    watchStatsCardActions, type WatchStatsCardAction,
  } from '../../../../services/watch-stats';
  import { renderWatchStatsCard } from '../../../../services/watch-stats-card';

  let { profileId }: { profileId: number } = $props();
  const mobile = isMobileMode();
  const now = new Date();
  const currentYear = now.getFullYear();
  const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const legend = ['0', '< 30 мин', '30–59 мин', '60–119 мин', '≥ 120 мин'];
  const monthNames = new Intl.DateTimeFormat('ru', { month: 'long' });
  const shortMonths = new Intl.DateTimeFormat('ru', { month: 'short' });
  const dayNames = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
  let document = $state.raw<WatchStatsDocument | null>(null);
  let status = $state<'loading' | 'ready' | 'error'>('loading');
  let readGeneration = 0;
  let year = $state(currentYear);
  let month = $state(now.getMonth());
  let calendar = $state<HTMLDivElement | null>(null);
  let focusedDay = $state('');
  let inspectedDay = $state('');
  let backupAnchor = $state<HTMLElement | null>(null);
  let backupBusy = $state(false);
  const backupActions = [{ id: 'import', label: 'Импорт JSON' }, { id: 'export', label: 'Экспорт JSON' }];
  const cardActionLabels: Record<WatchStatsCardAction, string> = {
    pngSave: 'Сохранить PNG', pngCopy: 'Скопировать изображение', pngShare: 'Поделиться',
  };
  let cardOpen = $state(false);
  let cardBusy = $state(false);
  let cardError = $state(false);
  let cardUrl = $state('');
  let cardYear = $state(currentYear);
  let cardBlob: Blob | undefined;
  let cardButton: HTMLElement | undefined;
  let cardGeneration = 0;

  function localDate(y: number, m: number, day: number): Date {
    const result = new Date(0);
    result.setFullYear(y, m, day);
    result.setHours(0, 0, 0, 0);
    return result;
  }

  function dayKey(date: Date): string {
    return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
  }

  function formatDuration(ms: number, exact = false): string {
    if (!ms) return '0 мин';
    const seconds = Math.floor(ms / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (!exact && !minutes && !hours) return 'меньше минуты';
    if (exact && !seconds) return 'меньше секунды';
    return [hours && `${hours} ч`, minutes && `${minutes} мин`,
      exact && seconds % 60 !== 0 && `${seconds % 60} с`].filter(Boolean).join(' ');
  }

  type Day = { key: string; label: string; number: number; future: boolean };

  function calendarPart(y: number, firstMonth: number, endMonth: number) {
    const first = localDate(y, firstMonth, 1);
    const end = localDate(y, endMonth, 1);
    const days: Array<Day | null> = Array((first.getDay() + 6) % 7).fill(null);
    const labels: Array<{ label: string; column: number }> = [];
    for (let date = first; date < end; date.setDate(date.getDate() + 1)) {
      if (date.getDate() === 1) labels.push({ label: shortMonths.format(date), column: Math.floor(days.length / 7) + 1 });
      days.push({ key: dayKey(date), label: dayNames.format(date), number: date.getDate(), future: date > now });
    }
    while (days.length % 7) days.push(null);
    return { days, labels, weeks: days.length / 7 };
  }

  const years = $derived(document ? getWatchStatsYears(document, currentYear) : [currentYear]);
  const report = $derived(document ? summarizeWatchStats(document, year) : null);
  const options = $derived(years.map((value) => ({ value: String(value), label: String(value) })));
  const parts = $derived(mobile ? [calendarPart(year, month, month + 1)] : [calendarPart(year, 0, 6), calendarPart(year, 6, 12)]);
  const visibleDays = $derived(parts.flatMap((part) => part.days.filter((day): day is Day => day !== null)));
  const rovingDay = $derived(visibleDays.some((day) => day.key === focusedDay) ? focusedDay : (visibleDays[0]?.key ?? ''));
  const dayDetails = $derived(visibleDays.find((day) => day.key === (inspectedDay || rovingDay)));

  async function refresh(id = profileId): Promise<void> {
    if ($activeProfileId !== id) return;
    const request = ++readGeneration;
    if (status !== 'ready') status = 'loading';
    try {
      const value = await readWatchStats(id);
      if (request !== readGeneration || $activeProfileId !== id || profileId !== id) return;
      document = value;
      if (!getWatchStatsYears(value, currentYear).includes(year)) {
        year = currentYear;
        month = now.getMonth();
      }
      status = 'ready';
    } catch {
      if (request === readGeneration && $activeProfileId === id) status = 'error';
    }
  }

  $effect(() => {
    const id = profileId;
    const viewer = $activeProfileId;
    document = null;
    status = 'loading';
    untrack(() => {
      year = currentYear;
      month = now.getMonth();
      focusedDay = '';
      inspectedDay = '';
      backupAnchor = null;
      clearCard();
      if (viewer === id) void refresh(id);
    });
    return () => { readGeneration++; };
  });

  function selectYear(value: string): void {
    year = Number(value);
    const yearly = document ? summarizeWatchStats(document, year) : null;
    const latest = Object.keys(yearly?.byDay ?? {}).sort().at(-1);
    month = year === currentYear ? now.getMonth() : (latest ? Number(latest.slice(5, 7)) - 1 : 0);
    focusedDay = inspectedDay = '';
  }

  function moveMonth(delta: number): void {
    month += delta;
    focusedDay = inspectedDay = '';
  }

  async function moveFocus(event: KeyboardEvent, date: string): Promise<void> {
    const directions: Record<string, number | undefined> = {
      ArrowLeft: mobile ? -1 : -7, ArrowRight: mobile ? 1 : 7,
      ArrowUp: mobile ? -7 : -1, ArrowDown: mobile ? 7 : 1,
    };
    const delta = directions[event.key];
    if (delta === undefined && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const index = visibleDays.findIndex((day) => day.key === date);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? visibleDays.length - 1 : index + (delta ?? 0);
    if (next < 0 || next >= visibleDays.length) return;
    focusedDay = inspectedDay = visibleDays[next].key;
    await tick();
    calendar?.querySelector<HTMLButtonElement>(`[data-day="${focusedDay}"]`)?.focus();
  }

  function suppressTabSwipe(node: HTMLElement) {
    const stop = (event: TouchEvent) => event.stopPropagation();
    node.addEventListener('touchstart', stop, { passive: true });
    return { destroy: () => node.removeEventListener('touchstart', stop) };
  }

  async function runBackup(action: string): Promise<void> {
    const id = profileId;
    if (backupBusy || (action !== 'import' && action !== 'export')) return;
    backupAnchor = null;
    backupBusy = true;
    try {
      const result = action === 'import' ? await importWatchStats(id) : await exportWatchStats(id);
      if (result !== 'done' || $activeProfileId !== id) return;
      if (action === 'import') {
        await refresh(id);
        showToast('Статистика импортирована');
      } else {
        showToast('JSON-бэкап сохранён');
      }
    } catch (error) {
      if ($activeProfileId === id) showToast(error instanceof Error ? error.message : 'Не удалось обработать бэкап');
    } finally {
      backupBusy = false;
    }
  }

  function clearCard(): void {
    cardGeneration++;
    if (cardUrl) URL.revokeObjectURL(cardUrl);
    cardUrl = '';
    cardBlob = undefined;
    cardError = false;
    cardOpen = false;
  }

  async function openCard(event: MouseEvent): Promise<void> {
    if (!report?.totalMs) return;
    const id = profileId;
    cardButton = event.currentTarget as HTMLElement;
    const generation = ++cardGeneration;
    cardYear = report.year;
    cardOpen = true;
    try {
      const blob = await renderWatchStatsCard(report);
      if (cardGeneration !== generation || $activeProfileId !== id) return;
      cardBlob = blob;
      cardUrl = URL.createObjectURL(blob);
    } catch {
      if (cardGeneration === generation) cardError = true;
    }
  }

  async function closeCard(): Promise<void> {
    clearCard();
    await tick();
    cardButton?.focus();
  }

  async function runCardAction(action: WatchStatsCardAction): Promise<void> {
    if (!cardBlob || cardBusy) return;
    cardBusy = true;
    try {
      const result = await transferWatchStatsCard(profileId, cardYear, cardBlob, action);
      if (result !== 'done' || $activeProfileId !== profileId) return;
      if (action === 'pngSave') showToast('PNG сохранён');
      if (action === 'pngCopy') showToast('Изображение скопировано');
    } catch (error) {
      if ($activeProfileId === profileId) showToast(error instanceof Error ? error.message : 'Не удалось передать PNG');
    } finally {
      cardBusy = false;
    }
  }

  onDestroy(clearCard);
</script>

<svelte:window onfocus={() => void refresh()} />

<section class="profile-v2__watch-stats" aria-label="Локальная статистика просмотра">
  <div class="profile-v2__watch-stats-toolbar">
    <UiV2SectionHeader title="На этом устройстве" subtitle={report?.totalMs ? formatDuration(report.totalMs) : undefined} />
    <div class="profile-v2__watch-stats-controls">
      <UiV2Select ariaLabel="Год просмотра" value={String(year)} {options} disabled={status !== 'ready'} onChange={selectYear} />
      <UiV2RoundButton
        label="Резервная копия статистики"
        ariaHaspopup="menu"
        ariaExpanded={backupAnchor !== null}
        disabled={backupBusy}
        onclick={(event) => { backupAnchor = event.currentTarget as HTMLElement; }}
      >{@html iconMoreHorizontal(18)}</UiV2RoundButton>
    </div>
  </div>

  {#if status === 'loading'}
    <p class="profile-v2__watch-stats-note" role="status">Загрузка статистики…</p>
  {:else if status === 'error'}
    <p class="profile-v2__watch-stats-note" role="status">Не удалось прочитать локальную статистику.</p>
    <UiV2Button label="Повторить" variant="ghost" onclick={() => void refresh()} />
  {:else if !report?.totalMs}
    <p class="profile-v2__watch-stats-note">За этот год пока нет данных. Статистика пополняется при просмотре во встроенном плеере.</p>
  {:else}
    <section aria-label="Часы по жанрам">
      <UiV2SectionHeader title="Часы по жанрам" />
      <ul class="profile-v2__stats-list profile-v2__watch-genres">
        {#each report.genres as genre (`${genre.kind}:${genre.label}`)}
          <li>
            <div class="profile-v2__watch-genre-label">
              <span class="profile-v2__stat-label">{genre.label}</span>
              <span class="profile-v2__stat-value">{formatDuration(genre.watchedMs)}</span>
            </div>
            <div class="profile-v2__watch-genre-track" aria-hidden="true">
              <span class:profile-v2__watch-genre-muted={genre.kind !== 'genre'} style:width={`${genre.watchedMs / report.totalMs * 100}%`}></span>
            </div>
          </li>
        {/each}
      </ul>
    </section>

    <section aria-label="Активность">
      <UiV2SectionHeader title="Активность" />
      <div class="profile-v2__watch-calendar" bind:this={calendar} use:suppressTabSwipe>
        {#if mobile}
          <div class="profile-v2__watch-month">
            <UiV2RoundButton label="Предыдущий месяц" disabled={month === 0} onclick={() => moveMonth(-1)}>
              {@html iconArrowLeft(18)}
            </UiV2RoundButton>
            <strong>{monthNames.format(localDate(year, month, 1))}</strong>
            <UiV2RoundButton label="Следующий месяц" disabled={month === 11} onclick={() => moveMonth(1)}>
              {@html iconArrowRight(18)}
            </UiV2RoundButton>
          </div>
          <div class="profile-v2__watch-weekdays" aria-hidden="true">
            {#each weekdays as weekday (weekday)}<span>{weekday}</span>{/each}
          </div>
        {/if}
        {#each parts as part, index (index)}
          {#if !mobile}
            <div class="profile-v2__watch-month-labels" style:--watch-weeks={part.weeks} aria-hidden="true">
              {#each part.labels as label (label.column)}
                <span style:grid-column={label.column}>{label.label}</span>
              {/each}
            </div>
          {/if}
          <div class="profile-v2__watch-days" class:profile-v2__watch-days--monthly={mobile} style:--watch-weeks={part.weeks}>
            {#each part.days as day, cell (cell)}
              {#if day}
                {@const amount = report.byDay[day.key] ?? 0}
                <button
                  type="button"
                  class="profile-v2__watch-day"
                  class:profile-v2__watch-day--future={day.future && !amount}
                  data-day={day.key}
                  data-level={heatLevel(amount)}
                  tabindex={day.key === rovingDay ? 0 : -1}
                  aria-label={`${day.label} · ${formatDuration(amount, true)}`}
                  onfocus={() => { focusedDay = inspectedDay = day.key; }}
                  onmouseenter={() => { inspectedDay = day.key; }}
                  onclick={() => { focusedDay = inspectedDay = day.key; }}
                  onkeydown={(event) => void moveFocus(event, day.key)}
                >{#if mobile}{day.number}{/if}</button>
              {:else}
                <span aria-hidden="true"></span>
              {/if}
            {/each}
          </div>
        {/each}
        <p class="profile-v2__watch-stats-note">{#if dayDetails}{dayDetails.label} · {formatDuration(report.byDay[dayDetails.key] ?? 0, true)}{/if}</p>
      </div>
      <ul class="profile-v2__watch-legend" aria-label="Время просмотра за день">
        {#each legend as label, level (label)}
          <li><span class="profile-v2__watch-swatch" data-level={level} aria-hidden="true"></span>{label}</li>
        {/each}
      </ul>
    </section>

    <section aria-label="Топ тайтлов">
      <UiV2SectionHeader title="Топ тайтлов" />
      <ul class="profile-v2__recent-list">
        {#each report.titles as entry (entry.releaseId)}
          <li>
            <button type="button" class="profile-v2__recent-row" onclick={() => navigate(`/release/${entry.releaseId}`)}>
              <span class="profile-v2__recent-body">
                <span class="profile-v2__recent-title">{entry.title}</span>
                <span class="profile-v2__recent-meta">{formatDuration(entry.watchedMs)}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if status === 'ready'}
    <div class="profile-v2__watch-stats-toolbar">
      <UiV2Button label="Итоги года" variant="ghost" ariaHaspopup="dialog" disabled={!report?.totalMs} onclick={(event) => void openCard(event)} />
      {#if !report?.totalMs}
        <span class="profile-v2__watch-stats-note">Карточка появится после первого просмотра.</span>
      {/if}
    </div>
  {/if}
</section>

{#if backupAnchor}
  <UiV2PopupMenu
    open
    title="Резервная копия статистики"
    anchor={backupAnchor}
    x={0} y={0} dropdown
    items={backupActions}
    onClose={() => (backupAnchor = null)}
    onSelect={(action) => void runBackup(action)}
  />
{/if}

{#if cardOpen}
  {#snippet preview()}
    {#if cardUrl}
      <img class="profile-v2__watch-card-preview" src={cardUrl} alt={`Итоги просмотра за ${cardYear} год`} width="1080" height="1350" />
    {:else}
      <p role="status">{cardError ? 'Не удалось создать карточку.' : 'Подготовка карточки…'}</p>
    {/if}
  {/snippet}
  {#snippet shareActions()}
    {#if cardUrl}
      <div class="profile-v2__watch-stats-toolbar">
        {#each watchStatsCardActions() as action (action)}
          <UiV2Button label={cardActionLabels[action]} variant={action === 'pngSave' ? 'primary' : 'ghost'} disabled={cardBusy}
            onclick={() => void runCardAction(action)} />
        {/each}
      </div>
    {/if}
  {/snippet}
  <UiV2ChoiceSheet title={`Итоги ${cardYear} года`} content={preview} footer={shareActions} cancelLabel="Закрыть"
    onClose={() => void closeCard()} />
{/if}
