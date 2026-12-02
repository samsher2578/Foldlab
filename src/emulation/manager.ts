import { getBuiltInDevice } from '@/devices/profiles';
import type { DeviceProfile } from '@/devices/types';
import { validateDeviceProfile } from '@/devices/validate';
import type { ConfigPatch } from '@/types/messages';
import { describeRestriction, isRestrictedUrl } from '@/utils/url';
import { cleanupPage } from '@/audit/runner';
import { getScroll, setScroll } from '@/screenshots/capture';
import { EmulationEngine } from './engine';
import { FoldlabError, normalizeError } from './errors';
import { availableArea, isGeometry, sameArea, type PanelGeometry } from './geometry';
import type { CdpTransport } from './transport';
import type { SessionRecord, SimulationConfig } from './types';

/** Apply a ConfigPatch (null clears custom viewport/DPR) onto a config, returning a new config. */
export function mergeConfig(base: SimulationConfig, patch: ConfigPatch): SimulationConfig {
  const { customViewport, customDpr, ...rest } = patch;
  const next: SimulationConfig = { ...base, ...rest };
  if (customViewport === null) delete next.customViewport;
  else if (customViewport) next.customViewport = customViewport;
  if (customDpr === null) delete next.customDpr;
  else if (customDpr !== undefined) next.customDpr = customDpr;
  return next;
}

export interface TabInfo {
  id: number;
  windowId: number;
  url: string;
  title: string;
}

export interface TabsPort {
  get(tabId: number): Promise<TabInfo | null>;
}

export interface SessionStore {
  load(): Promise<SessionRecord[]>;
  save(records: SessionRecord[]): Promise<void>;
}

export class MemorySessionStore implements SessionStore {
  data: SessionRecord[] = [];
  async load() {
    return structuredClone(this.data);
  }
  async save(records: SessionRecord[]) {
    this.data = structuredClone(records);
  }
}

/** Callback invoked after every state change (used to notify UI listeners). */
export type ChangeListener = () => void;

/**
 * Owns per-tab simulation state. Guarantees:
 *  - exactly one debugger attach per tab (start is idempotent),
 *  - operations on one tab are serialised; rapid updates coalesce to the newest desired config,
 *  - every command is addressed by explicit tabId and checked against the session map,
 *  - state is persisted so a suspended service worker can rehydrate.
 */
export class SessionManager {
  private readonly sessions = new Map<number, SessionRecord>();
  private readonly chains = new Map<number, Promise<unknown>>();
  private readonly desired = new Map<
    number,
    { config: SimulationConfig; gen: number; profile: DeviceProfile }
  >();
  private gen = 0;
  private readonly listeners = new Set<ChangeListener>();
  readonly engine: EmulationEngine;
  private hydration: Promise<void> | null = null;

  constructor(
    cdp: CdpTransport,
    private readonly tabs: TabsPort,
    private readonly store: SessionStore,
    engineOptions?: { infobarSettleMs: number },
  ) {
    this.engine = new EmulationEngine(cdp, engineOptions);
  }

  onChange(l: ChangeListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  // ---- hydration ------------------------------------------------------------------------

  /** Reload sessions persisted by a previous service-worker instance, dropping ones that lost their debugger. */
  hydrate(): Promise<void> {
    // One shared promise: concurrent callers (startup + first message) must all wait for the same load.
    this.hydration ??= this.doHydrate();
    return this.hydration;
  }

  private async doHydrate(): Promise<void> {
    const stored = await this.store.load();
    if (!stored.length) return;
    for (const rec of stored) {
      if ((await this.tabs.get(rec.tabId)) && (await this.engine.isAttached(rec.tabId)))
        this.sessions.set(rec.tabId, rec);
    }
    await this.persist();
  }

  // ---- queries --------------------------------------------------------------------------

  get(tabId: number): SessionRecord | null {
    return this.sessions.get(tabId) ?? null;
  }
  list(): SessionRecord[] {
    return [...this.sessions.values()];
  }

  // ---- helpers --------------------------------------------------------------------------

  /** Serialise async work per tab. */
  private enqueue<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(tabId) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    this.chains.set(
      tabId,
      run.catch(() => undefined),
    );
    return run;
  }

  /** Run custom work (screenshots, audits) serialised with emulation changes for this tab. */
  withTab<T>(tabId: number, fn: (rec: SessionRecord) => Promise<T>): Promise<T> {
    return this.enqueue(tabId, async () => {
      const rec = this.sessions.get(tabId);
      if (!rec) throw new FoldlabError('no-session', 'Simulation is not running for this tab.');
      return fn(rec);
    });
  }

  private async persist(): Promise<void> {
    await this.store.save(this.list());
    for (const l of this.listeners) l();
  }

  private resolveProfile(profileId: string, custom?: DeviceProfile): DeviceProfile {
    if (custom) {
      if (custom.id !== profileId || !custom.custom) {
        throw new FoldlabError('invalid-request', 'Custom profile id mismatch.');
      }
      const issues = validateDeviceProfile(custom);
      if (issues.length)
        throw new FoldlabError(
          'invalid-request',
          `Invalid custom device: ${issues[0]?.message ?? 'unknown'}`,
        );
      return custom;
    }
    const builtin = getBuiltInDevice(profileId);
    if (!builtin) throw new FoldlabError('invalid-request', `Unknown device profile "${profileId}".`);
    return builtin;
  }

  private async requireTab(tabId: number): Promise<TabInfo> {
    const tab = await this.tabs.get(tabId);
    if (!tab) throw new FoldlabError('no-tab', 'That tab no longer exists.');
    return tab;
  }

  // ---- operations -----------------------------------------------------------------------

  /** Start (or reconfigure, if already running) the simulation for a tab. */
  async start(
    tabId: number,
    config: SimulationConfig,
    customProfile?: DeviceProfile,
    geometry?: PanelGeometry,
  ): Promise<SessionRecord> {
    await this.hydrate();
    const profile = this.resolveProfile(config.profileId, customProfile);
    return this.enqueue(tabId, async () => {
      const existing = this.sessions.get(tabId);
      if (existing) {
        await this.engine.apply(existing, profile, config);
        await this.persist();
        return existing;
      }
      const tab = await this.requireTab(tabId);
      if (isRestrictedUrl(tab.url))
        throw new FoldlabError('restricted-page', describeRestriction(tab.url), tab.url);
      const rec = await this.engine.start(tabId, tab.url, profile, config, geometry);
      this.sessions.set(tabId, rec);
      await this.persist();
      return rec;
    });
  }

  /** Update the running simulation. Rapid calls coalesce: only the newest desired config is applied. */
  async update(tabId: number, patch: ConfigPatch, customProfile?: DeviceProfile): Promise<SessionRecord> {
    await this.hydrate();
    const current = this.sessions.get(tabId);
    if (!current) throw new FoldlabError('no-session', 'Simulation is not running for this tab.');
    const base = this.desired.get(tabId)?.config ?? current.config;
    const next = mergeConfig(base, patch);

    const profileForNext = this.resolveProfile(
      next.profileId,
      customProfile ?? (next.profileId === current.customProfile?.id ? current.customProfile : undefined),
    );
    const gen = ++this.gen;
    this.desired.set(tabId, { config: next, gen, profile: profileForNext });

    return this.enqueue(tabId, async () => {
      const rec = this.sessions.get(tabId);
      if (!rec)
        throw new FoldlabError('no-session', 'Simulation stopped before the change could be applied.');
      const want = this.desired.get(tabId);
      if (!want || want.gen !== gen) return rec; // superseded by a newer request
      this.desired.delete(tabId);
      try {
        await this.engine.apply(rec, want.profile, want.config);
      } catch (e) {
        const err = normalizeError(e);
        rec.status = 'error';
        rec.lastError = err.message;
        await this.persist();
        throw err;
      }
      await this.persist();
      return rec;
    });
  }

  /** Stop the simulation, restore the browser, detach. Safe to call repeatedly. */
  async stop(tabId: number): Promise<string[]> {
    await this.hydrate();
    return this.enqueue(tabId, async () => {
      const rec = this.sessions.get(tabId);
      if (!rec) return [];
      this.desired.delete(tabId);
      // Remove any highlight overlay / element references we placed in the page before detaching.
      await cleanupPage(this.engine, tabId);
      const warnings = await this.engine.stop(rec);
      this.sessions.delete(tabId);
      await this.persist();
      return warnings;
    });
  }

  /** Profile used by a running session. */
  profileOf(rec: SessionRecord): DeviceProfile {
    if (rec.customProfile && rec.customProfile.id === rec.config.profileId) return rec.customProfile;
    const p = getBuiltInDevice(rec.config.profileId);
    if (!p) throw new FoldlabError('invalid-request', `Unknown device profile "${rec.config.profileId}".`);
    return p;
  }

  /**
   * Temporarily apply each patch in turn, run `fn` after the layout has settled, and ALWAYS restore the original
   * configuration and scroll position afterwards (also when `fn` or an apply step fails). Holds the per-tab lock so
   * nothing else touches the tab in between (alternate-state screenshots, state comparison).
   */
  withTemporaryStates<T>(
    tabId: number,
    patches: ConfigPatch[],
    fn: (rec: SessionRecord, index: number) => Promise<T>,
  ): Promise<T[]> {
    return this.withTab(tabId, async (rec) => {
      const original = structuredClone(rec.config);
      const profile = this.profileOf(rec);
      const scroll = await getScroll(this.engine, tabId).catch(() => undefined);
      const out: T[] = [];
      try {
        for (let i = 0; i < patches.length; i++) {
          await this.engine.apply(rec, profile, mergeConfig(original, patches[i] as ConfigPatch));
          await this.engine.settle(tabId);
          if (scroll) await setScroll(this.engine, tabId, scroll).catch(() => undefined);
          out.push(await fn(rec, i));
        }
        return out;
      } finally {
        try {
          await this.engine.apply(rec, profile, original);
          if (scroll) await setScroll(this.engine, tabId, scroll).catch(() => undefined);
        } catch (e) {
          rec.status = 'error';
          rec.lastError = `Could not restore the previous layout: ${normalizeError(e).message}`;
        }
        await this.persist();
      }
    });
  }

  /** Single temporary patch (used by the folded/unfolded audit comparison). */
  async withTemporaryConfig<T>(
    tabId: number,
    patch: ConfigPatch,
    fn: (rec: SessionRecord) => Promise<T>,
  ): Promise<T> {
    const [r] = await this.withTemporaryStates(tabId, [patch], (rec) => fn(rec));
    return r as T;
  }

  /** A document load started under the current UA override: its requests carried the emulated UA class. */
  async markPageLoaded(tabId: number): Promise<void> {
    const rec = this.sessions.get(tabId);
    if (!rec) return;
    if (rec.loadedUaClass !== rec.config.userAgentMode || rec.needsReloadForUa) {
      rec.loadedUaClass = rec.config.userAgentMode;
      rec.needsReloadForUa = false;
      await this.persist();
    }
  }

  /** Back-compat alias used by reload/navigate handlers. */
  markReloaded(tabId: number): Promise<void> {
    return this.markPageLoaded(tabId);
  }

  /**
   * The side panel reports its (never-emulated) geometry; derive the real tab area from it and, in 'fit' mode,
   * re-send only the metrics override if the scale actually changes.
   */
  async refit(tabId: number, geometry: PanelGeometry): Promise<SessionRecord | null> {
    await this.hydrate();
    if (!isGeometry(geometry)) throw new FoldlabError('invalid-request', 'Invalid geometry.');
    return this.enqueue(tabId, async () => {
      const rec = this.sessions.get(tabId);
      if (!rec || !rec.areaCalibration) return rec ?? null;
      const area = availableArea(geometry, rec.areaCalibration);
      if (area.width < 100 || area.height < 100 || sameArea(area, rec.hostViewport)) return rec;
      rec.hostViewport = area;
      if (rec.config.zoom === 'fit') {
        try {
          await this.engine.rescale(rec, this.profileOf(rec));
        } catch (e) {
          rec.status = 'error';
          rec.lastError = normalizeError(e).message;
        }
      }
      await this.persist();
      return rec;
    });
  }

  /** Explicit re-measure of the real tab area (see EmulationEngine.remeasure). */
  async remeasure(tabId: number, geometry: PanelGeometry): Promise<SessionRecord | null> {
    await this.hydrate();
    if (!isGeometry(geometry)) throw new FoldlabError('invalid-request', 'Invalid geometry.');
    return this.enqueue(tabId, async () => {
      const rec = this.sessions.get(tabId);
      if (!rec) return null;
      try {
        await this.engine.remeasure(rec, this.profileOf(rec), geometry);
      } catch (e) {
        rec.status = 'error';
        rec.lastError = normalizeError(e).message;
        await this.persist();
        throw normalizeError(e);
      }
      await this.persist();
      return rec;
    });
  }

  /** Forget (and return) the window bounds Foldlab saved before resizing the window. */
  takeWindowRestore(tabId: number) {
    const rec = this.sessions.get(tabId);
    const w = rec?.windowRestore;
    if (rec) delete rec.windowRestore;
    return w;
  }

  async setWindowRestore(tabId: number, w: NonNullable<SessionRecord['windowRestore']>): Promise<void> {
    const rec = this.sessions.get(tabId);
    if (rec && !rec.windowRestore) {
      rec.windowRestore = w;
      await this.persist();
    }
  }

  // ---- lifecycle events -----------------------------------------------------------------

  /** chrome.debugger.onDetach: the debugger is gone (user cancelled, DevTools took over, tab closed...). */
  async handleDetached(tabId: number, reason: string): Promise<void> {
    await this.hydrate();
    // Do not go through the queue: the debugger is already gone and nothing can be restored.
    if (!this.sessions.has(tabId)) return;
    this.sessions.delete(tabId);
    this.desired.delete(tabId);
    this.lastDetach.set(tabId, reason);
    await this.persist();
  }

  readonly lastDetach = new Map<number, string>();

  async handleTabRemoved(tabId: number): Promise<void> {
    await this.hydrate();
    this.lastDetach.delete(tabId);
    if (!this.sessions.has(tabId)) return;
    this.sessions.delete(tabId);
    this.desired.delete(tabId);
    this.chains.delete(tabId);
    await this.persist();
  }

  /** Keep the stored URL in sync after navigations/redirects. */
  async handleTabUpdated(tabId: number, url: string): Promise<void> {
    const rec = this.sessions.get(tabId);
    if (!rec || rec.url === url) return;
    rec.url = url;
    await this.persist();
  }
}
