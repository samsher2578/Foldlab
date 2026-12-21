import { matchesFilter, matchesQuery } from '@/devices/search';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_DEVICES, DEFAULT_DEVICE_ID, getBuiltInDevice } from '@/devices/profiles';
import { buildCustomProfile, validateDeviceProfile } from '@/devices/validate';
import { breakpointOf, BREAKPOINTS, POPULAR } from '@/devices/search';
import { buildMobileUserAgent } from '@/emulation/commands';

describe('built-in device library', () => {
  it('every profile passes validation', () => {
    for (const d of BUILT_IN_DEVICES) expect(validateDeviceProfile(d), d.id).toEqual([]);
  });
  it('ids are unique and the default exists', () => {
    const ids = BUILT_IN_DEVICES.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getBuiltInDevice(DEFAULT_DEVICE_ID)).toBeDefined();
  });
  it('covers every requested device family', () => {
    const fams = new Set(BUILT_IN_DEVICES.map((d) => d.family));
    for (const f of [
      'Samsung Galaxy Z Fold',
      'Samsung Galaxy Z Flip',
      'Samsung Galaxy Z TriFold',
      'Google Pixel Fold',
      'OnePlus Open',
      'OPPO Find N',
      'OPPO Find N Flip',
      'Motorola Razr',
      'Microsoft Surface Duo',
      'Huawei Mate X',
      'Huawei Mate XT',
      'Huawei Pocket',
      'Honor Magic V',
      'Honor Magic V Flip',
      'Xiaomi MIX Fold',
      'Xiaomi MIX Flip',
    ]) {
      expect(fams.has(f as never), f).toBe(true);
    }
    expect(
      BUILT_IN_DEVICES.filter((d) => d.family === 'Samsung Galaxy Z Fold').length,
    ).toBeGreaterThanOrEqual(8); // multiple generations
  });
  it('keeps physical resolution and CSS viewport distinct and consistent (css x dpr ~ physical)', () => {
    for (const d of BUILT_IN_DEVICES) {
      for (const k of ['cover', 'main'] as const) {
        const s = d[k];
        if (d.cssSource) continue; // CSS stated by a source (DevTools preset): may legitimately differ from physical / dpr
        const gap = k === 'main' && d.displayKind === 'dual-screen' ? d.hinge.gapCss : 0;
        expect(
          Math.abs((s.css.width - gap) * s.dpr - s.resolution.width) / s.resolution.width,
          `${d.id}.${k}`,
        ).toBeLessThan(0.03);
        expect(s.css.width).not.toBe(s.resolution.width === s.css.width && s.dpr !== 1 ? s.css.width : -1);
      }
    }
  });
  it('distinguishes dual-screen devices with a hinge gap from continuous displays', () => {
    for (const d of BUILT_IN_DEVICES) {
      if (d.displayKind === 'dual-screen') expect(d.hinge.gapCss, d.id).toBeGreaterThan(0);
      else expect(d.hinge.gapCss, d.id).toBe(0);
    }
    expect(getBuiltInDevice('microsoft-surface-duo')?.displayKind).toBe('dual-screen');
    expect(getBuiltInDevice('samsung-galaxy-z-flip5')?.hinge.axis).toBe('horizontal');
    expect(getBuiltInDevice('samsung-galaxy-z-fold5')?.hinge.axis).toBe('vertical');
  });
  it('verification statuses require matching, dated https sources; nothing is verified without them', () => {
    for (const d of BUILT_IN_DEVICES) {
      expect(d.source.url, d.id).toMatch(/^https:\/\//);
      const needPhys = d.verification === 'verified' || d.verification === 'physical-verified';
      const needCss = d.verification === 'verified' || d.verification === 'css-verified';
      if (needPhys) {
        expect(d.physicalSource?.url, d.id).toMatch(/^https:\/\//);
        expect(d.physicalSource?.checkedOn, d.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
      if (needCss) expect(d.cssSource?.url, d.id).toMatch(/^https:\/\//);
      // A documented physical resolution never upgrades the CSS viewport to "verified" on its own.
      if (d.verification === 'physical-verified') expect(d.cssSource, d.id).toBeUndefined();
    }
    const bad = { ...structuredClone(BUILT_IN_DEVICES[0]!), verification: 'verified' as const };
    delete (bad as { physicalSource?: unknown }).physicalSource;
    delete (bad as { cssSource?: unknown }).cssSource;
    const f = validateDeviceProfile(bad).map((i) => i.field);
    expect(f).toContain('physicalSource');
    expect(f).toContain('cssSource');
  });
  it('Chrome DevTools preset CSS viewports are used where they exist (Fold5, Fold6, Pixel 9 Pro Fold, Duo)', () => {
    expect(getBuiltInDevice('samsung-galaxy-z-fold5')?.main.css).toEqual({ width: 690, height: 829 });
    expect(getBuiltInDevice('samsung-galaxy-z-fold6')?.main.css).toEqual({ width: 744, height: 860 });
    expect(getBuiltInDevice('google-pixel-9-pro-fold')?.cover.css).toEqual({ width: 412, height: 922 });
    expect(getBuiltInDevice('microsoft-surface-duo')?.cover.css).toEqual({ width: 540, height: 720 });
    expect(getBuiltInDevice('microsoft-surface-duo')?.verification).toBe('verified');
  });
  it('Surface Duo spanned size matches the documented 1114x720 with a 34px hinge', () => {
    const duo = getBuiltInDevice('microsoft-surface-duo')!;
    expect(duo.main.css).toEqual({ width: 1114, height: 720 });
    expect(duo.hinge.gapCss).toBe(34);
  });
});

describe('device validation', () => {
  const base = getBuiltInDevice('samsung-galaxy-z-fold4')!; // physical/dpr-derived CSS (no CSS source)
  it('rejects mixing physical and CSS values', () => {
    const bad = structuredClone(base);
    bad.main.css = { width: bad.main.resolution.width, height: bad.main.resolution.height }; // physical used as CSS
    expect(validateDeviceProfile(bad).some((i) => i.field === 'main.css')).toBe(true);
  });
  it('rejects bad hinge/gap combinations and out-of-range values', () => {
    const a = structuredClone(base);
    a.hinge.gapCss = 20; // continuous must have 0
    expect(validateDeviceProfile(a).some((i) => i.field === 'hinge.gapCss')).toBe(true);
    const b = structuredClone(getBuiltInDevice('microsoft-surface-duo')!);
    b.hinge.gapCss = 0;
    expect(validateDeviceProfile(b).some((i) => i.field === 'hinge.gapCss')).toBe(true);
    const c = structuredClone(base);
    c.main.dpr = 99;
    expect(validateDeviceProfile(c).some((i) => i.field === 'main.dpr')).toBe(true);
    const d = structuredClone(base);
    d.hinge.position = 1.2;
    expect(validateDeviceProfile(d).some((i) => i.field === 'hinge.position')).toBe(true);
  });
  it('builds valid custom devices (always unverified) and rejects invalid input', () => {
    const ok = buildCustomProfile(
      {
        name: 'Lab',
        kind: 'dual-screen',
        mainWidth: 1000,
        mainHeight: 700,
        coverWidth: 480,
        coverHeight: 700,
        dpr: 2,
        hingeGap: 30,
      },
      'custom-lab-1',
    );
    expect(ok.issues).toEqual([]);
    expect(ok.profile).toMatchObject({
      custom: true,
      verification: 'unverified',
      displayKind: 'dual-screen',
    });
    expect(ok.profile?.main.resolution).toEqual({ width: 2000, height: 1400 });
    const bad = buildCustomProfile(
      {
        name: 'x',
        kind: 'book-foldable',
        mainWidth: 10,
        mainHeight: 700,
        coverWidth: 480,
        coverHeight: 700,
        dpr: 2,
        hingeGap: 0,
      },
      'custom-x',
    );
    expect(bad.profile).toBeUndefined();
    expect(bad.issues.length).toBeGreaterThan(0);
  });
});

describe('availability and release evidence', () => {
  it('real products are released; concept profiles are clearly conceptual and not tied to a manufacturer', () => {
    const concepts = BUILT_IN_DEVICES.filter((d) => d.availability === 'conceptual');
    expect(concepts.length).toBeGreaterThanOrEqual(3);
    for (const c of concepts) {
      expect(c.manufacturer).toBe('Generic');
      expect(c.verification).toBe('estimated');
      expect(c.notes).toMatch(/Not a real product/);
    }
    for (const d of BUILT_IN_DEVICES.filter((x) => x.availability !== 'conceptual'))
      expect(d.availability).toBe('released');
  });
  it('unconfirmed releases are labelled as third-party reports, never as manufacturer-confirmed', () => {
    for (const id of ['google-pixel-11-pro-fold', 'huawei-mate-xt2', 'honor-magic-v6', 'xiaomi-mix-flip-2'])
      expect(getBuiltInDevice(id)?.releaseEvidence, id).toBe('third-party');
    expect(getBuiltInDevice('apple-iphone-duo')?.releaseEvidence).toBe('manufacturer');
  });
  it('filters separate released and conceptual devices from custom ones', () => {
    const rel = BUILT_IN_DEVICES.filter((d) => matchesFilter(d, 'released', []));
    const con = BUILT_IN_DEVICES.filter((d) => matchesFilter(d, 'conceptual', []));
    expect(rel.length + con.length).toBe(BUILT_IN_DEVICES.length);
    expect(con.every((d) => d.availability === 'conceptual')).toBe(true);
  });
});

describe('vivo, Tecno, Infinix, nubia, Xiaomi 18 Fold, Honor Vs2/Vs3 and nubia Flip profiles', () => {
  const IDS = [
    'vivo-x-fold6',
    'vivo-x-fold5',
    'vivo-x-fold3-pro',
    'vivo-x-fold3',
    'vivo-x-fold2',
    'vivo-x-fold',
    'vivo-x-flip',
    'tecno-phantom-v-fold2',
    'tecno-phantom-v-fold',
    'tecno-phantom-v-flip2',
    'tecno-phantom-v-flip',
    'infinix-zero-flip',
    'nubia-flip3',
    'nubia-fold',
    'xiaomi-18-fold',
    'honor-magic-vs3',
    'honor-magic-vs2',
    'nubia-flip',
    'nubia-flip-2',
  ];
  it('exist, are honestly labelled estimated and third-party, and carry a note', () => {
    for (const id of IDS) {
      const d = getBuiltInDevice(id)!;
      expect(d, id).toBeDefined();
      expect(d.verification, id).toBe('estimated');
      expect(d.releaseEvidence, id).toBe('third-party');
      expect(d.notes, id).toMatch(/estimated/i);
      expect(d.source.url, id).toMatch(/^https:\/\//);
    }
  });
  it('flips fold on a horizontal hinge and books on a vertical one', () => {
    expect(getBuiltInDevice('vivo-x-flip')!.hinge.axis).toBe('horizontal');
    expect(getBuiltInDevice('vivo-x-fold5')!.hinge.axis).toBe('vertical');
  });
  it('are findable by brand, model and alias', () => {
    const hit = (q: string) => BUILT_IN_DEVICES.filter((d) => matchesQuery(d, q)).map((d) => d.id);
    expect(hit('vivo')).toContain('vivo-x-fold5');
    expect(hit('phantom v flip')).toContain('tecno-phantom-v-flip2');
    expect(hit('nubia')).toEqual(expect.arrayContaining(['nubia-flip3', 'nubia-fold']));
    expect(hit('infinix')).toContain('infinix-zero-flip');
  });
});

describe('added tablet profiles (0.8.0 to 0.10.0)', () => {
  const IDS = [
    'apple-ipad-pro-13-m5',
    'apple-ipad-air-13-m4',
    'apple-ipad-air-11-m4',
    'apple-ipad-mini-a17-pro',
    'samsung-galaxy-tab-s11-ultra',
    'samsung-galaxy-tab-s11',
    'samsung-galaxy-tab-s10-fe',
    'oneplus-pad-go-2',
    'apple-ipad-pro-11-m5',
    'google-pixel-tablet',
    'xiaomi-pad-7-pro',
    'oneplus-pad-3',
    'lenovo-idea-tab-pro',
    'samsung-galaxy-tab-s10-fe-plus',
    'samsung-galaxy-tab-a11-plus',
    'samsung-galaxy-tab-s10-ultra',
    'samsung-galaxy-tab-s10-plus',
    'samsung-galaxy-tab-s9-ultra',
    'samsung-galaxy-tab-a9-plus',
    'xiaomi-pad-7',
    'redmi-pad-2-pro',
    'honor-magicpad-2',
    'huawei-matepad-pro-13-2',
    'huawei-matepad-11-5',
    'lenovo-tab-p12',
  ];
  it('are single-screen tablets, estimated, third-party, portrait and under the Tab tag', () => {
    for (const id of IDS) {
      const d = getBuiltInDevice(id)!;
      expect(d, id).toBeDefined();
      expect(d.category, id).toBe('tablet');
      expect(d.postures, id).toEqual(['unfolded']);
      expect(d.verification, id).toBe('estimated');
      expect(d.releaseEvidence, id).toBe('third-party');
      expect(d.main.css.height, id).toBeGreaterThan(d.main.css.width);
      expect(breakpointOf(d), id).toBe('tablet');
    }
  });
  it('keep the physical resolution and derive the CSS size from the density', () => {
    const air = getBuiltInDevice('apple-ipad-air-11-m4')!;
    expect(air.main.resolution).toEqual({ width: 1640, height: 2360 });
    expect(air.main.css).toEqual({ width: 820, height: 1180 });
    expect(getBuiltInDevice('apple-ipad-mini-a17-pro')!.main.css).toEqual({ width: 744, height: 1133 });
  });
  it('apple tablets get iPad user agents and Android tablets omit the Mobile token', () => {
    const base = 'Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36';
    expect(buildMobileUserAgent(getBuiltInDevice('apple-ipad-pro-13-m5')!, base).userAgent).toContain('iPad');
    expect(buildMobileUserAgent(getBuiltInDevice('samsung-galaxy-tab-s11')!, base).userAgent).not.toContain(
      'Mobile',
    );
  });
});

describe('phone profiles added in 0.11.0 to 0.15.1', () => {
  const IDS = [
    'apple-iphone-se-3',
    'infinix-note-50-pro-4g',
    'tecno-camon-40',
    'apple-iphone-16',
    'apple-iphone-16-plus',
    'apple-iphone-14',
    'google-pixel-9',
    'google-pixel-9-pro-xl',
    'google-pixel-8a',
    'samsung-galaxy-a17-5g',
    'poco-x7-pro',
    'redmi-note-14-pro-5g',
    'realme-14-pro-plus',
    'nothing-phone-2',
    'apple-iphone-16-pro',
    'apple-iphone-16-pro-max',
    'apple-iphone-15-pro',
    'samsung-galaxy-s25',
    'samsung-galaxy-s25-plus',
    'samsung-galaxy-s25-ultra',
    'samsung-galaxy-s25-fe',
    'samsung-galaxy-a16',
    'google-pixel-9-pro',
    'oneplus-13',
    'oneplus-13r',
    'oneplus-nord-5',
    'xiaomi-15',
    'xiaomi-15-ultra',
    'xiaomi-17-pro',
    'redmi-note-15',
    'motorola-moto-g56',
    'oppo-find-x9-pro',
    'oppo-reno14-pro',
    'redmi-note-14-pro-plus',
    'nothing-phone-3a-pro',
    'vivo-v60',
    'realme-15-pro',
    'motorola-edge-60-pro',
    'fairphone-6',
    'samsung-galaxy-a56',
    'google-pixel-10a',
    'apple-iphone-16e',
    'nothing-phone-3',
    'motorola-edge-70',
    'motorola-edge-70-pro',
    'vivo-x300-pro',
    'realme-gt-7-pro',
    'poco-f7-pro',
    'honor-magic7-pro',
    'honor-400-pro',
    'huawei-pura-80-pro',
    'huawei-pura-80',
    'huawei-mate-80',
    'sony-xperia-1-vii',
    'asus-rog-phone-9-pro',
    'apple-iphone-17-pro',
    'apple-iphone-air',
    'apple-iphone-17e',
    'samsung-galaxy-s26',
    'samsung-galaxy-s26-plus',
    'samsung-galaxy-s26-ultra',
    'samsung-galaxy-s26-fe',
    'samsung-galaxy-a36',
    'google-pixel-10-pro',
    'google-pixel-10-pro-xl',
    'oneplus-15',
    'xiaomi-17',
  ];
  it('are single-screen phones, estimated, third-party, portrait and under the Mobile tag', () => {
    for (const id of IDS) {
      const d = getBuiltInDevice(id)!;
      expect(d, id).toBeDefined();
      expect(d.category, id).toBe('phone');
      expect(d.postures, id).toEqual(['unfolded']);
      expect(d.verification, id).toBe('estimated');
      expect(d.releaseEvidence, id).toBe('third-party');
      expect(d.main.css.height, id).toBeGreaterThan(d.main.css.width);
      expect(breakpointOf(d), id).toBe('mobile');
    }
  });
  it('keep the physical resolution and derive the CSS size from the density', () => {
    expect(getBuiltInDevice('apple-iphone-17-pro')!.main.css).toEqual({ width: 402, height: 874 });
    expect(getBuiltInDevice('apple-iphone-air')!.main.css).toEqual({ width: 420, height: 912 });
    expect(getBuiltInDevice('apple-iphone-17e')!.main.css).toEqual({ width: 390, height: 844 });
    expect(getBuiltInDevice('apple-iphone-16e')!.main.css).toEqual({ width: 390, height: 844 });
    expect(getBuiltInDevice('apple-iphone-16-pro')!.main.css).toEqual({ width: 402, height: 874 });
    expect(getBuiltInDevice('apple-iphone-16')!.main.css).toEqual({ width: 393, height: 852 });
    expect(getBuiltInDevice('apple-iphone-16-plus')!.main.css).toEqual({ width: 430, height: 932 });
    expect(getBuiltInDevice('apple-iphone-14')!.main.css).toEqual({ width: 390, height: 844 });
    expect(getBuiltInDevice('apple-iphone-se-3')!.main.css).toEqual({ width: 375, height: 667 });
    expect(getBuiltInDevice('apple-iphone-15-pro')!.main.css).toEqual({ width: 393, height: 852 });
    expect(getBuiltInDevice('samsung-galaxy-s26-ultra')!.main.resolution).toEqual({
      width: 1440,
      height: 3120,
    });
  });
  it('iPhones get iOS user agents and Android phones keep the Mobile token', () => {
    const base = 'Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36';
    expect(buildMobileUserAgent(getBuiltInDevice('apple-iphone-17-pro')!, base).userAgent).toContain(
      'iPhone',
    );
    expect(buildMobileUserAgent(getBuiltInDevice('oneplus-15')!, base).userAgent).toContain('Mobile Safari');
  });
});

describe('foldables added in 0.13.2', () => {
  it('Pura X Max, Galaxy W25, vivo X Fold+ and FlexPai 2 are estimated, third-party and foldable', () => {
    for (const id of ['huawei-pura-x-max', 'samsung-galaxy-w25', 'vivo-x-fold-plus', 'royole-flexpai-2']) {
      const d = getBuiltInDevice(id)!;
      expect(d, id).toBeDefined();
      expect(d.verification, id).toBe('estimated');
      expect(d.releaseEvidence, id).toBe('third-party');
      expect(d.postures.length, id).toBeGreaterThan(1);
      expect(breakpointOf(d), id).toBe('fold');
    }
    expect(getBuiltInDevice('huawei-pura-x-max')!.hinge.axis).toBe('horizontal');
    expect(getBuiltInDevice('royole-flexpai-2')!.emulation).toBe('partial');
    expect(getBuiltInDevice('samsung-galaxy-w25')!.notes).toMatch(/ASSUMED/);
  });
});

describe('Galaxy W27 and W25 Flip', () => {
  it('copy the screens of the models they are based on and are honestly labelled', () => {
    const pairs: [string, string][] = [
      ['samsung-galaxy-w27', 'samsung-galaxy-z-fold8-ultra'],
      ['samsung-galaxy-w25-flip', 'samsung-galaxy-z-flip6'],
    ];
    for (const [id, base] of pairs) {
      const w = getBuiltInDevice(id)!;
      const b = getBuiltInDevice(base)!;
      expect(w.verification, id).toBe('estimated');
      expect(w.releaseEvidence, id).toBe('third-party');
      expect(w.category, id).toBe(b.category);
      expect(w.main.resolution, id).toEqual(b.main.resolution);
      expect(w.cover.resolution, id).toEqual(b.cover.resolution);
    }
  });
});

describe('Galaxy W26', () => {
  it('is a book-style foldable with the same screens as the Fold7, honestly labelled', () => {
    const w = getBuiltInDevice('samsung-galaxy-w26')!;
    const f = getBuiltInDevice('samsung-galaxy-z-fold7')!;
    expect(w.category).toBe('book-foldable');
    expect(w.verification).toBe('estimated');
    expect(w.releaseEvidence).toBe('third-party');
    expect(w.postures).toEqual(['unfolded', 'half-folded', 'folded']);
    expect(w.main.resolution).toEqual(f.main.resolution);
    expect(w.cover.resolution).toEqual(f.cover.resolution);
    expect(w.notes).toMatch(/assumed/);
  });
});

describe('breakpoint tags', () => {
  it('there is no desktop tag, category or preset', () => {
    expect(BREAKPOINTS.map((b) => b.id)).toEqual(['mobile', 'fold', 'tablet']);
    expect(
      BUILT_IN_DEVICES.filter((d) => (d.category as string) === 'desktop' || d.id.startsWith('desktop-')),
    ).toEqual([]);
  });
  it('every tag offers popular devices that exist and belong to it', () => {
    for (const { id } of BREAKPOINTS) {
      expect(POPULAR[id].length).toBeGreaterThanOrEqual(3);
      for (const d of POPULAR[id]) expect(breakpointOf(getBuiltInDevice(d)!), d).toBe(id);
    }
  });
  it('tablets get tablet user agents', () => {
    const base = 'Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36';
    expect(buildMobileUserAgent(getBuiltInDevice('apple-ipad-pro-11')!, base).userAgent).toContain(
      '(iPad; CPU OS 12_2',
    );
    expect(buildMobileUserAgent(getBuiltInDevice('samsung-galaxy-tab-s9')!, base).userAgent).not.toContain(
      'Mobile',
    );
    expect(buildMobileUserAgent(getBuiltInDevice('samsung-galaxy-s24')!, base).userAgent).toContain(
      'Mobile Safari',
    );
  });
});
