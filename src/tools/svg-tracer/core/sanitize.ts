/*
 * SVG sanitiser: rebuilds the file from an allow-list. Removes scripts, event handlers,
 * foreignObject / iframes, external references (only #id links and embedded raster data URIs stay)
 * and @import / external url() in styles. Imported SVGs are also only ever drawn through <img>,
 * which never runs scripts or loads other files; this is a second line of defence.
 */
import { parseXml, writeXml, type XmlElement, type XmlNode } from './xml';

const ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'metadata', 'style',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath',
  'linearGradient', 'radialGradient', 'stop', 'pattern', 'clipPath', 'mask', 'marker', 'image',
  'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feFlood', 'feGaussianBlur',
  'feMerge', 'feMergeNode', 'feMorphology', 'feOffset', 'feFuncR', 'feFuncG', 'feFuncB', 'feFuncA', 'feDropShadow',
]);

const SAFE_DATA = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const badUrl = /url\(\s*(['"]?)(?!#)[^)]*\)/gi;

const cleanStyle = (css: string) =>
  css
    .replace(/@import[^;]*;?/gi, '')
    .replace(badUrl, 'none')
    .replace(/expression\s*\(/gi, '(')
    .replace(/javascript:/gi, '');

const cleanAttr = (el: string, name: string, value: string): string | null => {
  const lower = name.toLowerCase();
  if (lower.startsWith('on')) return null;
  if (/javascript:|vbscript:/i.test(value)) return null;
  if (lower === 'href' || lower === 'xlink:href') {
    const v = value.trim();
    if (v.startsWith('#')) return v;
    if (el === 'image' && SAFE_DATA.test(v)) return v;
    return null;
  }
  if (lower === 'style') return cleanStyle(value);
  if (/url\(/i.test(value)) return value.replace(badUrl, 'none');
  return value;
};

export interface SanitizeReport {
  svg: string;
  removedElements: number;
  removedAttributes: number;
}

/** Throws XmlError for malformed files. */
export const sanitizeSvg = (src: string): SanitizeReport => {
  const root = parseXml(src);
  if (root.name !== 'svg') throw new Error('The file is XML but not an SVG (the root element is <' + root.name + '>)');
  let removedElements = 0;
  let removedAttributes = 0;
  const walk = (el: XmlElement): XmlElement => {
    const attrs: [string, string][] = [];
    for (const [k, v] of el.attrs) {
      const c = cleanAttr(el.name, k, v);
      if (c === null) removedAttributes++;
      else attrs.push([k, c]);
    }
    const children: XmlNode[] = [];
    for (const c of el.children) {
      if (c.type === 'text') {
        children.push(el.name === 'style' ? { type: 'text', value: cleanStyle(c.value) } : c);
        continue;
      }
      if (c.name === 'a') {
        // links become plain groups: the drawing inside is kept, the link is not
        removedAttributes += c.attrs.filter(([k]) => /href$/i.test(k)).length;
        children.push(walk({ ...c, name: 'g', attrs: c.attrs.filter(([k]) => !/href$|^target$/i.test(k)) }));
        continue;
      }
      if (!ELEMENTS.has(c.name)) {
        removedElements++;
        continue;
      }
      if (c.name === 'image' && !c.attrs.some(([k, v]) => (k === 'href' || k === 'xlink:href') && SAFE_DATA.test(v.trim()))) {
        removedElements++;
        continue;
      }
      children.push(walk(c));
    }
    return { ...el, attrs, children };
  };
  const clean = walk(root);
  if (!clean.attrs.some(([k]) => k === 'xmlns')) clean.attrs.unshift(['xmlns', 'http://www.w3.org/2000/svg']);
  return { svg: writeXml(clean), removedElements, removedAttributes };
};

/** Width and height of an SVG from its attributes or viewBox (px; null if unknown). */
export const svgSize = (src: string): { width: number; height: number } | null => {
  const root = parseXml(src);
  const get = (k: string) => root.attrs.find(([a]) => a === k)?.[1];
  const num = (v?: string) => {
    if (!v || /%$/.test(v.trim())) return NaN;
    return parseFloat(v);
  };
  let w = num(get('width'));
  let h = num(get('height'));
  const vb = get('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (vb && vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
    if (!(w > 0) && !(h > 0)) {
      w = vb[2];
      h = vb[3];
    } else if (!(w > 0)) w = (h * vb[2]) / vb[3];
    else if (!(h > 0)) h = (w * vb[3]) / vb[2];
  }
  return w > 0 && h > 0 ? { width: w, height: h } : null;
};
