<script lang="ts">
  import { onDestroy } from 'svelte';
  import { iconCheck, iconCircleCheck, iconClock, iconVote, iconX } from '../../../components/uikit-v3/icons';
  import type { ProposalData } from '../_types';

  interface Props {
    status:      'hidden' | 'vote' | 'waiting' | 'result';
    proposal?:   ProposalData | null;
    waitingTitle?: string;
    resultText?:   string;
    resultType?:   'accepted' | 'rejected';
    onvote:      (proposalId: string, accept: boolean) => void;
  }

  let { status, proposal, waitingTitle = '', resultText = '', resultType = 'accepted', onvote }: Props = $props();

  const VOTE_TIMEOUT = 30;
  let countdown   = $state(VOTE_TIMEOUT);
  let votedAccept = $state<boolean | null>(null);
  let timer: ReturnType<typeof setInterval> | null = null;
  let durationSec = VOTE_TIMEOUT;
  let armedProposalId = '';
  let tickDeadline = 0;

  $effect(() => {
    if (status === 'vote' && proposal?.proposalId) {
      // Повторная доставка того же proposal (IPC flush) не сбрасывает голос/таймер
      if (armedProposalId === proposal.proposalId && timer) return;
      armedProposalId = proposal.proposalId;
      const expiresAt = typeof proposal.expiresAt === 'number'
        ? proposal.expiresAt
        : Date.now() + VOTE_TIMEOUT * 1000;
      tickDeadline = expiresAt;
      const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      durationSec = Math.max(1, remaining);
      countdown = remaining;
      votedAccept = null;
      clearTimer();
      timer = setInterval(() => {
        countdown = Math.max(0, Math.ceil((tickDeadline - Date.now()) / 1000));
        if (countdown <= 0) clearTimer();
      }, 250);
    } else {
      armedProposalId = '';
      clearTimer();
    }
  });

  function clearTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  onDestroy(clearTimer);

  const progress = $derived(Math.max(0, countdown / durationSec));

  function vote(accept: boolean) {
    if (!proposal) return;
    votedAccept = accept;
    onvote(proposal.proposalId, accept);
    if (!accept) clearTimer();
  }
</script>

{#if status !== 'hidden'}
  <div class="player-vote">
    {#if status === 'result'}
      <div class="player-vote__toast player-vote__toast--{resultType}" role="status">
        {@html resultType === 'accepted' ? iconCircleCheck(18) : iconX(18)}
        {resultText}
      </div>
    {:else if status === 'waiting'}
      <div class="player-vote__card" role="status">
        <div class="player-vote__summary">
          <div class="player-vote__header">
            {@html iconClock(18)} Ожидание
          </div>
          <div>Ожидаем ответа на смену:</div>
          <div class="player-vote__anime-title">{waitingTitle}</div>
        </div>
      </div>
    {:else if status === 'vote' && proposal}
      {@const animeTitle = proposal.playback?.title || 'Неизвестное аниме'}
      {@const epText     = proposal.playback?.ep ? `${proposal.playback.ep} серия` : ''}
      {@const srcText    = proposal.playback?.sourceName || ''}
      {@const meta       = [epText, srcText].filter(Boolean).join(' · ')}
      <div class="player-vote__card" role="group" aria-label="Голосование">
        <div class="player-vote__summary">
          <div class="player-vote__header">
            {@html iconVote(18)} Голосование
            <span class="player-vote__timer" role="timer">{countdown}с</span>
          </div>
          <div>
            <span class="player-vote__name">{proposal.proposerLogin}</span> предлагает:
          </div>
          <div class="player-vote__anime-title">{animeTitle}</div>
          {#if meta}<div>{meta}</div>{/if}
        </div>
        <div class="player-vote__progress" aria-hidden="true">
          <div class="player-vote__progress-bar" style="transform: scaleX({progress})"></div>
        </div>
        <div class="player-vote__actions">
          <button
            type="button"
            class="player-vote__btn player-vote__btn--accept"
            class:player-vote__btn--voted={votedAccept === true}
            disabled={votedAccept !== null}
            onclick={() => vote(true)}
          >
            {@html iconCheck(16)}
            {votedAccept === true ? 'Голос принят' : 'Принять'}
          </button>
          <button
            type="button"
            class="player-vote__btn player-vote__btn--reject"
            disabled={votedAccept !== null}
            onclick={() => vote(false)}
          >
            {@html iconX(16)}
            Отмена
          </button>
        </div>
      </div>
    {/if}
  </div>
{/if}
