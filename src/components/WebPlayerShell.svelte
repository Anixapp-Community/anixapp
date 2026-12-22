<script lang="ts">
  import { onMount } from 'svelte';
  import Watch from '../views/Watch.svelte';
  import { navigate } from '../stores/navigation';

  /** Телефон (Capacitor): страница просмотра — всегда альбомная и без системных панелей. */
  function setOrientation(mode: 'landscape' | 'portrait') {
    const plugin = (window as unknown as { Capacitor?: { Plugins?: { AnixPlayer?: { setOrientation?: (o: { mode: string }) => Promise<unknown> } } } })
      .Capacitor?.Plugins?.AnixPlayer;
    void plugin?.setOrientation?.({ mode })?.catch?.(() => {});
  }

  onMount(() => {
    if (!document.documentElement.classList.contains('mobile-native')) return;
    setOrientation('landscape');
    return () => setOrientation('portrait');
  });

  /**
   * Назад из плеера — шаг по истории (а не navigate на релиз): иначе в истории остаётся цепочка
   * «релиз → плеер → релиз», и жест «назад» со страницы релиза снова открывал плеер.
   * Если подряд лежат несколько записей /watch (смена серии), проматываем их все.
   */
  function goBack() {
    const params = new URLSearchParams(window.location.search.slice(1));
    const releaseId = params.get('releaseId');
    if (window.history.length <= 1) {
      navigate(releaseId ? `/release/${releaseId}` : '/');
      return;
    }
    let hops = 0;
    const onPop = () => {
      if (window.location.pathname === '/watch' && hops < 6) {
        hops += 1;
        window.history.back();
      } else {
        window.removeEventListener('popstate', onPop);
      }
    };
    window.addEventListener('popstate', onPop);
    window.setTimeout(() => window.removeEventListener('popstate', onPop), 2500);
    window.history.back();
  }
</script>

<div class="web-player-shell">
  <div class="web-player-shell__content">
    <Watch onback={goBack} />
  </div>
</div>

<style lang="scss">
  .web-player-shell {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: #000;
    color: #fff;
  }

  .web-player-shell__content {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
