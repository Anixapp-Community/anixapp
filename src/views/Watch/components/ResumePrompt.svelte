<script lang="ts">
  import UiV2Button from '../../../components/uikit-v2/UiV2Button.svelte';
  import { fmtTime } from '../_utils';

  interface Props {
    position: number;
    duration: number;
    onaccept: () => void;
    ondecline: () => void;
  }

  let { position, duration, onaccept, ondecline }: Props = $props();

  const pct = $derived(duration > 0 ? Math.min(100, (position / duration) * 100) : 0);

  function focusFirstButton(el: HTMLElement) {
    el.querySelector('button')?.focus();
  }
</script>

<!-- Handlers only keep clicks from reaching the video under the card. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="resume-prompt"
  role="dialog"
  tabindex="-1"
  aria-label="Продолжить просмотр"
  onclick={(e) => e.stopPropagation()}
  onpointerdown={(e) => e.stopPropagation()}
>
  <div class="resume-prompt__text">
    <strong class="resume-prompt__title">Продолжить с {fmtTime(position)}?</strong>
    <span class="resume-prompt__sub">Вы остановились на {fmtTime(position)} из {fmtTime(duration)}</span>
  </div>
  <div class="resume-prompt__bar" aria-hidden="true">
    <span class="resume-prompt__bar-fill" style:width="{pct}%"></span>
  </div>
  <div class="resume-prompt__actions" use:focusFirstButton>
    <UiV2Button label="Продолжить" variant="primary" size="md" block onclick={onaccept} />
    <UiV2Button label="С начала" variant="chrome" size="md" block onclick={ondecline} />
  </div>
</div>

<style>
  .resume-prompt {
    position: absolute;
    left: 50%;
    bottom: clamp(5.25rem, 13vh, 7.5rem);
    z-index: 13;
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    width: min(calc(100% - 2rem), 22.5rem);
    padding: 1.1rem;
    border: 0;
    border-radius: 16px;
    background: color-mix(in srgb, var(--uikit-v2-surface, #16161c) 86%, rgba(8, 8, 12, 0.82));
    backdrop-filter: blur(22px) saturate(1.28);
    -webkit-backdrop-filter: blur(22px) saturate(1.28);
    box-shadow: 0 18px 48px color-mix(in srgb, #000 52%, transparent);
    color: #fff;
    transform: translateX(-50%);
    animation: resume-prompt-in 0.26s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .resume-prompt__text {
    display: flex;
    flex-direction: column;
    gap: 0.22rem;
  }

  .resume-prompt__title {
    font-size: 1rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: #fff;
  }

  .resume-prompt__sub {
    font-size: 0.82rem;
    color: rgba(255, 255, 255, 0.64);
  }

  .resume-prompt__bar {
    overflow: hidden;
    height: 5px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.14);
  }

  .resume-prompt__bar-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--uikit-v2-accent, var(--color-accent));
  }

  .resume-prompt__actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.55rem;
  }

  .resume-prompt__actions :global(.uiv2-btn) {
    border: 0 !important;
    border-radius: 11px !important;
  }

  @keyframes resume-prompt-in {
    from { opacity: 0; transform: translate(-50%, 10px) scale(0.97); }
    to { opacity: 1; transform: translate(-50%, 0) scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .resume-prompt {
      animation: none;
    }
  }
</style>
