import type { ExportFormat, ExportResolution } from './export';
import type { ScreenshotResult } from '@/types/messages';

/** Memory limits for the in-panel gallery: screenshots live only in this panel's memory and are never persisted. */
export const GALLERY_LIMITS = { maxItems: 12, maxBytes: 192 * 1024 * 1024 } as const;

export interface ShotOut {
  blob: Blob;
  /** Object URL for thumbnails/preview/download. Revoked when the item is removed or re-exported. */
  url: string;
  width: number;
  height: number;
  format: ExportFormat;
  quality: number;
  resolution: ExportResolution;
  upscaled: boolean;
  limited: boolean;
}

export interface ShotItem {
  id: number;
  meta: Omit<ScreenshotResult, 'png'>;
  /** The native-resolution PNG exactly as captured. */
  source: Blob;
  out: ShotOut;
}

/** Bytes held by an item (the export shares the capture's blob when no re-encode was needed). */
export const itemBytes = (i: Pick<ShotItem, 'source' | 'out'>): number =>
  i.source.size + (i.out.blob === i.source ? 0 : i.out.blob.size);

export const totalBytes = (items: Pick<ShotItem, 'source' | 'out'>[]): number =>
  items.reduce((n, i) => n + itemBytes(i), 0);

/**
 * Which items to drop (oldest first) so that adding `incomingBytes` keeps within limits. Items marked protected
 * (baseline / comparison) are only dropped when nothing else is left to drop.
 */
export function planEviction(
  items: { id: number; bytes: number; protected: boolean }[], // newest first
  incomingBytes: number,
  limits: { maxItems: number; maxBytes: number } = GALLERY_LIMITS,
): number[] {
  const drop: number[] = [];
  let count = items.length + 1;
  let bytes = items.reduce((n, i) => n + i.bytes, 0) + incomingBytes;
  const oldestFirst = [...items].reverse();
  const order = [...oldestFirst.filter((i) => !i.protected), ...oldestFirst.filter((i) => i.protected)];
  for (const it of order) {
    if (count <= limits.maxItems && bytes <= limits.maxBytes) break;
    drop.push(it.id);
    count--;
    bytes -= it.bytes;
  }
  return drop;
}

export const timeLabel = (t: number): string =>
  new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const stateLabel = (m: Pick<ShotItem['meta'], 'fold' | 'orientation' | 'fullPage'>): string =>
  `${m.fold === 'folded' ? 'Folded' : m.fold === 'half-folded' ? 'Half-folded' : 'Unfolded'} · ${
    m.orientation === 'portrait' ? 'Portrait' : 'Landscape'
  }`;
