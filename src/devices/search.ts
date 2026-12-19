import type { DeviceCategory, DeviceProfile } from './types';

export type CategoryFilter = 'all' | 'favorites' | 'released' | 'conceptual' | DeviceCategory | 'custom';

export const CATEGORY_LABEL: Record<
  Exclude<CategoryFilter, 'all' | 'favorites' | 'released' | 'conceptual'>,
  string
> = {
  'book-foldable': 'Book-style',
  'flip-foldable': 'Flip-style',
  'dual-screen': 'Dual-screen',
  'tri-fold': 'Tri-fold',
  phone: 'Mobile',
  tablet: 'Tablet',
  desktop: 'Desktop',
  custom: 'Custom',
};

/** Lower-case and strip everything except letters/digits so "Z Fold 7", "z-fold7" and "ZFold7" all compare equal. */
export const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Searchable text for a profile: manufacturer, family, model, year, category words and explicit aliases. */
export function searchText(d: DeviceProfile): { joined: string; words: string[] } {
  const raw = [
    d.manufacturer,
    d.family,
    d.model,
    String(d.releaseYear ?? ''),
    d.category.replace('-', ' '),
    d.displayKind,
    ...(d.aliases ?? []),
  ].join(' ');
  return {
    joined: normalize(raw),
    words: raw
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  };
}

/**
 * A device matches when the whole normalized query is a substring of its text ("zfold7", "surfaceduo2", "flip7fe"),
 * or when every query word is the PREFIX of some word of the device ("pixel fold", "samsung flip").
 */
export function matchesQuery(d: DeviceProfile, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  const { joined, words } = searchText(d);
  if (joined.includes(q)) return true;
  const qWords = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return qWords.length > 1 && qWords.every((qw) => words.some((w) => w.startsWith(qw)));
}

export function matchesFilter(
  d: DeviceProfile,
  filter: CategoryFilter,
  favorites: readonly string[],
): boolean {
  if (filter === 'all') return true;
  if (filter === 'favorites') return favorites.includes(d.id);
  if (filter === 'custom') return !!d.custom;
  if (filter === 'released') return !d.custom && d.availability !== 'conceptual';
  if (filter === 'conceptual') return d.availability === 'conceptual';
  return d.category === filter && !d.custom;
}

/** Newest first: release date, then model name (natural, descending) as a stable tiebreak. */
export function newestFirst(a: DeviceProfile, b: DeviceProfile): number {
  const ka = a.releasedOn ?? `${a.releaseYear ?? 0}-00`;
  const kb = b.releasedOn ?? `${b.releaseYear ?? 0}-00`;
  if (ka !== kb) return ka < kb ? 1 : -1;
  return b.model.localeCompare(a.model, undefined, { numeric: true });
}

export interface DeviceGroup {
  manufacturer: string;
  families: { family: string; devices: DeviceProfile[] }[];
}

/**
 * Group manufacturer -> family; families ordered by their newest device, devices newest-first within a family.
 * Custom devices form their own group at the end.
 */
export function groupDevices(devices: DeviceProfile[]): DeviceGroup[] {
  const byMan = new Map<string, Map<string, DeviceProfile[]>>();
  for (const d of devices) {
    const man = d.custom ? 'Custom' : d.manufacturer;
    const fam = d.custom ? 'Custom devices' : d.family;
    if (!byMan.has(man)) byMan.set(man, new Map());
    const fams = byMan.get(man)!;
    fams.set(fam, [...(fams.get(fam) ?? []), d]);
  }
  const newest = (list: DeviceProfile[]) => [...list].sort(newestFirst)[0]!;
  const groups: DeviceGroup[] = [...byMan.entries()].map(([manufacturer, fams]) => ({
    manufacturer,
    families: [...fams.entries()]
      .map(([family, list]) => ({ family, devices: [...list].sort(newestFirst) }))
      .sort((x, y) => newestFirst(newest(x.devices), newest(y.devices))),
  }));
  const rank = (g: DeviceGroup) => (g.manufacturer === 'Custom' ? 1 : 0);
  return groups.sort((a, b) => rank(a) - rank(b) || a.manufacturer.localeCompare(b.manufacturer));
}

export const countDevices = (groups: DeviceGroup[]): number =>
  groups.reduce((n, g) => n + g.families.reduce((m, f) => m + f.devices.length, 0), 0);

/** The quick breakpoint tags in the panel. */
export type Breakpoint = 'mobile' | 'fold' | 'tablet' | 'desktop';

export const BREAKPOINTS: { id: Breakpoint; label: string }[] = [
  { id: 'mobile', label: 'Mobile' },
  { id: 'fold', label: 'Fold' },
  { id: 'tablet', label: 'Tab' },
  { id: 'desktop', label: 'Desktop' },
];

/** A few popular devices per tag, first = default. */
export const POPULAR: Record<Breakpoint, string[]> = {
  mobile: ['apple-iphone-17', 'apple-iphone-17-pro-max', 'samsung-galaxy-s24', 'google-pixel-10'],
  fold: [
    'samsung-galaxy-z-fold7',
    'samsung-galaxy-z-fold8',
    'samsung-galaxy-z-flip7',
    'google-pixel-9-pro-fold',
    'apple-iphone-duo',
  ],
  tablet: ['apple-ipad-gen-11', 'apple-ipad-pro-11', 'samsung-galaxy-tab-s9'],
  desktop: ['desktop-1280x720', 'desktop-1366x768', 'desktop-1440x900', 'desktop-1920x1080'],
};

export function breakpointOf(d: DeviceProfile): Breakpoint {
  if (d.category === 'phone') return 'mobile';
  if (d.category === 'tablet') return 'tablet';
  if (d.category === 'desktop') return 'desktop';
  return 'fold';
}
