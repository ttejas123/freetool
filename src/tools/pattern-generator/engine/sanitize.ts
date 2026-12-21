/*
 * Validation for everything that ends up in SVG markup.
 *
 * Colours are reduced to plain hex before rendering, numbers are clamped, and the finished
 * markup is rebuilt from an allow-list of SVG elements and attributes. Anything else (scripts,
 * event handlers, foreign objects, external links, stray text) is dropped.
 */

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** A safe 6-digit hex colour, or the fallback. */
export const safeHex = (value: unknown, fallback = '#000000'): string => {
  if (typeof value !== 'string' || !HEX.test(value.trim())) return fallback;
  const v = value.trim().toLowerCase();
  return v.length === 4 ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v;
};

export const clamp = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const ELEMENTS = new Set(['svg', 'defs', 'pattern', 'g', 'use', 'rect', 'circle', 'ellipse', 'path', 'line', 'polyline', 'polygon']);

const ATTRIBUTES = new Set([
  'xmlns', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'id', 'patternUnits', 'patternTransform',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'href', 'transform',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'stroke-dasharray', 'stroke-miterlimit', 'opacity', 'shape-rendering',
]);

const SAFE_VALUE = /^[#\w\s.,%()\-:/+=]*$/;

const safeAttribute = (name: string, value: string) => {
  if (!ATTRIBUTES.has(name) || !SAFE_VALUE.test(value)) return false;
  const v = value.toLowerCase();
  if (v.includes('javascript') || v.includes('data:') || v.includes('expression')) return false;
  if (name === 'href') return /^#[\w-]+$/.test(value);
  if (name === 'xmlns') return value === 'http://www.w3.org/2000/svg';
  if ((name === 'fill' || name === 'stroke') && v.startsWith('url(')) return /^url\(#[\w-]+\)$/.test(value);
  return true;
};

/** Rebuild markup keeping only allowed SVG elements/attributes. */
export const sanitizeSvg = (markup: string): string => {
  let out = '';
  const tag = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g;
  let m: RegExpExecArray | null;
  const skipped: string[] = [];
  while ((m = tag.exec(markup))) {
    const [, closing, name, attrs, selfClosing] = m;
    if (!ELEMENTS.has(name)) {
      // drop the element; its children are dropped too because they are not reachable markup we trust
      if (!closing && !selfClosing) skipped.push(name);
      else if (closing && skipped[skipped.length - 1] === name) skipped.pop();
      continue;
    }
    if (skipped.length) continue;
    if (closing) {
      out += `</${name}>`;
      continue;
    }
    let clean = '';
    const attr = /([\w:-]+)="([^"]*)"/g;
    let a: RegExpExecArray | null;
    while ((a = attr.exec(attrs))) if (safeAttribute(a[1], a[2])) clean += ` ${a[1]}="${a[2]}"`;
    out += `<${name}${clean}${selfClosing ? '/' : ''}>`;
  }
  return out;
};
