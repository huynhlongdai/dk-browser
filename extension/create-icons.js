/**
 * Generates extension PNG icons using only Node.js built-ins (zlib + Buffer).
 * No npm packages needed — run with: node create-icons.js
 */

const zlib = require("zlib");
const fs = require("fs");
const path = require("path");

const OUT_DIR = path.join(__dirname, "images");
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  const table = [];
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput));
  return Buffer.concat([lenBuf, typeBytes, data, crcBuf]);
}

function makePng(size, drawFn) {
  const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type: RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  // Raw pixel data: each row has a filter byte (0) + RGB pixels
  const rawRows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3, 0);
    row[0] = 0; // filter type None
    for (let x = 0; x < size; x++) {
      const [r, g, b] = drawFn(x, y, size);
      row[1 + x * 3] = r;
      row[1 + x * 3 + 1] = g;
      row[1 + x * 3 + 2] = b;
    }
    rawRows.push(row);
  }

  const rawData = Buffer.concat(rawRows);
  const compressed = zlib.deflateSync(rawData);

  return Buffer.concat([
    PNG_SIG,
    chunk("IHDR", ihdr),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ─── Draw function: gradient bg + white lightning bolt ───────────────────────

function drawIcon(x, y, size) {
  const cx = size / 2, cy = size / 2;
  const r = size / 2;
  const dx = x - cx, dy = y - cy;

  // Outside circle → transparent-ish (dark bg)
  if (Math.sqrt(dx * dx + dy * dy) > r - 0.5) {
    return [15, 15, 20]; // near-black edge
  }

  // Gradient: indigo (#6366f1) → violet (#8b5cf6)
  const t = (x + y) / (size * 2);
  const bg = [
    Math.round(0x63 + (0x8b - 0x63) * t),
    Math.round(0x66 + (0x5c - 0x66) * t),
    Math.round(0xf1 + (0xf6 - 0xf1) * t),
  ];

  // Lightning bolt: simple polygon check
  const nx = x / size, ny = y / size;
  const inBolt = isInLightningBolt(nx, ny);
  if (inBolt) return [255, 255, 255];

  return bg;
}

function isInLightningBolt(nx, ny) {
  // Simplified lightning bolt as two triangles
  // Top-right half → goes down-left
  // Bottom-left half → goes down-right
  const cx = 0.5, cy = 0.5;
  const s = 0.28; // scale

  // Top triangle: apex at (0.58, 0.18), goes to (0.42, 0.52), (0.65, 0.52)
  const t1 = inTriangle(nx, ny, 0.58, 0.18, 0.38, 0.52, 0.62, 0.52);
  // Bottom triangle: (0.35, 0.48), (0.60, 0.48), (0.42, 0.82)
  const t2 = inTriangle(nx, ny, 0.35, 0.48, 0.60, 0.48, 0.42, 0.82);

  return t1 || t2;
}

function sign(px, py, ax, ay, bx, by) {
  return (px - bx) * (ay - by) - (ax - bx) * (py - by);
}

function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = sign(px, py, ax, ay, bx, by);
  const d2 = sign(px, py, bx, by, cx, cy);
  const d3 = sign(px, py, cx, cy, ax, ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

// ─── Generate all sizes ───────────────────────────────────────────────────────

const SIZES = [16, 32, 48, 128];

for (const size of SIZES) {
  const png = makePng(size, drawIcon);
  const outPath = path.join(OUT_DIR, `icon${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`✓ Created ${outPath} (${png.length} bytes)`);
}

console.log("\nAll icons generated successfully.");
