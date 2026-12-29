<script lang="ts">
  import { tick } from 'svelte';
  import {
    UiBadge, UiButton, UiIcon, UiIconButton, UiInput, UiPopupMenu, UiSettingsSlider, UiSurface,
  } from '../../components/uikit-v3';
  import poster from '../../assets/media/notifbanner.png';

  let { playing = $bindable(), episode = $bindable(), volume = $bindable(), autoNext }: {
    playing: boolean;
    episode: number;
    volume: number;
    autoNext: boolean;
  } = $props();
  const duration = 24 * 60;
  const progress = $state<Record<number, number>>({ 3: 412 });
  const seconds = $derived(progress[episode] ?? 0);
  let lastVolume = $state(72);
  let wide = $state(false);
  let quality = $state('1080p');
  let anchor = $state<HTMLElement | null>(null);
  let message = $state('');
  let log: HTMLDivElement;
  let messages = $state([
    { name: 'Мира', text: 'Все здесь?' },
    { name: 'Юки', text: 'Да, включай!' },
  ]);

  function clock(time: number) {
    return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
  }

  $effect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (seconds < duration) progress[episode] = seconds + 1;
      else {
        progress[episode] = 0;
        if (autoNext && episode < 6) episode++;
        else playing = false;
      }
    }, 1000);
    return () => clearInterval(timer);
  });

  function toggleSound() {
    if (volume > 0) { lastVolume = volume; volume = 0; }
    else volume = lastVolume;
  }

  async function send() {
    if (!message.trim()) return;
    messages = [...messages.slice(-19), { name: 'Вы', text: message.trim() }];
    message = '';
    await tick();
    log.scrollTop = log.scrollHeight;
  }
</script>

<div class="room" class:wide>
  <div class="screen">
    <img src={poster} alt="" />
    <div class="title">
      <strong>Лето у моря</strong>
      <UiBadge label="{episode} серия" />
    </div>
    <div class="transport">
      <UiIconButton label="Предыдущая серия" disabled={episode <= 1} onclick={() => episode--}>
        <UiIcon name="skip-back" />
      </UiIconButton>
      <UiIconButton label={playing ? 'Пауза' : 'Воспроизвести'} size="lg" class="kit-play" onclick={() => playing = !playing}>
        <UiIcon name="play" active={playing} size={26} />
      </UiIconButton>
      <UiIconButton label="Следующая серия" disabled={episode >= 6} onclick={() => episode++}>
        <UiIcon name="skip-forward" />
      </UiIconButton>
    </div>
    <div class="bottom">
      <UiSettingsSlider label="Позиция в серии" max={duration} value={seconds} valueText={clock(seconds)}
        defaultValue={0} defaultText="0:00" onChange={(value) => progress[episode] = value} />
      <div class="tools">
        <UiIconButton label={playing ? 'Приостановить' : 'Продолжить'} onclick={() => playing = !playing}>
          <UiIcon name="play" active={playing} size={18} />
        </UiIconButton>
        <UiIconButton label={volume === 0 ? 'Включить звук' : 'Выключить звук'} onclick={toggleSound}>
          <UiIcon name="volume-2" active={volume === 0} />
        </UiIconButton>
        <span class="time">{clock(seconds)}<span> / {clock(duration)}</span></span>
        <UiButton label={quality} size="sm" ariaHaspopup="menu" ariaExpanded={!!anchor}
          onclick={(event) => anchor = anchor ? null : event.currentTarget as HTMLElement}>
          {#snippet trailing()}<UiIcon name="settings" size={17} />{/snippet}
        </UiButton>
        <UiIconButton label={wide ? 'Показать чат' : 'Развернуть плеер'} onclick={() => wide = !wide}>
          <UiIcon name="fullscreen" active={wide} />
        </UiIconButton>
      </div>
    </div>
  </div>
  <UiPopupMenu open={!!anchor} title="Качество" {anchor} x={0} y={0} dropdown
    items={['1080p', '720p', '480p'].map((id) => ({ id, label: id, type: 'radio' as const, checked: quality === id }))}
    onCheckedChange={(id) => { quality = id; anchor = null; }} onClose={() => anchor = null} />

  <UiSurface class="kit-chat">
    <div class="title">
      <strong>Fluo</strong>
      <UiBadge label="Локальное демо" />
    </div>
    <div class="messages" role="log" aria-label="Сообщения Fluo" bind:this={log}>
      {#each messages as item (item)}
        <p><strong>{item.name}</strong> {item.text}</p>
      {/each}
    </div>
    <form onsubmit={(e) => { e.preventDefault(); void send(); }}>
      <UiInput label="Сообщение" bind:value={message} maxlength={160} autocomplete="off" />
      <UiIconButton label="Отправить сообщение" disabled={!message.trim()} onclick={send}>
        <UiIcon name="send" size={18} />
      </UiIconButton>
    </form>
  </UiSurface>
</div>

<style>
  .room { display: grid; grid-template-columns: minmax(0, 1fr) minmax(17rem, 0.46fr); gap: var(--kit-gap); }
  .room.wide { grid-template-columns: minmax(0, 1fr); }
  .room.wide :global(.kit-chat) { display: none; }
  .screen {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-template-rows: 1fr auto 1fr;
    gap: 0.6rem;
    padding: clamp(0.65rem, 1.8cqi, 1.5rem);
    overflow: hidden;
    border-radius: var(--ui-radius-lg);
    min-height: clamp(17rem, 36cqi, 28rem);
    background: var(--ui-canvas);
  }
  .screen img, .screen::before {
    position: absolute;
    width: 100%;
    height: 100%;
    inset: 0;
    z-index: -2;
    object-fit: cover;
    object-position: center 20%;
    pointer-events: none;
  }
  .screen::before {
    content: '';
    background: linear-gradient(0deg, var(--ui-canvas) 0%, transparent 46%, transparent 63%, var(--ui-canvas));
    z-index: -1;
  }
  .title, .transport, .tools, form { display: flex; align-items: center; gap: 0.5rem; min-width: 0; }
  .title { flex-wrap: wrap; align-self: start; }
  .transport { justify-self: center; }
  .transport :global(.kit-play) {
    width: max(3.35rem, var(--ui-target));
    height: max(3.35rem, var(--ui-target));
    background: var(--ui-accent);
    color: var(--ui-on-accent);
    border-radius: var(--ui-radius-lg);
  }
  .bottom { align-self: end; min-width: 0; }
  .bottom :global([data-ukv3='UiSlider'] label) { display: none; }
  .tools { gap: 0.35rem; flex-wrap: wrap; }
  .time { font-size: 0.88em; font-weight: 600; font-variant-numeric: tabular-nums; margin-inline-end: auto; }
  .time span { color: var(--kit-copy); font-weight: 400; }
  .room :global(.kit-chat) { display: grid; grid-template-rows: auto 1fr auto; gap: 0.9rem; }
  .messages { min-height: 7rem; max-height: 14rem; overflow: auto; overflow-wrap: anywhere; }
  .messages strong { color: var(--ui-accent); margin-inline-end: 0.3rem; }
  .messages p { margin: 0 0 0.5rem; padding: 0.65rem 0.8rem; background: var(--ui-surface-2); border-radius: var(--ui-radius-md); }
  form :global([data-ukv3='UiInput']) { flex: 1; min-width: 0; margin-bottom: 0; }
  @container showcase (max-width: 46rem) {
    .room { grid-template-columns: minmax(0, 1fr); }
  }
  @container showcase (max-width: 24rem) {
    .time span { display: none; }
  }
</style>
