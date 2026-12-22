type Range = { start: number; end: number };
type Marks = { opening: Range | null; ending: Range | null } | null;
export function normalizeSkipMarks(...inputs: unknown[]): Marks;
export function episodeMarks(item: unknown): Marks;
export function parseKodikSkipButton(html: string): Marks;
export function rangeFromUnknown(value: unknown): Range | null;
export function isVoiceoverIntro(range?: Range | null): boolean;
export function classifySkipRanges(ranges: unknown[]): Marks;
