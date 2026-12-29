<script lang="ts">
  import type { Snippet } from 'svelte';

  type Props = {
    title: string;
    desc?: string;
    stack?: boolean;
    children?: Snippet;
  };

  let { title, desc = '', stack = false, children }: Props = $props();
</script>

<div data-ukv3="UiSettingsRow" class="ui-settings__row" class:ui-settings__row--stack={stack}>
  <div class="ui-settings__row-info">
    <p class="ui-settings__row-title">{title}</p>
    {#if desc}
      <p class="ui-settings__row-desc">{desc}</p>
    {/if}
  </div>
  {#if children}
    <div class="ui-settings__row-control">
      {@render children()}
    </div>
  {/if}
</div>
