<script lang="ts">
  import { onMount } from 'svelte';
  import UiV2EndpointSelect from '../../../components/uikit-v2/UiV2EndpointSelect.svelte';
  import UiV2SettingsToggle from '../../../components/uikit-v2/UiV2SettingsToggle.svelte';
  import UiV2SettingsRow from '../../../components/uikit-v2/UiV2SettingsRow.svelte';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import {
    anixappProxySettings,
    fetchAnixAppProxyStatus,
    isWebPlatform,
    resetLegacyAnixartProxyEndpoint,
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
    void resetLegacyAnixartProxyEndpoint();
    void refreshStatus();
  });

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
  {:else}
    <section class="uiv2-settings__block">
      <h3 class="uiv2-settings__title">Сервер API</h3>
      <p class="uiv2-settings__desc">
        Через какой адрес приложение обращается к Anixart. Запросы к API Anixart всегда отправляются напрямую ради безопасности токенов и аккаунта.
      </p>
      <UiV2EndpointSelect appearance="row" label="API-эндпоинт" onChange={onEndpointChange} />
    </section>
    {#if webPlatform}
      <section class="uiv2-settings__block">
        <h3 class="uiv2-settings__title">AnixApp Proxy</h3>
        <p class="uiv2-settings__desc">
          В веб-версии источники видео и обложки (при сбое прямой загрузки) автоматически работают через пул узлов AnixApp с автопереключением при сбоях. Запросы к API Anixart идут напрямую ради безопасности аккаунта.
        </p>
        <div class="uiv2-settings__group">
          <UiV2SettingsRow title="Текущий узел" desc={statusLine}>
            <UiV2Button
              label={rotating ? 'Смена…' : 'Сменить сервер'}
              variant="chrome"
              size="sm"
              disabled={rotating}
              onclick={() => void switchProxyServer()}
            />
          </UiV2SettingsRow>
        </div>
      </section>
    {:else}
      <section class="uiv2-settings__block">
        <h3 class="uiv2-settings__title">AnixApp Proxy</h3>
        <p class="uiv2-settings__desc">
          Маршрутизация источников видео и обложек через распределённый пул узлов AnixApp с автопереключением при сбоях.
        </p>

        <div class="uiv2-settings__group">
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
              description="Проксировать резолв и видеопотоки источников через пул AnixApp"
              checked={$anixappProxySettings.proxySources}
              onChange={(checked) => {
                void updateAnixAppProxySettings({ proxySources: checked });
              }}
            />

            <UiV2SettingsToggle
              label="Обложки"
              description="Загружать обложки и постеры через пул AnixApp при сбое прямой загрузки"
              checked={Boolean($anixappProxySettings.proxyImages)}
              onChange={(checked) => {
                void updateAnixAppProxySettings({ proxyImages: checked });
              }}
            />

            <UiV2SettingsRow title="Текущий узел" desc={statusLine}>
              <UiV2Button
                label={rotating ? 'Смена…' : 'Сменить сервер'}
                variant="chrome"
                size="sm"
                disabled={rotating}
                onclick={() => void switchProxyServer()}
              />
            </UiV2SettingsRow>
          {/if}
        </div>
      </section>
    {/if}
  {/if}
</div>
