/*
 * Demonstration images drawn on a canvas (no external photos, no licences to track). Each shows a
 * case the tool handles: a product for the AI, a logo on a flat colour, a green-screen subject,
 * and a hair-like soft edge.
 */
import type { Raster } from '../core/types';
import type { PresetId } from '../core/presets';
import type { LoadedImage } from './decode';

export interface Sample {
  id: string;
  label: string;
  preset: PresetId;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  width: number;
  height: number;
}

const bottle = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  // studio backdrop with a soft floor shadow
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#d9dde3');
  bg.addColorStop(1, '#b7bec7');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(30,35,45,0.28)';
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.86, w * 0.2, h * 0.035, 0, 0, Math.PI * 2);
  ctx.filter = 'blur(10px)';
  ctx.fill();
  ctx.filter = 'none';
  // bottle body
  const body = ctx.createLinearGradient(w * 0.36, 0, w * 0.64, 0);
  body.addColorStop(0, '#0f5132');
  body.addColorStop(0.35, '#2f9e6b');
  body.addColorStop(0.55, '#7fdcae');
  body.addColorStop(1, '#0c3f27');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(w * 0.45, h * 0.12);
  ctx.lineTo(w * 0.55, h * 0.12);
  ctx.lineTo(w * 0.55, h * 0.28);
  ctx.bezierCurveTo(w * 0.64, h * 0.34, w * 0.64, h * 0.38, w * 0.64, h * 0.44);
  ctx.lineTo(w * 0.64, h * 0.82);
  ctx.quadraticCurveTo(w * 0.64, h * 0.86, w * 0.6, h * 0.86);
  ctx.lineTo(w * 0.4, h * 0.86);
  ctx.quadraticCurveTo(w * 0.36, h * 0.86, w * 0.36, h * 0.82);
  ctx.lineTo(w * 0.36, h * 0.44);
  ctx.bezierCurveTo(w * 0.36, h * 0.38, w * 0.36, h * 0.34, w * 0.45, h * 0.28);
  ctx.closePath();
  ctx.fill();
  // cap and label
  ctx.fillStyle = '#e8c547';
  ctx.fillRect(w * 0.445, h * 0.08, w * 0.11, h * 0.06);
  ctx.fillStyle = '#f6f1e3';
  ctx.fillRect(w * 0.37, h * 0.52, w * 0.26, h * 0.18);
  ctx.fillStyle = '#1f2937';
  ctx.font = `600 ${Math.round(h * 0.045)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('FRESH', w * 0.5, h * 0.62);
  ctx.font = `${Math.round(h * 0.025)}px system-ui, sans-serif`;
  ctx.fillText('sparkling water', w * 0.5, h * 0.665);
};

const logo = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = '#fff6e8';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ff5a36';
  ctx.beginPath();
  ctx.arc(w * 0.32, h * 0.5, h * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff6e8';
  ctx.beginPath();
  ctx.arc(w * 0.32, h * 0.5, h * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1b1b3a';
  ctx.font = `800 ${Math.round(h * 0.2)}px system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText('orbit', w * 0.6 - h * 0.05, h * 0.52);
};

const greenScreen = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  const g = ctx.createRadialGradient(w * 0.5, h * 0.45, 10, w * 0.5, h * 0.5, w * 0.7);
  g.addColorStop(0, '#2fd16a');
  g.addColorStop(1, '#0f9a45');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // a person-like silhouette: head, shoulders, with shading
  const skin = ctx.createLinearGradient(w * 0.4, 0, w * 0.6, 0);
  skin.addColorStop(0, '#9a6a4f');
  skin.addColorStop(1, '#d9a582');
  ctx.fillStyle = '#2a2230';
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.33, w * 0.13, h * 0.17, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.38, w * 0.105, h * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3557a8';
  ctx.beginPath();
  ctx.moveTo(w * 0.2, h);
  ctx.bezierCurveTo(w * 0.22, h * 0.66, w * 0.36, h * 0.6, w * 0.5, h * 0.6);
  ctx.bezierCurveTo(w * 0.64, h * 0.6, w * 0.78, h * 0.66, w * 0.8, h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = skin;
  ctx.fillRect(w * 0.46, h * 0.5, w * 0.08, h * 0.12);
};

const furBall = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = '#6d7fa3';
  ctx.fillRect(0, 0, w, h);
  // soft, strand-like edge: many thin strokes radiating from a centre
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cx = w / 2;
  const cy = h / 2;
  ctx.fillStyle = '#f4e6cf';
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f4e6cf';
  for (let i = 0; i < 900; i++) {
    const a = rnd() * Math.PI * 2;
    const r0 = h * 0.22;
    const r1 = h * (0.27 + rnd() * 0.12);
    ctx.lineWidth = 0.6 + rnd() * 1.2;
    ctx.globalAlpha = 0.5 + rnd() * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.quadraticCurveTo(cx + Math.cos(a + 0.08) * (r0 + r1) * 0.5, cy + Math.sin(a + 0.08) * (r0 + r1) * 0.5, cx + Math.cos(a + 0.05) * r1, cy + Math.sin(a + 0.05) * r1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#2b2b2b';
  ctx.beginPath();
  ctx.arc(cx - h * 0.08, cy - h * 0.03, h * 0.025, 0, Math.PI * 2);
  ctx.arc(cx + h * 0.08, cy - h * 0.03, h * 0.025, 0, Math.PI * 2);
  ctx.fill();
};

export const SAMPLES: Sample[] = [
  { id: 'product', label: 'Product', preset: 'product', draw: bottle, width: 900, height: 1100 },
  { id: 'logo', label: 'Logo', preset: 'logo', draw: logo, width: 1200, height: 600 },
  { id: 'greenscreen', label: 'Green screen', preset: 'greenscreen', draw: greenScreen, width: 1000, height: 1000 },
  { id: 'fur', label: 'Soft edges', preset: 'hair', draw: furBall, width: 1000, height: 1000 },
];

export const renderSample = (s: Sample): LoadedImage => {
  const canvas = document.createElement('canvas');
  canvas.width = s.width;
  canvas.height = s.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  s.draw(ctx, s.width, s.height);
  const data = ctx.getImageData(0, 0, s.width, s.height).data;
  canvas.width = canvas.height = 0;
  const raster: Raster = { width: s.width, height: s.height, data };
  return { raster, file: null, info: { name: `sample-${s.id}`, format: 'sample', formatLabel: 'Sample', width: s.width, height: s.height, bytes: 0, orientation: 1, notes: ['Drawn in your browser as a demonstration.'] } };
};
