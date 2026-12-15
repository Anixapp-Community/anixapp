<script lang="ts">
  import { onMount } from 'svelte';
  import UiV2EndpointSelect from '../../../components/uikit-v2/UiV2EndpointSelect.svelte';
  import UiV2SettingsToggle from '../../../components/uikit-v2/UiV2SettingsToggle.svelte';
  import {
    anixappProxySettings,
    fetchAnixAppProxyStatus,
    isWebPlatform,
    rotateAnixAppProxyNode,
    updateAnixAppProxySettings,
    type AnixAppProxyRemoteStatus,
  } from '../../../services/anixapp-proxy';

  let remoteStatus = $state<AnixAppProxyRemoteStatus | null>(null);
  let statusLoading = $state(false);
  let rotating = $state(false);
  const webPlatform = isWebPlatform();

  function onEndpointChange() {
    window.dispatchEvent(new CustomEvent('anix:offline'));
  }

  async function refreshStatus() {
    statusLoading = true;
    try {
      remoteStatus = await fetchAnixAppProxyStatus();
    } finally {
      statusLoading = false;
    }
  }

  async function switchProxyServer() {
    rotating = true;
    try {
      await rotateAnixAppProxyNode('manual-switch');
      await refreshStatus();
    } finally {
      rotating = false;
    }
  }

  onMount(() => {
    void refreshStatus();
  });

  const statusTone = $derived<'ok' | 'warn' | 'off'>(
    !$anixappProxySettings.enabled
      ? 'off'
      : statusLoading && !remoteStatus
        ? 'warn'
        : remoteStatus?.enabled && remoteStatus.poolReady
          ? 'ok'
          : 'warn',
  );

  const statusLine = $derived.by(() => {
    if (!$anixappProxySettings.enabled) return 'Выключен — прямое соединение';
    if (statusLoading && !remoteStatus) return 'Подключение к AnixApp Proxy…';
    if (!remoteStatus) return 'Сервер прокси временно недоступен';
    if (remoteStatus.blocked) return 'Доступ ограничен администратором';
    if (!remoteStatus.enabled) return 'Отключён на сервере';
    const node = remoteStatus.assignedNode;
    const nodeText = node
      ? [node.country, node.latencyMs ? `${node.latencyMs} мс` : null].filter(Boolean).join(' · ')
      : null;
    const poolText = remoteStatus.poolSize > 0 ? `${remoteStatus.healthyNodes}/${remoteStatus.poolSize} узлов` : null;
    return ['Активен', nodeText, poolText].filter(Boolean).join(' · ');
  });
</script>

<div class="uiv2-settings">
  {#if typeof window !== 'undefined' && typeof window.anixApi === 'undefined'}
    <p class="uiv2-settings__status">Подключение к Anixart недоступно в этой сборке.</p>
  {:else if webPlatform}
    <section class="uiv2-settings__block">
      <h3 class="uiv2-settings__title">Соединение</h3>
      <p class="uiv2-settings__desc">
        В веб-версии источники и API Anixart автоматически работают через AnixApp Proxy с автопереключением при сбоях.
      </p>
      <div class="proxy-status-card">
        <div class="proxy-status-card__info">
          <div class="proxy-status-card__head">
            <span class="proxy-status-card__dot proxy-status-card__dot--{statusTone}" aria-hidden="true"></span>
            <span class="proxy-status-card__title">AnixApp Proxy</span>
            {#if remoteStatus?.assignedNode?.country}
              <span class="proxy-status-card__pill">{remoteStatus.assignedNode.country}</span>
            {/if}
          </div>
          <span class="proxy-status-card__meta">{statusLine}</span>
        </div>
        <button
          type="button"
          class="proxy-status-card__btn"
          class:proxy-status-card__btn--spinning={rotating}
          disabled={rotating}
          onclick={() => void switchProxyServer()}
        >
          <svg class="proxy-status-card__icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
            <path d="M16 16h5v5" />
          </svg>
          <span>{rotating ? 'Смена…' : 'Сменить сервер'}</span>
        </button>
      </div>
    </section>
  {:else}
    <section class="uiv2-settings__block">
      <h3 class="uiv2-settings__title">Сервер API</h3>
      <p class="uiv2-settings__desc">
        {#if $anixappProxySettings.enabled && $anixappProxySettings.proxyAnixartApi}
          Все запросы к API Anixart сейчас направляются через AnixApp Proxy ({statusLine}).
        {:else}
          Через какой адрес приложение обращается к Anixart. Если записи и серии не грузятся — попробуйте другой сервер
          или включите AnixApp Proxy ниже.
        {/if}
      </p>
      {#if !($anixappProxySettings.enabled && $anixappProxySettings.proxyAnixartApi)}
        <UiV2EndpointSelect appearance="row" label="API-эндпоинт" onChange={onEndpointChange} />
      {/if}
    </section>

    <section class="uiv2-settings__block">
      <h3 class="uiv2-settings__title">AnixApp Proxy</h3>
      <p class="uiv2-settings__desc">
        Маршрутизация видео-источников и API через распределённый VLESS-пул AnixApp с автопереключением при сбоях.
      </p>

      <div class="uiv2-settings__stack">
        <UiV2SettingsToggle
          label="Включить AnixApp Proxy"
          description={statusLine}
          checked={$anixappProxySettings.enabled}
          onChange={(checked) => {
            void updateAnixAppProxySettings({ enabled: checked }).then(() => {
              if (checked) void refreshStatus();
            });
          }}
        />

        {#if $anixappProxySettings.enabled}
          <UiV2SettingsToggle
            label="Источники видео"
            description="Проксировать резолв и видеопотоки источников через VLESS-пул AnixApp"
            checked={$anixappProxySettings.proxySources}
            onChange={(checked) => {
              void updateAnixAppProxySettings({ proxySources: checked });
            }}
          />

          <UiV2SettingsToggle
            label="Весь API Anixart"
            description="Направлять запросы каталога, профиля и комментариев Anixart через AnixApp Proxy"
            checked={$anixappProxySettings.proxyAnixartApi}
            onChange={(checked) => {
              void updateAnixAppProxySettings({ proxyAnixartApi: checked });
            }}
          />

          <div class="proxy-status-card proxy-status-card--compact">
            <div class="proxy-status-card__info">
              <div class="proxy-status-card__head">
                <span class="proxy-status-card__dot proxy-status-card__dot--{statusTone}" aria-hidden="true"></span>
                <span class="proxy-status-card__title">Текущий узел</span>
                {#if remoteStatus?.assignedNode?.country}
                  <span class="proxy-status-card__pill">{remoteStatus.assignedNode.country}</span>
                {/if}
              </div>
              <span class="proxy-status-card__meta">{statusLine}</span>
            </div>
            <button
              type="button"
              class="proxy-status-card__btn"
              class:proxy-status-card__btn--spinning={rotating}
              disabled={rotating}
              onclick={() => void switchProxyServer()}
            >
              <svg class="proxy-status-card__icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              <span>{rotating ? 'Смена…' : 'Сменить сервер'}</span>
            </button>
          </div>
        {/if}
      </div>
    </section>
  {/if}
</div>

<style>
  .proxy-status-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding: 14px 16px;
    border-radius: 14px;
    background: var(--uiv2-chrome-bg, rgba(255, 255, 255, 0.04));
  }

  .proxy-status-card--compact {
    padding: 12px 14px;
  }

  .proxy-status-card__info {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .proxy-status-card__head {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .proxy-status-card__dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .proxy-status-card__dot--ok {
    background: #22c55e;
    box-shadow: 0 0 8px rgba(34, 197, 94, 0.55);
  }

  .proxy-status-card__dot--warn {
    background: #f59e0b;
    box-shadow: 0 0 8px rgba(245, 158, 11, 0.45);
  }

  .proxy-status-card__dot--off {
    background: rgba(255, 255, 255, 0.28);
  }

  .proxy-status-card__title {
    font-size: 0.94rem;
    font-weight: 600;
    color: var(--uikit-v2-text, #fff);
  }

  .proxy-status-card__pill {
    padding: 2px 7px;
    border-radius: 6px;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    background: color-mix(in srgb, var(--uikit-v2-accent, #3b82f6) 18%, transparent);
    color: var(--uikit-v2-accent, #60a5fa);
  }

  .proxy-status-card__meta {
    font-size: 0.8rem;
    color: var(--uiv2-fg-muted, rgba(255, 255, 255, 0.58));
  }

  .proxy-status-card__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: 10px;
    background: color-mix(in srgb, var(--uikit-v2-text, #fff) 9%, transparent);
    color: var(--uikit-v2-text, #fff);
    font: inherit;
    font-size: 0.84rem;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.16s ease, transform 0.14s ease, opacity 0.16s ease;
  }

  .proxy-status-card__btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--uikit-v2-text, #fff) 15%, transparent);
  }

  .proxy-status-card__btn:active:not(:disabled) {
    transform: scale(0.96);
  }

  .proxy-status-card__btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .proxy-status-card__btn--spinning .proxy-status-card__icon {
    animation: proxy-spin 0.8s linear infinite;
  }

  @keyframes proxy-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
