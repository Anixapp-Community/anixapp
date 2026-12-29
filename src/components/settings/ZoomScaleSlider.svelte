<script lang="ts">
  import UiSettingsSlider from '../uikit-v3/UiSettingsSlider.svelte';
  import { DEFAULT_ZOOM, ZOOM_LEVELS, normalizeZoom, type ZoomLevel } from '../../utils/zoom';

  let {
    value,
    label = 'Масштаб интерфейса',
    onChange,
    onCommit,
    onDragStateChange,
  }: {
    value: number;
    label?: string;
    onChange: (value: ZoomLevel) => void;
    onCommit?: (value: ZoomLevel) => void;
    onDragStateChange?: (dragging: boolean) => void;
  } = $props();

  const current = $derived(normalizeZoom(value));
</script>

<UiSettingsSlider
  {label}
  value={ZOOM_LEVELS.indexOf(current)}
  displayValue={current}
  parseValue={(pct) => ZOOM_LEVELS.indexOf(normalizeZoom(pct))}
  valueText="{current}%"
  max={ZOOM_LEVELS.length - 1}
  defaultValue={ZOOM_LEVELS.indexOf(DEFAULT_ZOOM)}
  defaultText="{DEFAULT_ZOOM}%"
  onChange={(index) => onChange(ZOOM_LEVELS[index])}
  onCommit={onCommit ? (index) => onCommit(ZOOM_LEVELS[index]) : undefined}
  {onDragStateChange}
/>
