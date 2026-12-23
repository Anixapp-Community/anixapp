<script lang="ts">
  import FluoBadge from './FluoBadge.svelte';
  import { iconSmile, iconSettings, iconStar, iconShieldCheck, iconUser } from '../../../../components/icons';
  import type { LobbyRole } from '../../_types';
  import UiV2Tooltip from '../../../../components/uikit-v2/UiV2Tooltip.svelte';
  import { FLUO_NAME_COLORS } from './chat-prefs';
  import { sevenTvUrlById } from './chat-providers';

  type Props = {
    value: string;
    disabled?: boolean;
    disabledPlaceholder?: string;
    myRole?: LobbyRole;
    nameColorIndex?: number;
    selectedBadgeUrl?: string | null;
    selectedBadgeName?: string | null;
    maxLength?: number;
    emotesOpen?: boolean;
    settingsOpen?: boolean;
    errorText?: string | null;
    oninput: (value: string, cursor: number) => void;
    onsubmit: () => void;
    onkeydown: (e: KeyboardEvent) => void;
    ontoggleEmotes: () => void;
    ontoggleSettings: () => void;
    oncycleColor?: () => void;
  };

  let {
    value,
    disabled = false,
    disabledPlaceholder = 'Чат выключен',
    myRole = 'member',
    nameColorIndex = -1,
    selectedBadgeUrl = null,
    selectedBadgeName = null,
    maxLength = 500,
    emotesOpen = false,
    settingsOpen = false,
    errorText = null,
    oninput,
    onsubmit,
    onkeydown,
    ontoggleEmotes,
    ontoggleSettings,
    oncycleColor,
  }: Props = $props();

  let editorEl = $state<HTMLDivElement | null>(null);
  let lastSerialized = '';

  const remaining = $derived(maxLength - value.length);
  const showCounter = $derived(value.length >= Math.floor(maxLength * 0.78));
  const badgeColor = $derived(
    nameColorIndex >= 0 && nameColorIndex < FLUO_NAME_COLORS.length
      ? FLUO_NAME_COLORS[nameColorIndex]
      : undefined,
  );

  function serializeEditor(root: HTMLElement): string {
    let out = '';
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        out += (node.textContent ?? '').replace(/\u00A0/g, ' ');
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.tagName === 'IMG' && el.dataset.seventvId) {
          out += `[7tv:${el.dataset.seventvId}]`;
        } else if (el.tagName === 'BR') {
          out += '\n';
        } else {
          for (const child of el.childNodes) walk(child);
        }
      }
    };
    walk(root);
    return out;
  }

  function renderValueIntoEditor(root: HTMLElement, text: string) {
    root.innerHTML = '';
    if (!text) return;
    const re = /\[7tv:([A-Za-z0-9]{16,36})\]/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) {
        root.appendChild(document.createTextNode(text.slice(last, m.index)));
      }
      const id = m[1]!;
      const img = document.createElement('img');
      img.className = 'fc-composer-emote';
      img.dataset.seventvId = id;
      img.src = sevenTvUrlById(id);
      img.alt = '7TV';
      img.contentEditable = 'false';
      img.draggable = false;
      img.referrerPolicy = 'no-referrer';
      root.appendChild(img);
      last = re.lastIndex;
    }
    if (last < text.length) {
      root.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  function getCaretOffset(root: HTMLElement): number {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return serializeEditor(root).length;
    const range = sel.getRangeAt(0);
    if (!root.contains(range.endContainer)) return serializeEditor(root).length;
    const clone = range.cloneRange();
    clone.selectNodeContents(root);
    clone.setEnd(range.endContainer, range.endOffset);
    const frag = clone.cloneContents();
    const tmp = document.createElement('div');
    tmp.appendChild(frag);
    return serializeEditor(tmp).length;
  }

  function setCaretOffset(root: HTMLElement, targetOffset: number) {
    const sel = window.getSelection();
    if (!sel) return;
    let pos = 0;
    const range = document.createRange();
    let placed = false;

    const walk = (node: Node) => {
      if (placed) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const len = (node.textContent ?? '').length;
        if (pos + len >= targetOffset) {
          range.setStart(node, Math.max(0, targetOffset - pos));
          range.collapse(true);
          placed = true;
          return;
        }
        pos += len;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.tagName === 'IMG' && el.dataset.seventvId) {
          const tokenLen = `[7tv:${el.dataset.seventvId}]`.length;
          if (pos + tokenLen >= targetOffset) {
            range.setStartAfter(el);
            range.collapse(true);
            placed = true;
            return;
          }
          pos += tokenLen;
        } else if (el.tagName === 'BR') {
          if (pos + 1 >= targetOffset) {
            range.setStartAfter(el);
            range.collapse(true);
            placed = true;
            return;
          }
          pos += 1;
        } else {
          for (const child of el.childNodes) walk(child);
        }
      }
    };
    walk(root);
    if (!placed) {
      range.selectNodeContents(root);
      range.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  }

  export function focusInput() {
    editorEl?.focus();
  }

  export function getCursor(): number {
    if (!editorEl) return value.length;
    return getCaretOffset(editorEl);
  }

  export function setCursor(pos: number) {
    queueMicrotask(() => {
      if (!editorEl) return;
      editorEl.focus();
      setCaretOffset(editorEl, pos);
    });
  }

  export function insert7tvEmote(id: string, name: string, url: string) {
    if (!editorEl || disabled) return;
    editorEl.focus();
    const sel = window.getSelection();
    const img = document.createElement('img');
    img.className = 'fc-composer-emote';
    img.dataset.seventvId = id;
    img.src = url;
    img.alt = name;
    img.title = name;
    img.contentEditable = 'false';
    img.draggable = false;
    img.referrerPolicy = 'no-referrer';
    const space = document.createTextNode(' ');

    if (sel && sel.rangeCount > 0 && editorEl.contains(sel.getRangeAt(0).startContainer)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(space);
      range.insertNode(img);
      range.setStartAfter(space);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      editorEl.appendChild(img);
      editorEl.appendChild(space);
      setCaretOffset(editorEl, serializeEditor(editorEl).length);
    }
    emitFromEditor();
  }

  function emitFromEditor() {
    if (!editorEl) return;
    let next = serializeEditor(editorEl);
    if (next.length > maxLength) {
      next = next.slice(0, maxLength);
      renderValueIntoEditor(editorEl, next);
      setCaretOffset(editorEl, next.length);
    }
    lastSerialized = next;
    oninput(next, getCaretOffset(editorEl));
  }

  $effect(() => {
    if (!editorEl) return;
    if (value !== lastSerialized) {
      renderValueIntoEditor(editorEl, value);
      lastSerialized = value;
      if (document.activeElement === editorEl) {
        setCaretOffset(editorEl, value.length);
      }
    }
  });

  function handlePaste(e: ClipboardEvent) {
    e.preventDefault();
    const plain = e.clipboardData?.getData('text/plain') ?? '';
    if (!plain || !editorEl) return;
    document.execCommand('insertText', false, plain);
  }
</script>

<div class="fc-composer">
  {#if errorText}
    <div class="fc-composer__error" role="alert">{errorText}</div>
  {/if}

  <div class="fc-composer__row1">
    <UiV2Tooltip text={selectedBadgeName ? `Значок: ${selectedBadgeName} — настройки внешнего вида` : 'Настройки внешнего вида'} placement="top" showDelay={150}>
      <button
        type="button"
        class="fc-composer__badge"
        class:fc-composer__badge--host={!selectedBadgeUrl && myRole === 'host'}
        class:fc-composer__badge--mod={!selectedBadgeUrl && myRole === 'mod'}
        style:color={badgeColor}
        aria-label="Настройки внешнего вида"
        onclick={oncycleColor}
      >
        {#if selectedBadgeUrl}
          <FluoBadge url={selectedBadgeUrl} name={selectedBadgeName} composer />
        {:else}
          {@html myRole === 'host' ? iconStar(14, false) : myRole === 'mod' ? iconShieldCheck(14) : iconUser(14)}
        {/if}
      </button>
    </UiV2Tooltip>

    <div
      bind:this={editorEl}
      class="fc-composer__input fc-composer__editor"
      class:fc-composer__editor--disabled={disabled}
      contenteditable={disabled ? 'false' : 'true'}
      role="textbox"
      tabindex={disabled ? -1 : 0}
      aria-multiline="true"
      aria-label="Отправить сообщение"
      data-placeholder={disabled ? disabledPlaceholder : 'Отправить сообщение...'}
      oninput={emitFromEditor}
      onkeydown={onkeydown}
      onpaste={handlePaste}
      onclick={() => {
        if (editorEl) oninput(serializeEditor(editorEl), getCaretOffset(editorEl));
      }}
    ></div>

    <UiV2Tooltip text="7TV и GIF" placement="top" showDelay={150}>
      <button
        type="button"
        class="fc-icon-btn fc-composer__emote"
        class:fc-icon-btn--active={emotesOpen}
        aria-label="7TV и GIF"
        aria-expanded={emotesOpen}
        onclick={ontoggleEmotes}
        {disabled}
      >
        {@html iconSmile(17)}
      </button>
    </UiV2Tooltip>
  </div>

  <div class="fc-composer__row2">
    <div class="fc-composer__left-meta">
      {#if showCounter}
        <span class="fc-composer__counter" class:fc-composer__counter--warn={remaining <= 30}>
          {remaining}
        </span>
      {/if}
    </div>

    <div class="fc-composer__right">
      <UiV2Tooltip text="Настройки чата" placement="top" showDelay={150}>
        <button
          type="button"
          class="fc-icon-btn"
          class:fc-icon-btn--active={settingsOpen}
          aria-label="Настройки чата"
          aria-expanded={settingsOpen}
          onclick={ontoggleSettings}
        >
          {@html iconSettings(16)}
        </button>
      </UiV2Tooltip>
      <button
        type="button"
        class="fc-send-btn"
        disabled={disabled || !value.trim()}
        onclick={onsubmit}
      >
        Чат
      </button>
    </div>
  </div>
</div>
