import type { DeviceProfile, FoldState, Orientation } from '@/devices/types';
import type { SessionRecord, SimulationConfig } from '@/emulation/types';
import type { AuditOptions, AuditResult } from '@/audit/types';
import type { PanelGeometry } from '@/emulation/geometry';

export interface TargetInfo {
  tabId: number;
  windowId: number;
  url: string;
  title: string;
  restricted: boolean;
}

export type ConfigPatch = Partial<Omit<SimulationConfig, 'customViewport' | 'customDpr'>> & {
  /** `null` clears a custom value. */
  customViewport?: { width: number; height: number } | null;
  customDpr?: number | null;
};

export type ScreenshotMode = 'current' | 'folded' | 'unfolded' | 'full-page' | 'both';

/**
 * A capture at the browser's NATIVE resolution (css size x DPR). Export resolution/format are applied later, locally,
 * from this source: the simulated viewport and DPR are never changed to alter an export.
 */
export interface ScreenshotResult {
  /** PNG bytes, base64 (no data: prefix). */
  png: string;
  /** Native pixel size of the PNG. */
  width: number;
  height: number;
  /** CSS size that was captured (the viewport, or the full document height for full-page captures). */
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  capturedAt: number;
  fold: FoldState;
  orientation: Orientation;
  deviceName: string;
  fullPage: boolean;
  /** Full-page only: the page was longer than the reliable capture limit and was cut off. */
  truncated: boolean;
  /** Full-page only: full document height in CSS px before any truncation. */
  documentCssHeight?: number;
}

export type Request =
  | { type: 'getTarget' }
  | { type: 'getSession'; tabId: number }
  | {
      type: 'start';
      tabId: number;
      config: SimulationConfig;
      customProfile?: DeviceProfile;
      geometry?: PanelGeometry;
    }
  | { type: 'geometry'; tabId: number; geometry: PanelGeometry }
  | { type: 'remeasure'; tabId: number; geometry: PanelGeometry }
  | {
      type: 'fitWindow';
      tabId: number;
      geometry: PanelGeometry;
      screen: { left: number; top: number; width: number; height: number };
    }
  | { type: 'restoreWindow'; tabId: number }
  | { type: 'update'; tabId: number; patch: ConfigPatch; customProfile?: DeviceProfile }
  | { type: 'stop'; tabId: number }
  | { type: 'reload'; tabId: number; bypassCache?: boolean }
  | { type: 'navigate'; tabId: number; url: string }
  | { type: 'screenshot'; tabId: number; mode: ScreenshotMode }
  | { type: 'audit'; tabId: number; options: AuditOptions }
  | { type: 'auditCompare'; tabId: number; options: AuditOptions }
  | {
      type: 'highlight';
      tabId: number;
      items: { id: number; severity: 'error' | 'warning' | 'info' }[] | null;
    };

export type RequestType = Request['type'];

export interface ErrorPayload {
  code: string;
  message: string;
}

export type Response<T = unknown> = { ok: true; data: T } | { ok: false; error: ErrorPayload };

export interface ResponseMap {
  getTarget: TargetInfo | null;
  getSession: SessionRecord | null;
  start: SessionRecord;
  update: SessionRecord;
  geometry: SessionRecord | null;
  remeasure: SessionRecord | null;
  fitWindow: FitWindowResult;
  restoreWindow: null;
  stop: { warnings: string[] };
  reload: null;
  navigate: null;
  screenshot: ScreenshotResult[];
  audit: AuditResult;
  auditCompare: { unfolded: AuditResult; folded: AuditResult };
  highlight: null;
}

export interface FitWindowResult {
  width: number;
  height: number;
  clamped: boolean;
  scale: number;
  /** Where the window was placed (centered on the screen when possible). */
  left: number;
  top: number;
  actualWidth: number;
  actualHeight: number;
  /** Horizontal empty space (px) left of the page's right edge because Chrome refused a narrower window. */
  blankPx: number;
}

export const SESSIONS_KEY = 'foldlab:sessions';
