<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { shellIconDownload } from './shell-icons';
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
    downloadApk,
    hasNativeUpdater,
    installApk,
  } from '../native/anix-updater';
  import { isTvMode } from '../platform/tv';
  import {
    setTestUpdatePhase,
    simulateTestUpdateDownload,
    testUpdateState,
    toTestUpdateInfo,
  } from '../stores/admin-helper';
  import { showToast } from '../stores/toast';

  const GITHUB_LATEST_API = 'https://api.github.com/repos/Anixapp-Community/anixapp/releases/latest';

  type NativeReleaseAsset = {
    version: string;
    downloadUrl: string;
    fileName: string;
    pageUrl: string;
  };

  let electronUpdateInfo = $state<UpdateInfo | null>(null);
  let nativeAsset = $state<NativeReleaseAsset | null>(null);
  let downloadedApkPath = $state<string | null>(null);
  let phase = $state<'idle' | 'downloading' | 'ready' | 'installing' | 'error'>('idle');
  let pct = $state(0);

  const isTestActive = $derived($testUpdateState.phase !== 'off');
  const effectiveVersion = $derived.by(() => {
    if (isTestActive) return toTestUpdateInfo($testUpdateState)?.version ?? '';
    return nativeAsset?.version ?? electronUpdateInfo?.version ?? '';
  });
  const effectivePhase = $derived<'idle' | 'downloading' | 'ready' | 'installing' | 'error'>(
    isTestActive
      ? ($testUpdateState.phase === 'available'
          ? 'idle'
          : ($testUpdateState.phase as 'downloading' | 'ready' | 'installing' | 'error'))
      : phase,
  );
  const effectivePct = $derived(isTestActive ? $testUpdateState.percent : pct);
  const visible = $derived(Boolean(effectiveVersion));

  function isNewer(a: string, b: string): boolean {
    const parse = (v: string) =>
      String(v).replace(/^v/i, '').split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
    const x = parse(a);
    const y = parse(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const l = x[i] ?? 0;
      const r = y[i] ?? 0;
      if (l > r) return true;
      if (l < r) return false;
    }
    return false;
  }

  function pickAndroidApk(
    assets: Array<{ name?: string; browser_download_url?: string }>,
  ): { url: string; fileName: string } | null {
    const apks = assets.filter(
      (a) => typeof a.name === 'string' && /\.apk$/i.test(a.name) && typeof a.browser_download_url === 'string',
    );
    if (!apks.length) return null;
    const tv = isTvMode();
    const preferred = apks.find((a) =>
      tv ? /tv/i.test(a.name!) : /mobile/i.test(a.name!) && !/tv/i.test(a.name!),
    );
    const fallback = apks.find((a) => (tv ? true : !/tv/i.test(a.name!))) ?? apks[0];
    const chosen = preferred ?? fallback;
    return chosen?.browser_download_url && chosen.name
      ? { url: chosen.browser_download_url, fileName: chosen.name }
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
        const platform = isTvMode() ? 'android-tv' : 'android-mobile';
        const res = await fetch(`${ANIXAPP_BETA_LATEST_API}?channel=prerelease&platform=${platform}`, {
          signal: AbortSignal.timeout(8000),
        }).catch(() => null);
        if (res?.ok) {
          const rel = (await res.json()) as {
            version?: string;
            assets?: Array<{ filename?: string; platform?: string; download_url?: string }>;
          };
          const latestVersion = String(rel.version ?? '').replace(/^v/i, '').trim();
          const asset = (rel.assets ?? []).find((a) => a.platform === platform)
            ?? (rel.assets ?? []).find((a) => /\.apk$/i.test(a.filename ?? ''));
          if (latestVersion && asset?.download_url && asset.filename) {
            if (isNewerVersion(latestVersion, currentVersion)) {
              nativeAsset = {
                version: latestVersion,
                downloadUrl: asset.download_url,
                fileName: asset.filename,
                pageUrl: asset.download_url,
              };
            }
            return;
          }
        }
        // Бета-сборок под эту платформу нет — автоматически переключаем канал на Stable и проверяем GitHub.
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
      if (!latestVersion || !isNewer(latestVersion, currentVersion)) return;

      const apk = pickAndroidApk(Array.isArray(rel.assets) ? rel.assets : []);
      if (!apk) return;
      nativeAsset = {
        version: latestVersion,
        downloadUrl: apk.url,
        fileName: apk.fileName,
        pageUrl: rel.html_url || apk.url,
      };
    } catch {
      // offline or rate-limited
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
      if (info) electronUpdateInfo = info;
    } catch {
      // ignore
    }
  }

  async function handleAction() {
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
          const res = await installApk(downloadedApkPath);
          if (res?.needsPermission) {
            showToast('Разрешите установку из неизвестных источников и нажмите «Установить» снова', 'info');
          }
          phase = 'ready';
        } catch {
          phase = 'error';
          showToast('Не удалось запустить установщик обновления', 'error');
        }
        return;
      }
      if (phase === 'downloading' || phase === 'installing') return;
      phase = 'downloading';
      pct = 0;
      try {
        const path = await downloadApk(nativeAsset.downloadUrl, nativeAsset.fileName, (p) => {
          pct = Math.max(0, Math.min(100, Math.round(p.percent ?? 0)));
        });
        downloadedApkPath = path;
        phase = 'installing';
        const res = await installApk(path);
        if (res?.needsPermission) {
          showToast('Разрешите установку APK и нажмите «Установить»', 'info');
        }
        phase = 'ready';
      } catch {
        phase = 'error';
        showToast('Ошибка загрузки обновления', 'error');
      }
      return;
    }

    if (electronUpdateInfo) {
      if (phase === 'ready') {
        (window.electron as { installUpdate?: () => void })?.installUpdate?.();
        return;
      }
      if (phase === 'downloading' || phase === 'installing') return;
      phase = 'downloading';
      pct = 0;
      (window.electron as {
        startUpdateDownload?: (opts?: { version?: string; downloadUrl?: string; fileName?: string }) => Promise<void>;
      })
        ?.startUpdateDownload?.(
          electronUpdateInfo.downloadUrl
            ? {
                version: electronUpdateInfo.version,
                downloadUrl: electronUpdateInfo.downloadUrl,
                fileName: electronUpdateInfo.fileName ?? undefined,
              }
            : undefined,
        )
        .catch(() => {
          phase = 'error';
        });
    }
  }

  let offProgress: (() => void) | null = null;

  onMount(() => {
    if (hasNativeUpdater()) {
      void checkNativeAndroidUpdate();
    } else if (window.electron?.checkForUpdate) {
      void checkElectronUpdate();
      const unsub = (
        window.electron as {
          onUpdateProgress?: (cb: (p: { state?: string; percent?: number }) => void) => (() => void) | void;
        }
      )?.onUpdateProgress?.((p) => {
        if (p?.state === 'downloading') {
          phase = 'downloading';
          pct = Math.max(0, Math.min(100, Math.round(p.percent ?? 0)));
        } else if (p?.state === 'ready') {
          phase = 'ready';
          pct = 100;
        } else if (p?.state === 'installing') {
          phase = 'installing';
          pct = 100;
        } else if (p?.state === 'error' || p?.state === 'install-error') {
          phase = 'error';
        }
      });
      if (typeof unsub === 'function') offProgress = unsub;
    }
  });

  onDestroy(() => {
    offProgress?.();
  });

  const tvMode = isTvMode();

  const actionLabel = $derived.by(() => {
    if (effectivePhase === 'downloading') return `${effectivePct}%`;
    if (effectivePhase === 'installing') return 'Установка…';
    if (effectivePhase === 'ready') return 'Установить';
    if (effectivePhase === 'error') return 'Повторить';
    return 'Обновить';
  });

  const subtitle = $derived.by(() => {
    if (effectivePhase === 'downloading') return `Загрузка обновления… ${effectivePct}%`;
    if (effectivePhase === 'installing') return 'Запуск установщика…';
    if (effectivePhase === 'ready') return 'Обновление скачано и готово к установке';
    if (effectivePhase === 'error') return 'Не удалось загрузить обновление. Попробуйте снова';
    return 'Новая версия AnixApp готова к загрузке';
  });
</script>

{#if visible}
  {#if tvMode}
    <button
      type="button"
      class="home-update-banner home-update-banner--tv"
      aria-label={`Доступна версия ${effectiveVersion}. ${subtitle}`}
      disabled={effectivePhase === 'downloading' || effectivePhase === 'installing'}
      onclick={() => void handleAction()}
    >
      <div class="home-update-banner__icon" aria-hidden="true">
        {@html shellIconDownload(20)}
        <span class="home-update-banner__dot"></span>
      </div>

      <div class="home-update-banner__copy">
        <div class="home-update-banner__title">Доступна версия {effectiveVersion}</div>
        <div class="home-update-banner__sub">{subtitle}</div>
        {#if effectivePhase === 'downloading'}
          <div class="home-update-banner__bar" aria-hidden="true">
            <span style:width="{effectivePct}%"></span>
          </div>
        {/if}
      </div>
    </button>
  {:else}
    <section class="home-update-banner" aria-label="Доступно обновление">
      <div class="home-update-banner__icon" aria-hidden="true">
        {@html shellIconDownload(20)}
        <span class="home-update-banner__dot"></span>
      </div>

      <div class="home-update-banner__copy">
        <div class="home-update-banner__title">Доступна версия {effectiveVersion}</div>
        <div class="home-update-banner__sub">{subtitle}</div>
        {#if effectivePhase === 'downloading'}
          <div class="home-update-banner__bar" aria-hidden="true">
            <span style:width="{effectivePct}%"></span>
          </div>
        {/if}
      </div>

      <button
        type="button"
        class="home-update-banner__btn"
        disabled={effectivePhase === 'downloading' || effectivePhase === 'installing'}
        onclick={() => void handleAction()}
      >
        {actionLabel}
      </button>
    </section>
  {/if}
{/if}

<style lang="scss">
  @use '../styles/variables' as *;

  .home-update-banner {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.72rem 0.95rem;
    margin: 0 0 0.85rem;
    border-radius: 14px;
    background: color-mix(in srgb, var(--color-accent, #{$color-accent}) 12%, var(--uiv2-surface-raised, rgba(255, 255, 255, 0.05)));

    &--tv {
      width: 100%;
      border: 0;
      text-align: left;
      font: inherit;
      color: inherit;
      cursor: pointer;
    }
  }

  .home-update-banner__icon {
    position: relative;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    border-radius: 11px;
    background: color-mix(in srgb, var(--color-accent, #{$color-accent}) 20%, transparent);
    color: var(--uikit-v2-text, #{$color-text});
  }

  .home-update-banner__dot {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #f59e0b;
  }

  .home-update-banner__copy {
    display: flex;
    flex-direction: column;
    gap: 0.16rem;
    flex: 1 1 auto;
    min-width: 0;
  }

  .home-update-banner__title {
    font-size: 0.92rem;
    font-weight: 650;
    line-height: 1.25;
    color: var(--uikit-v2-text, #{$color-text});
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .home-update-banner__sub {
    font-size: 0.8rem;
    line-height: 1.3;
    color: color-mix(in srgb, var(--uikit-v2-text, #{$color-text}) 68%, transparent);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .home-update-banner__bar {
    margin-top: 0.3rem;
    height: 4px;
    width: 100%;
    border-radius: 999px;
    overflow: hidden;
    background: color-mix(in srgb, var(--uikit-v2-text, #{$color-text}) 14%, transparent);

    span {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--color-accent, #{$color-accent});
      transition: width 0.2s ease;
    }
  }

  .home-update-banner__btn {
    flex-shrink: 0;
    height: 34px;
    padding: 0 0.95rem;
    border: 0;
    border-radius: 10px;
    background: var(--color-accent, #{$color-accent});
    color: #fff;
    font: inherit;
    font-size: 0.84rem;
    font-weight: 600;
    cursor: pointer;
    transition: filter 0.14s ease, opacity 0.14s ease;

    &:hover:not(:disabled) {
      filter: brightness(1.1);
    }

    &:disabled {
      opacity: 0.72;
      cursor: default;
    }
  }
</style>
