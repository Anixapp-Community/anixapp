<script lang="ts">
  import UiButton from '../../components/uikit-v3/UiButton.svelte';
  import UiSegmentedControl from '../../components/uikit-v3/UiSegmentedControl.svelte';
  import UiSettingsToggle from '../../components/uikit-v3/UiSettingsToggle.svelte';
  import UiSlider from '../../components/uikit-v3/UiSlider.svelte';
  import { motionRestricted, resetAppearance, uiAppearance, type UiAppearance } from '../../stores/ui-appearance';
  import { isTvMode } from '../../platform/tv';

  let { compact = false }: { compact?: boolean } = $props();
  const tv = isTvMode();
  const liquids = ['Выкл', 'Лёгкий', 'Средний', 'Выраженный'].map((label, index) => ({
    value: String(index), label, disabled: tv && index > 0,
  }));
  const radii = [
    { value: '0.75', label: 'Строгий' },
    { value: '1', label: 'Стандарт' },
    { value: '1.25', label: 'Мягкий' },
  ];
  function change(partial: Partial<UiAppearance>) {
    uiAppearance.update(current => ({ ...current, ...partial }));
  }
</script>

<div class="material-controls" class:compact data-ukv3="AppearanceControls">
  <UiSettingsToggle
    label="Динамика и тактильные эффекты"
    description={$motionRestricted ? 'Движение отключено системой или профилем устройства' : undefined}
    disabled={$motionRestricted}
    checked={$uiAppearance.motion && !$motionRestricted}
    onChange={motion => change({ motion })}
  />
  <UiSlider label="Прозрачность поверхностей" min={60} max={100} suffix="%" value={$uiAppearance.opacity} onChange={opacity => change({ opacity })} />
  <div class="material-option">
    <span>Уровень Liquid-эффекта</span>
    <UiSegmentedControl ariaLabel="Уровень Liquid-эффекта" options={liquids} value={String(tv ? 0 : $uiAppearance.liquid)}
      onChange={value => change({ liquid: Number(value) as UiAppearance['liquid'] })} />
  </div>
  <div class="material-option">
    <span>Скругление углов</span>
    <UiSegmentedControl ariaLabel="Скругление углов" options={radii} value={String($uiAppearance.radius)}
      onChange={value => change({ radius: Number(value) })} />
  </div>
  <UiButton label="Сбросить к стандарту" size="sm" variant="ghost" onclick={resetAppearance} />
</div>

<style>
  .material-controls, .material-option {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    min-width: 0;
  }
  .material-controls.compact { gap: .65rem; }
  .material-option { font-size: .88rem; gap: .4rem; }
  .material-controls :global([data-ukv3='UiSettingsToggle']) { padding: 0; }
  .material-controls :global([data-ukv3='UiButton']) { justify-self: start; }
</style>
