import { runAudit, highlightIssues } from '@/audit/runner';
import { availableArea, windowTargetFor } from '@/emulation/geometry';
import { FoldlabError, normalizeError } from '@/emulation/errors';
import type { SessionManager, TabInfo } from '@/emulation/manager';
import { captureFullPage, captureViewport } from '@/screenshots/capture';
import { foldPatch } from '@/emulation/resolve';
import type { SessionRecord } from '@/emulation/types';
import type {
  ErrorPayload,
  Request,
  ResponseMap,
  ScreenshotMode,
  TargetInfo,
  ScreenshotResult,
} from '@/types/messages';
import { describeRestriction, isRestrictedUrl, normalizeUserUrl } from '@/utils/url';

export interface BrowserPort {
  get(tabId: number): Promise<TabInfo | null>;
  activeTab(): Promise<TabInfo | null>;
  reload(tabId: number, bypassCache: boolean): Promise<void>;
  navigate(tabId: number, url: string): Promise<void>;
  getWindow(windowId: number): Promise<BrowserWindow | null>;
  updateWindow(
    windowId: number,
    bounds: Partial<Pick<BrowserWindow, 'left' | 'top' | 'width' | 'height'>>,
  ): Promise<void>;
}

export interface BrowserWindow {
  id: number;
  left: number;
  top: number;
  width: number;
  height: number;
  state: string;
}

export function toErrorPayload(e: unknown): ErrorPayload {
  const err = normalizeError(e);
  return { code: err.code, message: err.message };
}

export function createHandler(manager: SessionManager, browser: BrowserPort) {
  const toTarget = (t: TabInfo): TargetInfo => ({
    tabId: t.id,
    windowId: t.windowId,
    url: t.url,
    title: t.title,
    restricted: isRestrictedUrl(t.url),
  });

  /** Put the window back to the size/position it had before Foldlab resized it. */
  async function restoreWindowTo(w: NonNullable<SessionRecord['windowRestore']>): Promise<void> {
    await browser.updateWindow(w.windowId, { left: w.left, top: w.top, width: w.width, height: w.height });
  }

  /** One capture operation per tab at a time: overlapping requests are refused instead of interleaving. */
  const capturing = new Set<number>();
  const MAX_RESPONSE_CHARS = 48 * 1024 * 1024;

  async function screenshot(tabId: number, mode: ScreenshotMode): Promise<ScreenshotResult[]> {
    const rec0 = manager.get(tabId);
    if (!rec0) throw new FoldlabError('no-session', 'Start the simulation before taking a screenshot.');
    if (capturing.has(tabId))
      throw new FoldlabError('busy', 'A screenshot is already being captured. Wait for it to finish.');
    const profile = manager.profileOf(rec0);
    const baseConfig = rec0.config;
    const wantStates: ('unfolded' | 'folded')[] =
      mode === 'both' ? ['unfolded', 'folded'] : mode === 'folded' || mode === 'unfolded' ? [mode] : [];
    for (const st of wantStates) {
      if (!profile.postures.includes(st)) {
        throw new FoldlabError('unsupported', `${profile.model} does not support the ${st} state.`);
      }
    }
    capturing.add(tabId);
    try {
      const results = await captureResults();
      // Runtime messages are limited (64 MiB). Refuse clearly instead of failing with an opaque messaging error.
      const chars = results.reduce((n, r) => n + r.png.length, 0);
      if (chars > MAX_RESPONSE_CHARS) {
        throw new FoldlabError(
          'unsupported',
          'The capture is too large to transfer to the panel. Use the current viewport, or a device with a smaller screen.',
        );
      }
      return results;
    } finally {
      capturing.delete(tabId);
    }

    async function captureResults(): Promise<ScreenshotResult[]> {
      if (mode === 'current')
        return [await manager.withTab(tabId, (rec) => captureViewport(manager.engine, rec, profile))];
      if (mode === 'full-page')
        return [await manager.withTab(tabId, (rec) => captureFullPage(manager.engine, rec, profile))];
      // folded / unfolded / both: temporary states, original configuration and scroll position always restored
      return await manager.withTemporaryStates(
        tabId,
        wantStates.map((st) => foldPatch(profile, baseConfig, st)),
        (rec) => captureViewport(manager.engine, rec, profile),
      );
    }
  }

  async function handle<K extends Request['type']>(
    req: Extract<Request, { type: K }>,
  ): Promise<ResponseMap[K]>;
  async function handle(req: Request): Promise<ResponseMap[keyof ResponseMap]> {
    switch (req.type) {
      case 'getTarget': {
        const t = await browser.activeTab();
        return t ? toTarget(t) : null;
      }
      case 'getSession':
        await manager.hydrate();
        return manager.get(req.tabId);
      case 'start':
        return manager.start(req.tabId, req.config, req.customProfile, req.geometry);
      case 'geometry':
        await manager.refit(req.tabId, req.geometry);
        return manager.get(req.tabId);
      case 'remeasure':
        return manager.remeasure(req.tabId, req.geometry);
      case 'fitWindow': {
        const rec = manager.get(req.tabId);
        if (!rec || !rec.resolved) throw new FoldlabError('no-session', 'Start the simulation first.');
        if (!rec.areaCalibration) {
          throw new FoldlabError(
            'unsupported',
            'Window fitting needs the docked side panel (the panel geometry is how the browser area is measured).',
          );
        }
        const tab = await browser.get(req.tabId);
        const win = tab ? await browser.getWindow(tab.windowId) : null;
        if (!win) throw new FoldlabError('no-tab', 'The browser window is no longer available.');
        if (win.state !== 'normal') {
          throw new FoldlabError(
            'unsupported',
            `The window is ${win.state}; exit it first so Chrome can resize it.`,
          );
        }
        const area = availableArea(req.geometry, rec.areaCalibration);
        const scale = rec.config.zoom === 'fit' ? 1 : rec.config.zoom;
        const target = windowTargetFor(rec.resolved, scale, area, win, {
          width: req.screen.width,
          height: req.screen.height,
        });
        await manager.setWindowRestore(req.tabId, {
          windowId: win.id,
          left: win.left,
          top: win.top,
          width: win.width,
          height: win.height,
        });
        // Center the (now exactly page-sized) window on the screen it is on, so the site is visually centered.
        const leftPos = Math.round(req.screen.left + (req.screen.width - target.width) / 2);
        const topPos = Math.round(req.screen.top + (req.screen.height - target.height) / 2);
        await browser.updateWindow(win.id, {
          left: leftPos,
          top: topPos,
          width: target.width,
          height: target.height,
        });
        // Chrome enforces a minimum window size; report honestly what was achieved instead of assuming success.
        let after = (await browser.getWindow(win.id)) ?? { ...win, ...target };
        let left = leftPos;
        let top = topPos;
        if (after.width !== target.width || after.height !== target.height) {
          // Chrome refused the exact size (minimum window size): re-center using the size it actually gave.
          left = Math.round(req.screen.left + (req.screen.width - after.width) / 2);
          top = Math.round(req.screen.top + (req.screen.height - after.height) / 2);
          await browser.updateWindow(win.id, { left, top });
          after = (await browser.getWindow(win.id)) ?? after;
        }
        const chromeW = win.width - area.width;
        const areaAfterW = after.width - chromeW;
        const blankPx = Math.max(0, Math.round(areaAfterW - Math.ceil(rec.resolved.width * target.scale)));
        return { ...target, left, top, actualWidth: after.width, actualHeight: after.height, blankPx };
      }
      case 'restoreWindow': {
        const w = manager.takeWindowRestore(req.tabId);
        if (w) await restoreWindowTo(w);
        return null;
      }
      case 'update':
        return manager.update(req.tabId, req.patch, req.customProfile);
      case 'stop': {
        const restore = manager.get(req.tabId)?.windowRestore;
        const warnings = await manager.stop(req.tabId);
        if (restore) {
          try {
            await restoreWindowTo(restore);
          } catch (e) {
            warnings.push(`restore window size: ${normalizeError(e).message}`);
          }
        }
        return { warnings };
      }
      case 'reload': {
        await browser.reload(req.tabId, req.bypassCache === true);
        await manager.markReloaded(req.tabId);
        return null;
      }
      case 'navigate': {
        const check = normalizeUserUrl(req.url);
        if (!check.ok) throw new FoldlabError('invalid-url', check.reason);
        if (isRestrictedUrl(check.url))
          throw new FoldlabError('restricted-page', describeRestriction(check.url));
        const tab = await browser.get(req.tabId);
        if (!tab) throw new FoldlabError('no-tab', 'That tab no longer exists.');
        await browser.navigate(req.tabId, check.url);
        await manager.markReloaded(req.tabId);
        return null;
      }
      case 'screenshot':
        return screenshot(req.tabId, req.mode);
      case 'audit': {
        const rec0 = manager.get(req.tabId);
        if (!rec0) throw new FoldlabError('no-session', 'Start the simulation before running an audit.');
        const profile = manager.profileOf(rec0);
        return manager.withTab(req.tabId, (rec) => runAudit(manager.engine, rec, profile, req.options));
      }
      case 'auditCompare': {
        const rec0 = manager.get(req.tabId);
        if (!rec0) throw new FoldlabError('no-session', 'Start the simulation before running an audit.');
        const profile = manager.profileOf(rec0);
        if (!profile.postures.includes('folded'))
          throw new FoldlabError('unsupported', 'This device has no folded state to compare.');
        // Run unfolded LAST: the page keeps the element list of the most recent audit, and the UI shows the unfolded result.
        const folded = await manager.withTemporaryConfig(req.tabId, { fold: 'folded' }, (rec) =>
          runAudit(manager.engine, rec, profile, req.options),
        );
        const unfolded = await manager.withTemporaryConfig(req.tabId, { fold: 'unfolded' }, (rec) =>
          runAudit(manager.engine, rec, profile, req.options),
        );
        return { unfolded, folded };
      }
      case 'highlight':
        await manager.withTab(req.tabId, () => highlightIssues(manager.engine, req.tabId, req.items));
        return null;
    }
  }
  return handle;
}
