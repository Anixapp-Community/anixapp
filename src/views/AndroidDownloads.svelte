<script lang="ts">
  import { onMount } from 'svelte';
  import UiV2Button from '../components/uikit-v2/UiV2Button.svelte';
  import {
    downloadsAvailable, listDownloads, onDownloadEvent, pauseAll, playOffline, removeDownload,
    resumeAll, retryDownload, setDownloadPaused, storageInfo, type DownloadItem, type DownloadState,
  } from '../native/anix-downloads';
  import { createRateTracker, type TransferRate } from '../utils/download-progress';
  import { showToast } from '../stores/toast';

  const available = downloadsAvailable();
  const rates = createRateTracker();
  const labels: Record<DownloadState, string> = {
    downloading: 'Скачивается', queued: 'В очереди', completed: 'Скачано', failed: 'Ошибка загрузки',
    stopped: 'На паузе', removing: 'Удаляем…', restarting: 'Перезапускаем…', unknown: 'Проверяем…',
  };
  let files = $state<Array<DownloadItem & TransferRate>>([]);
  let free = $state<number | undefined>();
  let loading = $state(true);
  let unavailable = $state(false);
  let busy = $state<string | null>(null);
  let confirm = $state<string | null>(null);
  let destroyed = false;
  let reading = false;
  let dirty = false;
  const pending = $derived(files.filter(item => item.state !== 'completed'));
  const completed = $derived(files.filter(item => item.state === 'completed'));
  const runnable = (item: DownloadItem) => ['downloading', 'queued', 'restarting'].includes(item.state);

  function bytes(n: number) {
    const power = Math.max(0, Math.min(3, Math.floor(Math.log(Math.max(1, n)) / Math.log(1024))));
    return `${(n / 1024 ** power).toFixed(power ? 1 : 0)} ${['Б', 'КБ', 'МБ', 'ГБ'][power]}`;
  }
  function duration(seconds: number) {
    if (seconds < 60) return `${seconds} с`;
    if (seconds < 3600) return `${Math.ceil(seconds / 60)} мин`;
    return `${Math.floor(seconds / 3600)} ч ${Math.floor(seconds / 60) % 60} мин`;
  }

  async function refresh() {
    if (destroyed || !available || document.hidden) return;
    if (reading) { dirty = true; return; }
    reading = true;
    try {
      const [items, storage] = await Promise.all([listDownloads(), storageInfo()]);
      if (destroyed) return;
      free = storage?.freeBytes;
      const active = new Set(items.filter(item => item.state === 'downloading').map(item => item.id));
      for (const file of files) if (!active.has(file.id)) rates.forget(file.id);
      files = items.map(item => active.has(item.id)
        ? { ...item, ...rates.read(item.id, item.bytes, item.totalBytes, item.percent) } : item);
      unavailable = false;
    } catch { unavailable = true; }
    finally {
      loading = false;
      reading = false;
      if (dirty) { dirty = false; void refresh(); }
    }
  }

  onMount(() => {
    if (!available) return;
    let unsubscribe: (() => void) | undefined;
    void onDownloadEvent(() => void refresh()).then(stop => { if (destroyed) stop(); else unsubscribe = stop; });
    // DownloadManager emits on state changes, not for individual byte counters.
    const timer = setInterval(() => { if (pending.some(item => runnable(item) || item.state === 'removing')) void refresh(); }, 1200);
    document.addEventListener('visibilitychange', refresh);
    void refresh();
    return () => {
      destroyed = true;
      rates.clear();
      clearInterval(timer);
      unsubscribe?.();
      document.removeEventListener('visibilitychange', refresh);
    };
  });

  async function run(id: string, operation: () => Promise<void>, message: string) {
    if (busy) return;
    busy = id;
    confirm = null;
    try { await operation(); }
    catch { showToast(message, 'err'); }
    finally { busy = null; void refresh(); }
  }
  function play(item: DownloadItem) {
    const selected = item.meta;
    const episodes = selected ? completed.filter(d => d.meta?.releaseId === selected.releaseId
      && d.meta?.sourceId === selected.sourceId && d.meta?.dubberId === selected.dubberId
      && d.meta?.quality === selected.quality).sort((a, b) => a.meta!.episodePosition - b.meta!.episodePosition) : [item];
    return playOffline(selected?.releaseTitle || item.title, episodes.map(d => ({ downloadId: d.id,
      id: String(d.meta?.episodePosition ?? d.id), name: d.title })), item.id);
  }
</script>

{#if available}
  <div class="view android-downloads">
    <header>
      <h1>Загрузки</h1>
      {#if free != null}<p>Свободно на устройстве: {bytes(free)}</p>{/if}
    </header>
    {#if unavailable}
      <p role="alert">Не удалось прочитать список загрузок.</p>
      <UiV2Button label="Повторить" onclick={() => void refresh()} />
    {:else if loading}
      <p role="status">Проверяем файлы…</p>
    {:else if !files.length}
      <h2>Пока нет загрузок</h2>
      <p>Откройте тайтл, выберите озвучку и нажмите «Скачать серии». Сохранённые серии можно смотреть без интернета.</p>
    {/if}
    {#each [pending, completed] as list, index (index)}
      {#if list.length}
        <section>
          <div class="actions">
            <h2>{index === 0 ? 'Очередь' : 'На устройстве'} · {list.length}</h2>
            {#if !index && list.length > 1}
              {#if list.some(runnable)}
                <UiV2Button label="Приостановить все" disabled={!!busy} onclick={() => void run('all', pauseAll, 'Не удалось приостановить загрузки')} />
              {/if}
              {#if list.some(d => d.state === 'stopped')}
                <UiV2Button label="Продолжить все" disabled={!!busy} onclick={() => void run('all', resumeAll, 'Не удалось продолжить загрузки')} />
              {/if}
            {/if}
          </div>
          {#each list as item (item.id)}
            {@const done = item.state === 'completed'}
            {@const quality = item.meta?.quality}
            <article>
              <h3>{item.meta?.releaseTitle || item.title}</h3>
              {#if item.meta}
                <p>{item.title} · {item.meta.dubberName} · {item.meta.sourceName}{#if quality && quality !== 'auto'} · {quality.replace(/p$/i, '')}p{/if}</p>
              {/if}
              {#if !done}
                <progress value={item.percent || (item.totalBytes ? 100 * item.bytes / item.totalBytes : undefined)} max="100" aria-label="Прогресс загрузки"></progress>
              {/if}
              <p class="stats">
                {labels[item.state]}{item.percent > 0 && !done ? ` ${Math.floor(item.percent)}%` : ''} · {bytes(item.bytes)}
                {#if item.totalBytes && !done} из {bytes(item.totalBytes)}{/if}
                {#if item.speedBps} · {bytes(item.speedBps)}/с{/if}
                {#if item.etaSec} · ещё ≈ {duration(item.etaSec)}{/if}
              </p>
              {#if item.state === 'failed'}<p>Проверьте сеть и свободное место. При повторе обновим ссылку на серию.</p>{/if}
              {#if item.state !== 'removing'}
                <div class="actions">
                  {#if confirm === item.id}
                    <span>{done ? 'Удалить с устройства?' : 'Удалить недокачанные данные?'}</span>
                    <UiV2Button label="Удалить" variant="danger" disabled={!!busy} onclick={() => void run(item.id, () => removeDownload(item.id), 'Не удалось удалить серию')} />
                    <UiV2Button label="Оставить" onclick={() => { confirm = null; }} />
                  {:else}
                    {#if done}
                      <UiV2Button label="Смотреть" variant="primary" disabled={!!busy} onclick={() => void run(item.id, () => play(item), 'Серия недоступна на устройстве')} />
                    {:else if item.state === 'failed'}
                      <UiV2Button label={busy === item.id ? 'Подготовка…' : 'Повторить'} disabled={!!busy} onclick={() => void run(item.id, () => retryDownload(item), 'Не удалось обновить ссылку. Выберите серию заново.')} />
                    {:else if runnable(item) || item.state === 'stopped'}
                      <UiV2Button label={item.state === 'stopped' ? 'Продолжить' : 'Пауза'} disabled={!!busy} onclick={() => void run(item.id, () => setDownloadPaused(item.id, item.state !== 'stopped'), 'Не удалось изменить состояние загрузки')} />
                    {/if}
                    <UiV2Button label={done || item.state === 'failed' ? 'Удалить' : 'Отменить'} variant="ghost" disabled={!!busy} onclick={() => { confirm = item.id; }} />
                  {/if}
                </div>
              {/if}
            </article>
          {/each}
        </section>
      {/if}
    {/each}
  </div>
{/if}

<style lang="scss">
  @use '../styles/variables' as *;
  .android-downloads {
    color: $color-text;
    margin-inline: auto;
    max-width: 56rem;
    padding: 1.25rem 1rem calc(7rem + env(safe-area-inset-bottom));
    overflow-wrap: anywhere;
    h1, h2, h3, p { margin: 0; }
    h1 { font-size: 1.85rem; }
    h2 { font-size: 1.15rem; margin-right: auto; }
    h3 { font-size: 1.05rem; }
    header { margin-bottom: 1.25rem; }
    section + section { margin-top: 1.8rem; }
    p, span { margin-top: 0.32rem; font-size: 0.9rem; color: $color-text-muted; line-height: 1.45; }
    article { padding: 1rem; margin-top: 0.7rem; border-radius: 1rem; background: $color-surface; border: 1px solid $color-border; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.8rem; }
    .actions :global(button) { min-height: 44px; }
    .stats { font-variant-numeric: tabular-nums; color: $color-text; }
    progress { accent-color: $color-accent; width: 100%; height: 0.45rem; margin-top: 0.7rem; }
  }
</style>
