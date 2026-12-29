<script lang="ts">
  type Props = {
    checked?: boolean;
    disabled?: boolean;
    label: string;
    class?: string;
    onChange?: (next: boolean) => void;
  };

  let {
    checked = false,
    disabled = false,
    label,
    class: className = '',
    onChange,
  }: Props = $props();
</script>

<label data-ukv3="UiToggle" class="ui-toggle {className}" class:ui-toggle--disabled={disabled}>
  <input
    type="checkbox"
    role="switch"
    {checked}
    {disabled}
    aria-label={label}
    onchange={(e) => onChange?.(e.currentTarget.checked)}
  />
  <span class="ui-toggle__ui" aria-hidden="true"></span>
</label>
