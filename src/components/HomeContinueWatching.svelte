<script lang="ts">
  /**
   * «Продолжить просмотр» на главной (как в Anixart 11): последний релиз из истории.
   * Если серия брошена на середине, показывает таймкод и «Смотреть» открывает плеер прямо с него.
   * Иначе «Смотреть» берёт свежий релиз через release/{id}/continue и открывает окно серий,
   * «Скрыть» прячет карточку до следующего просмотра.
   */
  import { onDestroy, onMount, untrack } from 'svelte';
  import UiCard from './uikit-v3/UiCard.svelte';
  import PosterImage from './PosterImage.svelte';
  import { iconPlay, iconX } from './uikit-v3/icons';
  import { isAuthenticated } from '../stores/auth';
  import { isTvMode } from '../platform/tv';
  import { navigate } from '../stores/navigation';
  import { isPlayerWindowOpen, openWatchModal } from '../stores/modals';
  import { mapHistoryRawToReleaseCard } from '../utils/historyCard';
  import { toPosterDisplayUrl } from '../utils/posterUrl';
  import { launchPlayer } from '../utils/watch-nav';
  import { getCurrentRoomId } from '../services/lobby-state';
  import { fetchWatchProgress, isResumable, type WatchProgress } from '../services/watch-progress';
  import { fmtTime } from '../views/Watch/_utils';
  import type { ReleaseCardData } from '../types/release';

  const DISMISS_KEY = 'anix:continueWatchingDismissed';
  const LIVE_REFRESH_MS = 15_000;

  const tvMode = isTvMode();
  let item = $state<ReleaseCardData | null>(null);
  let opening = $state(false);
  /** Брошенная на середине серия этого релиза. */
  let progress = $state<WatchProgress | null>(null);
  /** Подпись серии из истории Anixart и её позиция: таймкод может быть от другой серии. */
  let historyEpisodePosition: number | null = null;

  function dismissKeyOf(card: ReleaseCardData): string {
    return `${card.id}:${card.historyView?.viewedAt ?? ''}`;
  }

  function isDismissed(card: ReleaseCardData): boolean {
    try {
      return localStorage.getItem(DISMISS_KEY) === dismissKeyOf(card);
    } catch {
      return false;
    }
  }

  async function load() {
    const api = window.anixApi?.history?.all;
    if (!api) return;
    try {
      const data = await api(0) as { content?: Record<string, unknown>[] };
      const raw = data?.content?.[0];
      if (!raw) return;
      const card = mapHistoryRawToReleaseCard(raw);
      if (!card.id || isDismissed(card)) {
        item = null;
        return;
      }
      const lastEp = raw.last_view_episode as { position?: unknown } | undefined;
      historyEpisodePosition = typeof lastEp?.position === 'number' ? lastEp.position : null;
      const latest = (await fetchWatchProgress(card.id))?.[0];
      progress = latest && isResumable(latest) ? latest : null;
      item = card;
    } catch {
      // блок необязательный — без истории просто не показываем
    }
  }

  const title = $derived(item?.titleRu || item?.titleEn || 'Без названия');
  const subtitle = $derived.by(() => {
    const p = progress;
    if (!p) return [item?.historyView?.episodeLabel, item?.historyView?.dubberLabel].filter(Boolean).join(' · ');
    const sameEpisode = historyEpisodePosition === p.episode_position;
    return [
      sameEpisode ? item?.historyView?.episodeLabel : `${p.episode_position} серия`,
      p.dubber_name || (sameEpisode ? item?.historyView?.dubberLabel : ''),
    ].filter(Boolean).join(' · ');
  });
  /** Таймкод у полосы прогресса, как в плеере */
  const timecode = $derived(progress ? `${fmtTime(progress.position_sec)} / ${fmtTime(progress.duration_sec)}` : '');
  const poster = $derived(item?.poster ? toPosterDisplayUrl(item.poster, 'cardVertical') : '');

  async function watch() {
    const card = item;
    if (!card?.id || opening) return;
    opening = true;
    try {
      // В комнате выбор серии идёт через окно серий: там голосование и права хоста.
      if (progress?.source_id && !getCurrentRoomId()) {
        await launchPlayer({
          releaseId: card.id,
          sourceId: progress.source_id,
          ep: progress.episode_position,
          title,
          sourceName: progress.source_name ?? '',
          dubberId: progress.dubber_id ?? undefined,
          dubberName: progress.dubber_name ?? undefined,
          resume: true,
        });
        return;
      }
      const res = await window.anixApi?.release?.continueWatching?.(card.id);
      if (res && res.code != null && res.code !== 0 && !res.release) {
        navigate(`/release/${card.id}`);
        return;
      }
      openWatchModal(card.id, title);
    } catch {
      openWatchModal(card.id, title);
    } finally {
      opening = false;
    }
  }

  function dismiss() {
    if (!item) return;
    try {
      localStorage.setItem(DISMISS_KEY, dismissKeyOf(item));
    } catch {
      // ignore
    }
    item = null;
  }

  /**
   * Плеер закрылся: его последний таймкод ещё в пути. Первый раз — чтобы обновить быстро,
   * второй — на случай, если запись дошла позже (первая проверка токена на сервере бывает долгой).
   */
  let reloadTimer: ReturnType<typeof setTimeout> | undefined;
  let reloadRetryTimer: ReturnType<typeof setTimeout> | undefined;
  function reloadAfterPlayer() {
    clearTimeout(reloadTimer);
    clearTimeout(reloadRetryTimer);
    reloadTimer = setTimeout(() => void load(), 800);
    reloadRetryTimer = setTimeout(() => void load(), 3500);
  }

  /** Пока плеер открыт в своём окне, таймкод на карточке идёт вслед за просмотром. */
  $effect(() => {
    const releaseId = item?.id;
    if (!$isPlayerWindowOpen || !releaseId) return;
    const timer = setInterval(() => {
      void fetchWatchProgress(releaseId).then((items) => {
        if (!items || item?.id !== releaseId) return;
        progress = items[0] && isResumable(items[0]) ? items[0] : null;
      });
    }, LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  });

  // При холодном старте главная появляется раньше, чем подтверждён вход, — грузим, как только он есть
  $effect(() => {
    if ($isAuthenticated) untrack(() => void load());
  });

  onMount(() => {
    window.addEventListener('player:windowClosed', reloadAfterPlayer);
  });

  onDestroy(() => {
    clearTimeout(reloadTimer);
    clearTimeout(reloadRetryTimer);
    window.removeEventListener('player:windowClosed', reloadAfterPlayer);
  });
</script>

{#if item}
  {#if tvMode}
    <button
      type="button"
      class="home-continue home-continue--tv"
      disabled={opening}
      aria-label={`Продолжить просмотр: ${title}`}
      onclick={() => void watch()}
    >
      <div class="home-continue__row">
        <div class="home-continue__poster" aria-hidden="true">
          {#if poster}
            <PosterImage src={poster} thumb="pin" alt={title} loading="eager" />
          {:else}
            <span class="poster-image__fallback" aria-hidden="true"></span>
          {/if}
        </div>
        <div class="home-continue__meta">
          <span class="home-continue__kicker">{opening ? 'Открываю…' : 'Продолжить просмотр'}</span>
          <span class="home-continue__title">{title}</span>
          {#if subtitle}
            <span class="home-continue__sub">{subtitle}</span>
          {/if}
          {#if progress}
            <span class="home-continue__track">
              <span class="home-continue__bar" aria-hidden="true">
                <span style:width="{(progress.position_sec / progress.duration_sec) * 100}%"></span>
              </span>
              <span class="home-continue__time">{timecode}</span>
            </span>
          {/if}
        </div>
      </div>
    </button>
  {:else}
    <UiCard label="Продолжить просмотр" class="home-continue">
      <div class="home-continue__row">
        <button
          type="button"
          class="home-continue__poster"
          aria-label={title}
          onclick={() => navigate(`/release/${item!.id}`)}
        >
          {#if poster}
            <PosterImage src={poster} thumb="pin" alt={title} loading="eager" />
          {:else}
            <span class="poster-image__fallback" aria-hidden="true"></span>
          {/if}
        </button>
        <div class="home-continue__meta">
          <span class="home-continue__kicker">Продолжить просмотр</span>
          <button type="button" class="home-continue__title" onclick={() => navigate(`/release/${item!.id}`)}>
            {title}
          </button>
          {#if subtitle}
            <span class="home-continue__sub">{subtitle}</span>
          {/if}
          {#if progress}
            <span class="home-continue__track">
              <span class="home-continue__bar" aria-hidden="true">
                <span style:width="{(progress.position_sec / progress.duration_sec) * 100}%"></span>
              </span>
              <span class="home-continue__time">{timecode}</span>
            </span>
          {/if}
        </div>
        <div class="home-continue__actions">
          <button
            type="button"
            class="ui-btn ui-btn--md ui-btn--primary"
            disabled={opening}
            onclick={() => void watch()}
            aria-label="Смотреть"
          >
            <span class="home-continue__play-icon" aria-hidden="true">{@html iconPlay(20)}</span>
            <span class="ui-btn__label">{opening ? 'Открываю…' : 'Смотреть'}</span>
          </button>
          <button type="button" class="home-continue__dismiss" aria-label="Скрыть" onclick={dismiss}>
            {@html iconX(16)}
          </button>
        </div>
      </div>
    </UiCard>
  {/if}
{/if}

<style lang="scss">
  :global(.home-continue) {
    margin: 0 0 1rem;
  }

  .home-continue--tv {
    display: block;
    width: 100%;
    padding: 0.85rem 1rem;
    margin: 0 0 1rem;
    border: 0;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-surface-raised, rgba(255, 255, 255, 0.045));
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.16s ease, filter 0.16s ease;
  }

  .home-continue__row {
    display: flex;
    align-items: center;
    gap: 0.9rem;
  }

  .home-continue__poster {
    position: relative;
    overflow: hidden;
    flex: 0 0 auto;
    width: 3.25rem;
    aspect-ratio: 2 / 3;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-hover-bg);
    cursor: pointer;

    :global(img),
    :global(.poster-image__preloader),
    :global(.poster-image__fallback) {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
  }

  .home-continue__meta {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }

  .home-continue__kicker {
    font-size: 0.75rem;
    color: var(--ui-fg-muted);
  }

  .home-continue__title {
    overflow: hidden;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ui-fg-strong);
    font: inherit;
    font-weight: 600;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }

  .home-continue__sub {
    overflow: hidden;
    font-size: 0.82rem;
    color: var(--ui-fg-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .home-continue__track {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: min(100%, 22rem);
    margin-top: 0.3rem;
  }

  .home-continue__time {
    flex: none;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--ui-fg-muted);
  }

  .home-continue__bar {
    overflow: hidden;
    flex: 1 1 auto;
    height: 3px;
    border-radius: var(--ui-radius-md);
    background: var(--ui-hover-bg);

    > span {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--ui-accent, #e65454);
    }
  }

  .home-continue__actions {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 0.35rem;
  }

  .home-continue__play-icon {
    display: none;
  }

  .home-continue__dismiss {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: var(--ui-fg-muted);
    cursor: pointer;

    &:hover {
      background: var(--ui-hover-bg);
      color: var(--ui-fg-strong);
    }
  }

  @media (max-width: 640px) {
    :global(.home-continue) {
      margin: 0 0 0.75rem;
      padding: 0.65rem 0.72rem;
      border-radius: var(--ui-radius-lg);
    }

    .home-continue__row {
      position: relative;
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      column-gap: 0.72rem;
      row-gap: 0.42rem;
      align-items: start;
    }

    .home-continue__poster {
      grid-row: 1 / span 2;
      align-self: center;
      width: 4.1rem;
      border-radius: var(--ui-radius-sm);
    }

    .home-continue__meta {
      grid-column: 2;
      padding-right: 1.75rem;
      gap: 0.1rem;
    }

    .home-continue__kicker {
      font-size: 0.69rem;
    }

    .home-continue__title {
      font-size: 0.87rem;
      white-space: normal;
      display: -webkit-box;
      -webkit-line-clamp: 1;
      line-clamp: 1;
      -webkit-box-orient: vertical;
    }

    .home-continue__sub {
      font-size: 0.74rem;
    }

    .home-continue__track {
      width: 100%;
      gap: 0.45rem;
      margin-top: 0.25rem;
    }

    .home-continue__time {
      font-size: 0.69rem;
    }

    .home-continue__actions {
      grid-column: 2;
      justify-content: flex-start;
      gap: 0.35rem;
    }

    .home-continue__actions :global(.ui-btn) {
      height: 29px;
      padding: 0 0.78rem;
      border-radius: var(--ui-radius-sm);
      font-size: 0.78rem;
      gap: 0.28rem;
    }

    .home-continue__play-icon {
      display: inline-flex;
      align-items: center;

      :global(svg) {
        width: 14px;
        height: 14px;
      }
    }

    .home-continue__dismiss {
      position: absolute;
      top: -0.15rem;
      right: -0.2rem;
      width: 26px;
      height: 26px;
    }
  }
</style>
