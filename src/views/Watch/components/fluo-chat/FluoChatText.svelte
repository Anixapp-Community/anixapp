<script lang="ts">
  import type { LobbyChatMessage } from '../../_types';
  import { requestOpenExternal } from '../../../../utils/external-link';
  import { chatGifUrl } from './chat-model';
  import { parseChatTextParts, type FluoChatPrefs } from './chat-prefs';
  import { getSevenTvEmoteMap, sevenTvUrlById } from './chat-providers';

  let { msg, prefs, overlay = false }: { msg: LobbyChatMessage; prefs: FluoChatPrefs; overlay?: boolean } = $props();
  const parts = $derived(parseChatTextParts(msg.text));
  const gif = $derived(prefs.showGifs && (!overlay || prefs.showGifAnimations) ? chatGifUrl(msg.gifUrl) : undefined);

  function handleLinkClick(e: MouseEvent, url: string) {
    e.preventDefault();
    e.stopPropagation();
    requestOpenExternal(url);
  }
</script>

{#if !(gif && msg.text === 'GIF')}
  <span class="fc-msg__text">
    {#each parts as part, index (index)}
      {#if part.kind === 'link' && !overlay}
        <a class="fc-msg__link" href={part.value} rel="noopener noreferrer" onclick={(e) => handleLinkClick(e, part.value)}>{part.value}</a>
      {:else if part.kind === 'mention'}
        <span class="fc-msg__mention">{part.value}</span>
      {:else if part.kind === 'text'}
        {#each part.value.split(/(\s+|\[7tv:[A-Za-z0-9]{16,36}\])/) as token, tokenIndex (tokenIndex)}
          {@const explicit = /^\[7tv:([A-Za-z0-9]{16,36})\]$/.exec(token)?.[1]}
          {@const id = explicit ?? getSevenTvEmoteMap().get(token)?.id}
          {#if id && /^[A-Za-z0-9]{16,36}$/.test(id) && prefs.showEmoteAnimations !== false}
            <img class="fc-7tv-emote" src={sevenTvUrlById(id)} alt={explicit ? '7TV' : token} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
          {:else}
            {explicit ? '7TV' : token}
          {/if}
        {/each}
      {:else}
        {part.value}
      {/if}
    {/each}
  </span>
{/if}
{#if gif}
  <img class="fc-msg__gif" class:fc-msg__gif--static={!prefs.showGifAnimations} src={gif} alt="GIF" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
{/if}
