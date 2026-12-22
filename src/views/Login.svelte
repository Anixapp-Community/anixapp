<script lang="ts">
  import { tick, onMount } from 'svelte';
  import UiV2OutlinedField from '../components/uikit-v2/UiV2OutlinedField.svelte';
  import OAuthBrandIcon from '../components/OAuthBrandIcon.svelte';
  import AuthCoverGrid from '../components/AuthCoverGrid.svelte';
  import type { AuthCodeResult, OAuthSignInResult } from '../types/api';
  import {
    iconArrowLeft,
    iconExternalLink,
    iconMail,
    iconQrCode,
    iconRefreshCw,
  } from '../components/icons';
  import ConnectionBanner from '../components/ConnectionBanner.svelte';
  import TopSnowfall from '../components/TopSnowfall.svelte';
  import UiV2Tooltip from '../components/uikit-v2/UiV2Tooltip.svelte';
  import AnixappTermsModal, { isAnixappAboutHidden } from '../components/AnixappTermsModal.svelte';
  import { isTvMode } from '../platform/tv';
  import { setInputMode } from '../stores/input-mode';
  import { focusElement } from '../utils/spatial-nav';
  import { anixartQrLoginSvg } from '../utils/anixart-qr-login';
  import { formatAnixError } from '../native/anix-errors';
  import {
    isNativeOAuthAvailable,
    startWebOAuth,
    cancelWebOAuth,
    type OAuthProvider,
  } from '../native/anix-oauth';

  const ANIXART_TERMS_URL = 'https://anixart-app.com/terms';
  const ANIXART_PRIVACY_URL = 'https://anixart-app.com/privacy';

  let anixappTermsOpen = $state(false);
  let anixappLegalStart = $state<'about' | 'terms'>('about');
  let anixappLegalOfferDontShow = $state(true);

  function openAnixappLegal(opts?: { step?: 'about' | 'terms'; offerDontShow?: boolean }) {
    anixappLegalStart = opts?.step ?? 'about';
    anixappLegalOfferDontShow = opts?.offerDontShow ?? true;
    anixappTermsOpen = true;
  }

  function openLegalUrl(url: string) {
    if (window.electron?.openExternal) {
      window.electron.openExternal(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  interface Props {
    onSuccess: () => void;
    /** Вернуться без входа (гость) */
    onDismiss?: () => void;
    /** Показать «Продолжить без входа» / «Пропустить» */
    allowGuest?: boolean;
    /** Оставлено для обратной совместимости (всегда полная страница) */
    overlay?: boolean;
    onConnectionRetry?: () => void | Promise<void>;
  }

  let { onSuccess, onDismiss, allowGuest = false, onConnectionRetry }: Props = $props();

  const tv = isTvMode();
  const isElectron = typeof window !== 'undefined' && !!window.electron;
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  const hasNativeOAuth = isElectron || isNativeOAuthAvailable();
  const hasWindowApi = typeof window !== 'undefined' && !!window.electron?.window;
  const hasApi = typeof window !== 'undefined' && !!window.anixApi;
  const canQrLogin = typeof window !== 'undefined' && !!window.anixApi?.auth?.qrLoginStart;

  let isCompactMobile = $state(
    !tv &&
      (isCapacitorNative ||
        (typeof window !== 'undefined' && window.innerWidth <= 768)),
  );

  type AuthPanel =
    | 'tvHub'
    | 'signin'
    | 'register'
    | 'registerVerify'
    | 'forgot'
    | 'forgotVerify'
    | 'oauthSignup'
    | 'oauthWeb'
    | 'qr';

  const OAUTH_PROVIDERS: { id: OAuthProvider; label: string; short: string }[] = [
    { id: 'yandex', label: 'Яндекс', short: 'Яндекс' },
    { id: 'vk', label: 'ВКонтакте', short: 'VK' },
    { id: 'telegram', label: 'Telegram', short: 'Telegram' },
    { id: 'google', label: 'Google', short: 'Google' },
  ];

  const providerLabel: Record<OAuthProvider, string> = {
    vk: 'ВКонтакте',
    google: 'Google',
    telegram: 'Telegram',
    yandex: 'Яндекс',
  };

  let panel = $state<AuthPanel>(tv ? 'tvHub' : 'signin');
  let panelKey = $state(0);

  let login = $state('');
  let password = $state('');
  let errorText = $state('');
  let infoText = $state('');
  let isSubmitting = $state(false);
  let oauthBusy = $state<OAuthProvider | null>(null);

  let regLogin = $state('');
  let regEmail = $state('');
  let regPassword = $state('');
  let regPassword2 = $state('');
  let regCode = $state('');
  let regHash = $state('');
  let isOAuthVerify = $state(false);
  let suggestedLogins = $state<string[]>([]);
  let loginCheckStatus = $state<'idle' | 'checking' | 'ok' | 'taken' | 'invalid'>('idle');
  let loginCheckTimer: ReturnType<typeof setTimeout> | null = null;

  let restoreData = $state('');
  let restorePassword = $state('');
  let restorePassword2 = $state('');
  let restoreCode = $state('');
  let restoreHash = $state('');

  let signupProvider = $state<OAuthProvider | null>(null);
  let signupLogin = $state('');
  let signupEmail = $state('');

  // Веб-OAuth (браузер без Electron/Capacitor)
  let webOAuthProvider = $state<OAuthProvider>('yandex');
  let webOAuthUrlInput = $state('');
  let webOAuthAuthUrl = $state('');

  // Таймер повторной отправки кода
  let resendCooldown = $state(0);
  let resendTimer: ReturnType<typeof setInterval> | null = null;

  /** Вход по QR через Anixart 11+ (телефон с Anixart подтверждает PIN-кодом). */
  type QrLoginState = 'loading' | 'waiting' | 'scanned' | 'expired' | 'declined' | 'error';
  const QR_CODE_EXPIRED = 2;
  const QR_CODE_DECLINED = 3;
  const QR_STATUS_SCANNED = 1;
  let qrLoginState = $state<QrLoginState>('loading');
  let qrLoginSvg = $state('');
  let qrLoginPin = $state('');
  let qrProviderNote = $state('');
  let qrLoginSeq = 0;
  let qrLoginTimer: ReturnType<typeof setTimeout> | null = null;

  let tvPrimaryBtn = $state<HTMLButtonElement | null>(null);
  let tvSubpanelEl = $state<HTMLDivElement | null>(null);
  let tvBackBtn = $state<HTMLButtonElement | null>(null);
  let lastTvHubFocusEl: HTMLElement | null = null;

  const appLogoSrc =
    typeof window !== 'undefined' && window.location.protocol === 'file:'
      ? new URL('logo/512x512.png', document.baseURI).href
      : '/logo/512x512.png';

  let appVersion = $state('');
  let isMaximized = $state(false);

  const busy = $derived(isSubmitting || !!oauthBusy);

  function startResendCooldown(seconds?: number | null) {
    if (resendTimer) clearInterval(resendTimer);
    resendTimer = null;
    const sec = Math.max(0, Math.min(300, Math.round(Number(seconds) || 60)));
    resendCooldown = sec;
    if (sec <= 0) return;
    resendTimer = setInterval(() => {
      resendCooldown = Math.max(0, resendCooldown - 1);
      if (resendCooldown <= 0 && resendTimer) {
        clearInterval(resendTimer);
        resendTimer = null;
      }
    }, 1000);
  }

  function stopResendCooldown() {
    if (resendTimer) clearInterval(resendTimer);
    resendTimer = null;
    resendCooldown = 0;
  }

  function scheduleLoginCheck(value: string) {
    if (loginCheckTimer) clearTimeout(loginCheckTimer);
    const trimmed = value.trim();
    if (trimmed.length < 3 || !window.anixApi?.auth?.checkLogin) {
      loginCheckStatus = 'idle';
      return;
    }
    loginCheckStatus = 'checking';
    loginCheckTimer = setTimeout(async () => {
      try {
        const res = await window.anixApi?.auth?.checkLogin?.(trimmed);
        // Проверяем, что поле не успело измениться
        const cur = panel === 'oauthSignup' ? signupLogin.trim() : regLogin.trim();
        if (cur !== trimmed) return;
        if (res?.available) {
          loginCheckStatus = 'ok';
          suggestedLogins = [];
        } else if (res?.code === 2) {
          loginCheckStatus = 'invalid';
        } else {
          loginCheckStatus = 'taken';
          if (res?.suggestedLogins?.length) suggestedLogins = res.suggestedLogins;
        }
      } catch {
        loginCheckStatus = 'idle';
      }
    }, 450);
  }

  function focusTvPanel(targetPanel: AuthPanel) {
    if (!tv) return;
    void tick().then(() => {
      requestAnimationFrame(() => {
        if (targetPanel === 'tvHub') {
          if (lastTvHubFocusEl && lastTvHubFocusEl.isConnected) {
            focusElement(lastTvHubFocusEl, { block: 'nearest' });
            return;
          }
          if (tvPrimaryBtn) focusElement(tvPrimaryBtn, { block: 'nearest' });
          return;
        }
        const firstControl = tvSubpanelEl?.querySelector<HTMLElement>(
          '.uiv2-outlined-field__ime-hit, button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"])',
        );
        if (firstControl) {
          focusElement(firstControl, { block: 'nearest' });
        } else if (tvBackBtn) {
          focusElement(tvBackBtn, { block: 'nearest' });
        }
      });
    });
  }

  function goPanel(next: AuthPanel, opts?: { info?: string; keepQrNote?: boolean }) {
    if (tv && panel === 'tvHub' && next !== 'tvHub') {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('.auth-tv__hub')) {
        lastTvHubFocusEl = active;
      }
    }
    if (panel === 'qr' && next !== 'qr') stopQrLogin();
    if (panel === 'oauthWeb' && next !== 'oauthWeb') {
      cancelWebOAuth();
      webOAuthUrlInput = '';
    }
    if (!opts?.keepQrNote && next !== 'qr') qrProviderNote = '';
    panel = next;
    panelKey += 1;
    errorText = '';
    infoText = opts?.info ?? '';
    loginCheckStatus = 'idle';
    focusTvPanel(next);
  }

  function stopQrLogin(cancel = true) {
    qrLoginSeq += 1;
    if (qrLoginTimer) clearTimeout(qrLoginTimer);
    qrLoginTimer = null;
    if (cancel) void window.anixApi?.auth?.qrLoginCancel?.().catch(() => {});
  }

  async function startQrLogin() {
    const api = window.anixApi?.auth;
    if (!api?.qrLoginStart) {
      qrLoginState = 'error';
      return;
    }
    stopQrLogin(false);
    const seq = qrLoginSeq;
    qrLoginState = 'loading';
    qrLoginSvg = '';
    qrLoginPin = '';
    try {
      const res = await api.qrLoginStart();
      if (seq !== qrLoginSeq) return;
      if (!res?.success || !res.key) {
        qrLoginState = 'error';
        return;
      }
      qrLoginSvg = anixartQrLoginSvg(res.key);
      qrLoginPin = res.pin ?? '';
      qrLoginState = 'waiting';
      scheduleQrPoll(seq, res.pollInterval);
    } catch {
      if (seq === qrLoginSeq) qrLoginState = 'error';
    }
  }

  function scheduleQrPoll(seq: number, intervalSec?: number | null) {
    const ms = Math.max(1, Number(intervalSec) || 2) * 1000;
    qrLoginTimer = setTimeout(() => void pollQrLogin(seq, intervalSec), ms);
  }

  async function pollQrLogin(seq: number, intervalSec?: number | null) {
    if (seq !== qrLoginSeq) return;
    try {
      const res = await window.anixApi?.auth?.qrLoginPoll?.();
      if (seq !== qrLoginSeq) return;
      if (res?.success) {
        stopQrLogin(false);
        onSuccess();
        return;
      }
      if (res?.code === QR_CODE_EXPIRED) {
        qrLoginState = 'expired';
        return;
      }
      if (res?.code === QR_CODE_DECLINED) {
        qrLoginState = 'declined';
        return;
      }
      if (res?.code && res.code !== 0) {
        qrLoginState = 'error';
        return;
      }
      if (res?.pin) qrLoginPin = res.pin;
      if (res?.status === QR_STATUS_SCANNED) qrLoginState = 'scanned';
    } catch {
      // сеть моргнула — пробуем дальше
    }
    if (seq === qrLoginSeq) scheduleQrPoll(seq, intervalSec);
  }

  function openQrLogin(note = '') {
    qrProviderNote = note;
    goPanel('qr', { keepQrNote: true });
    void startQrLogin();
  }

  function backToRoot() {
    stopResendCooldown();
    goPanel(tv ? 'tvHub' : 'signin');
  }

  function mapOAuthError(result: OAuthSignInResult | null | undefined, provider: OAuthProvider): string {
    if (!result) return `Ошибка входа через ${providerLabel[provider]}.`;
    if (result.cancelled) return '';
    if (result.error === 'oauth_electron_only' || result.error === 'oauth_unavailable') {
      return `Вход через ${providerLabel[provider]} недоступен напрямую — попробуйте QR-код или почту.`;
    }
    if (result.error === 'timeout') return 'Время ожидания авторизации истекло.';
    if (result.error === 'empty') return 'Вставьте ссылку из адресной строки после входа.';
    if (result.error === 'vk_no_code' || result.error === 'telegram_no_code') {
      return 'В ссылке не найден код авторизации. Скопируйте полную ссылку после подтверждения.';
    }
    if (result.error === 'yandex_no_token' || result.error === 'google_no_token' || result.error === 'vk_no_token') {
      return 'В ссылке не найден токен. Убедитесь, что скопировали адрес целиком (вместе с частью после #).';
    }
    if (result.error) return `Ошибка: ${result.error}`;
    const code = result.code;
    if (code === 2) return `${providerLabel[provider]} отклонил вход. Попробуйте ещё раз или выберите другой способ.`;
    if (code === -1) return `Ошибка входа через ${providerLabel[provider]} (нет ответа API).`;
    if (code != null) return `Ошибка входа через ${providerLabel[provider]} (код ${code}).`;
    return `Ошибка входа через ${providerLabel[provider]}.`;
  }

  function mapRegisterError(code?: number, error?: string): string {
    if (error === 'fields_required') return 'Заполните все поля.';
    if (error) return `Ошибка: ${error}`;
    const map: Record<number, string> = {
      2: 'Некорректный никнейм (от 3 до 20 символов, латиница/цифры/_).',
      3: 'Некорректный email.',
      4: 'Некорректный пароль (от 6 до 32 символов).',
      5: 'Никнейм уже занят.',
      6: 'Email уже занят.',
      7: 'Код уже отправлен. Проверьте почту.',
      8: 'Не удалось отправить код на почту.',
      9: 'Этот почтовый сервис не поддерживается.',
      10: 'Слишком много регистраций. Попробуйте позже.',
    };
    if (code != null && map[code]) return map[code];
    if (code != null) return `Ошибка регистрации (код ${code}).`;
    return 'Не удалось зарегистрироваться.';
  }

  function mapVerifyError(code?: number, error?: string, attemptsLeft?: number | null): string {
    if (error === 'fields_required') return 'Заполните все поля.';
    if (error) return `Ошибка: ${error}`;
    const suffix = typeof attemptsLeft === 'number' && attemptsLeft >= 0 ? ` Осталось попыток: ${attemptsLeft}.` : '';
    const map: Record<number, string> = {
      2: 'Некорректный никнейм.',
      3: 'Некорректный email.',
      4: 'Некорректный пароль.',
      5: 'Никнейм уже занят.',
      6: 'Email уже занят.',
      7: 'Неверный код подтверждения.',
      8: 'Код истёк. Запросите новый.',
      9: 'Сессия подтверждения устарела. Попробуйте снова.',
      10: 'Этот почтовый сервис не поддерживается.',
      11: 'Слишком много попыток.',
    };
    if (code != null && map[code]) return map[code] + suffix;
    if (code != null) return `Ошибка подтверждения (код ${code}).${suffix}`;
    return 'Не удалось подтвердить код.';
  }

  function mapRestoreError(code?: number, error?: string): string {
    if (error === 'data_required' || error === 'fields_required') return 'Укажите никнейм или email.';
    if (error) return `Ошибка: ${error}`;
    const map: Record<number, string> = {
      2: 'Профиль с таким никнеймом или email не найден.',
      3: 'Код уже отправлен. Проверьте почту.',
      4: 'Не удалось отправить код.',
    };
    if (code != null && map[code]) return map[code];
    if (code != null) return `Ошибка восстановления (код ${code}).`;
    return 'Не удалось начать восстановление.';
  }

  function mapRestoreVerifyError(code?: number, error?: string, attemptsLeft?: number | null): string {
    if (error === 'fields_required') return 'Заполните все поля.';
    if (error) return `Ошибка: ${error}`;
    const suffix = typeof attemptsLeft === 'number' && attemptsLeft >= 0 ? ` Осталось попыток: ${attemptsLeft}.` : '';
    const map: Record<number, string> = {
      2: 'Аккаунт не найден.',
      3: 'Некорректный новый пароль.',
      4: 'Неверный код из письма.',
      5: 'Код истёк. Запросите новый.',
      6: 'Сессия восстановления устарела. Начните заново.',
    };
    if (code != null && map[code]) return map[code] + suffix;
    if (code != null) return `Ошибка подтверждения (код ${code}).${suffix}`;
    return 'Не удалось сменить пароль.';
  }

  function mapOAuthSignupError(provider: OAuthProvider | null, code?: number, error?: string): string {
    if (error === 'login_email_required') return 'Укажите никнейм и email.';
    if (error === 'no_pending_oauth') return 'Сессия входа истекла. Войдите через сервис ещё раз.';
    if (error) return `Ошибка: ${error}`;
    if (provider === 'google') {
      const gMap: Record<number, string> = {
        2: 'Некорректный запрос.',
        4: 'Некорректный никнейм.',
        5: 'Некорректный email.',
        6: 'Никнейм уже занят.',
        7: 'Email уже занят.',
        8: 'Email отличается от аккаунта Google — нужно подтверждение кодом.',
        9: 'Код подтверждения уже отправлен на новый email.',
        10: 'Этот почтовый сервис не поддерживается.',
        11: 'Слишком много регистраций.',
      };
      if (code != null && gMap[code]) return gMap[code];
    }
    const map: Record<number, string> = {
      2: 'Некорректный запрос.',
      4: 'Некорректный никнейм.',
      5: 'Некорректный email.',
      6: 'Никнейм уже занят.',
      7: 'Email уже занят.',
      8: 'Код уже отправлен.',
      9: 'Этот почтовый сервис не поддерживается.',
      10: 'Слишком много регистраций.',
    };
    if (code != null && map[code]) return map[code];
    if (code != null) return `Ошибка регистрации (код ${code}).`;
    return 'Не удалось завершить регистрацию.';
  }

  async function doSignIn(user: string, pass: string) {
    if (!user.trim() || !pass) return;
    if (!window.anixApi || isSubmitting) return;

    errorText = '';
    isSubmitting = true;
    login = user.trim();
    password = pass;

    try {
      const result = await window.anixApi.auth.signIn(user.trim(), pass);
      if (result?.success) {
        onSuccess();
        return;
      }
      const code = result?.code ?? -1;
      if (code === 401 || code === 2 || code === 3) errorText = 'Неверная почта/никнейм или пароль.';
      else if (code === 402) errorText = 'Аккаунт временно заблокирован.';
      else if (code === 403) errorText = 'Аккаунт заблокирован навсегда.';
      else errorText = `Ошибка входа (код ${code}).`;
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleSignIn(e: SubmitEvent) {
    e.preventDefault();
    await doSignIn(login, password);
  }

  function handleOAuthResult(result: OAuthSignInResult | null | undefined, provider: OAuthProvider) {
    if (result?.success) {
      onSuccess();
      return;
    }
    if (result?.cancelled) return;
    if (result?.needsSignup) {
      signupProvider = provider;
      signupEmail = result.email?.trim() || '';
      signupLogin = result.suggestedLogins?.[0] || '';
      suggestedLogins = result.suggestedLogins || [];
      goPanel('oauthSignup');
      return;
    }
    errorText = mapOAuthError(result, provider);
  }

  async function handleOAuth(provider: OAuthProvider) {
    if (!window.anixApi || oauthBusy || isSubmitting) return;
    errorText = '';

    // ТВ без нативного OAuth-плагина → предлагаем вход по QR с телефона (мгновенно и удобно с пульта)
    if (tv && !hasNativeOAuth) {
      openQrLogin(`Для входа через ${providerLabel[provider]} на ТВ отсканируйте QR-код с телефона, где выполнен вход в Anixart.`);
      return;
    }

    // Веб-браузер без Electron/Capacitor → нативный OAuth Anixart привязан к редиректам мобильного приложения,
    // поэтому вместо сломанных всплывающих окон сразу открываем рабочий вход по QR-коду.
    if (!hasNativeOAuth) {
      openQrLogin(`В браузере вход через ${providerLabel[provider]} напрямую ограничен политикой Anixart. Отсканируйте QR-код с телефона, где выполнен вход в Anixart.`);
      return;
    }

    oauthBusy = provider;
    try {
      const api = window.anixApi.auth;
      const result =
        provider === 'vk'
          ? await api.signInWithVk()
          : provider === 'google'
            ? await api.signInWithGoogle()
            : provider === 'telegram'
              ? await api.signInWithTelegram()
              : await api.signInWithYandex();
      handleOAuthResult(result, provider);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      oauthBusy = null;
    }
  }

  async function handleWebOAuthSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!window.anixApi || isSubmitting) return;
    const raw = webOAuthUrlInput.trim();
    if (!raw) {
      errorText = 'Вставьте ссылку из адресной строки после входа.';
      return;
    }
    errorText = '';
    isSubmitting = true;
    try {
      const result = await window.anixApi.auth.submitOAuthUrl({
        provider: webOAuthProvider,
        url: raw,
      });
      handleOAuthResult(result, webOAuthProvider);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleOAuthSignUp(e: SubmitEvent) {
    e.preventDefault();
    if (!window.anixApi || !signupProvider) return;
    if (!signupLogin.trim() || !signupEmail.trim()) {
      errorText = 'Укажите никнейм и email.';
      return;
    }

    errorText = '';
    isSubmitting = true;
    try {
      const result = await window.anixApi.auth.completeOAuthSignUp({
        login: signupLogin.trim(),
        email: signupEmail.trim(),
      });
      if (result?.success) {
        onSuccess();
        return;
      }
      if (result?.needsVerify && result.hash) {
        regLogin = signupLogin.trim();
        regEmail = signupEmail.trim();
        regPassword = '';
        regHash = result.hash;
        regCode = '';
        isOAuthVerify = true;
        startResendCooldown(result.codeTimeLeft ?? 60);
        goPanel('registerVerify', { info: `Код подтверждения отправлен на ${signupEmail.trim()}` });
        return;
      }
      if (result?.suggestedLogins?.length) {
        suggestedLogins = result.suggestedLogins;
        if (!signupLogin.trim()) signupLogin = result.suggestedLogins[0];
      }
      errorText = mapOAuthSignupError(signupProvider, result?.code, result?.error);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function cancelOAuthSignup() {
    signupProvider = null;
    signupLogin = '';
    signupEmail = '';
    suggestedLogins = [];
    isOAuthVerify = false;
    backToRoot();
    try {
      await window.anixApi?.auth.clearOAuthPending();
    } catch {
      /* ignore */
    }
  }

  async function handleRegister(e: SubmitEvent) {
    e.preventDefault();
    if (!window.anixApi) return;
    if (!regLogin.trim() || !regEmail.trim() || !regPassword) {
      errorText = 'Заполните все поля.';
      return;
    }
    if (regPassword !== regPassword2) {
      errorText = 'Пароли не совпадают.';
      return;
    }
    if (regPassword.length < 6) {
      errorText = 'Пароль должен быть не короче 6 символов.';
      return;
    }
    if (regPassword.length > 32) {
      errorText = 'Пароль не должен превышать 32 символа.';
      return;
    }

    errorText = '';
    isSubmitting = true;
    try {
      const result: AuthCodeResult = await window.anixApi.auth.signUp({
        login: regLogin.trim(),
        email: regEmail.trim(),
        password: regPassword,
      });
      if (result?.suggestedLogins?.length) suggestedLogins = result.suggestedLogins;
      if (result?.hash) {
        regHash = result.hash;
        regCode = '';
        isOAuthVerify = false;
        startResendCooldown(result.codeTimeLeft ?? 60);
        goPanel('registerVerify', { info: `Код отправлен на ${regEmail.trim()}` });
        return;
      }
      errorText = mapRegisterError(result?.code, result?.error);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleRegisterVerify(e: SubmitEvent) {
    e.preventDefault();
    if (!window.anixApi || !regHash) return;
    const code = Number(String(regCode).trim());
    if (!Number.isFinite(code)) {
      errorText = 'Введите код из письма.';
      return;
    }

    errorText = '';
    isSubmitting = true;
    try {
      const result = await window.anixApi.auth.signUpVerify({
        login: regLogin.trim(),
        email: regEmail.trim(),
        password: isOAuthVerify ? '' : regPassword,
        hash: regHash,
        code,
      });
      if (result?.success) {
        stopResendCooldown();
        isOAuthVerify = false;
        if (result.needsLogin) {
          login = regLogin.trim();
          password = regPassword;
          goPanel('signin', { info: 'Аккаунт подтверждён. Войдите с паролем.' });
          return;
        }
        onSuccess();
        return;
      }
      errorText = mapVerifyError(result?.code, result?.error, result?.attemptsLeft);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleRegisterResend() {
    if (!window.anixApi || !regHash || isSubmitting || resendCooldown > 0) return;
    isSubmitting = true;
    errorText = '';
    try {
      const result = await window.anixApi.auth.signUpResend({
        login: regLogin.trim(),
        email: regEmail.trim(),
        password: isOAuthVerify ? '' : regPassword,
        hash: regHash,
      });
      if (result?.success) {
        if (result.hash) regHash = result.hash;
        startResendCooldown(result.codeTimeLeft ?? 60);
        infoText = 'Код отправлен повторно.';
        return;
      }
      errorText = mapRegisterError(result?.code, result?.error);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleForgot(e: SubmitEvent) {
    e.preventDefault();
    if (!window.anixApi) return;
    if (!restoreData.trim()) {
      errorText = 'Укажите никнейм или email.';
      return;
    }
    if (!restorePassword) {
      errorText = 'Укажите новый пароль.';
      return;
    }
    if (restorePassword !== restorePassword2) {
      errorText = 'Пароли не совпадают.';
      return;
    }
    if (restorePassword.length < 6) {
      errorText = 'Пароль должен быть не короче 6 символов.';
      return;
    }
    if (restorePassword.length > 32) {
      errorText = 'Пароль не должен превышать 32 символа.';
      return;
    }

    errorText = '';
    isSubmitting = true;
    try {
      const result = await window.anixApi.auth.restore(restoreData.trim());
      if (result?.hash) {
        restoreHash = result.hash;
        restoreCode = '';
        startResendCooldown(result.codeTimeLeft ?? 60);
        goPanel('forgotVerify', {
          info: restoreData.includes('@')
            ? `Код отправлен на ${restoreData.trim()}`
            : `Код отправлен на email профиля ${restoreData.trim()}`,
        });
        return;
      }
      errorText = mapRestoreError(result?.code, result?.error);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleForgotVerify(e: SubmitEvent) {
    e.preventDefault();
    if (!window.anixApi || !restoreHash) return;
    const code = Number(String(restoreCode).trim());
    if (!Number.isFinite(code)) {
      errorText = 'Введите код из письма.';
      return;
    }

    errorText = '';
    isSubmitting = true;
    try {
      const result = await window.anixApi.auth.restoreVerify({
        data: restoreData.trim(),
        password: restorePassword,
        hash: restoreHash,
        code,
      });
      if (result?.success) {
        stopResendCooldown();
        if (result.needsLogin) {
          login = restoreData.trim();
          password = restorePassword;
          goPanel('signin', { info: 'Пароль изменён. Войдите с новым паролем.' });
          return;
        }
        onSuccess();
        return;
      }
      errorText = mapRestoreVerifyError(result?.code, result?.error, result?.attemptsLeft);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  async function handleForgotResend() {
    if (!window.anixApi || !restoreHash || isSubmitting || resendCooldown > 0) return;
    if (!restorePassword) {
      errorText = 'Сессия восстановления повреждена. Начните заново.';
      return;
    }
    isSubmitting = true;
    errorText = '';
    try {
      const result = await window.anixApi.auth.restoreResend({
        data: restoreData.trim(),
        password: restorePassword,
        hash: restoreHash,
      });
      if (result?.success) {
        if (result.hash) restoreHash = result.hash;
        startResendCooldown(result.codeTimeLeft ?? 60);
        infoText = 'Код отправлен повторно.';
        return;
      }
      errorText = mapRestoreError(result?.code, result?.error);
    } catch (err) {
      errorText = formatAnixError(err);
    } finally {
      isSubmitting = false;
    }
  }

  function openForgot() {
    restoreData = login.trim();
    restorePassword = '';
    restorePassword2 = '';
    restoreCode = '';
    restoreHash = '';
    goPanel('forgot');
  }

  function openRegister() {
    regLogin = '';
    regEmail = login.includes('@') ? login.trim() : '';
    regPassword = '';
    regPassword2 = '';
    regCode = '';
    regHash = '';
    isOAuthVerify = false;
    suggestedLogins = [];
    goPanel('register');
  }

  function openSignIn() {
    if (regEmail.trim()) login = regEmail.trim();
    goPanel('signin');
  }

  const panelTitle = $derived.by(() => {
    if (panel === 'tvHub') return 'Войти с помощью';
    if (panel === 'register') return 'Регистрация';
    if (panel === 'registerVerify') return 'Подтверждение почты';
    if (panel === 'forgot') return 'Восстановление пароля';
    if (panel === 'forgotVerify') return 'Код подтверждения';
    if (panel === 'oauthSignup') return 'Завершение регистрации';
    if (panel === 'oauthWeb') return `Вход через ${providerLabel[webOAuthProvider]}`;
    if (panel === 'qr') return 'Вход по QR-коду';
    return 'Вход в аккаунт';
  });

  const panelSubtitle = $derived.by(() => {
    if (panel === 'oauthSignup' && signupProvider) {
      return `Выберите никнейм и почту для профиля Anixart (${providerLabel[signupProvider]}).`;
    }
    if (panel === 'oauthWeb') {
      return `Войдите в открывшемся окне ${providerLabel[webOAuthProvider]}, затем скопируйте итоговую ссылку из адресной строки и вставьте ниже.`;
    }
    if (panel === 'register') return 'Создайте аккаунт Anixart по почте или через сервис.';
    if (panel === 'registerVerify') return 'Введите код из письма, чтобы активировать аккаунт.';
    if (panel === 'forgot') return 'Укажите почту или никнейм и задайте новый пароль.';
    if (panel === 'forgotVerify') return 'Введите код подтверждения из письма.';
    if (panel === 'qr') return qrProviderNote || 'Отсканируйте код камерой телефона, на котором выполнен вход в Anixart.';
    return 'Войдите по почте, никнейму или через подключённые сервисы.';
  });

  function stepBack() {
    if (panel === 'forgotVerify') {
      stopResendCooldown();
      goPanel('forgot');
      return;
    }
    if (panel === 'forgot') {
      goPanel('signin');
      return;
    }
    if (panel === 'registerVerify') {
      stopResendCooldown();
      goPanel(isOAuthVerify ? 'oauthSignup' : 'register');
      return;
    }
    if (tv && panel !== 'tvHub') {
      backToRoot();
      return;
    }
    if (!tv && panel !== 'signin') {
      backToRoot();
      return;
    }
    if (tv && panel === 'tvHub' && allowGuest && onDismiss) {
      onDismiss();
    }
  }

  function onGlobalKeydown(e: KeyboardEvent) {
    if (anixappTermsOpen) return;
    if (e.key !== 'Escape' && e.key !== 'GoBack' && e.key !== 'BrowserBack') return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    e.preventDefault();
    e.stopPropagation();
    stepBack();
  }

  onMount(() => {
    void (async () => {
      try {
        const versions = await window.electron?.getVersions?.();
        const v = versions?.app || (await window.electron?.getAppVersion?.());
        if (v) appVersion = String(v).replace(/^v/i, '');
      } catch {
        // ignore
      }
    })();

    window.electron?.window?.isMaximized?.().then((v) => {
      isMaximized = v === true;
    }).catch(() => {});
    const stopMaximizedChanges = window.electron?.window?.onMaximizedChanged?.((v) => {
      isMaximized = v;
    });

    const mql = !tv && typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)') : null;
    const onMq = () => {
      isCompactMobile = !tv && (isCapacitorNative || Boolean(mql?.matches));
    };
    mql?.addEventListener?.('change', onMq);

    if (tv) {
      setInputMode('remote');
      focusTvPanel('tvHub');
    }

    let aboutTimer: ReturnType<typeof setTimeout> | null = null;
    if (!tv && !isAnixappAboutHidden()) {
      aboutTimer = setTimeout(() => {
        openAnixappLegal({ step: 'about', offerDontShow: true });
      }, 420);
    }

    return () => {
      stopMaximizedChanges?.();
      mql?.removeEventListener?.('change', onMq);
      if (aboutTimer) clearTimeout(aboutTimer);
      if (loginCheckTimer) clearTimeout(loginCheckTimer);
      stopResendCooldown();
      if (qrLoginTimer) stopQrLogin();
    };
  });
</script>

<svelte:window onkeydown={onGlobalKeydown} />
<TopSnowfall />

{#snippet authSubPanels()}
  {#if !hasApi}
    <p class="auth-form__error">API недоступно. Запустите клиент или проверьте подключение.</p>
  {:else}
    {#key panelKey}
      <div class="auth-panel">
        {#if panel === 'signin'}
          <form class="auth-form" onsubmit={handleSignIn}>
            <UiV2OutlinedField
              label="Почта или никнейм"
              bind:value={login}
              autocomplete="username"
              inputmode="email"
              required
              disabled={busy}
              tvImeLock={tv}
            />
            <UiV2OutlinedField
              label="Пароль"
              type="password"
              bind:value={password}
              autocomplete="current-password"
              required
              disabled={busy}
              tvImeLock={tv}
              revealable
            />

            <div class="auth-form__forgot">
              <button type="button" class="auth-link" disabled={busy} onclick={openForgot}>
                Забыли пароль?
              </button>
            </div>

            {#if infoText}
              <p class="auth-form__info" role="status">{infoText}</p>
            {/if}
            {#if errorText}
              <p class="auth-form__error" role="alert">{errorText}</p>
            {/if}

            <button
              type="submit"
              class="auth-btn auth-btn--primary"
              disabled={busy}
            >
              {isSubmitting ? 'Вход…' : 'Войти'}
            </button>

            {#if !tv}
              {#if hasNativeOAuth}
                <div class="auth-oauth" aria-label="Войти через сервисы">
                  <p class="auth-oauth__divider"><span>или войти через</span></p>
                  <div class="auth-oauth__row" role="group" aria-label="Сервисы входа">
                    {#each OAUTH_PROVIDERS as provider (provider.id)}
                      <button
                        type="button"
                        class="auth-oauth__pill"
                        class:auth-oauth__pill--busy={oauthBusy === provider.id}
                        disabled={busy}
                        aria-label="Войти через {provider.label}"
                        title="Войти через {provider.label}"
                        onclick={() => void handleOAuth(provider.id)}
                      >
                        <OAuthBrandIcon provider={provider.id} size={22} />
                        {#if oauthBusy === provider.id}
                          <span class="auth-oauth__spinner" aria-hidden="true"></span>
                        {/if}
                      </button>
                    {/each}
                    {#if canQrLogin}
                      <button
                        type="button"
                        class="auth-oauth__pill auth-oauth__pill--qr"
                        disabled={busy}
                        aria-label="Войти по QR-коду с телефона"
                        title="Войти по QR-коду с телефона"
                        onclick={() => openQrLogin()}
                      >
                        {@html iconQrCode(20)}
                      </button>
                    {/if}
                  </div>
                </div>
              {:else if canQrLogin}
                <div class="auth-oauth" aria-label="Быстрый вход по QR-коду">
                  <p class="auth-oauth__divider"><span>или быстро с телефона</span></p>
                  <button
                    type="button"
                    class="auth-btn auth-btn--subtle"
                    disabled={busy}
                    onclick={() => openQrLogin()}
                  >
                    {@html iconQrCode(19)}
                    <span>Войти по QR-коду</span>
                  </button>
                  <p class="auth-oauth__web-note">
                    Вход через VK, Google, Telegram и Яндекс в браузере доступен по QR-коду с телефона или в приложении AnixApp.
                  </p>
                </div>
              {/if}

              <p class="auth-switch">
                Нет аккаунта?
                <button type="button" class="auth-link" disabled={busy} onclick={openRegister}>
                  Регистрация
                </button>
              </p>

              {#if allowGuest && onDismiss}
                <button
                  type="button"
                  class="auth-btn auth-btn--subtle auth-btn--guest"
                  disabled={busy}
                  onclick={onDismiss}
                >
                  Продолжить без входа
                </button>
              {/if}
            {/if}
          </form>

        {:else if panel === 'register'}
          <form class="auth-form" onsubmit={handleRegister}>
            <UiV2OutlinedField
              label="Никнейм"
              bind:value={regLogin}
              autocomplete="username"
              maxlength={20}
              required
              disabled={busy}
              tvImeLock={tv}
              hint={loginCheckStatus === 'ok'
                ? 'Никнейм свободен'
                : loginCheckStatus === 'taken'
                  ? 'Никнейм уже занят'
                  : loginCheckStatus === 'invalid'
                    ? 'Некорректный никнейм'
                    : ''}
              hintTone={loginCheckStatus === 'ok' ? 'ok' : loginCheckStatus === 'taken' || loginCheckStatus === 'invalid' ? 'error' : 'default'}
              error={loginCheckStatus === 'taken' || loginCheckStatus === 'invalid'}
              oninput={() => scheduleLoginCheck(regLogin)}
            />
            {#if suggestedLogins.length}
              <div class="auth-oauth__suggestions" role="list">
                {#each suggestedLogins as suggestion}
                  <button
                    type="button"
                    class="auth-oauth__chip"
                    disabled={busy}
                    onclick={() => { regLogin = suggestion; scheduleLoginCheck(suggestion); }}
                  >
                    {suggestion}
                  </button>
                {/each}
              </div>
            {/if}
            <UiV2OutlinedField
              label="Почта"
              type="email"
              bind:value={regEmail}
              autocomplete="email"
              required
              disabled={busy}
              tvImeLock={tv}
            />
            <UiV2OutlinedField
              label="Пароль"
              type="password"
              bind:value={regPassword}
              autocomplete="new-password"
              maxlength={32}
              required
              disabled={busy}
              tvImeLock={tv}
              revealable
            />
            <UiV2OutlinedField
              label="Повторите пароль"
              type="password"
              bind:value={regPassword2}
              autocomplete="new-password"
              maxlength={32}
              required
              disabled={busy}
              tvImeLock={tv}
              revealable
            />

            {#if infoText}
              <p class="auth-form__info" role="status">{infoText}</p>
            {/if}
            {#if errorText}
              <p class="auth-form__error" role="alert">{errorText}</p>
            {/if}

            <button type="submit" class="auth-btn auth-btn--primary" disabled={busy}>
              {isSubmitting ? 'Регистрация…' : 'Создать аккаунт'}
            </button>

            {#if !tv && hasNativeOAuth}
              <div class="auth-oauth" aria-label="Регистрация через сервисы">
                <p class="auth-oauth__divider"><span>или через сервис</span></p>
                <div class="auth-oauth__row" role="group" aria-label="Сервисы регистрации">
                  {#each OAUTH_PROVIDERS as provider (provider.id)}
                    <button
                      type="button"
                      class="auth-oauth__pill"
                      class:auth-oauth__pill--busy={oauthBusy === provider.id}
                      disabled={busy}
                      aria-label="Регистрация через {provider.label}"
                      title="Регистрация через {provider.label}"
                      onclick={() => void handleOAuth(provider.id)}
                    >
                      <OAuthBrandIcon provider={provider.id} size={22} />
                      {#if oauthBusy === provider.id}
                        <span class="auth-oauth__spinner" aria-hidden="true"></span>
                      {/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}

            <p class="auth-switch">
              Уже есть аккаунт?
              <button type="button" class="auth-link" disabled={busy} onclick={openSignIn}>
                Войти
              </button>
            </p>
          </form>

        {:else if panel === 'registerVerify'}
          <form class="auth-form" onsubmit={handleRegisterVerify}>
            {#if infoText}
              <p class="auth-form__info" role="status">{infoText}</p>
            {/if}
            <UiV2OutlinedField
              label="Код из письма"
              bind:value={regCode}
              inputmode="numeric"
              autocomplete="one-time-code"
              required
              disabled={busy}
              tvImeLock={tv}
            />
            {#if errorText}
              <p class="auth-form__error" role="alert">{errorText}</p>
            {/if}
            <button type="submit" class="auth-btn auth-btn--primary" disabled={busy}>
              {isSubmitting ? 'Проверка…' : 'Подтвердить'}
            </button>
            <button
              type="button"
              class="auth-btn auth-btn--subtle"
              disabled={busy || resendCooldown > 0}
              onclick={() => void handleRegisterResend()}
            >
              {resendCooldown > 0 ? `Отправить код ещё раз (${resendCooldown} с)` : 'Отправить код ещё раз'}
            </button>
            <p class="auth-switch">
              <button
                type="button"
                class="auth-link"
                disabled={busy}
                onclick={() => goPanel(isOAuthVerify ? 'oauthSignup' : 'register')}
              >
                Назад
              </button>
            </p>
          </form>

        {:else if panel === 'forgot'}
          <form class="auth-form" onsubmit={handleForgot}>
            <UiV2OutlinedField
              label="Email или никнейм"
              bind:value={restoreData}
              autocomplete="username"
              inputmode="email"
              maxlength={255}
              required
              disabled={busy}
              tvImeLock={tv}
            />
            <UiV2OutlinedField
              label="Новый пароль"
              type="password"
              bind:value={restorePassword}
              autocomplete="new-password"
              maxlength={32}
              required
              disabled={busy}
              tvImeLock={tv}
              revealable
            />
            <UiV2OutlinedField
              label="Повторите пароль"
              type="password"
              bind:value={restorePassword2}
              autocomplete="new-password"
              maxlength={32}
              required
              disabled={busy}
              tvImeLock={tv}
              revealable
            />
            {#if errorText}
              <p class="auth-form__error" role="alert">{errorText}</p>
            {/if}
            <button type="submit" class="auth-btn auth-btn--primary" disabled={busy}>
              {isSubmitting ? 'Отправка…' : 'Продолжить'}
            </button>
            <p class="auth-switch">
              Вспомнили пароль?
              <button type="button" class="auth-link" disabled={busy} onclick={() => goPanel('signin')}>
                Войти
              </button>
            </p>
          </form>

        {:else if panel === 'forgotVerify'}
          <form class="auth-form" onsubmit={handleForgotVerify}>
            {#if infoText}
              <p class="auth-form__info" role="status">{infoText}</p>
            {/if}
            <UiV2OutlinedField
              label="Код из письма"
              bind:value={restoreCode}
              inputmode="numeric"
              autocomplete="one-time-code"
              required
              disabled={busy}
              tvImeLock={tv}
            />
            {#if errorText}
              <p class="auth-form__error" role="alert">{errorText}</p>
            {/if}
            <button type="submit" class="auth-btn auth-btn--primary" disabled={busy}>
              {isSubmitting ? 'Проверка…' : 'Сменить пароль'}
            </button>
            <button
              type="button"
              class="auth-btn auth-btn--subtle"
              disabled={busy || resendCooldown > 0}
              onclick={() => void handleForgotResend()}
            >
              {resendCooldown > 0 ? `Отправить код ещё раз (${resendCooldown} с)` : 'Отправить код ещё раз'}
            </button>
            <p class="auth-switch">
              <button type="button" class="auth-link" disabled={busy} onclick={() => goPanel('forgot')}>
                Назад
              </button>
            </p>
          </form>

        {:else if panel === 'oauthSignup'}
          <form class="auth-form" onsubmit={handleOAuthSignUp}>
            <UiV2OutlinedField
              label="Никнейм"
              bind:value={signupLogin}
              autocomplete="username"
              maxlength={20}
              required
              disabled={busy}
              tvImeLock={tv}
              hint={loginCheckStatus === 'ok'
                ? 'Никнейм свободен'
                : loginCheckStatus === 'taken'
                  ? 'Никнейм уже занят'
                  : loginCheckStatus === 'invalid'
                    ? 'Некорректный никнейм'
                    : ''}
              hintTone={loginCheckStatus === 'ok' ? 'ok' : loginCheckStatus === 'taken' || loginCheckStatus === 'invalid' ? 'error' : 'default'}
              error={loginCheckStatus === 'taken' || loginCheckStatus === 'invalid'}
              oninput={() => scheduleLoginCheck(signupLogin)}
            />
            {#if suggestedLogins.length}
              <div class="auth-oauth__suggestions" role="list">
                {#each suggestedLogins as suggestion}
                  <button
                    type="button"
                    class="auth-oauth__chip"
                    disabled={busy}
                    onclick={() => { signupLogin = suggestion; scheduleLoginCheck(suggestion); }}
                  >
                    {suggestion}
                  </button>
                {/each}
              </div>
            {/if}
            <UiV2OutlinedField
              label="Почта"
              type="email"
              bind:value={signupEmail}
              autocomplete="email"
              required
              disabled={busy}
              tvImeLock={tv}
            />
            {#if errorText}
              <p class="auth-form__error" role="alert">{errorText}</p>
            {/if}
            <button type="submit" class="auth-btn auth-btn--primary" disabled={busy}>
              {isSubmitting ? 'Регистрация…' : 'Создать аккаунт'}
            </button>
            <button
              type="button"
              class="auth-btn auth-btn--subtle"
              disabled={busy}
              onclick={() => void cancelOAuthSignup()}
            >
              Отмена
            </button>
          </form>

        {:else if panel === 'oauthWeb'}
          <form class="auth-form" onsubmit={handleWebOAuthSubmit}>
            <div class="auth-web-oauth__steps">
              <button
                type="button"
                class="auth-btn auth-btn--subtle auth-web-oauth__reopen"
                onclick={() => {
                  if (webOAuthAuthUrl) window.open(webOAuthAuthUrl, 'anixapp-oauth', 'width=520,height=680,noopener');
                }}
              >
                {@html iconExternalLink(16)}
                <span>Открыть окно {providerLabel[webOAuthProvider]} ещё раз</span>
              </button>
            </div>
            <UiV2OutlinedField
              label="Ссылка после авторизации"
              type="url"
              bind:value={webOAuthUrlInput}
              required
              disabled={busy}
            />
            {#if errorText}
              <p class="auth-form__error" role="alert">{errorText}</p>
            {/if}
            <button type="submit" class="auth-btn auth-btn--primary" disabled={busy}>
              {isSubmitting ? 'Проверка…' : 'Продолжить'}
            </button>
            {#if canQrLogin}
              <button
                type="button"
                class="auth-btn auth-btn--subtle"
                disabled={busy}
                onclick={() => openQrLogin()}
              >
                {@html iconQrCode(18)}
                <span>Или войти по QR-коду</span>
              </button>
            {/if}
            <p class="auth-switch">
              <button type="button" class="auth-link" disabled={busy} onclick={backToRoot}>
                Вернуться ко входу
              </button>
            </p>
          </form>

        {:else if panel === 'qr'}
          <div class="auth-form auth-qr" class:auth-qr--tv={tv}>
            <div class="auth-qr__frame" class:auth-qr__frame--dim={qrLoginState !== 'waiting' && qrLoginState !== 'scanned'}>
              {#if qrLoginSvg}
                {@html qrLoginSvg}
              {:else}
                <div class="auth-qr__ph" aria-hidden="true"></div>
              {/if}
            </div>

            {#if qrLoginPin && (qrLoginState === 'waiting' || qrLoginState === 'scanned')}
              <div class="auth-qr__pin-wrap" aria-label="PIN-код подтверждения {qrLoginPin}">
                <span class="auth-qr__pin-label">PIN-код</span>
                <div class="auth-qr__pin-digits" aria-hidden="true">
                  {#each String(qrLoginPin).split('') as ch}
                    <span class="auth-qr__pin-digit">{ch}</span>
                  {/each}
                </div>
              </div>
            {/if}

            {#if qrLoginState === 'loading'}
              <p class="auth-form__info" role="status">Создаю QR-код…</p>
            {:else if qrLoginState === 'waiting'}
              <p class="auth-qr__hint">Откройте Anixart на телефоне и отсканируйте код для входа.</p>
            {:else if qrLoginState === 'scanned'}
              <p class="auth-form__info" role="status">
                Код отсканирован. Подтвердите вход на телефоне{qrLoginPin ? ` (PIN: ${qrLoginPin})` : ''}.
              </p>
            {:else if qrLoginState === 'expired'}
              <p class="auth-form__error" role="alert">Срок действия QR-кода истёк.</p>
            {:else if qrLoginState === 'declined'}
              <p class="auth-form__error" role="alert">Вход отклонён на телефоне.</p>
            {:else}
              <p class="auth-form__error" role="alert">Не удалось создать QR-код. Проверьте соединение.</p>
            {/if}

            {#if qrLoginState === 'expired' || qrLoginState === 'declined' || qrLoginState === 'error'}
              <button
                type="button"
                class="auth-btn auth-btn--primary"
                onclick={() => void startQrLogin()}
              >
                {@html iconRefreshCw(18)}
                <span>Новый QR-код</span>
              </button>
            {/if}

            {#if !tv}
              <p class="auth-switch">
                <button type="button" class="auth-link" onclick={backToRoot}>
                  Войти по почте или паролю
                </button>
              </p>
            {/if}
          </div>
        {/if}
      </div>
    {/key}
  {/if}
{/snippet}

{#snippet legalFooter()}
  <footer class="auth-page__legal">
    <p class="auth-page__legal-text">
      Регистрируясь или продолжая пользоваться приложением, вы принимаете условия
      <button type="button" class="auth-page__legal-link" onclick={() => openLegalUrl(ANIXART_TERMS_URL)}>
        Пользовательского соглашения Anixart
      </button>
      и подтверждаете, что ознакомлены с
      <button type="button" class="auth-page__legal-link" onclick={() => openLegalUrl(ANIXART_PRIVACY_URL)}>
        Политикой конфиденциальности Anixart
      </button>.
      <button
        type="button"
        class="auth-page__legal-link"
        onclick={() => openAnixappLegal({ step: 'terms', offerDontShow: false })}
      >
        Условия AnixApp
      </button>
    </p>
  </footer>
{/snippet}

{#if tv}
  <!-- ══════════════════ ANDROID TV / TV WEB ══════════════════ -->
  <div class="auth-page auth-page--tv" role="main" aria-label="Авторизация">
    <div class="auth-tv__stage">
      <div class="auth-tv__brand">
        <img class="auth-tv__logo" src={appLogoSrc} alt="" />
        <div class="auth-tv__wordmark">AnixApp</div>
        {#if panel !== 'tvHub'}
          <button
            bind:this={tvBackBtn}
            type="button"
            class="auth-tv__back"
            onclick={stepBack}
          >
            {@html iconArrowLeft(20)}
            <span>Назад</span>
          </button>
        {/if}
      </div>

      <div class="auth-tv__content">
        {#key panelKey}
          <div class="auth-panel-stage">
            <h1 class="auth-tv__heading">{panelTitle}</h1>
            {#if panel !== 'tvHub'}
              <p class="auth-tv__sub">{panelSubtitle}</p>
            {/if}

            {#if panel === 'tvHub'}
              <div class="auth-tv__hub">
                {#if canQrLogin}
                  <button
                    bind:this={tvPrimaryBtn}
                    type="button"
                    class="auth-tv__pill auth-tv__pill--wide"
                    onclick={() => openQrLogin()}
                  >
                    <span class="auth-tv__pill-ico">{@html iconQrCode(22)}</span>
                    <span class="auth-tv__pill-text">QR-код с телефона</span>
                  </button>
                {/if}

                <div class="auth-tv__grid">
                  {#each OAUTH_PROVIDERS as provider (provider.id)}
                    <button
                      type="button"
                      class="auth-tv__pill"
                      disabled={busy}
                      onclick={() => void handleOAuth(provider.id)}
                    >
                      <span class="auth-tv__pill-ico">
                        <OAuthBrandIcon provider={provider.id} size={24} />
                      </span>
                      <span class="auth-tv__pill-text">{provider.label}</span>
                    </button>
                  {/each}
                </div>

                <button
                  type="button"
                  class="auth-tv__pill auth-tv__pill--wide"
                  onclick={() => goPanel('signin')}
                >
                  <span class="auth-tv__pill-ico">{@html iconMail(21)}</span>
                  <span class="auth-tv__pill-text">Почта или никнейм</span>
                </button>

                <div class="auth-tv__reg-row">
                  <span class="auth-tv__reg-muted">Нет профиля?</span>
                  <button type="button" class="auth-tv__reg-btn" onclick={openRegister}>
                    Регистрация
                  </button>
                </div>

                {#if allowGuest && onDismiss}
                  <button
                    type="button"
                    class="auth-tv__pill auth-tv__pill--wide auth-tv__pill--skip"
                    onclick={onDismiss}
                  >
                    <span class="auth-tv__pill-text">Пропустить</span>
                  </button>
                {/if}
              </div>
            {:else}
              <div class="auth-tv__subpanel" bind:this={tvSubpanelEl}>
                {@render authSubPanels()}
              </div>
            {/if}
          </div>
        {/key}
      </div>
    </div>

    {@render legalFooter()}
  </div>

{:else}
  <!-- ══════════════════ PC DESKTOP / WEB / ANDROID MOBILE ══════════════════ -->
  <div
    class="auth-page"
    class:auth-page--desktop={!isCompactMobile}
    class:auth-page--mobile={isCompactMobile}
    role="main"
    aria-label="Авторизация"
  >
    <header class="auth-page__topbar" class:auth-page__topbar--electron={hasWindowApi}>
      <div class="auth-page__topbar-left">
        {#if isCompactMobile || panel !== 'signin'}
          <span class="auth-page__brand-mini">
            <img src={appLogoSrc} alt="" class="auth-page__brand-mini-img" />
            <span>AnixApp</span>
          </span>
        {/if}
      </div>

      <div class="auth-page__topbar-right">
        <ConnectionBanner onRetry={onConnectionRetry} />
        {#if hasWindowApi && !isCompactMobile}
          <div class="titlebar__controls">
            <UiV2Tooltip text="Свернуть">
              <button
                type="button"
                class="titlebar__btn titlebar__btn--min"
                aria-label="Свернуть"
                onclick={() => window.electron?.window?.minimize?.()}
              ></button>
            </UiV2Tooltip>
            <UiV2Tooltip text={isMaximized ? 'Восстановить' : 'Развернуть'}>
              <button
                type="button"
                class="titlebar__btn titlebar__btn--max"
                class:titlebar__btn--max-restore={isMaximized}
                aria-label={isMaximized ? 'Восстановить' : 'Развернуть'}
                onclick={() => window.electron?.window?.maximize?.()}
              ></button>
            </UiV2Tooltip>
            <UiV2Tooltip text="Закрыть">
              <button
                type="button"
                class="titlebar__btn titlebar__btn--close"
                aria-label="Закрыть"
                onclick={() => window.electron?.window?.close?.()}
              ></button>
            </UiV2Tooltip>
          </div>
        {/if}
      </div>
    </header>

    <div class="auth-page__split">
      {#if !isCompactMobile}
        <aside class="auth-page__showcase" aria-hidden="true">
          <div class="auth-page__covers">
            <AuthCoverGrid />
          </div>
          <div class="auth-page__showcase-scrim"></div>
          <div class="auth-page__showcase-inner">
            <div class="auth-page__hero-brand">
              <img class="auth-page__hero-logo" src={appLogoSrc} alt="" />
              <div>
                <div class="auth-page__hero-name">AnixApp</div>
                {#if appVersion}
                  <div class="auth-page__hero-ver">v{appVersion}</div>
                {/if}
              </div>
            </div>
            <p class="auth-page__hero-tagline">
              Аниме, закладки, расписание и совместный просмотр в современном клиенте.
            </p>
          </div>
        </aside>
      {/if}

      <section class="auth-page__form-col">
        <div class="auth-page__form-scroll">
          <div class="auth-page__form-inner">
            {#if isCompactMobile && panel === 'signin'}
              <div class="auth-page__mobile-head">
                <img class="auth-page__mobile-logo" src={appLogoSrc} alt="" />
              </div>
            {/if}

            {#key panelKey}
              <div class="auth-panel-stage">
                {#if panel !== 'signin'}
                  <button type="button" class="auth-page__back-btn" onclick={stepBack}>
                    {@html iconArrowLeft(18)}
                    <span>Назад</span>
                  </button>
                {/if}

                <h1 class="auth-page__title">{panelTitle}</h1>
                <p class="auth-page__subtitle">{panelSubtitle}</p>

                {@render authSubPanels()}
              </div>
            {/key}
          </div>

          {@render legalFooter()}
        </div>
      </section>
    </div>
  </div>
{/if}

{#if anixappTermsOpen}
  {#key `${anixappLegalStart}:${anixappLegalOfferDontShow}`}
    <AnixappTermsModal
      startStep={anixappLegalStart}
      offerDontShowAgain={anixappLegalOfferDontShow}
      onClose={() => { anixappTermsOpen = false; }}
    />
  {/key}
{/if}
