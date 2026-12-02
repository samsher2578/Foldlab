import { beforeEach, describe, expect, it } from 'vitest';
import { getBuiltInDevice } from '@/devices/profiles';
import { defaultConfig } from '@/emulation/resolve';
import { MemorySessionStore, SessionManager } from '@/emulation/manager';
import { FoldlabError } from '@/emulation/errors';
import { FakeCdp, FakeTabs } from './fake-cdp';

const fold5 = getBuiltInDevice('samsung-galaxy-z-fold5')!;
const cfg = (o = {}) => ({ ...defaultConfig(fold5), ...o });

let cdp: FakeCdp;
let tabs: FakeTabs;
let store: MemorySessionStore;
let mgr: SessionManager;

beforeEach(() => {
  cdp = new FakeCdp();
  tabs = new FakeTabs();
  tabs.add(1);
  tabs.add(2);
  store = new MemorySessionStore();
  mgr = new SessionManager(cdp, tabs, store, { infobarSettleMs: 0 });
});

describe('debugger attachment and emulation commands', () => {
  it('attaches once, captures the real UA/viewport first, then applies metrics, touch and UA', async () => {
    const rec = await mgr.start(1, cfg());
    expect(cdp.attachCalls).toBe(1);
    const methods = cdp.methods(1);
    expect(methods[0]).toBe('Runtime.evaluate'); // original state captured before any override
    expect(methods).toEqual(
      expect.arrayContaining([
        'Emulation.setDeviceMetricsOverride',
        'Emulation.setTouchEmulationEnabled',
        'Emulation.setUserAgentOverride',
      ]),
    );
    expect(methods.indexOf('Emulation.setDeviceMetricsOverride')).toBeLessThan(
      methods.indexOf('Emulation.setUserAgentOverride'),
    );
    expect(cdp.last('Emulation.setDeviceMetricsOverride')?.params).toMatchObject({
      width: 690,
      height: 829,
      deviceScaleFactor: 2.625,
      mobile: true,
    });
    expect(rec.originalUserAgent).toContain('Macintosh');
    expect(rec.hostViewport).toEqual({ width: 1280, height: 720 });
    expect(rec.status).toBe('active');
  });

  it('start is idempotent: a second start reconfigures without a second debugger attach', async () => {
    await mgr.start(1, cfg());
    await mgr.start(1, cfg({ fold: 'folded' }));
    expect(cdp.attachCalls).toBe(1);
    expect(cdp.last('Emulation.setDeviceMetricsOverride')?.params).toMatchObject({ width: 344 });
    expect(mgr.list()).toHaveLength(1);
  });

  it('concurrent starts for the same tab still attach exactly once', async () => {
    await Promise.all([mgr.start(1, cfg()), mgr.start(1, cfg()), mgr.start(1, cfg())]);
    expect(cdp.attachCalls).toBe(1);
  });

  it('switches devices and fold states, re-sending full metrics each time', async () => {
    await mgr.start(1, cfg());
    await mgr.update(1, { fold: 'half-folded' });
    expect(cdp.last('Emulation.setDeviceMetricsOverride')?.params).toMatchObject({
      devicePosture: { type: 'folded' },
      displayFeature: { orientation: 'vertical', offset: 345, maskLength: 0 },
    });
    await mgr.update(1, { profileId: 'microsoft-surface-duo', fold: 'unfolded', orientation: 'landscape' }); // Duo spans landscape-shaped
    expect(cdp.last('Emulation.setDeviceMetricsOverride')?.params).toMatchObject({
      width: 1114,
      height: 720,
      devicePosture: { type: 'continuous' },
      displayFeature: { offset: 540, maskLength: 34 },
    });
    expect(mgr.get(1)?.resolved?.segments).toBe(2);
  });

  it('desktop UA clears the override; mobile reapplies it; UA change flags a reload hint', async () => {
    await mgr.start(1, cfg());
    expect(mgr.get(1)?.needsReloadForUa).toBe(true);
    await mgr.markReloaded(1);
    expect(mgr.get(1)?.needsReloadForUa).toBe(false);
    await mgr.update(1, { userAgentMode: 'desktop' });
    expect(cdp.last('Emulation.setUserAgentOverride')?.params).toEqual({ userAgent: '' });
    expect(cdp.last('Emulation.setDeviceMetricsOverride')?.params).toMatchObject({ mobile: false });
    expect(mgr.get(1)?.needsReloadForUa).toBe(true);
  });
});

describe('restoration', () => {
  it('stop clears every override in order, detaches and forgets the session', async () => {
    await mgr.start(1, cfg({ fold: 'half-folded' }));
    cdp.sent = [];
    const warnings = await mgr.stop(1);
    expect(warnings).toEqual([]);
    const m = cdp.methods(1);
    expect(m).toEqual(
      expect.arrayContaining([
        'Emulation.clearDeviceMetricsOverride',
        'Emulation.setTouchEmulationEnabled',
        'Emulation.setUserAgentOverride',
      ]),
    );
    expect(cdp.last('Emulation.setTouchEmulationEnabled')?.params).toEqual({ enabled: false });
    expect(cdp.last('Emulation.setUserAgentOverride')?.params).toEqual({ userAgent: '' });
    expect(cdp.attached.has(1)).toBe(false);
    expect(mgr.get(1)).toBeNull();
    expect(store.data).toEqual([]);
  });
  it('removes the in-page highlight overlay before detaching', async () => {
    await mgr.start(1, cfg());
    cdp.sent = [];
    await mgr.stop(1);
    const evalIdx = cdp.methods().indexOf('Runtime.evaluate');
    expect(evalIdx).toBeGreaterThanOrEqual(0);
    expect(String(cdp.sent[evalIdx]?.params?.expression)).toContain('data-foldlab-overlay');
    expect(evalIdx).toBeLessThan(cdp.methods().indexOf('Emulation.clearDeviceMetricsOverride'));
  });
  it('stop is safe to repeat and safe on tabs that never started', async () => {
    await mgr.start(1, cfg());
    await mgr.stop(1);
    expect(await mgr.stop(1)).toEqual([]);
    expect(await mgr.stop(2)).toEqual([]);
  });
  it('repeated start/stop cycles never leak attachments or sessions', async () => {
    for (let i = 0; i < 10; i++) {
      await mgr.start(1, cfg());
      await mgr.stop(1);
    }
    expect(cdp.attached.size).toBe(0);
    expect(cdp.attachCalls).toBe(10);
    expect(mgr.list()).toEqual([]);
  });
  it('still detaches and reports warnings when a restore step fails; ignores a vanished tab silently', async () => {
    await mgr.start(1, cfg());
    cdp.failures.set('Emulation.clearDeviceMetricsOverride', { message: 'Something odd happened' });
    const w = await mgr.stop(1);
    expect(w.join(' ')).toContain('clear device metrics');
    expect(cdp.attached.has(1)).toBe(false);
    await mgr.start(2, cfg());
    cdp.failures.clear();
    cdp.failures.set('Emulation.clearDeviceMetricsOverride', { message: 'No target with given id found' });
    expect(await mgr.stop(2)).toEqual([]);
  });
});

describe('rapid switching and race conditions', () => {
  it('coalesces rapid updates: the final state wins and intermediate states are skipped', async () => {
    await mgr.start(1, cfg());
    cdp.delayMs = 2;
    cdp.sent = [];
    const ids = [
      'google-pixel-fold',
      'oneplus-open',
      'samsung-galaxy-z-flip5',
      'microsoft-surface-duo',
      'samsung-galaxy-z-fold4',
      'samsung-galaxy-z-fold6',
    ];
    await Promise.all(ids.map((profileId) => mgr.update(1, { profileId })));
    const metrics = cdp.sent.filter((s) => s.method === 'Emulation.setDeviceMetricsOverride');
    expect(metrics.length).toBeLessThan(ids.length);
    expect(mgr.get(1)?.config.profileId).toBe('samsung-galaxy-z-fold6');
    expect(metrics.at(-1)?.params).toMatchObject({ width: 744 }); // Fold6 main per the Chrome DevTools preset
  });
  it('concurrent hydrate calls share one load (regression: startup vs first message race)', async () => {
    await mgr.start(1, cfg());
    const fresh = new SessionManager(cdp, tabs, store, { infobarSettleMs: 0 });
    const [a] = await Promise.all([fresh.hydrate(), fresh.hydrate(), fresh.hydrate()]);
    expect(a).toBeUndefined();
    expect(fresh.get(1)).not.toBeNull();
  });
  it('update during stop never resurrects the session', async () => {
    await mgr.start(1, cfg());
    const stop = mgr.stop(1);
    const upd = mgr.update(1, { fold: 'folded' }).catch((e: FoldlabError) => e);
    await stop;
    const r = await upd;
    expect(r instanceof FoldlabError || (r as { tabId?: number }).tabId === 1).toBe(true);
    expect(mgr.get(1)).toBeNull();
    expect(cdp.attached.size).toBe(0);
  });
});

describe('multiple tabs', () => {
  it('keeps state per tab and addresses every command to the right tab', async () => {
    await mgr.start(1, cfg());
    await mgr.start(2, { ...defaultConfig(getBuiltInDevice('microsoft-surface-duo')!) });
    await mgr.update(1, { fold: 'folded' });
    expect(cdp.last('Emulation.setDeviceMetricsOverride', 1)?.params).toMatchObject({ width: 344 });
    expect(cdp.last('Emulation.setDeviceMetricsOverride', 2)?.params).toMatchObject({ width: 1114 });
    await mgr.stop(1);
    expect(mgr.get(2)?.status).toBe('active');
    expect(cdp.attached.has(2)).toBe(true);
    expect(cdp.attached.has(1)).toBe(false);
  });
  it("tab closing and debugger detach remove only that tab's session", async () => {
    await mgr.start(1, cfg());
    await mgr.start(2, cfg());
    await mgr.handleTabRemoved(1);
    expect(mgr.list().map((s) => s.tabId)).toEqual([2]);
    await mgr.handleDetached(2, 'canceled_by_user');
    expect(mgr.list()).toEqual([]);
    expect(mgr.lastDetach.get(2)).toBe('canceled_by_user');
    expect(store.data).toEqual([]);
  });
});

describe('error handling and capability detection', () => {
  it('rejects restricted pages and missing tabs with clear errors and never attaches', async () => {
    tabs.add(3, 'chrome://version/');
    await expect(mgr.start(3, cfg())).rejects.toMatchObject({ code: 'restricted-page' });
    await expect(mgr.start(99, cfg())).rejects.toMatchObject({ code: 'no-tab' });
    expect(cdp.attachCalls).toBe(0);
  });
  it('reports a DevTools/debugger conflict clearly', async () => {
    cdp.foreignDebugger.add(1);
    await expect(mgr.start(1, cfg())).rejects.toMatchObject({ code: 'debugger-conflict' });
    expect(mgr.get(1)).toBeNull();
  });
  it('rejects invalid profiles and unknown ids', async () => {
    await expect(mgr.start(1, cfg({ profileId: 'nope' }))).rejects.toMatchObject({ code: 'invalid-request' });
    await expect(mgr.update(1, { fold: 'folded' })).rejects.toMatchObject({ code: 'no-session' });
  });
  it('detaches again if the first apply fails (no half-applied sessions)', async () => {
    cdp.failures.set('Emulation.setTouchEmulationEnabled', { message: 'boom' });
    await expect(mgr.start(1, cfg())).rejects.toBeInstanceOf(FoldlabError);
    expect(cdp.attached.has(1)).toBe(false);
    expect(mgr.get(1)).toBeNull();
  });
  it('falls back when displayFeature/devicePosture are unsupported in setDeviceMetricsOverride, and disables nothing silently', async () => {
    cdp.failures.set('Emulation.setDeviceMetricsOverride', {
      message: "'devicePosture' wasn't found: Invalid parameters",
      whenParamKey: 'devicePosture',
    });
    const rec = await mgr.start(1, cfg({ fold: 'half-folded' }));
    expect(rec.capabilities.foldable).toBe('unsupported');
    expect(rec.capabilities.details.join(' ')).toContain('rejected displayFeature');
    // dedicated commands attempted as best-effort fallback
    expect(cdp.methods()).toContain('Emulation.setDevicePostureOverride');
    expect(rec.dedicatedActive).toBe(true);
    expect(rec.status).toBe('active');
    // and cleaned up on stop
    cdp.sent = [];
    await mgr.stop(1);
    expect(cdp.methods()).toContain('Emulation.clearDevicePostureOverride');
  });
  it('tells the user when no foldable emulation is available at all', async () => {
    cdp.failures.set('Emulation.setDeviceMetricsOverride', {
      message: 'Invalid parameters',
      whenParamKey: 'devicePosture',
    });
    cdp.failures.set('Emulation.setDevicePostureOverride', {
      message: "'Emulation.setDevicePostureOverride' wasn't found",
    });
    const rec = await mgr.start(1, cfg({ fold: 'half-folded' }));
    expect(rec.capabilities.dedicatedPosture).toBe('unsupported');
    expect(rec.notices.join(' ')).toContain('not supported by this Chrome version');
  });
  it('keeps working when touch-for-mouse or UA metadata are unavailable', async () => {
    cdp.failures.set('Emulation.setEmitTouchEventsForMouse', { message: "wasn't found" });
    cdp.failures.set('Emulation.setUserAgentOverride', {
      message: 'Invalid parameters',
      whenParamKey: 'userAgentMetadata',
    });
    const rec = await mgr.start(1, cfg());
    expect(rec.capabilities.touchForMouse).toBe('unsupported');
    expect(rec.capabilities.userAgentMetadata).toBe('unsupported');
    expect(cdp.last('Emulation.setUserAgentOverride')?.params).toMatchObject({
      userAgent: expect.stringContaining('SM-F946B'),
    });
  });
  it('marks the session as errored when an update fails, and recovers on the next good update', async () => {
    await mgr.start(1, cfg());
    cdp.failures.set('Emulation.setDeviceMetricsOverride', {
      message: 'Debugger is not attached to the tab with id: 1.',
    });
    await expect(mgr.update(1, { fold: 'folded' })).rejects.toMatchObject({ code: 'not-attached' });
    expect(mgr.get(1)?.status).toBe('error');
    cdp.failures.clear();
    await mgr.update(1, { fold: 'folded' });
    expect(mgr.get(1)?.status).toBe('active');
    expect(mgr.get(1)?.lastError).toBeUndefined();
  });
});

describe('service worker recovery (rehydration)', () => {
  it('a new manager instance recovers sessions that are still attached and drops dead ones', async () => {
    await mgr.start(1, cfg());
    await mgr.start(2, cfg());
    cdp.attached.delete(2); // debugger for tab 2 vanished while the worker was asleep
    const revived = new SessionManager(cdp, tabs, store, { infobarSettleMs: 0 });
    await revived.hydrate();
    expect(revived.list().map((s) => s.tabId)).toEqual([1]);
    // the revived manager can still control the tab and stop it
    await revived.update(1, { fold: 'folded' });
    expect(cdp.last('Emulation.setDeviceMetricsOverride', 1)?.params).toMatchObject({ width: 344 });
    await revived.stop(1);
    expect(cdp.attached.has(1)).toBe(false);
  });
  it('drops sessions whose tab was closed while the worker was asleep', async () => {
    await mgr.start(1, cfg());
    tabs.tabs.delete(1);
    const revived = new SessionManager(cdp, tabs, store, { infobarSettleMs: 0 });
    await revived.hydrate();
    expect(revived.list()).toEqual([]);
  });
  it('custom profiles survive rehydration', async () => {
    const custom = {
      ...structuredClone(fold5),
      id: 'custom-lab',
      custom: true,
      model: 'Lab',
      manufacturer: 'Custom',
      family: 'Custom' as const,
    };
    await mgr.start(1, { ...cfg({ profileId: 'custom-lab' }) }, custom);
    const revived = new SessionManager(cdp, tabs, store, { infobarSettleMs: 0 });
    await revived.hydrate();
    expect(revived.profileOf(revived.get(1)!).model).toBe('Lab');
  });
  it('tab navigation to a new URL is tracked in the stored session', async () => {
    await mgr.start(1, cfg());
    await mgr.handleTabUpdated(1, 'https://example.com/next');
    expect(store.data[0]?.url).toBe('https://example.com/next');
  });
});
