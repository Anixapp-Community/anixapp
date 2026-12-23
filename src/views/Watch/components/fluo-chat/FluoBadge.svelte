<script lang="ts">
  import { resolveAnixbackUploadUrl } from '../../../../services/anixback-endpoint';

  let { url, name, composer = false }: { url: string; name?: string | null; composer?: boolean } = $props();

  // Synced preferences can reference a different device's local Vite proxy.
  const src = $derived(resolveAnixbackUploadUrl(url.replace(/^(?:https?:\/\/[^/]+)?\/__anixback(?=\/uploads\/)/i, '')));
  let failed = $state('');
</script>

{#if src && failed !== src}
  <img class={composer ? 'fc-composer__badge-img' : 'fc-msg__custom-badge'}
    width="16" height="16" {src} alt="" title={name ?? 'Значок'}
    onerror={() => { failed = src; }} />
{:else if composer}
  <span aria-hidden="true">★</span>
{/if}
