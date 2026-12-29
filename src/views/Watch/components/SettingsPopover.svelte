<script lang="ts">
  import { isTvMode } from '../../../platform/tv';
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../../../components/uikit-v2/UiV2PopupMenu.svelte';
  import { iconAudioLines, iconLock, iconSettings, iconTv } from '../../../components/icons';
  import {
    DEFAULT_PLAYBACK_RATE,
    PLAYBACK_RATE_MAX,
    PLAYBACK_RATE_MIN,
    PLAYBACK_RATE_STEP,
    PLAYBACK_RATE_WARN,
    clampPlaybackRate,
    formatPlaybackRate,
  } from '../../../utils/player-hotkeys';
  import type { VideoEnhancement } from '../core/anime4k-presets';
  import UpscalePicker from './UpscalePicker.svelte';
  import {
    SURROUND_GROUPS,
    surroundModeDisplayLabel,
    surroundModeMeta,
    surroundModeShort,
    type EqBandId,
    type EqGains,
    type SurroundMode,
  } from '../core/surround-audio';
  import EqualizerPanel from './EqualizerPanel.svelte';

  interface Props {
    open: boolean;
    x: number;
    y: number;
    anchor?: HTMLElement | null;
    enhancement: VideoEnhancement;
    playbackRate: number;
    aspectRatio: string;
    surroundMode: SurroundMode;
    eqGains: EqGains;
    eqLevel: number;
    availableQualities: Record<string, string>;
    currentQuality: string;
    speedLocked?: boolean;
    onchangeEnhancement: (next: VideoEnhancement) => void;
    onchangeRate: (r: number) => void;
    onchangeAspect: (a: string) => void;
    onchangeSurround: (mode: SurroundMode) => void;
    onchangeEq: (band: EqBandId, gainDb: number) => void;
    onchangeEqLevel: (gainDb: number) => void;
    onresetEq?: () => void;
    onchangeQuality: (q: string) => void;
    onclose: () => void;
  }

  let {
    open, x, y, anchor = null,
    enhancement,
    playbackRate, aspectRatio, surroundMode, eqGains, eqLevel,
    availableQualities, currentQuality,
    speedLocked = false,
    onchangeEnhancement, onchangeRate, onchangeAspect, onchangeSurround, onchangeEq, onchangeEqLevel, onresetEq,
    onchangeQuality, onclose,
  }: Props = $props();

  const ASPECTS = [
    { value: 'auto', label: 'Авто' },
    { value: '16/9', label: '16:9' },
    { value: '4/3',  label: '4:3'  },
    { value: '21/9', label: '21:9' },
  ];

  const sortedQualities = $derived.by(() => {
    return Object.keys(availableQualities).sort((a, b) => {
      if (a === 'auto') return -1;
      if (b === 'auto') return 1;
      const numA = parseInt(a, 10) || 0;
      const numB = parseInt(b, 10) || 0;
      return numB - numA;
    });
  });

  const hasQualities = $derived(sortedQualities.length > 0);
  const rate = $derived(clampPlaybackRate(playbackRate));

  const items = $derived.by((): UiV2PopupMenuItem[] => {
    const next: UiV2PopupMenuItem[] = [];

    const tv = isTvMode();
    if (hasQualities || !tv) {
      const quality = currentQuality === 'auto' ? 'Авто' : /^\d+$/.test(currentQuality) ? `${currentQuality}p` : currentQuality;
      next.push({
        id: 'quality',
        label: tv && quality ? `Качество · ${quality}` : 'Качество',
        valueText: tv ? undefined : quality,
        icon: iconSettings(18),
        customSubmenu: !tv,
        type: tv && sortedQualities.length === 1 ? 'label' : undefined,
        children: tv && sortedQualities.length > 1 ? sortedQualities.map((q) => ({
          id: `quality:${q}`,
          label: q === 'auto' ? 'Авто' : `${q}p`,
          type: 'radio' as const,
          checked: currentQuality === q,
          keepOpen: true,
        })) : undefined,
      });
    }

    const aspectLabel = ASPECTS.find((a) => a.value === aspectRatio)?.label;
    next.push({
      id: 'aspect',
      label: 'Соотношение сторон',
      valueText: aspectLabel,
      icon: iconTv(18),
      children: ASPECTS.map((opt) => ({
        id: `aspect:${opt.value}`,
        label: opt.label,
        type: 'radio' as const,
        checked: aspectRatio === opt.value,
        keepOpen: true,
      })),
    });

    const surroundChildren: UiV2PopupMenuItem[] = [
      {
        id: 'surround:equalizer',
        label: surroundModeDisplayLabel('equalizer'),
        type: 'radio',
        checked: surroundMode === 'equalizer',
        keepOpen: true,
        customSubmenu: true,
        submenuWide: true,
      },
      {
        id: 'surround:off',
        label: surroundModeDisplayLabel('off'),
        type: 'radio',
        checked: surroundMode === 'off',
        keepOpen: true,
      },
      ...SURROUND_GROUPS.flatMap((group, gi) => {
        const rows: UiV2PopupMenuItem[] = [
          {
            id: `surround-group:${group.label}`,
            label: group.label,
            type: 'label',
            dividerBefore: gi === 0,
          },
        ];
        for (const id of group.modes) {
          const opt = surroundModeMeta(id);
          if (!opt) continue;
          rows.push({
            id: `surround:${opt.id}`,
            label: opt.label.endsWith(opt.channels) ? opt.label : surroundModeDisplayLabel(opt.id, true),
            type: 'radio',
            checked: surroundMode === opt.id,
            keepOpen: true,
          });
        }
        return rows;
      }),
    ];

    next.push({
      id: 'surround',
      label: 'Объёмный звук',
      valueText: surroundModeShort(surroundMode) ?? 'Выкл',
      icon: iconAudioLines(18),
      children: surroundChildren,
    });

    next.push(speedLocked ? {
      id: 'playback-rate',
      label: 'Скорость в комнате',
      icon: iconLock(18),
      valueText: formatPlaybackRate(DEFAULT_PLAYBACK_RATE),
      disabled: true,
      dividerBefore: true,
    } : {
      id: 'playback-rate',
      label: 'Скорость',
      type: 'slider',
      value: rate,
      valueText: formatPlaybackRate(rate),
      min: PLAYBACK_RATE_MIN,
      max: PLAYBACK_RATE_MAX,
      step: PLAYBACK_RATE_STEP,
      minLabel: `${PLAYBACK_RATE_MIN}×`,
      maxLabel: `${PLAYBACK_RATE_MAX}×`,
      warnAt: PLAYBACK_RATE_WARN,
      warnText: 'Выше 2× плеер может не успевать буферизировать видео.',
      showReset: true,
      resetValue: DEFAULT_PLAYBACK_RATE,
      keepOpen: true,
      dividerBefore: true,
    });

    return next;
  });

  function onSelect(id: string) {
    if (id.startsWith('quality:')) {
      onchangeQuality(id.slice('quality:'.length));
      return;
    }
    if (id.startsWith('aspect:')) {
      onchangeAspect(id.slice('aspect:'.length));
      return;
    }
    if (id.startsWith('surround:')) {
      onchangeSurround(id.slice('surround:'.length) as SurroundMode);
    }
  }

  function onMenuValueChange(id: string, value: number) {
    if (id === 'playback-rate') onchangeRate(value);
  }
</script>

<UiV2PopupMenu
  mediaMenu="settings"
  title="Настройки"
  {open}
  {x}
  {y}
  {anchor}
  {items}
  wide
  placement="anchor"
  onClose={onclose}
  onSelect={onSelect}
  onValueChange={onMenuValueChange}
>
  {#snippet submenuContent(item)}
    {#if open && item.id === 'quality' && !isTvMode()}
      <UpscalePicker
        {enhancement}
        onChange={onchangeEnhancement}
        qualities={sortedQualities}
        {currentQuality}
        {onchangeQuality}
      />
    {:else if item.id === 'surround:equalizer'}
      <EqualizerPanel
        gains={eqGains}
        level={eqLevel}
        onchange={onchangeEq}
        onchangeLevel={onchangeEqLevel}
        onreset={onresetEq}
      />
    {/if}
  {/snippet}
</UiV2PopupMenu>
