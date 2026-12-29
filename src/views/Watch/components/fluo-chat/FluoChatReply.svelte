<script lang="ts">
  import type { LobbyChatMessage } from '../../_types';
  import { iconReply, iconX } from '../../../../components/uikit-v3/icons';

  type Props = {
    replyTo: LobbyChatMessage;
    oncancel: () => void;
  };

  let { replyTo, oncancel }: Props = $props();
</script>

<div class="fc-reply-bar" role="status">
  <span class="fc-reply-bar__icon" aria-hidden="true">{@html iconReply(17)}</span>
  <div class="fc-reply-bar__body">
    <span class="fc-reply-bar__author">Ответ @{replyTo.login}</span>
    <span class="fc-reply-bar__text">{replyTo.text}</span>
  </div>
  <button type="button" class="fc-icon-btn fc-reply-bar__close" aria-label="Отменить ответ" onclick={oncancel}>
    {@html iconX(18)}
  </button>
</div>
