<script lang="ts">
  import {
    iconArrowLeft,
    iconChevronRight,
    iconX,
    iconPalette,
    iconPause,
    iconSlidersHorizontal,
    iconBan,
    iconBell,
    iconSettings,
    iconEyeOff,
    iconTrash2,
    iconClipboardList,
    iconLogOut,
  } from '../../../../components/icons';
  import { uiv2CustomScroll } from '../../../../actions/uiv2CustomScroll';
  import { FLUO_NAME_COLORS, resolveNameColor, type FluoChatPrefs } from './chat-prefs';
  import { iconStar, iconShieldCheck } from '../../../../components/icons';
  import { resolveCdnAssetUrl } from '../../../../utils/posterUrl';
  import type { LobbyRole } from '../../_types';
  import { loadUserBadges, visibleAppBadges, type AppBadge } from '../../../../services/badges-api';
  import { resolveAnixbackUploadUrl } from '../../../../services/anixback-endpoint';

  type Page = 'main' | 'appearance' | 'pause' | 'filters' | 'blocked' | 'notifications' | 'room';

  type Props = {
    prefs: FluoChatPrefs;
    initialPage?: Page;
    myLogin?: string;
    myAvatar?: string | null;
    myRole?: LobbyRole;
    myProfileId?: number | null;
    iAmHost?: boolean;
    actionLogOpen?: boolean;
    chatEnabled?: boolean;
    controlMode?: 'host' | 'everyone';
    animeSelectMode?: 'host' | 'everyone' | 'vote';
    onupdatePrefs: (patch: Partial<FluoChatPrefs>) => void;
    onunblock: (key: string) => void;
    onclearHidden: () => void;
    onupdateRoomSettings?: (patch: { chatEnabled?: boolean; controlMode?: 'host' | 'everyone'; animeSelectMode?: 'host' | 'everyone' | 'vote' }) => void;
    ontoggleLog?: () => void;
    onleave?: () => void;
    onhideChat: () => void;
    onclose: () => void;
  };

  let {
    prefs,
    initialPage = 'main',
    myLogin = 'Вы',
    myAvatar = null,
    myRole = 'member',
    myProfileId = null,
    iAmHost = false,
    actionLogOpen = false,
    chatEnabled = true,
    controlMode = 'host',
    animeSelectMode = 'host',
    onupdatePrefs,
    onunblock,
    onclearHidden,
    onupdateRoomSettings,
    ontoggleLog,
    onleave,
    onhideChat,
    onclose,
  }: Props = $props();

  let page = $state<Page>('main');
  let myBadges = $state<AppBadge[]>([]);

  $effect(() => {
    page = initialPage;
  });

  $effect(() => {
    const id = Number(myProfileId ?? 0);
    if (id > 0) {
      void loadUserBadges(id).then((list) => {
        myBadges = visibleAppBadges(list);
      });
    } else {
      myBadges = [];
    }
  });

  const titles: Record<Page, string> = {
    main: 'Настройки чата',
    appearance: 'Внешний вид',
    pause: 'Приостановка чата',
    filters: 'Фильтры сообщений',
    blocked: 'Заблокированные',
    notifications: 'Уведомления',
    room: 'Настройки комнаты',
  };

  const previewColor = $derived(
    prefs.highContrastNames
      ? resolveNameColor(myLogin, prefs.nameColorIndex, prefs.highContrastNames)
      : undefined,
  );
</script>

<div class="fc-popover fc-settings" role="dialog" aria-label={titles[page]}>
  <div class="fc-settings__head">
    {#if page !== 'main'}
      <button type="button" class="fc-icon-btn" aria-label="Назад" onclick={() => { page = 'main'; }}>
        {@html iconArrowLeft(15)}
      </button>
    {/if}
    <span class="fc-settings__title">{titles[page]}</span>
    <button type="button" class="fc-icon-btn" aria-label="Закрыть настройки" onclick={onclose}>
      {@html iconX(15)}
    </button>
  </div>

  <div class="fc-settings__scroll uiv2-scroll-area uiv2-scroll-area--y" use:uiv2CustomScroll={{ axis: 'y' }}>
    <div class="uiv2-scroll-area__viewport fc-settings__body" data-uiv2-scroll>
      {#if page === 'main'}
        <button type="button" class="fc-settings__nav" onclick={() => { page = 'appearance'; }}>
          <span class="fc-settings__nav-left">{@html iconPalette(15)} Внешний вид</span>
          {@html iconChevronRight(14)}
        </button>
        <button type="button" class="fc-settings__nav" onclick={() => { page = 'pause'; }}>
          <span class="fc-settings__nav-left">{@html iconPause(15)} Приостановка прокрутки</span>
          <span class="fc-settings__nav-val">
            {prefs.pauseMode === 'off' ? 'Выкл' : prefs.pauseMode === 'hover' ? 'Наведение' : 'Прокрутка'}
            {@html iconChevronRight(14)}
          </span>
        </button>
        <button type="button" class="fc-settings__nav" onclick={() => { page = 'filters'; }}>
          <span class="fc-settings__nav-left">{@html iconSlidersHorizontal(15)} Фильтры</span>
          {@html iconChevronRight(14)}
        </button>
        <button type="button" class="fc-settings__nav" onclick={() => { page = 'blocked'; }}>
          <span class="fc-settings__nav-left">{@html iconBan(15)} Заблокированные</span>
          <span class="fc-settings__nav-val">
            {prefs.blockedUsers.length}
            {@html iconChevronRight(14)}
          </span>
        </button>
        <button type="button" class="fc-settings__nav" onclick={() => { page = 'notifications'; }}>
          <span class="fc-settings__nav-left">{@html iconBell(15)} Уведомления</span>
          {@html iconChevronRight(14)}
        </button>
        {#if iAmHost && onupdateRoomSettings}
          <button type="button" class="fc-settings__nav" onclick={() => { page = 'room'; }}>
            <span class="fc-settings__nav-left">{@html iconSettings(15)} Настройки комнаты</span>
            {@html iconChevronRight(14)}
          </button>
        {/if}

        <div class="fc-settings__divider"></div>
        {#if ontoggleLog}
          <button type="button" class="fc-settings__nav" onclick={() => { ontoggleLog?.(); onclose(); }}>
            <span class="fc-settings__nav-left">{@html iconClipboardList(15)} {actionLogOpen ? 'Скрыть журнал действий' : 'Журнал действий'}</span>
          </button>
        {/if}
        <button type="button" class="fc-settings__nav" onclick={() => { onhideChat(); onclose(); }}>
          <span class="fc-settings__nav-left">{@html iconEyeOff(15)} Скрыть чат</span>
        </button>
        {#if onleave}
          <button type="button" class="fc-settings__nav fc-settings__nav--danger" onclick={() => { onleave?.(); onclose(); }}>
            <span class="fc-settings__nav-left">{@html iconLogOut(15)} Покинуть комнату</span>
          </button>
        {/if}

      {:else if page === 'appearance'}
        <div
          class="fc-settings__preview"
          class:fc-msg--comfortable={prefs.density === 'comfortable'}
          style:font-size={`${prefs.fontSize}px`}
        >
          {#if prefs.replyMode === 'expanded'}
            <div class="fc-msg__reply-ref">
              <span class="fc-msg__reply-arrow" aria-hidden="true">↳</span>
              <span class="fc-msg__reply-author">@Друг</span>
              <span class="fc-msg__reply-text">: Как тебе серия?</span>
            </div>
          {:else}
            <div class="fc-msg__reply-ref fc-msg__reply-ref--compact">
              <span class="fc-msg__reply-arrow" aria-hidden="true">↳</span>
              <span class="fc-msg__reply-author">@Друг</span>
            </div>
          {/if}
          <div class="fc-msg__body">
            {#if prefs.showTimestamps}<time class="fc-time">12:45</time>{/if}
            {#if prefs.showAvatars}
              {#if myAvatar}
                <img class="fc-msg__avatar" src={resolveCdnAssetUrl(myAvatar)} alt="" />
              {:else}
                <span class="fc-msg__avatar fc-msg__avatar--fallback" style:background={resolveNameColor(myLogin, prefs.nameColorIndex)}>{(myLogin[0] ?? '?').toUpperCase()}</span>
              {/if}
            {/if}
            {#if prefs.showBadges}
              {#if prefs.selectedBadgeUrl}
                <img class="fc-msg__custom-badge" src={prefs.selectedBadgeUrl} alt={prefs.selectedBadgeName ?? 'Значок'} />
              {:else if myRole === 'host' || myRole === 'mod'}
                <span class="fc-badge" class:fc-badge--host={myRole === 'host'} class:fc-badge--mod={myRole === 'mod'}>
                  {@html myRole === 'host' ? iconStar(11, false) : iconShieldCheck(11)}
                </span>
              {/if}
            {/if}
            <span class="fc-msg__author" style:color={previewColor}>{myLogin}</span><span class="fc-msg__colon">:</span>{' '}
            <span>Отличная серия!</span>
          </div>
        </div>

        <label class="fc-settings__range">
          <div class="fc-settings__row-top">
            <span>Размер шрифта</span>
            <span>{prefs.fontSize}px</span>
          </div>
          <input
            type="range"
            min="11"
            max="20"
            step="1"
            value={prefs.fontSize}
            oninput={(e) => onupdatePrefs({ fontSize: Number((e.currentTarget as HTMLInputElement).value) })}
          />
        </label>

        <div class="fc-settings__field">
          <span class="fc-settings__field-label">Плотность</span>
          <div class="fc-segmented">
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={prefs.density === 'compact'}
              onclick={() => onupdatePrefs({ density: 'compact' })}
            >Компактно</button>
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={prefs.density === 'comfortable'}
              onclick={() => onupdatePrefs({ density: 'comfortable' })}
            >Свободно</button>
          </div>
        </div>

        <div class="fc-settings__field">
          <span class="fc-settings__field-label">Цвет своего ника</span>
          <div class="fc-colors">
            <button
              type="button"
              class="fc-colors__swatch fc-colors__swatch--auto"
              class:fc-colors__swatch--active={prefs.nameColorIndex === -1}
              title="Авто"
              onclick={() => onupdatePrefs({ nameColorIndex: -1 })}
            >А</button>
            {#each FLUO_NAME_COLORS as c, idx (c)}
              <button
                type="button"
                class="fc-colors__swatch"
                class:fc-colors__swatch--active={prefs.nameColorIndex === idx}
                style:background={c}
                aria-label={`Цвет ${idx + 1}`}
                onclick={() => onupdatePrefs({ nameColorIndex: idx })}
              ></button>
            {/each}
          </div>
        </div>

        <div class="fc-settings__field">
          <span class="fc-settings__field-label">Значок в чате (Anixapp)</span>
          <div class="fc-badges-picker">
            <button
              type="button"
              class="fc-badges-picker__item"
              class:fc-badges-picker__item--active={!prefs.selectedBadgeUrl}
              title="По роли"
              onclick={() => onupdatePrefs({ selectedBadgeUrl: null, selectedBadgeName: null })}
            >Роль</button>
            {#each myBadges as b (b.slug)}
              {@const imgUrl = resolveAnixbackUploadUrl(b.image_url)}
              <button
                type="button"
                class="fc-badges-picker__item"
                class:fc-badges-picker__item--active={prefs.selectedBadgeUrl === imgUrl}
                title={b.name}
                onclick={() => onupdatePrefs({ selectedBadgeUrl: imgUrl, selectedBadgeName: b.name })}
              >
                <img src={imgUrl} alt={b.name} />
              </button>
            {/each}
          </div>
        </div>

        <label class="fc-toggle">
          <span>Цветные никнеймы</span>
          <input type="checkbox" checked={prefs.highContrastNames} onchange={(e) => onupdatePrefs({ highContrastNames: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Временные метки</span>
          <input type="checkbox" checked={prefs.showTimestamps} onchange={(e) => onupdatePrefs({ showTimestamps: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Значки ролей</span>
          <input type="checkbox" checked={prefs.showBadges} onchange={(e) => onupdatePrefs({ showBadges: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Аватары в сообщениях</span>
          <input type="checkbox" checked={prefs.showAvatars} onchange={(e) => onupdatePrefs({ showAvatars: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Подсветка @упоминаний</span>
          <input type="checkbox" checked={prefs.highlightMentions} onchange={(e) => onupdatePrefs({ highlightMentions: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Системные сообщения</span>
          <input type="checkbox" checked={prefs.showSystemMessages} onchange={(e) => onupdatePrefs({ showSystemMessages: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Показывать GIF</span>
          <input type="checkbox" checked={prefs.showGifs} onchange={(e) => onupdatePrefs({ showGifs: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Анимация GIF</span>
          <input type="checkbox" checked={prefs.showGifAnimations} onchange={(e) => onupdatePrefs({ showGifAnimations: e.currentTarget.checked })} />
        </label>

        <div class="fc-settings__field">
          <span class="fc-settings__field-label">Цитата ответа</span>
          <div class="fc-segmented">
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={prefs.replyMode === 'expanded'}
              onclick={() => onupdatePrefs({ replyMode: 'expanded' })}
            >С текстом</button>
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={prefs.replyMode === 'compact'}
              onclick={() => onupdatePrefs({ replyMode: 'compact' })}
            >Компактно</button>
          </div>
        </div>

      {:else if page === 'pause'}
        <p class="fc-settings__desc">Когда останавливать автопрокрутку при чтении чата:</p>
        {#each [
          { id: 'off', label: 'Выключено', desc: 'Всегда прокручивать к новым сообщениям' },
          { id: 'scroll', label: 'При прокрутке', desc: 'Останавливать, если вы пролистали вверх' },
          { id: 'hover', label: 'При наведении', desc: 'Приостанавливать, когда курсор над чатом' },
        ] as opt (opt.id)}
          <button
            type="button"
            class="fc-radio"
            class:fc-radio--active={prefs.pauseMode === opt.id}
            onclick={() => onupdatePrefs({ pauseMode: opt.id as FluoChatPrefs['pauseMode'] })}
          >
            <span class="fc-radio__dot"></span>
            <span class="fc-radio__body">
              <span class="fc-radio__label">{opt.label}</span>
              <span class="fc-radio__desc">{opt.desc}</span>
            </span>
          </button>
        {/each}

      {:else if page === 'filters'}
        <label class="fc-toggle">
          <span>Скрывать сообщения со ссылками</span>
          <input type="checkbox" checked={prefs.hideLinks} onchange={(e) => onupdatePrefs({ hideLinks: e.currentTarget.checked })} />
        </label>
        <label class="fc-toggle">
          <span>Скрывать сообщения КАПСОМ</span>
          <input type="checkbox" checked={prefs.hideCaps} onchange={(e) => onupdatePrefs({ hideCaps: e.currentTarget.checked })} />
        </label>
        {#if prefs.hiddenPeerIds.length > 0}
          <div class="fc-settings__divider"></div>
          <button type="button" class="fc-settings__nav" onclick={onclearHidden}>
            <span class="fc-settings__nav-left">Показать скрытых ({prefs.hiddenPeerIds.length})</span>
          </button>
        {/if}

      {:else if page === 'blocked'}
        {#if prefs.blockedUsers.length === 0}
          <p class="fc-settings__desc">Список локально заблокированных пользователей пуст.</p>
        {:else}
          {#each prefs.blockedUsers as u (u.key)}
            <div class="fc-blocked-row">
              <span>{u.login}</span>
              <button type="button" class="fc-icon-btn" aria-label={`Разблокировать ${u.login}`} onclick={() => onunblock(u.key)}>
                {@html iconTrash2(14)}
              </button>
            </div>
          {/each}
        {/if}

      {:else if page === 'notifications'}
        <label class="fc-toggle">
          <span>Звук при @упоминании</span>
          <input type="checkbox" checked={prefs.soundMentions} onchange={(e) => onupdatePrefs({ soundMentions: e.currentTarget.checked })} />
        </label>

      {:else if page === 'room'}
        <label class="fc-toggle">
          <span>Чат комнаты включён</span>
          <input
            type="checkbox"
            checked={chatEnabled}
            onchange={(e) => onupdateRoomSettings?.({ chatEnabled: e.currentTarget.checked })}
          />
        </label>
        <div class="fc-settings__field">
          <span class="fc-settings__field-label">Управление воспроизведением</span>
          <div class="fc-segmented">
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={controlMode === 'host'}
              onclick={() => onupdateRoomSettings?.({ controlMode: 'host' })}
            >Только ведущий</button>
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={controlMode === 'everyone'}
              onclick={() => onupdateRoomSettings?.({ controlMode: 'everyone' })}
            >Все</button>
          </div>
        </div>
        <div class="fc-settings__field">
          <span class="fc-settings__field-label">Выбор аниме</span>
          <div class="fc-segmented">
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={animeSelectMode === 'host'}
              onclick={() => onupdateRoomSettings?.({ animeSelectMode: 'host' })}
            >Ведущий</button>
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={animeSelectMode === 'everyone'}
              onclick={() => onupdateRoomSettings?.({ animeSelectMode: 'everyone' })}
            >Все</button>
            <button
              type="button"
              class="fc-segmented__btn"
              class:fc-segmented__btn--active={animeSelectMode === 'vote'}
              onclick={() => onupdateRoomSettings?.({ animeSelectMode: 'vote' })}
            >Голосование</button>
          </div>
        </div>
      {/if}
    </div>
    <div class="uiv2-scroll-area__v-track" aria-hidden="true">
      <div class="uiv2-scroll-area__v-thumb"></div>
    </div>
  </div>
</div>
