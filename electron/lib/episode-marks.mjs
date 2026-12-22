/** Короче типичного OP / явно «бампер» озвучки. */
const INTRO_MAX_DURATION = 45;
/** Типичная длина опенинга. */
const OP_MIN_DURATION = 50;
const OP_MAX_DURATION = 200;

function seconds(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(raw)) return null;
  const parts = raw.split(':').map(Number);
  if (parts.some((n, i) => !Number.isFinite(n) || (i > 0 && n >= 60))) return null;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function usableRange(start, end) {
  const a = seconds(start);
  const b = seconds(end);
  if (a == null || b == null || b - a < 2) return null;
  return { start: a, end: b };
}

function rangeDuration(r) {
  return r ? Math.max(0, r.end - r.start) : 0;
}

/** Короткий бампер в начале серии (интро озвучки), не опенинг. */
export function isVoiceoverIntro(range) {
  if (!range) return false;
  const dur = rangeDuration(range);
  return dur > 0 && dur < INTRO_MAX_DURATION && range.start < 90;
}

function looksLikeOpening(range) {
  if (!range || isVoiceoverIntro(range)) return false;
  const dur = rangeDuration(range);
  return dur >= OP_MIN_DURATION && dur <= OP_MAX_DURATION && range.start < 720;
}

function pickOpening(candidates) {
  if (!candidates.length) return null;
  const typical = candidates.filter(looksLikeOpening);
  if (typical.length) {
    return typical.slice().sort((a, b) => rangeDuration(b) - rangeDuration(a))[0];
  }
  const early = candidates.filter((r) => r.start < 600 && !isVoiceoverIntro(r));
  if (early.length) {
    return early.slice().sort((a, b) => rangeDuration(b) - rangeDuration(a))[0];
  }
  // Не берём чистое короткое интро как OP
  if (candidates.length === 1 && isVoiceoverIntro(candidates[0])) return null;
  return candidates.find((r) => !isVoiceoverIntro(r)) || null;
}

export function rangeFromUnknown(v) {
  if (typeof v === 'string') v = v.split(/\s*[-–]\s*/);
  if (v?.interval) return rangeFromUnknown(v.interval);
  if (v == null) return null;
  if (Array.isArray(v) && v.length >= 2) return usableRange(v[0], v[1]);
  if (typeof v === 'object') {
    return usableRange(
      v.start ?? v.from ?? v.begin ?? v.startTime ?? v.start_time,
      v.stop ?? v.end ?? v.to ?? v.finish ?? v.endTime ?? v.end_time,
    );
  }
  return null;
}

export function classifySkipRanges(ranges) {
  const list = (ranges || []).map(rangeFromUnknown).filter(Boolean).sort((a, b) => a.start - b.start);
  if (!list.length) return null;

  /** Короткий бампер до OP → один интервал пропуска от интро до конца OP. */
  function mergeIntroWithOpening(intro, opening) {
    if (!intro || !opening) return opening;
    if (Math.abs(intro.end - opening.start) > 2) return opening;
    return usableRange(Math.min(intro.start, opening.start), opening.end);
  }

  if (list.length >= 3) {
    const ending = list[list.length - 1];
    const beforeEnd = list.slice(0, -1);
    const openingRaw = pickOpening(beforeEnd);
    const intro = beforeEnd.find((r) => isVoiceoverIntro(r));
    const opening = mergeIntroWithOpening(intro, openingRaw);
    if (!opening && !ending) return null;
    return { opening, ending };
  }

  if (list.length === 2) {
    const [a, b] = list;
    // Интро + ED (реального OP в метках нет) — в начале не скипаем
    if (isVoiceoverIntro(a) && b.start >= 480) {
      return { opening: null, ending: b };
    }
    // Интро + настоящий OP → скип от интро до конца OP
    if (isVoiceoverIntro(a) && looksLikeOpening(b)) {
      return { opening: mergeIntroWithOpening(a, b), ending: null };
    }
    // Интро + что-то среднее
    if (isVoiceoverIntro(a)) {
      const opening = pickOpening([a, b]);
      if (opening === b) return { opening: mergeIntroWithOpening(a, b), ending: null };
      return { opening: null, ending: b.start >= 480 ? b : null };
    }
    // Обычный OP + ED — скип только внутри OP, не с 0:00
    return { opening: a, ending: b };
  }

  const only = list[0];
  if (isVoiceoverIntro(only)) return null;
  if (only.start >= 600) return { opening: null, ending: only };
  return { opening: only, ending: null };
}

/** Kodik: parseSkipButton("1:49-3:19,23:32-25:13", "anime") */
export function parseKodikSkipButton(html) {
  const m = String(html || '').match(/parseSkipButton\s*\(\s*["']([^"']*)["']\s*[,)]/);
  if (!m) return null;
  const raw = m[1].trim();
  if (!raw) return null;
  const ranges = raw.split(',');
  return classifySkipRanges(ranges);
}


// Read independently supplied OP/ED fields. Earlier sources have priority per field.
export function normalizeSkipMarks(...inputs) {
  let opening = null;
  let ending = null;
  for (const raw of inputs) {
    if (!raw || typeof raw !== 'object') continue;
    const entries = Array.isArray(raw) ? raw : [raw];
    for (const item of entries) {
      if (!item) continue;
      const kind = String(item.type ?? item.kind ?? item.skipType ?? '').trim().toLowerCase();
      const op = rangeFromUnknown(item.opening ?? item.op ?? (/^(op|opening|опенинг)$/.test(kind) ? item : null));
      const ed = rangeFromUnknown(item.ending ?? item.ed ?? (/^(ed|ending|эндинг)$/.test(kind) ? item : null));
      if (op && !opening && !isVoiceoverIntro(op) && (!ending || op.end <= ending.start)) opening = op;
      if (ed && !ending && (!opening || ed.start >= opening.end)) ending = ed;
    }
  }
  return opening || ending ? { opening, ending } : null;
}

export function episodeMarks(item) {
  return normalizeSkipMarks(item?.skip, item?.skips, item?.timecodes, item?.timecode, item);
}
