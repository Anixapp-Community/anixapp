<script lang="ts">
  import { iconPencil } from '../uikit-v3/icons';

  type Props = {
    avatarUrl?: string;
    placeholder?: string;
    disabled?: boolean;
    onOpen?: () => void;
  };

  let {
    avatarUrl = '',
    placeholder = 'Расскажите о чём-нибудь…',
    disabled = false,
    onOpen,
  }: Props = $props();
</script>

<div class="feed-compose-prompt">
  <span
    class="feed-compose-prompt__avatar"
    class:feed-compose-prompt__avatar--empty={!avatarUrl}
    style={avatarUrl ? `background-image:url('${avatarUrl}')` : undefined}
    aria-hidden="true"
  ></span>
  <button
    type="button"
    class="feed-compose-prompt__field"
    {disabled}
    onclick={() => onOpen?.()}
  >
    <span class="feed-compose-prompt__text">{placeholder}</span>
    <span class="feed-compose-prompt__cta" aria-hidden="true">
      {@html iconPencil(14)}
      <span>Написать</span>
    </span>
  </button>
</div>
