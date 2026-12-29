<script lang="ts">
  import { focusPanel } from './chat-actions';
  import { QUICK_REACTIONS } from './chat-prefs';

  export type ChatMenuItem = {
    id: string;
    label: string;
    icon: string;
    danger?: boolean;
    dividerBefore?: boolean;
  };
  let { items, x, y, onselect, onclose, onreact }: {
    items: ChatMenuItem[];
    x: number;
    y: number;
    onselect: (id: string) => void;
    onclose: () => void;
    onreact?: (emoji: string) => void;
  } = $props();
  let menu: HTMLDivElement;
  $effect(() => {
    const parent = menu.parentElement!;
    function place() {
      const box = parent.getBoundingClientRect();
      const left = Math.max(6, Math.min(x - box.left - menu.offsetWidth / 2, box.width - menu.offsetWidth - 6));
      const top = Math.max(6, Math.min(y - box.top + 4, box.height - menu.offsetHeight - 6));
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    }
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(parent);
    watcher.observe(menu);
    return () => watcher.disconnect();
  });
</script>

<div class="fc-menu-layer">
  <button class="fc-menu-close" aria-label="Закрыть меню" type="button" tabindex="-1" onclick={onclose}></button>
  <div class="fc-menu" role="dialog" aria-modal="true" aria-label="Действия с сообщением" bind:this={menu} use:focusPanel>
    {#if onreact}
      <div class="fc-quick-react" role="group" aria-label="Реакции">
        {#each QUICK_REACTIONS as emoji (emoji)}
          <button type="button" class="fc-quick-react__btn" aria-label={`Реакция ${emoji}`} onclick={() => onreact?.(emoji)}>{emoji}</button>
        {/each}
      </div>
    {/if}
    {#each items as item (item.id)}
      {#if item.dividerBefore}<div class="fc-settings__divider"></div>{/if}
      <button type="button" class="fc-usercard__btn" class:fc-settings__nav--danger={item.danger} onclick={() => onselect(item.id)}>
        {@html item.icon}<span>{item.label}</span>
      </button>
    {/each}
  </div>
</div>
