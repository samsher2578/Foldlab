import { describe, expect, it } from 'vitest';
import { BUILT_IN_DEVICES, getBuiltInDevice } from '@/devices/profiles';
import {
  countDevices,
  groupDevices,
  matchesFilter,
  matchesQuery,
  newestFirst,
  normalize,
} from '@/devices/search';
import { validateDeviceProfile } from '@/devices/validate';
import {
  availableArea,
  calibrate,
  isGeometry,
  sameArea,
  windowTargetFor,
  type PanelGeometry,
} from '@/emulation/geometry';
import { defaultConfig, resolveEmulation, supportedFoldStates } from '@/emulation/resolve';

const search = (q: string, f: Parameters<typeof matchesFilter>[1] = 'all') =>
  BUILT_IN_DEVICES.filter((d) => matchesFilter(d, f, []) && matchesQuery(d, q)).map((d) => d.model);

describe('browser-area geometry (measured from the side panel, never the emulated page)', () => {
  const g: PanelGeometry = { panelWidth: 360, panelHeight: 645, windowWidth: 1700, windowHeight: 780 };
  it('calibrates the panel offsets once from the un-emulated host viewport and tracks resizes', () => {
    const cal = calibrate({ width: 1280, height: 720 }, g)!;
    expect(cal).toEqual({ w: 60, h: 75 });
    expect(availableArea(g, cal)).toEqual({ width: 1280, height: 720 });
    // user widens the side panel by 100px: area shrinks by 100
    expect(availableArea({ ...g, panelWidth: 460 }, cal).width).toBe(1180);
    // user resizes the window (+200 wide, +100 tall): area grows accordingly
    expect(availableArea({ ...g, windowWidth: 1900, panelHeight: 745 }, cal)).toEqual({
      width: 1480,
      height: 820,
    });
  });
  it('rejects implausible calibrations (not a docked side panel) and invalid geometry', () => {
    expect(calibrate({ width: 1280, height: 720 }, { ...g, panelWidth: 1280, windowWidth: 1300 })).toBeNull();
    expect(calibrate({ width: 0, height: 0 }, g)).toBeNull();
    expect(isGeometry(g)).toBe(true);
    for (const bad of [
      null,
      {},
      { ...g, panelWidth: -1 },
      { ...g, windowHeight: Number.NaN },
      { ...g, panelWidth: '3' },
    ]) {
      expect(isGeometry(bad)).toBe(false);
    }
  });
  it('ignores sub-2px jitter', () => {
    expect(sameArea({ width: 100, height: 100 }, { width: 101, height: 100 })).toBe(true);
    expect(sameArea({ width: 100, height: 100 }, { width: 103, height: 100 })).toBe(false);
  });
  it('windowTargetFor sizes the window so the page fills the area exactly, and honours screen limits', () => {
    const area = { width: 1280, height: 720 };
    const win = { width: 1700, height: 780 };
    const t = windowTargetFor({ width: 690, height: 829 }, 1, area, win, { width: 2560, height: 1400 });
    expect(t).toEqual({ width: 1700 + (690 - 1280), height: 780 + (829 - 720), clamped: false, scale: 1 });
    // Screen too short for 100%: the window is sized for the scale that will REALLY apply (no blank strip).
    const c = windowTargetFor({ width: 411, height: 1006 }, 1, area, win, { width: 1440, height: 780 });
    expect(c.clamped).toBe(true);
    expect(c.scale).toBeCloseTo(720 / 1006, 3); // chromeH = 60 -> area height 720
    expect(c.height).toBe(780);
    expect(c.width).toBe(Math.ceil(411 * c.scale) + (1700 - 1280));
    // fits 1:1 with zoom 0.5 as requested
    expect(
      windowTargetFor({ width: 800, height: 1000 }, 0.5, area, win, { width: 2560, height: 1400 }),
    ).toMatchObject({ clamped: false, scale: 0.5, width: 400 + 420, height: 500 + 60 });
  });
});

describe('device library: discoverability and search', () => {
  it('every registered device appears in the unfiltered result (no truncation) and ids are unique', () => {
    expect(search('').length).toBe(BUILT_IN_DEVICES.length);
    expect(new Set(BUILT_IN_DEVICES.map((d) => d.id)).size).toBe(BUILT_IN_DEVICES.length);
    const groups = groupDevices(BUILT_IN_DEVICES);
    expect(countDevices(groups)).toBe(BUILT_IN_DEVICES.length);
    expect(BUILT_IN_DEVICES.length).toBeGreaterThanOrEqual(70);
  });
  it('every device is reachable by searching its own model name', () => {
    for (const d of BUILT_IN_DEVICES) {
      expect(search(d.model), d.model).toContain(d.model);
      expect(search(`${d.manufacturer} ${d.model}`), d.model).toContain(d.model);
    }
  });
  it('Surface Duo and Surface Duo 2 are discoverable with common aliases', () => {
    expect(search('duo')).toEqual(expect.arrayContaining(['Surface Duo', 'Surface Duo 2']));
    expect(search('Surface Duo 2')).toContain('Surface Duo 2');
    expect(search('surface duo2')).toContain('Surface Duo 2');
    expect(search('microsoft')).toEqual(expect.arrayContaining(['Surface Duo', 'Surface Duo 2']));
  });
  it('search aliases and spacing variants work', () => {
    expect(search('Fold7')).toContain('Galaxy Z Fold7');
    expect(search('Z Fold 7')).toContain('Galaxy Z Fold7');
    expect(search('z-fold7')).toContain('Galaxy Z Fold7');
    expect(search('Flip7')).toEqual(expect.arrayContaining(['Galaxy Z Flip7', 'Galaxy Z Flip7 FE']));
    expect(search('Flip 7 FE')).toContain('Galaxy Z Flip7 FE');
    expect(search('pixel pro fold')).toEqual(
      expect.arrayContaining(['Pixel 9 Pro Fold', 'Pixel 10 Pro Fold']),
    );
    expect(search('razr plus 2024')).toContain('Razr+ (2024) / Razr 50 Ultra');
    expect(search('trifold')).toEqual(expect.arrayContaining(['Galaxy Z TriFold']));
    expect(search('no such phone zzz')).toEqual([]);
    expect(normalize('Z Fold-7')).toBe('zfold7');
  });
  it('the iPhone Duo is discoverable by name and common aliases', () => {
    for (const q of ['iphone duo', 'iPhone', 'iphone fold', 'Apple', 'ios', 'duo']) {
      expect(search(q), q).toContain('iPhone Duo');
    }
  });
  it('latest officially released Samsung Flip/Fold models are included', () => {
    const flips = BUILT_IN_DEVICES.filter((d) => d.family === 'Samsung Galaxy Z Flip').map((d) => d.model);
    expect(flips).toEqual(
      expect.arrayContaining([
        'Galaxy Z Flip',
        'Galaxy Z Flip 5G',
        'Galaxy Z Flip3',
        'Galaxy Z Flip4',
        'Galaxy Z Flip5',
        'Galaxy Z Flip6',
        'Galaxy Z Flip7',
        'Galaxy Z Flip7 FE',
        'Galaxy Z Flip8',
      ]),
    );
    const folds = BUILT_IN_DEVICES.filter((d) => d.family === 'Samsung Galaxy Z Fold').map((d) => d.model);
    expect(folds).toEqual(
      expect.arrayContaining([
        'Galaxy Fold',
        'Galaxy Z Fold2',
        'Galaxy Z Fold3',
        'Galaxy Z Fold4',
        'Galaxy Z Fold5',
        'Galaxy Z Fold6',
        'Galaxy Z Fold Special Edition',
        'Galaxy Z Fold7',
        'Galaxy Z Fold8',
        'Galaxy Z Fold8 Ultra',
      ]),
    );
  });
  it('category filters partition the library (tri-fold, dual-screen, flip, book)', () => {
    const count = (f: Parameters<typeof matchesFilter>[1]) =>
      BUILT_IN_DEVICES.filter((d) => matchesFilter(d, f, [])).length;
    const all = ['book-foldable', 'flip-foldable', 'dual-screen', 'tri-fold', 'phone', 'tablet'] as const;
    expect(all.reduce((n, f) => n + count(f), 0)).toBe(BUILT_IN_DEVICES.length);
    expect(search('', 'tri-fold')).toEqual(
      expect.arrayContaining(['Galaxy Z TriFold', 'Mate XT Ultimate Design']),
    );
    expect(search('', 'dual-screen')).toEqual(['Surface Duo', 'Surface Duo 2', 'Concept dual-screen']);
    expect(matchesFilter(BUILT_IN_DEVICES[0]!, 'favorites', [BUILT_IN_DEVICES[0]!.id])).toBe(true);
    expect(matchesFilter(BUILT_IN_DEVICES[0]!, 'favorites', [])).toBe(false);
  });
  it('groups by manufacturer and orders devices newest-first within each family', () => {
    const groups = groupDevices(BUILT_IN_DEVICES);
    const samsung = groups.find((g) => g.manufacturer === 'Samsung')!;
    const fold = samsung.families.find((f) => f.family === 'Samsung Galaxy Z Fold')!;
    const newest = [...BUILT_IN_DEVICES]
      .filter((d) => d.family === 'Samsung Galaxy Z Fold')
      .map((d) => d.releasedOn ?? `${d.releaseYear}`)
      .sort()
      .pop();
    expect(fold.devices[0]!.releasedOn).toBe(newest); // newest first
    const years = fold.devices.map((d) => d.releasedOn ?? `${d.releaseYear}`);
    expect([...years].sort().reverse()).toEqual(years);
    expect(
      newestFirst(getBuiltInDevice('samsung-galaxy-z-flip8')!, getBuiltInDevice('samsung-galaxy-z-flip7')!),
    ).toBeLessThan(0);
    // Custom devices are grouped last
    const custom = {
      ...structuredClone(getBuiltInDevice('samsung-galaxy-z-fold4')!),
      id: 'custom-x',
      custom: true,
      manufacturer: 'Custom',
      family: 'Custom' as const,
      model: 'X',
    };
    const g = groupDevices([...BUILT_IN_DEVICES, custom]);
    expect(g.at(-1)!.manufacturer).toBe('Custom');
  });
});

describe('device library: functional invariants', () => {
  it('every profile validates, has a valid DPR/viewport, and resolves in every fold state and orientation', () => {
    for (const d of BUILT_IN_DEVICES) {
      expect(validateDeviceProfile(d), d.id).toEqual([]);
      for (const fold of d.postures) {
        for (const orientation of ['portrait', 'landscape'] as const) {
          const r = resolveEmulation(d, { ...defaultConfig(d), fold, orientation });
          expect(r.width, `${d.id} ${fold} ${orientation}`).toBeGreaterThanOrEqual(100);
          expect(r.height).toBeGreaterThanOrEqual(100);
          expect(r.dpr).toBeGreaterThan(0.5);
          expect(r.orientation).toBe(orientation);
          expect(r.fold).toBe(fold);
        }
      }
    }
  });
  it('hinge geometry follows rotation for every device (axis flips, gap preserved)', () => {
    for (const d of BUILT_IN_DEVICES.filter(
      (x) => x.postures.includes('half-folded') || x.displayKind === 'dual-screen',
    )) {
      const fold = d.displayKind === 'dual-screen' ? 'unfolded' : 'half-folded';
      const base = resolveEmulation(d, { ...defaultConfig(d), fold });
      const rot = resolveEmulation(d, {
        ...defaultConfig(d),
        fold,
        orientation: base.orientation === 'portrait' ? 'landscape' : 'portrait',
      });
      expect(base.displayFeature, d.id).not.toBeNull();
      expect(rot.displayFeature!.orientation, d.id).not.toBe(base.displayFeature!.orientation);
      expect(rot.displayFeature!.maskLength).toBe(d.hinge.gapCss);
      expect([rot.width, rot.height]).toEqual([base.height, base.width]);
    }
  });
  it('unsupported postures fall back to unfolded with an explanation', () => {
    const noFolded = BUILT_IN_DEVICES.filter((d) => !d.postures.includes('folded'));
    expect(noFolded.length).toBeGreaterThan(0); // devices whose cover resolution is unknown
    for (const d of noFolded) {
      const r = resolveEmulation(d, { ...defaultConfig(d), fold: 'folded' });
      expect(r.fold, d.id).toBe('unfolded');
      expect(r.notes.join(' ')).toMatch(/does not support/);
    }
    expect(supportedFoldStates(getBuiltInDevice('microsoft-surface-duo')!)).toEqual(['unfolded', 'folded']);
  });
  it('tri-fold devices are labelled partial emulation, have two hinges, and offer no half-folded state', () => {
    const tri = BUILT_IN_DEVICES.filter((d) => d.category === 'tri-fold');
    expect(tri.length).toBeGreaterThanOrEqual(3);
    for (const d of tri) {
      expect(d.emulation, d.id).toBe('partial');
      expect(d.emulationNote, d.id).toMatch(/one display feature/);
      expect(d.hingeCount).toBe(2);
      expect(d.postures).not.toContain('half-folded');
    }
  });
  it('dual-screen spanned CSS size includes the hinge gap; flexible displays never get a gap', () => {
    for (const d of BUILT_IN_DEVICES) {
      if (d.displayKind === 'dual-screen') expect(d.hinge.gapCss).toBeGreaterThan(0);
      else expect(d.hinge.gapCss).toBe(0);
    }
    const r = resolveEmulation(
      getBuiltInDevice('microsoft-surface-duo-2')!,
      defaultConfig(getBuiltInDevice('microsoft-surface-duo-2')!),
    );
    expect(r.displayFeature!.maskLength).toBe(34);
  });
  it('corrected Huawei Mate X2 cover and the new Xiaomi MIX Flip panels are in place', () => {
    expect(getBuiltInDevice('huawei-mate-x2')!.cover.resolution).toEqual({ width: 1160, height: 2700 });
    expect(getBuiltInDevice('xiaomi-mix-flip')!.main.resolution).toEqual({ width: 1224, height: 2912 });
  });
});
