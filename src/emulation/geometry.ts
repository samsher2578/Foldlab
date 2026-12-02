/**
 * Browser content-area measurement WITHOUT looking at the (emulated) page.
 *
 * Once emulation is on, window.innerWidth/innerHeight inside the tab are the EMULATED values, so they cannot be used
 * to learn the real tab area (stale values / feedback loops). Instead the side panel reports its own geometry (which is
 * never emulated) and the window size from chrome.windows. The content width is `windowWidth - panelWidth - kW`
 * and the height is `panelHeight + kH`, where the two constants (panel borders/header) are CALIBRATED once, while the
 * tab is still un-emulated, from the real host viewport. No hard-coded browser UI sizes are assumed.
 */

export interface PanelGeometry {
  panelWidth: number;
  panelHeight: number;
  windowWidth: number;
  windowHeight: number;
}

export interface Area {
  width: number;
  height: number;
}

export interface AreaCalibration {
  w: number;
  h: number;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export const isGeometry = (g: unknown): g is PanelGeometry =>
  !!g &&
  typeof g === 'object' &&
  ['panelWidth', 'panelHeight', 'windowWidth', 'windowHeight'].every((k) => {
    const v = (g as Record<string, unknown>)[k];
    return finite(v) && v >= 0 && v <= 20000;
  });

/** Plausible side-panel/browser chrome offsets. Anything outside means the geometry is not from a docked side panel. */
const CAL_W = { min: 0, max: 120 };
const CAL_H = { min: -20, max: 160 };

export function calibrate(host: Area, g: PanelGeometry): AreaCalibration | null {
  if (host.width <= 0 || host.height <= 0) return null;
  const cal = { w: g.windowWidth - g.panelWidth - host.width, h: host.height - g.panelHeight };
  if (cal.w < CAL_W.min || cal.w > CAL_W.max || cal.h < CAL_H.min || cal.h > CAL_H.max) return null;
  return cal;
}

export function availableArea(g: PanelGeometry, cal: AreaCalibration): Area {
  return {
    width: Math.max(0, Math.round(g.windowWidth - g.panelWidth - cal.w)),
    height: Math.max(0, Math.round(g.panelHeight + cal.h)),
  };
}

/** Ignore sub-2px jitter so scrollbar/rounding noise does not cause CDP churn. */
export const sameArea = (a: Area, b: Area, tol = 2): boolean =>
  Math.abs(a.width - b.width) < tol && Math.abs(a.height - b.height) < tol;

export interface WindowTarget {
  width: number;
  height: number;
  /** True when the screen is too small for the requested scale and the page will be scaled down to fit. */
  clamped: boolean;
  /** Scale the page will have once the window is resized (<= requested). */
  scale: number;
}

/**
 * Window size that makes the tab content area equal to the emulated viewport at the scale that will really apply,
 * so the page fills the area with no empty margin. The scale is reduced when the screen cannot hold the requested
 * size (otherwise the window would be sized for a bigger page than is shown, leaving a blank strip).
 */
export function windowTargetFor(
  emulated: Area,
  scale: number,
  area: Area,
  win: { width: number; height: number },
  screen: Area,
): WindowTarget {
  const chromeW = win.width - area.width; // side panel + borders
  const chromeH = win.height - area.height; // tab strip, toolbar, infobar
  const maxAreaW = Math.max(1, screen.width - chromeW);
  const maxAreaH = Math.max(1, screen.height - chromeH);
  const effective = Math.min(scale, maxAreaW / emulated.width, maxAreaH / emulated.height);
  const clamped = effective < scale - 0.001;
  const areaW = Math.ceil(emulated.width * effective);
  const areaH = Math.ceil(emulated.height * effective);
  return {
    width: Math.max(360, Math.min(areaW + chromeW, screen.width)),
    height: Math.max(320, Math.min(areaH + chromeH, screen.height)),
    clamped,
    scale: Math.round(effective * 1000) / 1000,
  };
}
