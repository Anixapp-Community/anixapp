<script lang="ts">
  import { navigate } from '../../../../stores/navigation';
  import { fmtWatchedHours, fmtWatchedTime } from '../../_utils';
  import { profileShowcaseBackground } from '../../../../utils/profile-showcase-theme';
  import { toCdnProxyUrl } from '../../../../utils/posterUrl';
  import { iconInfo } from '../../../../components/icons';

  interface Props {
    profile: Record<string, unknown>;
    profileId: number;
    isMyProfile: boolean;
    /** Показать ссылку «Узнать подробнее» (в панели профиля). */
    showMoreLink?: boolean;
    /** Число оценок (из preview API). Если не передано — подгрузится. */
    votesCount?: number;
    /** Без фонового showcase — нейтральная карточка панели */
    plain?: boolean;
    /** Колбэк для кнопки (i) в заголовке «В списках». */
    onOpenHelp?: () => void;
  }

  let {
    profile,
    profileId,
    isMyProfile,
    showMoreLink = false,
    votesCount,
    plain = false,
    onOpenHelp,
  }: Props = $props();

  type ListTab = 'votes' | 'watching' | 'planned' | 'completed' | 'on_hold' | 'dropped';

  let loadedVotesCount = $state(0);

  $effect(() => {
    if (votesCount != null) {
      loadedVotesCount = votesCount;
      return;
    }
    if (!window.anixApi?.profile?.getVotedReleases || !profileId) {
      loadedVotesCount = 0;
      return;
    }
    let cancelled = false;
    void window.anixApi.profile
      .getVotedReleases(profileId, 0, 1)
      .then((data: { content?: unknown[]; total_count?: number }) => {
        if (cancelled) return;
        loadedVotesCount = Number(data?.total_count ?? data?.content?.length ?? 0);
      })
      .catch(() => {
        if (!cancelled) loadedVotesCount = 0;
      });
    return () => {
      cancelled = true;
    };
  });

  const showcaseBg = $derived(
    plain
      ? null
      : profileShowcaseBackground(profile, {
          backgroundUrlProxy: (url) => toCdnProxyUrl(url),
        }),
  );
  const showcaseStyle = $derived(showcaseBg ? `background:${showcaseBg}` : undefined);

  const statusItems = $derived([
    { label: 'Смотрю', value: Number(profile.watching_count ?? 0), color: '#6fa873', tab: 'watching' as ListTab },
    { label: 'В планах', value: Number(profile.plan_count ?? 0), color: '#a76fac', tab: 'planned' as ListTab },
    { label: 'Просмотрено', value: Number(profile.completed_count ?? 0), color: '#6974ac', tab: 'completed' as ListTab },
    { label: 'Отложено', value: Number(profile.hold_on_count ?? 0), color: '#d29742', tab: 'on_hold' as ListTab },
    { label: 'Брошено', value: Number(profile.dropped_count ?? 0), color: '#c24e4d', tab: 'dropped' as ListTab },
  ]);

  const listItems = $derived([
    { label: 'Оценки', value: loadedVotesCount, color: '#eab308', tab: 'votes' as ListTab },
    ...statusItems,
  ]);

  const statusTotal = $derived(statusItems.reduce((sum, s) => sum + Math.max(0, s.value), 0));

  function releaseWord(n: number): string {
    const mod100 = Math.abs(n) % 100;
    const mod10 = mod100 % 10;
    if (mod100 >= 11 && mod100 <= 14) return 'релизов';
    if (mod10 === 1) return 'релиз';
    if (mod10 >= 2 && mod10 <= 4) return 'релиза';
    return 'релизов';
  }

  /** Широкая полукруглая дуга с раздельными скруглёнными сегментами и гарантированной видимостью малых долей */
  const arcSegments = $derived.by(() => {
    const nonZero = statusItems.filter((s) => s.value > 0);
    const total = nonZero.reduce((sum, s) => sum + s.value, 0);
    if (!total) return [];
    const r = 116;
    const cx = 150;
    const cy = 128;
    const startDeg = 180;
    const spanDeg = 180;
    const gapDeg = nonZero.length > 1 ? 11 : 0;
    const totalGap = gapDeg * (nonZero.length - 1);
    const usableSpan = Math.max(1, spanDeg - totalGap);
    const minSweep = nonZero.length > 1 ? Math.min(7, usableSpan / (nonZero.length * 2)) : 0;
    const rawSweeps = nonZero.map((s) => (s.value / total) * usableSpan);
    const boosted = rawSweeps.map((sw) => Math.max(minSweep, sw));
    const boostedSum = boosted.reduce((sum, sw) => sum + sw, 0);
    const scale = boostedSum > 0 ? usableSpan / boostedSum : 1;

    const pt = (deg: number) => {
      const rad = (deg * Math.PI) / 180;
      return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
    };

    let angle = startDeg;
    return nonZero.map((seg, i) => {
      const sweep = Math.max(0.5, boosted[i] * scale);
      const a0 = angle;
      const a1 = angle - sweep;
      const p0 = pt(a0);
      const p1 = pt(a1);
      angle = a1 - gapDeg;
      return {
        tab: seg.tab,
        color: seg.color,
        label: seg.label,
        value: seg.value,
        d: `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${r} ${r} 0 0 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
      };
    });
  });

  const preferredBlocks = $derived.by(() => {
    type Pref = { name?: string; percentage?: number; percent?: number };
    const blocks: { label: string; text: string }[] = [];
    const fmt = (items: Pref[] | undefined, label: string) => {
      if (!items?.length) return;
      const text = items
        .slice(0, 3)
        .map((g) => `${g.name ?? ''} ${Math.round(Number(g.percentage ?? g.percent ?? 0))}%`)
        .filter((s) => s.trim())
        .join(', ');
      if (text) blocks.push({ label, text });
    };
    fmt(profile.preferred_genres as Pref[] | undefined, 'Жанры');
    fmt(profile.preferred_audiences as Pref[] | undefined, 'Аудитория');
    fmt(profile.preferred_themes as Pref[] | undefined, 'Тематика');
    return blocks;
  });

  function buildDonutChart(items: { value: number; color: string }[]): string {
    const r = 22, cx = 40, cy = 40, stroke = 28, c = 2 * Math.PI * r;
    const total = items.reduce((s, i) => s + i.value, 0);
    if (!total) return '';
    let acc = 0;
    const segs = items
      .filter((s) => s.value > 0)
      .map((s) => {
        const dash = (s.value / total) * c;
        const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${stroke}"
          stroke-dasharray="${dash.toFixed(2)} ${(c - dash).toFixed(2)}"
          stroke-dashoffset="${(-acc).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"></circle>`;
        acc += dash;
        return seg;
      }).join('');
    return `<svg width="148" height="148" viewBox="0 0 80 80" class="profile-v2__donut" aria-hidden="true">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--pp-donut-track)" stroke-width="${stroke}"></circle>
      ${segs}
    </svg>`;
  }

  const watchTimeLabel = $derived.by(() => {
    const min = Number(profile.watched_time ?? 0);
    if (!min) return '';
    return fmtWatchedTime(min);
  });
  const watchHoursLabel = $derived(fmtWatchedHours(Number(profile.watched_time ?? 0)));

  const episodesLabel = $derived.by(() => {
    const n = Number(profile.watched_episode_count ?? 0);
    if (!n) return '';
    return n.toLocaleString('ru-RU');
  });

  function bookmarksPath(tab: ListTab): string {
    if (isMyProfile) return `/bookmarks?tab=${tab}`;
    return `/bookmarks?tab=${tab}&user=${profileId}`;
  }

  function openList(tab: ListTab) {
    navigate(bookmarksPath(tab));
  }

  function openFullStats() {
    navigate(bookmarksPath('votes'));
  }
</script>

{#if plain}
  <div class="profile-v2__stats profile-v2__stats--bento">
    <!-- Единый блок «В списках» в стиле страницы тайтла («Оценки и списки») -->
    <div class="pp-bento__group">
      {#if episodesLabel || watchTimeLabel}
        <div class="pp-bento__kpi-row" class:pp-bento__kpi-row--single={!episodesLabel || !watchTimeLabel}>
          {#if episodesLabel}
            <div class="pp-bento__kpi pp-bento__kpi--tl">
              <span class="pp-bento__kpi-value">{episodesLabel}</span>
              <span class="pp-bento__kpi-label">серий просмотрено</span>
            </div>
          {/if}
          {#if watchTimeLabel}
            <div class="pp-bento__kpi pp-bento__kpi--tr">
              <span class="pp-bento__kpi-value pp-bento__kpi-value--time">~ {watchTimeLabel}</span>
              <span class="pp-bento__kpi-label">время просмотра{#if watchHoursLabel} · ~ {watchHoursLabel}{/if}</span>
            </div>
          {/if}
        </div>
      {/if}

      <div class="pp-bento__bar-card">
        <div class="pp-bento__head">
          <span class="pp-bento__title">В списках</span>
          <div class="pp-bento__head-right">
            <span class="pp-bento__total">{statusTotal.toLocaleString('ru-RU')} {releaseWord(statusTotal)}</span>
            {#if onOpenHelp}
              <button type="button" class="pp-bento__info" aria-label="Как работает статистика" onclick={onOpenHelp}>
                {@html iconInfo(16)}
              </button>
            {/if}
          </div>
        </div>

        <div class="pp-bento__bar" aria-hidden="true">
          {#each statusItems.filter((s) => s.value > 0) as seg (seg.tab)}
            <span
              class="pp-bento__bar-seg"
              style="width:{statusTotal ? ((seg.value / statusTotal) * 100).toFixed(2) : 0}%;background:{seg.color}"
              title="{seg.label}: {seg.value.toLocaleString('ru-RU')}"
            ></span>
          {/each}
        </div>

        <div class="pp-bento__legend">
          {#each listItems as s (s.tab)}
            <button
              type="button"
              class="pp-bento__legend-item"
              disabled={s.value <= 0}
              onclick={() => openList(s.tab)}
            >
              <span class="pp-bento__dot" style="background:{s.color}"></span>
              <span class="pp-bento__legend-label">{s.label}</span>
              <span class="pp-bento__legend-value">{s.value.toLocaleString('ru-RU')}</span>
            </button>
          {/each}
        </div>
      </div>

      {#if preferredBlocks.length}
        <div class="pp-bento__card pp-bento__prefs">
          {#each preferredBlocks as block (block.label)}
            <div class="pp-bento__pref">
              <span class="pp-bento__pref-label">{block.label}</span>
              <span class="pp-bento__pref-value">{block.text}</span>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{:else}
  <div
    class="profile-v2__stats"
    class:profile-v2__stats--themed={!!showcaseBg}
    style={showcaseStyle}
  >
    <div class="profile-v2__stats-main">
      <div class="profile-v2__stats-list">
        {#each listItems as s}
          <button
            type="button"
            class="profile-v2__stat-row profile-v2__stat-row--btn"
            disabled={s.value <= 0}
            onclick={() => openList(s.tab)}
          >
            <span class="profile-v2__stat-dot" style="background:{s.color}"></span>
            <span class="profile-v2__stat-inline">
              <span class="profile-v2__stat-label">{s.label}</span>
              <span class="profile-v2__stat-value">{s.value.toLocaleString('ru-RU')}</span>
            </span>
          </button>
        {/each}
      </div>

      <div class="profile-v2__stats-chart">
        {@html buildDonutChart(statusItems)}
      </div>
    </div>

    {#if preferredBlocks.length}
      <div class="profile-v2__prefs">
        {#each preferredBlocks as block}
          <p class="profile-v2__pref-line"><span>{block.label}:</span> {block.text}</p>
        {/each}
      </div>
    {/if}

    {#if episodesLabel || watchTimeLabel}
      <div class="profile-v2__stats-totals">
        {#if episodesLabel}
          <p><span class="profile-v2__stats-totals-label">Просмотрено серий:</span> <strong>{episodesLabel}</strong></p>
        {/if}
        {#if watchTimeLabel}
          <p><span class="profile-v2__stats-totals-label">Время просмотра:</span> <strong class="profile-v2__stats-nowrap">~ {watchTimeLabel}</strong>{#if watchHoursLabel}{' '}<span class="profile-v2__stats-nowrap">или <strong>~ {watchHoursLabel}</strong></span>{/if}</p>
        {/if}
      </div>
    {/if}

    {#if showMoreLink}
      <button type="button" class="profile-v2__stats-more" onclick={openFullStats}>
        Узнать подробнее
      </button>
    {/if}
  </div>
{/if}
