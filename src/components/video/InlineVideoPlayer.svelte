<script lang="ts">
  import { onDestroy } from 'svelte';
  import { videoEmbedUrl, type ReleaseVideoItem } from '../../views/Release/_videoUtils';
  import { isHlsUrl, toResolvedMediaUrl } from '../../views/Watch/_utils';

  interface Props {
    video: ReleaseVideoItem;
    poster?: string;
  }

  let { video, poster = '' }: Props = $props();

  const QUALITY_ORDER = ['2160', '1440', '1080', '720', '480', '360', '240', '144'];

  let mode = $state<'loading' | 'video' | 'iframe'>('loading');
  let qualityMap = $state<Record<string, string>>({});
  let currentQuality = $state<string>('');
  let streamUrl = $state<string>('');
  let videoEl = $state<HTMLVideoElement | null>(null);
  let hlsInstance: { destroy?: () => void } | null = null;
  let resolveSeq = 0;
  let pendingResumeTime = 0;
  let pendingShouldPlay = true;

  const embedSrc = $derived(videoEmbedUrl(video));

  const isYoutube = $derived.by(() => {
    const raw = `${video.player_url ?? ''} ${video.url ?? ''}`.toLowerCase();
    return raw.includes('youtube.com') || raw.includes('youtu.be');
  });

  const sortedQualities = $derived.by(() => {
    const keys = Object.keys(qualityMap);
    return keys.sort((a, b) => {
      const ia = QUALITY_ORDER.indexOf(a);
      const ib = QUALITY_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      return Number(b) - Number(a);
    });
  });

  function destroyHls() {
    if (hlsInstance?.destroy) {
      try { hlsInstance.destroy(); } catch { /* ignore */ }
    }
    hlsInstance = null;
  }

  function normalizeCandidateUrl(raw: string | undefined): string {
    const s = (raw ?? '').trim();
    if (!s) return '';
    if (s.startsWith('//')) return `https:${s}`;
    if (s.startsWith('http://')) return `https://${s.slice(7)}`;
    return s;
  }

  async function resolveStream(v: ReleaseVideoItem, seq: number) {
    destroyHls();
    qualityMap = {};
    currentQuality = '';
    streamUrl = '';

    if (isYoutube) {
      mode = 'iframe';
      return;
    }

    const candidates = [
      normalizeCandidateUrl(v.player_url),
      normalizeCandidateUrl(v.url),
    ].filter((u, i, arr) => Boolean(u) && arr.indexOf(u) === i);

    const getDirect = window.anixApi?.release?.getDirectVideoLink;
    if (typeof getDirect !== 'function' || candidates.length === 0) {
      mode = 'iframe';
      return;
    }

    mode = 'loading';

    for (const candidate of candidates) {
      try {
        const res = await getDirect(candidate);
        if (seq !== resolveSeq) return;
        const directUrl = typeof res?.directUrl === 'string' ? res.directUrl.trim() : '';
        const rawMap = (res?.qualityMap && typeof res.qualityMap === 'object')
          ? (res.qualityMap as Record<string, string>)
          : {};

        const nextMap: Record<string, string> = {};
        for (const [k, val] of Object.entries(rawMap)) {
          if (typeof val !== 'string' || !val.trim()) continue;
          const abs = normalizeCandidateUrl(val);
          if (abs) nextMap[k.replace(/p$/i, '')] = toResolvedMediaUrl(abs);
        }

        if (Object.keys(nextMap).length > 0) {
          const pref = String(res?.quality ?? '').replace(/p$/i, '');
          const best = nextMap[pref]
            ? pref
            : (QUALITY_ORDER.find((q) => nextMap[q]) ?? Object.keys(nextMap)[0]);
          qualityMap = nextMap;
          currentQuality = best;
          streamUrl = nextMap[best];
          mode = 'video';
          return;
        }

        if (directUrl) {
          const abs = normalizeCandidateUrl(directUrl);
          if (abs) {
            streamUrl = toResolvedMediaUrl(abs);
            mode = 'video';
            return;
          }
        }
      } catch {
        /* try next candidate */
      }
    }

    if (seq === resolveSeq) {
      mode = 'iframe';
    }
  }

  async function attachMedia(el: HTMLVideoElement, url: string, resumeTime = 0, shouldPlay = true) {
    destroyHls();
    if (!url) return;

    const seekAndPlay = () => {
      if (resumeTime > 0 && Number.isFinite(resumeTime)) {
        try { el.currentTime = resumeTime; } catch { /* ignore */ }
      }
      if (shouldPlay) {
        void el.play().catch(() => {});
      }
    };

    if (isHlsUrl(url)) {
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = url;
        el.addEventListener('loadedmetadata', seekAndPlay, { once: true });
        return;
      }
      try {
        const mod = await import('hls.js');
        const Hls = mod.default;
        if (Hls?.isSupported?.()) {
          const hls = new Hls({ enableWorker: true });
          hlsInstance = hls;
          hls.loadSource(url);
          hls.attachMedia(el);
          hls.on(Hls.Events.MANIFEST_PARSED, seekAndPlay);
          return;
        }
      } catch {
        /* fall back to direct src */
      }
    }

    el.src = url;
    el.addEventListener('loadedmetadata', seekAndPlay, { once: true });
  }

  function selectQuality(q: string) {
    if (q === currentQuality || !qualityMap[q]) return;
    pendingResumeTime = videoEl?.currentTime ?? 0;
    pendingShouldPlay = videoEl ? !videoEl.paused : true;
    currentQuality = q;
    streamUrl = qualityMap[q];
  }

  $effect(() => {
    const v = video;
    const seq = ++resolveSeq;
    pendingResumeTime = 0;
    pendingShouldPlay = true;
    void resolveStream(v, seq);
  });

  $effect(() => {
    if (mode !== 'video' || !videoEl || !streamUrl) return;
    const resume = pendingResumeTime;
    const play = pendingShouldPlay;
    pendingResumeTime = 0;
    pendingShouldPlay = true;
    void attachMedia(videoEl, streamUrl, resume, play);
  });

  onDestroy(() => {
    destroyHls();
  });
</script>

<div class="inline-video-player">
  {#if mode === 'loading'}
    <div class="inline-video-player__loading">
      {#if poster}
        <img class="inline-video-player__bg" src={poster} alt="" referrerpolicy="no-referrer" />
      {/if}
      <div class="inline-video-player__spinner" aria-label="Загрузка видео"></div>
    </div>
  {:else if mode === 'video' && streamUrl}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      bind:this={videoEl}
      class="inline-video-player__video"
      controls
      autoplay
      playsinline
      poster={poster || undefined}
      onerror={() => {
        if (embedSrc) mode = 'iframe';
      }}
    ></video>
    {#if sortedQualities.length > 1}
      <div class="inline-video-player__qualities" role="group" aria-label="Качество видео">
        {#each sortedQualities as q (q)}
          <button
            type="button"
            class="inline-video-player__q-btn"
            class:inline-video-player__q-btn--active={q === currentQuality}
            onclick={() => selectQuality(q)}
          >
            {q}p
          </button>
        {/each}
      </div>
    {/if}
  {:else if embedSrc}
    <iframe
      class="inline-video-player__iframe"
      src={embedSrc}
      title={video.title || 'Видео'}
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowfullscreen
    ></iframe>
  {/if}
</div>

<style lang="scss">
  @use '../../styles/variables' as *;

  .inline-video-player {
    position: relative;
    width: 100%;
    height: 100%;
    background: #000;
  }

  .inline-video-player__video,
  .inline-video-player__iframe {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
    background: #000;
  }

  .inline-video-player__loading {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }

  .inline-video-player__bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: blur(8px) brightness(0.45);
    transform: scale(1.06);
  }

  .inline-video-player__spinner {
    position: relative;
    z-index: 1;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    border: 3px solid rgb(255 255 255 / 0.22);
    border-top-color: var(--ui-accent, $color-accent);
    animation: inline-vp-spin 0.75s linear infinite;
  }

  @keyframes inline-vp-spin {
    to { transform: rotate(360deg); }
  }

  .inline-video-player__qualities {
    position: absolute;
    top: 10px;
    right: 10px;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: var(--ui-radius-sm);
    background: rgb(12 14 18 / 0.72);
    backdrop-filter: var(--ui-backdrop);
    opacity: 0;
    transition: opacity 0.18s ease;
  }

  .inline-video-player:hover .inline-video-player__qualities,
  .inline-video-player:focus-within .inline-video-player__qualities {
    opacity: 1;
  }

  .inline-video-player__q-btn {
    padding: 3px 7px;
    border: 0;
    border-radius: var(--ui-radius-xs);
    background: transparent;
    color: rgb(255 255 255 / 0.72);
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;

    &:hover {
      color: #fff;
      background: rgb(255 255 255 / 0.12);
    }

    &--active {
      color: #fff;
      background: var(--ui-accent, $color-accent);
    }
  }
</style>
