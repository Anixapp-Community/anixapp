<script module lang="ts">
  import { iconLobbyExpand, iconMessageCircle, iconMessageSquareX } from '../../../components/icons';
  import { isChatMode, type ChatMode } from '../_chatMode';

  export const chatOptions = {
    panel: { label: 'Панель чата', tip: 'Чат: открыта панель', icon: iconLobbyExpand(18) },
    overlay: { label: 'Поверх видео', tip: 'Чат: поверх видео', icon: iconMessageCircle(18) },
    hidden: { label: 'Скрыть чат', tip: 'Чат скрыт', icon: iconMessageSquareX(18) },
  };
</script>

<script lang="ts">
  import UiV2PopupMenu, { type UiV2PopupMenuItem } from '../../../components/uikit-v2/UiV2PopupMenu.svelte';

  interface Props {
    anchor: HTMLElement;
    mode: ChatMode;
    onselect: (mode: ChatMode) => void;
    onclose: () => void;
  }

  let { anchor, mode, onselect, onclose }: Props = $props();
  const items = $derived<UiV2PopupMenuItem[]>(Object.entries(chatOptions).map(([id, { label, icon }]) => ({
    id, label, icon, type: 'radio', keepOpen: false, checked: id === mode,
  })));
</script>

<UiV2PopupMenu
  open dropdown x={0} y={0}
  mediaMenu="chat"
  title="Режим чата"
  {anchor}
  {items}
  onSelect={(id) => { if (isChatMode(id)) onselect(id); }}
  onClose={onclose}
/>
