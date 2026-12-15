// Generates the PWA PNG icons (no dependencies). Run: node tools/make-icons.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BLUE = [37, 125, 224];
const WHITE = [255, 255, 255];
const GOLD = [242, 166, 0];

// A wallet: white rounded body with a gold clasp, on a blue background.
// `pad` shrinks the artwork for maskable icons (safe zone = inner 80%).
function wallet(pad) {
  return (x, y, s) => {
    const u = x / s, v = y / s;
    const k = 1 - 2 * pad;
    const X = (u - pad) / k, Y = (v - pad) / k; // artwork coords in 0..1
    const inRound = (x0, y0, x1, y1, r) => {
      const cx = Math.min(Math.max(X, x0 + r), x1 - r);
      const cy = Math.min(Math.max(Y, y0 + r), y1 - r);
      return X >= x0 && X <= x1 && Y >= y0 && Y <= y1 && (X - cx) ** 2 + (Y - cy) ** 2 <= r * r;
    };
    if (inRound(0.62, 0.44, 0.86, 0.6, 0.05)) {
      if ((X - 0.7) ** 2 + (Y - 0.52) ** 2 <= 0.028 ** 2) return [...BLUE, 255];
      return [...GOLD, 255];
    }
    if (inRound(0.2, 0.3, 0.8, 0.74, 0.08)) return [...WHITE, 255];
    if (inRound(0.26, 0.22, 0.7, 0.34, 0.04)) return [220, 234, 250, 255];
    return [...BLUE, 255];
  };
}
function rounded(inner) {
  return (x, y, s) => {
    const r = s * 0.22;
    const cx = Math.min(Math.max(x, r), s - r);
    const cy = Math.min(Math.max(y, r), s - r);
    if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return [0, 0, 0, 0];
    return inner(x, y, s);
  };
}

const out = path.join(__dirname, '..', 'icons');
fs.mkdirSync(out, { recursive: true });
for (const size of [192, 512]) {
  fs.writeFileSync(path.join(out, `icon-${size}.png`), png(size, rounded(wallet(0.04))));
  fs.writeFileSync(path.join(out, `maskable-${size}.png`), png(size, wallet(0.14)));
}
console.log('Icons written to', out);
