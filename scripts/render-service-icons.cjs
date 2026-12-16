/**
 * Renders the pixel service icons in src/data/service-icons.json to 512×512 PNGs.
 *
 *   node scripts/render-service-icons.cjs [outDir] [--sheet sheet.png] [--set service|tool]
 *
 * Each icon sits on a strict 16×16 grid (24px per pixel, so 384px of art) centred on a
 * flat #FF5A36 square with 64px padding. Pixels are #151515, no anti-aliasing.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// --set tool renders src/data/tool-icons.json instead of the service set.
const setAt = process.argv.indexOf('--set');
const SET = setAt >= 0 ? process.argv.splice(setAt, 2)[1] : 'service';
const ICONS = require(`../src/data/${SET}-icons.json`);
const SIZE = 512;
const GRID = 16;
const CELL = 24;
const PAD = (SIZE - GRID * CELL) / 2;
const BG = [0xff, 0x5a, 0x36];
const FG = [0x15, 0x15, 0x15];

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
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const encodePng = (w, h, rgb) => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/** Places a pattern on the 16×16 grid, centred. Returns the set of filled cells. */
const toGrid = (rows) => {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  if (w > GRID || h > GRID) throw new Error(`pattern is ${w}×${h}, larger than ${GRID}×${GRID}`);
  const ox = Math.floor((GRID - w) / 2);
  const oy = Math.floor((GRID - h) / 2);
  const cells = [];
  rows.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && cells.push([ox + x, oy + y])));
  return cells;
};

const paint = (rgb, stride, x0, y0, w, h, color) => {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      const i = (y * stride + x) * 3;
      rgb[i] = color[0];
      rgb[i + 1] = color[1];
      rgb[i + 2] = color[2];
    }
};

const renderIcon = (rows) => {
  const rgb = Buffer.alloc(SIZE * SIZE * 3);
  paint(rgb, SIZE, 0, 0, SIZE, SIZE, BG);
  for (const [x, y] of toGrid(rows)) paint(rgb, SIZE, PAD + x * CELL, PAD + y * CELL, CELL, CELL, FG);
  return rgb;
};

const args = process.argv.slice(2);
const sheetAt = args.indexOf('--sheet');
const sheetPath = sheetAt >= 0 ? args.splice(sheetAt, 2)[1] : null;
const outDir = path.resolve(args[0] || path.join(__dirname, '..', 'public', 'images', 'service-icons'));
fs.mkdirSync(outDir, { recursive: true });

const entries = Object.entries(ICONS);
const rendered = entries.map(([id, { rows }]) => {
  const rgb = renderIcon(rows);
  fs.writeFileSync(path.join(outDir, `${id}.png`), encodePng(SIZE, SIZE, rgb));
  return rgb;
});
console.log(`wrote ${entries.length} icons to ${outDir}`);

// Optional preview: all icons in a 5-column sheet at quarter size.
if (sheetPath) {
  const T = SIZE / 4;
  const GAP = 8;
  const cols = 5;
  const w = cols * T + (cols + 1) * GAP;
  const h = Math.ceil(rendered.length / cols) * (T + GAP) + GAP;
  const sheet = Buffer.alloc(w * h * 3, 0xff);
  rendered.forEach((rgb, n) => {
    const sx = GAP + (n % cols) * (T + GAP);
    const sy = GAP + Math.floor(n / cols) * (T + GAP);
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        const s = (y * 4 * SIZE + x * 4) * 3;
        const d = ((sy + y) * w + sx + x) * 3;
        sheet[d] = rgb[s];
        sheet[d + 1] = rgb[s + 1];
        sheet[d + 2] = rgb[s + 2];
      }
  });
  fs.writeFileSync(sheetPath, encodePng(w, h, sheet));
  console.log(`preview sheet: ${sheetPath}`);
}
