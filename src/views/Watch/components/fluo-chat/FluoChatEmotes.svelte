<script lang="ts">
  import { iconSearch, iconX, iconStar, iconClock, iconSparkles } from '../../../../components/icons';
  import { uiv2CustomScroll } from '../../../../actions/uiv2CustomScroll';
  import { FLUO_EMOTES, FLUO_EMOTE_CATEGORIES, type FluoChatPrefs } from './chat-prefs';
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
    onpickEmote: (char: string, code: string) => void;
    onpick7tv?: (emote: SevenTvEmote) => void;
    onpickGif?: (url: string, title: string) => void;
    ontoggleFavorite: (char: string) => void;
    onclose: () => void;
  };

  let { prefs, onpickEmote, onpick7tv, onpickGif, ontoggleFavorite, onclose }: Props = $props();

  let tab = $state<'emotes' | '7tv' | 'gif'>('emotes');
  let query = $state('');
  let hoverEmote = $state<{ char: string; code: string; img?: string } | null>(null);

  let sevenTv = $state<SevenTvEmote[]>([]);
  let sevenTvLoading = $state(false);
  let sevenTvError = $state(false);
  let sevenTvTimer: ReturnType<typeof setTimeout> | null = null;
  let gifs = $state<GiphyItem[]>([]);
  let gifsLoading = $state(false);
  let gifTimer: ReturnType<typeof setTimeout> | null = null;
  const giphyAvailable = !!getGiphyApiKey();

  const normalizedQuery = $derived(query.trim().toLowerCase());

  const filteredEmotes = $derived.by(() => {
    if (!normalizedQuery) return FLUO_EMOTES;
    return FLUO_EMOTES.filter(
      (e) => e.code.includes(normalizedQuery) || e.keywords.includes(normalizedQuery) || e.char.includes(normalizedQuery),
    );
  });

  const filteredSevenTv = $derived(sevenTv);

  const frequentEmotes = $derived.by(() => {
    const entries = Object.entries(prefs.emoteCounts || {});
    entries.sort((a, b) => b[1] - a[1]);
    return entries.slice(0, 12).map(([char]) => {
      const found = FLUO_EMOTES.find((e) => e.char === char);
      return found ?? { code: char, char, keywords: '', category: 'smileys' as const };
    });
  });

  const recentItems = $derived(
    prefs.recentEmotes.map((char) => {
      const found = FLUO_EMOTES.find((e) => e.char === char);
      return found ?? { code: char, char, keywords: '', category: 'smileys' as const };
    }),
  );

  const favoriteItems = $derived(
    prefs.favoriteEmotes.map((char) => {
      const found = FLUO_EMOTES.find((e) => e.char === char);
      return found ?? { code: char, char, keywords: '', category: 'smileys' as const };
    }),
  );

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
    const q = query;
    if (gifTimer) clearTimeout(gifTimer);
    gifTimer = setTimeout(() => {
      gifsLoading = true;
      void searchGiphyGifs(q).then((list) => {
        gifs = list;
        gifsLoading = false;
      });
    }, q ? 320 : 0);
    return () => { if (gifTimer) clearTimeout(gifTimer); };
  });
</script>

<div class="fc-popover fc-emotes" role="dialog" aria-label="Смайлики, 7TV и GIF">
  <div class="fc-emotes__top">
    <div class="fc-search">
      <span class="fc-search__icon" aria-hidden="true">{@html iconSearch(14)}</span>
      <input
        type="text"
        class="fc-search__input"
        placeholder={tab === 'gif' ? 'Поиск GIF (GIPHY)...' : tab === '7tv' ? 'Поиск 7TV...' : 'Поиск смайликов...'}
        bind:value={query}
      />
      {#if query}
        <button type="button" class="fc-search__clear" aria-label="Очистить поиск" onclick={() => { query = ''; }}>
          {@html iconX(12)}
        </button>
      {/if}
    </div>
    <button type="button" class="fc-icon-btn fc-emotes__close" aria-label="Закрыть панель смайликов" onclick={onclose}>
      {@html iconX(15)}
    </button>
  </div>

  <div class="fc-segmented" role="tablist">
    <button
      type="button"
      role="tab"
      aria-selected={tab === 'emotes'}
      class="fc-segmented__btn"
      class:fc-segmented__btn--active={tab === 'emotes'}
      onclick={() => { tab = 'emotes'; }}
    >
      Эмодзи
    </button>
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

  {#if tab === 'emotes'}
    <div class="fc-emotes__scroll uiv2-scroll-area uiv2-scroll-area--y" use:uiv2CustomScroll={{ axis: 'y' }}>
      <div class="uiv2-scroll-area__viewport fc-emotes__viewport" data-uiv2-scroll>
        {#if !normalizedQuery && favoriteItems.length > 0}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">{@html iconStar(11, true)} Избранное</h4>
            <div class="fc-emotes__grid">
              {#each favoriteItems as e (`fav-${e.char}`)}
                <button
                  type="button"
                  class="fc-emotes__item fc-emotes__item--fav"
                  title={`:${e.code}: (ПКМ — убрать)`}
                  onmouseenter={() => { hoverEmote = { char: e.char, code: e.code }; }}
                  onmouseleave={() => { hoverEmote = null; }}
                  onclick={() => onpickEmote(e.char, e.code)}
                  oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite(e.char); }}
                >{e.char}</button>
              {/each}
            </div>
          </section>
        {/if}

        {#if !normalizedQuery && recentItems.length > 0}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">{@html iconClock(11)} Недавние</h4>
            <div class="fc-emotes__grid">
              {#each recentItems as e (`rec-${e.char}`)}
                <button
                  type="button"
                  class="fc-emotes__item"
                  title={`:${e.code}: (ПКМ — в избранное)`}
                  onmouseenter={() => { hoverEmote = { char: e.char, code: e.code }; }}
                  onmouseleave={() => { hoverEmote = null; }}
                  onclick={() => onpickEmote(e.char, e.code)}
                  oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite(e.char); }}
                >{e.char}</button>
              {/each}
            </div>
          </section>
        {/if}

        {#if !normalizedQuery && frequentEmotes.length > 0}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">{@html iconSparkles(11)} Часто используется</h4>
            <div class="fc-emotes__grid">
              {#each frequentEmotes as e (`freq-${e.char}`)}
                <button
                  type="button"
                  class="fc-emotes__item"
                  title={`:${e.code}: (ПКМ — в избранное)`}
                  onmouseenter={() => { hoverEmote = { char: e.char, code: e.code }; }}
                  onmouseleave={() => { hoverEmote = null; }}
                  onclick={() => onpickEmote(e.char, e.code)}
                  oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite(e.char); }}
                >{e.char}</button>
              {/each}
            </div>
          </section>
        {/if}

        {#if normalizedQuery}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">Найдено ({filteredEmotes.length})</h4>
            {#if filteredEmotes.length > 0}
              <div class="fc-emotes__grid">
                {#each filteredEmotes as e (`q-${e.code}`)}
                  <button
                    type="button"
                    class="fc-emotes__item"
                    title={`:${e.code}:`}
                    onmouseenter={() => { hoverEmote = { char: e.char, code: e.code }; }}
                    onmouseleave={() => { hoverEmote = null; }}
                    onclick={() => onpickEmote(e.char, e.code)}
                    oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite(e.char); }}
                  >{e.char}</button>
                {/each}
              </div>
            {:else}
              <p class="fc-emotes__empty">Ничего не найдено по запросу «{query}»</p>
            {/if}
          </section>
        {:else}
          {#each FLUO_EMOTE_CATEGORIES as cat (cat.id)}
            {@const items = FLUO_EMOTES.filter((e) => e.category === cat.id)}
            <section class="fc-emotes__section">
              <h4 class="fc-emotes__label">{cat.label}</h4>
              <div class="fc-emotes__grid">
                {#each items as e (e.code)}
                  <button
                    type="button"
                    class="fc-emotes__item"
                    class:fc-emotes__item--fav={prefs.favoriteEmotes.includes(e.char)}
                    title={`:${e.code}: (ПКМ — в избранное)`}
                    onmouseenter={() => { hoverEmote = { char: e.char, code: e.code }; }}
                    onmouseleave={() => { hoverEmote = null; }}
                    onclick={() => onpickEmote(e.char, e.code)}
                    oncontextmenu={(ev) => { ev.preventDefault(); ontoggleFavorite(e.char); }}
                  >{e.char}</button>
                {/each}
              </div>
            </section>
          {/each}
        {/if}
      </div>
      <div class="uiv2-scroll-area__v-track" aria-hidden="true">
        <div class="uiv2-scroll-area__v-thumb"></div>
      </div>
    </div>

  {:else if tab === '7tv'}
    <div class="fc-emotes__scroll uiv2-scroll-area uiv2-scroll-area--y" use:uiv2CustomScroll={{ axis: 'y' }}>
      <div class="uiv2-scroll-area__viewport fc-emotes__viewport" data-uiv2-scroll>
        {#if !normalizedQuery && prefs.recent7tv.length > 0 && !sevenTvLoading}
          <section class="fc-emotes__section">
            <h4 class="fc-emotes__label">{@html iconClock(11)} Недавние 7TV</h4>
            <div class="fc-emotes__grid fc-emotes__grid--7tv">
              {#each prefs.recent7tv as e (`r7-${e.id}`)}
                <button
                  type="button"
                  class="fc-emotes__item fc-emotes__item--7tv"
                  title={e.name}
                  onmouseenter={() => { hoverEmote = { char: '', code: e.name, img: e.url }; }}
                  onmouseleave={() => { hoverEmote = null; }}
                  onclick={() => onpick7tv?.({ id: e.id, name: e.name, url: e.url, animated: !!e.animated })}
                >
                  <img src={e.url} alt={e.name} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                </button>
              {/each}
            </div>
          </section>
        {/if}

        {#if sevenTvLoading}
          <p class="fc-emotes__empty">Загрузка смайликов 7TV…</p>
        {:else if filteredSevenTv.length > 0}
          <div class="fc-emotes__grid fc-emotes__grid--7tv">
            {#each filteredSevenTv as e (e.id)}
              <button
                type="button"
                class="fc-emotes__item fc-emotes__item--7tv"
                title={e.name}
                onmouseenter={() => { hoverEmote = { char: '', code: e.name, img: e.url }; }}
                onmouseleave={() => { hoverEmote = null; }}
                onclick={() => onpick7tv?.(e)}
              >
                <img src={e.url} alt={e.name} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
              </button>
            {/each}
          </div>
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
        {:else if gifsLoading}
          <p class="fc-emotes__empty">Поиск GIF…</p>
        {:else if gifs.length > 0}
          <div class="fc-gif-grid">
            {#each gifs as g (g.id)}
              <button
                type="button"
                class="fc-gif-grid__item"
                title={g.title}
                onclick={() => { onpickGif?.(g.url, g.title); onclose(); }}
              >
                <img src={g.previewUrl} alt={g.title} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
              </button>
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
      {#if hoverEmote.img}
        <img class="fc-emotes__preview-img" src={hoverEmote.img} alt={hoverEmote.code} />
      {:else}
        <span class="fc-emotes__preview-char">{hoverEmote.char}</span>
      {/if}
      <span class="fc-emotes__preview-code">{hoverEmote.img ? hoverEmote.code : `:${hoverEmote.code}:`}</span>
    {:else}
      <span class="fc-emotes__hint">Подсказка: введите <code>:</code> в чате · 7TV и GIPHY подключены</span>
    {/if}
  </div>
</div>
