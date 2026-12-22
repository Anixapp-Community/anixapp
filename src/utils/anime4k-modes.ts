// Preset serialization is shared with TV settings and must not import WebGPU.
export type AnixPlayerType =
  | 'sharp'
  | 'balance'
  | 'clean'
  | 'sharpPlus'
  | 'balancePlus'
  | 'cleanPlus';

export type AnixPlayerIntensity = 'easy' | 'optimal' | 'max';

const TYPE_ORD: Record<AnixPlayerType, number> = {
  sharp: 1,
  balance: 2,
  clean: 3,
  sharpPlus: 4,
  balancePlus: 5,
  cleanPlus: 6,
};

const INT_ORD: Record<AnixPlayerIntensity, number> = {
  easy: 0,
  optimal: 1,
  max: 2,
};

const TYPE_BY_ORD: AnixPlayerType[] = [
  'sharp',
  'balance',
  'clean',
  'sharpPlus',
  'balancePlus',
  'cleanPlus',
];

const INT_BY_ORD: AnixPlayerIntensity[] = ['easy', 'optimal', 'max'];

/** Кастомные режимы AnixPlayer: 110–162. Старые ModeA–CA остаются 14–19. */
export const ANIX_PLAYER_MODE_BASE = 100;

export function isAnixPlayerMode(mode: number): boolean {
  return mode >= ANIX_PLAYER_MODE_BASE && mode < ANIX_PLAYER_MODE_BASE + 70;
}

export function encodeAnixPlayerMode(
  type: AnixPlayerType,
  intensity: AnixPlayerIntensity,
): number {
  return ANIX_PLAYER_MODE_BASE + TYPE_ORD[type] * 10 + INT_ORD[intensity];
}

export function decodeAnixPlayerMode(
  mode: number,
): { type: AnixPlayerType; intensity: AnixPlayerIntensity } | null {
  if (!isAnixPlayerMode(mode)) return null;
  const code = mode - ANIX_PLAYER_MODE_BASE;
  const typeOrd = Math.floor(code / 10);
  const intOrd = code % 10;
  const type = TYPE_BY_ORD[typeOrd - 1];
  const intensity = INT_BY_ORD[intOrd];
  if (!type || !intensity) return null;
  return { type, intensity };
}
