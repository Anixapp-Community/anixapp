<script lang="ts">
  import { onMount } from 'svelte';
  import {
    UiButton, UiCallout, UiCard, UiIcon, UiIconButton, UiIslandBar, UiIslandTabs,
    UiSurface, UiTooltip,
  } from '../../components/uikit-v3';
  import { getCssZoom, isTvMode, uiScrollBehavior } from '../../platform/tv';
  import { isMobileMode } from '../../platform/mobile';
  import { BUILT_IN_THEMES } from '../../services/themes';
  import { ukv3Inspector } from '../../stores/ui-appearance';
  import AppearanceControls from '../Settings/AppearanceControls.svelte';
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
    { id: 'manifest', label: 'Манифест' },
  ];
  const devices = [
    { id: 'desktop', label: 'ПК' },
    { id: 'mobile', label: 'Мобилка' },
    { id: 'tv', label: 'Телик' },
  ];
  const themes = [
    { id: 'current', label: 'Моя тема' },
    { id: 'dark', label: 'Тёмная' },
    { id: 'light', label: 'Светлая' },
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
    <UiSurface class="kit-header" padded>
      <div class="kit-header__top">
        <div class="kit-header__title">
          <h1>AnixApp UIKit <span>v3</span></h1>
          <p>Сквиркл · Без обводок · Управляемые токены</p>
        </div>
        <UiButton label="Инспектор UKV3" title="Ctrl + Shift + ;" variant={$ukv3Inspector ? 'primary' : 'chrome'}
          ariaPressed={$ukv3Inspector} onclick={() => $ukv3Inspector = !$ukv3Inspector}>
          {#snippet icon()}<UiIcon name="scan" size={17} />{/snippet}
        </UiButton>
      </div>
      <div class="kit-header__tools">
        <UiIslandBar ariaLabel="Профиль предпросмотра" compact>
          <UiIslandTabs tabs={devices} activeId={profile} onChange={(value) => profile = value} ariaLabel="Профиль предпросмотра" />
        </UiIslandBar>
        <UiIslandBar ariaLabel="Тема предпросмотра" compact>
          <UiIslandTabs tabs={themes} activeId={themeId} onChange={(value) => themeId = value} ariaLabel="Тема предпросмотра" />
        </UiIslandBar>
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
    </UiSurface>
    <UiSurface class="kit-customize" padded>
      <h2>Оформление и отклик</h2>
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
    <IconGallery />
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

  <section id="kit-manifest" data-kit-section>
    <h2>Манифест и правила дизайна</h2>
    <div class="manifest-grid">
      <UiCard label="Геометрия и скругление">
        <p>Квадратно-скруглённые формы и концентрические углы: внутренний радиус всегда меньше внешнего (<code>inner = outer − padding</code>). Масштаб <code>0%–200%</code> ограничен верхними лимитами, чтобы меню не ломались и вкладки не превращались в капсулы. Круги — только для аватарок и точек статуса.</p>
      </UiCard>
      <UiCard label="Поверхности без рамок">
        <p>Никакого Liquid Glass, бликов и <code>border</code>. Иерархия строится через тона <code>--ui-surface-1/2/3</code>, отступы и тонкие разделители внутри островков. <code>backdrop-filter: var(--ui-backdrop)</code> разрешён только на плавающих слоях (островки, меню, шторки, модалки) — никогда на кнопках и карточках лент.</p>
      </UiCard>
      <UiCard label="Цвет и контраст">
        <p>Используйте только токены <code>--ui-*</code>, чтобы светлая, тёмная и пользовательские темы работали автоматически. На цветных кнопках текст и иконки берут <code>--ui-on-accent</code> (белый на насыщенных акцентах, тёмный на светлых при яркости <code>Y &gt; 0.42</code>). Лайк всегда зелёный, дизлайк — красный.</p>
      </UiCard>
      <UiCard label="Отклик и движение">
        <p>Спокойный hover — меняем только тон фона и текста, без скейла и подъёма. Тактильность даёт нажатие: лёгкое отдаление <code>scale(0.96)</code>, изменение скругления и мягкий баунс при отпускании. Все анимации уважают <code>data-ui-motion='0'</code> и полностью отключаются в ТВ-профиле.</p>
      </UiCard>
      <UiCard label="Единые иконки и скролл">
        <p>Только статичный пул <code>UiIcon</code> / <code>renderIcon()</code> — никаких анимаций наведения, дубликатов <code>shell-*</code> и ручных inline <code>&lt;svg&gt;</code> для UI-иконок. Для прокручиваемых списков, меню и модалок используйте <code>UiScrollArea</code> с кастомным jog-wheel и умным внешним выносом на свободную сторону.</p>
      </UiCard>
      <UiCard label="Контролы, островки и проверка">
        <p>Единые <code>UiInput</code>, <code>UiSelect</code>, <code>UiSettingsToggle</code>, <code>UiSettingsSlider</code>, островки <code>UiIslandBar</code> + <code>UiIslandTabs</code> и выдвижная панель <code>UiSidePanel</code>. Адаптивность обязательна для ПК, Веб, Мобилки и ТВ. Покрытие проверяйте инспектором <strong>UKV3</strong> (<code>Ctrl + Shift + ;</code> на любой раскладке).</p>
      </UiCard>
    </div>
    <div class="manifest-note">
      <UiCallout tone="accent">
        <strong>Золотое правило:</strong> эталон — само приложение (Главная, Релиз, Закладки, Профиль, Настройки). Новый компонент добавляется в <code>src/components/uikit-v3/</code> только если готового нет в каталоге, с <code>data-ukv3</code> на реальном корне и проверкой в светлой, тёмной и пользовательской темах.
      </UiCallout>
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
    grid-template-columns: minmax(0, 1fr);
    gap: var(--kit-gap);
    margin-bottom: var(--kit-gap);
  }
  .hero :global(.kit-header) {
    display: grid;
    gap: 0.9rem;
    padding: clamp(0.9rem, 1.8cqi, 1.35rem);
  }
  .kit-header__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .kit-header__title {
    min-width: 0;
  }
  h1 {
    font-size: clamp(1.5rem, 3cqi, 2rem);
    letter-spacing: -0.025em;
    line-height: 1.15;
    font-weight: 700;
  }
  h1 span { color: var(--ui-accent); }
  .kit-header__title p {
    margin-top: 0.25rem;
    color: var(--kit-copy);
    font-size: 0.875rem;
    font-weight: 500;
  }
  .kit-header__tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem;
  }
  .hero :global(.kit-customize) {
    min-width: 0;
    padding: clamp(0.9rem, 1.8cqi, 1.35rem);
  }
  .hero :global(.kit-customize h2) {
    margin-bottom: 0.65rem;
    font-size: 1rem;
  }
  .kit-header__tools :global(.kit-color) { padding: 0; background: none; }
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
  .manifest-grid {
    --ui-card-bg: var(--ui-surface-1);
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--kit-gap);
  }
  .manifest-grid p {
    color: var(--kit-copy);
    font-size: 0.9em;
    line-height: 1.5;
  }
  .manifest-grid code, .manifest-note code {
    padding: 0.08rem 0.32rem;
    border-radius: var(--ui-radius-xs);
    background: var(--ui-surface-2);
    color: var(--ui-text);
    font-family: var(--ui-mono);
    font-size: 0.85em;
  }
  .manifest-note {
    margin-top: var(--kit-gap);
  }

  @container showcase (max-width: 55rem) {
    .foundations { grid-template-columns: minmax(0, 1fr); }
    .episode-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .manifest-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @container showcase (max-width: 30rem) {
    .episode-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .manifest-grid { grid-template-columns: minmax(0, 1fr); }
    .sample, .radius { font-size: 0.72rem; }
    .swatches { gap: 0.25rem; }
    .typography { flex-wrap: wrap; }
  }
</style>
