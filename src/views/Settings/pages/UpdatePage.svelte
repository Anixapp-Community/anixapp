<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { fade } from 'svelte/transition';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import UiV2Select, { type UiV2SelectOption } from '../../../components/uikit-v2/UiV2Select.svelte';
  import {
    setUpdateChannel, platformDisplayLabel, type AppReleaseInfo, type UpdateChannel,
  } from '../../../services/update-checker';
  import {
    availableUpdate, canUpdateApp, checkAppUpdates, downloadUpdate, installUpdate,
    resetUpdateTransfer, updateCatalog, updatePercent, updateTransfer,
  } from '../../../stores/app-updates';
  import { isTvMode } from '../../../platform/tv';

  const tv = isTvMode();
  const canUpdate = canUpdateApp();
  const channel = $derived($updateCatalog.channel);
  const currentVersion = $derived($updateCatalog.currentVersion);
  const releases = $derived($updateCatalog.releases);
  const checking = $derived($updateCatalog.checking);
  const progress = $derived($updateTransfer?.progress);
  const pendingVersion = $derived($updateTransfer?.release.version);
  const busy = $derived(progress?.state === 'downloading' || progress?.state === 'installing');
  const ready = $derived(progress?.state === 'ready' || progress?.state === 'install-error');
  let installType = $state<string | null>(null);
  let chosen = $state<string | null>(null);
  let actionsEl = $state<HTMLDivElement | null>(null);

  const LOGO_GLYPH =
    'M68.1225 35.5084C72.1899 35.5894 76.5035 38.7608 76.5035 43.99V88.0528L76.5002 88.3247C76.4329 91.1272 75.3246 93.7496 73.6198 95.7202C71.8547 97.7602 69.0703 99.5 65.6073 99.5H59.4963V43.99C59.4964 38.7607 63.8102 35.5894 67.8775 35.5084L68 35.506L68.1225 35.5084ZM92.5149 39.077C97.2901 32.3982 108 35.6625 108 43.99V88.0528L107.996 88.3469C107.84 94.503 102.778 99.5 96.5023 99.5H78.8332V43.8806L84.5549 43.5178C87.6244 43.3231 90.504 41.8895 92.5149 39.077ZM28 43.99C28.0001 35.6625 38.71 32.3982 43.4852 39.077C45.4958 41.8895 48.3754 43.3231 51.4449 43.5178L57.1665 43.8806V99.4844H39.5004C33.1525 99.4844 28.0001 94.3699 28 88.0528V43.99ZM100.925 43.9839C100.925 42.5823 99.1596 42.0099 98.3233 43.0852L98.2842 43.1379C95.1772 47.4842 90.677 49.903 85.9091 50.4435V92.473H96.5031C98.936 92.473 100.925 90.496 100.925 88.0511V43.9839ZM37.7171 43.1379C36.8981 41.9923 35.0757 42.5601 35.0757 43.9839V88.0511L35.0773 88.1653C35.1382 90.5529 37.1024 92.4579 39.5012 92.4579H50.0921V50.4435C45.4034 49.912 40.9734 47.5641 37.8729 43.3528L37.7171 43.1379ZM68.0004 42.5268C67.2425 42.5511 66.572 43.1113 66.572 43.9839V92.3115C67.1918 92.1028 67.7714 91.6982 68.2541 91.1403C68.9814 90.2994 69.4292 89.1729 69.4293 88.0511V43.9839C69.4292 43.1111 68.7586 42.5509 68.0004 42.5268Z';

  const selected = $derived($updateTransfer?.release
    ?? releases.find(r => releaseKey(r) === chosen)
    ?? $availableUpdate
    ?? releases.find(r => r.isCurrent)
    ?? null);
  const selectedKey = $derived(selected ? releaseKey(selected) : null);
  const channelOptions: UiV2SelectOption[] = [
    { value: 'stable', label: 'Stable', desc: 'Релизы GitHub anixapp' },
    { value: 'beta', label: 'Beta', desc: `Сборки для ${platformDisplayLabel()} с anixapp.com` },
  ];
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
  const downloadPercent = $derived(progress ? updatePercent(progress) : 0);

  const hero = $derived.by(() => {
    const state = progress?.state;
    if (checking && !progress) {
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
    if (state === 'install-error') {
      return {
        title: 'Не удалось установить обновление',
        subtitle: progress?.errorMessage || 'Попробуйте запустить установщик ещё раз.',
        tone: 'error' as const,
      };
    }
    if (ready) {
      return {
        title: 'Готово к установке',
        subtitle: pendingVersion
          ? `Сборка v${pendingVersion} скачана. Можно установить.`
          : 'Сборка скачана. Можно установить.',
        tone: 'ready' as const,
      };
    }
    if (state === 'error') {
      return {
        title: 'Не удалось обновить',
        subtitle: progress?.errorMessage || 'Попробуйте ещё раз или выберите другую сборку.',
        tone: 'error' as const,
      };
    }
    if ($updateCatalog.failed) {
      return {
        title: 'Проверка не удалась',
        subtitle: 'Не удалось связаться с сервером обновлений. Попробуйте позже.',
        tone: 'error' as const,
      };
    }
    if (selected?.isNewer) {
      return {
        title: 'Доступно обновление',
        subtitle: `Можно установить v${selected.version}. Текущая — v${currentVersion}.`,
        tone: 'update' as const,
      };
    }
    if (!releases.some(r => r.hasAsset)) {
      return {
        title: 'Нет доступных сборок',
        subtitle: `В этом канале нет сборок для ${platformDisplayLabel()}.`,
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

  const canDownload = $derived(!!selected?.hasAsset && !selected.isCurrent);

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

  function setChannel(next: UpdateChannel) {
    if (busy || next === channel) return;
    chosen = null;
    setUpdateChannel(next);
  }

  function selectBuild(key: string) {
    if (busy || key === selectedKey) return;
    resetUpdateTransfer();
    chosen = key;
  }

  function runUpdateCheck() {
    if (busy || checking) return;
    resetUpdateTransfer();
    chosen = null;
    void checkAppUpdates(true);
  }

  async function startDownload() {
    if (!selected || busy) return;
    await downloadUpdate(selected);
    if (tv && ready) {
      await tick();
      const button = actionsEl?.querySelector<HTMLButtonElement>('button:not(:disabled)');
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: 'nearest' });
    }
  }

  onMount(() => {
    void checkAppUpdates();
    void window.electron?.getLinuxInstallType?.().then(t => { installType = t; }).catch(() => {});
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

      {#if checking && !releases.length}
        <p class="upd__panel-status">Загрузка версий…</p>
      {:else if releases.length}
        <UiV2Select
          label="Сборка"
          listPlacement={tv ? 'inline' : undefined}
          onChange={selectBuild}
          placeholder="Выберите версию"
          options={versionOptions}
          value={selectedKey}
          disabled={busy || !releases.length || (tv && versionOptions.every(o => o.disabled))}
        />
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
      {#if ready}
        <UiV2Button label={installLabel()} size="md" variant="primary" block onclick={() => void installUpdate()} />
      {:else}
        {#if canDownload}
          <UiV2Button
            label={busy ? 'Обновление…' : selected?.isOlder ? 'Откатить' : 'Обновить'}
            size="md" variant="primary" block disabled={busy || checking}
            onclick={() => void startDownload()}
          />
        {/if}
        <UiV2Button
          label={checking ? 'Проверка…' : 'Проверить обновления'}
          size="md" variant={canDownload ? 'chrome' : 'primary'} block disabled={busy || checking}
          onclick={runUpdateCheck}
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
