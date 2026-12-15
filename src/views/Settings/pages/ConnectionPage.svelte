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
      <h3 class="uiv2-settings__title">AnixApp Proxy</h3>
      <p class="uiv2-settings__desc">
        В веб-версии источники и API Anixart автоматически работают через VLESS-пул с автопереключением при сбоях.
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
</div>
