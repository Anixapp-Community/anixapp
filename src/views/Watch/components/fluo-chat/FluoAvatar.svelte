<script lang="ts">
  import { resolveCdnAssetUrl } from '../../../../utils/posterUrl';
  import { resolveNameColor } from './chat-prefs';

  let { login, avatar, color }: { login: string; avatar?: string | null; color?: number } = $props();
  const url = $derived(avatar ? resolveCdnAssetUrl(avatar) : '');
  let failed = $state('');
</script>

<span class="fc-avatar" aria-hidden="true" style:--fc-name={resolveNameColor(login, color)}>
  {#if url && failed !== url}
    <img src={url} alt="" decoding="async" loading="lazy" referrerpolicy="no-referrer" onerror={() => { failed = url; }} />
  {:else}
    {Array.from(login)[0]?.toUpperCase() ?? '?'}
  {/if}
</span>
