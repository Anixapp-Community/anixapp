<script lang="ts">
  import { onMount } from 'svelte';
  import Watch from './views/Watch.svelte';
  import { initTooltipSystem } from './utils/body-tooltip';
  import { initTheme } from './services/themes';
  import { initSpatialNavigation } from './utils/spatial-nav';
  import { initGamepadInput } from './utils/gamepad-input';

  // Применяем сохранённую тему (цвета, акцент, фон) сразу при создании окна плеера.
  initTheme();

  onMount(() => {
    initTooltipSystem();
    const stopSpatialNav = initSpatialNavigation();
    const stopGamepadInput = initGamepadInput({ silentToast: true });
    document.getElementById('app')?.classList.add('app--player-window');

    const onFullscreen = ((e: CustomEvent<boolean>) => {
      document.body.classList.toggle('player-fullscreen', e.detail === true);
    }) as EventListener;

    // Живая синхронизация темы при переключении в основном окне приложения.
    const onStorage = (e: StorageEvent) => {
      if (!e.key || /theme|accent|uikit|anixapp\.settings/i.test(e.key)) {
        initTheme();
      }
    };

    window.addEventListener('player-fullscreen', onFullscreen);
    window.addEventListener('storage', onStorage);
    return () => {
      stopGamepadInput();
      stopSpatialNav();
      window.removeEventListener('player-fullscreen', onFullscreen);
      window.removeEventListener('storage', onStorage);
    };
  });
</script>

<div class="player-window__content">
  <Watch />
</div>
