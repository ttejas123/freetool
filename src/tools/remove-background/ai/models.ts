/*
 * The AI models, pinned to exact revisions and checked by SHA-256 after download.
 * Every model here allows commercial use (see README → Model licences).
 *
 * Pre- and post-processing are plain functions on typed arrays, so they are tested in Node.
 */
import type { Raster } from '../core/types';

export type ModelId = 'u2netp' | 'isnet-q8' | 'isnet-fp16' | 'modnet' | 'sam-encoder' | 'sam-decoder';

export interface ModelSpec {
  id: ModelId;
  label: string;
  repo: string;
  revision: string;
  file: string;
  bytes: number;
  sha256: string;
  licence: string;
  source: string;
  /** How the image is sized for the model. */
  input: { kind: 'square'; size: number } | { kind: 'short'; size: number; multiple: number } | { kind: 'sam' };
  mean: [number, number, number];
  std: [number, number, number];
  /** How the raw output becomes 0–1. */
  output: 'minmax' | 'clamp' | 'sam';
  /**
   * Worth running on WebGPU. 8-bit models are not: ONNX Runtime runs their quantized operators on
   * the CPU with copies to and from the GPU, which measured slower than the CPU alone.
   * U²-Netp uses MaxPool with ceil(), which the WebGPU backend doesn't support.
   */
  gpu: boolean;
}

export const MODELS: Record<ModelId, ModelSpec> = {
  u2netp: {
    id: 'u2netp',
    label: 'U²-Netp (small, general)',
    repo: 'BritishWerewolf/U-2-Netp',
    revision: '7112208dbac3a3642496c8d54e2f0f9bb3dc1dc8',
    file: 'onnx/model.onnx',
    bytes: 4_574_861,
    sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
    licence: 'Apache-2.0',
    source: 'U-2-Net by Xuebin Qin et al. (Apache-2.0), ONNX export from rembg (MIT)',
    input: { kind: 'square', size: 320 },
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
    output: 'minmax',
    gpu: false,
  },
  'isnet-q8': {
    id: 'isnet-q8',
    label: 'ISNet general use, 8-bit',
    repo: 'Ko033/isnet-general-use-onnx',
    revision: '5349b617911fd60c619b52f32e2b593517b78df3',
    file: 'onnx/model_quantized.onnx',
    bytes: 45_902_969,
    sha256: '5039225b9a4ac3df55f185d24b7a92d640c86cc4747002d7f23351e394de03a6',
    licence: 'Apache-2.0',
    source: 'DIS / IS-Net by Xuebin Qin et al. (Apache-2.0), ONNX export from rembg (MIT)',
    input: { kind: 'square', size: 1024 },
    mean: [0.5, 0.5, 0.5],
    std: [1, 1, 1],
    output: 'minmax',
    gpu: false,
  },
  'isnet-fp16': {
    id: 'isnet-fp16',
    label: 'ISNet general use, 16-bit',
    repo: 'Ko033/isnet-general-use-onnx',
    revision: '5349b617911fd60c619b52f32e2b593517b78df3',
    file: 'onnx/model_fp16.onnx',
    bytes: 88_141_111,
    sha256: '0857167263ad816d67c26852b99c2861e46a86c9a889527061a5eb2a6f90d32c',
    licence: 'Apache-2.0',
    source: 'DIS / IS-Net by Xuebin Qin et al. (Apache-2.0), ONNX export from rembg (MIT)',
    input: { kind: 'square', size: 1024 },
    mean: [0.5, 0.5, 0.5],
    std: [1, 1, 1],
    output: 'minmax',
    gpu: true,
  },
  modnet: {
    id: 'modnet',
    label: 'MODNet portrait matting',
    repo: 'Xenova/modnet',
    revision: 'fa2fa546052fba4c08921230a26cc69a333fca12',
    file: 'onnx/model.onnx',
    bytes: 25_888_640,
    sha256: '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
    licence: 'Apache-2.0',
    source: 'MODNet by Zhanghan Ke et al. (Apache-2.0)',
    input: { kind: 'short', size: 512, multiple: 32 },
    mean: [0.5, 0.5, 0.5],
    std: [0.5, 0.5, 0.5],
    output: 'clamp',
    gpu: true,
  },
  'sam-encoder': {
    id: 'sam-encoder',
    label: 'SlimSAM image encoder, 8-bit',
    repo: 'Xenova/slimsam-77-uniform',
    revision: '5850ab45f587c112167512ffef949107115e26a0',
    file: 'onnx/vision_encoder_quantized.onnx',
    bytes: 8_882_165,
    sha256: 'cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971',
    licence: 'Apache-2.0',
    source: 'SlimSAM by Zigeng Chen et al. (Apache-2.0), from Segment Anything (Apache-2.0)',
    input: { kind: 'sam' },
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
    output: 'sam',
    gpu: false,
  },
  'sam-decoder': {
    id: 'sam-decoder',
    label: 'SlimSAM mask decoder, 8-bit',
    repo: 'Xenova/slimsam-77-uniform',
    revision: '5850ab45f587c112167512ffef949107115e26a0',
    file: 'onnx/prompt_encoder_mask_decoder_quantized.onnx',
    bytes: 4_903_810,
    sha256: 'cb90b279f549d2cab7fd6e20c38522438c65d84bdcca3d2a764cff7d857fdce2',
    licence: 'Apache-2.0',
    source: 'SlimSAM by Zigeng Chen et al. (Apache-2.0), from Segment Anything (Apache-2.0)',
    input: { kind: 'sam' },
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
    output: 'sam',
    gpu: false,
  },
};

/** Where model files are downloaded from: Hugging Face, or a mirror with the same paths. */
export const modelUrl = (m: ModelSpec, base = 'https://huggingface.co') => `${base.replace(/\/$/, '')}/${m.repo}/resolve/${m.revision}/${m.file}`;

export type Quality = 'fast' | 'balanced' | 'high';
export type ModelFamily = 'general' | 'portrait';

export interface AiPlan {
  model: ModelId;
  /** Override for the input size (MODNet only). */
  size?: number;
  /** Edge-aware refinement the quality level adds (px of the working copy), 0 = none. */
  edgeAware: number;
  summary: string;
}

/**
 * What each quality level really does. `gpu`: the run will use WebGPU. ISNet's 16-bit model is
 * fast there (≈6 s vs ≈39 s for the 8-bit one on an Intel UHD 630) but slow on the CPU, where
 * 16-bit maths is emulated (≈80 s vs ≈34 s), so each backend gets the model that suits it.
 */
export const aiPlan = (family: ModelFamily, q: Quality, gpu = false): AiPlan => {
  if (family === 'portrait') {
    if (q === 'fast') return { model: 'modnet', size: 320, edgeAware: 0, summary: 'MODNet at 320 px (26 MB)' };
    if (q === 'balanced') return { model: 'modnet', size: 512, edgeAware: 0, summary: 'MODNet at 512 px (26 MB)' };
    return { model: 'modnet', size: 512, edgeAware: 3, summary: 'MODNet at 512 px (26 MB) + edge-aware refinement' };
  }
  if (q === 'fast') return { model: 'u2netp', edgeAware: 0, summary: 'U²-Netp at 320 px (4.6 MB), on the CPU' };
  const model: ModelId = gpu ? 'isnet-fp16' : 'isnet-q8';
  const name = gpu ? 'ISNet 16-bit at 1024 px (88 MB) on WebGPU' : 'ISNet 8-bit at 1024 px (46 MB) on the CPU';
  if (q === 'balanced') return { model, edgeAware: 0, summary: name };
  return { model, edgeAware: 3, summary: `${name} + edge-aware refinement` };
};

/** Input size for a model and image. */
export const inputSize = (m: ModelSpec, w: number, h: number, override?: number) => {
  if (m.input.kind === 'square') return { width: m.input.size, height: m.input.size };
  if (m.input.kind === 'short') {
    const short = override ?? m.input.size;
    const k = short / Math.min(w, h);
    const mult = m.input.multiple;
    // keep the long side reasonable for very tall or wide images
    const cap = (v: number) => Math.min(short * 2, Math.max(mult, Math.round((v * k) / mult) * mult));
    return { width: cap(w), height: cap(h) };
  }
  const k = 1024 / Math.max(w, h);
  return { width: Math.round(w * k), height: Math.round(h * k) };
};

/**
 * Image → normalised CHW float tensor data at (W, H), stretched to fill. Transparent pixels are
 * composited on white first (models were trained on opaque photos).
 * `pad` places the image in the top-left of a larger zero tensor (SAM).
 */
export const toTensor = (r: Raster, W: number, H: number, mean: number[], std: number[], pad?: { width: number; height: number }): Float32Array => {
  const TW = pad?.width ?? W;
  const TH = pad?.height ?? H;
  const out = new Float32Array(3 * TW * TH);
  const plane = TW * TH;
  const { width: w, height: h, data } = r;
  const kx = w / W;
  const ky = h / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + 0.5) * ky - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(h - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * kx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(w - 1, x0 + 1);
      const tx = fx - x0;
      const p00 = (y0 * w + x0) * 4;
      const p01 = (y0 * w + x1) * 4;
      const p10 = (y1 * w + x0) * 4;
      const p11 = (y1 * w + x1) * 4;
      const o = y * TW + x;
      for (let c = 0; c < 3; c++) {
        const px = (p: number) => {
          const a = data[p + 3] / 255;
          return data[p + c] * a + 255 * (1 - a);
        };
        const top = px(p00) + (px(p01) - px(p00)) * tx;
        const bot = px(p10) + (px(p11) - px(p10)) * tx;
        out[c * plane + o] = ((top + (bot - top) * ty) / 255 - mean[c]) / std[c];
      }
    }
  }
  return out;
};

/** Raw model output → probabilities 0–1 (in place). */
export const normaliseOutput = (out: Float32Array, kind: ModelSpec['output']): Float32Array => {
  if (kind === 'minmax') {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < out.length; i++) {
      if (out[i] < lo) lo = out[i];
      if (out[i] > hi) hi = out[i];
    }
    const k = hi - lo > 1e-6 ? 1 / (hi - lo) : 0;
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) * k;
  } else if (kind === 'sam') {
    for (let i = 0; i < out.length; i++) out[i] = 1 / (1 + Math.exp(-out[i]));
  } else {
    for (let i = 0; i < out.length; i++) out[i] = out[i] < 0 ? 0 : out[i] > 1 ? 1 : out[i];
  }
  return out;
};

/* ---------- Segment Anything ---------- */

export interface SamPoint {
  /** Position in the image, 0–1. */
  x: number;
  y: number;
  /** true = part of the subject, false = not. */
  positive: boolean;
}

/** Points (0–1 of the image) → SAM input coordinates (the image scaled so its long side is 1024). */
export const samPoints = (points: SamPoint[], w: number, h: number) => {
  const { width, height } = inputSize(MODELS['sam-encoder'], w, h);
  const coords = new Float32Array(points.length * 2);
  const labels = new BigInt64Array(points.length);
  points.forEach((p, i) => {
    coords[i * 2] = p.x * width;
    coords[i * 2 + 1] = p.y * height;
    labels[i] = p.positive ? BigInt(1) : BigInt(0);
  });
  return { coords, labels, width, height };
};

/** Best of SAM's three masks by its own quality score. */
export const bestMask = (iou: Float32Array | number[]) => {
  let best = 0;
  for (let i = 1; i < iou.length; i++) if (iou[i] > iou[best]) best = i;
  return best;
};

/**
 * SAM's 256×256 logits (for the padded 1024 square) → the part covering the image, at (cw, ch),
 * ready to be resized to the working copy.
 */
export const samCrop = (logits: Float32Array, resizedW: number, resizedH: number) => {
  // 256 px cover 1024 → the image occupies the top-left resized/4 pixels
  const cw = Math.max(1, Math.round(resizedW / 4));
  const ch = Math.max(1, Math.round(resizedH / 4));
  const out = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) out.set(logits.subarray(y * 256, y * 256 + cw), y * cw);
  return { data: out, width: cw, height: ch };
};
