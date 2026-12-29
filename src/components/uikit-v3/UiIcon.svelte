<script lang="ts">
  import { iconParts, iconPair, type IconName } from './icons/registry';

  interface Props {
    name: IconName;
    size?: number;
    /** false всегда отключает движение; true не отменяет настройку среды или пользователя. */
    animated?: boolean;
    /** Управляемая пара: play → pause, search → x; заливка закладки и других меток. */
    active?: boolean;
  }

  let { name, size = 20, animated = true, active }: Props = $props();
  const icon = $derived(iconParts(name, active));
  const pair = $derived(animated && active !== undefined ? iconPair(name) : undefined);
</script>

<svg
  data-ukv3="UiIcon"
  data-icon={icon.id}
  data-icon-pair={pair ? name : undefined}
  data-icon-static={!animated || undefined}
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
  {#if pair}
    <g class="ui-icon__from" opacity={active ? 0 : 1}>{@html pair[0]}</g>
    <g class="ui-icon__to" opacity={active ? 1 : 0}>{@html pair[1]}</g>
  {:else}
    {@html icon.body}
  {/if}
</svg>
