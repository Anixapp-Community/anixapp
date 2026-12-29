<script lang="ts">
  import type { Snippet } from 'svelte';

  type Size = 'sm' | 'md' | 'lg';
  type Variant = 'chrome' | 'primary' | 'ghost' | 'danger' | 'light';

  type Props = {
    /** Видимый текст кнопки */
    label: string;
    size?: Size;
    variant?: Variant;
    disabled?: boolean;
    /** Растянуть на всю доступную ширину */
    block?: boolean;
    /** Иконка слева от текста */
    icon?: Snippet;
    /** Иконка справа (шеврон селекта) */
    trailing?: Snippet;
    class?: string;
    title?: string;
    ariaHaspopup?: 'dialog' | 'menu' | 'listbox' | 'tree' | 'grid' | boolean;
    ariaExpanded?: boolean;
    /** Для кнопок-переключателей: текущее состояние. */
    ariaPressed?: boolean;
    'data-tv-focus'?: 'true' | 'false';
    'data-tv-focus-priority'?: 'play';
    onfocus?: (e: FocusEvent) => void;
    onblur?: (e: FocusEvent) => void;
    onclick?: (e: MouseEvent) => void;
  };

  let {
    label,
    size = 'md',
    variant = 'chrome',
    disabled = false,
    block = false,
    icon,
    trailing,
    class: className = '',
    title,
    ariaHaspopup,
    ariaExpanded,
    ariaPressed,
    'data-tv-focus': tvFocus,
    'data-tv-focus-priority': tvPriority,
    onfocus,
    onblur,
    onclick,
  }: Props = $props();
</script>

<button data-ukv3="UiButton"
  type="button"
  class="ui-btn ui-btn--{size} ui-btn--{variant} {className}"
  class:ui-btn--icon={!!icon}
  class:ui-btn--trailing={!!trailing}
  class:ui-btn--block={block}
  {disabled}
  {title}
  aria-haspopup={ariaHaspopup}
  aria-expanded={ariaExpanded}
  aria-pressed={ariaPressed}
  data-tv-focus={tvFocus}
  data-tv-focus-priority={tvPriority}
  {onfocus}
  {onblur}
  {onclick}
>
  {#if icon}
    <span class="ui-btn__icon" aria-hidden="true">
      {@render icon()}
    </span>
  {/if}
  <span class="ui-btn__label">{label}</span>
  {#if trailing}
    <span class="ui-btn__trailing" aria-hidden="true">
      {@render trailing()}
    </span>
  {/if}
</button>
