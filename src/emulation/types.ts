import type { DeviceProfile, FoldState, Orientation } from '@/devices/types';

export type UserAgentMode = 'mobile' | 'desktop';

/** Visual zoom only: never changes the simulated CSS viewport or DPR. */
export type ZoomSetting = 'fit' | number;
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 1.5;

/** User-facing simulation settings for a tab. Everything needed to deterministically compute CDP params. */
export interface SimulationConfig {
  /** Built-in or custom profile id. */
  profileId: string;
  fold: FoldState;
  orientation: Orientation;
  touch: boolean;
  userAgentMode: UserAgentMode;
  /** Optional overrides of the profile's CSS viewport / DPR (custom dimensions). */
  customViewport?: { width: number; height: number };
  customDpr?: number;
  /** Scale the emulated viewport down so it fits in the tab. */
  /** 'fit' scales the emulated viewport to the measured browser area; a number is a fixed visual scale (1 = 100%). */
  zoom: ZoomSetting;
}

export type DisplayFeatureOrientation = 'vertical' | 'horizontal';

export interface DisplayFeature {
  orientation: DisplayFeatureOrientation;
  /** Offset of the feature start along the axis perpendicular to it, in CSS px. */
  offset: number;
  /** Size of the physical gap / mask in CSS px (0 = a fold line only). */
  maskLength: number;
}

/** Fully resolved emulation parameters (pure output of resolveEmulation). */
export interface ResolvedEmulation {
  width: number;
  height: number;
  dpr: number;
  mobile: boolean;
  orientation: Orientation;
  screenOrientation: { type: 'portraitPrimary' | 'landscapePrimary'; angle: 0 | 90 };
  /** Browser-level posture. 'folded' only for half-folded states. */
  posture: 'continuous' | 'folded';
  displayFeature: DisplayFeature | null;
  /** Number of viewport segments the page will see. */
  segments: 1 | 2;
  /** Which physical display is active. */
  display: 'cover' | 'main';
  touch: boolean;
  /** Effective fold state after applying device support (unsupported states fall back with a note). */
  fold: FoldState;
  notes: string[];
}

export interface Capabilities {
  /** Device posture + display feature via Emulation.setDeviceMetricsOverride. */
  foldable: 'supported' | 'unsupported' | 'unknown';
  dedicatedPosture: 'supported' | 'unsupported' | 'unknown';
  touchForMouse: 'supported' | 'unsupported' | 'unknown';
  userAgentMetadata: 'supported' | 'unsupported' | 'unknown';
  details: string[];
}

export type SessionStatus = 'active' | 'error';

export interface SessionRecord {
  tabId: number;
  status: SessionStatus;
  config: SimulationConfig;
  /** Custom device profile (only when profileId refers to a custom profile). */
  customProfile?: DeviceProfile;
  resolved: ResolvedEmulation | null;
  startedAt: number;
  url: string;
  originalUserAgent: string;
  hostViewport: { width: number; height: number };
  scale: number;
  capabilities: Capabilities;
  /** True when the UA override was changed after the page loaded (needs reload for request headers). */
  needsReloadForUa: boolean;
  /** UA class the page was last LOADED with (requests already sent). A reload is only needed when it differs from the emulated class. */
  loadedUaClass: UserAgentMode;
  /** Offsets that map side-panel geometry to the tab content area (measured while the tab was NOT emulated). */
  areaCalibration: { w: number; h: number } | null;
  /** Original window bounds, set when Foldlab resized the window ("Fit window to device"). */
  windowRestore?: { left: number; top: number; width: number; height: number; windowId: number };
  /** True when the dedicated posture/feature commands were used (must be cleared on stop). */
  dedicatedActive: boolean;
  /** True once touch-for-mouse emulation has been enabled (must be cleared on stop). */
  touchForMouseActive: boolean;
  lastError?: string;
  notices: string[];
}
