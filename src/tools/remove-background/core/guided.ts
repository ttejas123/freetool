/*
 * Guided filter (He, Sun & Tang): makes a mask follow the edges of the photo. Inside a window the
 * output is a straight-line function of the photo's brightness, so a blurry AI edge snaps to the
 * real outline and fine strands get partial transparency.
 *
 * The fast variant computes the coefficients on a small copy and applies them to the full-size
 * photo, which is how a 1024 px AI mask becomes a full-resolution matte without huge buffers.
 */
import { boxBlur, resizeFloat } from './filters';

export interface GuidedCoefficients {
  a: Float32Array;
  b: Float32Array;
  width: number;
  height: number;
}

/** Averaged linear coefficients so that q = a·I + b approximates p while following I's edges. */
export const guidedCoefficients = (I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): GuidedCoefficients => {
  const n = w * h;
  const tmp = new Float32Array(n);
  const meanI = boxBlur(I.slice(), w, h, r, tmp);
  const meanP = boxBlur(p.slice(), w, h, r, tmp);
  const corrIP = new Float32Array(n);
  const corrII = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    corrIP[i] = I[i] * p[i];
    corrII[i] = I[i] * I[i];
  }
  boxBlur(corrIP, w, h, r, tmp);
  boxBlur(corrII, w, h, r, tmp);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = corrII[i] - meanI[i] * meanI[i];
    const cov = corrIP[i] - meanI[i] * meanP[i];
    a[i] = cov / (varI + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }
  boxBlur(a, w, h, r, tmp);
  boxBlur(b, w, h, r, tmp);
  return { a, b, width: w, height: h };
};

/** Guided filter at one resolution: returns q (values may leave 0–1 slightly; callers clamp). */
export const guidedFilter = (I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array => {
  const { a, b } = guidedCoefficients(I, p, w, h, r, eps);
  const q = new Float32Array(w * h);
  for (let i = 0; i < q.length; i++) q[i] = a[i] * I[i] + b[i];
  return q;
};

/** Apply coefficients computed on a small copy to a full-size guide (fast guided filter). */
export const applyCoefficients = (c: GuidedCoefficients, I: Float32Array, W: number, H: number): Float32Array => {
  const A = resizeFloat(c.a, c.width, c.height, W, H);
  const B = resizeFloat(c.b, c.width, c.height, W, H);
  for (let i = 0; i < A.length; i++) A[i] = A[i] * I[i] + B[i];
  return A;
};

/**
 * Guided refinement strength → filter settings. `radius` is in pixels of the mask; `detail` 0–100
 * maps to eps (more detail = smaller eps = alpha follows finer texture such as hair).
 */
export const guidedParams = (radius: number, detail: number) => ({
  r: Math.max(1, Math.round(radius)),
  eps: Math.pow(10, -1 - (Math.max(0, Math.min(100, detail)) / 100) * 4), // 1e-1 … 1e-5
});
