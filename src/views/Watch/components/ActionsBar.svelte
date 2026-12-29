<script lang="ts">
  import UiIcon from '../../../components/uikit-v3/UiIcon.svelte';
  import UiIconButton from '../../../components/uikit-v3/UiIconButton.svelte';
  import UiTooltip from '../../../components/uikit-v3/UiTooltip.svelte';
  import SettingsPopover from './SettingsPopover.svelte';
  import type { PopoverType } from '../_types';
  import type { VideoEnhancement } from '../core/anime4k-presets';
  import type { SurroundMode, EqGains, EqBandId } from '../core/surround-audio';
  import { requestPlayerMuteToggle } from '../core/player-mute';
  import { formatSeekSeconds } from '../../../utils/player-hotkeys';
  import { isTvMode } from '../../../platform/tv';

  interface Props {
    paused: boolean;
    muted: boolean;
    volume: number;
    isFullscreen: boolean;
    pipActive?: boolean;
    popoverType: PopoverType;
    playbackLocked?: boolean;
    useVideo: boolean;
    enhancement: VideoEnhancement;
    playbackRate: number;
    aspectRatio: string;
    surroundMode: SurroundMode;
    eqGains: EqGains;
    eqLevel: number;
    availableQualities: Record<string, string>;
    currentQuality: string;
    speedLocked?: boolean;
    currentTime: string;
    totalTime: string;
    seekSeconds: number;
    rewindSeconds: number;
    ontogglePlay: () => void;
    ontoggleMute: () => void;
    onvolumechange: (e: Event) => void;
    onchangeEnhancement: (next: VideoEnhancement) => void;
    onopenSettings: () => void;
    onclosePopover: () => void;
    onfullscreen: (opts?: { osd?: boolean }) => void;
    onpip?: () => void;
    onchangeRate: (r: number) => void;
    onchangeAspect: (a: string) => void;
    onchangeSurround: (mode: SurroundMode) => void;
    onchangeEq: (band: EqBandId, gainDb: number) => void;
    onchangeEqLevel: (gainDb: number) => void;
    onresetEq: () => void;
    onchangeQuality: (q: string) => void;
    onseekBack: () => void;
    onseekForward: () => void;
    onseekRewind: () => void;
  }

  let {
    playbackLocked = false, paused, muted, volume, isFullscreen, pipActive = false, popoverType, useVideo,
    enhancement,
    playbackRate, aspectRatio, surroundMode, eqGains, eqLevel, availableQualities, currentQuality,
    speedLocked = false, currentTime, totalTime, seekSeconds, rewindSeconds,
    ontogglePlay, ontoggleMute, onvolumechange, onchangeEnhancement,
    onopenSettings, onclosePopover, onfullscreen, onpip,
    onchangeRate, onchangeAspect, onchangeSurround, onchangeEq, onchangeEqLevel, onresetEq, onchangeQuality,
    onseekBack, onseekForward, onseekRewind,
  }: Props = $props();

  const tvMode = isTvMode();
  const isAndroidMobile = !tvMode && typeof window !== 'undefined' && (
    Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) ||
    /Android/i.test(navigator.userAgent || '')
  );

  // Не ставим 0 при mute: скачок value у range в Electron иногда шлёт input и сразу unmute.
  const sliderValue = $derived(volume);
  const volumeIcon = $derived(volume < 33 ? 'volume' : volume < 66 ? 'volume-1' : 'volume-2');

  let settingsAnchor = $state<HTMLDivElement | null>(null);
  let settingsX = $state(0);
  let settingsY = $state(0);

  function syncSettingsPoint() {
    const el = settingsAnchor;
    if (!el) return;
    const r = el.getBoundingClientRect();
    settingsX = r.right;
    settingsY = r.top;
  }

  function enterSettings() {
    syncSettingsPoint();
    if (popoverType !== 'settings') onopenSettings();
  }

  function toggleSettings(e: MouseEvent) {
    e.stopPropagation();
    if (popoverType === 'settings') {
      onclosePopover();
      return;
    }
    enterSettings();
  }

  /** Не даём клику по громкости всплыть до play/pause (без a11y-роли на обёртке). */
  function stopPlayerToggle(node: HTMLElement) {
    const stop = (e: Event) => e.stopPropagation();
    // Только click — pointerdown нужен mute-кнопке без перехвата.
    node.addEventListener('click', stop);
    return {
      destroy() {
        node.removeEventListener('click', stop);
      },
    };
  }

  let muteLockUntil = 0;

  function fireMuteToggle() {
    const now = Date.now();
    if (now < muteLockUntil) return;
    muteLockUntil = now + 120;
    if (!requestPlayerMuteToggle()) ontoggleMute?.();
  }

  function onMutePointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    fireMuteToggle();
  }
</script>

<div class="watch-page__btn-row">
  <div class="watch-page__btns-left" role="group" aria-label="Воспроизведение и звук">
    {#if !playbackLocked && !tvMode}
      <UiTooltip class="watch-page__play-slot" text={paused ? 'Воспроизвести' : 'Пауза'} placement="top" showDelay={80}>
        <UiIconButton
          size="md"
          class={paused ? 'watch-page__play-btn watch-page__play-btn--paused' : 'watch-page__play-btn'}
          label={paused ? 'Воспроизвести' : 'Пауза'}
          onclick={(e) => { e.stopPropagation(); ontogglePlay(); }}
        >
          <UiIcon name="play" active={!paused} size={18} />
        </UiIconButton>
      </UiTooltip>
    {/if}
    {#if !tvMode && !isAndroidMobile}
      <div class="watch-page__vol-wrap" use:stopPlayerToggle>
        <UiTooltip text={muted ? 'Включить звук' : 'Выключить звук'} placement="top" showDelay={80}>
          <button
            type="button"
            class="watch-page__vol-btn ui-press"
            aria-label={muted ? 'Включить звук' : 'Выключить звук'}
            aria-pressed={muted}
            onpointerdown={onMutePointerDown}
            onclickcapture={(e) => { if (e.detail === 0) fireMuteToggle(); }}
          >
            <UiIcon name={volumeIcon} active={muted || volume === 0} size={18} />
          </button>
        </UiTooltip>
        <div class="watch-page__vol-slider-wrap">
          <input
            type="range"
            class="watch-page__vol-slider"
            style={`--vol-pct:${muted ? 0 : sliderValue}%`}
            min="0"
            max="100"
            value={sliderValue}
            aria-label="Громкость"
            onpointerdown={(e) => e.stopPropagation()}
            oninput={onvolumechange}
          />
        </div>
      </div>
    {/if}

    {#if useVideo && !playbackLocked}
      <UiTooltip text={`Назад на ${seekSeconds} с`} placement="top" showDelay={80}>
        <UiIconButton
          size="md"
          label={`Назад на ${seekSeconds} секунд`}
          onclick={(e) => { e.stopPropagation(); onseekBack(); }}
        >
          <UiIcon name="rotate-ccw" size={18} />
        </UiIconButton>
      </UiTooltip>
      <UiTooltip text={`Вперёд на ${seekSeconds} с`} placement="top" showDelay={80}>
        <UiIconButton
          size="md"
          label={`Вперёд на ${seekSeconds} секунд`}
          onclick={(e) => { e.stopPropagation(); onseekForward(); }}
        >
          <UiIcon name="rotate-cw" size={18} />
        </UiIconButton>
      </UiTooltip>
      <UiTooltip
        text={`Перемотка на ${formatSeekSeconds(rewindSeconds)}`}
        placement="top"
        showDelay={80}
      >
        <UiIconButton
          size="md"
          class="watch-page__rewind-time-btn"
          label={`Перемотка вперёд на ${formatSeekSeconds(rewindSeconds)}`}
          onclick={(e) => { e.stopPropagation(); onseekRewind(); }}
        >
          <UiIcon name="fast-rewind-time" size={18} />
        </UiIconButton>
      </UiTooltip>
    {/if}
  </div>

  <!-- Пока длительность неизвестна (манифест ещё грузится) таймкод не показываем, чтобы не мигало 0:00 / 0:00 -->
  <span
    class="watch-page__time-pill"
    class:watch-page__time-pill--long={totalTime?.length > 6}
    style:visibility={!totalTime || totalTime === '0:00' ? 'hidden' : undefined}
  >
    <span class="watch-page__time-cur">{currentTime}</span>
    <span class="watch-page__time-sep">/</span>
    <span class="watch-page__time-tot">{totalTime}</span>
  </span>

  <div class="watch-page__btns-right" role="group" aria-label="Настройки и режим экрана">
    {#if onpip && !tvMode}
      <UiTooltip
        text={pipActive ? 'Вернуть обычное окно' : 'Картинка в картинке'}
        placement="top"
        showDelay={80}
      >
        <UiIconButton
          size="md"
          label={pipActive ? 'Вернуть обычное окно' : 'Картинка в картинке'}
          class={pipActive ? 'watch-page__pip-btn watch-page__pip-btn--on' : 'watch-page__pip-btn'}
          onclick={(e) => { e.stopPropagation(); onpip(); }}
        >
          <UiIcon name="picture-in-picture" size={18} />
        </UiIconButton>
      </UiTooltip>
    {/if}

    <div
      bind:this={settingsAnchor}
      class="watch-page__popover-anchor"
    >
      <UiIconButton
        size="md"
        class="watch-page__settings-btn"
        label="Настройки"
        ariaHaspopup="menu"
        ariaExpanded={popoverType === 'settings'}
        onclick={toggleSettings}
      >
        {#if useVideo && currentQuality && currentQuality !== 'auto'}
          <span class="watch-page__quality">{(/^\d+$/.test(currentQuality)) ? `${currentQuality}p` : currentQuality}</span>
        {/if}
        <UiIcon name="settings" size={18} />
      </UiIconButton>
    </div>

    {#if !tvMode && !isAndroidMobile}
      <UiTooltip
        text={isFullscreen ? 'Выйти из полного экрана (F)' : 'Полный экран (F)'}
        placement="top"
        showDelay={80}
      >
        <UiIconButton
          size="md"
          label={isFullscreen ? 'Выйти из полного экрана' : 'Полный экран'}
          onclick={(e) => { e.stopPropagation(); onfullscreen(); }}
        >
          <UiIcon name="maximize-2" active={isFullscreen} size={18} />
        </UiIconButton>
      </UiTooltip>
    {/if}
  </div>
</div>

<SettingsPopover
  open={popoverType === 'settings'}
  x={settingsX}
  y={settingsY}
  anchor={settingsAnchor}
  {enhancement}
  {playbackRate}
  {aspectRatio}
  {surroundMode}
  {eqGains}
  {eqLevel}
  {availableQualities}
  {currentQuality}
  {speedLocked}
  {onchangeEnhancement}
  {onchangeRate}
  {onchangeAspect}
  {onchangeSurround}
  {onchangeEq}
  {onchangeEqLevel}
  {onresetEq}
  {onchangeQuality}
  onclose={onclosePopover}
/>
