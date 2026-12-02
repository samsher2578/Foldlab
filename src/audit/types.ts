export type Severity = 'error' | 'warning' | 'info';
/** measured = a geometric/computed-style fact; heuristic = a pattern that MAY be a problem. */
export type Confidence = 'measured' | 'heuristic';

export type IssueKind =
  | 'horizontal-overflow'
  | 'element-outside-viewport'
  | 'hinge-collision'
  | 'hinge-obstructed-control'
  | 'fixed-width'
  | 'clipped-text'
  | 'small-touch-target'
  | 'fixed-position'
  | 'webflow';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AuditIssue {
  /** Index usable with the highlight API (valid until the next audit). */
  id: number;
  kind: IssueKind;
  severity: Severity;
  confidence: Confidence;
  title: string;
  description: string;
  selector: string;
  tag: string;
  textSnippet: string;
  rect: Rect;
  measurements: Record<string, number | string>;
  suggestion: string;
}

export interface AuditOptions {
  /** Simulated viewport in CSS px. Used instead of documentElement.clientWidth because Chrome's mobile emulation
   *  expands the layout viewport to fit overflowing content. */
  viewport: { width: number; height: number };
  /** Hinge / fold rectangle in CSS px (null when the current state has none). */
  hinge: { rect: Rect; physicalGap: boolean } | null;
  webflow: boolean;
  maxIssues: number;
}

export interface WebflowInfo {
  detected: boolean;
  signals: string[];
  /** Webflow's default breakpoint for the current viewport width, derived from the width (measured). */
  breakpoint: string;
  notes: string[];
}

export interface DocumentMetrics {
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number;
  segments: number;
}

export interface AuditSummary {
  error: number;
  warning: number;
  info: number;
  measured: number;
  heuristic: number;
  total: number;
}

export interface AuditResult {
  url: string;
  title: string;
  takenAt: number;
  metrics: DocumentMetrics;
  issues: AuditIssue[];
  summary: AuditSummary;
  webflow: WebflowInfo | null;
  truncated: boolean;
  /** Simulation context, filled in by the background (simulated, not real hardware). */
  context?: {
    deviceName: string;
    fold: string;
    orientation: string;
    viewport: { width: number; height: number; dpr: number };
    hinge: Rect | null;
    simulated: true;
  };
}
