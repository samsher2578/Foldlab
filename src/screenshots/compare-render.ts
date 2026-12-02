import { comparability, containFit, diffStats, type DiffStats } from './compare';
import type { ShotItem } from './gallery';

export type CompareMode = 'side' | 'slider' | 'overlay' | 'diff';

/** Above this many pixels per image the in-browser difference is refused (memory). */
export const MAX_DIFF_PIXELS = 36_000_000;

async function bitmapOf(i: ShotItem) {
  return createImageBitmap(i.source);
}

/** Visual difference between two comparable captures: dimmed baseline with differing pixels in red. */
export async function renderDiff(a: ShotItem, b: ShotItem): Promise<{ blob: Blob; stats: DiffStats }> {
  const c = comparability(a.meta, b.meta);
  if (!c.ok) throw new Error(c.reason);
  const w = Math.min(a.meta.width, b.meta.width);
  const h = Math.min(a.meta.height, b.meta.height);
  if (w * h > MAX_DIFF_PIXELS) throw new Error('These captures are too large to compare pixel by pixel.');
  const [ba, bb] = await Promise.all([bitmapOf(a), bitmapOf(b)]);
  try {
    const read = (bm: ImageBitmap) => {
      const cv = new OffscreenCanvas(w, h);
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('2D canvas is not available');
      ctx.drawImage(bm, 0, 0);
      return ctx.getImageData(0, 0, w, h);
    };
    const da = read(ba);
    const db = read(bb);
    const stats = diffStats(da.data, db.data);
    const out = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      const d = Math.max(
        Math.abs((da.data[o] as number) - (db.data[o] as number)),
        Math.abs((da.data[o + 1] as number) - (db.data[o + 1] as number)),
        Math.abs((da.data[o + 2] as number) - (db.data[o + 2] as number)),
      );
      if (d > 16) {
        out.data[o] = 230;
        out.data[o + 1] = 40;
        out.data[o + 2] = 40;
      } else {
        const g = (da.data[o] as number) * 0.3 + 178;
        out.data[o] = out.data[o + 1] = out.data[o + 2] = Math.min(255, g);
      }
      out.data[o + 3] = 255;
    }
    const cv = new OffscreenCanvas(w, h);
    cv.getContext('2d')?.putImageData(out, 0, 0);
    return { blob: await cv.convertToBlob({ type: 'image/png' }), stats };
  } finally {
    ba.close();
    bb.close();
  }
}

/** Compose the current comparison view into one PNG (never stretches: each image is contain-fitted). */
export async function renderComparison(
  a: ShotItem,
  b: ShotItem,
  mode: CompareMode,
  param: number, // slider position or overlay opacity, 0..1
): Promise<Blob> {
  if (mode === 'diff') return (await renderDiff(a, b)).blob;
  const [ba, bb] = await Promise.all([bitmapOf(a), bitmapOf(b)]);
  try {
    const cap = 1600;
    const label = 28;
    const draw = (
      ctx: OffscreenCanvasRenderingContext2D,
      bm: ImageBitmap,
      x: number,
      y: number,
      w: number,
      h: number,
    ) => {
      const f = containFit(bm.width, bm.height, w, h);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bm, x + f.x, y + f.y, f.w, f.h);
    };
    if (mode === 'side') {
      const h = Math.min(cap, Math.max(ba.height, bb.height));
      const wa = Math.round((ba.width * h) / ba.height);
      const wb = Math.round((bb.width * h) / bb.height);
      const cv = new OffscreenCanvas(wa + wb + 24, h + label);
      const ctx = cv.getContext('2d');
      if (!ctx) throw new Error('2D canvas is not available');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = '#15181e';
      ctx.font = '16px sans-serif';
      ctx.fillText('Baseline', 4, 19);
      ctx.fillText('Comparison', wa + 24 + 4, 19);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(ba, 0, label, wa, h);
      ctx.drawImage(bb, wa + 24, label, wb, h);
      return cv.convertToBlob({ type: 'image/png' });
    }
    const w = Math.min(cap, Math.max(ba.width, bb.width));
    const h = Math.round((ba.height * w) / ba.width);
    const cv = new OffscreenCanvas(w, h);
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    draw(ctx, ba, 0, 0, w, h);
    if (mode === 'overlay') {
      ctx.globalAlpha = param;
      draw(ctx, bb, 0, 0, w, h);
      ctx.globalAlpha = 1;
    } else {
      const x = Math.round(w * param);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, 0, w - x, h);
      ctx.clip();
      draw(ctx, bb, 0, 0, w, h);
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 1, 0, 2, h);
    }
    return cv.convertToBlob({ type: 'image/png' });
  } finally {
    ba.close();
    bb.close();
  }
}
