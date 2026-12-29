<script lang="ts">
  import { isTvMode } from '../../../platform/tv';
  import { onDestroy, untrack } from 'svelte';
  import { listSortedQualities } from '../../../utils/adaptive-quality';
  import Hls from 'hls.js';
  import type { SkipMarkKind, TimelineSausage } from '../_skipMarks';
  import { sausagePlayedPct, sausageRangeFill } from '../_skipMarks';
  import { fmtTime, isDashUrl, isHlsUrl } from '../_utils';
  import { buildHlsConfig } from '../core/hls-config';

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

  // ── Gaussian wave-swell hover on timeline ──────────────────────────────────
  const waveClipId = $props.id();
  let waveAmp = $state(0);
  let waveCenter = $state(0.5);
  let waveRaf = 0;
  let waveLastTs = 0;

  function motionAllowed(): boolean {
    return typeof document !== 'undefined' && !isTvMode() && document.documentElement.dataset.uiMotion !== '0';
  }

  function stepWave(now: number) {
    waveRaf = 0;
    const dt = waveLastTs ? Math.min(50, Math.max(4, now - waveLastTs)) : 16;
    waveLastTs = now;
    const targetAmp = hovering && motionAllowed() ? 1 : 0;
    const targetCenter = Math.max(0, Math.min(1, hoverPct / 100));
    const dAmp = targetAmp - waveAmp;
    const dCenter = targetCenter - waveCenter;
    if (Math.abs(dAmp) < 0.001 && (targetAmp === 0 || Math.abs(dCenter) < 0.001)) {
      waveAmp = targetAmp;
      if (targetAmp > 0) waveCenter = targetCenter;
      waveLastTs = 0;
      return;
    }
    const ampRate = targetAmp > waveAmp ? 14 : 9;
    const centerRate = 22;
    const ampAlpha = 1 - Math.exp((-ampRate * dt) / 1000);
    const centerAlpha = 1 - Math.exp((-centerRate * dt) / 1000);
    waveAmp += dAmp * ampAlpha;
    if (targetAmp > 0) waveCenter += dCenter * centerAlpha;
    waveRaf = requestAnimationFrame(stepWave);
  }

  function kickWave() {
    if (!motionAllowed()) {
      waveAmp = 0;
      waveLastTs = 0;
      return;
    }
    if (!waveRaf) {
      waveLastTs = 0;
      waveRaf = requestAnimationFrame(stepWave);
    }
  }

  const wavePath = $derived.by(() => {
    const baseHalf = 3 / 14; // exact 6px centered inside 14px container
    const amp = waveAmp;
    if (amp <= 0.001) {
      const yt = (0.5 - baseHalf).toFixed(4);
      const yb = (0.5 + baseHalf).toFixed(4);
      return `M 0 ${yt} L 1 ${yt} L 1 ${yb} L 0 ${yb} Z`;
    }
    const steps = 40;
    const maxHalf = 0.5;   // 14px peak swell
    const sigma = 0.065;
    const c = waveCenter;
    let top = '';
    let bottom = '';
    for (let i = 0; i <= steps; i += 1) {
      const x = i / steps;
      const dist = (x - c) / sigma;
      const h = baseHalf + (maxHalf - baseHalf) * amp * Math.exp(-(dist * dist));
      const xs = x.toFixed(4);
      const yt = (0.5 - h).toFixed(4);
      const yb = (0.5 + h).toFixed(4);
      top += i === 0 ? `M ${xs} ${yt}` : ` L ${xs} ${yt}`;
      bottom = ` L ${xs} ${yb}${bottom}`;
    }
    return `${top}${bottom} Z`;
  });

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
    targetSec = -1;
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
    if (!previewUrl || duration <= 0 || isDashUrl(previewUrl)) return;
    const current = previewVideoElement?.();
    if (current && !current.seeking && Math.abs(current.currentTime - sec) < 0.3) rememberFrame(current);
    targetSec = sec;
    if (showNearest(sec) < 0.3) {
      previewPendingSec = null;
      return;
    }
    ensurePreviewMedia(previewUrl);
    previewPendingSec = sec;
    if (previewSeeking || previewSeekTimer) return;
    previewSeekTimer = requestAnimationFrame(() => {
      previewSeekTimer = 0;
      flushPendingPreviewSeek();
    });
  }

  // Allocate the preview decoder only on real pointer interaction. Starting a
  // second media pipeline during the main video's first frames can starve it.
  $effect(() => {
    const url = previewUrl;
    tearDownPreview();
    if (!url || isDashUrl(url)) return;
    previewLoadedUrl = url;
    if (untrack(() => hovering && duration > 0)) {
      untrack(() => requestPreviewAt(hoverSec));
    }
  });

  onDestroy(() => {
    if (waveRaf) cancelAnimationFrame(waveRaf);
    waveRaf = 0;
    waveLastTs = 0;
    tearDownPreview();
  });

  const watchPart = $derived(skipPrompt === 'ending' ? 'эндинг' : 'опенинг');
  const skipLabel = $derived(
    skipNextEp != null ? `Следующая серия ${skipNextEp}` : 'Пропустить',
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

  function hoverFromEvent(e: PointerEvent) {
    // A touch seek also generates mouse events, leaving a preview over the controls.
    if (e.pointerType === 'touch') {
      hovering = false;
      return;
    }
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const pct = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
    if (!hovering && waveAmp < 0.01) waveCenter = pct / 100;
    hoverPct = pct;
    hovering = true;
    kickWave();
    if (duration > 0) requestPreviewAt((pct / 100) * duration);
  }
</script>

<div class="watch-page__timeline-row">
  {#if skipPrompt && onskipMark && onwatchSkip}
    <div class="watch-page__skip-row" role="group" aria-label="Пропуск фрагмента">
      <button
        type="button"
        class="watch-page__skip-watch ui-press"
        aria-label={`Смотреть ${watchPart}`}
        onclick={(e) => { e.stopPropagation(); onwatchSkip(); }}
      >
        {#if watchCountdownPct > 0}
          <span
            class="watch-page__skip-watch-fill"
            style:transform={`scaleX(${watchCountdownPct / 100})`}
            aria-hidden="true"
          ></span>
        {/if}
        <span class="watch-page__skip-watch-label">Смотреть<span class="watch-page__skip-detail">{` ${watchPart}`}</span></span>
      </button>
      <button
        type="button"
        class="watch-page__skip-go ui-press"
        aria-label={skipLabel}
        onclick={(e) => { e.stopPropagation(); onskipMark(); }}
      >
        {#if skipCountdownPct > 0}
          <span
            class="watch-page__skip-go-fill"
            style:transform={`scaleX(${skipCountdownPct / 100})`}
            aria-hidden="true"
          ></span>
        {/if}
        <span class="watch-page__skip-go-label">
          {#if skipNextEp != null}
            <span class="watch-page__skip-detail">Следующая</span>{` серия ${skipNextEp}`}
          {:else}
            {skipLabel}
          {/if}
        </span>
      </button>
    </div>
  {/if}

  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="watch-page__progress-wrap"
    onclick={onseek}
    onpointermove={hoverFromEvent}
    onpointerenter={hoverFromEvent}
    onpointerleave={() => { hovering = false; kickWave(); }}
    onpointercancel={() => { hovering = false; kickWave(); }}
    role="slider"
    aria-label="Позиция воспроизведения"
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(progressPct)}
    aria-valuetext={currentTime}
    tabindex="0"
  >
    <svg class="watch-page__wave-defs" width="0" height="0" aria-hidden="true">
      <defs>
        <clipPath id={waveClipId} clipPathUnits="objectBoundingBox">
          <path d={wavePath} />
        </clipPath>
      </defs>
    </svg>
    <div
      class="watch-page__sausages"
      style:clip-path={`url(#${waveClipId})`}
    >
      {#each track as s (s.id)}
        {@const played = sausagePlayedPct(s, progressPct)}
        <div
          class="watch-page__sausage"
          class:watch-page__sausage--opening={s.kind === 'opening'}
          class:watch-page__sausage--ending={s.kind === 'ending'}
          style={`flex-grow:${Math.max(s.widthPct, 0.35)}`}
        >
          {#each bufferBands as br}
            {@const slice = sausageRangeFill(s, br.startPct, br.endPct)}
            {#if slice}
              <div
                class="watch-page__sausage-buf"
                class:watch-page__sausage-buf--skip={s.kind !== 'content'}
                style:transform={`translateX(${slice.leftPct}%) scaleX(${slice.widthPct / 100})`}
              ></div>
            {/if}
          {/each}
          <div
            class="watch-page__sausage-play"
            class:watch-page__sausage-play--skip={s.kind !== 'content'}
            style:transform={`scaleX(${played / 100})`}
          ></div>
        </div>
      {/each}
    </div>
    {#if duration > 0}
      <div
        style:display={hovering ? undefined : 'none'}
        class="watch-page__seek-preview"
        class:watch-page__seek-preview--with-frame={previewHasFrame}
        style={`left:clamp(var(--preview-edge), ${hoverPct}%, 100% - var(--preview-edge))`}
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
      <span
        class="watch-page__playhead-track"
        aria-hidden="true"
        style:transform={`translateX(${Math.max(0, Math.min(100, progressPct))}%)`}
      ><span class="watch-page__playhead"></span></span>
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
