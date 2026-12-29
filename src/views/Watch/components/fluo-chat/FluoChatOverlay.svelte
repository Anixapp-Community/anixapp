<script lang="ts">
  import { flushSync } from 'svelte';
  import { iconArrowUp, iconPencil, iconX } from '../../../../components/uikit-v3/icons';
  import type { LobbyChatMessage, LobbyRole } from '../../_types';
  import { chatBack, fitChatViewport } from './chat-actions';
  import { composerEnter } from './chat-model';
  import { resolveNameColor, type FluoChatPrefs } from './chat-prefs';
  import FluoAvatar from './FluoAvatar.svelte';
  import FluoBadge from './FluoBadge.svelte';
  import FluoChatText from './FluoChatText.svelte';
  import FluoRole from './FluoRole.svelte';

  type Props = {
    messages: LobbyChatMessage[];
    prefs: FluoChatPrefs;
    roleByPeerId?: Map<string, LobbyRole>;
    myPeerId?: string | null;
    canWrite: boolean;
    chatError: string | null;
    value: string;
    oninput: (text: string, cursor: number) => void;
    onsubmit: () => boolean;
    onblur: () => void;
  };
  let { messages, prefs, roleByPeerId, myPeerId = null, canWrite, chatError, value, oninput, onsubmit, onblur }: Props = $props();
  let editing = $state(false);
  let input = $state<HTMLTextAreaElement>();
  let trigger = $state<HTMLButtonElement>();

  $effect(() => {
    if (!canWrite) editing = false;
  });

  function open() {
    // Keep focus inside the initiating tap so iOS opens its software keyboard.
    flushSync(() => { editing = true; });
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(value.length, value.length);
  }

  function dismissOutside(node: HTMLElement) {
    function dismiss(event: Event) {
      if (event.target instanceof Node && !node.contains(event.target)) editing = false;
    }
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss, true);
    return {
      destroy() {
        document.removeEventListener('pointerdown', dismiss, true);
        document.removeEventListener('focusin', dismiss, true);
        onblur();
      },
    };
  }

  function backToPlayer() {
    editing = false;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.dispatchEvent(new CustomEvent('anix:controllerAction', { detail: { action: 'showControls' }, cancelable: true }));
  }

  function send() {
    if (canWrite && onsubmit()) editing = false;
  }

  function handleKey(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      flushSync(() => { editing = false; });
      if (trigger?.getClientRects().length) trigger.focus({ preventScroll: true });
      else backToPlayer();
    } else if (event.target === input && composerEnter(event, false) === 'submit') {
      event.preventDefault();
      send();
    }
  }
</script>

<div class="fc-overlay" data-ukv3="FluoChatOverlay" use:chatBack={backToPlayer} style:--fc-font={`${prefs.fontSize}px`}>
  <div class="fc-overlay__stack">
    {#if messages.length}
      <div class="fc-overlay__messages" role="log" aria-label="Последние сообщения комнаты" aria-live="polite">
        {#each messages as msg (msg.id)}
          {@const role = (msg.peerId && roleByPeerId?.get(msg.peerId)) || msg.role || 'member'}
          {@const isMine = !!(msg.self || (myPeerId && msg.peerId === myPeerId))}
          <div class="fc-overlay__message" data-message={msg.id}>
            <div class="fc-overlay__line">
              {#if prefs.showAvatars}
                <FluoAvatar login={msg.login} avatar={msg.avatar} color={msg.color} />
              {/if}
              <bdi class="fc-overlay__name" style:--fc-name={prefs.highContrastNames ? resolveNameColor(msg.login, msg.color) : undefined}>{msg.login}</bdi>
              {#if prefs.showBadges && isMine && prefs.selectedBadgeUrl}
                <FluoBadge url={prefs.selectedBadgeUrl} name={prefs.selectedBadgeName} />
              {/if}
              {#if prefs.showBadges && (role === 'host' || role === 'mod')}
                <FluoRole {role} />
              {/if}
              <span class="fc-overlay__colon">:</span> <FluoChatText {msg} {prefs} overlay />
            </div>
          </div>
        {/each}
      </div>
    {/if}
    {#if chatError}<div class="fc-overlay__error" role="alert">{chatError}</div>{/if}
    {#if canWrite}
      {#if editing}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <form class="fc-overlay__composer" data-ukv3="UiInput" aria-label="Быстрое сообщение" use:fitChatViewport use:dismissOutside
          onkeydown={handleKey} onsubmit={(e) => { e.preventDefault(); send(); }}>
          <textarea rows="1" bind:this={input} {value} maxlength="500" enterkeyhint="send"
            placeholder="Сообщение…" aria-label="Сообщение" {onblur}
            oninput={(e) => oninput(e.currentTarget.value, e.currentTarget.selectionStart)}></textarea>
          <button type="submit" class="fc-overlay__send" data-ukv3="UiIconButton" aria-label="Отправить сообщение" disabled={!value.trim() || value.length > 500}
            onmousedown={(e) => e.preventDefault()}>
            {@html iconArrowUp(20)}
          </button>
          <button type="button" data-ukv3="UiIconButton" aria-label="Закрыть ввод" onclick={() => { editing = false; }}>{@html iconX(18)}</button>
        </form>
      {:else}
        <button type="button" class="fc-overlay__write" data-ukv3="UiIconButton" bind:this={trigger} aria-label="Написать в чат" onclick={open}>
          {@html iconPencil(19)}
        </button>
      {/if}
    {/if}
  </div>
</div>
