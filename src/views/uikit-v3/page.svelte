<script lang="ts">
  import { onMount } from 'svelte';
  import {
    UiButton, UiCard, UiIcon, UiIconButton, UiIslandBar, UiIslandTabs,
    UiSegmentedControl, UiSurface, UiTooltip,
  } from '../../components/uikit-v3';
  import { getCssZoom, isTvMode, uiScrollBehavior } from '../../platform/tv';
  import { isMobileMode } from '../../platform/mobile';
  import { BUILT_IN_THEMES } from '../../services/themes';
  import { motionRestricted, uiAppearance, ukv3Inspector } from '../../stores/ui-appearance';
  import AppearanceControls from '../Settings/AppearanceControls.svelte';
  import artwork from '../../assets/media/notifbanner.png';
  import IconGallery from './IconGallery.svelte';
  import LibraryDemo from './LibraryDemo.svelte';
  import FormDemo from './FormDemo.svelte';
  import PlayerDemo from './PlayerDemo.svelte';

  const sections = [
    { id: 'palette', label: 'Палитра' },
    { id: 'icons', label: 'Иконки' },
    { id: 'buttons', label: 'Кнопки' },
    { id: 'islands', label: 'Островки' },
    { id: 'cards', label: 'Карточки' },
    { id: 'forms', label: 'Формы' },
    { id: 'player', label: 'Плеер' },
    { id: 'tv', label: 'ТВ-фокус' },
  ];
  const devices = [
    { value: 'desktop', label: 'ПК' },
    { value: 'mobile', label: 'Мобилка' },
    { value: 'tv', label: 'Телик' },
  ];
  const themes = [
    { value: 'current', label: 'Моя тема' },
    { value: 'dark', label: 'Тёмная' },
    { value: 'light', label: 'Светлая' },
  ];
  const accents = [
    { color: '', label: 'Из темы' },
    { color: '#c76a24', label: 'Янтарный' },
    { color: '#9661db', label: 'Сиреневый' },
    { color: '#3681e1', label: 'Синий' },
    { color: '#22886c', label: 'Мятный' },
  ];
  const radii = ['xs', 'sm', 'md', 'lg', 'xl'];
  const surfaces = ['canvas', 'surface-1', 'surface-2', 'surface-3', 'accent'];

  let showcase: HTMLDivElement;
  let dock: HTMLElement;
  let dockHeight = $state(52);
  let activeSection = $state(sections[0].id);
  let endAnchor = '';
  const touch = isMobileMode() || (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  let profile = $state(isTvMode() ? 'tv' : touch ? 'mobile' : 'desktop');
  let themeId = $state('current');
  let accent = $state('');
  const theme = $derived(BUILT_IN_THEMES.find((item) => item.id === themeId)?.vars);
  let playing = $state(false);
  let episode = $state(3);
  let volume = $state(72);
  let autoNext = $state(false);
  let tvFocus = $state<number | null>(null);

  function goTo(id: string) {
    const target = showcase.querySelector<HTMLElement>(`#kit-${id}`);
    const viewport = showcase.closest<HTMLElement>('[data-page-scroll]');
    if (!target || !viewport) return;
    // Scroll only the page. scrollIntoView also shifts the mobile shell near the last section.
    const shift = (target.getBoundingClientRect().top - viewport.getBoundingClientRect().top) / getCssZoom();
    const top = id === 'top' ? 0 : viewport.scrollTop + shift - parseFloat(getComputedStyle(target).scrollMarginTop);
    // On a tall display the player and TV demo can share the same final scroll position.
    endAnchor = top >= viewport.scrollHeight - viewport.clientHeight - 2 ? id : '';
    viewport.scrollTo({ top, behavior: profile === 'tv' ? 'auto' : uiScrollBehavior() });
    // Keep focus on the tabs for D-pad users; Down then enters the selected example.
    if (id !== 'top') activeSection = id;
  }

  onMount(() => {
    const viewport = showcase.closest<HTMLElement>('[data-page-scroll]');
    if (!viewport) return;
    const blocks = showcase.querySelectorAll<HTMLElement>('[data-kit-section]');
    let frame = 0;
    const syncSection = () => {
      frame = 0;
      if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 2) {
        activeSection = endAnchor || sections[sections.length - 1].id;
        endAnchor = '';
        return;
      }
      const edge = dock.getBoundingClientRect().bottom + 24;
      let current = sections[0].id;
      for (const block of blocks) {
        if (block.getBoundingClientRect().top > edge) break;
        current = block.id.slice('kit-'.length);
      }
      activeSection = current;
    };
    const schedule = () => { frame ||= requestAnimationFrame(syncSection); };
    const resize = new ResizeObserver(schedule);
    resize.observe(showcase);
    viewport.addEventListener('scroll', schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      viewport.removeEventListener('scroll', schedule);
    };
  });
</script>

<svelte:head><title>AnixApp UIKit v3</title></svelte:head>

<!-- Theme and device are local previews. Only AppearanceControls writes preferences. -->
<div
  bind:this={showcase}
  class="view ui-showcase"
  data-ui-portal-host
  data-ui-profile={profile}
  style:--kit-dock-height="{dockHeight}px"
  style:--color-bg={theme?.colorBg}
  style:--color-surface={theme?.colorSurface}
  style:--color-surface-hover={theme?.colorSurfaceHover}
  style:--color-text={theme?.colorText}
  style:--color-text-muted={theme?.colorTextMuted}
  style:--color-accent={accent || theme?.colorAccent}
  style:--color-accent-hover={accent ? 'color-mix(in srgb, var(--color-accent) 82%, var(--color-text))' : theme?.colorAccentHover}
  style:color-scheme={theme && themeId}
>
  <header id="kit-top" class="hero">
    <div class="cover">
      <img src={artwork} alt="" />
      <div class="caption">
        <h1>AnixApp UIKit <span>v3</span></h1>
        <p>Liquid Material 3 Expressive · Squircle · Borderless</p>
        <div class="preview-tools">
          <UiSegmentedControl options={devices} value={profile} onChange={(value) => profile = value} ariaLabel="Профиль предпросмотра" />
          <UiButton label="Инспектор UKV3" title="Ctrl + Shift + ;" variant={$ukv3Inspector ? 'primary' : 'chrome'}
            ariaPressed={$ukv3Inspector} onclick={() => $ukv3Inspector = !$ukv3Inspector}>
            {#snippet icon()}<UiIcon name="scan" size={17} />{/snippet}
          </UiButton>
        </div>
      </div>
    </div>
    <UiSurface class="kit-customize" padded>
      <h2>Внешний вид</h2>
      <div class="tone">
        <UiSegmentedControl options={themes} value={themeId} onChange={(value) => themeId = value} ariaLabel="Тема предпросмотра" />
        <UiIslandBar ariaLabel="Акцентный цвет" compact>
          {#each accents as item (item.label)}
            <UiIconButton size="sm" label="Акцент: {item.label}" title={item.label} class="kit-color"
              ariaPressed={accent === item.color} onclick={() => accent = item.color}>
              <span class="swatch" style:background-color={item.color || theme?.colorAccent || 'var(--ui-app-accent)'}>
                {#if accent === item.color}<UiIcon name="check" size={16} />
                {:else if !item.color}<UiIcon name="palette" size={16} />{/if}
              </span>
            </UiIconButton>
          {/each}
        </UiIslandBar>
      </div>
      <AppearanceControls compact />
    </UiSurface>
  </header>

  <nav bind:this={dock} bind:clientHeight={dockHeight} aria-label="Разделы дизайн-системы">
    <UiIslandBar ariaLabel="Навигация по UIKit" class="kit-navigation">
      <UiIslandTabs tabs={sections} activeId={activeSection} ariaLabel="Разделы UIKit v3" onChange={goTo} />
      <span role="separator" aria-orientation="vertical"></span>
      <UiTooltip text="К настройкам внешнего вида">
        <UiIconButton label="В начало" onclick={() => goTo('top')}><UiIcon name="chevron-up" size={20} /></UiIconButton>
      </UiTooltip>
    </UiIslandBar>
  </nav>

  <section id="kit-palette" data-kit-section>
    <h2>Палитра, поверхности и геометрия</h2>
    <div class="foundations">
      <UiSurface padded>
        <div class="swatches">
          {#each surfaces as level (level)}
            <div class="sample" style:background-color="var(--ui-{level})" class:accent={level === 'accent'}>
              <span>{level}</span>
            </div>
          {/each}
        </div>
        <div class="swatches">
          {#each radii as size (size)}
            <div class="radius" style:border-radius="var(--ui-radius-{size})">{size.toUpperCase()}</div>
          {/each}
        </div>
      </UiSurface>
      <UiCard label="Типографика" class="kit-type">
        <div class="typography">
          <strong>Аа</strong>
          <div>
            <h3>Лето у моря</h3>
            <p>Премьера в субботу</p>
            <small>1 сезон · 12 серий · 24 мин</small>
          </div>
        </div>
      </UiCard>
    </div>
  </section>

  <section id="kit-icons" data-kit-section>
    <h2>Пул иконок</h2>
    <IconGallery dynamic={$uiAppearance.motion && !$motionRestricted && profile !== 'tv'} />
  </section>

  <LibraryDemo {devices} {profile} bind:playing bind:volume bind:autoNext onPlay={() => goTo('player')} />

  <section id="kit-forms" data-kit-section>
    <h2>Поля, поповеры, модалки и шторки</h2>
    <FormDemo />
  </section>

  <section id="kit-player" data-kit-section>
    <h2>Плеер и Fluo-чат</h2>
    <PlayerDemo bind:playing bind:episode bind:volume {autoNext} />
  </section>

  <section id="kit-tv" data-kit-section>
    <h2>ТВ-фокус и доступность</h2>
    <div class="tv" data-ui-profile="tv">
      <UiCard label="Навигация с пульта">
        <div class="tv-intro">
          <UiIcon name="tv" size={30} />
          <div>
            <h3>Выберите серию стрелками и нажмите ОК</h3>
            <p>Крупные цели, статичные иконки и поверхности без размытия.</p>
          </div>
        </div>
        <div class="episode-grid">
          {#each [1, 2, 3, 4, 5, 6] as number (number)}
            <UiButton label="{number} серия" size="lg" ariaPressed={episode === number}
              data-tv-focus={tvFocus === number ? 'true' : undefined}
              onfocus={() => tvFocus = number} onblur={() => tvFocus = null}
              variant={episode === number ? 'primary' : 'chrome'} onclick={() => episode = number}>
              {#snippet icon()}<UiIcon name={episode === number ? 'check' : 'play'} size={18} />{/snippet}
            </UiButton>
          {/each}
        </div>
      </UiCard>
    </div>
  </section>
</div>

<style>
  .ui-showcase {
    --kit-gap: clamp(0.7rem, 1.5vw, 1.2rem);
    --kit-offset: calc(var(--page-top-inset, 0px) + var(--kit-dock-height) + 0.5rem);
    --kit-copy: color-mix(in srgb, var(--ui-text) 77%, var(--ui-muted));
    --shell-icon: var(--ui-fg-muted);
    --shell-icon-active: var(--ui-text);
    --shell-icon-hover: var(--ui-text);
    container: showcase / inline-size;
    width: 100%;
    max-width: min(96rem, max(var(--page-max-width, 0px), 76rem));
    margin-inline: auto;
    padding: clamp(0.35rem, 1vw, 1rem) clamp(0.35rem, 1vw, 1rem) 3rem;
    background: var(--ui-canvas);
    color: var(--ui-text);
    border-radius: var(--ui-radius-xl);
  }

  .ui-showcase[data-ui-profile='tv'] { --kit-gap: 1.25rem; font-size: 1.12rem; }
  .ui-showcase[data-ui-profile='mobile'] { --kit-gap: 0.75rem; }
  .ui-showcase :global([data-kit-section]) {
    scroll-margin-top: var(--kit-offset);
    padding-block: 1.3rem 0.6rem;
    min-width: 0;
  }
  .ui-showcase :global([data-kit-section] :is(button,input,textarea,[tabindex]):not(.kit-icon,dialog *)) {
    scroll-margin-top: var(--kit-offset);
  }
  .ui-showcase :global([data-kit-section] > h2), .hero h2 {
    margin: 0 0 0.85rem;
    font-weight: 700;
    font-size: clamp(1.3em, 2.4cqi, 1.65em);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  h1, h3, p { margin: 0; }
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(27rem, 1fr);
    gap: var(--kit-gap);
    margin-bottom: var(--kit-gap);
  }
  .cover {
    position: relative;
    isolation: isolate;
    display: flex;
    align-items: flex-end;
    min-height: 23rem;
    border-radius: var(--ui-radius-xl);
    background: var(--ui-surface-1);
    overflow: hidden;
  }
  .cover img, .cover::after {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: -1;
  }
  .cover img { object-fit: cover; object-position: 50% 11%; }
  .cover::after {
    content: '';
    background:
      linear-gradient(0deg, var(--ui-tone-1), color-mix(in srgb, var(--ui-tone-1) 92%, transparent) 30%, transparent 69%),
      linear-gradient(58deg, var(--ui-tint), transparent 68%);
  }
  .caption { padding: clamp(1rem, 2.4cqi, 2rem); width: 100%; }
  h1 {
    font-size: clamp(2rem, 5.2cqi, 4.65rem);
    letter-spacing: -0.054em;
    line-height: 1.04;
    font-weight: 700;
  }
  h1 span { color: var(--ui-accent); }
  .caption p { margin-block: 0.58rem 1.15rem; color: var(--kit-copy); font-weight: 500; }
  .preview-tools, .tone { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; }
  .hero :global(.kit-customize) { min-width: 0; padding: clamp(0.8rem, 1.7cqi, 1.5rem); }
  .tone { justify-content: space-between; margin-bottom: 0.85rem; }
  .tone :global(.kit-color) { padding: 0; background: none; }
  .swatch {
    width: 1.55rem;
    height: 1.55rem;
    display: grid;
    place-items: center;
    color: var(--ui-on-accent);
    border-radius: var(--ui-radius-sm);
  }
  nav {
    display: flex;
    justify-content: center;
    position: sticky;
    top: 0;
    z-index: 8;
  }
  nav::before {
    content: '';
    position: absolute;
    inset: -0.75rem 0;
    z-index: -1;
    pointer-events: none;
    background: linear-gradient(transparent, var(--ui-canvas) 0.75rem calc(100% - 0.75rem), transparent);
  }
  nav :global(.kit-navigation) { max-width: 100%; width: fit-content; }
  nav :global([data-ukv3='UiIslandTabs']) { min-width: 0; flex: 1 1 auto; background: none; }
  .foundations { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: var(--kit-gap); }
  .swatches { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0.45rem; }
  .swatches + .swatches { margin-top: 0.6rem; }
  .sample, .radius {
    display: grid;
    place-items: center;
    border-radius: var(--ui-radius-sm);
    min-height: 4.5rem;
    font-size: clamp(0.72rem, 1.2cqi, 0.88em);
    font-weight: 600;
  }
  .sample { padding: 0.22rem; text-align: center; overflow-wrap: anywhere; box-shadow: var(--ui-shadow); }
  .sample.accent { color: var(--ui-on-accent); }
  .radius { background: var(--ui-tint); color: var(--ui-text); min-height: 3rem; }
  .foundations :global(.kit-type) { display: grid; align-content: center; }
  .typography { display: flex; justify-content: center; align-items: center; gap: var(--kit-gap); }
  .typography strong { color: var(--ui-accent); font-size: clamp(3.8rem, 8cqi, 6rem); letter-spacing: -0.075em; }
  .typography h3 { font-size: clamp(1.3rem, 2.5cqi, 1.85rem); line-height: 1.1; }
  .typography p { margin-block: 0.35rem; }
  small, .tv-intro p { color: var(--kit-copy); }
  .tv { --ui-card-bg: var(--ui-surface-1); }
  .tv-intro { display: flex; align-items: center; gap: var(--kit-gap); margin-bottom: 1.15rem; }
  .tv-intro p { margin-top: 0.3rem; }
  .episode-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0.65rem; }
  .episode-grid :global(button) { width: 100%; }

  @container showcase (min-width: 70rem) {
    .ui-showcase[data-ui-profile='tv'] .hero { grid-template-columns: minmax(0, 1fr) max(40rem, 48%); }
    .ui-showcase[data-ui-profile='tv'] .caption { padding: 1rem; }
  }
  @container showcase (max-width: 55rem) {
    .hero, .foundations { grid-template-columns: minmax(0, 1fr); }
    .cover { min-height: clamp(17rem, 55cqi, 24rem); }
    .cover img { object-position: 50% 21%; }
    h1 { font-size: clamp(2rem, 8cqi, 3rem); }
    .episode-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  @container showcase (max-width: 30rem) {
    .caption { padding: 0.85rem; }
    .caption p { font-size: 0.88rem; }
    .cover { min-height: 21rem; }
    .cover img { object-position: 50% 8%; }
    .cover::after { background: linear-gradient(0deg, var(--ui-tone-1) 0%, color-mix(in srgb, var(--ui-tone-1) 90%, transparent) 49%, transparent 76%); }
    .episode-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .sample, .radius { font-size: 0.72rem; }
    .swatches { gap: 0.25rem; }
    .typography { flex-wrap: wrap; }
  }
  @media (max-height: 480px) and (orientation: landscape) {
    .hero { grid-template-columns: minmax(0, 1fr); }
    .cover { min-height: clamp(11.25rem, 48dvh, 15rem); }
    .cover img { left: auto; width: 66%; object-position: center 26%; }
    .cover::after { background: linear-gradient(90deg, var(--ui-tone-1) 34%, transparent 65%); }
    .caption { padding: 1rem; }
    h1 { font-size: 2.45rem; }
    .caption p { font-size: 0.88rem; margin-block: 0.4rem 0.85rem; }
  }
</style>
