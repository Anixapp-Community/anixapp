<script lang="ts">
  import UiButton from '../../components/uikit-v3/UiButton.svelte';
  import UiSettingsSlider from '../../components/uikit-v3/UiSettingsSlider.svelte';
  import UiSettingsToggle from '../../components/uikit-v3/UiSettingsToggle.svelte';
  import { motionRestricted, resetAppearance, uiAppearance, type UiAppearance } from '../../stores/ui-appearance';
  import { isTvMode } from '../../platform/tv';

  let { compact = false }: { compact?: boolean } = $props();
  const tv = isTvMode();
  const radiusPercent = $derived(Math.round($uiAppearance.radius * 100));
  function change(partial: Partial<UiAppearance>) {
    uiAppearance.update(current => ({ ...current, ...partial }));
  }
</script>

<div class="material-controls" class:compact data-ukv3="AppearanceControls">
  <UiSettingsToggle
    label="Тактильный отклик и анимации"
    description={$motionRestricted ? 'Движение отключено системой или профилем устройства' : 'Отдаление и скругление при нажатии с мягким возвратом'}
    disabled={$motionRestricted}
    checked={$uiAppearance.motion && !$motionRestricted}
    onChange={motion => change({ motion })}
  />
  <UiSettingsSlider
    label="Прозрачность поверхностей"
    min={60}
    max={100}
    defaultValue={100}
    value={$uiAppearance.opacity}
    valueText="{$uiAppearance.opacity}%"
    defaultText="100%"
    onChange={opacity => change({ opacity })}
  />
  <UiSettingsSlider
    label="Размытие поверхностей"
    min={0}
    max={24}
    defaultValue={tv ? 0 : 8}
    disabled={tv}
    value={tv ? 0 : $uiAppearance.blur}
    valueText="{tv ? 0 : $uiAppearance.blur} px"
    defaultText="{tv ? 0 : 8} px"
    onChange={blur => change({ blur })}
  />
  <UiSettingsSlider
    label="Скругление углов"
    min={55}
    max={200}
    defaultValue={100}
    value={radiusPercent}
    valueText="{radiusPercent}%"
    defaultText="100%"
    onChange={value => change({ radius: Math.max(55, Math.min(200, Math.round(value))) / 100 })}
  />
  <div class="material-controls__actions">
    <UiButton label="Сбросить к стандарту" size="sm" variant="chrome" onclick={resetAppearance} />
  </div>
</div>

<style>
  .material-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.45rem;
    min-width: 0;
  }
  .material-controls.compact {
    gap: 0.4rem;
  }
  .material-controls__actions {
    display: flex;
    align-items: center;
    padding-top: 0.2rem;
  }
</style>
