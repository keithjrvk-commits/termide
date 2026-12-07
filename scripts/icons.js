#!/usr/bin/env node
/**
 * Generates the TermIDE PWA icons as PNGs with no image dependencies:
 * a tiny software rasterizer + a minimal PNG encoder.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---------- PNG encoding ----------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- rasterizer ----------
class Canvas {
  constructor(size) {
    this.size = size;
    this.px = Buffer.alloc(size * size * 4);
  }

  blend(x, y, [r, g, b], a) {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size || a <= 0) return;
    a = Math.min(1, a);
    const i = (y * this.size + x) * 4;
    const dstA = this.px[i + 3] / 255;
    const outA = a + dstA * (1 - a);
    if (outA <= 0) return;
    for (let k = 0; k < 3; k++) {
      const src = [r, g, b][k];
      const dst = this.px[i + k];
      this.px[i + k] = Math.round((src * a + dst * dstA * (1 - a)) / outA);
    }
    this.px[i + 3] = Math.round(outA * 255);
  }

  /** Fills a rounded rectangle; colorAt(x, y) returns [r, g, b]. */
  fillRoundRect(x0, y0, x1, y1, radius, colorAt) {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const hx = (x1 - x0) / 2 - radius;
    const hy = (y1 - y0) / 2 - radius;
    for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
      for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const qx = Math.abs(px - cx) - hx;
        const qy = Math.abs(py - cy) - hy;
        const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
        const aa = Math.max(0, Math.min(1, 0.5 - sd));
        if (aa > 0) this.blend(x, y, colorAt(px, py), aa);
      }
    }
  }

  line(x0, y0, x1, y1, width, color, alpha = 1) {
    const r = width / 2;
    const vx = x1 - x0;
    const vy = y1 - y0;
    const len2 = vx * vx + vy * vy || 1;
    const minX = Math.floor(Math.min(x0, x1) - r - 1);
    const maxX = Math.ceil(Math.max(x0, x1) + r + 1);
    const minY = Math.floor(Math.min(y0, y1) - r - 1);
    const maxY = Math.ceil(Math.max(y0, y1) + r + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const t = Math.max(0, Math.min(1, ((px - x0) * vx + (py - y0) * vy) / len2));
        const d = Math.hypot(px - (x0 + t * vx), py - (y0 + t * vy));
        const aa = Math.max(0, Math.min(1, r - d + 0.5));
        if (aa > 0) this.blend(x, y, color, aa * alpha);
      }
    }
  }
}

function drawIcon(size, { maskable }) {
  const c = new Canvas(size);
  const bgTop = [16, 23, 27];
  const bgBottom = [9, 12, 14];

  const pad = maskable ? 0 : size * 0.02;
  const radius = maskable ? 0 : size * 0.22;
  c.fillRoundRect(pad, pad, size - pad, size - pad, radius, (x, y) => {
    const t = y / (size - 1);
    return [0, 1, 2].map((k) => Math.round(bgTop[k] + (bgBottom[k] - bgTop[k]) * t));
  });

  const green = [61, 220, 132];
  const u = size;
  const stroke = u * 0.085;

  // Glow behind the glyph.
  c.line(u * 0.3, u * 0.31, u * 0.47, u * 0.5, stroke * 2.8, green, 0.1);
  c.line(u * 0.47, u * 0.5, u * 0.3, u * 0.69, stroke * 2.8, green, 0.1);
  c.line(u * 0.55, u * 0.69, u * 0.71, u * 0.69, stroke * 2.8, green, 0.1);

  // Chevron ">" and underscore "_".
  c.line(u * 0.3, u * 0.31, u * 0.47, u * 0.5, stroke, green);
  c.line(u * 0.47, u * 0.5, u * 0.3, u * 0.69, stroke, green);
  c.line(u * 0.55, u * 0.69, u * 0.71, u * 0.69, stroke, green);

  return encodePng(size, size, c.px);
}

const outDir = path.resolve(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });
const outputs = [
  ['icon-192.png', 192, { maskable: false }],
  ['icon-512.png', 512, { maskable: false }],
  ['icon-maskable-192.png', 192, { maskable: true }],
  ['icon-maskable-512.png', 512, { maskable: true }],
];
for (const [name, size, opts] of outputs) {
  fs.writeFileSync(path.join(outDir, name), drawIcon(size, opts));
  console.log(`wrote icons/${name} (${size}x${size}${opts.maskable ? ', maskable' : ''})`);
}
