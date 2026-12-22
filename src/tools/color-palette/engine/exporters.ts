/*
 * Palette export and import formats. Every text format is produced from the same names and colours.
 * Colours outside sRGB are written in a wide-gamut form where the format has one (CSS OKLCH, SwiftUI
 * Display P3) and mapped into sRGB elsewhere. ASE (Adobe Swatch Exchange) and GPL (GIMP palette)
 * are written and read here; nothing imported is ever run.
 */
import { cssColor, formatColor, srgbBytes, toHex } from './format';
import { inGamut, toGamut } from './gamut';
import { findColors } from './parse';
import { color, convert, type Color } from './spaces';

export interface PaletteData {
  /** kebab-case names, unique. */
  names: string[];
  colors: Color[];
  title?: string;
}
export type ExportId = 'hex' | 'css' | 'scss' | 'js' | 'ts' | 'json' | 'dtcg' | 'studio' | 'tw3' | 'tw4' | 'flutter' | 'android' | 'swift' | 'svg' | 'gpl' | 'ase';
export interface ExportFormat {
  id: ExportId;
  label: string;
  file: string;
  mime: string;
  binary?: boolean;
}
export const EXPORTS: ExportFormat[] = [
  { id: 'hex', label: 'HEX list', file: 'palette.txt', mime: 'text/plain' },
  { id: 'css', label: 'CSS variables', file: 'palette.css', mime: 'text/css' },
  { id: 'scss', label: 'SCSS', file: '_palette.scss', mime: 'text/x-scss' },
  { id: 'js', label: 'JavaScript', file: 'palette.js', mime: 'text/javascript' },
  { id: 'ts', label: 'TypeScript', file: 'palette.ts', mime: 'text/typescript' },
  { id: 'json', label: 'JSON', file: 'palette.json', mime: 'application/json' },
  { id: 'dtcg', label: 'Design tokens (DTCG)', file: 'palette.tokens.json', mime: 'application/json' },
  { id: 'studio', label: 'Figma (Tokens Studio)', file: 'palette.tokens-studio.json', mime: 'application/json' },
  { id: 'tw3', label: 'Tailwind 3', file: 'tailwind.colors.js', mime: 'text/javascript' },
  { id: 'tw4', label: 'Tailwind 4', file: 'palette.theme.css', mime: 'text/css' },
  { id: 'flutter', label: 'Flutter', file: 'app_colors.dart', mime: 'text/x-dart' },
  { id: 'android', label: 'Android XML', file: 'colors.xml', mime: 'application/xml' },
  { id: 'swift', label: 'SwiftUI', file: 'Palette.swift', mime: 'text/x-swift' },
  { id: 'svg', label: 'SVG swatches', file: 'palette.svg', mime: 'image/svg+xml' },
  { id: 'gpl', label: 'GIMP palette (GPL)', file: 'palette.gpl', mime: 'text/plain' },
  { id: 'ase', label: 'Adobe swatches (ASE)', file: 'palette.ase', mime: 'application/octet-stream', binary: true },
];

const camel = (s: string) => s.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase()).replace(/^[0-9]/, (d) => `c${d}`);
const snake = (s: string) => s.replace(/-/g, '_').replace(/^[0-9]/, (d) => `c${d}`);
const hex6 = (c: Color) => toHex(toGamut(c, 'srgb'), false);
const hexA = (c: Color) => toHex(toGamut(c, 'srgb'));
const num = (v: number) => (Math.round(v * 10000) / 10000).toString();
const esc = (s: string) => s.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[ch]!);

export const exportText = (id: Exclude<ExportId, 'ase'>, p: PaletteData): string => {
  const rows = p.names.map((n, i) => ({ n, c: p.colors[i] }));
  switch (id) {
    case 'hex':
      return rows.map((r) => hexA(r.c)).join('\n');
    case 'css':
      return `:root {\n${rows.map((r) => `  --color-${r.n}: ${cssColor(r.c)};`).join('\n')}\n}\n`;
    case 'scss':
      return rows.map((r) => `$color-${r.n}: ${hexA(r.c)};`).join('\n') + `\n\n$palette: (\n${rows.map((r) => `  '${r.n}': $color-${r.n},`).join('\n')}\n);\n`;
    case 'js':
      return `export const palette = {\n${rows.map((r) => `  ${camel(r.n)}: '${cssColor(r.c)}',`).join('\n')}\n};\n`;
    case 'ts':
      return `export const palette = {\n${rows.map((r) => `  ${camel(r.n)}: '${cssColor(r.c)}',`).join('\n')}\n} as const;\n\nexport type PaletteColor = keyof typeof palette;\n`;
    case 'json':
      return JSON.stringify(Object.fromEntries(rows.map((r) => [r.n, { hex: hexA(r.c), rgb: formatColor(r.c, 'rgb'), oklch: formatColor(r.c, 'oklch') }])), null, 2) + '\n';
    case 'dtcg':
      return JSON.stringify({ color: Object.fromEntries(rows.map((r) => [r.n, { $type: 'color', $value: hexA(r.c) }])) }, null, 2) + '\n';
    case 'studio':
      return JSON.stringify({ global: { color: Object.fromEntries(rows.map((r) => [r.n, { value: hexA(r.c), type: 'color' }])) }, $metadata: { tokenSetOrder: ['global'] } }, null, 2) + '\n';
    case 'tw3':
      return `// tailwind.config.js → theme.extend.colors\nmodule.exports = {\n  theme: {\n    extend: {\n      colors: {\n${rows.map((r) => `        '${r.n}': '${cssColor(r.c)}',`).join('\n')}\n      },\n    },\n  },\n};\n`;
    case 'tw4':
      return `@theme {\n${rows.map((r) => `  --color-${r.n}: ${formatColor(r.c, 'oklch')};`).join('\n')}\n}\n`;
    case 'flutter':
      return `import 'package:flutter/material.dart';\n\nclass AppColors {\n  AppColors._();\n\n${rows
        .map((r) => {
          const [R, G, B] = srgbBytes(r.c);
          const a = Math.round(r.c.alpha * 255);
          return `  static const Color ${camel(r.n)} = Color(0x${[a, R, G, B].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()});`;
        })
        .join('\n')}\n}\n`;
    case 'android':
      return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${rows
        .map((r) => {
          const a = Math.round(r.c.alpha * 255).toString(16).padStart(2, '0');
          return `    <color name="${snake(r.n)}">#${(a + hex6(r.c).slice(1)).toUpperCase()}</color>`;
        })
        .join('\n')}\n</resources>\n`;
    case 'swift':
      return `import SwiftUI\n\nenum Palette {\n${rows
        .map((r) => {
          const p3 = !inGamut(r.c, 'srgb');
          const [R, G, B] = convert(toGamut(r.c, p3 ? 'display-p3' : 'srgb'), p3 ? 'display-p3' : 'srgb').coords;
          return `    static let ${camel(r.n)} = Color(${p3 ? '.displayP3' : '.sRGB'}, red: ${num(R)}, green: ${num(G)}, blue: ${num(B)}, opacity: ${num(r.c.alpha)})`;
        })
        .join('\n')}\n}\n`;
    case 'svg': {
      const w = 160;
      const W = w * rows.length;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="220" viewBox="0 0 ${W} 220">\n<rect width="${W}" height="220" fill="#ffffff"/>\n${rows
        .map((r, i) => `<g transform="translate(${i * w} 0)"><rect width="${w}" height="160" fill="${hex6(r.c)}"${r.c.alpha < 1 ? ` fill-opacity="${num(r.c.alpha)}"` : ''}/><text x="12" y="186" font-family="system-ui, sans-serif" font-size="15" font-weight="600" fill="#17161c">${hex6(r.c).toUpperCase()}</text><text x="12" y="206" font-family="system-ui, sans-serif" font-size="12" fill="#6b7280">${esc(r.n)}</text></g>`)
        .join('\n')}\n</svg>\n`;
    }
    case 'gpl':
      return `GIMP Palette\nName: ${(p.title ?? 'FreeTool palette').replace(/\n/g, ' ')}\nColumns: ${Math.min(16, rows.length)}\n#\n${rows
        .map((r) => {
          const [R, G, B] = srgbBytes(r.c);
          return `${String(R).padStart(3)} ${String(G).padStart(3)} ${String(B).padStart(3)}\t${r.n}`;
        })
        .join('\n')}\n`;
  }
};

/** Adobe Swatch Exchange 1.0: one group with RGB global swatches (big-endian). */
export const exportAse = (p: PaletteData): Uint8Array => {
  const blocks: Uint8Array[] = [];
  const str = (s: string) => {
    const chars = [...s].slice(0, 120);
    const b = new Uint8Array(2 + (chars.length + 1) * 2);
    const v = new DataView(b.buffer);
    v.setUint16(0, chars.length + 1);
    chars.forEach((ch, i) => v.setUint16(2 + i * 2, ch.charCodeAt(0) & 0xffff));
    return b;
  };
  const block = (type: number, body: Uint8Array) => {
    const b = new Uint8Array(6 + body.length);
    const v = new DataView(b.buffer);
    v.setUint16(0, type);
    v.setUint32(2, body.length);
    b.set(body, 6);
    blocks.push(b);
  };
  block(0xc001, str(p.title ?? 'FreeTool palette'));
  p.names.forEach((n, i) => {
    const name = str(n);
    const body = new Uint8Array(name.length + 4 + 12 + 2);
    body.set(name, 0);
    const v = new DataView(body.buffer);
    body.set([0x52, 0x47, 0x42, 0x20], name.length); // "RGB "
    const [r, g, b] = convert(toGamut(p.colors[i], 'srgb'), 'srgb').coords;
    v.setFloat32(name.length + 4, r);
    v.setFloat32(name.length + 8, g);
    v.setFloat32(name.length + 12, b);
    v.setUint16(name.length + 16, 0); // global
    block(0x0001, body);
  });
  block(0xc002, new Uint8Array(0));
  const head = new Uint8Array(12);
  const hv = new DataView(head.buffer);
  head.set([0x41, 0x53, 0x45, 0x46]); // "ASEF"
  hv.setUint16(4, 1);
  hv.setUint16(6, 0);
  hv.setUint32(8, blocks.length);
  const out = new Uint8Array(12 + blocks.reduce((s, b) => s + b.length, 0));
  out.set(head, 0);
  let o = 12;
  blocks.forEach((b) => {
    out.set(b, o);
    o += b.length;
  });
  return out;
};

export interface Imported {
  name: string | null;
  color: Color;
}

/** Reads an ASE file (RGB, CMYK, LAB and Gray swatches). Throws on files that are not ASE. */
export const parseAse = (buf: ArrayBuffer): Imported[] => {
  const v = new DataView(buf);
  if (buf.byteLength < 12 || v.getUint32(0) !== 0x41534546) throw new Error('This is not an Adobe swatch (ASE) file.');
  const count = v.getUint32(8);
  const out: Imported[] = [];
  let o = 12;
  for (let k = 0; k < count && o + 6 <= buf.byteLength; k++) {
    const type = v.getUint16(o);
    const len = v.getUint32(o + 2);
    const start = o + 6;
    o = start + len;
    if (type !== 0x0001 || o > buf.byteLength) continue;
    const nlen = v.getUint16(start);
    let name = '';
    for (let i = 0; i < nlen - 1; i++) name += String.fromCharCode(v.getUint16(start + 2 + i * 2));
    let p = start + 2 + nlen * 2;
    const model = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
    p += 4;
    const f = (i: number) => v.getFloat32(p + i * 4);
    let c: Color | null = null;
    if (model === 'RGB ') c = color('srgb', [f(0), f(1), f(2)]);
    else if (model === 'CMYK') {
      const [C, M, Y, K] = [f(0), f(1), f(2), f(3)];
      c = color('srgb', [(1 - C) * (1 - K), (1 - M) * (1 - K), (1 - Y) * (1 - K)]);
    } else if (model === 'LAB ') c = color('lab', [f(0) * 100, f(1), f(2)]);
    else if (model === 'Gray') c = color('srgb', [f(0), f(0), f(0)]);
    if (c) out.push({ name: name || null, color: convert(c, 'oklch') });
  }
  return out;
};

/** Reads a GIMP palette (.gpl). */
export const parseGpl = (text: string): Imported[] => {
  const out: Imported[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/);
    if (!m) continue;
    const [r, g, b] = [m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)) / 255);
    out.push({ name: m[4]?.trim() || null, color: convert(color('srgb', [r, g, b]), 'oklch') });
  }
  return out;
};

/** Colours in any pasted or uploaded text: GIMP palettes, or CSS / SCSS / JSON / JS / Tailwind / XML text. */
export const importText = (text: string): Imported[] => {
  if (/^\s*GIMP Palette/.test(text)) return parseGpl(text);
  const found: Imported[] = findColors(text).map((x) => ({ name: x.name, color: convert(x.color, 'oklch') }));
  // Android colour resources use #AARRGGBB
  if (/<resources>/i.test(text)) {
    return [...text.matchAll(/<color\s+name="([^"]+)"\s*>\s*#([0-9a-f]{8}|[0-9a-f]{6})\s*</gi)].map((m) => {
      const h = m[2].length === 8 ? m[2].slice(2) + m[2].slice(0, 2) : m[2];
      const n = parseInt(h.slice(0, 6), 16);
      const a = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
      return { name: m[1], color: convert(color('srgb', [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], a), 'oklch') };
    });
  }
  // SwiftUI Color(.sRGB / .displayP3, red:, green:, blue:, opacity:)
  const swift = [...text.matchAll(/(\w+)\s*=\s*Color\(\.(sRGB|displayP3),\s*red:\s*([\d.]+),\s*green:\s*([\d.]+),\s*blue:\s*([\d.]+)(?:,\s*opacity:\s*([\d.]+))?\)/g)];
  if (!found.length && swift.length) {
    return swift.map((m) => ({ name: m[1], color: convert(color(m[2] === 'sRGB' ? 'srgb' : 'display-p3', [Number(m[3]), Number(m[4]), Number(m[5])], m[6] ? Number(m[6]) : 1), 'oklch') }));
  }
  // Flutter Color(0xAARRGGBB)
  const flutter = [...text.matchAll(/(\w+)\s*=\s*Color\(0x([0-9a-f]{8})\)/gi)];
  if (!found.length && flutter.length) {
    return flutter.map((m) => {
      const v = parseInt(m[2], 16);
      return { name: m[1], color: convert(color('srgb', [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255], ((v >>> 24) & 255) / 255), 'oklch') };
    });
  }
  return found;
};
