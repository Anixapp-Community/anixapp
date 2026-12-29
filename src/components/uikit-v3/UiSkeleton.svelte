<script lang="ts">
  type Props = {
    class?: string;
    tag?: 'span' | 'div';
    rounded?: 'none' | 'sm' | 'md' | 'lg' | 'pill' | 'full';
    ariaHidden?: boolean;
  };

  let {
    class: className = '',
    tag = 'span',
    rounded = 'md',
    ariaHidden = true,
  }: Props = $props();
</script>

<svelte:element data-ukv3="UiSkeleton"
  this={tag}
  class="ui-skeleton ui-skeleton--{rounded} {className}"
  aria-hidden={ariaHidden}
></svelte:element>
