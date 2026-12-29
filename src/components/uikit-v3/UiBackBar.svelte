<script lang="ts" module>
  export type UiBackBarSegment = import('./types').UiBackBarSegment;
  /** Контекст: геттер URL аватарки, которую показывают рядом со стрелкой (на Android) */
  export const UI_BACK_BAR_AVATAR = 'ui-back-bar-avatar';
</script>

<script lang="ts">
  import { getContext } from 'svelte';
  import { iconChevronLeft } from './icons';
  import UiIconButton from './UiIconButton.svelte';

  type Props = {
    /** Цепочка: сначала текущий экран, затем контекст / наследование */
    segments: UiBackBarSegment[];
    backLabel?: string;
    onBack?: () => void;
    /** Аватарка между стрелкой и заголовком; по умолчанию — из контекста UI_BACK_BAR_AVATAR */
    avatarUrl?: string;
  };

  let {
    segments,
    backLabel = 'Назад',
    onBack,
    avatarUrl,
  }: Props = $props();

  const avatarCtx = getContext<(() => string) | undefined>(UI_BACK_BAR_AVATAR);
  const avatar = $derived(avatarUrl ?? avatarCtx?.() ?? '');
</script>

<div data-ukv3="UiBackBar" class="ui-back-bar" aria-label="Назад">
  <UiIconButton label={backLabel} onclick={onBack}>
    {@html iconChevronLeft(18)}
  </UiIconButton>

  {#if avatar}
    <span class="ui-back-bar__avatar" style={`background-image:url('${avatar}')`} aria-hidden="true"></span>
  {/if}

  {#if segments.length}
    <div class="ui-back-bar__pill">
      <div class="ui-back-bar__track">
        {#each segments as seg, i (`${i}-${seg.label}`)}
          {#if i > 0}
            <span class="ui-back-bar__sep" aria-hidden="true"></span>
          {/if}
          <span
            class="ui-back-bar__seg"
            class:ui-back-bar__seg--active={!!seg.active}
          >
            {seg.label}
          </span>
        {/each}
      </div>
    </div>
  {/if}
</div>
