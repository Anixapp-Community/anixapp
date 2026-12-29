<script lang="ts">
  import { onMount } from 'svelte';
  import { downloadsAvailable, listDownloads, onDownloadEvent, probeNativeQualities, queueNativeItem } from '../native/anix-downloads';
  import { canDownloadTitles } from '../platform/downloads';
  import { availableDownloadHeights } from '../utils/download-quality';
  import { portal } from '../actions/portal';
  import { showToast } from '../stores/toast';
  import { navigate } from '../stores/navigation';
  import { downloads } from '../stores/downloads';
  import { episodeDisplayNumber } from '../utils/episode-display';
  import {
    buildDownloadFolder,
    buildEpisodeFilename,
    buildQueueItem,
    resolveDownloadWithSiblingFallback,
    preferredDownloadQuality,
    QUALITY_KEY,
    queueDesktopItems,
    type DownloadEpisode as Ep,
    type ResolvedSource,
    type QueueDownloadItem,
  } from '../utils/download-queue-client';
  import UiButton from './uikit-v3/UiButton.svelte';
  import { iconX, iconCheck, iconDownload } from './uikit-v3/icons';

  interface Props {
    initialPosition?: number;
    releaseId: number;
    releaseTitle: string;
    dubberId: number;
    dubberName: string;
    sourceId: number;
    sourceName: string;
    episodes: Ep[];
    onClose: () => void;
    onQueued?: () => void;
  }
  const { releaseId, releaseTitle, dubberId, dubberName, sourceId, sourceName, episodes, initialPosition, onClose, onQueued }: Props = $props();
  const context = $derived({ releaseId, releaseTitle, dubberId, dubberName, sourceId, sourceName });
  const QUALITY_HINTS: Record<number, string> = { 720: 'Рекомендуется', 480: 'Экономия', 360: 'Минимум места' };

  let onDisk = $state<Record<number, boolean>>({});
  let selected = $state<Record<number, boolean>>({});
  let lastClicked = $state<number | null>(null);
  /** Качества, которые реально отдаёт источник (по убыванию); пусто — только «лучшее доступное». */
  let qualities = $state<number[]>([]);
  let qualityLoading = $state(true);
  let quality = $state<number | null>(null);
  let busy = $state('');
  let checking = $state(true);
  let rangeStart = $state(0);
  let rangeEnd = $state(0);
  let queuedNative = $state<Record<number, boolean>>({});
  const lifetime = new AbortController();
  const nativeQueue = downloadsAvailable();
  const canQueue = canDownloadTitles();
  const closeIcon = iconX(16);
  const checkIcon = iconCheck(12);
  const folderHint = $derived(buildDownloadFolder(releaseTitle, dubberName, sourceName));

  /** Серии этой озвучки, уже стоящие в очереди / качающиеся. */
  const inQueue = $derived.by(() => {
    if (nativeQueue) return queuedNative;
    const map: Record<number, boolean> = {};
    for (const d of $downloads) {
      if (d.releaseId !== releaseId || d.dubberId !== dubberId || d.sourceId !== sourceId || d.episodePosition == null) continue;
      if (d.status === 'queued' || d.status === 'starting' || d.status === 'downloading' || d.status === 'paused') {
        map[d.episodePosition] = true;
      }
    }
    return map;
  });
  const missing = $derived(episodes.filter((e) => !onDisk[e.position] && !inQueue[e.position]));
  const selectedList = $derived(episodes.filter((e) => selected[e.position]));
  const selectedHaveFile = $derived(selectedList.filter((e) => onDisk[e.position]).length);

  function seriesWord(n: number): string {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'серия';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'серии';
    return 'серий';
  }

  function epLabel(ep: Ep): string {
    const n = episodeDisplayNumber(ep, episodes);
    return n != null ? String(n) : (ep.name || String(ep.position));
  }

  // Cache only within this dialog. Expired URLs are re-resolved when retrying later.
  const pending = new Map<number, Promise<ResolvedSource | null>>();
  function resolveEpisode(episode: Ep) {
    const cached = pending.get(episode.position);
    if (cached) return cached;
    const task = resolveDownloadWithSiblingFallback({ ...context, episode, position: episode.position, signal: lifetime.signal }).catch(() => null);
    pending.set(episode.position, task);
    void task.then(value => { if (!value) pending.delete(episode.position); });
    return task;
  }

  const sample = $derived(selectedList.at(-1));
  $effect(() => {
    const ep = sample;
    if (!canQueue || !ep) { qualityLoading = false; return; }
    let active = true;
    qualityLoading = true;
    const deadline = setTimeout(() => {
      active = false;
      qualityLoading = false;
      qualities = [];
      quality = null;
    }, 15_000);
    // Avoid a request for every tap while the user is building a range.
    const timer = setTimeout(async () => {
      const resolved = await resolveEpisode(ep);
      if (!active) return;
      const probe = nativeQueue ? probeNativeQualities : window.electron?.probeDownloadQualities;
      const heights = resolved ? await availableDownloadHeights(resolved.source, probe) : [];
      if (!active) return;
      clearTimeout(deadline);
      qualities = heights;
      const saved = Number(preferredDownloadQuality());
      quality = heights.includes(saved) ? saved : null;
      qualityLoading = false;
    }, 150);
    return () => { active = false; clearTimeout(timer); clearTimeout(deadline); };
  });

  function setQuality(q: number | null) {
    quality = q;
    try { localStorage.setItem(QUALITY_KEY, q === null ? 'auto' : String(q)); } catch { /* ignore */ }
  }

  async function refreshOnDisk() {
    if (nativeQueue) {
      const files = (await listDownloads().catch(() => [])).filter(d => d.meta?.releaseId === releaseId
        && d.meta?.dubberId === dubberId && d.meta?.sourceId === sourceId);
      onDisk = Object.fromEntries(files.filter(d => d.state === 'completed').map(d => [d.meta!.episodePosition, true]));
      queuedNative = Object.fromEntries(files.filter(d => ['queued', 'downloading', 'stopped', 'restarting'].includes(d.state))
        .map(d => [d.meta!.episodePosition, true]));
      return;
    }
    if (!window.electron?.checkDownloadFiles || episodes.length === 0) {
      onDisk = {};
      return;
    }
    try {
      const items = episodes.map((ep) => ({
        folder: folderHint,
        filename: buildEpisodeFilename(releaseTitle, dubberName, ep.position, sourceName),
      }));
      const results = await window.electron.checkDownloadFiles({ items });
      const next: Record<number, boolean> = {};
      results.forEach((r, i) => { if (r.exists) next[episodes[i].position] = true; });
      onDisk = next;
    } catch {
      onDisk = {};
    }
  }

  function selectOnly(list: Ep[]) {
    const next: Record<number, boolean> = {};
    for (const e of list) next[e.position] = true;
    selected = next;
    lastClicked = null;
  }

  /** Клик — переключить серию, Shift+клик — диапазон от прошлой. */
  function toggleEpisode(ep: Ep, e: MouseEvent) {
    if (busy) return;
    if (e.shiftKey && lastClicked != null) {
      const from = episodes.findIndex((x) => x.position === lastClicked);
      const to = episodes.findIndex((x) => x.position === ep.position);
      if (from >= 0 && to >= 0) {
        const value = !selected[ep.position];
        const next = { ...selected };
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next[episodes[i].position] = value;
        selected = next;
        lastClicked = ep.position;
        return;
      }
    }
    selected = { ...selected, [ep.position]: !selected[ep.position] };
    lastClicked = ep.position;
  }

  async function confirm() {
    if (!selectedList.length || busy || checking || qualityLoading || !canQueue) return;
    const list = selectedList;
    const key = quality == null ? 'auto' : String(quality);
    const items: QueueDownloadItem[] = [];
    let added = 0;
    let skipped = 0;
    try {
      for (const [index, ep] of list.entries()) {
        if (lifetime.signal.aborted) return;
        busy = `Подготовка ${index + 1} из ${list.length}…`;
        if (inQueue[ep.position]) { skipped++; continue; }
        try {
          const resolved = await resolveEpisode(ep);
          if (lifetime.signal.aborted) return;
          const item = resolved && buildQueueItem(context, ep.position, resolved, key);
          if (!item) continue;
          if (nativeQueue) {
            const result = await queueNativeItem(item, ep.name, episodes.length);
            if (result.skipped) skipped++;
            else added++;
          } else items.push(item);
        } catch { /* Other episodes can still be downloaded. Never surface provider URLs. */ }
      }
      if (lifetime.signal.aborted) return;
      if (items.length) added = await queueDesktopItems(items);
      if (lifetime.signal.aborted) return;
      const failed = list.length - added - skipped;
      if (!added && failed) {
        showToast('Не удалось получить прямую ссылку. Попробуйте другую озвучку или источник.', 'err');
        return;
      }
      const summary = [`Добавлено: ${added}`];
      if (skipped) summary.push(`Уже в загрузках: ${skipped}`);
      if (failed) summary.push(`Не удалось: ${failed}`);
      showToast(summary.join(' · '));
      onClose();
      onQueued?.();
      navigate('/downloads');
    } catch {
      showToast('Не удалось поставить в очередь. Проверьте свободное место и повторите.', 'err');
    } finally { busy = ''; }
  }

  function close() {
    lifetime.abort();
    onClose();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    // Escape закрывает только это окно, а не «Смотреть» под ним.
    e.stopImmediatePropagation();
    close();
  }

  onMount(() => {
    if (!canQueue) return;
    rangeEnd = Math.max(0, episodes.length - 1);
    window.addEventListener('keydown', onKeydown, true);
    const onProgress = (e: Event) => {
      if ((e as CustomEvent).detail?.status === 'done') void refreshOnDisk();
    };
    let unsubscribe: (() => void) | undefined;
    if (nativeQueue) {
      void onDownloadEvent(() => void refreshOnDisk()).then(stop => { if (lifetime.signal.aborted) stop(); else unsubscribe = stop; });
    } else window.addEventListener('episode-download:progress', onProgress);
    void refreshOnDisk().then(() => {
      if (lifetime.signal.aborted) return;
      selectOnly(initialPosition == null ? missing : episodes.filter(ep => ep.position === initialPosition));
      checking = false;
    });
    return () => {
      lifetime.abort();
      unsubscribe?.();
      window.removeEventListener('episode-download:progress', onProgress);
      window.removeEventListener('keydown', onKeydown, true);
    };
  });
</script>

{#if canQueue}
<div class="dl-modal" role="presentation" use:portal>
  <button type="button" class="dl-modal__backdrop" aria-label="Закрыть" onclick={() => { if (!busy) onClose(); }}></button>
  <div class="dl-modal__panel" role="dialog" aria-modal="true" aria-label="Скачать серии">
    <header class="dl-modal__head">
      <div class="dl-modal__head-text">
        <h2 class="dl-modal__title">Скачать серии</h2>
        <p class="dl-modal__subtitle">{dubberName} · {sourceName}</p>
      </div>
      <button type="button" class="dl-modal__close" aria-label="Закрыть" onclick={onClose} disabled={!!busy}>{@html closeIcon}</button>
    </header>

    <div class="dl-modal__body">
      <section class="dl-modal__section">
        <div class="dl-modal__section-head">
          <h3 class="dl-modal__label">Серии</h3>
          <div class="dl-modal__pills">
            <button type="button" class="dl-modal__pill" disabled={!!busy} onclick={() => selectOnly(episodes)}>Все ({episodes.length})</button>
            {#if missing.length > 0 && missing.length < episodes.length}
              <button type="button" class="dl-modal__pill" disabled={!!busy} onclick={() => selectOnly(missing)}>Докачать остальные ({missing.length})</button>
            {/if}
            <button type="button" class="dl-modal__pill" disabled={!!busy || selectedList.length === 0} onclick={() => selectOnly([])}>Снять выбор</button>
          </div>
        </div>
        {#if checking}
          <p class="dl-modal__note">Проверяем загрузки…</p>
        {:else if episodes.length === 0}
          <p class="dl-modal__note">В этом источнике нет доступных серий.</p>
        {:else}
          {#if episodes.length > 2}
            <div class="dl-modal__range">
              <label>С <select bind:value={rangeStart} disabled={!!busy}>
                {#each episodes as ep, index (ep.position)}<option value={index}>{epLabel(ep)}</option>{/each}
              </select></label>
              <label>по <select bind:value={rangeEnd} disabled={!!busy}>
                {#each episodes as ep, index (ep.position)}<option value={index}>{epLabel(ep)}</option>{/each}
              </select></label>
              <button type="button" class="dl-modal__pill" disabled={!!busy} onclick={() => selectOnly(episodes.slice(Math.min(rangeStart, rangeEnd), Math.max(rangeStart, rangeEnd) + 1))}>Выбрать диапазон</button>
            </div>
          {/if}
          <div class="dl-modal__eps">
            {#each episodes as ep (ep.position)}
              {@const on = !!selected[ep.position]}
              <button
                type="button"
                class="dl-modal__ep"
                class:dl-modal__ep--on={on}
                class:dl-modal__ep--disk={onDisk[ep.position]}
                aria-pressed={on}
                disabled={!!busy}
                onclick={(e) => toggleEpisode(ep, e)}
              >
                <span class="dl-modal__ep-num">{epLabel(ep)}</span>
                {#if onDisk[ep.position]}
                  <span class="dl-modal__ep-mark dl-modal__ep-mark--disk" aria-label="Скачана">{@html checkIcon}</span>
                {:else if inQueue[ep.position]}
                  <span class="dl-modal__ep-mark dl-modal__ep-mark--queue" aria-label="В загрузках"></span>
                {/if}
              </button>
            {/each}
          </div>
          <p class="dl-modal__hint">{nativeQueue ? '' : 'Shift + клик — диапазон. '}Галочкой отмечены скачанные серии, точкой — серии в очереди.</p>
        {/if}
      </section>

      <section class="dl-modal__section">
        <h3 class="dl-modal__label">Качество</h3>
        {#if !sample}
          <p class="dl-modal__note">Выберите хотя бы одну серию.</p>
        {:else if qualityLoading}
          <p class="dl-modal__note">Проверяем качество видео…</p>
        {:else}
          <div class="dl-modal__quality" role="radiogroup" aria-label="Качество">
            <button type="button" role="radio" aria-checked={quality === null} class="dl-modal__qopt"
              class:dl-modal__qopt--on={quality === null} disabled={!!busy} onclick={() => setQuality(null)}>
              <span>Лучшее</span><small>Для каждой серии</small>
            </button>
            {#each qualities as q (q)}
              <button
                type="button"
                role="radio"
                aria-checked={quality === q}
                class="dl-modal__qopt"
                class:dl-modal__qopt--on={quality === q}
                disabled={!!busy}
                onclick={() => setQuality(q)}
              >
                <span>{q}p</span><small>{q === 2160 ? '4K' : QUALITY_HINTS[q] ?? ''}</small>
              </button>
            {/each}
          </div>
          {#if qualities.length === 0}
            <p class="dl-modal__hint">Источник не указал разрешение. Сохраним доступное видео без перекодирования.</p>
          {:else if selectedList.length > 1}
            <p class="dl-modal__hint">Показаны варианты для серии {epLabel(sample)}. Если выбранного качества нет, подберём ближайшее ниже или минимальное доступное.</p>
          {/if}
        {/if}
      </section>
    </div>

    <footer class="dl-modal__foot">
      <div class="dl-modal__summary" role="status">
        {#if busy}
          {busy}
        {:else if selectedList.length > 0}
          Скачается: {selectedList.length} {seriesWord(selectedList.length)}{#if quality != null}&nbsp;· {quality}p{/if}{#if selectedHaveFile > 0}<span class="dl-modal__summary-warn">&nbsp;· {selectedHaveFile} уже на диске — {nativeQueue ? 'повторы пропускаются' : 'будет новая копия'}</span>{/if}
          <span class="dl-modal__summary-folder">{nativeQueue ? 'Хранилище приложения' : folderHint}</span>
        {:else if !checking && episodes.length > 0 && missing.length === 0}
          Все серии уже скачаны или в загрузках
        {:else}
          Выберите серии
        {/if}
      </div>
      <UiButton label={busy ? 'Прервать' : 'Отмена'} variant="ghost" onclick={close} />
      <UiButton
        label={busy ? 'Подготовка…' : 'Скачать'}
        variant="primary"
        disabled={!canQueue || !!busy || qualityLoading || selectedList.length === 0}
        onclick={() => void confirm()}
      >
        {#snippet icon()}{@html iconDownload(16)}{/snippet}
      </UiButton>
    </footer>
  </div>
</div>
{/if}

<style lang="scss">
  @use '../styles/variables' as *;

  .dl-modal {
    --dl-card: color-mix(in srgb, var(--ui-text) 6%, transparent);
    --dl-card-hover: color-mix(in srgb, var(--ui-text) 10%, transparent);

    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  }

  .dl-modal__backdrop {
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0;
    background: var(--ui-overlay);
    backdrop-filter: var(--ui-backdrop);
    cursor: pointer;
  }

  .dl-modal__panel {
    position: relative;
    width: min(44rem, 100%);
    max-height: min(90vh, 46rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--ui-panel-bg);
    border: none;
    border-radius: var(--ui-radius-xl);
    box-shadow: var(--ui-panel-shadow);
    animation: dl-modal-in 0.22s cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes dl-modal-in {
    from { opacity: 0; transform: translateY(0.75rem) scale(0.98); }
    to { opacity: 1; transform: none; }
  }

  .dl-modal__head {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.25rem 1.5rem 0.5rem;
  }

  .dl-modal__head-text {
    flex: 1;
    min-width: 0;
  }

  .dl-modal__title {
    margin: 0;
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1.2;
    color: var(--ui-text);
  }

  .dl-modal__subtitle {
    margin: 0.3rem 0 0;
    color: var(--ui-fg-muted);
    font-size: 0.9rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-modal__close {
    width: 2.25rem;
    height: 2.25rem;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: var(--dl-card);
    color: var(--ui-fg-muted);
    cursor: pointer;
    transition: background-color $transition, color $transition;

    &:hover:not(:disabled) {
      background: var(--dl-card-hover);
      color: var(--ui-text);
    }

    &:active:not(:disabled) {
      transform: scale(0.96);
    }
  }

  .dl-modal__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0.25rem 1.5rem 1.1rem;
    scrollbar-width: thin;
  }

  .dl-modal__section {
    margin-top: 1.2rem;

    &:first-child {
      margin-top: 0.4rem;
    }
  }

  .dl-modal__section-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6rem 1rem;
    margin-bottom: 0.7rem;

    .dl-modal__label {
      margin: 0;
    }
  }

  .dl-modal__label {
    margin: 0 0 0.7rem;
    color: var(--ui-text);
    font-size: 1rem;
    font-weight: 800;
  }

  .dl-modal__note {
    margin: 0.25rem 0;
    color: var(--ui-fg-muted);
    font-size: 0.9rem;
  }

  .dl-modal__hint {
    margin: 0.55rem 0 0;
    color: var(--ui-fg-muted);
    font-size: 0.78rem;
  }

  .dl-modal__pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .dl-modal__pill {
    display: inline-flex;
    align-items: center;
    min-height: 2rem;
    padding: 0 0.85rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: var(--dl-card);
    color: color-mix(in srgb, var(--ui-text) 80%, transparent);
    font: inherit;
    font-size: 0.82rem;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color $transition, color $transition;

    &:hover:not(:disabled) {
      background: var(--dl-card-hover);
      color: var(--ui-text);
    }

    &:active:not(:disabled) {
      transform: scale(0.97);
    }

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .dl-modal__range {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    margin: 0 0 0.8rem;
    color: var(--ui-fg-muted);
    font-size: 0.85rem;

    select {
      max-width: 6rem;
      min-width: 3.75rem;
      padding: 0.4rem 0.6rem;
      border: none;
      border-radius: var(--ui-radius-md);
      color: var(--ui-text);
      background: var(--dl-card);
      font: inherit;
      font-variant-numeric: tabular-nums;
    }
  }

  .dl-modal__eps {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(4rem, 1fr));
    gap: 0.5rem;
  }

  .dl-modal__ep {
    position: relative;
    height: 3.4rem;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: var(--dl-card);
    color: var(--ui-fg-muted);
    font: inherit;
    font-size: 1.15rem;
    font-weight: 800;
    cursor: pointer;
    user-select: none;
    transition: background-color $transition, color $transition;

    &:hover:not(:disabled) {
      background: var(--dl-card-hover);
      color: var(--ui-text);
    }

    &:active:not(:disabled) {
      transform: scale(0.96);
    }

    &--on {
      background: var(--ui-tint);
      color: var(--ui-accent);

      &:hover:not(:disabled) {
        background: color-mix(in srgb, var(--ui-accent) 24%, transparent);
      }
    }

    &--disk:not(.dl-modal__ep--on) {
      color: $color-success;
    }

    &:disabled {
      cursor: default;
    }
  }

  .dl-modal__ep-num {
    max-width: 100%;
    padding: 0 0.3rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-modal__ep-mark {
    position: absolute;
    top: 0.3rem;
    right: 0.3rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1rem;
    height: 1rem;
    border-radius: var(--ui-radius-xs);

    &--disk {
      background: color-mix(in srgb, #{$color-success} 22%, transparent);
      color: $color-success;

      :global(svg) {
        width: 0.65rem;
        height: 0.65rem;
      }
    }

    &--queue {
      width: 0.5rem;
      height: 0.5rem;
      top: 0.45rem;
      right: 0.45rem;
      background: var(--ui-accent);
    }
  }

  .dl-modal__quality {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
    gap: 0.5rem;
  }

  .dl-modal__qopt {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
    padding: 0.65rem 0.4rem;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: var(--dl-card);
    color: var(--ui-text);
    font: inherit;
    font-size: 1rem;
    font-weight: 800;
    cursor: pointer;
    transition: background-color $transition, color $transition;

    small {
      min-height: 0.9rem;
      color: var(--ui-fg-muted);
      font-size: 0.72rem;
      font-weight: 600;
    }

    &:hover:not(:disabled) {
      background: var(--dl-card-hover);
    }

    &:active:not(:disabled) {
      transform: scale(0.97);
    }

    &--on {
      background: var(--ui-tint);
      color: var(--ui-accent);

      small {
        color: color-mix(in srgb, var(--ui-accent) 82%, var(--ui-text));
      }

      &:hover:not(:disabled) {
        background: color-mix(in srgb, var(--ui-accent) 24%, transparent);
      }
    }

    &:disabled {
      cursor: default;
    }
  }

  .dl-modal__foot {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.9rem 1.5rem 1.1rem;
    border-top: 0;
    background: color-mix(in srgb, var(--ui-text) 3%, transparent);
  }

  .dl-modal__summary {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    color: var(--ui-text);
    font-size: 0.9rem;
    font-weight: 600;
  }

  .dl-modal__summary-warn {
    color: var(--ui-fg-muted);
  }

  .dl-modal__summary-folder {
    flex-basis: 100%;
    color: var(--ui-fg-muted);
    font-size: 0.75rem;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @media (max-width: 560px) {
    .dl-modal { padding: 0.6rem; }
    .dl-modal__panel { max-height: calc(100dvh - 1.2rem - env(safe-area-inset-bottom) - env(safe-area-inset-top)); }
    .dl-modal__body, .dl-modal__head, .dl-modal__foot { padding-inline: 1rem; }
    .dl-modal__foot { flex-wrap: wrap; justify-content: flex-end; }
    .dl-modal__summary { flex-basis: 100%; }
    .dl-modal__pill, .dl-modal__range select, .dl-modal__close { min-height: 44px; }
    .dl-modal__close { min-width: 44px; }
    .dl-modal__quality { grid-template-columns: repeat(auto-fit, minmax(min(7rem, 100%), 1fr)); }
  }
  @media (prefers-reduced-motion: reduce) {
    .dl-modal__panel { animation: none; }
    .dl-modal button { transition: none; }
  }
</style>
