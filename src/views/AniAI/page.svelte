<script lang="ts">
  import { uiDuration } from '../../utils/ui-motion';
  import { onDestroy, onMount, tick } from 'svelte';
  import { fade } from 'svelte/transition';
  import {
    aniAiProfileStatusMap,
    AniAiApiError,
    attachAniAiLive,
    deleteAniAiConversation,
    fetchAniAiConversation,
    fetchAniAiConversations,
    fetchAniAiMe,
    releasePosterUrl,
    sendAniAiFeedback,
    stopAniAiAnswer,
    streamAniAiChat,
    syncAniAiUserProfile,
    type AniAiConversation,
    type AniAiMessage,
    type AniAiQuota,
    type AniAiReleaseCard,
    type AniAiStreamEvent,
    type AniAiStyle,
  } from '../../services/aniai-api';
  import {
    iconArrowUp,
    iconCheck,
    iconCopy,
    iconFilm,
    iconMessageCircle,
    iconPlus,
    iconRefreshCw,
    iconSparkles,
    iconStar,
    iconTags,
    iconThumbsDown,
    iconThumbsUp,
    iconTrash2,
    iconX,
  } from '../../components/uikit-v3/icons';
  import { isAuthenticated } from '../../stores/auth';
  import { openSupportModal } from '../../stores/support-promo';
  import { titlebarPageDock } from '../../stores/titlebar-page-dock';
  import { isMobileMode } from '../../platform/mobile';
  import { uiScrollBehavior, isTvMode } from '../../platform/tv';
  import { rightDrawerOrScale } from '../../utils/drawer-transition';
  import { renderAniAiMarkdown } from './markdown';
  import AniAiLogo from './AniAiLogo.svelte';
  import ReleaseCarousel from '../../components/anime/ReleaseCarousel.svelte';
  import ReleaseCard from '../../components/anime/ReleaseCard.svelte';
  import type { ReleaseCardData } from '../../types/release';

  function toReleaseCardData(card: AniAiReleaseCard): ReleaseCardData {
    return {
      id: card.id,
      titleRu: card.title_ru,
      titleEn: card.title_original ?? undefined,
      poster: releasePosterUrl(card) ?? undefined,
      rating: card.grade ?? undefined,
      voteCount: card.vote_count ?? undefined,
      episodesReleased: card.episodes_released ?? undefined,
      episodesTotal: card.episodes_total ?? undefined,
      year: card.year != null ? String(card.year) : undefined,
      genres: card.genres?.length ? card.genres.join(', ') : undefined,
      status: card.status ?? undefined,
      studio: card.studio ?? undefined,
      category: card.category ?? undefined,
      season: card.season ?? undefined,
      listStatus: $aniAiProfileStatusMap.get(card.id),
    };
  }

  const DEFAULT_TOPICS = [
    'Подбери аниме на вечер по настроению',
    'Какие онгоинги выходят сегодня?',
    'Посоветуй что-то похожее на «Атаку титанов»',
  ];

  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let available = $state(true);
  let userName = $state<string | null>(null);
  let quota = $state<AniAiQuota | null>(null);
  let starters = $state<string[]>([]);
  let conversations = $state<AniAiConversation[]>([]);
  let activeId = $state<string | null>(null);
  let activeTitle = $state<string | null>(null);
  let messages = $state<AniAiMessage[]>([]);

  const STYLE_OPTIONS: Array<{ id: AniAiStyle; label: string }> = [
    { id: 'concise', label: 'Краткий' },
    { id: 'balanced', label: 'Обычный' },
    { id: 'creative', label: 'Креативный' },
  ];

  function loadSavedStyle(): AniAiStyle {
    try {
      const v = localStorage.getItem('aniai_style');
      if (v === 'concise' || v === 'balanced' || v === 'creative') return v;
    } catch {
      /* ignore */
    }
    return 'balanced';
  }

  let responseStyle = $state<AniAiStyle>(loadSavedStyle());

  function setResponseStyle(next: AniAiStyle) {
    responseStyle = next;
    try {
      localStorage.setItem('aniai_style', next);
    } catch {
      /* ignore */
    }
  }

  let input = $state('');
  let streaming = $state(false);
  let streamStatus = $state<string | null>(null);
  let streamText = $state('');
  let streamCards = $state<AniAiReleaseCard[]>([]);
  let copiedId = $state<number | null>(null);
  let drawerOpen = $state(false);

  let streamCtrl: AbortController | null = null;
  let listEl = $state<HTMLDivElement | null>(null);
  let inputEl = $state<HTMLTextAreaElement | null>(null);

  const desktopDockEnabled = $derived(!isMobileMode() && !isTvMode());
  const displayTopics = $derived((starters.length > 0 ? starters : DEFAULT_TOPICS).slice(0, 4));

  function topicIcon(index: number): string {
    const icons = [iconSparkles(15), iconFilm(15), iconStar(15, false), iconTags(15)];
    return icons[index % icons.length];
  }

  $effect(() => {
    if (!desktopDockEnabled) {
      titlebarPageDock.set(null);
      return;
    }
    const isDrawer = drawerOpen;
    const rem = quota ? quota.remaining : undefined;
    const chatTitle = activeTitle && activeId ? activeTitle : undefined;
    titlebarPageDock.set({
      pageTitle: 'AniAI',
      subtitle: chatTitle,
      actions: [
        {
          id: 'new-chat',
          label: 'Новый чат',
          icon: iconPlus(16),
          position: 'right',
          onClick: () => startNewChat(),
        },
        {
          id: 'chats',
          label: 'Чаты и лимит',
          icon: iconMessageCircle(16),
          position: 'right',
          active: isDrawer,
          badge: rem,
          ariaExpanded: isDrawer,
          onClick: () => {
            drawerOpen = !drawerOpen;
          },
        },
      ],
    });
  });

  async function scrollToBottom(smooth = false) {
    await tick();
    if (!listEl) return;
    listEl.scrollTo({
      top: listEl.scrollHeight,
      behavior: smooth ? uiScrollBehavior() : 'auto',
    });
  }

  function resizeInput() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(150, Math.max(40, inputEl.scrollHeight))}px`;
  }

  async function bootstrap() {
    loading = true;
    loadError = null;
    try {
      const [me, convs] = await Promise.all([fetchAniAiMe(), fetchAniAiConversations()]);
      userName = me.login || me.name || null;
      quota = me.quota;
      starters = me.starters;
      available = me.available;
      conversations = convs;
      void syncAniAiUserProfile(me.user_id);
    } catch (err) {
      loadError = err instanceof AniAiApiError ? err.message : 'Не удалось загрузить AniAI';
    } finally {
      loading = false;
    }
  }

  async function openConversation(id: string) {
    if (streaming && activeId === id) return;
    streamCtrl?.abort();
    streamCtrl = null;
    streaming = false;
    streamStatus = null;
    streamText = '';
    streamCards = [];
    activeId = id;
    activeTitle = conversations.find((c) => c.id === id)?.title ?? null;
    drawerOpen = false;
    try {
      const data = await fetchAniAiConversation(id);
      if (activeId !== id) return;
      activeTitle = data.conversation.title;
      messages = data.messages;
      void scrollToBottom(false);

      const ctrl = new AbortController();
      streamCtrl = ctrl;
      const attached = await attachAniAiLive(
        id,
        (ev) => handleStreamEvent(ev, id),
        ctrl.signal,
      ).catch(() => false);
      if (!attached && streamCtrl === ctrl) {
        streamCtrl = null;
      }
    } catch (err) {
      loadError = err instanceof AniAiApiError ? err.message : 'Не удалось открыть чат';
    }
  }

  function startNewChat() {
    streamCtrl?.abort();
    streamCtrl = null;
    streaming = false;
    streamStatus = null;
    streamText = '';
    streamCards = [];
    activeId = null;
    activeTitle = null;
    messages = [];
    drawerOpen = false;
    void tick().then(() => inputEl?.focus());
  }

  async function removeConversation(id: string, e: MouseEvent) {
    e.stopPropagation();
    try {
      await deleteAniAiConversation(id);
      conversations = conversations.filter((c) => c.id !== id);
      if (activeId === id) startNewChat();
    } catch {
      /* ignore */
    }
  }

  function handleStreamEvent(ev: AniAiStreamEvent, expectedConvId?: string) {
    if (expectedConvId && activeId && activeId !== expectedConvId) return;
    if (ev.type === 'meta') {
      activeId = ev.conversation_id;
      activeTitle = ev.title;
      quota = ev.quota;
      streaming = true;
      const exists = conversations.some((c) => c.id === ev.conversation_id);
      if (!exists) {
        conversations = [
          {
            id: ev.conversation_id,
            title: ev.title,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            messages: 1,
          },
          ...conversations,
        ];
      }
      return;
    }
    if (ev.type === 'status') {
      streamStatus = ev.text;
      return;
    }
    if (ev.type === 'delta') {
      streamStatus = null;
      streamText += ev.text;
      void scrollToBottom(false);
      return;
    }
    if (ev.type === 'cards') {
      streamCards = ev.releases;
      void scrollToBottom(false);
      return;
    }
    if (ev.type === 'done') {
      streaming = false;
      streamStatus = null;
      streamText = '';
      streamCards = [];
      quota = ev.quota;
      if (!messages.some((m) => m.id === ev.message.id)) {
        messages = [...messages, ev.message];
      }
      void scrollToBottom(true);
      void fetchAniAiConversations().then((list) => {
        conversations = list;
      }).catch(() => undefined);
      return;
    }
    if (ev.type === 'error') {
      streaming = false;
      streamStatus = null;
      if (ev.quota) quota = ev.quota;
      loadError = ev.message;
    }
  }

  async function sendMessage(textOverride?: string, regenerate = false) {
    if (streaming) return;
    const text = (textOverride ?? input).trim();
    if (!regenerate && !text) return;

    loadError = null;
    if (!regenerate) {
      input = '';
      resizeInput();
      messages = [
        ...messages,
        {
          id: -Date.now(),
          role: 'user',
          content: text,
          attachments: null,
          feedback: null,
          created_at: new Date().toISOString(),
        },
      ];
    } else if (messages.length && messages[messages.length - 1].role === 'assistant') {
      messages = messages.slice(0, -1);
    }

    streaming = true;
    streamStatus = 'Думает…';
    streamText = '';
    streamCards = [];
    void scrollToBottom(true);

    const ctrl = new AbortController();
    streamCtrl = ctrl;

    try {
      await streamAniAiChat(
        {
          ...(regenerate ? { regenerate: true } : { message: text }),
          conversation_id: activeId,
          style: responseStyle,
        },
        (ev) => handleStreamEvent(ev),
        ctrl.signal,
      );
    } catch (err) {
      if (!ctrl.signal.aborted) {
        loadError = err instanceof AniAiApiError ? err.message : 'Ошибка при отправке запроса';
      }
    } finally {
      if (streamCtrl === ctrl) streamCtrl = null;
      streaming = false;
      streamStatus = null;
    }
  }

  async function stopGenerating() {
    const id = activeId;
    streamCtrl?.abort();
    streamCtrl = null;
    streaming = false;
    streamStatus = null;
    if (id) {
      await stopAniAiAnswer(id).catch(() => undefined);
      void openConversation(id);
    }
  }

  async function copyMessage(m: AniAiMessage) {
    try {
      await navigator.clipboard.writeText(m.content);
      copiedId = m.id;
      setTimeout(() => {
        if (copiedId === m.id) copiedId = null;
      }, 1500);
    } catch {
      /* ignore */
    }
  }

  async function toggleFeedback(m: AniAiMessage, value: -1 | 1) {
    if (m.id <= 0) return;
    const next = m.feedback === value ? 0 : value;
    m.feedback = next === 0 ? null : next;
    messages = [...messages];
    await sendAniAiFeedback(m.id, next).catch(() => undefined);
  }

  function onComposerKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  }

  function onWindowKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && drawerOpen) drawerOpen = false;
  }

  function formatResetTime(iso: string): string {
    try {
      return new Date(iso).toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Moscow',
      });
    } catch {
      return '00:00';
    }
  }

  onMount(() => {
    void bootstrap();
    window.addEventListener('keydown', onWindowKeyDown);
  });

  onDestroy(() => {
    streamCtrl?.abort();
    window.removeEventListener('keydown', onWindowKeyDown);
    if (desktopDockEnabled) titlebarPageDock.set(null);
  });
</script>

<div class="aniai-shell">
  <div class="aniai-surface">
    {#if !desktopDockEnabled}
      <div class="aniai-mobile-bar">
        <span class="aniai-mobile-title">{activeTitle || 'AniAI'}</span>
        <div class="aniai-mobile-actions">
          <button type="button" class="aniai-icon-btn" onclick={startNewChat} title="Новый чат">
            {@html iconPlus(17)}
          </button>
          <button type="button" class="aniai-icon-btn" onclick={() => { drawerOpen = true; }} title="Чаты и лимит">
            {@html iconMessageCircle(17)}
          </button>
        </div>
      </div>
    {/if}

    <div class="aniai-scroll" class:aniai-scroll--welcome={!$isAuthenticated || loading || (messages.length === 0 && !streaming)} bind:this={listEl}>
      {#if !$isAuthenticated}
        <div class="aniai-welcome">
          <AniAiLogo size={64} mode="welcome" />
          <h1>AniAI</h1>
          <p>Войдите в аккаунт Anixart, чтобы начать чат.</p>
        </div>
      {:else if loading}
        <div class="aniai-welcome">
          <AniAiLogo size={58} mode="active" />
          <p>Загрузка…</p>
        </div>
      {:else if messages.length === 0 && !streaming}
        <div class="aniai-welcome">
          <AniAiLogo size={68} mode="welcome" />
          <h1>{userName ? `С возвращением, ${userName}. С чего начнём?` : 'AniAI. С чего начнём?'}</h1>
          {#if !available}
            <div class="aniai-notice">Нейросеть временно недоступна.</div>
          {/if}
        </div>
      {:else}
        <div class="aniai-thread">
          {#each messages as m, idx (m.id)}
            {#if m.role === 'user'}
              <div class="aniai-msg aniai-msg--user">
                <div class="aniai-bubble-user">{m.content}</div>
              </div>
            {:else}
              <div class="aniai-msg aniai-msg--assistant">
                <div class="aniai-md">{@html renderAniAiMarkdown(m.content)}</div>
                {#if m.attachments?.releases?.length}
                  <div class="aniai-carousel-wrap">
                    <ReleaseCarousel measureKey={m.attachments.releases.length} fadeColor="#050609">
                      {#each m.attachments.releases as card (card.id)}
                        <div class="ui-carousel__item">
                          <ReleaseCard data={toReleaseCardData(card)} variant="vertical" />
                        </div>
                      {/each}
                    </ReleaseCarousel>
                  </div>
                {/if}
                <div class="aniai-msg__actions">
                  <button type="button" class="aniai-act" title="Копировать" onclick={() => copyMessage(m)}>
                    {@html copiedId === m.id ? iconCheck(14) : iconCopy(14)}
                  </button>
                  <button
                    type="button"
                    class="aniai-act"
                    class:aniai-act--on={m.feedback === 1}
                    title="Полезно"
                    onclick={() => toggleFeedback(m, 1)}
                  >
                    {@html iconThumbsUp(14)}
                  </button>
                  <button
                    type="button"
                    class="aniai-act"
                    class:aniai-act--on={m.feedback === -1}
                    title="Неточно"
                    onclick={() => toggleFeedback(m, -1)}
                  >
                    {@html iconThumbsDown(14)}
                  </button>
                  {#if idx === messages.length - 1 && !streaming}
                    <button
                      type="button"
                      class="aniai-act"
                      title="Сгенерировать заново"
                      onclick={() => sendMessage(undefined, true)}
                    >
                      {@html iconRefreshCw(14)}
                    </button>
                  {/if}
                </div>
              </div>
            {/if}
          {/each}

          {#if streaming}
            <div class="aniai-msg aniai-msg--assistant">
              {#if streamStatus && !streamText}
                <div class="aniai-status">
                  <AniAiLogo size={16} mode="active" />
                  <span>{streamStatus}</span>
                </div>
              {/if}
              {#if streamText}
                <div class="aniai-md">{@html renderAniAiMarkdown(streamText)}</div>
              {/if}
              {#if streamCards.length > 0}
                <div class="aniai-carousel-wrap">
                  <ReleaseCarousel measureKey={streamCards.length} fadeColor="#050609">
                    {#each streamCards as card (card.id)}
                      <div class="ui-carousel__item">
                        <ReleaseCard data={toReleaseCardData(card)} variant="vertical" />
                      </div>
                    {/each}
                  </ReleaseCarousel>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>

    {#if loadError}
      <div class="aniai-error">{loadError}</div>
    {/if}

    <div class="aniai-composer-wrap">
      {#if $isAuthenticated && available && !loading && messages.length === 0 && !streaming}
        <div class="aniai-topics" transition:fade={{ duration: uiDuration(150) }}>
          {#each displayTopics as topic, idx (topic)}
            <button type="button" class="aniai-topic" onclick={() => sendMessage(topic)}>
              <span class="aniai-topic__ico" aria-hidden="true">{@html topicIcon(idx)}</span>
              <span class="aniai-topic__text">{topic}</span>
            </button>
          {/each}
        </div>
      {/if}
      <div class="aniai-composer">
        <textarea
          bind:this={inputEl}
          bind:value={input}
          rows="1"
          placeholder="Спроси AniAI о чём угодно…"
          disabled={!$isAuthenticated || !available}
          oninput={resizeInput}
          onkeydown={onComposerKeyDown}
        ></textarea>
        <div class="aniai-composer__bar">
          <div class="aniai-composer__meta">
            <span class="aniai-model-pill">
              <span class="aniai-model-pill__ico" aria-hidden="true">
                <AniAiLogo size={14} mode={streaming ? 'active' : 'static'} />
              </span>
              <span>MiniMax M4</span>
            </span>
            <div class="aniai-style-switch" role="group" aria-label="Стиль ответа">
              {#each STYLE_OPTIONS as opt (opt.id)}
                <button
                  type="button"
                  class="aniai-style-btn"
                  class:aniai-style-btn--on={responseStyle === opt.id}
                  onclick={() => setResponseStyle(opt.id)}
                >
                  {opt.label}
                </button>
              {/each}
            </div>
            {#if quota}
              {@const quotaRatio = quota.limit > 0 ? Math.max(0, Math.min(1, quota.remaining / quota.limit)) : 0}
              {@const quotaColor = quotaRatio <= 0.15 ? '#ef4444' : quotaRatio <= 0.4 ? '#fbbf24' : '#93c5fd'}
              <span class="aniai-quota-inline" title="Осталось запросов: {quota.remaining} из {quota.limit}">
                <svg class="aniai-quota-ring" width="14" height="14" viewBox="0 0 18 18" aria-hidden="true">
                  <circle cx="9" cy="9" r="6.5" fill="none" stroke="rgba(255, 255, 255, 0.14)" stroke-width="2.2" />
                  <circle
                    cx="9"
                    cy="9"
                    r="6.5"
                    fill="none"
                    stroke={quotaColor}
                    stroke-width="2.2"
                    stroke-linecap="round"
                    pathLength="100"
                    stroke-dasharray="{Math.round(quotaRatio * 100)} 100"
                    transform="rotate(-90 9 9)"
                  />
                </svg>
                <span>{quota.remaining} / {quota.limit}</span>
              </span>
            {/if}
          </div>
          {#if streaming}
            <button
              type="button"
              class="aniai-send aniai-send--stop"
              title="Остановить"
              aria-label="Остановить"
              onclick={stopGenerating}
            >
              <span class="aniai-stop-sq"></span>
            </button>
          {:else}
            <button
              type="button"
              class="aniai-send"
              disabled={!$isAuthenticated || !available || !input.trim()}
              title="Отправить"
              aria-label="Отправить"
              onclick={() => sendMessage()}
            >
              {@html iconArrowUp(16)}
            </button>
          {/if}
        </div>
      </div>
    </div>
  </div>
</div>

{#if drawerOpen}
  <button
    type="button"
    class="aniai-drawer-backdrop"
    aria-label="Закрыть панель чатов"
    transition:fade={{ duration: uiDuration(180) }}
    onclick={() => { drawerOpen = false; }}
  ></button>
  <aside class="aniai-drawer" transition:rightDrawerOrScale aria-label="Чаты AniAI">
    <div class="aniai-drawer__head">
      <h2 class="aniai-drawer__title">Чаты AniAI</h2>
      <div class="aniai-drawer__head-actions">
        <button type="button" class="aniai-drawer__icon-btn" title="Новый чат" aria-label="Новый чат" onclick={startNewChat}>
          {@html iconPlus(17)}
        </button>
        <button type="button" class="aniai-drawer__icon-btn" title="Закрыть" aria-label="Закрыть" onclick={() => { drawerOpen = false; }}>
          {@html iconX(17)}
        </button>
      </div>
    </div>

    <div class="aniai-drawer__list">
      {#if conversations.length === 0}
        <p class="aniai-drawer__empty">История чатов пуста</p>
      {:else}
        {#each conversations as c (c.id)}
          <div
            class="aniai-conv"
            class:aniai-conv--active={activeId === c.id}
            role="button"
            tabindex="0"
            onclick={() => openConversation(c.id)}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void openConversation(c.id);
              }
            }}
          >
            <span class="aniai-conv__icon" aria-hidden="true">{@html iconMessageCircle(15)}</span>
            <span class="aniai-conv__title">{c.title}</span>
            <button
              type="button"
              class="aniai-conv__del"
              title="Удалить чат"
              aria-label="Удалить чат"
              onclick={(e) => removeConversation(c.id, e)}
            >
              {@html iconTrash2(14)}
            </button>
          </div>
        {/each}
      {/if}
    </div>

    {#if quota}
      <div class="aniai-quota">
        <div class="aniai-quota__top">
          <span>Запросы сегодня</span>
          <strong>{quota.remaining} / {quota.limit}</strong>
        </div>
        <div class="aniai-quota__bar">
          <div
            class="aniai-quota__fill"
            style:width={quota.limit > 0 ? `${Math.min(100, Math.round((quota.remaining / quota.limit) * 100))}%` : '0%'}
          ></div>
        </div>
        <div class="aniai-quota__meta">
          <span>Сброс в {formatResetTime(quota.resets_at)} МСК</span>
          {#if quota.tier !== 'teer-3'}
            <button type="button" class="aniai-plus-link" onclick={() => { drawerOpen = false; openSupportModal(); }}>
              Supporter+
            </button>
          {/if}
        </div>
      </div>
    {/if}
  </aside>
{/if}

<style lang="scss">
  .aniai-shell {
    flex: 1;
    min-height: 0;
    width: 100%;
    max-width: var(--page-max-width, 56rem);
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    font-family: 'Inter', 'Onest', -apple-system, BlinkMacSystemFont, sans-serif;
    color: #e6e8ee;
  }

  .aniai-surface {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: transparent;
    border: 0;
    box-shadow: none;
  }

  .aniai-mobile-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 50px;
    padding: 0 14px 0 18px;
    flex-shrink: 0;
  }

  .aniai-mobile-title {
    font-size: 0.98rem;
    font-weight: 650;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .aniai-mobile-actions {
    display: flex;
    gap: 6px;
  }

  .aniai-icon-btn {
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: var(--ui-radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: #8e939e;
    cursor: pointer;

    &:hover {
      background: rgba(255, 255, 255, 0.08);
      color: #ffffff;
    }
  }

  .aniai-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 28px 16px 32px;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.16) transparent;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 calc(100% - 26px), transparent 100%);
    mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 calc(100% - 26px), transparent 100%);

    &--welcome {
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 24px 16px;
      -webkit-mask-image: none;
      mask-image: none;
    }

    &::-webkit-scrollbar {
      width: 6px;
    }

    &::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.16);
      border-radius: var(--ui-radius-xs);
    }
  }

  .aniai-welcome {
    max-width: 560px;
    margin: 0 auto;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 20px;

    h1 {
      margin: 0;
      font-size: 1.55rem;
      font-weight: 600;
      letter-spacing: -0.025em;
      color: #f4f5f7;
      line-height: 1.3;
    }

    p {
      margin: 0;
      font-size: 0.92rem;
      color: #8c929e;
      max-width: 420px;
      line-height: 1.5;
    }
  }

  .aniai-notice {
    margin-top: 10px;
    padding: 10px 14px;
    border-radius: var(--ui-radius-md);
    background: rgba(255, 255, 255, 0.07);
    color: #d4d7df;
    font-size: 0.86rem;
  }

  .aniai-thread {
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .aniai-msg {
    display: flex;
    flex-direction: column;
    gap: 10px;

    &--user {
      align-items: flex-end;
    }

    &--assistant {
      align-items: flex-start;
    }
  }

  .aniai-bubble-user {
    max-width: min(82%, 560px);
    padding: 10px 15px;
    border-radius: var(--ui-radius-lg);
    background: rgba(26, 28, 36, 0.84);
    backdrop-filter: blur(var(--ui-blur));
    color: #f4f5f7;
    font-size: 0.92rem;
    line-height: 1.52;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .aniai-md {
    max-width: 100%;
    font-size: 0.94rem;
    line-height: 1.66;
    letter-spacing: -0.004em;
    color: #dfe2e9;
    word-break: break-word;

    :global(p) {
      margin: 0 0 11px;
      &:last-child {
        margin-bottom: 0;
      }
    }

    :global(strong) {
      color: #ffffff;
      font-weight: 650;
    }

    :global(h2),
    :global(h3),
    :global(h4) {
      margin: 16px 0 8px;
      font-weight: 650;
      color: #ffffff;
      line-height: 1.35;
      letter-spacing: -0.015em;
    }

    :global(ul),
    :global(ol) {
      margin: 6px 0 12px;
      padding-left: 20px;
    }

    :global(li) {
      margin: 5px 0;
    }

    :global(li::marker) {
      color: #7c818d;
    }

    :global(code) {
      padding: 2px 6px;
      border-radius: var(--ui-radius-xs);
      background: rgba(255, 255, 255, 0.08);
      color: #f5f6f8;
      font-size: 0.85em;
    }

    :global(pre) {
      margin: 10px 0;
      padding: 13px 15px;
      border-radius: var(--ui-radius-md);
      overflow-x: auto;
      background: rgba(12, 13, 17, 0.85);

      :global(code) {
        padding: 0;
        background: transparent;
      }
    }
  }

  .aniai-status {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    font-size: 0.84rem;
    color: #a6abb8;
    padding: 7px 12px;
    border-radius: var(--ui-radius-md);
    background: rgba(255, 255, 255, 0.06);
  }

  .aniai-carousel-wrap {
    width: 100%;
    min-width: 0;
    margin-top: 2px;
  }

  .aniai-msg__actions {
    display: flex;
    gap: 4px;
  }

  .aniai-act {
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--ui-radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease;

    &:hover,
    &--on {
      background: color-mix(in srgb, var(--color-text) 9%, transparent);
      color: var(--color-text);
    }
  }

  .aniai-error {
    margin: 0 28px 8px;
    padding: 8px 14px;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, #ef4444 15%, transparent);
    color: #fca5a5;
    font-size: 0.84rem;
  }

  .aniai-composer-wrap {
    padding: 4px 16px 14px;
    flex-shrink: 0;
  }

  .aniai-topics {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 10px;
    padding: 0 2px;
  }

  .aniai-topic {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    width: fit-content;
    max-width: 100%;
    padding: 7px 10px;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: transparent;
    color: #aeb4c0;
    font: inherit;
    font-size: 0.88rem;
    line-height: 1.38;
    text-align: left;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;

    &:hover {
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
    }

    &:hover .aniai-topic__ico {
      color: #dbeafe;
    }
  }

  .aniai-topic__ico {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: #7d8596;
    transition: color 0.15s ease;
  }

  .aniai-topic__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .aniai-composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 12px 10px 16px;
    border-radius: var(--ui-radius-lg);
    background: rgba(15, 17, 22, 0.78);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.52);
    transition: background 0.16s ease;

    &:focus-within {
      background: rgba(20, 23, 30, 0.88);
    }

    textarea {
      width: 100%;
      min-width: 0;
      border: 0;
      outline: 0;
      resize: none;
      background: transparent;
      color: #f4f5f7;
      font: inherit;
      font-size: 0.93rem;
      line-height: 1.48;
      padding: 2px 0;
      max-height: 150px;

      &::placeholder {
        color: #7c818d;
      }
    }
  }

  .aniai-composer__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .aniai-composer__meta {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .aniai-model-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 10px;
    border-radius: var(--ui-radius-sm);
    background: rgba(255, 255, 255, 0.06);
    color: #c8ccd6;
    font-size: 0.75rem;
    font-weight: 500;
    box-sizing: border-box;
  }

  .aniai-model-pill__ico {
    display: inline-flex;
    color: #ffffff;
  }

  .aniai-style-switch {
    display: inline-flex;
    align-items: center;
    height: 26px;
    padding: 2px;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: rgba(255, 255, 255, 0.06);
    gap: 2px;
    box-sizing: border-box;
  }

  button.aniai-style-btn {
    appearance: none;
    border: 0;
    border-radius: var(--ui-radius-xs);
    height: 22px;
    padding: 1px 9px 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: #8f95a3;
    font: inherit;
    font-size: 0.74rem;
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease;

    &:hover {
      color: #e4e7ef;
      background: rgba(255, 255, 255, 0.05);
    }

    &.aniai-style-btn--on {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
    }
  }

  .aniai-quota-inline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 8px;
    border-radius: var(--ui-radius-sm);
    background: rgba(255, 255, 255, 0.04);
    font-size: 0.75rem;
    color: #9ba1ae;
    font-variant-numeric: tabular-nums;
    box-sizing: border-box;
  }

  .aniai-quota-ring {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  .aniai-send {
    width: 30px;
    height: 30px;
    flex-shrink: 0;
    border: 0;
    border-radius: var(--ui-radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: #ffffff;
    color: #090a0d;
    cursor: pointer;
    transition: opacity 0.15s ease, transform 0.12s ease, background 0.15s ease;

    &:hover:not(:disabled) {
      background: #e5e7ec;
    }

    &:disabled {
      opacity: 0.25;
      cursor: default;
    }

    &:not(:disabled):active {
      transform: scale(0.94);
    }

    &--stop {
      background: rgba(255, 255, 255, 0.16);
      color: #ffffff;
    }
  }

  .aniai-stop-sq {
    width: 9px;
    height: 9px;
    border-radius: var(--ui-radius-xs);
    background: currentColor;
  }

  /* Правая выдвижная шторка «Чаты» в чёрном космическом стиле Antigravity */
  .aniai-drawer-backdrop {
    position: fixed;
    inset: 0;
    z-index: 940;
    border: 0;
    background: rgba(0, 0, 0, 0.5);
    cursor: default;
  }

  .aniai-drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(340px, 92vw);
    z-index: 950;
    display: flex;
    flex-direction: column;
    border-radius: var(--ui-radius-xl) 0 0 var(--ui-radius-xl);
    background: rgba(11, 12, 16, 0.88);
    backdrop-filter: blur(var(--ui-blur));
    -webkit-backdrop-filter: blur(var(--ui-blur));
    box-shadow: -20px 0 48px rgba(0, 0, 0, 0.68);
    color: #e6e8ee;
  }

  .aniai-drawer__head {
    height: 56px;
    padding: 0 14px 0 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
  }

  .aniai-drawer__title {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 650;
  }

  .aniai-drawer__head-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .aniai-drawer__icon-btn {
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: var(--ui-radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease;

    &:hover {
      background: color-mix(in srgb, var(--color-text) 9%, transparent);
      color: var(--color-text);
    }

    &:active {
      background: color-mix(in srgb, var(--color-text) 14%, transparent);
    }
  }

  .aniai-drawer__list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .aniai-drawer__empty {
    margin: 24px 8px;
    font-size: 0.84rem;
    color: var(--color-text-muted);
    text-align: center;
  }

  .aniai-conv {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 10px;
    border-radius: var(--ui-radius-sm);
    cursor: pointer;
    color: var(--color-text-muted);
    transition: background 0.14s ease, color 0.14s ease;

    &:hover {
      background: color-mix(in srgb, var(--color-text) 6%, transparent);
      color: var(--color-text);
    }

    &--active {
      background: color-mix(in srgb, var(--color-text) 12%, transparent);
      color: var(--color-text);
      font-weight: 600;
    }
  }

  .aniai-conv__icon {
    display: inline-flex;
    flex-shrink: 0;
    opacity: 0.72;
  }

  .aniai-conv__title {
    flex: 1;
    min-width: 0;
    font-size: 0.85rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .aniai-conv__del {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: var(--ui-radius-sm);
    background: transparent;
    color: var(--color-text-muted);
    opacity: 0;
    cursor: pointer;
    transition: opacity 0.14s ease, background 0.14s ease, color 0.14s ease;

    &:hover {
      background: color-mix(in srgb, var(--color-text) 10%, transparent);
      color: var(--color-text);
    }
  }

  .aniai-conv:hover .aniai-conv__del,
  .aniai-conv--active .aniai-conv__del {
    opacity: 0.8;
  }

  .aniai-quota {
    margin: 0 12px 14px;
    padding: 11px 13px;
    border-radius: var(--ui-radius-md);
    background: rgba(255, 255, 255, 0.05);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .aniai-quota__top {
    display: flex;
    justify-content: space-between;
    font-size: 0.8rem;
    color: var(--color-text-muted);

    strong {
      color: var(--color-text);
      font-variant-numeric: tabular-nums;
    }
  }

  .aniai-quota__bar {
    height: 5px;
    border-radius: var(--ui-radius-md);
    background: color-mix(in srgb, var(--color-text) 10%, transparent);
    overflow: hidden;
  }

  .aniai-quota__fill {
    height: 100%;
    border-radius: var(--ui-radius-sm);
    background: color-mix(in srgb, var(--color-text) 65%, transparent);
    transition: width 0.25s ease;
  }

  .aniai-quota__meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.74rem;
    color: var(--color-text-muted);
  }

  .aniai-plus-link {
    border: 0;
    background: transparent;
    color: var(--color-text);
    font-weight: 600;
    font-size: 0.75rem;
    cursor: pointer;
    padding: 0;
    opacity: 0.85;

    &:hover {
      opacity: 1;
      text-decoration: underline;
    }
  }

  @media (max-width: 720px) {
    .aniai-scroll {
      padding: 16px 16px 10px;
    }

    .aniai-welcome h1 {
      font-size: 1.32rem;
    }

    .aniai-composer-wrap {
      padding: 8px 14px 14px;
    }

    .aniai-topic__text {
      white-space: normal;
    }
  }
</style>
