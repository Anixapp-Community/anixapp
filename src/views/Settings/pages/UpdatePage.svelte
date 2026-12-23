<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte';
  import { fade } from 'svelte/transition';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import UiV2Select, { type UiV2SelectOption } from '../../../components/uikit-v2/UiV2Select.svelte';
  import {
    checkForUpdate,
    getUpdateChannel,
    setUpdateChannel,
    listChannelReleases,
    hasBetaBuildForPlatform,
    isBetaChannelSupported,
    isNativeAndroidApp,
    getInstalledAppVersion,
    platformDisplayLabel,
    type AppReleaseInfo,
    type UpdateChannel,
    type UpdateInfo,
  } from '../../../services/update-checker';
  import { hasNativeUpdater, downloadApk, installApk } from '../../../native/anix-updater';
  import { showToast } from '../../../stores/toast';
  import type { AppUpdateProgress } from '../../../types/electron';

  type CheckResult = 'found' | 'none' | 'error' | null;

  let currentVersion = $state('');
  const tv = import.meta.env.VITE_TV_MODE === '1';
  let channel = $state<UpdateChannel>(getUpdateChannel());
  let releases = $state<AppReleaseInfo[]>([]);
  let selectedKey = $state<string | null>(null);
  let latestInfo = $state<UpdateInfo | null>(null);
  let loading = $state(false);
  let checking = $state(false);
  let checkResult = $state<CheckResult>(null);
  let listError = $state('');
  let progress = $state<AppUpdateProgress | null>(null);
  let pendingVersion = $state<string | null>(null);
  let installType = $state<string | null>(null);
  let checkResultTimer: ReturnType<typeof setTimeout> | null = null;

  const LOGO_GLYPH =
    'M68.1225 35.5084C72.1899 35.5894 76.5035 38.7608 76.5035 43.99V88.0528L76.5002 88.3247C76.4329 91.1272 75.3246 93.7496 73.6198 95.7202C71.8547 97.7602 69.0703 99.5 65.6073 99.5H59.4963V43.99C59.4964 38.7607 63.8102 35.5894 67.8775 35.5084L68 35.506L68.1225 35.5084ZM92.5149 39.077C97.2901 32.3982 108 35.6625 108 43.99V88.0528L107.996 88.3469C107.84 94.503 102.778 99.5 96.5023 99.5H78.8332V43.8806L84.5549 43.5178C87.6244 43.3231 90.504 41.8895 92.5149 39.077ZM28 43.99C28.0001 35.6625 38.71 32.3982 43.4852 39.077C45.4958 41.8895 48.3754 43.3231 51.4449 43.5178L57.1665 43.8806V99.4844H39.5004C33.1525 99.4844 28.0001 94.3699 28 88.0528V43.99ZM100.925 43.9839C100.925 42.5823 99.1596 42.0099 98.3233 43.0852L98.2842 43.1379C95.1772 47.4842 90.677 49.903 85.9091 50.4435V92.473H96.5031C98.936 92.473 100.925 90.496 100.925 88.0511V43.9839ZM37.7171 43.1379C36.8981 41.9923 35.0757 42.5601 35.0757 43.9839V88.0511L35.0773 88.1653C35.1382 90.5529 37.1024 92.4579 39.5012 92.4579H50.0921V50.4435C45.4034 49.912 40.9734 47.5641 37.8729 43.3528L37.7171 43.1379ZM68.0004 42.5268C67.2425 42.5511 66.572 43.1113 66.572 43.9839V92.3115C67.1918 92.1028 67.7714 91.6982 68.2541 91.1403C68.9814 90.2994 69.4292 89.1729 69.4293 88.0511V43.9839C69.4292 43.1111 68.7586 42.5509 68.0004 42.5268Z';

  let actionsEl = $state<HTMLDivElement | null>(null);
  let downloadedApkPath = $state<string | null>(null);
  const hasElectron = $derived(typeof window !== 'undefined' && !!window.electron?.checkForUpdate);
  const isAndroidNative = $derived(isNativeAndroidApp());
  const canUpdate = $derived(hasElectron || isAndroidNative);
  const betaAvailable = $derived(isBetaChannelSupported());
  const busy = $derived(
    progress?.state === 'downloading'
    || progress?.state === 'installing'
    || loading
    || checking,
  );
  const selected = $derived(releases.find((r) => releaseKey(r) === selectedKey) ?? null);
  const channelOptions = $derived.by((): UiV2SelectOption[] => {
    const opts: UiV2SelectOption[] = [
      { value: 'stable', label: 'Stable', desc: 'Релизы GitHub anixapp' },
    ];
    if (betaAvailable) {
      opts.push({ value: 'beta', label: 'Beta', desc: `Сборки для ${platformDisplayLabel()} с anixapp.com` });
    }
    return opts;
  });
  const versionOptions = $derived.by((): UiV2SelectOption[] =>
    releases.map((r) => {
      const unavailable = !r.hasAsset;
      const platform = r.platformLabel || 'этой ОС';
      return {
        value: releaseKey(r),
        label: `v${r.version}`,
        desc: [
          unavailable ? `нет сборки для ${platform}` : null,
          r.isCurrent ? 'текущая' : r.isNewer ? 'новее' : r.isOlder ? 'старше' : null,
          r.source === 'anixapp-beta' ? 'anixapp.com' : 'GitHub',
          formatDate(r.publishedAt),
        ].filter(Boolean).join(' · '),
        warning: unavailable
          ? `В релизе нет установщика для ${platform}${r.assetLabel ? ` (${r.assetLabel})` : ''}`
          : undefined,
        disabled: r.isCurrent || unavailable,
      };
    }),
  );
  const downloadPercent = $derived.by(() => {
    if (!progress || progress.state !== 'downloading') return 0;
    if (progress.total > 0) return Math.round((progress.received / progress.total) * 100);
    return Math.max(0, Math.min(100, progress.percent || 0));
  });

  const hero = $derived.by(() => {
    const state = progress?.state;
    if (checking || (tv && loading)) {
      return {
        title: 'Проверяем обновления',
        subtitle: channel === 'beta'
          ? 'Сверяем beta-сборки на anixapp.com…'
          : 'Сверяем релизы GitHub anixapp…',
        tone: 'checking' as const,
      };
    }
    if (state === 'downloading') {
      return {
        title: 'Скачивание обновления',
        subtitle: `Загружается${pendingVersion ? ` v${pendingVersion}` : ''}… ${downloadPercent}%`,
        tone: 'busy' as const,
      };
    }
    if (state === 'installing') {
      return {
        title: 'Установка',
        subtitle: 'Почти готово — приложение скоро перезапустится.',
        tone: 'busy' as const,
      };
    }
    if (state === 'ready') {
      return {
        title: 'Готово к установке',
        subtitle: pendingVersion
          ? `Сборка v${pendingVersion} скачана. Можно установить.`
          : 'Сборка скачана. Можно установить.',
        tone: 'ready' as const,
      };
    }
    if (state === 'error' || state === 'install-error') {
      return {
        title: 'Не удалось обновить',
        subtitle: progress?.errorMessage || 'Попробуйте ещё раз или выберите другую сборку.',
        tone: 'error' as const,
      };
    }
    if (tv && listError) return { title: 'Проверка не удалась', subtitle: listError, tone: 'error' as const };
    if (checkResult === 'error') {
      return {
        title: 'Проверка не удалась',
        subtitle: 'Не удалось связаться с сервером обновлений. Попробуйте позже.',
        tone: 'error' as const,
      };
    }
    if (checkResult === 'found' || selected?.isNewer || (channel === 'stable' && latestInfo)) {
      const ver = selected?.isNewer
        ? selected.version
        : latestInfo?.version
          ?? releases.find((r) => r.isNewer && r.hasAsset)?.version;
      return {
        title: 'Доступно обновление',
        subtitle: ver
          ? `Можно установить v${ver}. Текущая — v${currentVersion || '—'}.`
          : 'Найдена более новая версия приложения.',
        tone: 'update' as const,
      };
    }
    if (checkResult === 'none') {
      return {
        title: 'Приложение обновлено',
        subtitle: channel === 'beta'
          ? 'Новых beta-сборок нет. У вас актуальная версия канала.'
          : 'Новых версий нет. Установлена актуальная сборка.',
        tone: 'ok' as const,
      };
    }
    if (tv && !selected && releases.length) {
      return {
        title: 'Нет доступных обновлений',
        subtitle: 'Выберите сборку вручную или проверьте другой канал.',
        tone: 'ok' as const,
      };
    }
    if (selected?.isOlder) {
      return {
        title: 'Откат версии',
        subtitle: `Выбрана более старая сборка v${selected.version}.`,
        tone: 'rollback' as const,
      };
    }
    return {
      title: 'Приложение обновлено',
      subtitle: 'Установлена актуальная версия. Обновление не требуется.',
      tone: 'ok' as const,
    };
  });

  const primaryAction = $derived.by(() => {
    if (progress?.state === 'ready') {
      return { label: installLabel(), kind: 'install' as const, enabled: true };
    }
    if (selected?.isOlder) {
      return {
        label: 'Откатить',
        kind: 'download' as const,
        enabled: !busy && !!selected && !selected.isCurrent && !!selected.hasAsset,
      };
    }
    if (selected?.isNewer || (channel === 'stable' && latestInfo && !selected)) {
      return {
        label: 'Обновить',
        kind: 'download' as const,
        enabled: !busy && ((!!selected && !selected.isCurrent && !!selected.hasAsset) || (!!latestInfo && !selected)),
      };
    }
    return {
      label: 'Установить',
      kind: 'download' as const,
      enabled: !busy && !!selected && !selected.isCurrent && !!selected.hasAsset,
    };
  });

  function releaseKey(r: AppReleaseInfo): string {
    return r.id ? `id:${r.id}` : `tag:${r.tag || r.version}`;
  }

  function formatDate(iso: string | null | undefined): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  }

  function installLabel(): string {
    if (installType === 'appimage') return 'Установить и перезапустить';
    if (installType === 'pacman') return 'Установить (Arch)';
    if (installType === 'flatpak') return 'Обновить (Flatpak)';
    return 'Установить';
  }

  function clearCheckResultSoon(ms = 5000) {
    if (checkResultTimer) clearTimeout(checkResultTimer);
    checkResultTimer = setTimeout(() => {
      checkResult = null;
      checkResultTimer = null;
    }, ms);
  }

  async function loadCurrentVersion() {
    try {
      const v = await getInstalledAppVersion();
      if (v) currentVersion = v;
    } catch {
      /* ignore */
    }
  }

  async function refreshLatest(force = false) {
    if (tv) return; // Native releases already include update status and the APK URL.
    if (!currentVersion) await loadCurrentVersion();
    if (!currentVersion) return;
    latestInfo = await checkForUpdate(currentVersion, { force });
  }

  async function refreshReleases(force = false) {
    if (!currentVersion) await loadCurrentVersion();
    loading = true;
    listError = '';
    try {
      let rows = await listChannelReleases(channel, currentVersion || undefined, { force });
      if (!tv && channel === 'beta' && !hasBetaBuildForPlatform(rows)) {
        channel = 'stable';
        setUpdateChannel('stable');
        showToast('Бета-сборок пока нет — переключено на Stable', 'info');
        const [stableRows] = await Promise.all([
          listChannelReleases('stable', currentVersion || undefined, { force }),
          refreshLatest(force),
        ]);
        rows = stableRows;
      }
      releases = rows;
      if (!releases.length) {
        listError = channel === 'beta' ? 'Не удалось загрузить сборки Beta' : 'Не удалось загрузить стабильные версии с GitHub';
      }
      const prefer = (tv && releases.find(r => r.hasAsset && r.isNewer))
        || releases.find((r) => r.isCurrent && r.hasAsset)
        || releases.find((r) => r.isCurrent)
        || releases.find((r) => r.hasAsset && r.isNewer)
        || releases.find((r) => r.hasAsset)
        || releases[0]
        || null;
      // Don't offer a rollback until the viewer explicitly picks an older build.
      selectedKey = prefer && !(tv && prefer.isOlder && !prefer.isCurrent) ? releaseKey(prefer) : null;
    } catch {
      releases = [];
      selectedKey = null;
      listError = 'Ошибка загрузки версий';
    } finally {
      loading = false;
    }
  }

  async function runUpdateCheck() {
    if (checking) return;
    if (progress?.state === 'downloading' || progress?.state === 'installing') return;
    checking = true;
    checkResult = null;
    if (checkResultTimer) {
      clearTimeout(checkResultTimer);
      checkResultTimer = null;
    }
    const started = Date.now();
    try {
      await loadCurrentVersion();
      if (channel === 'stable') {
        await Promise.all([refreshLatest(true), refreshReleases(true)]);
      } else {
        latestInfo = null;
        await refreshReleases(true);
      }
      const minSpin = 700;
      const left = minSpin - (Date.now() - started);
      if (left > 0) await new Promise((r) => setTimeout(r, left));

      if (tv && listError) throw new Error(listError);
      const newer = releases.some((r) => r.isNewer && r.hasAsset)
        || (channel === 'stable' && !!latestInfo);
      checkResult = newer ? 'found' : 'none';
      if (newer) {
        const best = releases.find((r) => r.isNewer && r.hasAsset) || null;
        if (best) selectedKey = releaseKey(best);
      }
      clearCheckResultSoon(newer ? 7000 : 4500);
    } catch {
      checkResult = 'error';
      clearCheckResultSoon(5000);
    } finally {
      checking = false;
    }
  }

  function resetApk() {
    if (!tv) return;
    downloadedApkPath = null;
    pendingVersion = null;
    progress = null;
    checkResult = null;
  }

  function setChannel(next: UpdateChannel) {
    if (next === 'beta' && !isBetaChannelSupported()) return;
    if (channel === next) return;
    if (tv) {
      releases = [];
      selectedKey = null;
      latestInfo = null;
      resetApk();
    }
    channel = next;
    setUpdateChannel(next);
    checkResult = null;
    void refreshReleases();
  }

  function startDownload(rel?: AppReleaseInfo | null) {
    const target = rel ?? selected;
    if (busy) return;
    if (target && !target.hasAsset) {
      progress = {
        state: 'error',
        percent: 0,
        received: 0,
        total: 0,
        errorMessage: `Нет сборки для ${target.platformLabel || 'этой ОС'}${target.assetLabel ? ` (${target.assetLabel})` : ''}`,
        targetVersion: target.version,
      };
      return;
    }
    if (!target && channel === 'stable' && latestInfo) {
      pendingVersion = latestInfo.version;
      progress = { state: 'downloading', percent: 0, received: 0, total: 0, targetVersion: pendingVersion };
      void window.electron?.startUpdateDownload?.().catch((err) => {
        progress = {
          state: 'error', percent: 0, received: 0, total: 0,
          errorMessage: String(err), targetVersion: pendingVersion,
        };
      });
      return;
    }
    if (!target || target.isCurrent) return;
    pendingVersion = target.version;

    // Android APK (нативный плагин AnixUpdater)
    if (!hasElectron && hasNativeUpdater() && target.downloadUrl) {
      downloadedApkPath = null;
      progress = {
        state: 'downloading',
        percent: 0,
        received: 0,
        total: 0,
        targetVersion: pendingVersion,
      };
      const fileName = target.fileName || `AnixApp-${target.version}.apk`;
      void downloadApk(target.downloadUrl, fileName, (p) => {
        progress = {
          state: 'downloading',
          percent: p.percent,
          received: p.received,
          total: p.total,
          targetVersion: pendingVersion,
        };
      })
        .then((path) => {
          downloadedApkPath = path;
          progress = {
            state: 'ready',
            percent: 100,
            received: progress?.total || 0,
            total: progress?.total || 0,
            targetVersion: pendingVersion,
          };
          if (tv) void tick().then(() => {
            const button = actionsEl?.querySelector<HTMLButtonElement>('button:not(:disabled)');
            button?.focus({ preventScroll: true });
            button?.scrollIntoView({ block: 'nearest' });
          });
        })
        .catch((err) => {
          progress = {
            state: 'error',
            percent: 0,
            received: 0,
            total: 0,
            errorMessage: String(err),
            targetVersion: pendingVersion,
          };
        });
      return;
    }

    if (!hasElectron && tv) {
      showToast('Модуль обновления Android TV недоступен', 'err');
      return;
    }
    if (!hasElectron && target.downloadUrl) {
      window.open(target.downloadUrl, '_blank', 'noopener');
      return;
    }

    progress = {
      state: 'downloading',
      percent: 0,
      received: 0,
      total: 0,
      targetVersion: pendingVersion,
    };
    void window.electron?.startUpdateDownload?.({
      version: target.version,
      downloadUrl: target.downloadUrl || undefined,
      fileName: target.fileName || undefined,
    }).catch((err) => {
      progress = {
        state: 'error', percent: 0, received: 0, total: 0,
        errorMessage: String(err), targetVersion: pendingVersion,
      };
    });
  }

  function installReady() {
    if (!hasElectron && downloadedApkPath) {
      void installApk(downloadedApkPath).then((res) => {
        if (res?.needsPermission) {
          showToast('Разрешите установку для AnixApp и снова нажмите «Установить»', 'info');
        }
      }).catch((err) => {
        showToast(String(err), 'err');
      });
      return;
    }
    void window.electron?.installUpdate?.();
  }

  function onPrimary() {
    if (primaryAction.kind === 'install') installReady();
    else startDownload();
  }

  function onProgress(e: Event) {
    const detail = (e as CustomEvent<AppUpdateProgress>).detail;
    if (!detail) return;
    progress = detail;
    if (detail.targetVersion) pendingVersion = detail.targetVersion;
    if (detail.installType) installType = detail.installType;
  }

  onMount(() => {
    void (async () => {
      await loadCurrentVersion();
      void window.electron?.getLinuxInstallType?.().then((t) => { installType = t; });
      await Promise.all([refreshLatest(), refreshReleases()]);
    })();
    window.addEventListener('app-update-progress', onProgress);
  });

  onDestroy(() => {
    window.removeEventListener('app-update-progress', onProgress);
    if (checkResultTimer) clearTimeout(checkResultTimer);
  });
</script>

{#if !canUpdate}
  <div class="upd">
    <p class="upd__status">Веб-версия обновляется автоматически.</p>
  </div>
{:else}
  <div class="upd" data-tone={hero.tone}>
    <svg class="upd__logo" viewBox="0 0 136 135" aria-hidden="true" focusable="false">
      <rect width="136" height="135" rx="27" fill="#FF4040" />
      <path d={LOGO_GLYPH} fill="white" />
    </svg>

    <header class="upd__hero" aria-live="polite">
      {#key `${hero.tone}:${hero.title}`}
        <div class="upd__hero-swap" in:fade={{ duration: 240 }}>
          <h2 class="upd__title">{hero.title}</h2>
          <p class="upd__subtitle">{hero.subtitle}</p>
        </div>
      {/key}
    </header>

    <div class="upd__panel">
      {#if tv}
        <div class="upd__channels" role="group" aria-label="Канал обновлений">
          {#each channelOptions as opt (opt.value)}
            <button type="button" aria-pressed={channel === opt.value} aria-disabled={busy}
              onclick={() => { if (!busy) setChannel(opt.value as UpdateChannel); }}>
              {channel === opt.value ? '✓ ' : ''}{opt.label}
            </button>
          {/each}
        </div>
      {:else}
        <UiV2Select
          label="Канал"
          options={channelOptions}
          value={channel}
          disabled={busy}
          onChange={(v) => {
            if (v === 'stable' || v === 'beta') setChannel(v);
          }}
        />
      {/if}

      {#if loading && !releases.length}
        <p class="upd__panel-status">Загрузка версий…</p>
      {:else if listError && !releases.length}
        <p class="upd__panel-status">{listError}</p>
      {:else}
        <UiV2Select
          label="Сборка"
          listPlacement={tv ? 'inline' : undefined}
          onChange={resetApk}
          placeholder={loading ? 'Загрузка…' : 'Выберите версию'}
          options={versionOptions}
          bind:value={selectedKey}
          disabled={busy || !releases.length || (tv && versionOptions.every(o => o.disabled))}
        />
      {/if}

      {#if !betaAvailable}
        <p class="upd__note">Beta доступна только на Windows.</p>
      {/if}
    </div>

    {#if progress?.state === 'downloading'}
      <div class="upd__progress" role="status" aria-live="polite">
        <div class="upd__bar" aria-hidden="true">
          <span class="upd__bar-fill" style={`width:${downloadPercent}%`}></span>
        </div>
      </div>
    {/if}

    <div class="upd__actions" bind:this={actionsEl}>
      {#if progress?.state === 'ready'}
        <UiV2Button
          label={installLabel()}
          size="md"
          variant="primary"
          block
          onclick={installReady}
        />
      {:else if primaryAction.enabled}
        <UiV2Button
          label={busy && progress?.state === 'downloading' ? 'Скачивание…' : primaryAction.label}
          size="md"
          variant="primary"
          block
          disabled={busy}
          onclick={onPrimary}
        />
        <UiV2Button
          label={checking ? 'Проверка…' : 'Проверить обновления'}
          size="md"
          variant="chrome"
          block
          disabled={busy}
          onclick={() => { void runUpdateCheck(); }}
        />
      {:else}
        <UiV2Button
          label={checking ? 'Проверка…' : 'Проверить обновления'}
          size="md"
          variant="primary"
          block
          disabled={busy}
          onclick={() => { void runUpdateCheck(); }}
        />
      {/if}
    </div>

    <p class="upd__footer">
      Версия {currentVersion || '—'}
      {#if channel === 'beta'}
        · Beta
      {:else}
        · Stable
      {/if}
    </p>
  </div>
{/if}

<style>
  .upd {
    --upd-accent: #ff4040;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 0.85rem;
    min-height: 0;
    padding: 0.85rem 1rem 1.15rem;
    isolation: isolate;
  }

  .upd__logo {
    display: block;
    flex-shrink: 0;
    width: 5.5rem;
    height: auto;
    margin: 1.85rem 0 1.5rem;
    pointer-events: none;
  }

  .upd__hero {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.35rem;
    max-width: 22rem;
    min-height: 0;
  }

  .upd__hero-swap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
    text-align: center;
    width: 100%;
  }

  .upd__title {
    margin: 0;
    font-size: 1.45rem;
    font-weight: 750;
    letter-spacing: -0.03em;
    line-height: 1.2;
    color: var(--uikit-v2-text, #fff);
    transition: color 0.28s ease;
  }

  .upd__subtitle {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.45;
    color: var(--uikit-v2-muted, #9ca3af);
    transition: color 0.28s ease;
  }

  .upd[data-tone='error'] .upd__subtitle {
    color: color-mix(in srgb, #f87171 85%, var(--uikit-v2-muted, #9ca3af));
  }

  .upd[data-tone='checking'] .upd__subtitle {
    color: color-mix(in srgb, var(--upd-accent) 55%, var(--uikit-v2-muted, #9ca3af));
  }

  .upd[data-tone='update'] .upd__subtitle,
  .upd[data-tone='ready'] .upd__subtitle {
    color: color-mix(in srgb, var(--upd-accent) 40%, var(--uikit-v2-muted, #9ca3af));
  }

  .upd__channels {
    display: flex;
    gap: 0.75rem;
  }

  .upd__channels button {
    flex: 1;
    color: inherit;
    font: inherit;
    border-radius: 0.6rem;
    border: 1px solid transparent;
    padding: 0.75rem;
    background: var(--uiv2-chrome-bg);
  }

  .upd__channels button[aria-pressed="true"] {
    background: color-mix(in srgb, var(--uikit-v2-accent) 28%, var(--uiv2-chrome-bg));
    border-color: var(--uikit-v2-accent);
  }

  .upd__channels button:focus {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  .upd__panel {
    width: min(100%, 22rem);
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    text-align: left;
    margin-top: 0.35rem;
    transition: opacity 0.28s ease;
  }

  .upd__panel-status,
  .upd__note,
  .upd__status {
    margin: 0;
    font-size: 0.82rem;
    line-height: 1.4;
    color: var(--uikit-v2-muted, #9ca3af);
  }

  .upd__progress {
    width: min(100%, 22rem);
  }

  .upd__bar {
    height: 0.35rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--uikit-v2-text, #fff) 12%, transparent);
    overflow: hidden;
  }

  .upd__bar-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, #ff5a5a, var(--upd-accent));
    transition: width 0.2s ease;
  }

  .upd__actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.55rem;
    width: min(100%, 22rem);
    margin-top: 0.15rem;
  }

  .upd__footer {
    margin: auto 0 0;
    padding-top: 1.25rem;
    font-size: 0.75rem;
    letter-spacing: 0.01em;
    color: color-mix(in srgb, var(--uikit-v2-muted, #9ca3af) 80%, transparent);
  }

</style>
