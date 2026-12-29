<script lang="ts">
  import { onMount } from 'svelte';
  import Watch from '../views/Watch.svelte';
  import { getCurrentRoomId } from '../services/lobby-state';
  import { navigate } from '../stores/navigation';

  type AnixPlayerNative = {
    setOrientation?: (o: { mode: string }) => Promise<unknown>;
    setPipEligible?: (o: { eligible: boolean; width?: number; height?: number }) => Promise<unknown>;
  };

  function getAnixPlayerPlugin(): AnixPlayerNative | undefined {
    return (window as unknown as { Capacitor?: { Plugins?: { AnixPlayer?: AnixPlayerNative } } })
      .Capacitor?.Plugins?.AnixPlayer;
  }

  /** В комнате разрешаем системный поворот: в портрете чат остаётся под видео. */
  function setOrientation(mode: 'landscape' | 'portrait') {
    const plugin = getAnixPlayerPlugin();
    if (plugin?.setOrientation) {
      void plugin.setOrientation({ mode }).catch(() => {});
      return;
    }
    if (/Android/i.test(navigator.userAgent || '')) {
      const ori = screen.orientation as (ScreenOrientation & { lock?: (m: string) => Promise<void>; unlock?: () => void }) | undefined;
      if (mode === 'landscape') {
        void ori?.lock?.('landscape')?.catch?.(() => {});
      } else {
        try { ori?.unlock?.(); } catch { /* noop */ }
      }
    }
  }

  onMount(() => {
    let previous: boolean | undefined;
    function syncOrientation() {
      const collaborative = !!getCurrentRoomId();
      if (previous === collaborative) return;
      previous = collaborative;
      // The native bridge restores FULL_USER for any non-landscape mode.
      setOrientation(collaborative ? 'portrait' : 'landscape');
    }
    syncOrientation();
    window.addEventListener('fluo:session', syncOrientation);
    window.addEventListener('fluo:left', syncOrientation);
    return () => {
      window.removeEventListener('fluo:session', syncOrientation);
      window.removeEventListener('fluo:left', syncOrientation);
      void getAnixPlayerPlugin()?.setPipEligible?.({ eligible: false })?.catch?.(() => {});
      setOrientation('portrait');
    };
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
