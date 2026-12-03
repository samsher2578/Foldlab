import type { DeviceProfile } from '@/devices/types';
import type { EmulationEngine } from '@/emulation/engine';
import type { SessionRecord } from '@/emulation/types';
import type { ScreenshotResult } from '@/types/messages';

/** Read pixel dimensions from a PNG's IHDR chunk (no image decoding needed). */
export function pngSize(base64: string): { width: number; height: number } | null {
  try {
    const bin = atob(base64.slice(0, 48));
    if (bin.charCodeAt(1) !== 0x50 || bin.charCodeAt(2) !== 0x4e || bin.charCodeAt(3) !== 0x47) return null;
    const u32 = (o: number) =>
      ((bin.charCodeAt(o) << 24) |
        (bin.charCodeAt(o + 1) << 16) |
        (bin.charCodeAt(o + 2) << 8) |
        bin.charCodeAt(o + 3)) >>>
      0;
    return { width: u32(16), height: u32(20) };
  } catch {
    return null;
  }
}

/**
 * Hard limits for full-page captures. Chrome renders at most ~16384 device pixels per side reliably (GPU texture
 * limit), and very long pages would make huge messages. Longer pages are cut off and flagged `truncated`.
 */
export const FULL_PAGE_MAX_DEVICE_PX = 16384;
export const FULL_PAGE_MAX_SCROLL_STEPS = 80;

/** Largest CSS height that stays within the device-pixel limit at this DPR. */
export const maxFullPageCssHeight = (dpr: number): number =>
  Math.floor(FULL_PAGE_MAX_DEVICE_PX / Math.max(dpr, 0.1));

const deviceName = (p: DeviceProfile) => `${p.manufacturer} ${p.model}`.replace(/^Custom /, '');

interface Evaluated<T> {
  result?: { value?: T };
  exceptionDetails?: unknown;
}

async function evalValue<T>(
  engine: EmulationEngine,
  tabId: number,
  expression: string,
  awaitPromise = false,
): Promise<T | undefined> {
  const res = await engine.send<Evaluated<T>>(tabId, 'Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise,
  });
  return res.result?.value;
}

export const getScroll = (engine: EmulationEngine, tabId: number) =>
  evalValue<{ x: number; y: number }>(engine, tabId, '({ x: window.scrollX, y: window.scrollY })');

/** Restore a scroll position instantly (ignores CSS scroll-behavior: smooth). */
export const setScroll = (engine: EmulationEngine, tabId: number, pos: { x: number; y: number }) =>
  evalValue(
    engine,
    tabId,
    `window.scrollTo({ left: ${Math.round(pos.x)}, top: ${Math.round(pos.y)}, behavior: 'instant' })`,
  );

/** Capture the emulated viewport (website pixels only; no browser UI, infobar or side panel) at native resolution. */
export async function captureViewport(
  engine: EmulationEngine,
  rec: SessionRecord,
  profile: DeviceProfile,
): Promise<ScreenshotResult> {
  const r = rec.resolved;
  if (!r) throw new Error('No resolved emulation for this session.');
  const res = await engine.atUnitScale(rec, async () => {
    // The capture clip is in DOCUMENT coordinates: it must start where the user has scrolled to, or a scrolled
    // page is captured blank (the top of the document is not rendered).
    const metrics = await engine.send<{ cssVisualViewport?: { pageX?: number; pageY?: number } }>(
      rec.tabId,
      'Page.getLayoutMetrics',
    );
    const at = metrics.cssVisualViewport;
    return engine.send<{ data: string }>(rec.tabId, 'Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { x: at?.pageX ?? 0, y: at?.pageY ?? 0, width: r.width, height: r.height, scale: 1 },
    });
  });
  const size = pngSize(res.data) ?? {
    width: Math.round(r.width * r.dpr),
    height: Math.round(r.height * r.dpr),
  };
  return {
    png: res.data,
    width: size.width,
    height: size.height,
    cssWidth: r.width,
    cssHeight: r.height,
    dpr: r.dpr,
    capturedAt: Date.now(),
    fold: r.fold,
    orientation: r.orientation,
    deviceName: deviceName(profile),
    fullPage: false,
    truncated: false,
  };
}

/**
 * Full-page capture, only where it is technically reliable:
 *  1. scroll through the document in viewport-sized steps so lazy-loaded images/sections load (bounded by a step and
 *     time limit; infinite-scroll pages simply end at the limit and are flagged truncated),
 *  2. wait for images, return to the top so fixed/sticky bars appear once at their top position,
 *  3. capture with captureBeyondViewport using the unchanged layout viewport (vh units and breakpoints are NOT altered),
 *  4. restore the user's scroll position.
 * The document height is capped at 16384 device pixels; longer pages are truncated and flagged.
 */
export async function captureFullPage(
  engine: EmulationEngine,
  rec: SessionRecord,
  profile: DeviceProfile,
): Promise<ScreenshotResult> {
  const r = rec.resolved;
  if (!r) throw new Error('No resolved emulation for this session.');
  const tabId = rec.tabId;
  const saved = (await getScroll(engine, tabId)) ?? { x: 0, y: 0 };
  const heightExpr =
    'Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)';
  try {
    // 1. lazy-load pass
    const started = Date.now();
    let y = 0;
    let steps = 0;
    let docH = (await evalValue<number>(engine, tabId, heightExpr)) ?? r.height;
    while (y < docH - r.height && steps < FULL_PAGE_MAX_SCROLL_STEPS && Date.now() - started < 12000) {
      y = Math.min(y + Math.max(200, Math.floor(r.height * 0.9)), docH);
      await setScroll(engine, tabId, { x: 0, y });
      await new Promise((res) => setTimeout(res, 120));
      docH = (await evalValue<number>(engine, tabId, heightExpr)) ?? docH; // pages may grow while scrolling
      steps++;
    }
    // 2. wait for images that started loading, then go back to the top
    await evalValue(
      engine,
      tabId,
      `Promise.race([Promise.all([...document.images].filter(i => !i.complete).map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))), new Promise(r => setTimeout(r, 2500))]).then(() => true)`,
      true,
    );
    await setScroll(engine, tabId, { x: 0, y: 0 });
    await new Promise((res) => setTimeout(res, 200));
    docH = Math.max((await evalValue<number>(engine, tabId, heightExpr)) ?? docH, r.height);

    // 3. capture
    const maxCss = maxFullPageCssHeight(r.dpr);
    const useH = Math.min(docH, maxCss);
    const res = await engine.atUnitScale(rec, () =>
      engine.send<{ data: string }>(tabId, 'Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: r.width, height: useH, scale: 1 },
      }),
    );
    const size = pngSize(res.data) ?? {
      width: Math.round(r.width * r.dpr),
      height: Math.round(useH * r.dpr),
    };
    return {
      png: res.data,
      width: size.width,
      height: size.height,
      cssWidth: r.width,
      cssHeight: useH,
      dpr: r.dpr,
      capturedAt: Date.now(),
      fold: r.fold,
      orientation: r.orientation,
      deviceName: deviceName(profile),
      fullPage: true,
      truncated: docH > maxCss,
      documentCssHeight: docH,
    };
  } finally {
    // 4. never leave the page scrolled somewhere unexpected
    await setScroll(engine, tabId, saved).catch(() => undefined);
  }
}

export function screenshotFilename(
  s: Pick<ScreenshotResult, 'deviceName' | 'fold' | 'orientation' | 'capturedAt' | 'fullPage'>,
  ext: string,
  width: number,
  height: number,
): string {
  const slug = s.deviceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const stamp = new Date(s.capturedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `foldlab-${slug}-${s.fold}-${s.orientation}${s.fullPage ? '-fullpage' : ''}-${width}x${height}-${stamp}.${ext}`;
}
