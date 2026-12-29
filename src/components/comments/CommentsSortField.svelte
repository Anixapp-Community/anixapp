<script lang="ts">
  /** Сортировка комментариев пилюлей с подписью — как фильтры в закладках/каталоге. */
  import UiButton from '../uikit-v3/UiButton.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../uikit-v3/UiPopupMenu.svelte';
  import { iconArrowUpDown, iconChevronDown } from '../uikit-v3/icons';
  import { COMMENT_SORT_OPTIONS, type CommentSort } from '../../types/comment';

  interface Props {
    sort: CommentSort;
    onSortChange: (sort: CommentSort) => void;
    disabled?: boolean;
  }

  let { sort, onSortChange, disabled = false }: Props = $props();

  let open = $state(false);
  let anchorEl = $state<HTMLElement | null>(null);

  const label = $derived(
    COMMENT_SORT_OPTIONS.find((option) => option.value === sort)?.label ?? 'Сначала новые',
  );

  const items = $derived<UiPopupMenuItem[]>(
    COMMENT_SORT_OPTIONS.map((option) => ({
      id: String(option.value),
      label: option.label,
      type: 'radio' as const,
      checked: option.value === sort,
    })),
  );

  function toggle(event: MouseEvent) {
    if (disabled) return;
    anchorEl = event.currentTarget as HTMLElement;
    open = !open;
  }
</script>

<UiButton
  size="md"
  variant="chrome"
  {label}
  {disabled}
  class="comments-sort-field"
  ariaHaspopup="menu"
  ariaExpanded={open}
  onclick={toggle}
>
  {#snippet icon()}{@html iconArrowUpDown(16)}{/snippet}
  {#snippet trailing()}{@html iconChevronDown(14)}{/snippet}
</UiButton>

<UiPopupMenu
  {open}
  x={0}
  y={0}
  dropdown
  anchor={anchorEl}
  {items}
  onClose={() => { open = false; }}
  onSelect={(id) => {
    open = false;
    onSortChange(Number(id) as CommentSort);
  }}
/>
