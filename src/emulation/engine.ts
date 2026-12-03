import type { DeviceProfile } from '@/devices/types';
import { buildMetricsParams, buildMobileUserAgent, CLEAR_USER_AGENT } from './commands';
import { FoldlabError, normalizeError } from './errors';
import { calibrate, isGeometry, type PanelGeometry } from './geometry';
import { computeScale, resolveEmulation } from './resolve';
import type { CdpTransport } from './transport';
import type { Capabilities, ResolvedEmulation, SessionRecord, SimulationConfig } from './types';

const unknownCaps = (): Capabilities => ({
  foldable: 'unknown',
  dedicatedPosture: 'unknown',
  touchForMouse: 'unknown',
  userAgentMetadata: 'unknown',
  details: [],
});

interface PageProbe {
  userAgent: string;
  width: number;
  height: number;
}

/**
 * Centralised emulation engine: attach/detach, device metrics, DPR, touch, UA, posture, display
 * features and restoration. It owns NO UI state and NO persistence; SessionManager serialises calls.
 */
export class EmulationEngine {
  constructor(
    private readonly cdp: CdpTransport,
    private readonly opts: { infobarSettleMs: number } = { infobarSettleMs: 120 },
  ) {}

  /** Attach the debugger, capture the original browser state and apply the first configuration. */
  async start(
    tabId: number,
    url: string,
    profile: DeviceProfile,
    config: SimulationConfig,
    geometry?: PanelGeometry,
  ): Promise<SessionRecord> {
    try {
      await this.cdp.attach(tabId);
    } catch (e) {
      throw normalizeError(e);
    }

    try {
      const probe = await this.probeStable(tabId);
      const record: SessionRecord = {
        tabId,
        status: 'active',
        config,
        resolved: null,
        startedAt: Date.now(),
        url,
        originalUserAgent: probe.userAgent,
        hostViewport: { width: probe.width, height: probe.height },
        scale: 1,
        capabilities: unknownCaps(),
        needsReloadForUa: false,
        loadedUaClass: 'desktop', // the page was loaded before any UA override
        areaCalibration:
          geometry && isGeometry(geometry)
            ? calibrate({ width: probe.width, height: probe.height }, geometry)
            : null,
        dedicatedActive: false,
        touchForMouseActive: false,
        notices: [],
        ...(profile.custom ? { customProfile: profile } : {}),
      };
      await this.apply(record, profile, config, true);
      return record;
    } catch (e) {
      // Never leave a half-applied session behind.
      await this.cdp.detach(tabId).catch(() => undefined);
      throw normalizeError(e);
    }
  }

  /**
   * Chrome shows its "started debugging this browser" bar a moment after attach, which takes ~48px from the tab's
   * content area (the side panel does NOT shrink). Measure only after the viewport has stopped changing, so the
   * calibration includes the bar and the fit scale never clips the page.
   */
  private async probeStable(tabId: number): Promise<PageProbe> {
    let last = await this.probePage(tabId);
    const wait = this.opts.infobarSettleMs;
    if (wait <= 0) return last;
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, wait));
      const next = await this.probePage(tabId);
      const stable = next.width === last.width && next.height === last.height;
      last = next;
      if (stable) break;
    }
    return last;
  }

  /**
   * User-requested re-measure (the debugging bar may have been dismissed, or the layout changed): briefly clear the
   * override, read the REAL tab area, re-calibrate against the panel geometry and re-apply. Never automatic.
   */
  async remeasure(record: SessionRecord, profile: DeviceProfile, geometry: PanelGeometry): Promise<void> {
    const tabId = record.tabId;
    await this.cdp.send(tabId, 'Emulation.clearDeviceMetricsOverride');
    const probe = await this.probeStable(tabId);
    if (probe.width > 0 && probe.height > 0) {
      record.hostViewport = { width: probe.width, height: probe.height };
      if (isGeometry(geometry))
        record.areaCalibration = calibrate(record.hostViewport, geometry) ?? record.areaCalibration;
    }
    record.scale = -1; // force the metrics to be re-sent
    await this.rescale(record, profile);
  }

  /** Read the page's real UA and viewport BEFORE any override. */
  private async probePage(tabId: number): Promise<PageProbe> {
    const fallback: PageProbe = { userAgent: '', width: 0, height: 0 };
    try {
      const res = await this.cdp.send<{ result?: { value?: PageProbe } }>(tabId, 'Runtime.evaluate', {
        expression:
          '({ userAgent: navigator.userAgent, width: window.innerWidth, height: window.innerHeight })',
        returnByValue: true,
      });
      const v = res.result?.value;
      if (v && typeof v.userAgent === 'string') return v;
    } catch {
      // A page that cannot evaluate scripts (error page, etc.) still allows emulation; scale/UA fall back.
    }
    return fallback;
  }

  /** Apply `config` to an attached session and update the record in place. */
  async apply(
    record: SessionRecord,
    profile: DeviceProfile,
    config: SimulationConfig,
    first = false,
  ): Promise<void> {
    const tabId = record.tabId;
    const resolved = resolveEmulation(profile, config);
    const scale = computeScale(config.zoom, resolved, record.hostViewport);
    const caps = record.capabilities;
    const notices: string[] = [...resolved.notes];

    // 1) Device metrics (+ posture + display feature in the same call when supported).
    const wantsFoldable = resolved.displayFeature !== null || resolved.posture === 'folded';
    const tryFoldable = caps.foldable !== 'unsupported';
    let usedFoldableInMetrics = false;
    try {
      await this.cdp.send(
        tabId,
        'Emulation.setDeviceMetricsOverride',
        buildMetricsParams(resolved, { scale, includeFoldable: tryFoldable }),
      );
      usedFoldableInMetrics = tryFoldable;
      if (tryFoldable && caps.foldable === 'unknown') caps.foldable = 'supported';
    } catch (e) {
      const err = normalizeError(e);
      if (err.code !== 'unsupported' || !tryFoldable) throw err;
      caps.foldable = 'unsupported';
      caps.details.push(
        `setDeviceMetricsOverride rejected displayFeature/devicePosture: ${err.detail ?? err.message}`,
      );
      await this.cdp.send(
        tabId,
        'Emulation.setDeviceMetricsOverride',
        buildMetricsParams(resolved, { scale, includeFoldable: false }),
      );
    }

    // 2) Dedicated posture/feature commands only as a fallback (experimental, best effort).
    if (!usedFoldableInMetrics) {
      if (wantsFoldable) {
        const ok = await this.applyDedicated(tabId, resolved, caps);
        record.dedicatedActive = ok;
        if (!ok)
          notices.push(
            'Posture and viewport segments are not supported by this Chrome version; layout is emulated without them.',
          );
      } else if (record.dedicatedActive) {
        await this.clearDedicated(tabId);
        record.dedicatedActive = false;
      }
    } else if (record.dedicatedActive) {
      await this.clearDedicated(tabId);
      record.dedicatedActive = false;
    }

    // 3) Touch emulation.
    await this.applyTouch(record, resolved);

    // 4) User agent.
    await this.applyUserAgent(record, profile, config);
    // A reload is only needed when the UA CLASS differs from the one the page was loaded with.
    record.needsReloadForUa = config.userAgentMode !== record.loadedUaClass;
    void first;

    record.config = config;
    record.resolved = resolved;
    record.scale = scale;
    record.notices = notices;
    record.status = 'active';
    delete record.lastError;
    if (profile.custom) record.customProfile = profile;
  }

  /** Re-send ONLY the metrics override with a new scale (host area changed). No touch/UA/posture churn. */
  async rescale(record: SessionRecord, profile: DeviceProfile): Promise<boolean> {
    const resolved = record.resolved ?? resolveEmulation(profile, record.config);
    const scale = computeScale(record.config.zoom, resolved, record.hostViewport);
    if (scale === record.scale) return false;
    await this.cdp.send(
      record.tabId,
      'Emulation.setDeviceMetricsOverride',
      buildMetricsParams(resolved, {
        scale,
        includeFoldable: record.capabilities.foldable !== 'unsupported',
      }),
    );
    record.scale = scale;
    return true;
  }

  /**
   * Run `fn` (a screenshot) with the visual scale at 1, then put the previous scale back. In some real Chrome
   * windows the Fit/zoom scale is painted into the captured image (page shrunk into a corner of a full-size
   * canvas). Scale never affects the CSS viewport or DPR, so only the on-screen size changes during the capture.
   */
  async atUnitScale<T>(record: SessionRecord, fn: () => Promise<T>): Promise<T> {
    const resolved = record.resolved;
    if (!resolved || record.scale === 1) return fn();
    const metrics = (scale: number) =>
      this.send(
        record.tabId,
        'Emulation.setDeviceMetricsOverride',
        buildMetricsParams(resolved, {
          scale,
          includeFoldable: record.capabilities.foldable !== 'unsupported',
        }),
      );
    await metrics(1);
    try {
      await this.settle(record.tabId);
      return await fn();
    } finally {
      await metrics(record.scale);
    }
  }

  private async applyDedicated(tabId: number, r: ResolvedEmulation, caps: Capabilities): Promise<boolean> {
    try {
      await this.cdp.send(tabId, 'Emulation.setDevicePostureOverride', { posture: { type: r.posture } });
      if (r.displayFeature) {
        await this.cdp.send(tabId, 'Emulation.setDisplayFeaturesOverride', { features: [r.displayFeature] });
      } else {
        await this.cdp.send(tabId, 'Emulation.clearDisplayFeaturesOverride').catch(() => undefined);
      }
      caps.dedicatedPosture = 'supported';
      caps.details.push(
        'Using experimental dedicated posture/display-feature commands (viewport segments may not be reflected).',
      );
      return true;
    } catch (e) {
      caps.dedicatedPosture = 'unsupported';
      caps.details.push(`Dedicated posture commands failed: ${normalizeError(e).detail ?? ''}`);
      return false;
    }
  }

  private async clearDedicated(tabId: number): Promise<void> {
    await this.cdp.send(tabId, 'Emulation.clearDevicePostureOverride').catch(() => undefined);
    await this.cdp.send(tabId, 'Emulation.clearDisplayFeaturesOverride').catch(() => undefined);
  }

  private async applyTouch(record: SessionRecord, r: ResolvedEmulation): Promise<void> {
    const tabId = record.tabId;
    await this.cdp.send(
      tabId,
      'Emulation.setTouchEmulationEnabled',
      r.touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false },
    );
    const caps = record.capabilities;
    if (caps.touchForMouse === 'unsupported') return;
    try {
      await this.cdp.send(
        tabId,
        'Emulation.setEmitTouchEventsForMouse',
        r.touch ? { enabled: true, configuration: r.mobile ? 'mobile' : 'desktop' } : { enabled: false },
      );
      caps.touchForMouse = 'supported';
      record.touchForMouseActive = r.touch;
    } catch (e) {
      caps.touchForMouse = 'unsupported';
      caps.details.push(`setEmitTouchEventsForMouse unavailable: ${normalizeError(e).detail ?? ''}`);
    }
  }

  private async applyUserAgent(
    record: SessionRecord,
    profile: DeviceProfile,
    config: SimulationConfig,
  ): Promise<void> {
    const tabId = record.tabId;
    if (config.userAgentMode === 'desktop') {
      await this.cdp.send(tabId, CLEAR_USER_AGENT.method, CLEAR_USER_AGENT.params);
      return;
    }
    const ua = buildMobileUserAgent(profile, record.originalUserAgent);
    try {
      await this.cdp.send(tabId, 'Emulation.setUserAgentOverride', ua);
      record.capabilities.userAgentMetadata = 'supported';
    } catch (e) {
      // Retry without client-hint metadata so the UA string itself is still applied.
      record.capabilities.userAgentMetadata = 'unsupported';
      record.capabilities.details.push(`userAgentMetadata rejected: ${normalizeError(e).detail ?? ''}`);
      await this.cdp.send(tabId, 'Emulation.setUserAgentOverride', {
        userAgent: ua.userAgent,
        platform: ua.platform,
      });
    }
  }

  /**
   * Restore normal browser behaviour and detach. Always attempts every step; returns warnings for any step
   * that failed (e.g. the tab is already gone) instead of throwing, so cleanup is never half-done.
   */
  async stop(record: SessionRecord): Promise<string[]> {
    const tabId = record.tabId;
    const warnings: string[] = [];
    const step = async (label: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        const err = normalizeError(e);
        if (err.code !== 'target-closed' && err.code !== 'not-attached')
          warnings.push(`${label}: ${err.message}`);
      }
    };
    await step('clear device metrics', () => this.cdp.send(tabId, 'Emulation.clearDeviceMetricsOverride'));
    if (record.dedicatedActive) await step('clear posture', () => this.clearDedicated(tabId));
    await step('disable touch', () =>
      this.cdp.send(tabId, 'Emulation.setTouchEmulationEnabled', { enabled: false }),
    );
    if (record.touchForMouseActive) {
      await step('disable touch-for-mouse', () =>
        this.cdp.send(tabId, 'Emulation.setEmitTouchEventsForMouse', { enabled: false }),
      );
    }
    await step('restore user agent', () =>
      this.cdp.send(tabId, CLEAR_USER_AGENT.method, CLEAR_USER_AGENT.params),
    );
    await step('detach debugger', () => this.cdp.detach(tabId));
    return warnings;
  }

  /** Verify the debugger is still attached to the tab. */
  async isAttached(tabId: number): Promise<boolean> {
    return this.cdp.isAttached(tabId);
  }

  /** Wait for layout to settle (two animation frames + a short delay) after a viewport change. */
  async settle(tabId: number, extraMs = 200): Promise<void> {
    // rAF never fires in a hidden tab, so never wait on it unbounded (it would block the per-tab queue).
    const wait = this.cdp
      .send(tabId, 'Runtime.evaluate', {
        expression: `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, ${Math.max(0, Math.floor(extraMs))}))))`,
        awaitPromise: true,
        returnByValue: true,
      })
      .then(() => undefined)
      .catch(() => new Promise<void>((r) => setTimeout(r, extraMs + 100)));
    await Promise.race([wait, new Promise<void>((r) => setTimeout(r, 1500))]);
  }

  async send<T = unknown>(tabId: number, method: string, params?: Record<string, unknown>): Promise<T> {
    try {
      return await this.cdp.send<T>(tabId, method, params);
    } catch (e) {
      throw normalizeError(e);
    }
  }
}

export { FoldlabError };
