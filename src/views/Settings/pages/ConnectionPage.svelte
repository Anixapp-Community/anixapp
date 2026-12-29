<script lang="ts">
  import { onMount } from 'svelte';
  import UiV2EndpointSelect from '../../../components/uikit-v2/UiV2EndpointSelect.svelte';
  import UiV2SettingsToggle from '../../../components/uikit-v2/UiV2SettingsToggle.svelte';
  import UiV2SettingsRow from '../../../components/uikit-v2/UiV2SettingsRow.svelte';
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import { authReady, isAuthenticated } from '../../../stores/auth';
  import { showToast } from '../../../stores/toast';
  import { proxyStatus, refreshProxyStatus } from '../../../stores/proxy-status';
  import { sessionGeneration } from '../../../services/app-session';
  import {
    anixappProxySettings,
    hasAnixAppProxyRoute,
    isWebPlatform,
    requestAnixAppProxyRotation,
    resetLegacyAnixartProxyEndpoint,
    updateAnixAppProxySettings,
  } from '../../../services/anixapp-proxy';

  const remoteStatus = $derived($proxyStatus.status);
  const statusLoading = $derived($proxyStatus.loading);
  const loginRejected = $derived($proxyStatus.rejected || remoteStatus?.authenticated === false);
  let expired = $state(false);
  let rotating = $state(false);
  const webPlatform = isWebPlatform();
  const guest = $derived($authReady && !$isAuthenticated);
  const proxySources = $derived(webPlatform || $anixappProxySettings.proxySources);
  const checkStatus = $derived($anixappProxySettings.enabled && proxySources && $authReady && $isAuthenticated);
  const serverDisabled = $derived(remoteStatus?.enabled === false || remoteStatus?.allowSources === false);
  const switchDisabled = $derived(!checkStatus || rotating || statusLoading || !!remoteStatus?.blocked
    || !remoteStatus?.ok || expired || serverDisabled || loginRejected);

  function onEndpointChange() {
    window.dispatchEvent(new CustomEvent('anix:offline'));
  }

  async function switchProxyServer() {
    if (switchDisabled) return;
    const generation = sessionGeneration();
    rotating = true;
    try {
      const rotation = await requestAnixAppProxyRotation('manual-switch');
      if (!checkStatus || generation !== sessionGeneration()) return;
      await refreshProxyStatus('rotation');
      if (!checkStatus || generation !== sessionGeneration()) return;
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
    if (checkStatus) void refreshProxyStatus();
  });

  // A snapshot is no longer evidence of a current assignment after the server TTL.
  // Expire the label instead of polling an idle settings tab.
  $effect(() => {
    expired = false;
    if (!checkStatus || !remoteStatus?.ok) return;
    const timer = setTimeout(() => { expired = true; }, 5 * 60_000);
    return () => clearTimeout(timer);
  });

  const statusLine = $derived.by(() => {
    if (!$anixappProxySettings.enabled) return 'Выключен — прямое соединение';
    if (!proxySources) return $anixappProxySettings.proxyImages
      ? 'Только обложки — видео загружается напрямую' : 'Прокси не используется';
    if (guest) return 'Войдите в аккаунт, чтобы использовать прокси';
    if (!$authReady || statusLoading) return 'Проверка AnixApp Proxy…';
    if (expired) return 'Данные об узле устарели';
    if (loginRejected) return 'Не удалось подтвердить вход в аккаунт';
    if (!remoteStatus?.ok) return 'Сервер прокси временно недоступен';
    if (remoteStatus.blocked) return 'Доступ ограничен администратором';
    if (serverDisabled) return 'Отключён на сервере';
    if (!remoteStatus.poolReady) return 'Нет доступных узлов';
    if (!hasAnixAppProxyRoute(remoteStatus)) return 'Узел не назначен';
    const { backend, nodeRef, country, latencyMs } = remoteStatus.assignedNode;
    const kind = backend === 'relay' ? 'Relay' : backend === 'vless' ? 'VLESS' : null;
    const code = typeof nodeRef === 'string' && /^[A-F0-9]{8}$/.test(nodeRef) ? `#${nodeRef}` : null;
    const label = [kind, code].filter(Boolean).join(' ');
    return [label || 'Узел назначен', country, latencyMs != null ? `${latencyMs} мс` : null].filter(Boolean).join(' · ');
  });

  const poolLine = $derived.by(() => {
    if (!checkStatus || expired || !remoteStatus?.ok || serverDisabled || remoteStatus.blocked || loginRejected) return '';
    const { healthyNodes, poolSize } = remoteStatus;
    if (!Number.isSafeInteger(poolSize) || poolSize <= 0 || !Number.isSafeInteger(healthyNodes)
      || healthyNodes < 0 || healthyNodes > poolSize) return '';
    return `Доступно: ${healthyNodes} из ${poolSize}`;
  });
</script>

{#snippet proxyRoute()}
  <UiV2SettingsRow title="Текущий узел" desc={statusLine}>
    <UiV2Button
      label={rotating ? 'Смена…' : 'Сменить сервер'}
      variant="chrome"
      size="sm"
      disabled={switchDisabled}
      onclick={() => void switchProxyServer()}
    />
  </UiV2SettingsRow>
  {#if checkStatus}
    <UiV2SettingsRow title={poolLine ? 'Пул узлов' : 'Проверка соединения'} desc={poolLine}>
      <UiV2Button label="Проверить" variant="ghost" size="sm" disabled={rotating || statusLoading}
        title="Обновить статус без смены узла" onclick={() => void refreshProxyStatus()} />
    </UiV2SettingsRow>
  {/if}
{/snippet}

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
          {@render proxyRoute()}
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
              {@render proxyRoute()}
            {/if}
          {/if}
        </div>
      </section>
    {/if}
  {/if}
</div>
