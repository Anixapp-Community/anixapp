<script lang="ts">
  import { onMount } from 'svelte';
  import UiV2EndpointSelect from '../../../components/uikit-v2/UiV2EndpointSelect.svelte';
  import UiV2SettingsToggle from '../../../components/uikit-v2/UiV2SettingsToggle.svelte';
  import UiV2SettingsRow from '../../../components/uikit-v2/UiV2SettingsRow.svelte';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import { authReady, isAuthenticated } from '../../../stores/auth';
  import { showToast } from '../../../stores/toast';
  import {
    anixappProxySettings,
    fetchAnixAppProxyStatus,
    hasAnixAppProxyRoute,
    isWebPlatform,
    requestAnixAppProxyRotation,
    resetLegacyAnixartProxyEndpoint,
    updateAnixAppProxySettings,
    type AnixAppProxyRemoteStatus,
  } from '../../../services/anixapp-proxy';

  let remoteStatus = $state<AnixAppProxyRemoteStatus | null>(null);
  let statusLoading = $state(false);
  let rotating = $state(false);
  const webPlatform = isWebPlatform();
  const guest = $derived($authReady && !$isAuthenticated);
  const proxySources = $derived(webPlatform || $anixappProxySettings.proxySources);
  const checkStatus = $derived($anixappProxySettings.enabled && proxySources && !guest);
  const serverDisabled = $derived(remoteStatus?.enabled === false || remoteStatus?.allowSources === false);
  const switchDisabled = $derived(!checkStatus || rotating || statusLoading || !!remoteStatus?.blocked
    || serverDisabled || remoteStatus?.authenticated === false);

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
    if (switchDisabled) return;
    rotating = true;
    try {
      const rotation = await requestAnixAppProxyRotation('manual-switch');
      if (!checkStatus) return;
      await refreshStatus();
      if (!rotation) {
        showToast('Не удалось сменить узел', 'err');
      } else if (rotation.result && checkStatus && hasAnixAppProxyRoute(remoteStatus)) {
        showToast({
          changed: 'Узел изменён',
          renewed: 'Сессия на текущем узле обновлена',
          assigned: 'Узел назначен',
        }[rotation.result]);
      }
    } finally {
      rotating = false;
    }
  }

  onMount(() => {
    void resetLegacyAnixartProxyEndpoint();
  });

  $effect(() => {
    if (checkStatus) void refreshStatus();
    else remoteStatus = null;
  });

  const statusLine = $derived.by(() => {
    if (!$anixappProxySettings.enabled) return 'Выключен — прямое соединение';
    if (!proxySources) return $anixappProxySettings.proxyImages
      ? 'Только обложки — видео загружается напрямую' : 'Прокси не используется';
    if (guest) return 'Войдите в аккаунт, чтобы использовать прокси';
    if (statusLoading) return 'Проверка AnixApp Proxy…';
    if (!remoteStatus?.ok) return 'Сервер прокси временно недоступен';
    if (remoteStatus.blocked) return 'Доступ ограничен администратором';
    if (serverDisabled) return 'Отключён на сервере';
    if (remoteStatus.authenticated === false) return 'Не удалось подтвердить вход в аккаунт';
    if (!remoteStatus.poolReady) return 'Нет доступных узлов';
    if (!hasAnixAppProxyRoute(remoteStatus)) return 'Узел не назначен';
    const node = remoteStatus.assignedNode;
    const nodeText = [node.country, node.latencyMs != null ? `${node.latencyMs} мс` : null].filter(Boolean).join(' · ');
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
          Для просмотра нужен вход. Совместимые CDN, включая AniLibria, загружаются напрямую. При ошибке подключения плеер пробует прокси.
        </p>
        <div class="uiv2-settings__group">
          <UiV2SettingsRow title="Текущий узел" desc={statusLine}>
            <UiV2Button
              label={rotating ? 'Смена…' : 'Сменить сервер'}
              variant="chrome"
              size="sm"
              disabled={switchDisabled}
              onclick={() => void switchProxyServer()}
            />
          </UiV2SettingsRow>
        </div>
      </section>
    {:else}
      <section class="uiv2-settings__block">
        <h3 class="uiv2-settings__title">AnixApp Proxy</h3>
        <p class="uiv2-settings__desc">
          Для просмотра через прокси нужен вход. Совместимые CDN плеер сначала открывает напрямую. Скачивание серий всегда идёт напрямую.
        </p>

        <div class="uiv2-settings__group">
          <UiV2SettingsToggle
            label="Включить AnixApp Proxy"
            description={statusLine}
            checked={$anixappProxySettings.enabled}
            onChange={(checked) => {
              void updateAnixAppProxySettings({ enabled: checked });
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

            {#if proxySources}
              <UiV2SettingsRow title="Текущий узел" desc={statusLine}>
                <UiV2Button
                  label={rotating ? 'Смена…' : 'Сменить сервер'}
                  variant="chrome"
                  size="sm"
                  disabled={switchDisabled}
                  onclick={() => void switchProxyServer()}
                />
              </UiV2SettingsRow>
            {/if}
          {/if}
        </div>
      </section>
    {/if}
  {/if}
</div>
