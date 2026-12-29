<script lang="ts" module>
  import type { CommentVoteValue } from '../../types/comment';

  export type UiCommentProfile = import('./types').UiCommentProfile;
  export type UiCommentNode = import('./types').UiCommentNode;
</script>

<script lang="ts">
  import {
    iconChevronDown,
    iconChevronRight,
    iconChevronUp,
    iconCopy,
    iconEyeOff,
    iconHeart,
    iconMoreHorizontal,
    iconPencil,
    iconReply,
    iconTrash2,
    iconTriangleAlert,
    iconUser,
    iconVerifiedSeal,
  } from '../uikit-v3/icons';
  import { uiScrollBehavior, isTvMode } from '../../platform/tv';
  import { inputMode } from '../../stores/input-mode';
  import { segmentedGrid } from '../../utils/segmented-grid';
  import UserAvatar from '../UserAvatar.svelte';
  import UserBadge from '../UserBadge.svelte';
  import AppBadges from '../AppBadges.svelte';
  import UiIconButton from '../uikit-v3/UiIconButton.svelte';
  import UiPopupMenu, { type UiPopupMenuItem } from '../uikit-v3/UiPopupMenu.svelte';
  import CommentThreadSkeleton from './CommentThreadSkeleton.svelte';
  import CommentThread from './CommentThread.svelte';
  import CommentReactions from './CommentReactions.svelte';
  import CommentEditor, {
    type UiCommentComposerPayload,
  } from './CommentEditor.svelte';
  import {
    applyVoteDelta,
    episodeContextLabel,
    formatCommentHtml,
    formatCommentTimestamp,
    hiddenCommentMeta,
    isCommentContentHidden,
    isCommentHideable,
    nextVote,
    repliesLabel,
    voteCountClass,
    formatVoteCountDisplay,
  } from '../../utils/comment';
  import type { CommentData } from '../../types/comment';
  import { requestOpenExternal } from '../../utils/external-link';
  import {
    ensureCommentReportReasons,
    getCommentReportReasons,
    submitCommentReport,
  } from '../../utils/comment-report';
  import { tick } from 'svelte';

  type Props = {
    nodes: UiCommentNode[];
    depth?: number;
    /** После этой глубины отступ больше не растёт */
    maxIndentDepth?: number;
    /** Сегментированная сетка карточек (скругление крайних углов блока через segmentedGrid) */
    segmented?: boolean;
    class?: string;
    onReply?: (node: UiCommentNode) => void;
    onVote?: (node: UiCommentNode) => void;
    onMenuSelect?: (id: string, node: UiCommentNode) => void;
    onAuthorClick?: (node: UiCommentNode) => void;
    onReleaseClick?: (node: UiCommentNode) => void;
    /** Клик по телу комментария (например открыть релиз в ленте недели) */
    onCommentClick?: (node: UiCommentNode) => void;
    /** Источник API для «Посмотреть реакции» */
    reactionsSource?: 'release' | 'article' | 'collection';
    /** Подгрузка ответов, когда API отдал только replyCount */
    onLoadReplies?: (node: UiCommentNode) => Promise<void> | void;
    /** Отправка ответа на комментарий */
    onSubmitReply?: (
      node: UiCommentNode,
      payload: UiCommentComposerPayload,
    ) => void | Promise<void>;
    /** Редактирование своего комментария */
    onEdit?: (
      node: UiCommentNode,
      payload: UiCommentComposerPayload,
    ) => void | Promise<void>;
    /** Удаление своего комментария */
    onDelete?: (node: UiCommentNode) => void | Promise<void>;
    /** id текущего пользователя — для edit/delete в меню */
    selfProfileId?: number | null;
    /** Показывать inline-композер при «Ответить» (по умолчанию да) */
    enableInlineReply?: boolean;
    /** Показывать кнопку «Ответить» (по умолчанию да) */
    showReply?: boolean;
    composerAppearance?: 'default' | 'release';
  };

  let {
    nodes,
    depth = 0,
    maxIndentDepth = 4,
    segmented = false,
    class: className = '',
    onReply,
    onVote,
    onMenuSelect,
    onAuthorClick,
    onReleaseClick,
    onCommentClick,
    reactionsSource = 'release',
    onLoadReplies,
    onSubmitReply,
    onEdit,
    onDelete,
    selfProfileId = null,
    enableInlineReply = true,
    showReply = true,
    composerAppearance = 'default',
  }: Props = $props();

  let expanded = $state<Record<string, boolean>>({});
  let spoilerOpen = $state<Record<string, boolean>>({});
  let loadingReplies = $state<Record<string, boolean>>({});
  let menuOpen = $state(false);
  let menuX = $state(0);
  let menuY = $state(0);
  let menuNode = $state<UiCommentNode | null>(null);
  let replyTargetId = $state<string | null>(null);
  let replyBusy = $state(false);
  let editingId = $state<string | null>(null);
  let editBusy = $state(false);
  /** Инкремент после загрузки причин жалоб — пересобрать меню. */
  let reportTick = $state(0);

  function isMine(node: UiCommentNode): boolean {
    if (selfProfileId == null) return false;
    return Number(node.profile.id) === Number(selfProfileId);
  }

  function menuItemsFor(node: UiCommentNode): UiPopupMenuItem[] {
    const items: UiPopupMenuItem[] = [];
    const controllerNav = isTvMode() || $inputMode !== 'pointer';

    if (controllerNav) {
      if (!node.isDeleted) {
        const data = asCommentData(node);
        const revealed = !!spoilerOpen[keyOf(node.id)];
        if (isCommentContentHidden(data, revealed)) {
          items.push({ id: 'reveal-spoiler', label: 'Показать скрытый текст', icon: iconEyeOff(16) });
        }
        items.push(
          {
            id: 'vote-up',
            label: node.userVote === 2 ? 'Убрать лайк' : 'Нравится',
            icon: iconChevronUp(16),
          },
          {
            id: 'vote-down',
            label: node.userVote === 1 ? 'Убрать дизлайк' : 'Не нравится',
            icon: iconChevronDown(16),
          },
        );
      }
      const rCount = replyCount(node);
      if (rCount > 0) {
        items.push({
          id: 'toggle-replies',
          label: isExpanded(node) ? hideRepliesLabel(rCount) : repliesLabel(rCount),
          icon: iconChevronRight(16),
        });
      }
      if (onAuthorClick) {
        items.push({
          id: 'author',
          label: `Профиль · ${node.profile.login}`,
          icon: iconUser(16),
          dividerBefore: items.length > 0,
        });
      }
      if (onReleaseClick && (node.releaseTitle || node.releaseId)) {
        items.push({
          id: 'release',
          label: node.releaseTitle ? `Тайтл · ${node.releaseTitle}` : 'Перейти к релизу',
          icon: iconChevronRight(16),
        });
      }
    }

    if (showReply && !node.isDeleted) {
      items.push({ id: 'reply', label: 'Ответить', icon: iconReply(16), dividerBefore: controllerNav && items.length > 0 });
    }
    items.push(
      {
        id: 'reactions',
        label: 'Посмотреть реакции',
        icon: iconHeart(16),
        customSubmenu: true,
        submenuWide: true,
      },
      { id: 'copy', label: 'Копировать текст', icon: iconCopy(16), dividerBefore: true },
    );
    if (isMine(node) && !node.isDeleted && (onEdit || onDelete)) {
      if (onEdit) {
        items.push({ id: 'edit', label: 'Редактировать', icon: iconPencil(16), dividerBefore: true });
      }
      if (onDelete) {
        items.push({
          id: 'delete',
          label: 'Удалить',
          icon: iconTrash2(16),
          danger: true,
          dividerBefore: !onEdit,
        });
      }
    }
    // На свой комментарий жаловаться нельзя.
    if (!isMine(node) && !node.isDeleted) {
      void reportTick;
      const reasons = getCommentReportReasons(reactionsSource);
      items.push({
        id: 'report',
        label: 'Пожаловаться',
        icon: iconTriangleAlert(16),
        danger: true,
        dividerBefore: true,
        submenuWide: true,
        children: reasons.length > 0
          ? reasons.map((r) => ({ id: `report:${r.id}`, label: r.label }))
          : [{ id: 'report:loading', label: 'Загрузка причин…', disabled: true }],
      });
    }
    return items;
  }

  function keyOf(id: number | string): string {
    return String(id);
  }

  function isExpanded(node: UiCommentNode): boolean {
    const k = keyOf(node.id);
    if (k in expanded) return expanded[k];
    // Авто-раскрытие, только если ответы уже лежат в дереве
    return (node.replies?.length ?? 0) > 0;
  }

  async function toggleReplies(node: UiCommentNode, e?: MouseEvent) {
    const k = keyOf(node.id);
    const next = !isExpanded(node);
    const article =
      (e?.currentTarget as HTMLElement | null)?.closest('.ui-comment') as HTMLElement | null;

    expanded = { ...expanded, [k]: next };

    if (!next) {
      // После скрытия ответов поднимаем к родительскому комментарию
      await tick();
      requestAnimationFrame(() => {
        scrollCommentIntoView(article, 'nearest');
      });
      return;
    }

    const hasLoaded = (node.replies?.length ?? 0) > 0;
    if (hasLoaded) return;
    if (!onLoadReplies) {
      // Без загрузчика не оставляем пустое «раскрыто».
      expanded = { ...expanded, [k]: false };
      return;
    }
    if (loadingReplies[k]) return;

    loadingReplies = { ...loadingReplies, [k]: true };
    try {
      await onLoadReplies(node);
    } finally {
      loadingReplies = { ...loadingReplies, [k]: false };
    }
  }

  function scrollCommentIntoView(
    el: HTMLElement | null,
    mode: 'start' | 'nearest' = 'nearest',
  ) {
    if (!el) return;
    const scroller = el.closest(
      '.ui-scroll-area__viewport, .page__scroll, [data-page-scroll]',
    ) as HTMLElement | null;
    if (scroller) {
      const er = el.getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      const pad = 12;

      if (mode === 'nearest') {
        const above = er.top < sr.top + pad;
        const below = er.bottom > sr.bottom - pad;
        if (!above && !below) return;
        if (below) {
          scroller.scrollBy({ top: er.bottom - (sr.bottom - pad), behavior: uiScrollBehavior() });
        } else {
          scroller.scrollBy({ top: er.top - (sr.top + pad), behavior: uiScrollBehavior() });
        }
        return;
      }

      const top = scroller.scrollTop + (er.top - sr.top) - pad;
      scroller.scrollTo({ top: Math.max(0, top), behavior: uiScrollBehavior() });
      return;
    }
    el.scrollIntoView({
      behavior: uiScrollBehavior(),
      block: mode === 'nearest' ? 'nearest' : 'start',
    });
  }

  function revealSpoiler(node: UiCommentNode) {
    spoilerOpen = { ...spoilerOpen, [keyOf(node.id)]: true };
  }

  function hideSpoiler(node: UiCommentNode) {
    spoilerOpen = { ...spoilerOpen, [keyOf(node.id)]: false };
  }

  function onMessageClick(e: MouseEvent, node: UiCommentNode) {
    const target = e.target;
    if (target instanceof Element) {
      const anchor = target.closest('a');
      if (anchor) {
        const href = anchor.getAttribute('href');
        if (href) {
          e.preventDefault();
          e.stopPropagation();
          requestOpenExternal(href);
          return;
        }
      }
    }
    onCommentClick?.(node);
  }

  function asCommentData(node: UiCommentNode): CommentData {
    return {
      id: typeof node.id === 'number' ? node.id : 0,
      message: node.message,
      timestamp: node.timestamp,
      voteCount: node.voteCount,
      userVote: (node.userVote ?? 0) as CommentVoteValue,
      isSpoiler: !!node.isSpoiler,
      isEdited: !!node.isEdited,
      isDeleted: !!node.isDeleted,
      replyCount: Math.max(node.replyCount ?? 0, node.replies?.length ?? 0),
      parentCommentId: null,
      postedAtEpisode: node.postedAtEpisode ?? null,
      profile: {
        id: node.profile.id,
        login: node.profile.login,
        avatar: node.profile.avatar ?? '',
        badgeUrl: node.profile.badgeUrl ?? undefined,
        badgeName: node.profile.badgeName ?? undefined,
      },
    };
  }

  function handleVote(node: UiCommentNode, action: 'up' | 'down') {
    const current = (node.userVote ?? 0) as CommentVoteValue;
    const next = nextVote(current, action);
    const updated = applyVoteDelta(asCommentData(node), current, next);
    onVote?.({
      ...node,
      userVote: updated.userVote,
      voteCount: updated.voteCount,
    });
  }

  function openMenu(node: UiCommentNode, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget as HTMLElement;
    const r = btn.getBoundingClientRect();
    menuNode = node;
    menuX = r.left + r.width / 2;
    menuY = r.bottom + 4;
    menuOpen = true;
    loadReportReasons();
  }

  function loadReportReasons() {
    if (getCommentReportReasons(reactionsSource).length > 0) return;
    void ensureCommentReportReasons(reactionsSource).then(() => {
      reportTick += 1;
    });
  }

  function onContextMenu(node: UiCommentNode, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    menuNode = node;
    menuX = e.clientX;
    menuY = e.clientY;
    menuOpen = true;
    loadReportReasons();
  }

  function startReply(node: UiCommentNode) {
    if (enableInlineReply) {
      replyTargetId = keyOf(node.id);
      void tick().then(() => {
        const slot = document.getElementById(`ui-comment-reply-${keyOf(node.id)}`);
        // Крутим весь комментарий (текст + композер), а не только поле — иначе
        // «Ответить» уезжает за верхний край и кажется, что чат прыгнул вверх.
        const comment = slot?.closest('.ui-comment') as HTMLElement | null;
        scrollCommentIntoView(comment ?? slot, 'nearest');
      });
    }
    onReply?.(node);
  }

  function cancelReply() {
    replyTargetId = null;
  }

  async function submitReply(node: UiCommentNode, payload: UiCommentComposerPayload) {
    replyBusy = true;
    try {
      const k = keyOf(node.id);
      const remoteLoaded = (node.replies ?? []).some((r) => !String(r.id).startsWith('local-'));
      const needsLoad =
        !!onLoadReplies && (node.replyCount ?? 0) > 0 && !remoteLoaded;

      // Сначала раскрываем и подгружаем существующие ответы, потом добавляем свой снизу
      expanded = { ...expanded, [k]: true };
      if (needsLoad) {
        loadingReplies = { ...loadingReplies, [k]: true };
        try {
          await onLoadReplies?.(node);
        } finally {
          loadingReplies = { ...loadingReplies, [k]: false };
        }
      }

      await onSubmitReply?.(node, payload);
      replyTargetId = null;
      expanded = { ...expanded, [k]: true };
    } finally {
      replyBusy = false;
    }
  }

  function handleMenuSelect(id: string) {
    if (!menuNode) return;
    if (id === 'vote-up') {
      handleVote(menuNode, 'up');
      return;
    }
    if (id === 'vote-down') {
      handleVote(menuNode, 'down');
      return;
    }
    if (id === 'toggle-replies') {
      void toggleReplies(menuNode);
      return;
    }
    if (id === 'reveal-spoiler') {
      revealSpoiler(menuNode);
      return;
    }
    if (id === 'author') {
      onAuthorClick?.(menuNode);
      return;
    }
    if (id === 'release') {
      onReleaseClick?.(menuNode);
      return;
    }
    if (id === 'reply') startReply(menuNode);
    if (id === 'copy') {
      void navigator.clipboard?.writeText(menuNode.message).catch(() => {});
    }
    if (id === 'edit' && onEdit) {
      editingId = keyOf(menuNode.id);
      spoilerOpen = { ...spoilerOpen, [keyOf(menuNode.id)]: true };
      replyTargetId = null;
    }
    if (id === 'delete' && onDelete) {
      if (window.confirm('Удалить комментарий?')) {
        void onDelete(menuNode);
      }
    }
    if (id.startsWith('report:')) {
      const reasonId = Number(id.slice('report:'.length));
      const commentId = Number(menuNode.id);
      if (reasonId > 0 && commentId > 0) void submitCommentReport(reactionsSource, commentId, reasonId);
    }
    onMenuSelect?.(id, menuNode);
  }

  async function submitEdit(node: UiCommentNode, payload: UiCommentComposerPayload) {
    if (!onEdit || editBusy) return;
    editBusy = true;
    try {
      await onEdit(node, payload);
      editingId = null;
      spoilerOpen = { ...spoilerOpen, [keyOf(node.id)]: !payload.isSpoiler };
    } finally {
      editBusy = false;
    }
  }

  function cancelEdit() {
    editingId = null;
  }

  function replyCount(node: UiCommentNode): number {
    return Math.max(node.replyCount ?? 0, node.replies?.length ?? 0);
  }

  function hideRepliesLabel(count: number): string {
    if (count <= 0) return 'Скрыть ответы';
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return `Скрыть ${count} ответ`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
      return `Скрыть ${count} ответа`;
    }
    return `Скрыть ${count} ответов`;
  }

  const indentDepth = $derived(Math.min(depth, maxIndentDepth));
</script>

{#if nodes.length}
  <div data-ukv3="CommentThread"
    class="ui-comments {className}"
    class:ui-comments--nested={depth > 0}
    style:--ui-comment-depth={indentDepth}
    role="list"
    use:segmentedGrid={{ active: segmented, centerFew: false }}
  >
    {#each nodes as node (node.id)}
      {@const data = asCommentData(node)}
      {@const revealed = !!spoilerOpen[keyOf(node.id)]}
      {@const contentHidden = isCommentContentHidden(data, revealed)}
      {@const context = episodeContextLabel(node.postedAtEpisode)}
      {@const count = replyCount(node)}
      {@const open = isExpanded(node)}
      {@const voteClass = voteCountClass(node.voteCount)}
      {@const hideMeta = hiddenCommentMeta(data)}
      {@const canRehide = revealed && isCommentHideable(data)}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <article
        class="ui-comment"
        class:ui-comment--nested={depth > 0}
        class:ui-comment--thread={count > 0}
        class:ui-comment--thread-open={count > 0 && open}
        class:ui-comment--menu-open={menuOpen && menuNode?.id === node.id}
        role="listitem"
        data-nav-comment="true"
        oncontextmenu={(e) => onContextMenu(node, e)}
      >
        <button
          type="button"
          class="ui-comment__avatar"
          aria-label={node.profile.login}
          onclick={() => onAuthorClick?.(node)}
        >
          <UserAvatar src={node.profile.avatar} label={node.profile.login} />
        </button>

        {#if count > 0}
          <span class="ui-comment__thread-stem" aria-hidden="true"></span>
        {/if}

        <div class="ui-comment__main">
          <div class="ui-comment__head">
            <div class="ui-comment__head-start">
              <div class="ui-comment__head-line">
                <button
                  type="button"
                  class="ui-comment__author"
                  onclick={() => onAuthorClick?.(node)}
                >
                  {node.profile.login}
                  {#if node.profile.isVerified}
                    <span class="ui-comment__verified" aria-label="Подтверждён">
                      {@html iconVerifiedSeal(15)}
                    </span>
                  {/if}
                  <UserBadge
                    url={node.profile.badgeUrl}
                    name={node.profile.badgeName}
                    profileId={node.profile.id}
                    size="sm"
                    class="ui-comment__badge"
                  />
                  <AppBadges userId={node.profile.id} size="sm" class="ui-comment__badge" />
                </button>
                {#if node.isEdited}
                  <span class="ui-comment__edited" title="Изменён">{@html iconPencil(13)}</span>
                {/if}
              </div>
              {#if node.timestamp}
                <span class="ui-comment__head-sep" aria-hidden="true">·</span>
                <time class="ui-comment__time" datetime={String(node.timestamp)}>
                  {formatCommentTimestamp(node.timestamp)}
                </time>
              {/if}
            </div>
            <span class="ui-comment__more-slot">
              <UiIconButton
                size="sm"
                label="Ещё"
                class="ui-comment__more"
                ariaHaspopup="menu"
                ariaExpanded={menuOpen && menuNode?.id === node.id}
                onclick={(e) => openMenu(node, e)}
              >
                {@html iconMoreHorizontal(16)}
              </UiIconButton>
            </span>
          </div>

          {#if node.releaseTitle || node.releaseId}
            <div class="ui-comment__release-row">
              <span class="ui-comment__release-hint">{node.releaseHint ?? 'к релизу'}</span>
              <button
                type="button"
                class="ui-comment__release"
                onclick={(e) => {
                  e.stopPropagation();
                  onReleaseClick?.(node);
                }}
              >
                <span>{node.releaseTitle ?? `Релиз #${node.releaseId}`}</span>
                <span aria-hidden="true">{@html iconChevronRight(14)}</span>
              </button>
            </div>
          {/if}

          {#if context}
            <div class="ui-comment__context">{context}</div>
          {/if}

          {#if node.isDeleted}
            <div class="ui-comment__deleted">Комментарий удалён</div>
          {:else if editingId === keyOf(node.id)}
            <div class="ui-comment__edit">
              {#key node.id}
                <CommentEditor
                  appearance={composerAppearance}
                  fieldLabel="Редактирование"
                  initialMessage={node.message}
                  initialIsSpoiler={!!node.isSpoiler}
                  resetOnSubmit={false}
                  busy={editBusy}
                  autofocus={true}
                  onCancel={cancelEdit}
                  onSubmit={(payload) => submitEdit(node, payload)}
                />
              {/key}
            </div>
          {:else if contentHidden}
            <button
              type="button"
              class="ui-comment__spoiler-gate ui-comment__spoiler-gate--{hideMeta.kind}"
              onclick={() => revealSpoiler(node)}
            >
              <span class="ui-comment__spoiler-gate-main">
                <span class="ui-comment__spoiler-gate-icon" aria-hidden="true">
                  {@html iconEyeOff(16)}
                </span>
                <span class="ui-comment__spoiler-gate-copy">
                  <span class="ui-comment__spoiler-gate-title">{hideMeta.title}</span>
                  <span class="ui-comment__spoiler-gate-desc">{hideMeta.desc}</span>
                </span>
              </span>
              <span class="ui-comment__spoiler-gate-cta">Показать</span>
            </button>
          {:else if onCommentClick}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div
              class="ui-comment__body ui-comment__body--button"
              role="button"
              tabindex="0"
              onclick={(e) => onMessageClick(e, node)}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onCommentClick(node);
                }
              }}
            >{@html formatCommentHtml(node.message)}</div>
          {:else}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div class="ui-comment__body" onclick={(e) => onMessageClick(e, node)}>
              {@html formatCommentHtml(node.message)}
            </div>
          {/if}
          {#if canRehide}
            <button
              type="button"
              class="ui-comment__spoiler-hide"
              onclick={() => hideSpoiler(node)}
            >
              Скрыть снова
            </button>
          {/if}

          {#if !node.isDeleted}
            <div class="ui-comment__footer">
              {#if showReply}
                <button type="button" class="ui-comment__reply" onclick={() => startReply(node)}>
                  <span class="ui-comment__reply-icon" aria-hidden="true">{@html iconReply(13)}</span>
                  <span>Ответить</span>
                </button>
              {/if}

              <div class="ui-comment__vote">
                <button
                  type="button"
                  class="ui-comment__vote-btn"
                  class:ui-comment__vote-btn--down={node.userVote === 1}
                  aria-pressed={node.userVote === 1}
                  aria-label="Дизлайк"
                  onclick={() => handleVote(node, 'down')}
                >
                  {@html iconChevronDown(16)}
                </button>
                <span class="ui-comment__vote-count ui-comment__vote-count--{voteClass}">
                  {formatVoteCountDisplay(node.voteCount)}
                </span>
                <button
                  type="button"
                  class="ui-comment__vote-btn"
                  class:ui-comment__vote-btn--up={node.userVote === 2}
                  aria-pressed={node.userVote === 2}
                  aria-label="Лайк"
                  onclick={() => handleVote(node, 'up')}
                >
                  {@html iconChevronUp(16)}
                </button>
              </div>
            </div>
          {/if}
        </div>

        {#if count > 0 && !open}
          <div class="ui-comment__replies-row">
            <span class="ui-comment__thread-elbow" aria-hidden="true"></span>
            <button
              type="button"
              class="ui-comment__toggle"
              disabled={!!loadingReplies[keyOf(node.id)]}
              onclick={(e) => void toggleReplies(node, e)}
            >
              <span>
                {#if loadingReplies[keyOf(node.id)]}
                  Загрузка ответов…
                {:else}
                  {repliesLabel(count)}
                {/if}
              </span>
              <span class="ui-comment__toggle-icon" aria-hidden="true">{@html iconChevronRight(16)}</span>
            </button>
          </div>
        {/if}

        {#if enableInlineReply && replyTargetId === keyOf(node.id)}
          <div class="ui-comment__composer-slot" id="ui-comment-reply-{keyOf(node.id)}">
            <CommentEditor
              appearance={composerAppearance}
              replyToLogin={node.profile.login}
              autofocus={true}
              busy={replyBusy}
              requireLogin={false}
              onCancelReply={cancelReply}
              onSubmit={(payload) => submitReply(node, payload)}
            />
          </div>
        {/if}

        {#if count > 0 && open}
          <div class="ui-comment__replies">
            {#if (node.replies?.length ?? 0) > 0}
              <CommentThread
                nodes={node.replies ?? []}
                depth={depth + 1}
                {maxIndentDepth}
                {onReply}
                {onVote}
                {onMenuSelect}
                {onAuthorClick}
                {onReleaseClick}
                {onCommentClick}
                {reactionsSource}
                {onLoadReplies}
                {onSubmitReply}
                {onEdit}
                {onDelete}
                {selfProfileId}
                {enableInlineReply}
                {composerAppearance}
              />
            {:else if loadingReplies[keyOf(node.id)]}
              <div class="ui-comment__replies-skeleton">
                <CommentThreadSkeleton count={2} nested={true} />
              </div>
            {/if}

            <div class="ui-comment__replies-row ui-comment__replies-row--end">
              <span class="ui-comment__thread-elbow" aria-hidden="true"></span>
              <button
                type="button"
                class="ui-comment__toggle ui-comment__toggle--open"
                onclick={(e) => void toggleReplies(node, e)}
              >
                <span>{hideRepliesLabel(count)}</span>
                <span class="ui-comment__toggle-icon" aria-hidden="true">{@html iconChevronRight(16)}</span>
              </button>
            </div>
          </div>
        {/if}
      </article>
    {/each}
  </div>
{/if}

<UiPopupMenu
  open={menuOpen}
  x={menuX}
  y={menuY}
  items={menuNode ? menuItemsFor(menuNode) : []}
  onClose={() => {
    menuOpen = false;
    menuNode = null;
  }}
  onSelect={handleMenuSelect}
>
  {#snippet submenuContent(item)}
    {#if item.id === 'reactions' && menuNode}
      <CommentReactions commentId={menuNode.id} source={reactionsSource} />
    {/if}
  {/snippet}
</UiPopupMenu>
