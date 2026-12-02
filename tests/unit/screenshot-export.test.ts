import { describe, expect, it } from 'vitest';
import { comparability, containFit, diffStats } from '@/screenshots/compare';
import { planEviction } from '@/screenshots/gallery';
import {
  DEFAULT_EXPORT,
  computeExportSize,
  estimateBytes,
  formatBytes,
  sanitizeExport,
  type ExportSettings,
} from '@/screenshots/export';
import { readImageInfo } from '@/screenshots/image-info';
import { crc32, makeZip, uniqueNames } from '@/screenshots/zip';

const S = (o: Partial<ExportSettings> = {}): ExportSettings => ({ ...DEFAULT_EXPORT, ...o });
// The documented example: CSS viewport 466 x 678 at DPR 3 -> native capture 1398 x 2034.
const duo = { cssWidth: 466, cssHeight: 678, width: 1398, height: 2034 };

describe('export size calculation', () => {
  it('matches the documented example for 1x / 2x / native', () => {
    expect(computeExportSize(duo, S({ resolution: '1x' }))).toMatchObject({
      width: 466,
      height: 678,
      upscaled: false,
    });
    expect(computeExportSize(duo, S({ resolution: '2x' }))).toMatchObject({
      width: 932,
      height: 1356,
      upscaled: false,
    });
    expect(computeExportSize(duo, S({ resolution: 'native' }))).toMatchObject({
      width: 1398,
      height: 2034,
      upscaled: false,
    });
  });
  it('custom width/scale preserve the aspect ratio and flag upscaling beyond the capture', () => {
    const w = computeExportSize(duo, S({ resolution: 'custom', customMode: 'width', customWidth: 700 }));
    expect(w).toMatchObject({ width: 700, height: Math.round((2034 * 700) / 1398), upscaled: false });
    const k = computeExportSize(duo, S({ resolution: 'custom', customMode: 'scale', customScale: 1.5 }));
    expect(k).toMatchObject({ width: 699, height: 1017, upscaled: false });
    const up = computeExportSize(duo, S({ resolution: 'custom', customMode: 'scale', customScale: 4 }));
    expect(up).toMatchObject({ width: 1864, height: 2712, upscaled: true });
    for (const r of [w, k, up]) expect(Math.abs(r.width / r.height - 1398 / 2034)).toBeLessThan(0.005);
  });
  it('DPR 1: 2x is an upscale (there is no extra detail); DPR 2/3: 2x is not', () => {
    const dpr1 = { cssWidth: 260, cssHeight: 512, width: 260, height: 512 };
    expect(computeExportSize(dpr1, S({ resolution: '2x' })).upscaled).toBe(true);
    expect(computeExportSize(dpr1, S({ resolution: 'native' })).upscaled).toBe(false);
    const dpr2 = { cssWidth: 382, cssHeight: 720, width: 764, height: 1440 };
    expect(computeExportSize(dpr2, S({ resolution: '2x' }))).toMatchObject({
      width: 764,
      height: 1440,
      upscaled: false,
    });
  });
  it('fractional DPR keeps the real captured size for native', () => {
    const f = { cssWidth: 690, cssHeight: 829, width: 1811, height: 2176 }; // 690 x 2.625 = 1811.25
    expect(computeExportSize(f, S({ resolution: 'native' }))).toMatchObject({ width: 1811, height: 2176 });
    expect(computeExportSize(f, S({ resolution: '1x' }))).toMatchObject({ width: 690, height: 829 });
  });
  it('limits absurd requests and says so', () => {
    const full = { cssWidth: 690, cssHeight: 5397, width: 1811, height: 14167 };
    const r = computeExportSize(full, S({ resolution: 'custom', customMode: 'scale', customScale: 8 }));
    expect(r.limited).toBe(true);
    expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(16384);
    expect(Math.abs(r.width / r.height - 690 / 5397)).toBeLessThan(0.01);
  });
  it('estimates are ordered sensibly and byte formatting is readable', () => {
    const sz = { width: 1000, height: 1000 };
    expect(estimateBytes(sz, 'jpeg', 0.5)).toBeLessThan(estimateBytes(sz, 'jpeg', 1));
    expect(estimateBytes(sz, 'webp', 0.8)).toBeLessThan(estimateBytes(sz, 'jpeg', 0.8));
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB');
  });
  it('sanitises stored export preferences', () => {
    expect(sanitizeExport(null)).toEqual(DEFAULT_EXPORT);
    expect(
      sanitizeExport({ resolution: 'huge', format: 'gif', quality: 5, customWidth: -3, customScale: 99 }),
    ).toEqual(DEFAULT_EXPORT);
    expect(
      sanitizeExport({
        resolution: 'native',
        format: 'webp',
        quality: 0.7,
        customMode: 'scale',
        customScale: 2,
      }),
    ).toMatchObject({
      resolution: 'native',
      format: 'webp',
      quality: 0.7,
      customMode: 'scale',
      customScale: 2,
    });
  });
});

describe('image header reader', () => {
  it('reads PNG, JPEG (SOF0 after other segments) and the three WebP variants', () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 5, 0x76, 0, 0, 8,
      0xe2, 8, 6, 0, 0, 0,
    ]);
    expect(readImageInfo(png)).toEqual({ format: 'png', width: 1398, height: 2274 });
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x03, 0xf2, 0x02, 0xaa, 3, 1, 0x22, 0, 2,
      0x11, 1, 3, 0x11, 1,
    ]);
    expect(readImageInfo(jpeg)).toEqual({ format: 'jpeg', width: 682, height: 1010 });
    const riff = (kind: string, payload: number[]) =>
      Uint8Array.from(
        [...'RIFF']
          .map((c) => c.charCodeAt(0))
          .concat(
            [0, 0, 0, 0],
            [...'WEBP'].map((c) => c.charCodeAt(0)),
            [...kind].map((c) => c.charCodeAt(0)),
            [0, 0, 0, 0],
            payload,
            new Array(16).fill(0),
          ),
      );
    const x = riff('VP8X', [0, 0, 0, 0, 0xe1, 0x01, 0, 0xf1, 0x03, 0]); // width-1=481, height-1=1009
    expect(readImageInfo(x)).toEqual({ format: 'webp', width: 482, height: 1010 });
    const lossy = riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0xd2, 0x01, 0xf2, 0x03]);
    expect(readImageInfo(lossy)).toEqual({ format: 'webp', width: 466, height: 1010 });
    expect(readImageInfo(Uint8Array.from([1, 2, 3]))).toBeNull();
  });
});

describe('zip writer', () => {
  it('writes a valid STORE archive with correct CRCs and unique, safe names', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(uniqueNames(['a.png', 'a.png', 'b/c:d.png'])).toEqual(['a.png', 'a-2.png', 'b_c_d.png']);
    const zip = makeZip([
      { name: 'a.txt', data: new TextEncoder().encode('hello') },
      { name: 'b.txt', data: new TextEncoder().encode('world!') },
    ]);
    const dv = new DataView(zip.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(dv.getUint32(end, true)).toBe(0x06054b50);
    expect(dv.getUint16(end + 10, true)).toBe(2); // entries
  });
});

describe('comparison helpers', () => {
  const base = { cssWidth: 466, cssHeight: 678, dpr: 3, width: 1398, height: 2034, fullPage: false };
  it('offers pixel differences only for like-for-like captures', () => {
    expect(comparability(base, { ...base }).ok).toBe(true);
    expect(comparability(base, { ...base, width: 1399 }).ok).toBe(true); // 1px rounding
    expect(comparability(base, { ...base, cssWidth: 690 }).ok).toBe(false);
    expect(comparability(base, { ...base, dpr: 2, width: 932, height: 1356 }).reason).toMatch(/densit/);
    expect(comparability(base, { ...base, fullPage: true }).reason).toMatch(/full-page/);
    expect(comparability(base, { ...base, cssHeight: 900 }).ok).toBe(false);
  });
  it('counts differing pixels above a threshold', () => {
    const a = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 10, 10, 10, 255, 0, 0, 0, 255]);
    const b = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 12, 12, 12, 255, 40, 0, 0, 255]);
    expect(diffStats(a, b, 16)).toEqual({ total: 4, different: 2, percent: 50 });
  });
  it('contain-fit never stretches', () => {
    const f = containFit(466, 678, 300, 300);
    expect(Math.abs(f.w / f.h - 466 / 678)).toBeLessThan(0.01);
    expect(f.h).toBe(300);
    expect(f.x).toBeGreaterThan(0);
  });
});

describe('gallery memory limits', () => {
  const it3 = (id: number, bytes: number, prot = false) => ({ id, bytes, protected: prot });
  it('evicts the oldest items first to stay within the item limit', () => {
    const items = Array.from({ length: 12 }, (_, k) => it3(12 - k, 1000)); // newest first: ids 12..1
    expect(planEviction(items, 1000, { maxItems: 12, maxBytes: 1e9 })).toEqual([1]);
  });
  it('evicts by total bytes and keeps baseline/comparison until nothing else is left', () => {
    const items = [it3(4, 100), it3(3, 100), it3(2, 100, true), it3(1, 100, true)]; // 1 and 2 are protected
    expect(planEviction(items, 150, { maxItems: 12, maxBytes: 400 })).toEqual([3, 4]);
    expect(planEviction(items, 450, { maxItems: 12, maxBytes: 400 })).toEqual([3, 4, 1, 2]);
    expect(planEviction([], 10)).toEqual([]);
  });
});
