/**
 * Device profile model.
 *
 * IMPORTANT terminology:
 *  - "resolution" is PHYSICAL pixels.
 *  - "css" values are CSS viewport pixels (what the website sees) = physical / dpr (rounded).
 *  - Portrait/natural orientation: width < height for the display shape described.
 */

export type DeviceFamily =
  | 'Samsung Galaxy Z Fold'
  | 'Samsung Galaxy Z Flip'
  | 'Samsung Galaxy Z TriFold'
  | 'Google Pixel Fold'
  | 'OnePlus Open'
  | 'OPPO Find N'
  | 'OPPO Find N Flip'
  | 'Motorola Razr'
  | 'Microsoft Surface Duo'
  | 'Huawei Mate X'
  | 'Huawei Mate XT'
  | 'Apple iPhone Duo'
  | 'Huawei Pocket'
  | 'Honor Magic V'
  | 'Honor Magic V Flip'
  | 'Xiaomi MIX Fold'
  | 'Xiaomi MIX Flip'
  | 'Xiaomi 18 Fold'
  | 'vivo X Fold'
  | 'vivo X Flip'
  | 'Tecno Phantom V Fold'
  | 'Tecno Phantom V Flip'
  | 'Infinix Zero Flip'
  | 'nubia Flip'
  | 'nubia Fold'
  | 'Apple iPhone'
  | 'Apple iPad'
  | 'OnePlus Pad'
  | 'Google Pixel Tablet'
  | 'Xiaomi Pad'
  | 'Lenovo Tab'
  | 'Honor MagicPad'
  | 'Samsung Galaxy A'
  | 'OnePlus Phone'
  | 'Xiaomi Phone'
  | 'Nothing Phone'
  | 'Motorola Edge'
  | 'vivo X'
  | 'Realme GT'
  | 'POCO F'
  | 'POCO X'
  | 'Infinix Note'
  | 'Tecno Camon'
  | 'Honor Phone'
  | 'Huawei Phone'
  | 'Sony Xperia'
  | 'ASUS ROG Phone'
  | 'OPPO Phone'
  | 'Realme Phone'
  | 'vivo V'
  | 'Fairphone'
  | 'Motorola Moto G'
  | 'Royole FlexPai'
  | 'Huawei MatePad'
  | 'Samsung Galaxy S'
  | 'Samsung Galaxy Tab'
  | 'Google Pixel'
  | 'Conceptual'
  | 'Custom';

/** book = folds like a book (vertical hinge in natural portrait); flip = clamshell (horizontal hinge). */
export type DeviceCategory =
  'book-foldable' | 'flip-foldable' | 'dual-screen' | 'tri-fold' | 'phone' | 'tablet';

/** continuous = one flexible panel (fold crease, no gap); dual-screen = two panels with a physical hinge gap. */
export type DisplayKind = 'continuous' | 'dual-screen';

/**
 * Verification is tracked separately for the two kinds of numbers, because a documented PHYSICAL resolution says
 * nothing about the CSS viewport (that depends on the OS density/display-size setting):
 *  verified          = physical resolution/diagonal AND CSS viewport/DPR both come from named sources
 *  physical-verified = physical resolution/diagonal matched a fetched page; CSS viewport/DPR are DERIVED (css = physical / dpr)
 *  css-verified      = CSS viewport/DPR come from a named source (e.g. Chrome DevTools device presets); physical not confirmed
 *  estimated         = recalled/approximated; at most partially confirmed
 *  unverified        = user-defined
 */
export type VerificationStatus =
  'verified' | 'physical-verified' | 'css-verified' | 'estimated' | 'unverified';

/**
 * released   = a real product that has been announced and sold
 * conceptual = a generic, clearly experimental profile that is NOT a real product (for testing layouts)
 */
export type Availability = 'released' | 'conceptual';
/** Where the existence/release of a product was confirmed. 'third-party' = press only; no manufacturer page was read. */
export type ReleaseEvidence = 'manufacturer' | 'third-party';

export interface SourceRef {
  label: string;
  url: string;
  /** ISO date the page was read. */
  checkedOn: string;
}

export type Orientation = 'portrait' | 'landscape';
export type FoldState = 'unfolded' | 'half-folded' | 'folded';
export type HingeAxis = 'vertical' | 'horizontal';

export interface DisplaySpec {
  /** Physical pixels (width x height, natural portrait orientation). */
  resolution: { width: number; height: number };
  /** Device pixel ratio the OS reports for this display. */
  dpr: number;
  /** CSS viewport size in natural orientation. Derived = round(resolution / dpr) unless noted. */
  css: { width: number; height: number };
  /** Diagonal in inches, informational. */
  diagonalInches?: number;
}

export interface HingeSpec {
  /** Axis of the fold line when the unfolded display is in its natural (portrait) orientation. */
  axis: HingeAxis;
  /** Physical gap in CSS px that the page cannot render under (0 for a continuous flexible display). */
  gapCss: number;
  /** Where the fold sits as a fraction of the axis length (0.5 = centred). */
  position: number;
}

export interface UserAgentSpec {
  /** 'ios'/'ipad' devices get a Safari-style UA (no client hints). Rendering is still done by Chrome (Blink), not WebKit. */
  kind?: 'android' | 'ios' | 'ipad';
  /** Android version, or the iOS version with an underscore (e.g. '27_0') when kind is 'ios'. */
  androidVersion: string;
  /** Model token placed in the UA string. */
  modelToken: string;
}

export interface DeviceProfile {
  id: string;
  manufacturer: string;
  model: string;
  family: DeviceFamily;
  releaseYear?: number;
  category: DeviceCategory;
  displayKind: DisplayKind;
  /** Display used when folded/closed. For dual-screen devices this is a single screen. */
  cover: DisplaySpec;
  /** Display used when unfolded/spanned. */
  main: DisplaySpec;
  orientations: Orientation[];
  /** Postures the device really supports. 'folded' = closed/single-screen, 'half-folded' = partially open. */
  postures: FoldState[];
  hinge: HingeSpec;
  userAgent: UserAgentSpec;
  source: { label: string; url: string };
  verification: VerificationStatus;
  /** Page the PHYSICAL resolution/diagonal were verified against. */
  physicalSource?: SourceRef;
  /** Page that states the CSS viewport / DPR (e.g. Chrome DevTools device preset). */
  cssSource?: SourceRef;
  /** Extra search terms (the picker also searches model, manufacturer, family). */
  aliases?: string[];
  /** 'partial' = Chrome cannot represent every physical feature of this device; `emulationNote` says what is missing. */
  emulation?: 'full' | 'partial';
  emulationNote?: string;
  /** Number of hinges (tri-fold = 2). */
  hingeCount?: number;
  /** Defaults to 'released' for real products and custom devices. */
  availability?: Availability;
  /** How the product's release was confirmed. Absent = not individually recorded (only the spec source is). */
  releaseEvidence?: ReleaseEvidence;
  /** Release month, ISO 'YYYY-MM' when known. */
  releasedOn?: string;
  notes?: string;
  custom?: boolean;
}

export interface ValidationIssue {
  field: string;
  message: string;
}
