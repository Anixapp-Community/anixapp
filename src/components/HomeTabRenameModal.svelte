<script lang="ts">
  import { untrack } from 'svelte';
  import UiModal from './uikit-v3/UiModal.svelte';
  import UiInput from './uikit-v3/UiInput.svelte';
  import UiButton from './uikit-v3/UiButton.svelte';

  interface Props {
    initialName: string;
    title?: string;
    placeholder?: string;
    onSave: (name: string) => void;
    onClose: () => void;
  }

  let { initialName, title = 'Переименовать вкладку', onSave, onClose }: Props = $props();
  let name = $state(untrack(() => initialName));

  function apply() {
    onSave(name.trim());
  }
</script>

<UiModal open={true} {title} {onClose} class="home-tab-rename-modal">
  <UiInput
    id="home-tab-name"
    label="Название"
    bind:value={name}
    maxlength={32}
    onkeydown={(event) => {
      if (event.key === 'Enter' && !event.isComposing) apply();
    }}
  />
  {#snippet actions()}
    <UiButton label="Отмена" variant="chrome" onclick={onClose} />
    <UiButton label="Сохранить" variant="primary" onclick={apply} />
  {/snippet}
</UiModal>
