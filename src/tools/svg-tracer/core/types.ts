/*
 * Shared types for the SVG tracer. Everything in core/ is plain TypeScript with no DOM access,
 * so it runs the same in the tracing worker, on the main thread and in the Node tests.
 */

/** RGBA pixels, 4 bytes per pixel, row by row (same layout as ImageData). */
export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/* ---------- preprocessing ---------- */

export interface Crop {
  /** Fractions of the source image, 0–1. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Preprocess {
  crop: Crop | null;
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  brightness: number; // -100…100
  contrast: number; // -100…100
  saturation: number; // -100…100
  exposure: number; // -2…2 stops
  grayscale: boolean;
  invert: boolean;
  blur: number; // radius in px, 0–8
  sharpen: number; // 0–100
  denoise: number; // median passes, 0–3
  posterize: number; // levels per channel, 0 = off, 2–16
  edges: boolean; // Sobel edge map, dark lines on white
  alpha: number; // 0–100 % opacity multiplier
  removeBg: 'off' | 'auto' | 'color';
  bgColor: string; // used when removeBg === 'color'
  bgTolerance: number; // 0–100
}

/* ---------- tracing ---------- */

/**
 * The tracing algorithm:
 *   regions    – filled shapes per colour (contour following + curve fitting)
 *   outline    – the edges of dark regions as strokes
 *   centerline – the middle line of dark strokes (thinning), as strokes
 *   pixel      – exact pixel-grid shapes, no smoothing
 */
export type Engine = 'regions' | 'outline' | 'centerline' | 'pixel';
/** How pixels are reduced to a few colours before tracing. */
export type ColorMode = 'color' | 'gray' | 'bw';
export type ThresholdMethod = 'fixed' | 'otsu' | 'adaptive';
/** stacked: each colour layer also covers the rarer colours above it (no hairline gaps). cutout: each colour only its own area. */
export type Layering = 'stacked' | 'cutout';

export interface TraceSettings {
  engine: Engine;
  colorMode: ColorMode;
  /** Longest side, in px, the image is traced at. */
  detail: number;
  colors: number; // 2–64
  colorPrecision: number; // bits per channel kept before clustering, 1–8
  colorMerge: number; // merge clusters closer than this (0–100)
  threshold: number; // 0–255
  thresholdMethod: ThresholdMethod;
  adaptiveWindow: number; // px, odd, 3–101
  contrastSensitivity: number; // adaptive offset 0–40
  alphaThreshold: number; // 0–255
  invert: boolean;
  noise: number; // majority-filter passes on the colour map, 0–4
  minArea: number; // px² at trace resolution
  cornerThreshold: number; // degrees; sharper turns than this stay corners
  smoothing: number; // 0 = straight lines, 1–10 = curve fitting with that much pre-smoothing
  fitTolerance: number; // max curve-fit error, px
  nodeReduction: number; // polyline simplification tolerance, px
  precision: number; // decimals in the path data, 0–3
  maxNodes: number; // per path; simplified further when over (0 = no limit)
  strokeWidth: number; // outline / centerline output, px at trace resolution
  gapClose: number; // closing radius in px before outline / centerline / silhouettes
  holes: boolean;
  transparency: boolean; // keep transparent areas empty
  layering: Layering;
  dropBackground: boolean; // leave out the background colour layer
}

export interface TraceLayer {
  id: string;
  /** Colour found by the tracer, #rrggbb. */
  color: string;
  kind: 'fill' | 'stroke';
  strokeWidth: number;
  d: string;
  /** Number of sub-paths (separate shapes). */
  paths: number;
  /** Number of anchor points. */
  nodes: number;
  /** Share of the image this colour covers, 0–1. */
  coverage: number;
}

export interface TraceResult {
  /** viewBox size: the trace resolution. */
  viewW: number;
  viewH: number;
  layers: TraceLayer[];
  /** True when one or more paths hit maxNodes and were simplified further. */
  capped: boolean;
  ms: number;
}

export interface SwatchInfo {
  color: string;
  share: number;
}

export type Progress = (stage: string, done: number) => void;
