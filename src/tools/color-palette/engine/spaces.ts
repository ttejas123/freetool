/*
 * Colour spaces and conversions, following CSS Color 4 (https://www.w3.org/TR/css-color-4/#color-conversion-code).
 * Every conversion goes through CIE XYZ (D65). Lab/LCH use D50 with the Bradford adaptation, as in CSS.
 *
 * Coordinate conventions (the same numbers CSS uses):
 *   srgb, srgb-linear, display-p3   r g b      0–1 (values outside 0–1 = outside that gamut)
 *   hsl                             h s l      h in degrees, s and l 0–100
 *   hwb                             h w b      h in degrees, w and b 0–100
 *   hsv                             h s v      h in degrees, s and v 0–100 (not a CSS space)
 *   lab                             L a b      L 0–100 (CIELAB, D50)
 *   lch                             L C H
 *   oklab                           L a b      L 0–1
 *   oklch                           L C H
 *   xyz-d65, xyz-d50                X Y Z      Y of white = 1
 * A hue of NaN means "no hue" (a grey); it reads as 0 when converted back.
 */

export type Space = 'srgb' | 'srgb-linear' | 'display-p3' | 'hsl' | 'hwb' | 'hsv' | 'lab' | 'lch' | 'oklab' | 'oklch' | 'xyz-d65' | 'xyz-d50';
export type Coords = [number, number, number];
export interface Color {
  space: Space;
  coords: Coords;
  /** 0–1 */
  alpha: number;
}

export const SPACES: Space[] = ['srgb', 'srgb-linear', 'display-p3', 'hsl', 'hwb', 'hsv', 'lab', 'lch', 'oklab', 'oklch', 'xyz-d65', 'xyz-d50'];

type M3 = readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
const mul = (m: M3, [a, b, c]: Coords): Coords => [m[0][0] * a + m[0][1] * b + m[0][2] * c, m[1][0] * a + m[1][1] * b + m[1][2] * c, m[2][0] * a + m[2][1] * b + m[2][2] * c];

/* ---------- RGB spaces ---------- */

const SRGB_TO_XYZ: M3 = [
  [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
  [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
  [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];
const XYZ_TO_SRGB: M3 = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const P3_TO_XYZ: M3 = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0.0, 0.04511338185890264, 1.043944368900976],
];
const XYZ_TO_P3: M3 = [
  [2.493496911941425, -0.9313836179191239, -0.40271078445071684],
  [-0.8294889695615747, 1.7626640603183463, 0.023624685841943577],
  [0.03584583024378447, -0.07617238926804182, 0.9568845240076872],
];

/** sRGB (and Display P3) transfer curve, extended to values outside 0–1 by symmetry. */
export const toLinear = (v: number) => {
  const a = Math.abs(v);
  return a <= 0.04045 ? v / 12.92 : Math.sign(v) * ((a + 0.055) / 1.055) ** 2.4;
};
export const fromLinear = (v: number) => {
  const a = Math.abs(v);
  return a <= 0.0031308 ? v * 12.92 : Math.sign(v) * (1.055 * a ** (1 / 2.4) - 0.055);
};

/* ---------- D50 / Lab ---------- */

const D65_TO_D50: M3 = [
  [1.0479297925449969, 0.022946870601609652, -0.05019226628920524],
  [0.02962780877005599, 0.9904344267538799, -0.017073799063418826],
  [-0.009243040646204504, 0.015055191490298152, 0.7518742814281371],
];
/** Exact inverse of a 3×3 matrix (so D65 → D50 → D65 round-trips to the last digit). */
const invert = (m: M3): M3 => {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
};
const D50_TO_D65 = invert(D65_TO_D50);
const D50_WHITE: Coords = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

const xyz50ToLab = (xyz: Coords): Coords => {
  const f = xyz.map((v, i) => {
    const t = v / D50_WHITE[i];
    return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
  });
  return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
};
const labToXyz50 = ([L, a, b]: Coords): Coords => {
  const f1 = (L + 16) / 116;
  const f0 = a / 500 + f1;
  const f2 = f1 - b / 200;
  const x = f0 ** 3 > EPS ? f0 ** 3 : (116 * f0 - 16) / KAPPA;
  const y = L > KAPPA * EPS ? ((L + 16) / 116) ** 3 : L / KAPPA;
  const z = f2 ** 3 > EPS ? f2 ** 3 : (116 * f2 - 16) / KAPPA;
  return [x * D50_WHITE[0], y * D50_WHITE[1], z * D50_WHITE[2]];
};

/* ---------- OKLab ---------- */

const XYZ_TO_LMS: M3 = [
  [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
  [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
  [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];
const LMS_TO_OKLAB: M3 = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.42859224204858, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];
const OKLAB_TO_LMS: M3 = [
  [1.0, 0.3963377773761749, 0.2158037573099136],
  [1.0, -0.1055613458156586, -0.0638541728258133],
  [1.0, -0.0894841775298119, -1.2914855480194092],
];
const LMS_TO_XYZ: M3 = [
  [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
  [-0.0405757452148008, 1.112286803280317, -0.0717110580655164],
  [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
];

/* ---------- polar and cylindrical ---------- */

/** Chroma below this counts as grey (hue = NaN). */
const ACHROMATIC = { lch: 0.02, oklch: 0.00002 };
const toPolar = ([L, a, b]: Coords, eps: number): Coords => {
  const C = Math.hypot(a, b);
  let H = (Math.atan2(b, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return [L, C, C < eps ? NaN : H];
};
const fromPolar = ([L, C, H]: Coords): Coords => {
  const h = ((Number.isNaN(H) ? 0 : H) * Math.PI) / 180;
  return [L, C * Math.cos(h), C * Math.sin(h)];
};
export const normHue = (h: number) => (Number.isNaN(h) ? h : ((h % 360) + 360) % 360);

const rgbToHsl = ([r, g, b]: Coords): Coords => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  let h = NaN;
  let s = 0;
  if (d !== 0) {
    s = l === 0 || l === 1 ? 0 : (max - l) / Math.min(l, 1 - l);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  // negative saturation (from out-of-gamut input): flip the hue, as CSS Color 4 does
  if (s < 0) {
    h += 180;
    s = Math.abs(s);
  }
  return [normHue(h), s * 100, l * 100];
};
const hslToRgb = ([h, s, l]: Coords): Coords => {
  const H = Number.isNaN(h) ? 0 : normHue(h);
  const S = s / 100;
  const L = l / 100;
  const f = (n: number) => {
    const k = (n + H / 30) % 12;
    const a = S * Math.min(L, 1 - L);
    return L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
};
const rgbToHsv = ([r, g, b]: Coords): Coords => {
  const [h] = rgbToHsl([r, g, b]);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  return [h, v === 0 ? 0 : (d / v) * 100, v * 100];
};
const hsvToRgb = ([h, s, v]: Coords): Coords => {
  const V = v / 100;
  const S = s / 100;
  const L = V * (1 - S / 2);
  const sl = L === 0 || L === 1 ? 0 : (V - L) / Math.min(L, 1 - L);
  return hslToRgb([h, sl * 100, L * 100]);
};
const rgbToHwb = (rgb: Coords): Coords => {
  const [h] = rgbToHsl(rgb);
  const w = Math.min(...rgb);
  const bl = 1 - Math.max(...rgb);
  return [h, w * 100, bl * 100];
};
const hwbToRgb = ([h, w, b]: Coords): Coords => {
  let W = w / 100;
  let B = b / 100;
  if (W + B >= 1) {
    const g = W / (W + B);
    return [g, g, g];
  }
  const rgb = hslToRgb([h, 100, 50]);
  W = Math.max(0, W);
  B = Math.max(0, B);
  return rgb.map((v) => v * (1 - W - B) + W) as Coords;
};

/* ---------- hub ---------- */

const toXyz = (space: Space, c: Coords): Coords => {
  switch (space) {
    case 'xyz-d65':
      return c;
    case 'xyz-d50':
      return mul(D50_TO_D65, c);
    case 'srgb-linear':
      return mul(SRGB_TO_XYZ, c);
    case 'srgb':
      return mul(SRGB_TO_XYZ, c.map(toLinear) as Coords);
    case 'display-p3':
      return mul(P3_TO_XYZ, c.map(toLinear) as Coords);
    case 'hsl':
      return toXyz('srgb', hslToRgb(c));
    case 'hwb':
      return toXyz('srgb', hwbToRgb(c));
    case 'hsv':
      return toXyz('srgb', hsvToRgb(c));
    case 'lab':
      return mul(D50_TO_D65, labToXyz50(c));
    case 'lch':
      return toXyz('lab', fromPolar(c));
    case 'oklab': {
      const lms = mul(OKLAB_TO_LMS, c).map((v) => v ** 3) as Coords;
      return mul(LMS_TO_XYZ, lms);
    }
    case 'oklch':
      return toXyz('oklab', fromPolar(c));
  }
};

const fromXyz = (space: Space, xyz: Coords): Coords => {
  switch (space) {
    case 'xyz-d65':
      return xyz;
    case 'xyz-d50':
      return mul(D65_TO_D50, xyz);
    case 'srgb-linear':
      return mul(XYZ_TO_SRGB, xyz);
    case 'srgb':
      return mul(XYZ_TO_SRGB, xyz).map(fromLinear) as Coords;
    case 'display-p3':
      return mul(XYZ_TO_P3, xyz).map(fromLinear) as Coords;
    case 'hsl':
      return rgbToHsl(fromXyz('srgb', xyz));
    case 'hwb':
      return rgbToHwb(fromXyz('srgb', xyz));
    case 'hsv':
      return rgbToHsv(fromXyz('srgb', xyz));
    case 'lab':
      return xyz50ToLab(mul(D65_TO_D50, xyz));
    case 'lch':
      return toPolar(fromXyz('lab', xyz), ACHROMATIC.lch);
    case 'oklab': {
      const lms = mul(XYZ_TO_LMS, xyz).map(Math.cbrt) as Coords;
      return mul(LMS_TO_OKLAB, lms);
    }
    case 'oklch':
      return toPolar(fromXyz('oklab', xyz), ACHROMATIC.oklch);
  }
};

/** Converts a colour to another space (no gamut mapping; values may fall outside the target gamut). */
export const convert = (c: Color, to: Space): Color => {
  if (c.space === to) return { space: to, coords: [...c.coords] as Coords, alpha: c.alpha };
  // keep a grey's missing hue missing between polar spaces
  return { space: to, coords: fromXyz(to, toXyz(c.space, c.coords)), alpha: c.alpha };
};

export const color = (space: Space, coords: Coords, alpha = 1): Color => ({ space, coords, alpha });
export const isPolar = (s: Space) => s === 'lch' || s === 'oklch' || s === 'hsl' || s === 'hwb' || s === 'hsv';
/** Index of the hue coordinate, or −1. */
export const hueIndex = (s: Space) => (s === 'lch' || s === 'oklch' ? 2 : s === 'hsl' || s === 'hwb' || s === 'hsv' ? 0 : -1);
