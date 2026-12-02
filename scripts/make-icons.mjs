// Generates the extension icons (PNG) without external dependencies. Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function render(size) {
  const SS = 4,
    n = size * SS;
  const px = new Float32Array(size * size * 4);
  const inRound = (x, y, x0, y0, x1, y1, r) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const cx = Math.min(Math.max(x, x0 + r), x1 - r),
      cy = Math.min(Math.max(y, y0 + r), y1 - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      // The 128px store icon keeps 16px of transparent padding around a 96px artwork (Chrome Web Store guidance).
      const pad = size === 128 ? 0.125 : 0;
      const u = (x / n - pad) / (1 - 2 * pad),
        v = (y / n - pad) / (1 - 2 * pad);
      let c = null;
      if (inRound(u, v, 0.04, 0.04, 0.96, 0.96, 0.22)) c = [37, 99, 235, 1]; // brand blue
      // two screens with a hinge gap
      const panel = (x0) => inRound(u, v, x0, 0.2, x0 + 0.32, 0.8, 0.07);
      if (c && (panel(0.17) || panel(0.51))) c = [255, 255, 255, 1];
      if (c) {
        const o = (Math.floor(y / SS) * size + Math.floor(x / SS)) * 4;
        px[o] += c[0];
        px[o + 1] += c[1];
        px[o + 2] += c[2];
        px[o + 3] += 1;
      }
    }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4,
        a = px[o + 3];
      const d = y * (size * 4 + 1) + 1 + x * 4;
      raw[d] = a ? Math.round(px[o] / a) : 0;
      raw[d + 1] = a ? Math.round(px[o + 1] / a) : 0;
      raw[d + 2] = a ? Math.round(px[o + 2] / a) : 0;
      raw[d + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
for (const s of [16, 32, 48, 128]) writeFileSync(`public/icons/icon-${s}.png`, render(s));
console.log('icons written');
