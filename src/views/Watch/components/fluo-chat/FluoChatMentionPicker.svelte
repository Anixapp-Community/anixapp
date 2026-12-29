<script lang="ts">
  import FluoAvatar from './FluoAvatar.svelte';

  export type MentionOption =
    | { kind: 'user'; id: string; login: string; avatar?: string | null; color?: number; subtitle?: string }
    | { kind: 'emote'; id: string; code: string; char: string };

  type Props = {
    options: MentionOption[];
    activeIndex: number;
    onpick: (option: MentionOption) => void;
    onhover: (index: number) => void;
  };

  let { options, activeIndex, onpick, onhover }: Props = $props();
</script>

{#if options.length > 0}
  <div class="fc-autocomplete" role="listbox" aria-label="Автодополнение">
    {#each options as opt, i (opt.id)}
      <button
        type="button"
        role="option"
        aria-selected={i === activeIndex}
        class="fc-autocomplete__item"
        class:fc-autocomplete__item--active={i === activeIndex}
        onmouseenter={() => onhover(i)}
        onmousedown={(e) => e.preventDefault()}
        onclick={() => onpick(opt)}
      >
        {#if opt.kind === 'user'}
          <FluoAvatar login={opt.login} avatar={opt.avatar} color={opt.color} />
          <span class="fc-autocomplete__label">@{opt.login}</span>
          {#if opt.subtitle}
            <span class="fc-autocomplete__meta">{opt.subtitle}</span>
          {/if}
        {:else}
          <span class="fc-autocomplete__emoji">{opt.char}</span>
          <span class="fc-autocomplete__label">:{opt.code}:</span>
        {/if}
      </button>
    {/each}
  </div>
{/if}
