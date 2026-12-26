/*
 * Makes every site icon from the logo's bird (public/images/logo/freetool-icon.svg): white on the
 * brand purple. Run after changing the logo or colour, then raise ?v= in app/layout.tsx:
 *
 *   node scripts/build-icons.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const root = new URL('..', import.meta.url).pathname;
const logo = readFileSync(`${root}public/images/logo/freetool-icon.svg`, 'utf8');
const [x, y, w, h] = logo.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
const bird = logo.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '').replace(/fill="(?!none)[^"]*"/g, 'fill="#fff"');

/** `width`: how much of the tile the bird spans. `bold`: extra outline, so thin wings survive tiny sizes. */
const tile = ({ width = 0.8, bold = 0, radius = 14 } = {}) => {
  const k = (64 * width) / w;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="#5b2be0"/><g transform="translate(${32 - k * (x + w / 2)} ${32 - k * (y + h / 2)}) scale(${k})" fill="#fff" stroke="#fff" stroke-width="${bold}" stroke-linejoin="round">${bird}</g></svg>`;
};
const png = (svg, size) => sharp(Buffer.from(svg), { density: 72 * Math.max(1, size / 16) }).resize(size, size).png().toBuffer();

const tiny = tile({ width: 0.94, bold: 16, radius: 12 }); // 16px
const small = tile({ width: 0.9, bold: 7 });
const large = tile({ width: 0.78, bold: 1 });
const square = tile({ width: 0.74, bold: 1, radius: 0 }); // iPhones round the corners themselves

/** A .ico holding PNG images. */
const ico = async (sizes) => {
  const images = await Promise.all(sizes.map((s) => png(s < 24 ? tiny : small, s)));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  images.forEach((img, i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = sizes[i];
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(img.length, e + 8);
    head.writeUInt32LE(at, e + 12);
    at += img.length;
  });
  return Buffer.concat([head, ...images]);
};

const save = (name, data) => writeFileSync(root + name, data);
save('public/favicon.svg', small);
save('app/favicon.ico', await ico([16, 32, 48]));
for (const [name, svg, size] of [
  ['public/favicon', small, 48],
  ['public/icon-192', large, 192],
  ['public/icon-512', large, 512],
  ['public/apple-touch-icon', square, 180],
]) {
  const data = await png(svg, size);
  save(`${name}.png`, data);
  save(`${name}.webp`, await sharp(data).webp({ lossless: true }).toBuffer());
}
save('app/icon.png', await png(small, 96));
