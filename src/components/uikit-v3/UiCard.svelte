<script lang="ts">
  import type { Snippet } from 'svelte';

  type Props = {
    title?: string;
    /** Подпись для a11y (по умолчанию = title) */
    label?: string;
    /** Пилюля справа от заголовка */
    pill?: string;
    /** Отступ сверху при стеке карточек */
    spaced?: boolean;
    class?: string;
    children?: Snippet;
  };

  let {
    title = '',
    label = title || 'Карточка',
    pill,
    spaced = false,
    class: className = '',
    children,
  }: Props = $props();
</script>

<article data-ukv3="UiCard"
  class="ui-card {className}"
  class:ui-card--spaced={spaced}
  aria-label={label}
>
  {#if title || pill}
    <header class="ui-card__head">
      {#if title}
        <h3 class="ui-card__title">{title}</h3>
      {/if}
      {#if pill}
        <span class="ui-card__pill">{pill}</span>
      {/if}
    </header>
  {/if}
  {#if children}
    <div class="ui-card__body">
      {@render children()}
    </div>
  {/if}
</article>
