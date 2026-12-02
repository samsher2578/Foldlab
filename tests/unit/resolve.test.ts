import { describe, expect, it } from 'vitest';
import { getBuiltInDevice } from '@/devices/profiles';
import { buildMetricsParams, buildMobileUserAgent } from '@/emulation/commands';
import {
  defaultConfig,
  computeScale,
  foldPatch,
  hingeFeature,
  hingeRect,
  resolveEmulation,
  rotateSize,
  rotationPatch,
  shapeOf,
  supportedFoldStates,
} from '@/emulation/resolve';
import type { SimulationConfig } from '@/emulation/types';

const fold5 = getBuiltInDevice('samsung-galaxy-z-fold5')!;
const flip5 = getBuiltInDevice('samsung-galaxy-z-flip5')!;
const duo = getBuiltInDevice('microsoft-surface-duo')!;
const cfg = (p: typeof fold5, o: Partial<SimulationConfig> = {}): SimulationConfig => ({
  ...defaultConfig(p),
  ...o,
});

describe('viewport calculation', () => {
  it('uses the main display CSS size when unfolded and the cover display when folded', () => {
    expect(resolveEmulation(fold5, cfg(fold5))).toMatchObject({
      width: 690,
      height: 829,
      display: 'main',
      fold: 'unfolded',
      dpr: 2.625,
    });
    expect(resolveEmulation(fold5, cfg(fold5, { fold: 'folded' }))).toMatchObject({
      width: 344,
      height: 882,
      display: 'cover',
      segments: 1,
      displayFeature: null,
    });
  });
  it('custom viewport and DPR override the profile and derive orientation from shape', () => {
    const r = resolveEmulation(
      fold5,
      cfg(fold5, { customViewport: { width: 900, height: 500 }, customDpr: 3 }),
    );
    expect(r).toMatchObject({ width: 900, height: 500, dpr: 3, orientation: 'landscape' });
  });
  it('mobile flag follows the UA mode', () => {
    expect(resolveEmulation(fold5, cfg(fold5, { userAgentMode: 'desktop' })).mobile).toBe(false);
    expect(resolveEmulation(fold5, cfg(fold5)).mobile).toBe(true);
  });
});

describe('orientation transformations', () => {
  it('landscape swaps width/height, sets landscape screen orientation, and flips the hinge axis', () => {
    const p = resolveEmulation(fold5, cfg(fold5, { fold: 'half-folded' }));
    const l = resolveEmulation(fold5, cfg(fold5, { fold: 'half-folded', orientation: 'landscape' }));
    expect([l.width, l.height]).toEqual([p.height, p.width]);
    expect(l.screenOrientation).toEqual({ type: 'landscapePrimary', angle: 90 });
    expect(p.screenOrientation).toEqual({ type: 'portraitPrimary', angle: 0 });
    expect(p.displayFeature?.orientation).toBe('vertical');
    expect(l.displayFeature?.orientation).toBe('horizontal');
  });
  it('flip devices fold along a horizontal axis in portrait and vertical in landscape', () => {
    expect(resolveEmulation(flip5, cfg(flip5, { fold: 'half-folded' })).displayFeature?.orientation).toBe(
      'horizontal',
    );
    expect(
      resolveEmulation(flip5, cfg(flip5, { fold: 'half-folded', orientation: 'landscape' })).displayFeature
        ?.orientation,
    ).toBe('vertical');
  });
  it('rotationPatch swaps a custom viewport or flips orientation', () => {
    const c = cfg(fold5);
    expect(rotationPatch(c, resolveEmulation(fold5, c))).toEqual({ orientation: 'landscape' });
    const cv = cfg(fold5, { customViewport: { width: 500, height: 900 } });
    expect(rotationPatch(cv, null)).toEqual({ customViewport: { width: 900, height: 500 } });
    expect(rotateSize({ width: 1, height: 2 })).toEqual({ width: 2, height: 1 });
    expect(shapeOf(10, 20)).toBe('portrait');
    expect(shapeOf(20, 10)).toBe('landscape');
  });
});

describe('hinge geometry and posture state', () => {
  it('Surface Duo spanned: 34px gap centred at 540..574 in the 1114px viewport', () => {
    const r = resolveEmulation(duo, cfg(duo));
    expect(r).toMatchObject({ width: 1114, height: 720, segments: 2, posture: 'continuous' });
    expect(r.displayFeature).toEqual({ orientation: 'vertical', offset: 540, maskLength: 34 });
    expect(hingeRect(r, r.displayFeature!)).toEqual({ x: 540, y: 0, width: 34, height: 720 });
  });
  it('continuous displays: flat has no feature; half-folded has a zero-width fold line and posture folded', () => {
    const flat = resolveEmulation(fold5, cfg(fold5));
    expect(flat).toMatchObject({ posture: 'continuous', displayFeature: null, segments: 1 });
    const half = resolveEmulation(fold5, cfg(fold5, { fold: 'half-folded' }));
    expect(half).toMatchObject({ posture: 'folded', segments: 2 });
    expect(half.displayFeature).toEqual({ orientation: 'vertical', offset: 345, maskLength: 0 });
  });
  it('closed/folded state is always a single continuous segment on the cover display', () => {
    for (const d of [fold5, flip5, duo]) {
      const r = resolveEmulation(d, cfg(d, { fold: 'folded' }));
      expect(r).toMatchObject({ posture: 'continuous', displayFeature: null, display: 'cover' });
    }
  });
  it('unsupported fold states fall back to unfolded with an explanation', () => {
    const r = resolveEmulation(duo, cfg(duo, { fold: 'half-folded' }));
    expect(r.fold).toBe('unfolded');
    expect(r.notes.join(' ')).toMatch(/does not support/);
    expect(supportedFoldStates(duo)).toEqual(['unfolded', 'folded']);
    expect(supportedFoldStates(fold5)).toEqual(['unfolded', 'half-folded', 'folded']);
  });
  it('hingeFeature clamps inside the viewport', () => {
    expect(hingeFeature({ width: 100, height: 100 }, 'vertical', 20, 0.99).offset).toBe(80);
    expect(hingeFeature({ width: 100, height: 100 }, 'horizontal', 0, 0.5)).toEqual({
      orientation: 'horizontal',
      offset: 50,
      maskLength: 0,
    });
  });
});

describe('CDP parameter construction', () => {
  it('builds setDeviceMetricsOverride with posture and display feature', () => {
    const r = resolveEmulation(fold5, cfg(fold5, { fold: 'half-folded' }));
    const p = buildMetricsParams(r, { scale: 0.8, includeFoldable: true });
    expect(p).toMatchObject({
      width: 690,
      height: 829,
      deviceScaleFactor: 2.625,
      mobile: true,
      scale: 0.8,
      screenWidth: 690,
      screenHeight: 829,
      devicePosture: { type: 'folded' },
      displayFeature: { orientation: 'vertical', offset: 345, maskLength: 0 },
    });
    const q = buildMetricsParams(r, { scale: 1, includeFoldable: false });
    expect(q).not.toHaveProperty('displayFeature');
    expect(q).not.toHaveProperty('devicePosture');
  });
  it('builds a mobile UA from the real Chrome major version and device tokens', () => {
    const ua = buildMobileUserAgent(
      fold5,
      'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.1.2 Safari/537.36',
    );
    expect(ua.userAgent).toBe(
      'Mozilla/5.0 (Linux; Android 13; SM-F946B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36',
    );
    expect(ua.userAgentMetadata).toMatchObject({ platform: 'Android', mobile: true, model: 'SM-F946B' });
  });
  it('computeScale: fit never upscales and snaps ~1; fixed zoom is clamped; invalid areas fall back to 1', () => {
    const big = { width: 1000, height: 2000 };
    expect(computeScale('fit', big, { width: 500, height: 1000 })).toBe(0.5);
    expect(computeScale('fit', { width: 100, height: 100 }, { width: 500, height: 1000 })).toBe(1);
    expect(computeScale('fit', big, { width: 998, height: 1999 })).toBe(1); // 1-2px jitter snaps to 100%
    expect(computeScale('fit', big, { width: 0, height: 0 })).toBe(1);
    expect(computeScale(0.75, big, { width: 10, height: 10 })).toBe(0.75); // fixed zoom ignores the area
    expect(computeScale(5, big, { width: 10, height: 10 })).toBe(1.5);
    expect(computeScale(0.01, big, { width: 10, height: 10 })).toBe(0.25);
  });
});

describe('iPhone Duo (iOS user agent)', () => {
  const duo = getBuiltInDevice('apple-iphone-duo')!;
  it('is registered with Apple-stated physical specs and an honest, derived CSS viewport', () => {
    expect(duo.verification).toBe('physical-verified');
    expect(duo.physicalSource?.url).toBe('https://www.apple.com/iphone-duo/specs/');
    expect(duo.cssSource).toBeUndefined(); // Apple states no CSS viewport
    expect(duo.main.resolution).toEqual({ width: 2670, height: 1878 });
    expect(duo.cover.resolution).toEqual({ width: 1398, height: 2034 });
    expect(duo.main.css).toEqual({ width: 890, height: 626 });
    expect(duo.cover.css).toEqual({ width: 466, height: 678 });
    expect(duo.notes).toMatch(/not Safari\/WebKit/);
  });
  it('sends a Safari-style UA without client hints', () => {
    const ua = buildMobileUserAgent(duo, 'Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36');
    expect(ua.userAgent).toMatch(
      /^Mozilla\/5\.0 \(iPhone; CPU iPhone OS 27_0 like Mac OS X\) AppleWebKit\/605\.1\.15/,
    );
    expect(ua.userAgent).toContain('Mobile/15E148 Safari/604.1');
    expect(ua.platform).toBe('iPhone');
    expect(ua.userAgentMetadata).toBeUndefined();
  });
  it('unfolds landscape-shaped with a vertical hinge; folded uses the portrait cover', () => {
    const open = resolveEmulation(duo, defaultConfig(duo));
    expect(open).toMatchObject({ width: 890, height: 626, orientation: 'landscape' });
    expect(
      resolveEmulation(duo, { ...defaultConfig(duo), fold: 'half-folded' }).displayFeature?.orientation,
    ).toBe('vertical');
    const c = defaultConfig(duo);
    expect(foldPatch(duo, c, 'folded')).toMatchObject({ fold: 'folded', orientation: 'portrait' });
    const { fold, orientation } = foldPatch(duo, c, 'folded');
    expect(resolveEmulation(duo, { ...c, fold, ...(orientation ? { orientation } : {}) })).toMatchObject({
      width: 466,
      height: 678,
      display: 'cover',
    });
    // moving between displays of the same kind keeps the orientation; book foldables are portrait on both displays
    expect(foldPatch(duo, c, 'half-folded')).toEqual({ fold: 'half-folded' });
    const f5 = getBuiltInDevice('samsung-galaxy-z-fold5')!;
    expect(foldPatch(f5, defaultConfig(f5), 'folded').orientation).toBe('portrait');
  });
});
