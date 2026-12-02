/** Read width/height/format from PNG, JPEG or WebP bytes without decoding (used to verify exports). */
export type DetectedImage = { format: 'png' | 'jpeg' | 'webp'; width: number; height: number };

export function readImageInfo(b: Uint8Array): DetectedImage | null {
  const u16be = (o: number) => ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
  const u32be = (o: number) =>
    (((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0)) >>> 0;
  const u24le = (o: number) => (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8) | ((b[o + 2] ?? 0) << 16);
  const ascii = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  // PNG
  if (b.length > 24 && b[0] === 0x89 && ascii(1, 3) === 'PNG')
    return { format: 'png', width: u32be(16), height: u32be(20) };
  // JPEG: walk markers to the first SOFn
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) {
        o++;
        continue;
      }
      const marker = b[o + 1] ?? 0;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        o += 2;
        continue;
      }
      const len = u16be(o + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { format: 'jpeg', height: u16be(o + 5), width: u16be(o + 7) };
      }
      o += 2 + len;
    }
    return null;
  }
  // WebP (RIFF....WEBP + VP8 / VP8L / VP8X)
  if (b.length > 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const kind = ascii(12, 4);
    if (kind === 'VP8X') return { format: 'webp', width: u24le(24) + 1, height: u24le(27) + 1 };
    if (kind === 'VP8L') {
      const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
      return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ')
      return {
        format: 'webp',
        width: ((b[26] ?? 0) | ((b[27] ?? 0) << 8)) & 0x3fff,
        height: ((b[28] ?? 0) | ((b[29] ?? 0) << 8)) & 0x3fff,
      };
  }
  return null;
}
