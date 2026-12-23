<script lang="ts">
  import { onMount } from 'svelte';
  import Watch from './views/Watch.svelte';
  import { initTooltipSystem } from './utils/body-tooltip';
  import { applyThemeById, getActiveThemeId, initTheme } from './services/themes';
  import { initSpatialNavigation } from './utils/spatial-nav';
  import { initGamepadInput } from './utils/gamepad-input';

  // Применяем сохранённую тему (цвета, акцент, фон) сразу при создании окна плеера.
  initTheme();

  onMount(() => {
    initTooltipSystem();
    const stopSpatialNav = initSpatialNavigation();
    const stopGamepadInput = initGamepadInput({ silentToast: true });
    document.getElementById('app')?.classList.add('app--player-window');

    const syncTheme = () => {
      applyThemeById(getActiveThemeId());
    };

    const onFullscreen = ((e: CustomEvent<boolean>) => {
      document.body.classList.toggle('player-fullscreen', e.detail === true);
    }) as EventListener;

    // Живая синхронизация темы при переключении в основном окне приложения.
    const onStorage = (e: StorageEvent) => {
      if (!e.key || /theme|palette|accent|uikit|anixapp\.settings/i.test(e.key)) {
        syncTheme();
      }
    };

    window.addEventListener('player-fullscreen', onFullscreen);
    window.addEventListener('storage', onStorage);
    window.addEventListener('anix:themePaletteChanged', syncTheme);
    window.addEventListener('focus', syncTheme);
    return () => {
      stopGamepadInput();
      stopSpatialNav();
      window.removeEventListener('player-fullscreen', onFullscreen);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('anix:themePaletteChanged', syncTheme);
      window.removeEventListener('focus', syncTheme);
    };
  });
</script>

<div class="player-window__content">
  <Watch />
</div>
