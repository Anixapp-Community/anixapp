<script lang="ts">
  import type { HTMLTextareaAttributes } from 'svelte/elements';

  const instance = $props.id();
  let {
    id = instance, label, value = $bindable(''), onChange, class: className,
    rows = 3, ...attrs
  }: Omit<HTMLTextareaAttributes, 'value' | 'oninput' | 'children'> & {
    label: string;
    value?: string;
    onChange?: (value: string) => void;
  } = $props();
</script>

<div data-ukv3="UiTextarea" class={className}>
  <label for={id}>{label}</label>
  <textarea
    {...attrs}
    {id}
    {value}
    {rows}
    oninput={(e) => {
      value = e.currentTarget.value;
      onChange?.(value);
    }}
  ></textarea>
</div>

<style>
  div { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.4rem; min-width: 0; color: var(--ui-text); }
  label { font-weight: 550; }

  textarea {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: var(--ui-target);
    padding: 0.7rem 0.8rem;
    resize: vertical;
    border: none;
    border-radius: var(--ui-radius-sm);
    background-color: var(--ui-surface-2);
    color: inherit;
    caret-color: var(--ui-accent);
    font: inherit;
    line-height: 1.4;
    scroll-margin-block: 0.75rem;
    transition: background-color var(--ui-duration) var(--ui-ease);
  }

  textarea:focus { background-color: var(--ui-surface-3); }
  textarea:disabled { opacity: 0.5; cursor: not-allowed; }
  textarea::placeholder { color: var(--ui-muted); }

  @media (pointer: coarse) {
    textarea { font-size: max(16px, 1em); }
  }
</style>
