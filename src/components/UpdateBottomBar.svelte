<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { slide } from 'svelte/transition';
  import { shellIconDownload } from './shell-icons';
  import { isTvMode } from '../platform/tv';
  import {
    ANIXAPP_BETA_LATEST_API,
    checkForBetaUpdate,
    checkForUpdate,
    getUpdateChannel,
    setUpdateChannel,
    isNewerVersion,
    type UpdateInfo,
  } from '../services/update-checker';
  import {
    testUpdateState,
    simulateTestUpdateDownload,
    setTestUpdatePhase,
  } from '../stores/admin-helper';
  import { showToast } from '../stores/toast';
  import type { AppUpdateProgress } from '../types/electron';

  const GITHUB_LATEST_API = 'https://api.github.com/repos/Anixapp-Community/anixapp/releases/latest';

  interface NativeUpdateAsset {
    version: string;
    downloadUrl: string;
    fileName: string;
    pageUrl: string;
  }

  let nativeAsset = $state<NativeUpdateAsset | null>(null);
  let electronUpdateInfo = $state<UpdateInfo | null>(null);
  let phase = $state<'available' | 'downloading' | 'ready' | 'installing' | 'error'>('available');
  let pct = $state(0);
  let downloadedApkPath = $state<string | null>(null);
  let barEl = $state<HTMLButtonElement | null>(null);

  const tvMode = isTvMode();

  const isTestActive = $derived($testUpdateState.active);
  const effectiveVersion = $derived(
    isTestActive
      ? $testUpdateState.version
      : nativeAsset?.version ?? electronUpdateInfo?.version ?? '',
  );
  const effectivePhase = $derived(
    isTestActive ? $testUpdateState.phase : phase,
  );
  const effectivePct = $derived(
    isTestActive ? $testUpdateState.percent : pct,
  );
  const visible = $derived(!tvMode && Boolean(effectiveVersion));

  $effect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!visible || !barEl) {
      root.style.setProperty('--update-bar-h', '0px');
      root.classList.remove('has-update-bar');
      return;
    }
    const sync = () => {
      const h = barEl ? Math.ceil(barEl.offsetHeight) : 0;
      root.style.setProperty('--update-bar-h', `${h}px`);
      root.classList.toggle('has-update-bar', h > 0);
    };
    sync();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    ro?.observe(barEl);
    return () => {
      ro?.disconnect();
      root.style.setProperty('--update-bar-h', '0px');
      root.classList.remove('has-update-bar');
    };
  });

  function hasNativeUpdater(): boolean {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { AnixUpdater?: unknown } } }).Capacitor;
    return Boolean(cap?.isNativePlatform?.() && cap?.Plugins?.AnixUpdater);
  }

  function pickAndroidApk(assets: Array<{ name?: string; browser_download_url?: string }>): { url: string; fileName: string } | null {
    const apks = assets.filter((a) => typeof a?.name === 'string' && /\.apk$/i.test(a.name) && a.browser_download_url);
    if (apks.length === 0) return null;
    const picked = apks.find((a) => !/tv/i.test(a.name!)) ?? apks[0];
    return picked?.browser_download_url && picked?.name
      ? { url: picked.browser_download_url, fileName: picked.name }
      : null;
  }

  async function checkNativeAndroidUpdate() {
    const plugin = (
      window as unknown as {
        Capacitor?: { Plugins?: { AnixUpdater?: { info: () => Promise<{ versionName?: string }> } } };
      }
    ).Capacitor?.Plugins?.AnixUpdater;
    if (!plugin) return;

    try {
      const info = await plugin.info();
      const currentVersion = String(info?.versionName ?? '').trim();
      if (!currentVersion) return;

      if (getUpdateChannel() === 'beta') {
        const res = await fetch(`${ANIXAPP_BETA_LATEST_API}?channel=prerelease&platform=android-mobile`, {
          signal: AbortSignal.timeout(8000),
        }).catch(() => null);
        if (res?.ok) {
          const rel = (await res.json()) as {
            version?: string;
            assets?: Array<{ filename?: string; platform?: string; download_url?: string }>;
          };
          const latestVersion = String(rel.version ?? '').replace(/^v/i, '').trim();
          const asset = (rel.assets ?? []).find((a) => a.platform === 'android-mobile')
            ?? (rel.assets ?? []).find((a) => /\.apk$/i.test(a.filename ?? '') && !/tv/i.test(a.filename ?? ''));
          if (latestVersion && asset?.download_url && asset.filename) {
            if (isNewerVersion(latestVersion, currentVersion)) {
              nativeAsset = {
                version: latestVersion,
                downloadUrl: asset.download_url,
                fileName: asset.filename,
                pageUrl: asset.download_url,
              };
            } else {
              nativeAsset = null;
            }
            return;
          }
        }
        setUpdateChannel('stable');
      }

      const res = await fetch(GITHUB_LATEST_API, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return;
      const rel = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const latestVersion = String(rel.tag_name ?? '').replace(/^v/i, '').trim();
      if (!latestVersion || !isNewerVersion(latestVersion, currentVersion)) {
        nativeAsset = null;
        return;
      }

      const apk = pickAndroidApk(Array.isArray(rel.assets) ? rel.assets : []);
      if (!apk) return;
      nativeAsset = {
        version: latestVersion,
        downloadUrl: apk.url,
        fileName: apk.fileName,
        pageUrl: rel.html_url || apk.url,
      };
    } catch {
      /* offline or rate-limited */
    }
  }

  async function checkElectronUpdate() {
    if (!window.electron?.checkForUpdate) return;
    try {
      const currentVersion =
        (await window.electron.getVersions?.().then((v: { app?: string }) => v?.app).catch(() => undefined))
        ?? (await window.electron.getAppVersion?.().catch(() => undefined));
      if (!currentVersion) return;
      const info = getUpdateChannel() === 'beta'
        ? await checkForBetaUpdate(String(currentVersion)).catch(() => null)
        : await checkForUpdate(String(currentVersion)).catch(() => null);
      electronUpdateInfo = info;
    } catch {
      /* ignore */
    }
  }

  function runCheck() {
    if (tvMode) return;
    if (hasNativeUpdater()) {
      void checkNativeAndroidUpdate();
    } else if (window.electron?.checkForUpdate) {
      void checkElectronUpdate();
    }
  }

  async function handleAction() {
    if (effectivePhase === 'downloading' || effectivePhase === 'installing') return;

    if (isTestActive) {
      if ($testUpdateState.phase === 'ready') {
        setTestUpdatePhase('installing', 100);
        showToast('Тестовая установка обновления…', 'info');
        window.setTimeout(() => {
          if ($testUpdateState.phase === 'installing') {
            setTestUpdatePhase('ready', 100);
            showToast('Тестовое обновление готово', 'success');
          }
        }, 1600);
        return;
      }
      if ($testUpdateState.phase === 'available' || $testUpdateState.phase === 'error') {
        simulateTestUpdateDownload();
      }
      return;
    }

    if (nativeAsset && hasNativeUpdater()) {
      if (phase === 'ready' && downloadedApkPath) {
        phase = 'installing';
        try {
          const plugin = (window as unknown as {
            Capacitor?: { Plugins?: { AnixUpdater?: { install: (opts: { path: string }) => Promise<void> } } };
          }).Capacitor?.Plugins?.AnixUpdater;
          await plugin?.install({ path: downloadedApkPath });
          phase = 'ready';
        } catch {
          phase = 'ready';
          showToast('Не удалось запустить установщик APK', 'error');
        }
        return;
      }
      phase = 'downloading';
      pct = 0;
      try {
        const plugin = (window as unknown as {
          Capacitor?: {
            Plugins?: {
              AnixUpdater?: {
                download: (opts: { url: string; fileName: string }) => Promise<{ path?: string }>;
                install: (opts: { path: string }) => Promise<void>;
              };
            };
          };
        }).Capacitor?.Plugins?.AnixUpdater;
        const result = await plugin?.download({
          url: nativeAsset.downloadUrl,
          fileName: nativeAsset.fileName,
        });
        if (result?.path) {
          downloadedApkPath = result.path;
          pct = 100;
          phase = 'ready';
          await plugin?.install({ path: result.path }).catch(() => {});
        } else {
          phase = 'error';
          showToast('Ошибка скачивания обновления', 'error');
        }
      } catch {
        phase = 'error';
        showToast('Не удалось скачать обновление', 'error');
      }
      return;
    }

    if (electronUpdateInfo && window.electron) {
      if (phase === 'ready') {
        phase = 'installing';
        try {
          await (window.electron as { installUpdate?: () => Promise<void> }).installUpdate?.();
        } catch {
          phase = 'ready';
        }
        return;
      }
      phase = 'downloading';
      pct = 0;
      const startDl = (window.electron as {
        startUpdateDownload?: (opts?: { version?: string; downloadUrl?: string; fileName?: string }) => Promise<void>;
      }).startUpdateDownload;
      if (startDl) {
        void startDl(
          electronUpdateInfo.downloadUrl
            ? {
                version: electronUpdateInfo.version,
                downloadUrl: electronUpdateInfo.downloadUrl,
                fileName: electronUpdateInfo.fileName ?? undefined,
              }
            : undefined,
        ).catch(() => {
          phase = 'error';
        });
      }
    }
  }

  onMount(() => {
    if (tvMode) return;
    runCheck();

    const onUpdateProgress = (ev: Event) => {
      const data = (ev as CustomEvent<AppUpdateProgress>).detail;
      if (!data) return;
      if (data.state === 'downloading') {
        pct = data.total > 0 ? Math.round((data.received / data.total) * 100) : Math.max(0, Math.min(100, Math.round(data.percent || 0)));
        phase = 'downloading';
      } else if (data.state === 'ready') {
        phase = 'ready';
        pct = 100;
      } else if (data.state === 'installing') {
        phase = 'installing';
        pct = 100;
      } else if (data.state === 'error' || data.state === 'install-error') {
        phase = 'error';
      }
    };
    const onChannelChanged = () => {
      phase = 'available';
      pct = 0;
      runCheck();
    };
    window.addEventListener('app-update-progress', onUpdateProgress);
    window.addEventListener('anix:updateChannelChanged', onChannelChanged);
    return () => {
      window.removeEventListener('app-update-progress', onUpdateProgress);
      window.removeEventListener('anix:updateChannelChanged', onChannelChanged);
    };
  });

  onDestroy(() => {
    /* cleaned up in onMount */
  });

  const barMessage = $derived.by(() => {
    if (effectivePhase === 'downloading') {
      return `Загрузка обновления v${effectiveVersion}… ${effectivePct}%`;
    }
    if (effectivePhase === 'installing') {
      return 'Установка обновления…';
    }
    if (effectivePhase === 'ready') {
      return `Обновление v${effectiveVersion} готово — нажмите для установки`;
    }
    if (effectivePhase === 'error') {
      return 'Не удалось загрузить обновление — нажмите, чтобы повторить';
    }
    return `Доступно обновление v${effectiveVersion} — нажмите, чтобы обновить`;
  });
</script>

{#if visible}
  <button
    bind:this={barEl}
    type="button"
    class="update-bottom-bar"
    class:update-bottom-bar--busy={effectivePhase === 'downloading' || effectivePhase === 'installing'}
    disabled={effectivePhase === 'downloading' || effectivePhase === 'installing'}
    aria-label={barMessage}
    transition:slide={{ duration: 220 }}
    onclick={() => void handleAction()}
  >
    {#if effectivePhase === 'downloading'}
      <span class="update-bottom-bar__fill" style:width="{effectivePct}%" aria-hidden="true"></span>
    {/if}
    <span class="update-bottom-bar__content">
      <span class="update-bottom-bar__icon" aria-hidden="true">{@html shellIconDownload(15)}</span>
      <span class="update-bottom-bar__text">{barMessage}</span>
    </span>
  </button>
{/if}

<style lang="scss">
  @use '../styles/variables' as *;

  .update-bottom-bar {
    position: relative;
    z-index: 12060;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 30px;
    padding: 5px 14px calc(5px + env(safe-area-inset-bottom, 0px));
    border: 0;
    background: var(--color-accent, #{$color-accent});
    color: #fff;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.25;
    cursor: pointer;
    overflow: hidden;
    user-select: none;
    transition: filter 0.14s ease, background-color 0.2s ease;

    &:hover:not(:disabled) {
      filter: brightness(1.08);
    }

    &:active:not(:disabled) {
      filter: brightness(0.95);
    }

    &:disabled {
      cursor: default;
    }
  }

  .update-bottom-bar__fill {
    position: absolute;
    inset: 0 auto 0 0;
    background: rgba(255, 255, 255, 0.18);
    pointer-events: none;
    transition: width 0.2s ease;
  }

  .update-bottom-bar__content {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    max-width: 100%;
    min-width: 0;
  }

  .update-bottom-bar__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .update-bottom-bar__text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :global(.layout--mobile) .update-bottom-bar {
    min-height: 36px;
    padding: 7px 14px calc(7px + env(safe-area-inset-bottom, 0px));
    font-size: 0.8rem;
  }
</style>
