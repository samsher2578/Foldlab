import type { DeviceProfile, DisplaySpec, FoldState, HingeAxis, Orientation } from '@/devices/types';
import {
  ZOOM_MAX,
  ZOOM_MIN,
  type DisplayFeature,
  type ResolvedEmulation,
  type SimulationConfig,
  type ZoomSetting,
} from './types';

export const shapeOf = (w: number, h: number): Orientation => (h >= w ? 'portrait' : 'landscape');
export const flipAxis = (a: HingeAxis): HingeAxis => (a === 'vertical' ? 'horizontal' : 'vertical');

/** Returns the fold states a profile really supports, in UI order. */
export function supportedFoldStates(profile: DeviceProfile): FoldState[] {
  const order: FoldState[] = ['unfolded', 'half-folded', 'folded'];
  return order.filter((s) => profile.postures.includes(s));
}

/** Swap a size for the opposite orientation. */
export const rotateSize = (s: { width: number; height: number }) => ({ width: s.height, height: s.width });

/**
 * Computes the display feature (fold line / hinge gap) in CSS px for a viewport.
 * The feature is centred on `position` along the axis perpendicular to the fold line:
 *  vertical fold line   -> offset along X, gap occupies [offset, offset + gap)
 *  horizontal fold line -> offset along Y
 */
export function hingeFeature(
  viewport: { width: number; height: number },
  axis: HingeAxis,
  gapCss: number,
  position: number,
): DisplayFeature {
  const extent = axis === 'vertical' ? viewport.width : viewport.height;
  const offset = Math.max(0, Math.min(extent - gapCss, Math.round(extent * position - gapCss / 2)));
  return { orientation: axis, offset, maskLength: gapCss };
}

/** The rectangle (CSS px) that the hinge/fold occupies in the viewport. */
export function hingeRect(viewport: { width: number; height: number }, f: DisplayFeature) {
  return f.orientation === 'vertical'
    ? { x: f.offset, y: 0, width: Math.max(f.maskLength, 0), height: viewport.height }
    : { x: 0, y: f.offset, width: viewport.width, height: Math.max(f.maskLength, 0) };
}

/** Pure resolution of a user config + device profile into concrete emulation parameters. */
export function resolveEmulation(profile: DeviceProfile, config: SimulationConfig): ResolvedEmulation {
  const notes: string[] = [];

  let fold: FoldState = config.fold;
  if (!profile.postures.includes(fold)) {
    notes.push(`${profile.model} does not support the ${fold} state; using unfolded.`);
    fold = 'unfolded';
  }

  const displayKey: 'cover' | 'main' = fold === 'folded' ? 'cover' : 'main';
  const spec: DisplaySpec = profile[displayKey];
  const baseShape = shapeOf(spec.css.width, spec.css.height);

  let viewport = { ...spec.css };
  let orientation: Orientation = config.orientation;
  if (!profile.orientations.includes(orientation)) {
    notes.push(`${profile.model} does not support ${orientation}; using ${baseShape}.`);
    orientation = baseShape;
  }

  if (config.customViewport) {
    viewport = { ...config.customViewport };
    orientation = shapeOf(viewport.width, viewport.height);
  } else if (orientation !== baseShape) {
    viewport = rotateSize(viewport);
  }

  // The hinge axis is defined for the MAIN display's base shape. If the final viewport is rotated
  // relative to it, the physical fold line is rotated too.
  const mainBase = shapeOf(profile.main.css.width, profile.main.css.height);
  const rotated = shapeOf(viewport.width, viewport.height) !== mainBase;
  const axis = rotated ? flipAxis(profile.hinge.axis) : profile.hinge.axis;

  let displayFeature: DisplayFeature | null = null;
  let posture: 'continuous' | 'folded' = 'continuous';

  if (displayKey === 'main') {
    if (fold === 'half-folded') {
      posture = 'folded';
      displayFeature = hingeFeature(viewport, axis, profile.hinge.gapCss, profile.hinge.position);
    } else if (profile.displayKind === 'dual-screen') {
      // Two physical panels: the hinge gap is always present when spanned.
      displayFeature = hingeFeature(viewport, axis, profile.hinge.gapCss, profile.hinge.position);
    }
  }

  return {
    width: viewport.width,
    height: viewport.height,
    dpr: config.customDpr ?? spec.dpr,
    mobile: config.userAgentMode === 'mobile',
    orientation,
    screenOrientation:
      orientation === 'portrait'
        ? { type: 'portraitPrimary', angle: 0 }
        : { type: 'landscapePrimary', angle: 90 },
    posture,
    displayFeature,
    segments: displayFeature ? 2 : 1,
    display: displayKey,
    touch: config.touch,
    fold,
    notes,
  };
}

/**
 * Visual scale for the emulated viewport. 'fit' scales down (never up) to the measured area; a number is a fixed zoom.
 * Scale is purely visual: the page still sees the full CSS viewport and DPR.
 */
export function computeScale(
  zoom: ZoomSetting,
  emulated: { width: number; height: number },
  area: { width: number; height: number },
): number {
  if (zoom !== 'fit') return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) * 1000) / 1000;
  if (area.width <= 0 || area.height <= 0) return 1;
  const s = Math.min(1, area.width / emulated.width, area.height / emulated.height);
  if (s > 0.99) return 1; // snap: a 1-2px difference must not produce 0.998 blur
  // Chrome rejects scale <= 0; keep a sane floor and round to avoid sub-pixel churn.
  return Math.max(0.1, Math.round(s * 1000) / 1000);
}

export function inputDefaults(
  profile: DeviceProfile,
  prefs: Pick<SimulationConfig, 'touch' | 'userAgentMode'>,
): Pick<SimulationConfig, 'touch' | 'userAgentMode'> {
  // Desktop presets never emulate touch or a mobile user agent, whatever the handheld preference is.
  return profile.category === 'desktop'
    ? { touch: false, userAgentMode: 'desktop' }
    : { touch: prefs.touch, userAgentMode: prefs.userAgentMode };
}

/** Default config for a profile. */
export function defaultConfig(profile: DeviceProfile): SimulationConfig {
  const base = shapeOf(profile.main.css.width, profile.main.css.height);
  return {
    profileId: profile.id,
    fold: 'unfolded',
    orientation: base,
    ...inputDefaults(profile, { touch: true, userAgentMode: 'mobile' }),
    zoom: 'fit',
  };
}

/** Patch that rotates the device 90 degrees (custom viewports swap width/height; profiles flip orientation). */
export function rotationPatch(
  config: SimulationConfig,
  resolved: ResolvedEmulation | null,
): Partial<SimulationConfig> & { customViewport?: { width: number; height: number } } {
  if (config.customViewport) {
    return { customViewport: rotateSize(config.customViewport) };
  }
  const current = resolved?.orientation ?? config.orientation;
  return { orientation: current === 'portrait' ? 'landscape' : 'portrait' };
}

/**
 * Patch for switching fold state. Moving between the cover and the main display resets the orientation to the NEW
 * display's natural shape (e.g. an iPhone Duo unfolds landscape-shaped but folds into a portrait cover), so the cover
 * does not appear rotated just because the main display's natural shape differs.
 */
export function foldPatch(
  profile: DeviceProfile,
  config: SimulationConfig,
  target: FoldState,
): { fold: FoldState; orientation?: Orientation; customViewport?: null } {
  const usesCover = (f: FoldState) => f === 'folded';
  if (usesCover(config.fold) === usesCover(target)) return { fold: target };
  const next = usesCover(target) ? profile.cover : profile.main;
  return { fold: target, orientation: shapeOf(next.css.width, next.css.height), customViewport: null };
}
