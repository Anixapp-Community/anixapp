<script lang="ts">
  import type { ArticleFormatBlock } from '../../utils/article-block-format';
  import { requestOpenExternal } from '../../utils/external-link';
  import { openFeedHashtagSearch } from '../../utils/feed-hashtag';

  type Props = {
    blocks: ArticleFormatBlock[];
    class?: string;
  };

  let { blocks, class: className = '' }: Props = $props();

  function onBlocksClick(e: MouseEvent) {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a');
    if (!anchor) return;
    e.preventDefault();
    e.stopPropagation();

    const hashtag = anchor.getAttribute('data-hashtag');
    if (hashtag || anchor.classList.contains('ui-hashtag')) {
      openFeedHashtagSearch(hashtag || anchor.textContent || '');
      return;
    }

    const href = anchor.getAttribute('href');
    if (!href) return;
    requestOpenExternal(href);
  }
</script>

{#if blocks.length > 0}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div data-ukv3="ArticleBlocks" class="ui-article-blocks {className}" onclick={onBlocksClick}>
    {#each blocks as block, i (i)}
      {#if block.kind === 'header'}
        {#if block.level <= 2}
          <h2 class="ui-article-blocks__h">{@html block.html}</h2>
        {:else}
          <h3 class="ui-article-blocks__h3">{@html block.html}</h3>
        {/if}
      {:else if block.kind === 'quote'}
        <blockquote class="ui-article-blocks__quote">
          <p class="ui-article-blocks__quote-text">{@html block.html}</p>
          {#if block.captionHtml}
            <cite class="ui-article-blocks__quote-caption">{@html block.captionHtml}</cite>
          {/if}
        </blockquote>
      {:else if block.kind === 'list'}
        {#if block.ordered}
          <ol class="ui-article-blocks__list ui-article-blocks__list--ordered">
            {#each block.itemsHtml as item, j (j)}
              <li>{@html item}</li>
            {/each}
          </ol>
        {:else}
          <ul class="ui-article-blocks__list">
            {#each block.itemsHtml as item, j (j)}
              <li>{@html item}</li>
            {/each}
          </ul>
        {/if}
      {:else if block.kind === 'delimiter'}
        <div class="ui-article-blocks__delimiter" role="separator" aria-hidden="true">
          <span>*</span><span>*</span><span>*</span>
        </div>
      {:else}
        <p class="ui-article-blocks__p">{@html block.html}</p>
      {/if}
    {/each}
  </div>
{/if}
