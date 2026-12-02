/**
 * Screenshot export math and encoding. Captures are taken once at the browser's NATIVE resolution (css size x DPR);
 * everything here runs locally on that capture. The simulated viewport and DPR are never changed to export at a
 * different size.
 */

export type ExportResolution = '1x' | '2x' | 'native' | 'custom';
export type ExportFormat = 'png' | 'jpeg' | 'webp';
export type CustomMode = 'width' | 'scale';

export interface ExportSettings {
  resolution: ExportResolution;
  /** For resolution 'custom': target width in px, or a scale factor relative to the CSS viewport. */
  customMode: CustomMode;
  customWidth: number;
  customScale: number;
  format: ExportFormat;
  /** 0.1 - 1; used by JPEG and WebP only. */
  quality: number;
}

export const DEFAULT_EXPORT: ExportSettings = {
  resolution: '1x',
  customMode: 'width',
  customWidth: 1080,
  customScale: 1.5,
  format: 'png',
  quality: 0.92,
};

export const MAX_EXPORT_SIDE = 16384;
export const MAX_EXPORT_PIXELS = 100_000_000;

export interface SourceDims {
  cssWidth: number;
  cssHeight: number;
  /** Native pixel size of the captured PNG. */
  width: number;
  height: number;
}

export interface ExportSize {
  width: number;
  height: number;
  /** Output pixels per CSS pixel. */
  scale: number;
  /** The output is larger than the capture: pixels are interpolated, there is no extra detail. */
  upscaled: boolean;
  /** The request was reduced to stay within safe canvas limits. */
  limited: boolean;
}

const clampInt = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

/** Output dimensions for a capture. Aspect ratio is always preserved (never stretched). */
export function computeExportSize(src: SourceDims, s: ExportSettings): ExportSize {
  let scale: number;
  switch (s.resolution) {
    case '1x':
      scale = 1;
      break;
    case '2x':
      scale = 2;
      break;
    case 'native':
      scale = src.width / src.cssWidth;
      break;
    default:
      scale = s.customMode === 'width' ? Math.max(16, s.customWidth) / src.cssWidth : s.customScale;
  }
  scale = Math.max(0.01, scale);
  let width: number;
  let height: number;
  if (s.resolution === 'native') {
    width = src.width;
    height = src.height;
  } else if (s.resolution === 'custom' && s.customMode === 'width') {
    width = Math.max(16, Math.round(s.customWidth));
    height = Math.round((src.height * width) / src.width); // keep the captured aspect ratio exactly
  } else {
    width = Math.round(src.cssWidth * scale);
    height = Math.round(src.cssHeight * scale);
  }
  let limited = false;
  const shrink = Math.min(
    1,
    MAX_EXPORT_SIDE / Math.max(width, height),
    Math.sqrt(MAX_EXPORT_PIXELS / (width * height)),
  );
  if (shrink < 1) {
    width = Math.floor(width * shrink);
    height = Math.floor(height * shrink);
    scale *= shrink;
    limited = true;
  }
  width = clampInt(width, 1, MAX_EXPORT_SIDE);
  height = clampInt(height, 1, MAX_EXPORT_SIDE);
  return { width, height, scale, upscaled: width > src.width + 1 || height > src.height + 1, limited };
}

export const MIME: Record<ExportFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
export const EXT: Record<ExportFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

/** Rough file size BEFORE encoding (real web pages vary a lot); the gallery shows the actual size afterwards. */
export function estimateBytes(
  size: { width: number; height: number },
  format: ExportFormat,
  quality: number,
): number {
  const px = size.width * size.height;
  if (format === 'png') return Math.round(px * 0.55);
  const jpeg = px * (0.04 + 0.3 * Math.min(1, Math.max(0.1, quality)));
  return Math.round(format === 'jpeg' ? jpeg : jpeg * 0.7);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1)} MB`;
}

export function describeResolution(s: ExportSettings): string {
  switch (s.resolution) {
    case '1x':
      return '1× (CSS pixels)';
    case '2x':
      return '2× (high resolution)';
    case 'native':
      return 'Native (device pixel ratio)';
    default:
      return s.customMode === 'width' ? `Custom ${s.customWidth}px wide` : `Custom ${s.customScale}×`;
  }
}

/** Sanitise stored/user settings (never trust persisted data). */
export function sanitizeExport(raw: unknown): ExportSettings {
  const d = { ...DEFAULT_EXPORT };
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  if (
    r.resolution === '1x' ||
    r.resolution === '2x' ||
    r.resolution === 'native' ||
    r.resolution === 'custom'
  )
    d.resolution = r.resolution;
  if (r.customMode === 'width' || r.customMode === 'scale') d.customMode = r.customMode;
  if (typeof r.customWidth === 'number' && r.customWidth >= 16 && r.customWidth <= MAX_EXPORT_SIDE)
    d.customWidth = Math.round(r.customWidth);
  if (typeof r.customScale === 'number' && r.customScale >= 0.1 && r.customScale <= 8)
    d.customScale = Math.round(r.customScale * 100) / 100;
  if (r.format === 'png' || r.format === 'jpeg' || r.format === 'webp') d.format = r.format;
  if (typeof r.quality === 'number' && r.quality >= 0.1 && r.quality <= 1)
    d.quality = Math.round(r.quality * 100) / 100;
  return d;
}

// ---- encoding (browser APIs; runs in the side panel) --------------------------------------------------------------

type Drawable = ImageBitmap | OffscreenCanvas;

/**
 * Resample `source` (a PNG blob) to `size` and encode. Same-size PNG exports return the capture untouched (no
 * re-encode). Large downscales are done in halving steps with high-quality smoothing to avoid aliasing.
 */
export async function renderExport(
  source: Blob,
  size: { width: number; height: number },
  format: ExportFormat,
  quality: number,
): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  try {
    if (format === 'png' && bitmap.width === size.width && bitmap.height === size.height) return source;
    let cur: Drawable = bitmap;
    let cw = bitmap.width;
    let ch = bitmap.height;
    while (cw / 2 >= size.width && ch / 2 >= size.height) {
      const nw = Math.max(size.width, Math.floor(cw / 2));
      const nh = Math.max(size.height, Math.floor(ch / 2));
      const step = new OffscreenCanvas(nw, nh);
      const sctx = step.getContext('2d');
      if (!sctx) throw new Error('2D canvas is not available');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(cur, 0, 0, nw, nh);
      cur = step;
      cw = nw;
      ch = nh;
    }
    const out = new OffscreenCanvas(size.width, size.height);
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    if (format === 'jpeg') {
      ctx.fillStyle = '#ffffff'; // JPEG has no alpha
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, 0, 0, size.width, size.height);
    const blob = await out.convertToBlob({ type: MIME[format], ...(format === 'png' ? {} : { quality }) });
    if (blob.type !== MIME[format]) throw new Error(`This browser could not encode ${format.toUpperCase()}.`);
    return blob;
  } finally {
    bitmap.close();
  }
}

export function base64ToBlob(b64: string, type = 'image/png'): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
