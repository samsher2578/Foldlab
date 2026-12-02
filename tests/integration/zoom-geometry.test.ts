import { beforeEach, describe, expect, it } from 'vitest';
import type { Request, FitWindowResult } from '@/types/messages';
import { createHandler, type BrowserPort, type BrowserWindow } from '@/background/handler';
import { getBuiltInDevice } from '@/devices/profiles';
import type { PanelGeometry } from '@/emulation/geometry';
import { MemorySessionStore, SessionManager } from '@/emulation/manager';
import { defaultConfig } from '@/emulation/resolve';
import { FakeCdp, FakeTabs } from './fake-cdp';

const fold5 = getBuiltInDevice('samsung-galaxy-z-fold5')!;
// host viewport reported by FakeCdp: 1280x720. Panel offsets kW=60, kH=75.
const geo = (o: Partial<PanelGeometry> = {}): PanelGeometry => ({
  panelWidth: 360,
  panelHeight: 645,
  windowWidth: 1700,
  windowHeight: 780,
  ...o,
});
const metricsCalls = (cdp: FakeCdp) =>
  cdp.sent.filter((s) => s.method === 'Emulation.setDeviceMetricsOverride');

let cdp: FakeCdp;
let tabs: FakeTabs;
let mgr: SessionManager;
let win: BrowserWindow;
let updates: unknown[];
let minWindowWidth = 0;
let handle: ReturnType<typeof createHandler>;

/** fitWindow that must complete in one pass (the window is already in the normal state). */
async function fit(req: Extract<Request, { type: 'fitWindow' }>): Promise<FitWindowResult> {
  return handle(req);
}

beforeEach(() => {
  cdp = new FakeCdp();
  tabs = new FakeTabs();
  tabs.add(1);
  mgr = new SessionManager(cdp, tabs, new MemorySessionStore(), { infobarSettleMs: 0 });
  win = { id: 9, left: 10, top: 20, width: 1700, height: 780, state: 'normal' };
  updates = [];
  minWindowWidth = 0;
  const browser: BrowserPort = {
    get: (id) => tabs.get(id),
    activeTab: () => tabs.get(1),
    reload: async () => undefined,
    navigate: async () => undefined,
    getWindow: async () => ({ ...win }),
    updateWindow: async (_id, b) => {
      updates.push(b);
      Object.assign(win, b, b.width === undefined ? {} : { width: Math.max(b.width, minWindowWidth) });
    },
  };
  handle = createHandler(mgr, browser);
});

describe('fit-to-area scaling from measured panel geometry', () => {
  it('calibrates at start from the real host viewport; the emulated page is never re-measured afterwards', async () => {
    const rec = await mgr.start(1, defaultConfig(fold5), undefined, geo());
    expect(rec.areaCalibration).toEqual({ w: 60, h: 75 });
    expect(rec.hostViewport).toEqual({ width: 1280, height: 720 });
    const probes = cdp.sent.filter(
      (s) => s.method === 'Runtime.evaluate' && String(s.params?.expression).includes('innerWidth'),
    );
    expect(probes).toHaveLength(1); // only the pre-emulation probe
    await mgr.refit(1, geo({ panelWidth: 460 }));
    await mgr.refit(1, geo({ windowWidth: 900 }));
    expect(
      cdp.sent.filter(
        (s) => s.method === 'Runtime.evaluate' && String(s.params?.expression).includes('innerWidth'),
      ),
    ).toHaveLength(1);
  });
  it('scale follows the area: narrower window -> smaller scale; no CDP traffic when nothing changed', async () => {
    const rec = await mgr.start(1, { ...defaultConfig(fold5) }, undefined, geo());
    const s0 = rec.scale;
    expect(s0).toBeCloseTo(720 / 829, 3);
    cdp.sent = [];
    await mgr.refit(1, geo()); // identical
    await mgr.refit(1, geo({ windowWidth: 1701 })); // +1px jitter
    expect(cdp.sent).toEqual([]);
    await mgr.refit(1, geo({ panelHeight: 445 })); // area height 520
    const calls = metricsCalls(cdp);
    expect(calls).toHaveLength(1);
    expect(mgr.get(1)!.scale).toBeCloseTo(520 / 829, 3);
    expect(cdp.sent.map((s) => s.method)).toEqual(['Emulation.setDeviceMetricsOverride']); // no touch/UA/posture churn
    // the simulated viewport and DPR are untouched by scaling
    expect(calls[0]!.params).toMatchObject({ width: 690, height: 829, deviceScaleFactor: 2.625 });
  });
  it('fixed zoom modes keep the CSS viewport/DPR and ignore area changes (no CDP)', async () => {
    await mgr.start(1, { ...defaultConfig(fold5), zoom: 1 }, undefined, geo());
    expect(mgr.get(1)!.scale).toBe(1);
    cdp.sent = [];
    await mgr.refit(1, geo({ panelHeight: 400 }));
    expect(cdp.sent).toEqual([]);
    for (const z of [0.75, 0.5, 0.33]) {
      await mgr.update(1, { zoom: z });
      expect(metricsCalls(cdp).at(-1)!.params).toMatchObject({
        width: 690,
        height: 829,
        deviceScaleFactor: 2.625,
        scale: z,
      });
    }
    await mgr.update(1, { zoom: 'fit' });
    expect(mgr.get(1)!.scale).toBeLessThan(1);
  });
  it('ignores implausible geometry (tab-mode panel) and invalid payloads', async () => {
    const rec = await mgr.start(
      1,
      defaultConfig(fold5),
      undefined,
      geo({ panelWidth: 1280, windowWidth: 1300 }),
    );
    expect(rec.areaCalibration).toBeNull();
    cdp.sent = [];
    await mgr.refit(1, geo({ panelHeight: 300 }));
    expect(cdp.sent).toEqual([]);
    await expect(mgr.refit(1, { ...geo(), panelWidth: -5 })).rejects.toMatchObject({
      code: 'invalid-request',
    });
  });
  it('a session started without geometry (keyboard shortcut) still works with the probed host viewport', async () => {
    const rec = await mgr.start(1, defaultConfig(fold5));
    expect(rec.areaCalibration).toBeNull();
    expect(rec.scale).toBeCloseTo(720 / 829, 3);
  });
  it('scale survives orientation, fold and device changes without cumulative error', async () => {
    await mgr.start(1, defaultConfig(fold5), undefined, geo());
    for (let i = 0; i < 6; i++) {
      await mgr.update(1, { orientation: 'landscape' });
      await mgr.update(1, { orientation: 'portrait' });
    }
    expect(mgr.get(1)!.scale).toBeCloseTo(720 / 829, 3);
    await mgr.update(1, { fold: 'folded' }); // 344x882 -> 720/882
    expect(mgr.get(1)!.scale).toBeCloseTo(720 / 882, 3);
  });
});

describe('window fitting (the supported alternative to native centering)', () => {
  const start = () => handle({ type: 'start', tabId: 1, config: defaultConfig(fold5), geometry: geo() });
  it('resizes the window so the area equals the emulated viewport, remembers the original, restores on request', async () => {
    await start();
    const t = await fit({
      type: 'fitWindow',
      tabId: 1,
      geometry: geo(),
      screen: { left: 0, top: 0, width: 2560, height: 1400 },
    });
    // area 1280x720 -> wants 690x829: window 1700 + (690-1280) x 780 + (829-720)
    expect(t).toMatchObject({
      width: 1110,
      height: 889,
      clamped: false,
      scale: 1,
      actualWidth: 1110,
      actualHeight: 889,
      blankPx: 0,
    });
    // centered on the 2560x1400 screen
    expect(updates).toEqual([{ left: 725, top: 256, width: 1110, height: 889 }]);
    expect(t).toMatchObject({ left: 725, top: 256 });
    expect(mgr.get(1)!.windowRestore).toEqual({ windowId: 9, left: 10, top: 20, width: 1700, height: 780 });
    await handle({ type: 'restoreWindow', tabId: 1 });
    expect(updates.at(-1)).toEqual({ left: 10, top: 20, width: 1700, height: 780 });
    expect(mgr.get(1)!.windowRestore).toBeUndefined();
  });
  it('centers the window on the display it is on (including a second monitor with an offset origin)', async () => {
    await start();
    const t = await fit({
      type: 'fitWindow',
      tabId: 1,
      geometry: geo(),
      screen: { left: 1440, top: -200, width: 1920, height: 1080 },
    });
    expect(t.width).toBe(1110);
    expect(t.left).toBe(1440 + Math.round((1920 - 1110) / 2));
    expect(t.top).toBe(-200 + Math.round((1080 - 889) / 2));
    expect(updates.at(-1)).toMatchObject({ left: t.left, top: t.top });
  });
  it('keeps the FIRST original bounds across repeated fits and restores them when the simulation stops', async () => {
    await start();
    await handle({
      type: 'fitWindow',
      tabId: 1,
      geometry: geo(),
      screen: { left: 0, top: 0, width: 2560, height: 1400 },
    });
    await handle({
      type: 'fitWindow',
      tabId: 1,
      geometry: geo({ windowWidth: 1110, windowHeight: 889 }),
      screen: { left: 0, top: 0, width: 2560, height: 1400 },
    });
    expect(mgr.get(1)!.windowRestore!.width).toBe(1700);
    const res = await handle({ type: 'stop', tabId: 1 });
    expect(res.warnings).toEqual([]);
    expect(updates.at(-1)).toEqual({ left: 10, top: 20, width: 1700, height: 780 });
  });
  it('refuses with a clear message when the panel cannot be measured or the window is maximized/fullscreen', async () => {
    await handle({
      type: 'start',
      tabId: 1,
      config: defaultConfig(fold5),
      geometry: geo({ panelWidth: 1280, windowWidth: 1300 }),
    });
    await expect(
      handle({
        type: 'fitWindow',
        tabId: 1,
        geometry: geo(),
        screen: { left: 0, top: 0, width: 2560, height: 1400 },
      }),
    ).rejects.toMatchObject({ code: 'unsupported' });
    await handle({ type: 'stop', tabId: 1 });
    await start();
    win.state = 'fullscreen';
    await expect(
      handle({
        type: 'fitWindow',
        tabId: 1,
        geometry: geo(),
        screen: { left: 0, top: 0, width: 2560, height: 1400 },
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('fullscreen') });
    expect(updates).toEqual([]);
  });
  it('reports the blank space left when Chrome refuses a narrower window (minimum window width)', async () => {
    minWindowWidth = 900; // simulated Chrome minimum
    const flip5 = getBuiltInDevice('samsung-galaxy-z-flip5')!;
    await handle({ type: 'start', tabId: 1, config: defaultConfig(flip5), geometry: geo() });
    const t = await fit({
      type: 'fitWindow',
      tabId: 1,
      geometry: geo(),
      screen: { left: 0, top: 0, width: 2560, height: 800 },
    });
    expect(t.actualWidth).toBe(900);
    expect(t.width).toBeLessThan(900);
    // blank = area width at the achieved window size minus the scaled page width
    expect(t.blankPx).toBe(900 - (1700 - 1280) - Math.ceil(411 * t.scale));
    expect(t.blankPx).toBeGreaterThan(100);
    // re-centered with the width Chrome actually gave (900), not the requested one
    expect(t.left).toBe(Math.round((2560 - 900) / 2));
    expect(updates.at(-1)).toMatchObject({ left: Math.round((2560 - 900) / 2) });
  });
  it('clamps to the screen when the device is larger than the screen', async () => {
    await start();
    const t = await fit({
      type: 'fitWindow',
      tabId: 1,
      geometry: geo(),
      screen: { left: 0, top: 0, width: 1000, height: 700 },
    });
    expect(t.clamped).toBe(true);
    expect(t.scale).toBeLessThan(1);
    expect(t.width).toBeLessThanOrEqual(1000);
    expect(t.height).toBeLessThanOrEqual(700);
  });
});

describe('user-agent reload tracking', () => {
  it('needs a reload only when the UA class differs from what the page was loaded with', async () => {
    await mgr.start(1, defaultConfig(fold5));
    expect(mgr.get(1)!.needsReloadForUa).toBe(true); // page loaded as desktop, emulated as mobile
    await mgr.update(1, { userAgentMode: 'desktop' });
    expect(mgr.get(1)!.needsReloadForUa).toBe(false); // equivalent to what was loaded: nothing to warn about
    await mgr.update(1, { userAgentMode: 'mobile' });
    expect(mgr.get(1)!.needsReloadForUa).toBe(true);
    await mgr.markPageLoaded(1);
    expect(mgr.get(1)!.needsReloadForUa).toBe(false);
  });
  it('does not warn again when switching between devices (same mobile class) after a reload', async () => {
    await mgr.start(1, defaultConfig(fold5));
    await mgr.markPageLoaded(1);
    for (const profileId of ['google-pixel-fold', 'samsung-galaxy-z-flip8', 'microsoft-surface-duo']) {
      await mgr.update(1, { profileId });
      expect(mgr.get(1)!.needsReloadForUa, profileId).toBe(false);
    }
    await mgr.update(1, { userAgentMode: 'desktop' });
    expect(mgr.get(1)!.needsReloadForUa).toBe(true);
  });
});

describe('remeasure and infobar settling', () => {
  it('start measures only after the viewport stops changing (the debugging infobar shrinks the area)', async () => {
    const m = new SessionManager(cdp, tabs, new MemorySessionStore(), { infobarSettleMs: 1 });
    // viewport height shrinks by 48px once the "debugging" bar appears, then stabilises
    const heights = [720, 672, 672, 672];
    const orig = cdp.send.bind(cdp);
    cdp.send = (async (tabId: number, method: string, params?: Record<string, unknown>) => {
      const r = await orig(tabId, method, params);
      if (method === 'Runtime.evaluate' && String(params?.expression).includes('innerWidth')) {
        return {
          result: { value: { userAgent: cdp.pageUserAgent, width: 1280, height: heights.shift() ?? 672 } },
        };
      }
      return r;
    }) as typeof cdp.send;
    const rec = await m.start(1, defaultConfig(fold5), undefined, geo());
    expect(rec.hostViewport).toEqual({ width: 1280, height: 672 });
    expect(rec.areaCalibration).toEqual({ w: 60, h: 27 }); // 672 - 645 panel height
  });
  it('remeasure clears the override, reads the real area, recalibrates and re-applies', async () => {
    await mgr.start(1, defaultConfig(fold5), undefined, geo());
    cdp.pageSize = { width: 1280, height: 768 }; // the user dismissed the debugging bar: +48px
    cdp.sent = [];
    const rec = await mgr.remeasure(1, geo());
    expect(cdp.methods()[0]).toBe('Emulation.clearDeviceMetricsOverride');
    expect(rec!.hostViewport).toEqual({ width: 1280, height: 768 });
    expect(rec!.areaCalibration).toEqual({ w: 60, h: 123 });
    expect(rec!.scale).toBeCloseTo(768 / 829, 3);
    expect(metricsCalls(cdp)).toHaveLength(1);
  });
});
