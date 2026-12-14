/**
 * Keyfix (EN QWERTY -> RU ЙЦУКЕН) и умная подсветка точных и схожих букв в подсказках поиска.
 */

const EN_TO_RU_MAP: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
  a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '`': 'ё',
  Q: 'Й', W: 'Ц', E: 'У', R: 'К', T: 'Е', Y: 'Н', U: 'Г', I: 'Ш', O: 'Щ', P: 'З', '{': 'Х', '}': 'Ъ',
  A: 'Ф', S: 'Ы', D: 'В', F: 'А', G: 'П', H: 'Р', J: 'О', K: 'Л', L: 'Д', ':': 'Ж', '"': 'Э',
  Z: 'Я', X: 'Ч', C: 'С', V: 'М', B: 'И', N: 'Т', M: 'Ь', '<': 'Б', '>': 'Ю', '~': 'Ё',
};

const RU_VOWELS = /[аеёиоуыэюя]/i;
const EN_VOWELS = /[aeiouy]/i;
const EN_IMPOSSIBLE_CLUSTER_RE = /[bcdfghjklmnpqrstvwxz]{4,}/i;
const CYRILLIC_RE = /[а-яё]/i;
const LATIN_RE = /[a-z]/i;
const LAYOUT_CHAR_RE = /[a-z[\];',.`]/i;
const LAYOUT_PUNCT_INSIDE_WORD_RE = /[a-z][[\];',.`]|[[\];',.`][a-z]/i;
const EN_ACRONYM_RE = /^(?:OVA|ONA|TV|HD|BD|AMV|OP|ED|OST|PV|CM|SP|II|III|IV|V|VI)$/i;
const RU_SINGLE_PREPOSITIONS = new Set(['d', 'b', 'c', 'r', 'f', 'e', 'j', 'z']);

/** Переводит строку, набранную в английской раскладке QWERTY, в русскую ЙЦУКЕН. */
export function enToRuLayout(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    out += EN_TO_RU_MAP[ch] ?? ch;
  }
  return out;
}

function isStrongEnGibberish(token: string): boolean {
  if (LAYOUT_PUNCT_INSIDE_WORD_RE.test(token)) return true;
  const letters = token.replace(/[^a-z]/gi, '');
  if (letters.length >= 3 && !EN_VOWELS.test(letters)) return true;
  if (EN_IMPOSSIBLE_CLUSTER_RE.test(letters)) return true;
  return false;
}

/**
 * Проверяет, может ли запрос (целиком или частично, даже при переключении раскладки посреди слова/фразы)
 * быть русской фразой, набранной в английской раскладке.
 */
export function getKeyfixCandidate(raw: string): { text: string; strong: boolean } | null {
  const trimmed = raw.trim();
  if (trimmed.length < 2) return null;

  const hasCyrillic = CYRILLIC_RE.test(trimmed);
  const hasLayout = LAYOUT_CHAR_RE.test(trimmed);
  if (!hasLayout) return null;

  // Случай 1: смешанный ввод — кириллица + латиница в одной фразе или даже внутри одного слова
  // (например, «провожаюofz d gjcktlybq» -> «провожающая в последний»)
  if (hasCyrillic) {
    const parts = trimmed.split(/(\s+)/);
    let changed = false;
    let strong = false;

    const fixedParts = parts.map((part) => {
      if (!part || /^\s+$/.test(part)) return part;
      const partHasCyr = CYRILLIC_RE.test(part);
      const partHasLat = LATIN_RE.test(part) || LAYOUT_PUNCT_INSIDE_WORD_RE.test(part);

      if (!partHasLat) return part;

      // Склейка кириллицы и латиницы в одном слове («провожаюofz») — явное переключение раскладки
      if (partHasCyr) {
        const conv = enToRuLayout(part);
        if (conv !== part) {
          changed = true;
          strong = true;
          return conv;
        }
        return part;
      }

      // Не трогаем стандартные аббревиатуры вроде OVA / TV / OST
      if (EN_ACRONYM_RE.test(part)) return part;

      // Одиночная буква-предлог в русской фразе («d» -> «в», «b» -> «и», «c» -> «с»...)
      if (part.length === 1 && RU_SINGLE_PREPOSITIONS.has(part.toLowerCase())) {
        changed = true;
        return enToRuLayout(part);
      }

      const conv = enToRuLayout(part);
      if (conv === part) return part;
      const ruLetters = (conv.match(/[а-яё]/gi) ?? []).length;
      if (ruLetters === 0) return part;
      if (ruLetters >= 3 && !RU_VOWELS.test(conv)) return part;

      if (isStrongEnGibberish(part)) {
        changed = true;
        strong = true;
        return conv;
      }

      // Для обычных латинских слов рядом с кириллицей конвертируем только если слово целиком становится русским
      if (ruLetters >= 2 && RU_VOWELS.test(conv)) {
        changed = true;
        return conv;
      }
      return part;
    });

    if (!changed) return null;
    const result = fixedParts.join('');
    if (result === trimmed) return null;
    return { text: result, strong };
  }

  // Случай 2: целиком в английской раскладке (например, «yfhenj», «fnfrf nbnfyjd», «gjdtkbntkm»)
  let layoutChars = 0;
  for (let i = 0; i < trimmed.length; i++) {
    if (LAYOUT_CHAR_RE.test(trimmed[i])) layoutChars += 1;
  }
  if (layoutChars < 2) return null;

  const converted = enToRuLayout(trimmed);
  if (converted === trimmed) return null;

  const ruLetters = (converted.match(/[а-яё]/gi) ?? []).length;
  if (ruLetters < 2) return null;
  if (ruLetters >= 3 && !RU_VOWELS.test(converted)) return null;
  if (/^[ъьы]/i.test(converted)) return null;

  const words = trimmed.split(/\s+/).filter(Boolean);
  const strong = words.some((w) => isStrongEnGibberish(w));

  return { text: converted, strong };
}

export interface HighlightSegment {
  text: string;
  kind: 'none' | 'exact' | 'fuzzy';
}

function normRu(s: string): string {
  return s.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
}

function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  if (ranges.length === 0) return [];
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    if (ranges[i][0] <= prev[1]) prev[1] = Math.max(prev[1], ranges[i][1]);
    else merged.push(ranges[i]);
  }
  return merged;
}

function buildSegments(text: string, ranges: Array<[number, number]>, kind: 'exact' | 'fuzzy'): HighlightSegment[] {
  const merged = mergeRanges(ranges);
  if (merged.length === 0) return [{ text, kind: 'none' }];
  const out: HighlightSegment[] = [];
  let cur = 0;
  for (const [s, e] of merged) {
    if (s > cur) out.push({ text: text.slice(cur, s), kind: 'none' });
    out.push({ text: text.slice(s, e), kind });
    cur = e;
  }
  if (cur < text.length) out.push({ text: text.slice(cur), kind: 'none' });
  return out;
}

/**
 * Умная подсветка совпадений:
 * 1) Точные вхождения запроса целиком (с учётом ё = е) -> 'exact'
 * 2) Точные совпадения отдельных слов запроса -> 'exact'
 * 3) Схожие подстроки (>= 2 букв) или близкие буквы в лучшем по смыслу слове -> 'fuzzy'
 */
export function highlightSmartSegments(text: string, rawQuery: string, altQuery = ''): HighlightSegment[] {
  const q1 = normRu(rawQuery.trim());
  const q2 = normRu(altQuery.trim());
  if (!q1 && !q2) return [{ text, kind: 'none' }];

  const lower = normRu(text);
  const queries = [q1, q2].filter((q, idx, arr) => q.length > 0 && arr.indexOf(q) === idx);

  // 1. Точное вхождение целиком
  for (const q of queries) {
    const ranges: Array<[number, number]> = [];
    let pos = 0;
    while (pos < lower.length) {
      const idx = lower.indexOf(q, pos);
      if (idx < 0) break;
      ranges.push([idx, idx + q.length]);
      pos = idx + q.length;
    }
    if (ranges.length > 0) return buildSegments(text, ranges, 'exact');
  }

  // 2. Совпадения отдельных слов (>= 2 символов)
  for (const q of queries) {
    const words = q.split(/\s+/).filter((w) => w.length >= 2);
    if (words.length > 1) {
      const ranges: Array<[number, number]> = [];
      for (const w of words) {
        let p = 0;
        while (p < lower.length) {
          const i = lower.indexOf(w, p);
          if (i < 0) break;
          ranges.push([i, i + w.length]);
          p = i + w.length;
        }
      }
      if (ranges.length > 0) return buildSegments(text, ranges, 'exact');
    }
  }

  // 3a. Схожие общие подстроки длиной >= 2 (например, «Овл» -> «Вл» в «Владыка», «Нарута» -> «Нарут» в «Наруто»)
  for (const q of queries) {
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    const fuzzyRanges: Array<[number, number]> = [];
    for (const tok of tokens) {
      const maxLen = Math.min(tok.length, lower.length);
      let bestLen = 0;
      let bestHits: Array<[number, number]> = [];
      for (let len = maxLen; len >= 2; len--) {
        const hits: Array<[number, number]> = [];
        for (let start = 0; start <= tok.length - len; start++) {
          const sub = tok.slice(start, start + len);
          const idx = lower.indexOf(sub);
          if (idx >= 0) {
            hits.push([idx, idx + len]);
          }
        }
        if (hits.length > 0) {
          bestLen = len;
          bestHits = hits;
          break;
        }
      }
      if (bestLen >= 2 && bestHits.length > 0) {
        // Берём самое первое/релевантное вхождение лучшей длины, чтобы не пестрило
        fuzzyRanges.push(bestHits[0]);
      }
    }
    if (fuzzyRanges.length > 0) return buildSegments(text, fuzzyRanges, 'fuzzy');
  }

  // 3b. Мягкое посимвольное совпадение в одном наиболее близком слове тайтла
  // (например, «Овл» -> «Во» в «Восхождение», «Ов» -> «В» в «Владыка»)
  for (const q of queries) {
    const qChars = Array.from(q.replace(/\s+/g, ''));
    if (qChars.length < 2) continue;
    const qSet = new Set(qChars);

    const wordRe = /[а-яёa-z0-9]+/gi;
    let match: RegExpExecArray | null;
    let bestScore = 0;
    let bestRanges: Array<[number, number]> = [];

    while ((match = wordRe.exec(lower)) !== null) {
      const w = match[0];
      const wStart = match.index;
      const usedQ = new Set<string>();
      const charRanges: Array<[number, number]> = [];

      for (let i = 0; i < w.length; i++) {
        const ch = w[i];
        if (qSet.has(ch) && !usedQ.has(ch)) {
          usedQ.add(ch);
          charRanges.push([wStart + i, wStart + i + 1]);
        }
      }

      if (charRanges.length === 0) continue;

      // Бонус за близость совпавших букв (рядом стоящие буквы выглядят аккуратнее и осмысленнее)
      const firstPos = charRanges[0][0] - wStart;
      const span = charRanges[charRanges.length - 1][1] - charRanges[0][0];
      const compactBonus = charRanges.length >= 2 && span <= charRanges.length + 1 ? 1.5 : 0;
      const prefixBonus = firstPos === 0 ? 0.8 : 0;
      const score = charRanges.length * 2 + compactBonus + prefixBonus;

      // Требуем минимум 2 совпавшие буквы (или 1 в начале слова для 2-буквенного запроса)
      const minNeeded = qChars.length <= 2 ? 1 : 2;
      if (charRanges.length >= minNeeded && (charRanges.length >= 2 || firstPos === 0) && score > bestScore) {
        bestScore = score;
        bestRanges = charRanges;
      }
    }

    if (bestRanges.length > 0) return buildSegments(text, bestRanges, 'fuzzy');
  }

  return [{ text, kind: 'none' }];
}
