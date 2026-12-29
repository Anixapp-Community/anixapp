<script lang="ts">
  import { onMount } from 'svelte';
  import { navigate } from '../stores/navigation';
  import { requireAuth } from '../stores/auth';
  import { handleUserProfileClick } from '../stores/user-profile';
  import CommentThread, {
    type UiCommentNode,
  } from '../components/comments/CommentThread.svelte';
  import CommentEditor, {
    type UiCommentComposerPayload,
  } from '../components/comments/CommentEditor.svelte';
  import CommentsLoadSentinel from '../components/comments/CommentsLoadSentinel.svelte';
  import CommentsPageHeader from '../components/comments/CommentsPageHeader.svelte';
  import UiRetryOverlay from '../components/uikit-v3/UiRetryOverlay.svelte';
  import { headlineFromLoadError } from '../utils/content-load-error';
  import {
    normalizeComment,
    normalizeCommentsFromResponse,
    buildReleaseCommentAddBody,
    apiVotePayload,
    commentAddErrorMessage,
  } from '../utils/comment';
  import { showToast } from '../stores/toast';
  import { BanActionError, handleBanCode, handleBanError, isBanActionError } from '../stores/ban-alert';
  import { formatAnixError } from '../native/anix-errors';
  import { resolveJacksonRefs } from '../utils/jackson-refs';
  import {
    appendUiCommentReply,
    commentDataToUiNode,
    patchUiCommentNode,
    setUiCommentReplies,
    uiNodeToCommentData,
  } from '../utils/comment-node';
  import type { CommentSort, CommentVoteValue } from '../types/comment';
  import { COMMENT_REPLIES_SORT_DEFAULT } from '../types/comment';

  interface Props {
    releaseId: number;
    commentId: number;
  }

  let { releaseId, commentId }: Props = $props();

  type LoadState = 'loading' | 'ready' | 'error';

  let loadState = $state<LoadState>('loading');
  let errorMsg = $state('');
  let parent = $state<UiCommentNode | null>(null);
  let replyNodes = $state<UiCommentNode[]>([]);
  let totalCount = $state(0);
  let page = $state(0);
  let hasMore = $state(false);
  let loadingMore = $state(false);
  let sort = $state<CommentSort>(COMMENT_REPLIES_SORT_DEFAULT);
  let selfProfileId = $state<number | null>(null);
  let submitting = $state(false);
  let dockReplyLogin = $state<string | null>(null);
  let dockReplyParent = $state<UiCommentNode | null>(null);
  let scrollRootEl = $state<HTMLElement | null>(null);
  let releaseTitle = $state('');

  async function loadParent() {
    if (!window.anixApi?.comments?.release) return;
    try {
      const data = (await window.anixApi.comments.release.get(commentId)) as Record<string, unknown>;
      const resolved = resolveJacksonRefs(data) as Record<string, unknown>;
      parent = commentDataToUiNode(normalizeComment(resolved, resolved));
    } catch {
      parent = null;
    }
  }

  async function loadReplies(nextPage: number, append = false) {
    if (!window.anixApi?.comments?.release) {
      loadState = 'error';
      errorMsg = 'API недоступен';
      return;
    }

    if (append) loadingMore = true;
    else if (nextPage === 0 && loadState !== 'error') loadState = 'loading';

    try {
      const data = (await window.anixApi.comments.release.replies(commentId, nextPage, sort)) as {
        content?: Record<string, unknown>[];
        total_count?: number;
        total_elements?: number;
        last?: boolean;
      };

      const chunk = normalizeCommentsFromResponse(data as Record<string, unknown>).map((c) =>
        commentDataToUiNode(c),
      );
      replyNodes = append ? [...replyNodes, ...chunk] : chunk;
      totalCount =
        (typeof parent?.replyCount === 'number' ? parent.replyCount : 0) ||
        data.total_count ||
        data.total_elements ||
        chunk.length;
      hasMore = data.last === false || (chunk.length > 0 && replyNodes.length < totalCount);
      page = nextPage;
      loadState = 'ready';
    } catch (err) {
      if (!append) {
        loadState = 'error';
        errorMsg = headlineFromLoadError(err);
      }
    } finally {
      loadingMore = false;
    }
  }

  async function reloadAll() {
    await loadParent();
    await loadReplies(0);
  }

  onMount(() => {
    void window.anixApi?.profile?.self?.().then((data: { profile?: { id?: number } }) => {
      selfProfileId = data?.profile?.id ?? null;
    });
    void window.anixApi?.release?.info(releaseId, false).then(
      (data) => {
        const r = data.release;
        if (!r || typeof r !== 'object') return;
        const title = ('title_ru' in r && r.title_ru) || ('title_original' in r && r.title_original);
        releaseTitle = typeof title === 'string' ? title : '';
      },
    );
    void reloadAll();
  });

  function handleSortChange(next: CommentSort) {
    sort = next;
    void loadReplies(0);
  }

  function findInReplies(id: number | string): UiCommentNode | null {
    for (const n of replyNodes) {
      if (n.id === id) return n;
      if (n.replies?.length) {
        const nested = findInRepliesDeep(n.replies, id);
        if (nested) return nested;
      }
    }
    return null;
  }

  function findInRepliesDeep(list: UiCommentNode[], id: number | string): UiCommentNode | null {
    for (const n of list) {
      if (n.id === id) return n;
      if (n.replies?.length) {
        const found = findInRepliesDeep(n.replies, id);
        if (found) return found;
      }
    }
    return null;
  }

  function handleVote(updated: UiCommentNode) {
    if (!requireAuth()) return;
    const isParent = parent?.id === updated.id;
    const prev = isParent ? parent : findInReplies(updated.id);
    if (!prev) return;

    if (isParent) {
      parent = { ...parent!, userVote: updated.userVote, voteCount: updated.voteCount };
    } else {
      replyNodes = patchUiCommentNode(replyNodes, updated.id, {
        userVote: updated.userVote,
        voteCount: updated.voteCount,
      });
    }

    if (!window.anixApi?.comments?.release) return;
    const id = typeof updated.id === 'number' ? updated.id : Number(updated.id);
    const apiVote = apiVotePayload(
      (prev.userVote ?? 0) as CommentVoteValue,
      (updated.userVote ?? 0) as CommentVoteValue,
    );
    window.anixApi.comments.release.vote(id, apiVote).catch((err) => {
      handleBanError(err, 'votes');
      if (isParent) {
        parent = prev;
      } else {
        replyNodes = patchUiCommentNode(replyNodes, updated.id, {
          userVote: prev.userVote,
          voteCount: prev.voteCount,
        });
      }
    });
  }

  function focusComposer() {
    queueMicrotask(() => {
      document
        .querySelector<HTMLTextAreaElement>('#replies-composer textarea, #replies-composer [id^="ui-composer-"]')
        ?.focus();
    });
  }

  function handleReply(node: UiCommentNode) {
    if (!requireAuth()) return;
    dockReplyParent = node;
    dockReplyLogin = node.profile.login;
    focusComposer();
  }

  async function loadNestedReplies(node: UiCommentNode) {
    const id = typeof node.id === 'number' ? node.id : Number(node.id);
    if (!Number.isFinite(id) || !window.anixApi?.comments?.release?.replies) return;
    try {
      const data = await window.anixApi.comments.release.replies(id, 0, 2);
      const list = normalizeCommentsFromResponse(data as Record<string, unknown>).map((c) =>
        commentDataToUiNode(c),
      );
      replyNodes = setUiCommentReplies(replyNodes, node.id, list);
    } catch {
      /* ignore */
    }
  }

  async function handleSubmit(payload: UiCommentComposerPayload) {
    if (!window.anixApi?.comments?.release) return;
    submitting = true;
    try {
      const replyTarget = dockReplyParent ? uiNodeToCommentData(dockReplyParent) : null;
      const res = (await window.anixApi.comments.release.add(
        releaseId,
        buildReleaseCommentAddBody(payload, {
          replyTarget,
          threadRootCommentId: commentId,
        }),
      )) as { comment?: Record<string, unknown>; code?: number };

      if (res.code != null && res.code !== 0) {
        const code = Number(res.code);
        if (handleBanCode(code, 'comments')) throw new BanActionError();
        throw new Error(commentAddErrorMessage(code));
      }

      if (res.comment) {
        const resolvedAdd = resolveJacksonRefs(res) as Record<string, unknown>;
        const commentRaw = (resolvedAdd.comment ?? res.comment) as Record<string, unknown>;
        const added = commentDataToUiNode(normalizeComment(commentRaw, resolvedAdd));
        if (dockReplyParent && dockReplyParent.id !== parent?.id) {
          replyNodes = appendUiCommentReply(replyNodes, dockReplyParent.id, added);
        } else {
          replyNodes = [added, ...replyNodes];
        }
        totalCount += 1;
        if (parent) {
          parent = { ...parent, replyCount: (parent.replyCount ?? 0) + 1 };
        }
        dockReplyParent = null;
        dockReplyLogin = null;
      }
    } catch (err) {
      if (isBanActionError(err)) throw err;
      if (handleBanError(err, 'comments')) throw new BanActionError();
      showToast(formatAnixError(err), 'err');
      throw err;
    } finally {
      submitting = false;
    }
  }

  async function handleEdit(node: UiCommentNode, payload: UiCommentComposerPayload) {
    if (!window.anixApi?.comments?.release?.edit) return;
    const isParent = parent?.id === node.id;
    const prev = isParent ? parent : findInReplies(node.id);
    if (!prev) return;
    const id = typeof node.id === 'number' ? node.id : Number(node.id);

    const optimistic = { message: payload.message, isSpoiler: payload.isSpoiler, isEdited: true as const };
    if (isParent) parent = { ...parent!, ...optimistic };
    else replyNodes = patchUiCommentNode(replyNodes, node.id, optimistic);

    try {
      await window.anixApi.comments.release.edit(id, {
        message: payload.message,
        isSpoiler: payload.isSpoiler,
      });
    } catch {
      if (isParent) parent = prev;
      else {
        replyNodes = patchUiCommentNode(replyNodes, node.id, {
          message: prev.message,
          isSpoiler: prev.isSpoiler,
          isEdited: prev.isEdited,
        });
      }
    }
  }

  async function handleDelete(node: UiCommentNode) {
    if (!window.anixApi?.comments?.release?.delete) return;
    const isParent = parent?.id === node.id;
    const prev = isParent ? parent : findInReplies(node.id);
    if (!prev) return;
    const id = typeof node.id === 'number' ? node.id : Number(node.id);

    if (isParent) parent = { ...parent!, isDeleted: true, message: '' };
    else replyNodes = patchUiCommentNode(replyNodes, node.id, { isDeleted: true, message: '' });

    try {
      await window.anixApi.comments.release.delete(id);
    } catch {
      if (isParent) parent = prev;
      else {
        replyNodes = patchUiCommentNode(replyNodes, node.id, {
          isDeleted: prev.isDeleted,
          message: prev.message,
        });
      }
    }
  }

  function loadMore() {
    if (!hasMore || loadingMore) return;
    void loadReplies(page + 1, true);
  }

  function goBack() {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigate(`/release/${releaseId}/comments`);
    }
  }

  function openAuthor(node: UiCommentNode, e?: MouseEvent) {
    if (node.profile.id) handleUserProfileClick(node.profile.id, e);
  }

  $effect(() => {
    hasMore;
    loadingMore;
    replyNodes.length;
    const root = scrollRootEl;
    if (!hasMore || loadingMore || !root) return;

    queueMicrotask(() => {
      if (!hasMore || loadingMore) return;
      if (root.scrollHeight <= root.clientHeight + 80) {
        loadMore();
      }
    });
  });
</script>

<div class="view anix-comments-page anix-comments-replies-page">
  <div class="anix-comments anix-comments--dock-layout">
    <div class="anix-comments__scroll-body" bind:this={scrollRootEl}>
      <CommentsPageHeader
        title="Ответы"
        subtitle={releaseTitle}
        backLabel="Назад"
        onBack={goBack}
        onSubtitleClick={() => navigate(`/release/${releaseId}`)}
        showToolbar={loadState === 'ready'}
        {totalCount}
        {sort}
        onSortChange={handleSortChange}
      />

      {#if loadState === 'loading' && !parent}
        <div class="anix-comments__empty">Загрузка…</div>
      {:else if loadState === 'error'}
        <UiRetryOverlay message={errorMsg} onRetry={() => void reloadAll()} />
      {:else}
        {#if parent}
          <div class="anix-comments-replies-page__parent">
            <CommentThread
              nodes={[parent]}
              composerAppearance="release"
              {selfProfileId}
              enableInlineReply={false}
              onVote={handleVote}
              onReply={handleReply}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onAuthorClick={openAuthor}
            />
          </div>
        {/if}

        {#if loadState === 'loading'}
          <div class="anix-comments__empty">Загрузка…</div>
        {:else if replyNodes.length === 0}
          <div class="anix-comments__empty">Ответов пока нет</div>
        {:else}
          <CommentThread
            nodes={replyNodes}
            composerAppearance="release"
            {selfProfileId}
            enableInlineReply={false}
            onVote={handleVote}
            onReply={handleReply}
            onLoadReplies={loadNestedReplies}
            onEdit={handleEdit}
            onDelete={handleDelete}
            onAuthorClick={openAuthor}
          />
        {/if}

        <CommentsLoadSentinel
          {hasMore}
          loading={loadingMore}
          onLoad={loadMore}
          scrollRoot={scrollRootEl}
        />
      {/if}
    </div>

    {#if loadState !== 'error'}
      <div class="anix-comments__dock ui-comments-composer" id="replies-composer">
        <CommentEditor
          appearance="release"
          busy={submitting}
          replyToLogin={dockReplyLogin}
          requireLogin={true}
          onCancelReply={() => {
            dockReplyParent = null;
            dockReplyLogin = null;
          }}
          onSubmit={handleSubmit}
        />
      </div>
    {/if}
  </div>
</div>
