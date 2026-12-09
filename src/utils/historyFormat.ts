import { episodeHistoryLabel } from './episode-display';

const RU_MONTHS_SHORT = [
  'янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.',
  'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.',
];

export function formatHistoryViewTime(timestamp: number): string {
  if (!timestamp) return 'Недавно';
  const ms = timestamp > 1e12 ? timestamp : timestamp * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return 'Недавно';
  const now = new Date();
  const month = RU_MONTHS_SHORT[d.getMonth()] ?? '';
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) {
    return `${day} ${month} в ${hh}:${mm}`;
  }
  return `${day} ${month} ${d.getFullYear()} в ${hh}:${mm}`;
}

export function formatHistoryViewTimeShort(timestamp: number): string {
  if (!timestamp) return '';
  const ms = timestamp > 1e12 ? timestamp : timestamp * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const month = RU_MONTHS_SHORT[d.getMonth()] ?? '';
  const day = d.getDate();
  if (d.getFullYear() === now.getFullYear()) {
    return `${day} ${month}`;
  }
  return `${day} ${month} ${String(d.getFullYear()).slice(-2)}`;
}

export function extractHistoryEpisodeInfo(
  lastEp: Record<string, unknown> | undefined,
  opts?: { isFilm?: boolean; episodesTotal?: number | null },
): {
  episodeLabel?: string;
  dubberLabel?: string;
} {
  if (!lastEp) return {};

  const positionRaw = lastEp.position;
  const position = typeof positionRaw === 'number'
    ? positionRaw
    : Number.parseInt(String(positionRaw ?? ''), 10);
  const name = typeof lastEp.name === 'string' ? lastEp.name.trim() : '';
  const pos = Number.isFinite(position) ? position : 0;

  let episodeLabel = episodeHistoryLabel({ position: pos, name: name || null });

  // Film / single-title source: bare position 0 without a useful name
  if (
    (!name || /^0\s*серия$/i.test(episodeLabel))
    && pos === 0
    && (opts?.isFilm || opts?.episodesTotal === 1)
  ) {
    episodeLabel = 'Смотреть онлайн';
  }

  const source = lastEp.source as Record<string, unknown> | undefined;
  const type = source?.type as { name?: string } | undefined;
  const dubberLabel =
    (typeof type?.name === 'string' && type.name)
    || (typeof source?.name === 'string' && source.name)
    || undefined;

  return {
    episodeLabel: episodeLabel || undefined,
    dubberLabel,
  };
}
