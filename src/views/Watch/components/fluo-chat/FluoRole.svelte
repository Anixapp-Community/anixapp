<script lang="ts">
  import { iconShieldCheck, iconStar, iconUser } from '../../../../components/uikit-v3/icons';
  import type { LobbyRole } from '../../_types';

  let { role }: { role: LobbyRole } = $props();
</script>

<span class={`fc-badge fc-badge--${role}`}>
  {#if role === 'host'}
    {@html iconStar(13, false)}<span>Ведущий</span>
  {:else if role === 'mod'}
    {@html iconShieldCheck(13)}<span>Модератор</span>
  {:else}
    {@html iconUser(13)}<span>Участник</span>
  {/if}
</span>
