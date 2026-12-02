import type { DeviceProfile, DisplaySpec, ValidationIssue } from './types';

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export const LIMITS = { minCss: 100, maxCss: 4000, minDpr: 0.5, maxDpr: 6, maxGap: 400 } as const;

/** `gapCss` > 0 means the physical resolution counts only the pixels of the panels, not the hinge gap between them. */
function validateDisplay(
  name: string,
  d: DisplaySpec | undefined,
  out: ValidationIssue[],
  gapCss = 0,
  gapAxis: 'x' | 'y' = 'x',
  cssSourced = false,
): void {
  if (!d) {
    out.push({ field: name, message: 'missing display spec' });
    return;
  }
  const { css, resolution, dpr } = d;
  if (!isInt(css?.width) || !isInt(css?.height) || css.width < LIMITS.minCss || css.height < LIMITS.minCss) {
    out.push({ field: `${name}.css`, message: `CSS size must be integers >= ${LIMITS.minCss}` });
  } else if (css.width > LIMITS.maxCss || css.height > LIMITS.maxCss) {
    out.push({ field: `${name}.css`, message: `CSS size must be <= ${LIMITS.maxCss}` });
  }
  if (
    !isInt(resolution?.width) ||
    !isInt(resolution?.height) ||
    resolution.width <= 0 ||
    resolution.height <= 0
  ) {
    out.push({ field: `${name}.resolution`, message: 'physical resolution must be positive integers' });
  }
  if (!isNum(dpr) || dpr < LIMITS.minDpr || dpr > LIMITS.maxDpr) {
    out.push({ field: `${name}.dpr`, message: `DPR must be between ${LIMITS.minDpr} and ${LIMITS.maxDpr}` });
  }
  // Physical resolution must be consistent with CSS size x DPR (guards against mixing the two up).
  // Skipped when a source states the CSS viewport directly (it then reflects the OS display-size setting, which
  // legitimately differs from physical / dpr).
  if (!cssSourced && isNum(dpr) && isInt(css?.width) && isInt(resolution?.width) && resolution.width > 0) {
    const expected = (css.width - (gapAxis === 'x' ? gapCss : 0)) * dpr;
    if (Math.abs(expected - resolution.width) / resolution.width > 0.03) {
      out.push({
        field: `${name}.css`,
        message: `CSS width ${css.width} x DPR ${dpr} = ${Math.round(expected)} does not match physical width ${resolution.width}`,
      });
    }
  }
}

/** Returns an empty array when the profile is valid. Safe on untrusted input: never throws. */
export function validateDeviceProfile(p: DeviceProfile): ValidationIssue[] {
  if (
    !p ||
    typeof p !== 'object' ||
    !p.hinge ||
    typeof p.hinge !== 'object' ||
    !p.source ||
    typeof p.source !== 'object'
  ) {
    return [{ field: 'profile', message: 'profile is missing required structure (hinge/source)' }];
  }
  const out: ValidationIssue[] = [];
  if (!p.id || !/^[a-z0-9][a-z0-9-]*$/.test(p.id))
    out.push({ field: 'id', message: 'id must be kebab-case' });
  if (!p.model?.trim()) out.push({ field: 'model', message: 'model is required' });
  if (!p.manufacturer?.trim()) out.push({ field: 'manufacturer', message: 'manufacturer is required' });
  const cssSourced = !!p.cssSource?.url;
  validateDisplay('cover', p.cover, out, 0, 'x', cssSourced);
  validateDisplay(
    'main',
    p.main,
    out,
    p.displayKind === 'dual-screen' ? p.hinge?.gapCss : 0,
    p.hinge?.axis === 'vertical' ? 'x' : 'y',
    cssSourced,
  );
  if (!p.orientations?.length)
    out.push({ field: 'orientations', message: 'at least one orientation required' });
  if (!p.postures?.includes('unfolded'))
    out.push({ field: 'postures', message: 'unfolded posture is required' });
  if (p.displayKind === 'dual-screen' && !(p.hinge.gapCss > 0)) {
    out.push({ field: 'hinge.gapCss', message: 'dual-screen devices need a physical hinge gap > 0' });
  }
  if (p.displayKind === 'continuous' && p.hinge.gapCss !== 0) {
    out.push({
      field: 'hinge.gapCss',
      message: 'continuous flexible displays have no physical gap (must be 0)',
    });
  }
  if (!isNum(p.hinge.gapCss) || p.hinge.gapCss < 0 || p.hinge.gapCss > LIMITS.maxGap) {
    out.push({ field: 'hinge.gapCss', message: `hinge gap must be 0-${LIMITS.maxGap}` });
  }
  if (!isNum(p.hinge.position) || p.hinge.position <= 0 || p.hinge.position >= 1) {
    out.push({ field: 'hinge.position', message: 'hinge position must be between 0 and 1 (exclusive)' });
  }
  if (!p.source?.url || !/^https?:\/\//.test(p.source.url))
    out.push({ field: 'source.url', message: 'source URL required' });
  if (
    !['verified', 'physical-verified', 'css-verified', 'estimated', 'unverified'].includes(p.verification)
  ) {
    out.push({ field: 'verification', message: 'invalid verification status' });
  }
  const needPhysical = p.verification === 'verified' || p.verification === 'physical-verified';
  const needCss = p.verification === 'verified' || p.verification === 'css-verified';
  if (needPhysical && !p.physicalSource?.url) {
    out.push({
      field: 'physicalSource',
      message: `${p.verification} profiles must name the page the physical specs were verified against`,
    });
  }
  if (needCss && !p.cssSource?.url) {
    out.push({
      field: 'cssSource',
      message: `${p.verification} profiles must name the source of the CSS viewport/DPR`,
    });
  }
  if (p.emulation === 'partial' && !p.emulationNote) {
    out.push({ field: 'emulationNote', message: 'partial emulation must explain what is missing' });
  }
  return out;
}

export interface CustomDeviceInput {
  name: string;
  kind: 'book-foldable' | 'flip-foldable' | 'dual-screen';
  mainWidth: number;
  mainHeight: number;
  coverWidth: number;
  coverHeight: number;
  dpr: number;
  hingeGap: number;
}

/** Builds a validated custom profile. Custom values are user-supplied, so they are always `unverified`. */
export function buildCustomProfile(
  input: CustomDeviceInput,
  id: string,
): { profile?: DeviceProfile; issues: ValidationIssue[] } {
  const mk = (w: number, h: number): DisplaySpec => ({
    resolution: { width: Math.round(w * input.dpr), height: Math.round(h * input.dpr) },
    dpr: input.dpr,
    css: { width: w, height: h },
  });
  const dual = input.kind === 'dual-screen';
  const profile: DeviceProfile = {
    id,
    manufacturer: 'Custom',
    model: input.name.trim(),
    family: 'Custom',
    category: input.kind,
    displayKind: dual ? 'dual-screen' : 'continuous',
    cover: mk(input.coverWidth, input.coverHeight),
    main: mk(input.mainWidth, input.mainHeight),
    orientations: ['portrait', 'landscape'],
    postures: dual ? ['unfolded', 'folded'] : ['unfolded', 'half-folded', 'folded'],
    hinge: {
      axis: input.kind === 'flip-foldable' ? 'horizontal' : 'vertical',
      gapCss: dual ? input.hingeGap : 0,
      position: 0.5,
    },
    userAgent: { androidVersion: '14', modelToken: input.name.trim() || 'Custom' },
    source: { label: 'User-defined', url: 'https://localhost/custom' },
    verification: 'unverified',
    notes: 'User-defined custom profile.',
    custom: true,
  };
  const issues = validateDeviceProfile(profile);
  return issues.length ? { issues } : { profile, issues };
}
