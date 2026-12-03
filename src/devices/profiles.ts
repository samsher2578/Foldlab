import { DEVICE_ROWS, type DeviceRow } from './data';
import type { DeviceProfile, DisplaySpec, SourceRef } from './types';

/** Date the specification sources were read (see docs/DEVICE_DATA.md). */
export const SPECS_CHECKED_ON = '2026-12-02';

const ref = (r?: [string, string], checkedOn = SPECS_CHECKED_ON): SourceRef | undefined =>
  r ? { label: r[0], url: r[1], checkedOn } : undefined;

/**
 * Physical resolution and the CSS viewport are DIFFERENT numbers. css = round(physical / dpr) is only a derivation;
 * when a source states the CSS viewport (Chrome DevTools preset) it overrides the derivation via `cssv`.
 */
const display = ([w, h, dpr, diag]: DeviceRow['cv'], cssOverride?: [number, number]): DisplaySpec => ({
  resolution: { width: w, height: h },
  dpr,
  css: cssOverride
    ? { width: cssOverride[0], height: cssOverride[1] }
    : { width: Math.round(w / dpr), height: Math.round(h / dpr) },
  ...(diag === undefined ? {} : { diagonalInches: diag }),
});

function dualSpan(r: DeviceRow): [number, number] {
  const [w, h, dpr] = r.mn;
  return [Math.round(w / dpr) + (r.gap ?? 0), Math.round(h / dpr)];
}

function toProfile(r: DeviceRow): DeviceProfile {
  const dual = r.kind === 'dual';
  const tri = r.cat === 'tri-fold';
  const physicalSource = ref(r.ph, r.chk);
  const cssSource = ref(r.css, r.chk);
  const notes = [r.note].filter(Boolean).join(' ');
  return {
    id: r.id,
    manufacturer: r.b,
    model: r.m,
    family: r.f,
    ...(r.y ? { releaseYear: r.y } : {}),
    ...(r.on ? { releasedOn: r.on } : {}),
    category: r.cat,
    displayKind: dual ? 'dual-screen' : 'continuous',
    cover: display(r.cv, r.cssv?.[0]),
    // A dual-screen's spanned CSS size includes the hinge gap (physical pixels count only the panels).
    main: display(r.mn, r.cssv?.[1] ?? (dual ? dualSpan(r) : undefined)),
    orientations: ['portrait', 'landscape'],
    postures: r.post ?? (dual || tri ? ['unfolded', 'folded'] : ['unfolded', 'half-folded', 'folded']),
    hinge: {
      axis: r.cat === 'flip-foldable' ? 'horizontal' : 'vertical',
      gapCss: dual ? (r.gap ?? 0) : 0,
      position: 0.5,
    },
    userAgent: {
      androidVersion: r.a,
      modelToken: r.t,
      ...(r.ios ? { kind: r.cat === 'tablet' ? ('ipad' as const) : ('ios' as const) } : {}),
    },
    source: { label: r.src[0], url: r.src[1] },
    verification: r.st,
    ...(physicalSource ? { physicalSource } : {}),
    ...(cssSource ? { cssSource } : {}),
    availability: r.concept ? ('conceptual' as const) : ('released' as const),
    ...(r.rel ? { releaseEvidence: r.rel } : {}),
    ...(r.al ? { aliases: r.al } : {}),
    ...(tri ? { hingeCount: r.hc ?? 2 } : {}),
    ...(r.partial ? { emulation: 'partial' as const, emulationNote: r.partial } : {}),
    ...(notes ? { notes } : {}),
  };
}

export const BUILT_IN_DEVICES: DeviceProfile[] = DEVICE_ROWS.map(toProfile);

export const DEFAULT_DEVICE_ID = 'samsung-galaxy-z-fold5';

export const getBuiltInDevice = (id: string): DeviceProfile | undefined =>
  BUILT_IN_DEVICES.find((d) => d.id === id);
