<script lang="ts">
  import { isTvMode } from '../../../platform/tv';
  import { onDestroy, untrack } from 'svelte';
  import { listSortedQualities } from '../../../utils/adaptive-quality';
  import Hls from 'hls.js';
  import type { SkipMarkKind, TimelineSausage } from '../_skipMarks';
  import { sausagePlayedPct, sausageRangeFill } from '../_skipMarks';
  import { fmtTime, isDashUrl, isHlsUrl } from '../_utils';
  import { buildHlsConfig } from '../core/hls-media-context';

  const SKIP_ROW_OUT_MS = 540;

  interface Props {
    currentTime: string;
    totalTime: string;
    progressPct: number;
    bufferedPct: number;
    bufferedRanges?: { startPct: number; endPct: number }[];
    duration?: number;
    previewUrl?: string;
    previewQualities?: Record<string, string>;
    previewVideoElement?: () => HTMLVideoElement | undefined;
    sausages?: TimelineSausage[];
    skipPrompt?: SkipMarkKind | null;
    skipNextEp?: number | null;
    skipCountdownPct?: number;
    watchCountdownPct?: number;
    onseek: (e: MouseEvent) => void;
    onskipMark?: () => void;
    onwatchSkip?: () => void;
  }

  let {
    currentTime, progressPct, bufferedPct, bufferedRanges = [], duration = 0,
    previewUrl: playbackUrl = '', previewQualities = {}, previewVideoElement,
    sausages = [],
    skipPrompt = null, skipNextEp = null, skipCountdownPct = 0, watchCountdownPct = 0,
    onseek, onskipMark, onwatchSkip,
  }: Props = $props();

  let hovering = $state(false);
  let hoverPct = $state(0);
  const hoverSec = $derived((hoverPct / 100) * duration);
  const hoverTime = $derived(fmtTime(hoverSec));

  // ── Live timeline frame preview ────────────────────────────────────────────
  let failedVariant = $state('');
  const previewUrl = $derived.by(() => {
    if (isTvMode()) return '';
    // A previous episode's quality map can outlive a transition to a local file.
    if (!playbackUrl || !Object.values(previewQualities).includes(playbackUrl)) return playbackUrl;
    const lowest = listSortedQualities(previewQualities).reverse()
      .find(({ key }) => !isDashUrl(previewQualities[key]));
    const url = lowest && previewQualities[lowest.key];
    return url && url !== failedVariant ? url : playbackUrl;
  });

  let previewCanvas = $state<HTMLCanvasElement | null>(null);
  let previewHasFrame = $state(false);
  let previewVideo: HTMLVideoElement | null = null;
  let previewHls: Hls | null = null;
  let previewLoadedUrl = '';
  let previewSeekTimer = 0;
  let hlsStarted = false;
  let targetSec = -1;
  let lastSample = -1;
  // Bound decoded thumbnails to about 8 MiB, independent of episode length.
  const frames = new Map<number, HTMLCanvasElement>();

  function rememberFrame(video: HTMLVideoElement) {
    if (video.readyState < 2 || video.seeking || !video.videoWidth) return;
    const frame = document.createElement('canvas');
    frame.width = 224;
    frame.height = 126;
    const ctx = frame.getContext('2d');
    if (!ctx) return;
    try { ctx.drawImage(video, 0, 0, frame.width, frame.height); } catch { return; }
    const sec = video.currentTime;
    frames.set(sec, frame);
    if (frames.size > 72) frames.delete(frames.keys().next().value!);
  }

  function showNearest(sec: number) {
    let distance = Infinity;
    let nearest: HTMLCanvasElement | undefined;
    for (const [time, frame] of frames) {
      const delta = Math.abs(time - sec);
      if (delta < distance) { distance = delta; nearest = frame; }
    }
    const c = previewCanvas;
    previewHasFrame = !!nearest && !!c && distance <= 2;
    if (previewHasFrame && c && nearest) c.getContext('2d')?.drawImage(nearest, 0, 0, c.width, c.height);
    return distance;
  }
  let previewPendingSec: number | null = null;
  let previewSeeking = false;

  function tearDownPreview() {
    cancelAnimationFrame(previewSeekTimer);
    previewSeekTimer = 0;
    frames.clear();
    hlsStarted = false;
    lastSample = targetSec = -1;
    previewSeeking = false;
    previewPendingSec = null;
    previewHasFrame = false;
    previewLoadedUrl = '';
    if (previewHls) {
      try { previewHls.destroy(); } catch { /* ignore */ }
      previewHls = null;
    }
    if (previewVideo) {
      try {
        previewVideo.pause();
        previewVideo.removeAttribute('src');
        previewVideo.load();
      } catch { /* ignore */ }
      previewVideo = null;
    }
  }

  function paintPreviewFrame() {
    if (!previewVideo) return;
    rememberFrame(previewVideo);
    if (hovering) showNearest(targetSec);
  }

  function flushPendingPreviewSeek() {
    const v = previewVideo;
    if (!v || previewPendingSec == null) return;
    const target = previewPendingSec;
    if (previewHls && !hlsStarted && previewHls.levels.length) {
      hlsStarted = true;
      previewHls.startLoad(target);
    }
    if (v.readyState < 1) return;
    previewPendingSec = null;
    previewSeeking = true;
    try {
      const clamped = Number.isFinite(v.duration) && v.duration > 0
        ? Math.max(0, Math.min(v.duration - 0.1, target))
        : Math.max(0, target);
      if (Math.abs(v.currentTime - clamped) < 0.25) {
        previewSeeking = false;
        paintPreviewFrame();
        return;
      }
      v.currentTime = clamped;
    } catch {
      previewSeeking = false;
    }
  }

  function ensurePreviewMedia(url: string) {
    if (!url || isDashUrl(url)) return;
    if (previewLoadedUrl === url && previewVideo) return;
    if (previewLoadedUrl !== url) tearDownPreview();
    previewLoadedUrl = url;

    const v = document.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.crossOrigin = 'anonymous';
    v.addEventListener('loadeddata', () => {
      if (v === previewVideo && !v.seeking) paintPreviewFrame();
    });
    v.addEventListener('seeked', () => {
      if (v !== previewVideo) return;
      previewSeeking = false;
      paintPreviewFrame();
      if (previewPendingSec != null) flushPendingPreviewSeek();
    });
    v.addEventListener('loadedmetadata', () => {
      if (v !== previewVideo) return;
      if (previewPendingSec != null) flushPendingPreviewSeek();
    });
    previewVideo = v;
    const fallback = () => {
      if (v !== previewVideo || url === playbackUrl || url !== previewUrl) return;
      failedVariant = url;
    };
    v.addEventListener('error', fallback, { once: true });

    if (isHlsUrl(url) && Hls.isSupported()) {
      const baseCfg = buildHlsConfig();
      const hls = new Hls({
        ...baseCfg,
        autoStartLoad: false,
        startLevel: 0,
        capLevelToPlayerSize: false,
        maxBufferLength: 6,
        maxMaxBufferLength: 10,
        backBufferLength: 4,
      });
      hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) fallback(); });
      hls.loadSource(url);
      hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (v !== previewVideo) return;
        hls.autoLevelCapping = 0;
        if (previewPendingSec != null) flushPendingPreviewSeek();
      });
      previewHls = hls;
    } else {
      v.src = url;
      v.load();
    }
  }

  function requestPreviewAt(sec: number) {
    if (!previewUrl || duration <= 0) return;
    ensurePreviewMedia(previewUrl);
    targetSec = sec;
    if (showNearest(sec) < 0.3) {
      previewPendingSec = null;
      return;
    }
    previewPendingSec = sec;
    if (previewSeeking || previewSeekTimer) return;
    previewSeekTimer = requestAnimationFrame(() => {
      previewSeekTimer = 0;
      flushPendingPreviewSeek();
    });
  }

  $effect(() => {
    const url = previewUrl;
    tearDownPreview();
    if (!url || isDashUrl(url)) return;
    previewLoadedUrl = url;
    if (untrack(() => hovering && duration > 0)) {
      untrack(() => requestPreviewAt(hoverSec));
      return;
    }
    // Warm metadata, not a second playback stream. Respect metered connections.
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const timer = setTimeout(() => ensurePreviewMedia(url), 350);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!previewUrl) return;
    const time = progressPct * duration / 100;
    if (!duration || Math.abs(lastSample - time) < 3) return;
    const video = untrack(() => previewVideoElement?.());
    if (!video || Math.abs(video.currentTime - time) > 1 || video.readyState < 2) return;
    lastSample = time;
    rememberFrame(video);
  });

  onDestroy(() => {
    tearDownPreview();
  });

  let skipRowOn = $state(false);
  let skipRowIn = $state(false);
  let skipRowKind = $state<SkipMarkKind | null>(null);
  let skipRowNextEp = $state<number | null>(null);
  const wantSkipRow = $derived(!!skipPrompt);

  $effect(() => {
    if (skipPrompt) {
      skipRowKind = skipPrompt;
      skipRowNextEp = skipNextEp;
    }
  });

  $effect(() => {
    if (isTvMode()) {
      skipRowOn = skipRowIn = wantSkipRow;
      return;
    }
    if (wantSkipRow) {
      skipRowOn = true;
      skipRowIn = false;
      const id = requestAnimationFrame(() => {
        skipRowIn = true;
      });
      return () => cancelAnimationFrame(id);
    }
    skipRowIn = false;
    // Мгновенно убираем, если промпт сняли (превью следующей серии) — без «хвоста» анимации позади
    if (!skipPrompt) {
      skipRowOn = false;
      return;
    }
    if (!skipRowOn) return;
    const t = window.setTimeout(() => { skipRowOn = false; }, SKIP_ROW_OUT_MS);
    return () => window.clearTimeout(t);
  });

  const watchLabel = $derived(skipRowKind === 'ending' ? 'Смотреть эндинг' : 'Смотреть опенинг');
  const skipLabel = $derived(
    skipRowNextEp != null ? `Следующая серия ${skipRowNextEp}` : 'Пропустить',
  );
  const track = $derived(
    sausages.length > 0
      ? sausages
      : [{ id: 'all', startPct: 0, widthPct: 100, kind: 'content' as const }],
  );
  const bufferBands = $derived(
    bufferedRanges.length > 0
      ? bufferedRanges
      : bufferedPct > 0.2
        ? [{ startPct: 0, endPct: bufferedPct }]
        : [],
  );

  function hoverFromEvent(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const pct = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
    hoverPct = pct;
    hovering = true;
    if (duration > 0) requestPreviewAt((pct / 100) * duration);
  }
</script>

<div class="watch-page__timeline-row">
  {#if skipRowOn && onskipMark && onwatchSkip}
    <div
      class="watch-page__skip-row"
      class:watch-page__skip-row--in={skipRowIn}
      class:watch-page__skip-row--out={!skipRowIn}
    >
      <button
        type="button"
        class="watch-page__skip-watch"
        aria-label={watchLabel}
        onclick={(e) => { e.stopPropagation(); onwatchSkip(); }}
      >
        {#if watchCountdownPct > 0}
          <span
            class="watch-page__skip-watch-fill"
            style={`width:${watchCountdownPct}%`}
            aria-hidden="true"
          ></span>
        {/if}
        <span class="watch-page__skip-watch-label">{watchLabel}</span>
      </button>
      <button
        type="button"
        class="watch-page__skip-go"
        aria-label={skipLabel}
        onclick={(e) => { e.stopPropagation(); onskipMark(); }}
      >
        {#if skipCountdownPct > 0}
          <span
            class="watch-page__skip-go-fill"
            style={`width:${skipCountdownPct}%`}
            aria-hidden="true"
          ></span>
        {/if}
        <span class="watch-page__skip-go-label">{skipLabel}</span>
      </button>
    </div>
  {/if}

  {#if duration > 0}
    <div
      style:display={hovering ? undefined : 'none'}
      class="watch-page__seek-preview"
      class:watch-page__seek-preview--with-frame={previewHasFrame}
      style={`left:clamp(94px, ${hoverPct}%, calc(100% - 94px))`}
      aria-hidden="true"
    >
      {#if previewUrl}
        <canvas
          bind:this={previewCanvas}
          class="watch-page__seek-preview-canvas"
          width="320"
          height="180"
        ></canvas>
      {/if}
      <span class="watch-page__seek-preview-time">{hoverTime}</span>
    </div>
  {/if}

  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="watch-page__progress-wrap"
    onclick={onseek}
    onmousemove={hoverFromEvent}
    onmouseenter={hoverFromEvent}
    onmouseleave={() => { hovering = false; }}
    role="slider"
    aria-label="Позиция воспроизведения"
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(progressPct)}
    aria-valuetext={currentTime}
    tabindex="0"
  >
    <div class="watch-page__sausages">
      {#each track as s (s.id)}
        {@const played = sausagePlayedPct(s, progressPct)}
        <div
          class="watch-page__sausage"
          class:watch-page__sausage--opening={s.kind === 'opening'}
          class:watch-page__sausage--ending={s.kind === 'ending'}
          style={`flex-grow:${Math.max(s.widthPct, 0.35)}`}
        >
          {#each bufferBands as br (`${s.id}-${br.startPct}-${br.endPct}`)}
            {@const slice = sausageRangeFill(s, br.startPct, br.endPct)}
            {#if slice}
              <div
                class="watch-page__sausage-buf"
                class:watch-page__sausage-buf--skip={s.kind !== 'content'}
                style={`left:${slice.leftPct}%;width:${slice.widthPct}%`}
              ></div>
            {/if}
          {/each}
          {#if played > 0.2}
            <div
              class="watch-page__sausage-play"
              class:watch-page__sausage-play--skip={s.kind !== 'content'}
              style={`width:${played}%`}
            ></div>
          {/if}
        </div>
      {/each}
    </div>
    {#if duration > 0}
      <span class="watch-page__playhead" aria-hidden="true" style:left={`${Math.max(0, Math.min(100, progressPct))}%`}></span>
    {/if}
    {#if hovering && duration > 0}
      <div
        class="watch-page__seek-line"
        style={`left:${hoverPct}%`}
        aria-hidden="true"
      ></div>
    {/if}
  </div>
</div>
