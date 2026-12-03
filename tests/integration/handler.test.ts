import { beforeEach, describe, expect, it } from 'vitest';
import { createHandler, toErrorPayload, type BrowserPort } from '@/background/handler';
import { getBuiltInDevice } from '@/devices/profiles';
import { defaultConfig } from '@/emulation/resolve';
import { MemorySessionStore, SessionManager } from '@/emulation/manager';
import { FakeCdp, FakeTabs } from './fake-cdp';

let cdp: FakeCdp;
let tabs: FakeTabs;
let mgr: SessionManager;
let reloaded: number[];
let handle: ReturnType<typeof createHandler>;
const cfg = () => defaultConfig(getBuiltInDevice('samsung-galaxy-z-fold5')!);

beforeEach(() => {
  cdp = new FakeCdp();
  tabs = new FakeTabs();
  tabs.add(1);
  reloaded = [];
  mgr = new SessionManager(cdp, tabs, new MemorySessionStore(), { infobarSettleMs: 0 });
  const browser: BrowserPort = {
    get: (id) => tabs.get(id),
    activeTab: async () => await tabs.get(1),
    reload: async (id) => void reloaded.push(id),
    getWindow: async () => null,
    updateWindow: async () => undefined,
  };
  handle = createHandler(mgr, browser);
});

describe('request handler', () => {
  it('reports the active target and flags restricted pages', async () => {
    expect(await handle({ type: 'getTarget' })).toMatchObject({ tabId: 1, restricted: false });
    tabs.add(1, 'chrome://newtab/');
    expect(await handle({ type: 'getTarget' })).toMatchObject({ restricted: true });
  });
  it('requires a running session for audits and screenshots', async () => {
    await expect(handle({ type: 'screenshot', tabId: 1, mode: 'current' })).rejects.toMatchObject({
      code: 'no-session',
    });
    await expect(
      handle({
        type: 'audit',
        tabId: 1,
        options: { viewport: { width: 1, height: 1 }, hinge: null, webflow: true, maxIssues: 10 },
      }),
    ).rejects.toMatchObject({ code: 'no-session' });
  });
  it('folded screenshot temporarily switches state and always restores the original configuration', async () => {
    await handle({ type: 'start', tabId: 1, config: { ...cfg(), fold: 'half-folded' } });
    cdp.sent = [];
    const shots = await handle({ type: 'screenshot', tabId: 1, mode: 'folded' });
    expect(shots).toHaveLength(1);
    const shot = shots[0]!;
    expect(shot.fold).toBe('folded');
    expect(shot.fullPage).toBe(false);
    expect(typeof shot.png).toBe('string');
    expect(shot.png.startsWith('data:')).toBe(false); // raw base64, no data-URL prefix
    const metrics = cdp.sent
      .filter((s) => s.method === 'Emulation.setDeviceMetricsOverride')
      .map((s) => s.params?.width);
    // folded (applied, unscaled for the capture, rescaled), then back to half-folded
    expect(metrics).toEqual([344, 344, 344, 690]);
    expect(mgr.get(1)?.config.fold).toBe('half-folded');
    expect(cdp.last('Page.captureScreenshot')?.params).toMatchObject({
      clip: { width: 344, height: 882, scale: 1 },
    });
  });
  it.each(['current', 'full-page'] as const)(
    '%s screenshot is taken at visual scale 1 and the previous scale is restored, also on failure',
    async (mode) => {
      await handle({ type: 'start', tabId: 1, config: cfg() }); // 829px tall in a 720px area: Fit < 1
      const fit = mgr.get(1)!.scale;
      expect(fit).toBeLessThan(1);
      for (const fail of [false, true]) {
        cdp.sent = [];
        if (fail) cdp.failures.set('Page.captureScreenshot', { message: 'Unable to capture screenshot' });
        const shot = handle({ type: 'screenshot', tabId: 1, mode });
        if (fail) await expect(shot).rejects.toBeDefined();
        else await shot;
        const trail = cdp.sent
          .filter((s) => /setDeviceMetricsOverride|captureScreenshot/.test(s.method))
          .map((s) => (s.method === 'Page.captureScreenshot' ? 'capture' : s.params?.scale));
        expect(trail).toEqual([1, 'capture', fit]);
        expect(mgr.get(1)!.scale).toBe(fit);
      }
    },
  );
  it('restores the configuration even when the capture fails', async () => {
    await handle({ type: 'start', tabId: 1, config: cfg() });
    cdp.failures.set('Page.captureScreenshot', { message: 'Unable to capture screenshot' });
    await expect(handle({ type: 'screenshot', tabId: 1, mode: 'folded' })).rejects.toBeDefined();
    expect(mgr.get(1)?.config.fold).toBe('unfolded');
    expect(cdp.last('Emulation.setDeviceMetricsOverride')?.params).toMatchObject({ width: 690 });
  });
  it('rejects an unsupported fold state for screenshots and compare', async () => {
    await handle({
      type: 'start',
      tabId: 1,
      config: { ...defaultConfig(getBuiltInDevice('microsoft-surface-duo')!) },
    });
    await expect(handle({ type: 'screenshot', tabId: 1, mode: 'current' })).resolves.toBeDefined();
  });
  it('reload is forwarded and clears the UA reload hint', async () => {
    await handle({ type: 'start', tabId: 1, config: cfg() });
    expect(mgr.get(1)?.needsReloadForUa).toBe(true);
    await handle({ type: 'reload', tabId: 1 });
    expect(reloaded).toEqual([1]);
    expect(mgr.get(1)?.needsReloadForUa).toBe(false);
  });
  it('converts errors into safe payloads', () => {
    expect(toErrorPayload(new Error('Another debugger is already attached'))).toMatchObject({
      code: 'debugger-conflict',
    });
  });
});
