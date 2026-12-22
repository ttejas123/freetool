/* Colour difference (ΔE) and nearest-colour matching. */
import { deltaEOK } from './gamut';
import { convert, type Color } from './spaces';

export { deltaEOK };

/** CIE76: straight distance in CIELAB. */
export const deltaE76 = (a: Color, b: Color) => {
  const p = convert(a, 'lab').coords;
  const q = convert(b, 'lab').coords;
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/** CIEDE2000 (Sharma, Wu and Dalal 2005), kL = kC = kH = 1. */
export const deltaE2000 = (a: Color, b: Color) => {
  const [L1, a1, b1] = convert(a, 'lab').coords;
  const [L2, a2, b2] = convert(b, 'lab').coords;
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (x: number, y: number) => {
    if (x === 0 && y === 0) return 0;
    const h = Math.atan2(y, x) / rad;
    return h < 0 ? h + 360 : h;
  };
  const h1p = hp(a1p, b1);
  const h2p = hp(a2p, b2);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lpm = (L1 + L2) / 2;
  const Cpm = (C1p + C2p) / 2;
  let hpm = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hpm /= 2;
    else hpm = h1p + h2p < 360 ? (hpm + 360) / 2 : (hpm - 360) / 2;
  }
  const T = 1 - 0.17 * Math.cos((hpm - 30) * rad) + 0.24 * Math.cos(2 * hpm * rad) + 0.32 * Math.cos((3 * hpm + 6) * rad) - 0.2 * Math.cos((4 * hpm - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hpm - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lpm - 50) ** 2) / Math.sqrt(20 + (Lpm - 50) ** 2);
  const SC = 1 + 0.045 * Cpm;
  const SH = 1 + 0.015 * Cpm * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;
  return Math.sqrt((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH));
};

export type DeltaE = '2000' | '76' | 'ok';
export const deltaE = (a: Color, b: Color, m: DeltaE = '2000') => (m === '76' ? deltaE76(a, b) : m === 'ok' ? deltaEOK(a, b) * 100 : deltaE2000(a, b));

/** How a ΔE2000 value looks to most people. */
export const describeDelta = (d: number) => (d < 1 ? 'Looks the same' : d < 2 ? 'Barely different' : d < 5 ? 'Slightly different' : d < 10 ? 'Clearly different' : 'Very different');

export const nearest = <T>(target: Color, list: T[], get: (t: T) => Color, m: DeltaE = '2000') => {
  let best = -1;
  let bestD = Infinity;
  list.forEach((t, i) => {
    const d = deltaE(target, get(t), m);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return { index: best, distance: bestD };
};
