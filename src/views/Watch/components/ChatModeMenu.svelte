<script module lang="ts">
  import { iconLobbyExpand, iconMessageCircle, iconMessageSquareX } from '../../../components/uikit-v3/icons';
  import { isChatMode, type ChatMode } from '../_chatMode';

  export const chatOptions = {
    panel: { label: 'Панель чата', tip: 'Чат: открыта панель', icon: iconLobbyExpand(18) },
    overlay: { label: 'Поверх видео', tip: 'Чат: поверх видео', icon: iconMessageCircle(18) },
    hidden: { label: 'Скрыть чат', tip: 'Чат скрыт', icon: iconMessageSquareX(18) },
  };
</script>

<script lang="ts">
  import UiPopupMenu, { type UiPopupMenuItem } from '../../../components/uikit-v3/UiPopupMenu.svelte';

  interface Props {
    anchor: HTMLElement;
    mode: ChatMode;
    onselect: (mode: ChatMode) => void;
    onclose: () => void;
  }

  let { anchor, mode, onselect, onclose }: Props = $props();
  const items = $derived<UiPopupMenuItem[]>(Object.entries(chatOptions).map(([id, { label, icon }]) => ({
    id, label, icon, type: 'radio', keepOpen: false, checked: id === mode,
  })));
</script>

<UiPopupMenu
  open dropdown x={0} y={0}
  mediaMenu="chat"
  title="Режим чата"
  {anchor}
  {items}
  onSelect={(id) => { if (isChatMode(id)) onselect(id); }}
  onClose={onclose}
/>
