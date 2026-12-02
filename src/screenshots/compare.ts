/** Comparison helpers. A pixel difference is only meaningful between screenshots of the same size and kind. */

export interface Comparable {
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  width: number;
  height: number;
  fullPage: boolean;
}

/**
 * Pixel-difference measurements are offered only when both captures show the same viewport size at the same pixel
 * density (so a pixel in A corresponds to the same CSS position in B). Otherwise the images can still be viewed
 * together, but a numeric difference would be misleading.
 */
export function comparability(a: Comparable, b: Comparable): { ok: boolean; reason: string } {
  if (a.fullPage !== b.fullPage)
    return { ok: false, reason: 'One is a full-page capture and the other a viewport capture.' };
  if (a.cssWidth !== b.cssWidth)
    return { ok: false, reason: `Different viewport widths (${a.cssWidth} vs ${b.cssWidth} CSS px).` };
  if (a.cssHeight !== b.cssHeight)
    return { ok: false, reason: `Different heights (${a.cssHeight} vs ${b.cssHeight} CSS px).` };
  if (Math.abs(a.dpr - b.dpr) > 0.001)
    return { ok: false, reason: `Different pixel densities (${a.dpr}× vs ${b.dpr}×).` };
  if (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1) {
    return { ok: false, reason: 'The captured images have different pixel sizes.' };
  }
  return { ok: true, reason: '' };
}

export interface DiffStats {
  total: number;
  different: number;
  percent: number;
}

/** Count pixels whose largest channel difference exceeds `threshold` (0-255). Inputs must have identical size. */
export function diffStats(a: Uint8ClampedArray, b: Uint8ClampedArray, threshold = 16): DiffStats {
  const total = Math.floor(Math.min(a.length, b.length) / 4);
  let different = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const d = Math.max(
      Math.abs((a[o] as number) - (b[o] as number)),
      Math.abs((a[o + 1] as number) - (b[o + 1] as number)),
      Math.abs((a[o + 2] as number) - (b[o + 2] as number)),
    );
    if (d > threshold) different++;
  }
  return { total, different, percent: total ? (different / total) * 100 : 0 };
}

/** Fit a source into a box preserving proportions (never stretches). */
export function containFit(srcW: number, srcH: number, boxW: number, boxH: number) {
  const s = Math.min(boxW / srcW, boxH / srcH);
  const w = Math.max(1, Math.round(srcW * s));
  const h = Math.max(1, Math.round(srcH * s));
  return { x: Math.round((boxW - w) / 2), y: Math.round((boxH - h) / 2), w, h, scale: s };
}
