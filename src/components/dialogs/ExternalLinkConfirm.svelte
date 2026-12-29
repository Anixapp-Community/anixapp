<script lang="ts">
  import { uiDuration } from '../../utils/ui-motion';
  import { fade, scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { portal } from '../../actions/portal';
  import UiButton from '../uikit-v3/UiButton.svelte';
  import externalLinkArt from '../../assets/animeSvg/externalLink.svg';
  import {
    cancelExternalLink,
    confirmExternalLink,
    externalLinkHost,
    pendingExternalUrl,
  } from '../../utils/external-link';

  const url = $derived($pendingExternalUrl);
  const host = $derived(url ? externalLinkHost(url) : '');
  const titleId = 'ui-ext-link-title';

  function onWindowKeydown(e: KeyboardEvent) {
    if (!url) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelExternalLink();
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if url}
  <div data-ukv3="ExternalLinkConfirm"
    class="ui-ext-link"
    role="dialog"
    aria-modal="true"
    aria-labelledby={titleId}
    use:portal
  >
    <button
      type="button"
      class="ui-ext-link__backdrop"
      aria-label="Закрыть"
      onclick={() => cancelExternalLink()}
      transition:fade={{ duration: uiDuration(160) }}
    ></button>

    <div
      class="ui-ext-link__panel"
      transition:scale={{ duration: uiDuration(220), start: 0.94, easing: cubicOut }}
    >
      <img
        class="ui-ext-link__art"
        src={externalLinkArt}
        alt=""
        aria-hidden="true"
        draggable="false"
      />

      <div class="ui-ext-link__content">
        <h3 id={titleId} class="ui-ext-link__title">Переход на другой сайт</h3>
        <p class="ui-ext-link__lead">
          Вы собираетесь открыть внешнюю ссылку в браузере. Убедитесь, что доверяете этому сайту.
        </p>
        <p class="ui-ext-link__host">{host}</p>
        <p class="ui-ext-link__url">{url}</p>

        <div class="ui-ext-link__actions">
          <UiButton
            label="Отмена"
            size="lg"
            block
            variant="chrome"
            onclick={() => cancelExternalLink()}
          />
          <UiButton
            label="Открыть"
            size="lg"
            block
            variant="primary"
            onclick={() => void confirmExternalLink()}
          />
        </div>
      </div>
    </div>
  </div>
{/if}
