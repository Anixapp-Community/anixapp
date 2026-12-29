<script lang="ts">
  import UiSelect from '../uikit-v3/UiSelect.svelte';
  import { COLLECTION_SORT_OPTIONS } from '../../utils/collection';

  interface Props {
    value: number;
    onChange: (sort: number) => void;
  }

  let { value, onChange }: Props = $props();

  const options = COLLECTION_SORT_OPTIONS.map((o) => ({
    value: String(o.value),
    label: o.label,
  }));
</script>

<div class="collections-sort">
  <UiSelect
    ariaLabel="Сортировка коллекций"
    value={String(value)}
    {options}
    onChange={(v) => onChange(Number(v))}
    class="collections-sort__select"
  />
</div>
