<script lang="ts">
  import { iconParts, type IconName } from './icons/registry';

  interface Props {
    name: IconName;
    size?: number;
    /** @deprecated Иконки всегда статичные. Оставлено для совместимости вызовов. */
    animated?: boolean;
    /** Управляемая пара: play → pause, search → x; заливка закладки и других меток. */
    active?: boolean;
  }

  let { name, size = 20, active }: Props = $props();
  const icon = $derived(iconParts(name, active));
</script>

<svg
  data-ukv3="UiIcon"
  data-icon={icon.id}
  class={icon.classes}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={icon.fill}
  stroke={icon.stroke}
  color={icon.color}
  stroke-width="1.75"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <!-- Только доверенные статичные контуры из локального пула. -->
  {@html icon.body}
</svg>
