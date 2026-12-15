/** Supporter+ tiers. Images are bundled so they never depend on anixback. */
import teer1 from '../assets/media/Teer 1.png';
import teer2 from '../assets/media/Teer 2.png';
import teer3 from '../assets/media/Teer 3.png';

export interface SupportTier {
  slug: string;
  name: string;
  image: string;
  price: number;
  description: string;
}

/** Defaults mirror anixback BUILTIN_TYPES; price/description are refreshed from /badges/catalog. */
export const SUPPORT_TIERS: SupportTier[] = [
  {
    slug: 'teer-1',
    name: 'Supporter+ 1 ур',
    image: teer1,
    price: 99,
    description: 'Значок Supporter+ 1 ур. Доступ бессрочный.',
  },
  {
    slug: 'teer-2',
    name: 'Supporter+ 2 ур',
    image: teer2,
    price: 299,
    description: 'Значок Supporter+ 2 ур. Доступ бессрочный.',
  },
  {
    slug: 'teer-3',
    name: 'Supporter+ 3 ур',
    image: teer3,
    price: 442,
    description: 'Значок Supporter+ 3 ур. Доступ бессрочный.',
  },
];

/** Подтянуть цену/описание из каталога anixback (картинки остаются встроенными). */
export function mergeRemoteTiers(
  remote: Array<{ slug: string; name: string; price?: number | null; description?: string | null }>,
): SupportTier[] {
  return SUPPORT_TIERS.map((t) => {
    const r = remote.find((x) => x.slug === t.slug);
    return r
      ? {
          ...t,
          name: r.name,
          price: r.price ?? t.price,
          description: r.description ?? t.description,
        }
      : t;
  });
}

/** «Значок … + …. Доступ бессрочный.» → пункты; сам значок показывается отдельно. */
export function supportTierPerks(t: SupportTier): string[] {
  return (t.description ?? '')
    .replace(/\s*Доступ бессрочный\.?\s*$/i, '')
    .split(/\s+\+\s+/)
    .map((s) => s.trim().replace(/\.$/, ''))
    .filter((s) => s && !/^значок/i.test(s))
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
}
