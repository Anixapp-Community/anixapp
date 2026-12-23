<script lang="ts">
  import { iconSearch, iconX, iconStar, iconClock, iconArrowLeft, iconFlame } from '../../../../components/icons';
  import { uiv2CustomScroll } from '../../../../actions/uiv2CustomScroll';
  import type { Favorite7tvItem, FavoriteGifItem, FluoChatPrefs } from './chat-prefs';
  import {
    getGiphyApiKey,
    loadSevenTvGlobalEmotes,
    searchSevenTvEmotes,
    searchGiphyGifs,
    type GiphyItem,
    type SevenTvEmote,
  } from './chat-providers';

  type Props = {
    prefs: FluoChatPrefs;
    onpick7tv?: (emote: SevenTvEmote) => void;
    onpickGif?: (gif: FavoriteGifItem) => void;
    ontoggleFavorite7tv: (emote: Favorite7tvItem) => void;
    ontoggleFavoriteGif: (gif: FavoriteGifItem) => void;
    onclose: () => void;
  };

  let { prefs, onpick7tv, onpickGif, ontoggleFavorite7tv, ontoggleFavoriteGif, onclose }: Props = $props();

  let tab = $state<'7tv' | 'gif'>('7tv');
  let query = $state('');
  let gifView = $state<'home' | 'favorites' | 'trending' | 'search'>('home');
  let hoverEmote = $state<{ code: string; img: string; isFav: boolean } | null>(null);

  let sevenTv = $state<SevenTvEmote[]>([]);
  let sevenTvLoading = $state(false);
  let sevenTvError = $state(false);
  let sevenTvTimer: ReturnType<typeof setTimeout> | null = null;
  let gifs = $state<GiphyItem[]>([]);
  let gifsLoading = $state(false);
  let gifTimer: ReturnType<typeof setTimeout> | null = null;
  const giphyAvailable = !!getGiphyApiKey();

  const GIF_CATEGORIES = [
    { q: 'hello', label: 'hello' },
    { q: 'lol', label: 'lol' },
    { q: 'anime', label: 'anime' },
    { q: 'love', label: 'love' },
    { q: 'angry', label: 'angry' },
    { q: 'cry', label: 'cry' },
  ];

  const normalizedQuery = $derived(query.trim().toLowerCase());
  const fav7tvIds = $derived(new Set(prefs.favorite7tv.map((e) => e.id)));
  const favGifIds = $derived(new Set(prefs.favoriteGifs.map((g) => g.id)));

  $effect(() => {
    if (tab !== '7tv') return;
    const q = query.trim();
    if (sevenTvTimer) clearTimeout(sevenTvTimer);
    sevenTvTimer = setTimeout(() => {
      sevenTvLoading = true;
      sevenTvError = false;
      const req = q ? searchSevenTvEmotes(q, 60) : loadSevenTvGlobalEmotes();
      void req
        .then((list) => {
          sevenTv = list;
          sevenTvLoading = false;
        })
        .catch(() => {
          sevenTv = [];
          sevenTvError = true;
          sevenTvLoading = false;
        });
    }, q ? 280 : 0);
    return () => { if (sevenTvTimer) clearTimeout(sevenTvTimer); };
  });

  $effect(() => {
    if (tab !== 'gif' || !giphyAvailable) return;
    const q = query.trim();
    if (q) {
      gifView = 'search';
      if (gifTimer) clearTimeout(gifTimer);
      gifTimer = setTimeout(() => {
        gifsLoading = true;
        void searchGiphyGifs(q).then((list) => {
          gifs = list;
          gifsLoading = false;
        });
      }, 300);
      return () => { if (gifTimer) clearTimeout(gifTimer); };
    }
    if (gifView === 'search') gifView = 'home';
    if (gifView === 'trending' && gifs.length === 0) {
      gifsLoading = true;
      void searchGiphyGifs('').then((list) => {
        gifs = list;
        gifsLoading = false;
      });
    }
  });

  function openGifCategory(cat: string) {
    query = cat;
    gifView = 'search';
  }

  function openTrendingGifs() {
    query = '';
    gifView = 'trending';
    gifsLoading = true;
    void searchGiphyGifs('').then((list) => {
      gifs = list;
      gifsLoading = false;
    });
  }
</script>

<div class="fc-popover fc-emotes" role="dialog" aria-label="7TV и GIF">
  <div class="fc-emotes__top">
    {#if tab === 'gif' && gifView !== 'home' && !query}
      <button type="button" class="fc-icon-btn fc-emotes__back" aria-label="Назад к категориям GIF" onclick={() => { gifView = 'home'; }}>
        {@html iconArrowLeft(15)}
      </button>
    {/if}
    <div class="fc-search">
      <span class="fc-search__icon" aria-hidden="true">{@html iconSearch(14)}</span>
      <input
        type="text"
        class="fc-search__input"
        placeholder={tab === 'gif' ? 'Поиск в GIPHY...' : 'Поиск смайликов 7TV...'}
        bind:value={query}
      />
      {#if query}
        <button type="button" class="fc-search__clear" aria-label="Очистить поиск" onclick={() => { query = ''; if (tab === 'gif') gifView = 'home'; }}>
          {@html iconX(12)}
        </button>
      {/if}
    </div>
    <button type="button" class="fc-icon-btn fc-emotes__close" aria-label="Закрыть панель" onclick={onclose}>
      {@html iconX(15)}
    </button>
  </div>

  <div class="fc-segmented" role="tablist">
    <button
      type="button"
      role="tab"
      aria-selected={tab === '7tv'}
      class="fc-segmented__btn"
      class:fc-segmented__btn--active={tab === '7tv'}
      onclick={() => { tab = '7tv'; }}
    >
      7TV
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={tab === 'gif'}
      class="fc-segmented__btn"
      class:fc-segmented__btn--active={tab === 'gif'}
      onclick={() => { tab = 'gif'; }}
    >
      GIF
    </button>
  </div>

  {#if tab === '7tv'}
    <div class="fc-emotes__scroll uiv2-scroll-area uiv2-scroll-area--y" use:uiv2CustomScroll={{ axis: 'y' }}>
      <div class="uiv2-scroll-area__viewport fc-emotes__viewport" data-uiv2-scroll>
        {#if !normalizedQuery && prefs.favorite7tv.length > 0 && !sevenTvLoading}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">{@html iconStar(11, true)} Избранное 7TV</h4>
            <div class="fc-emotes__grid fc-emotes__grid--7tv">
              {#each prefs.favorite7tv as e (`f7-${e.id}`)}
                <div class="fc-emotes__cell">
                  <button
                    type="button"
                    class="fc-emotes__item fc-emotes__item--7tv fc-emotes__item--fav"
                    title={`${e.name} (ПКМ — убрать из избранного)`}
                    onmouseenter={() => { hoverEmote = { code: e.name, img: e.url, isFav: true }; }}
                    onmouseleave={() => { hoverEmote = null; }}
                    onclick={() => onpick7tv?.({ id: e.id, name: e.name, url: e.url, animated: !!e.animated })}
                    oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite7tv(e); }}
                  >
                    <img src={e.url} alt={e.name} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                  </button>
                  <button
                    type="button"
                    class="fc-emotes__fav-btn fc-emotes__fav-btn--active"
                    aria-label="Убрать из избранного"
                    onclick={(ev) => { ev.stopPropagation(); ontoggleFavorite7tv(e); }}
                  >{@html iconStar(10, true)}</button>
                </div>
              {/each}
            </div>
          </section>
        {/if}

        {#if !normalizedQuery && prefs.recent7tv.length > 0 && !sevenTvLoading}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">{@html iconClock(11)} Недавние 7TV</h4>
            <div class="fc-emotes__grid fc-emotes__grid--7tv">
              {#each prefs.recent7tv as e (`r7-${e.id}`)}
                {@const isFav = fav7tvIds.has(e.id)}
                <div class="fc-emotes__cell">
                  <button
                    type="button"
                    class="fc-emotes__item fc-emotes__item--7tv"
                    title={`${e.name} (ПКМ — ${isFav ? 'убрать из избранного' : 'в избранное'})`}
                    onmouseenter={() => { hoverEmote = { code: e.name, img: e.url, isFav }; }}
                    onmouseleave={() => { hoverEmote = null; }}
                    onclick={() => onpick7tv?.({ id: e.id, name: e.name, url: e.url, animated: !!e.animated })}
                    oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite7tv(e); }}
                  >
                    <img src={e.url} alt={e.name} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                  </button>
                  <button
                    type="button"
                    class="fc-emotes__fav-btn"
                    class:fc-emotes__fav-btn--active={isFav}
                    aria-label={isFav ? 'Убрать из избранного' : 'В избранное'}
                    onclick={(ev) => { ev.stopPropagation(); ontoggleFavorite7tv(e); }}
                  >{@html iconStar(10, isFav)}</button>
                </div>
              {/each}
            </div>
          </section>
        {/if}

        {#if sevenTvLoading}
          <p class="fc-emotes__empty">Загрузка смайликов 7TV…</p>
        {:else if sevenTv.length > 0}
          <section class="fc-emotes__section">
            {#if !normalizedQuery}
              <h4 class="fc-emotes__label">Глобальные 7TV</h4>
            {:else}
              <h4 class="fc-emotes__label">Найдено ({sevenTv.length})</h4>
            {/if}
            <div class="fc-emotes__grid fc-emotes__grid--7tv">
              {#each sevenTv as e (e.id)}
                {@const isFav = fav7tvIds.has(e.id)}
                <div class="fc-emotes__cell">
                  <button
                    type="button"
                    class="fc-emotes__item fc-emotes__item--7tv"
                    class:fc-emotes__item--fav={isFav}
                    title={`${e.name} (ПКМ — ${isFav ? 'убрать из избранного' : 'в избранное'})`}
                    onmouseenter={() => { hoverEmote = { code: e.name, img: e.url, isFav }; }}
                    onmouseleave={() => { hoverEmote = null; }}
                    onclick={() => onpick7tv?.(e)}
                    oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite7tv(e); }}
                  >
                    <img src={e.url} alt={e.name} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                  </button>
                  <button
                    type="button"
                    class="fc-emotes__fav-btn"
                    class:fc-emotes__fav-btn--active={isFav}
                    aria-label={isFav ? 'Убрать из избранного' : 'В избранное'}
                    onclick={(ev) => { ev.stopPropagation(); ontoggleFavorite7tv(e); }}
                  >{@html iconStar(10, isFav)}</button>
                </div>
              {/each}
            </div>
          </section>
        {:else if sevenTvError}
          <p class="fc-emotes__empty">Не удалось загрузить смайлики 7TV</p>
        {:else if normalizedQuery}
          <p class="fc-emotes__empty">По запросу «{query}» ничего не найдено в 7TV</p>
        {:else}
          <p class="fc-emotes__empty">Список 7TV пуст</p>
        {/if}
      </div>
      <div class="uiv2-scroll-area__v-track" aria-hidden="true">
        <div class="uiv2-scroll-area__v-thumb"></div>
      </div>
    </div>

  {:else}
    <div class="fc-emotes__scroll uiv2-scroll-area uiv2-scroll-area--y" use:uiv2CustomScroll={{ axis: 'y' }}>
      <div class="uiv2-scroll-area__viewport fc-emotes__viewport" data-uiv2-scroll>
        {#if !giphyAvailable}
          <p class="fc-emotes__empty">Укажите <code>VITE_GIPHY_API_KEY</code> в <code>.env</code> для поиска GIF.</p>
        {:else if gifView === 'home' && !normalizedQuery}
          <div class="fc-gif-cats">
            <button
              type="button"
              class="fc-gif-cat fc-gif-cat--fav"
              onclick={() => { gifView = 'favorites'; }}
            >
              <span>{@html iconStar(14, true)} Избранное</span>
              {#if prefs.favoriteGifs.length > 0}
                <small>{prefs.favoriteGifs.length}</small>
              {/if}
            </button>
            <button
              type="button"
              class="fc-gif-cat fc-gif-cat--trend"
              onclick={openTrendingGifs}
            >
              <span>{@html iconFlame(14)} Популярные GIF</span>
            </button>
            {#each GIF_CATEGORIES as cat (cat.q)}
              <button
                type="button"
                class="fc-gif-cat"
                onclick={() => openGifCategory(cat.q)}
              >
                <span>{cat.label}</span>
              </button>
            {/each}
          </div>
        {:else if gifView === 'favorites'}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">{@html iconStar(11, true)} Избранные GIF</h4>
            {#if prefs.favoriteGifs.length > 0}
              <div class="fc-gif-grid">
                {#each prefs.favoriteGifs as g (g.id)}
                  <div class="fc-gif-cell">
                    <button
                      type="button"
                      class="fc-gif-grid__item"
                      title={g.title}
                      onclick={() => { onpickGif?.(g); onclose(); }}
                    >
                      <img src={g.previewUrl} alt={g.title} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                    </button>
                    <button
                      type="button"
                      class="fc-gif-fav-btn fc-gif-fav-btn--active"
                      aria-label="Убрать GIF из избранного"
                      onclick={(ev) => { ev.stopPropagation(); ontoggleFavoriteGif(g); }}
                    >{@html iconStar(11, true)}</button>
                  </div>
                {/each}
              </div>
            {:else}
              <p class="fc-emotes__empty">Нажмите на звёздочку на любой GIF, чтобы сохранить её сюда.</p>
            {/if}
          </section>
        {:else if gifsLoading}
          <p class="fc-emotes__empty">Поиск GIF…</p>
        {:else if gifs.length > 0}
          <div class="fc-gif-grid">
            {#each gifs as g (g.id)}
              {@const isFav = favGifIds.has(g.id)}
              <div class="fc-gif-cell">
                <button
                  type="button"
                  class="fc-gif-grid__item"
                  title={g.title}
                  onclick={() => { onpickGif?.(g); onclose(); }}
                >
                  <img src={g.previewUrl} alt={g.title} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                </button>
                <button
                  type="button"
                  class="fc-gif-fav-btn"
                  class:fc-gif-fav-btn--active={isFav}
                  aria-label={isFav ? 'Убрать GIF из избранного' : 'Добавить GIF в избранное'}
                  onclick={(ev) => { ev.stopPropagation(); ontoggleFavoriteGif(g); }}
                >{@html iconStar(11, isFav)}</button>
              </div>
            {/each}
          </div>
        {:else}
          <p class="fc-emotes__empty">GIF не найдены</p>
        {/if}
      </div>
      <div class="uiv2-scroll-area__v-track" aria-hidden="true">
        <div class="uiv2-scroll-area__v-thumb"></div>
      </div>
    </div>
  {/if}

  <div class="fc-emotes__footer">
    {#if hoverEmote}
      <img class="fc-emotes__preview-img" src={hoverEmote.img} alt={hoverEmote.code} />
      <span class="fc-emotes__preview-code">{hoverEmote.code}</span>
    {:else}
      <span class="fc-emotes__hint">ПКМ или ★ — сохранить в избранное аккаунта</span>
    {/if}
  </div>
</div>
