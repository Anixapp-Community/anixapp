<script lang="ts">
  import { untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { rightDrawerOrScale } from '../../utils/drawer-transition';
  import { requestOpenExternal } from '../../utils/external-link';
  import { portal } from '../../actions/portal';
  import UiV2OutlinedField from '../uikit-v2/UiV2OutlinedField.svelte';
  import UiV2ScrollArea from '../uikit-v2/UiV2ScrollArea.svelte';
  import UiV2SettingsRow from '../uikit-v2/UiV2SettingsRow.svelte';
  import UiV2Toggle from '../uikit-v2/UiV2Toggle.svelte';
  import UserAvatar from '../UserAvatar.svelte';
  import ProfileMediaEditSheet from '../profile-media/ProfileMediaEditSheet.svelte';
  import { showToast } from '../../stores/toast';
  import { iconX, iconImage, iconChevronLeft } from '../icons';

  type Props = {
    open: boolean;
    onClose: () => void;
    onCreated?: (channelId: number) => void | Promise<void>;
  };

  let { open, onClose, onCreated }: Props = $props();

  const TITLE_MIN = 5;
  const TITLE_MAX = 60;
  const DESC_MIN = 0;
  const DESC_MAX = 1000;

  let title = $state('');
  let description = $state('');
  let commenting = $state(true);
  let suggestions = $state(true);
  let avatarDataUrl = $state('');
  let avatarFileName = $state('avatar.jpg');
  let coverDataUrl = $state('');
  let coverFileName = $state('cover.jpg');
  let mediaEditKind = $state<'avatar' | 'cover' | null>(null);
  let busy = $state(false);
  let localHint = $state('');

  const titleLen = $derived(title.trim().length);
  const descLen = $derived(description.trim().length);
  const titleOk = $derived(titleLen >= TITLE_MIN && titleLen <= TITLE_MAX);
  const descOk = $derived(descLen >= DESC_MIN && descLen <= DESC_MAX);
  const canSubmit = $derived(titleOk && descOk && !busy);

  $effect(() => {
    if (!open) {
      untrack(() => {
        title = '';
        description = '';
        commenting = true;
        suggestions = true;
        avatarDataUrl = '';
        coverDataUrl = '';
        mediaEditKind = null;
        busy = false;
        localHint = '';
      });
    }
  });

  function onWindowKeydown(e: KeyboardEvent) {
    if (!open || mediaEditKind) return;
    if (e.key === 'Escape' && !busy) {
      e.preventDefault();
      onClose();
    }
  }

  function openMediaEditor(target: 'avatar' | 'cover') {
    if (busy) return;
    mediaEditKind = target;
  }

  function onMediaSave(dataUrl: string, name: string) {
    if (mediaEditKind === 'avatar') {
      avatarDataUrl = dataUrl;
      avatarFileName = name || 'avatar.jpg';
    } else if (mediaEditKind === 'cover') {
      coverDataUrl = dataUrl;
      coverFileName = name || 'cover.jpg';
    }
    mediaEditKind = null;
  }

  function onMediaReset() {
    if (mediaEditKind === 'avatar') {
      avatarDataUrl = '';
    } else if (mediaEditKind === 'cover') {
      coverDataUrl = '';
    }
    mediaEditKind = null;
  }

  function errorForCode(code: number): string {
    switch (code) {
      case 2:
        return `Неверное название канала: минимум ${TITLE_MIN} и максимум ${TITLE_MAX} символов.`;
      case 3:
        return `Неверное описание канала: максимум ${DESC_MAX} символов.`;
      case 4:
        return 'Вы превысили допустимый еженедельный лимит по созданию каналов.';
      case 7:
        return 'Создание каналов временно недоступно для вашего аккаунта.';
      default:
        return `Не удалось создать канал (код ${code})`;
    }
  }

  async function submit() {
    if (!canSubmit) {
      if (!titleOk) localHint = `Название: от ${TITLE_MIN} до ${TITLE_MAX} символов`;
      else if (!descOk) localHint = `Описание: до ${DESC_MAX} символов`;
      return;
    }
    const api = window.anixApi?.channel;
    if (!api?.create) {
      showToast('Создание канала недоступно', 'err');
      return;
    }
    busy = true;
    localHint = '';
    try {
      const res = await api.create({
        title: title.trim(),
        description: description.trim(),
        is_commenting_enabled: commenting,
        is_article_suggestion_enabled: suggestions,
      });
      const code = Number(res?.code ?? 0);
      if (code !== 0) {
        const msg = errorForCode(code);
        localHint = msg;
        showToast(msg, 'err');
        return;
      }
      const id = Number(res?.channel?.id ?? 0);
      if (id > 0) {
        const uploads: Promise<unknown>[] = [];
        if (avatarDataUrl && api.uploadAvatar) {
          uploads.push(api.uploadAvatar(id, avatarDataUrl, avatarFileName).catch(() => null));
        }
        if (coverDataUrl && api.uploadCover) {
          uploads.push(api.uploadCover(id, coverDataUrl, coverFileName).catch(() => null));
        }
        if (uploads.length) await Promise.all(uploads);
      }
      showToast('Канал успешно создан', 'ok');
      onClose();
      if (id > 0) await onCreated?.(id);
    } catch (err) {
      const msg = String(err) || 'Не удалось создать канал';
      localHint = msg;
      showToast(msg, 'err');
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="channel-create-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="channel-create-modal-title"
    use:portal
  >
    <button
      type="button"
      class="channel-create-modal__backdrop"
      aria-label="Закрыть"
      disabled={busy}
      onclick={() => { if (!busy) onClose(); }}
      transition:fade={{ duration: 180 }}
    ></button>

    <div
      class="channel-create-modal__panel channel-settings__panel"
      transition:rightDrawerOrScale
    >
      <header class="channel-create-modal__head channel-settings__head">
        <button
          type="button"
          class="channel-create-modal__close channel-create__back"
          aria-label="Назад"
          disabled={busy}
          onclick={onClose}
        >
          {@html iconChevronLeft(18)}
        </button>
        <h2 id="channel-create-modal-title" class="channel-create-modal__title">Создание канала</h2>
        <button
          type="button"
          class="channel-create-modal__close channel-create__close-desk"
          aria-label="Закрыть"
          disabled={busy}
          onclick={onClose}
        >
          {@html iconX(17)}
        </button>
      </header>

      <UiV2ScrollArea class="channel-settings__scroll" fade viewportClass="channel-create-modal__body channel-create-modal__body--profile">
        <div class="channel-create__hero">
          <div
            class="channel-create__banner"
            class:channel-create__banner--empty={!coverDataUrl}
            style={coverDataUrl ? `background-image:url('${coverDataUrl}')` : undefined}
          >
            <div class="channel-create__banner-actions">
              <button
                type="button"
                class="channel-create__pill-btn"
                disabled={busy}
                onclick={() => openMediaEditor('cover')}
              >
                {@html iconImage(14)}
                <span>{coverDataUrl ? 'Заменить обложку' : 'Установить обложку'}</span>
              </button>
              {#if coverDataUrl}
                <button
                  type="button"
                  class="channel-create__pill-btn channel-create__pill-btn--icon"
                  aria-label="Убрать обложку"
                  disabled={busy}
                  onclick={() => { coverDataUrl = ''; }}
                >
                  {@html iconX(14)}
                </button>
              {/if}
            </div>
          </div>

          <div class="channel-create__sheet">
            <div class="channel-create__identity">
              <button
                type="button"
                class="channel-create__avatar"
                aria-label="Выбрать аватар канала"
                disabled={busy}
                onclick={() => openMediaEditor('avatar')}
              >
                {#if avatarDataUrl}
                  <UserAvatar src={avatarDataUrl} label={title || 'Канал'} shape="channel" />
                {:else}
                  <span class="channel-create__avatar-logo" aria-hidden="true">
                    <svg viewBox="0 0 500 500" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M99.0036 129C109.238 128.991 117.538 137.308 117.539 147.571L117.543 314.733C117.543 325.365 126.139 333.984 136.741 333.984C147.344 333.984 155.938 325.364 155.938 314.732V185.926C155.938 175.67 164.229 167.356 174.455 167.356C184.682 167.356 192.972 175.67 192.972 185.926V314.605C192.972 345.751 167.795 371 136.737 371C105.678 371 80.5 345.751 80.5 314.604V147.572C80.5 137.322 88.7819 129.009 99.0036 129ZM400.996 129C411.218 129.009 419.5 137.322 419.5 147.572V314.605C419.5 345.751 394.322 371 363.263 371C332.205 371 307.028 345.751 307.028 314.605V185.926C307.028 175.67 315.318 167.356 325.545 167.356C335.771 167.356 344.062 175.67 344.062 185.926V314.733C344.062 325.365 352.657 333.984 363.259 333.984C373.861 333.984 382.457 325.365 382.457 314.733L382.461 147.571C382.462 137.308 390.762 128.991 400.996 129ZM250 129.16C274.384 129.161 294.15 148.983 294.15 173.435V352.307C294.15 362.524 285.895 370.81 275.707 370.819C265.506 370.828 257.231 362.537 257.231 352.307V171.123C257.231 167.117 253.993 163.869 249.998 163.869C246.003 163.869 242.764 167.117 242.764 171.123V314.222C242.764 324.444 234.501 332.731 224.307 332.731C214.114 332.731 205.85 324.445 205.85 314.222V173.435C205.85 148.983 225.617 129.16 250 129.16Z" fill="currentColor"/>
                    </svg>
                  </span>
                {/if}
                <span class="channel-create-modal__avatar-badge" aria-hidden="true">
                  {@html iconImage(13)}
                </span>
              </button>

              <div class="channel-create__identity-meta">
                <div class="channel-create__preview-name" class:is-empty={!title.trim()}>
                  {title.trim() || 'Новый канал'}
                </div>
                <div class="channel-create__preview-sub">
                  {description.trim() ? 'Канал сообщества' : 'Настройте название, описание и оформление'}
                </div>
              </div>
            </div>

            <div class="uiv2-settings channel-create__sections">
              <section class="uiv2-settings__block">
                <div class="channel-create__fields-card">
                  <UiV2OutlinedField
                    label="Название канала"
                    bind:value={title}
                    maxlength={TITLE_MAX}
                    disabled={busy}
                    class="channel-create__field"
                    hint={`От ${TITLE_MIN} до ${TITLE_MAX} символов · ${titleLen}/${TITLE_MAX}`}
                    error={title.length > 0 && !titleOk}
                  />
                  <UiV2OutlinedField
                    label="Описание"
                    bind:value={description}
                    maxlength={DESC_MAX}
                    multiline
                    rows={3}
                    class="channel-settings__desc channel-create__field"
                    disabled={busy}
                    hint={`${descLen}/${DESC_MAX}`}
                    error={descLen > DESC_MAX}
                  />
                </div>
              </section>

              <section class="uiv2-settings__block">
                <h3 class="uiv2-settings__title">Разрешения</h3>
                <div class="uiv2-settings__group">
                  <UiV2SettingsRow
                    title="Комментарии"
                    desc="Подписчики смогут комментировать записи"
                  >
                    <UiV2Toggle
                      label="Комментарии"
                      checked={commenting}
                      disabled={busy}
                      onChange={(next) => { commenting = next; }}
                    />
                  </UiV2SettingsRow>
                  <UiV2SettingsRow
                    title="Предложение записей"
                    desc="Подписчики смогут предлагать записи"
                  >
                    <UiV2Toggle
                      label="Предложение записей"
                      checked={suggestions}
                      disabled={busy}
                      onChange={(next) => { suggestions = next; }}
                    />
                  </UiV2SettingsRow>
                </div>
              </section>

              <p class="channel-create-modal__legal">
                Создавая канал, вы подтверждаете, что ознакомлены с <a
                  href="https://anixart-app.com/rules"
                  target="_blank"
                  rel="noopener noreferrer"
                  onclick={(e) => {
                    e.preventDefault();
                    requestOpenExternal('https://anixart-app.com/rules');
                  }}
                >правилами сообщества</a>.
              </p>

              {#if localHint}
                <p class="channel-create-modal__hint" role="alert">{localHint}</p>
              {/if}
            </div>
          </div>
        </div>
      </UiV2ScrollArea>

      <footer class="channel-create-modal__foot">
        <button
          type="button"
          class="channel-create__submit-btn"
          disabled={!canSubmit}
          onclick={() => void submit()}
        >
          {busy ? 'Создание…' : 'Создать канал'}
        </button>
      </footer>
    </div>

    {#if mediaEditKind}
      <ProfileMediaEditSheet
        kind={mediaEditKind}
        title={mediaEditKind === 'avatar' ? 'Аватар канала' : 'Обложка канала'}
        login={title.trim() || 'Новый канал'}
        avatarUrl={avatarDataUrl || null}
        coverUrl={coverDataUrl || null}
        preview={{
          status: description.trim() || 'Канал сообщества',
          meta: 'Предпросмотр оформления',
        }}
        canReset={mediaEditKind === 'avatar' ? !!avatarDataUrl : !!coverDataUrl}
        {busy}
        onClose={() => { mediaEditKind = null; }}
        onSave={onMediaSave}
        onReset={onMediaReset}
      />
    {/if}
  </div>
{/if}
