<script lang="ts">
  let {
    label,
    unit,
    value = $bindable(),
    min,
    max,
    onchange,
  }: {
    label: string;
    unit?: string;
    value?: number;
    min: number;
    max: number;
    onchange?: (event: Event) => void;
  } = $props();
</script>

<label data-ukv3="UiSettingsNumber" class="ui-setting-control ui-setting-control--number">
  <span class="ui-setting-control__label">{label}</span>
  <span class="ui-setting-control__value">
    <input type="number" {min} {max} bind:value {onchange} />
    {#if unit}<span class="ui-setting-control__unit">{unit}</span>{/if}
  </span>
</label>
