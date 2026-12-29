<script lang="ts">
  import { uiDuration } from '../utils/ui-motion';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { iconX } from './uikit-v3/icons';
  import {
    profilePanelBack,
    profilePanelForward,
    profilePanelGoTo,
    profilePanelHistory,
    profilePanelHistoryIndex,
    profilePanelInnerView,
  } from '../stores/profile-panel';
  import { isTvMode } from '../platform/tv';
  import { focusMainContent } from '../utils/spatial-nav';
  import ProfilePanelBlock from './ProfilePanelBlock.svelte';
  import UiBreadcrumbs from './uikit-v3/UiBreadcrumbs.svelte';
  import UiIconButton from './uikit-v3/UiIconButton.svelte';

  interface Props {
    userId: number;
    onClose: () => void;
  }

  let { userId, onClose }: Props = $props();

  let slideReady = $state(false);
  let viewportEl = $state<HTMLDivElement | null>(null);
  let bannerScrolled = $state(false);

  const history = $derived($profilePanelHistory);
  const historyIndex = $derived($profilePanelHistoryIndex);
  const innerView = $derived($profilePanelInnerView);

  const slides = $derived(
    history.length
      ? history
      : [{ id: userId, login: '' }],
  );
  const activeIndex = $derived(history.length ? historyIndex : 0);
  const multi = $derived(slides.length > 1);
  /** Крошки скрываем на внутренних экранах — иначе перекрывают «назад». */
  const showHistoryNav = $derived(multi && innerView === 'overview');

  const pillItems = $derived(
    slides.map((entry, i) => ({
      id: `${i}-${entry.id}`,
      label: entry.login || `id ${entry.id}`,
    })),
  );

  const trackStyle = $derived(
    activeIndex === 0
      ? 'transform:none'
      : `transform:translate3d(${-activeIndex * 100}%,0,0)`,
  );

  function syncActiveScroll() {
    if (!viewportEl) {
      bannerScrolled = false;
      return;
    }
    const activeSlide = viewportEl.querySelectorAll<HTMLElement>('.profile-panel__slide')[activeIndex];
    const activeScroller = activeSlide?.querySelector<HTMLElement>(
      '.profile-panel__inner-slide--active .ui-scroll-area__viewport, .profile-panel__inner-slide--active .page',
    );
    bannerScrolled = (activeScroller?.scrollTop ?? 0) > 12;
  }

  $effect(() => {
    void activeIndex;
    void innerView;
    const id = requestAnimationFrame(() => {
      syncActiveScroll();
      if (isTvMode()) {
        window.setTimeout(() => focusMainContent(), 80);
      }
    });
    return () => cancelAnimationFrame(id);
  });

  $effect(() => {
    const vp = viewportEl;
    if (!vp) return;
    const onScrollCapture = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('[aria-hidden="true"], [inert]')) return;
      if (!target.classList.contains('ui-scroll-area__viewport') && !target.classList.contains('page')) return;
      bannerScrolled = target.scrollTop > 12;
    };
    vp.addEventListener('scroll', onScrollCapture, true);
    return () => vp.removeEventListener('scroll', onScrollCapture, true);
  });

  $effect(() => {
    const id = requestAnimationFrame(() => {
      slideReady = true;
    });
    return () => cancelAnimationFrame(id);
  });
</script>

<div
  class="profile-panel"
  role="dialog"
  aria-label="Профиль"
>
  <header
    class="profile-panel__chrome"
    class:profile-panel__chrome--multi={showHistoryNav}
    class:profile-panel__chrome--over-banner={innerView === 'overview'}
    class:profile-panel__chrome--scrolled={bannerScrolled}
  >
    {#if showHistoryNav}
      <div class="profile-panel__nav-slot" transition:fly={{ y: -10, duration: uiDuration(300), easing: cubicOut }}>
        <UiBreadcrumbs
          items={pillItems}
          {activeIndex}
          alwaysShowArrows
          onBack={() => profilePanelBack()}
          onForward={() => profilePanelForward()}
          onSelect={(i) => profilePanelGoTo(i)}
        />
      </div>
    {/if}

    <div class="profile-panel__close">
      <UiIconButton label="Закрыть" onclick={onClose}>
        {@html iconX(17)}
      </UiIconButton>
    </div>
  </header>

  <div class="profile-panel__viewport" bind:this={viewportEl}>
    <div
      class="profile-panel__track"
      class:profile-panel__track--ready={slideReady}
      style={trackStyle}
    >
      {#each slides as entry, i (`${i}-${entry.id}`)}
        <div
          class="profile-panel__slide"
          aria-hidden={i !== activeIndex}
          inert={i !== activeIndex ? true : undefined}
        >
          <ProfilePanelBlock userId={entry.id} active={i === activeIndex} />
        </div>
      {/each}
    </div>
  </div>
</div>
