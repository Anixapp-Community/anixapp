import type { WatchStatsSummary } from '../../electron/lib/watch-stats-model.mjs';

export function watchStatsCardContent(report: WatchStatsSummary) {
  const minutes = Math.floor(report.totalMs / 60_000);
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  const duration = [hours && `${hours} ч`, remaining && `${remaining} мин`].filter(Boolean).join(' ');
  return {
    year: String(report.year),
    duration: duration || 'Меньше минуты',
    activeDays: String(report.activeDays),
    genre: report.genres.find((genre) => genre.kind === 'genre')?.label ?? null,
    title: report.titles[0]?.title ?? '—',
  };
}

function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const characters = Array.from(text);
  let start = 0;
  let end = characters.length;
  while (start < end) {
    const middle = Math.ceil((start + end) / 2);
    if (ctx.measureText(characters.slice(0, middle).join('') + '…').width <= width) start = middle;
    else end = middle - 1;
  }
  return characters.slice(0, start).join('').trimEnd() + '…';
}

function titleLines(ctx: CanvasRenderingContext2D, title: string, width: number): string[] {
  const text = title.replace(/\s+/gu, ' ').trim();
  const first = fit(ctx, text, width);
  if (first === text) return [first];
  const fitted = first.slice(0, -1);
  const space = fitted.lastIndexOf(' ');
  const boundary = space > fitted.length / 2 ? space : fitted.length;
  return [text.slice(0, boundary), fit(ctx, text.slice(boundary).trimStart(), width)];
}

export async function renderWatchStatsCard(report: WatchStatsSummary): Promise<Blob> {
  await document.fonts?.ready;
  const data = watchStatsCardContent(report);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Не удалось подготовить карточку');
  const theme = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => theme.getPropertyValue(name).trim() || fallback;
  const font = token('--uikit-v2-font', 'sans-serif');
  const foreground = token('--uikit-v2-text', '#f2eee9');
  const muted = token('--uikit-v2-muted', '#b4aaa3');
  const accent = token('--uikit-v2-accent', '#e35454');
  const border = token('--uikit-v2-border', '#3c3939');
  const inset = 84;
  const right = canvas.width - inset;
  const width = right - inset;

  function text(value: string, size: number, weight: number, x: number, y: number, color = foreground) {
    if (!ctx) return;
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function rule(y: number) {
    if (!ctx) return;
    ctx.fillStyle = border;
    ctx.fillRect(inset, y, width, 2);
  }

  ctx.fillStyle = token('--uikit-v2-bg', '#161414');
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = accent;
  ctx.fillRect(inset, 89, 14, 35);
  text('AnixApp', 38, 700, inset + 35, 122);
  ctx.textAlign = 'right';
  text(data.year, 38, 650, right, 122, muted);
  ctx.textAlign = 'left';
  rule(166);

  text('Итоги года', 83, 750, inset, 302);
  text('Время просмотра', 38, 500, inset, 460, muted);
  let size = 147;
  ctx.font = `760 ${size}px ${font}`;
  while (size > 44 && ctx.measureText(data.duration).width > width) {
    size -= 5;
    ctx.font = `760 ${size}px ${font}`;
  }
  text(fit(ctx, data.duration, width), size, 760, inset, 620);
  ctx.fillStyle = accent;
  ctx.fillRect(inset, 674, width, 8);

  text('Активных дней', 32, 500, inset, 770, muted);
  text(data.activeDays, 66, 700, inset, 855);
  if (data.genre) {
    text('Ведущий жанр', 32, 500, 495, 770, muted);
    ctx.font = `700 56px ${font}`;
    text(fit(ctx, data.genre, right - 495), 56, 700, 495, 855);
  }

  rule(935);
  text('Топ-тайтл', 32, 500, inset, 1011, muted);
  ctx.font = `720 66px ${font}`;
  titleLines(ctx, data.title, width).forEach((line, index) => text(line, 66, 720, inset, 1100 + index * 83));
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Не удалось создать PNG'));
    }, 'image/png');
  });
}
