/*
 * Sample images, drawn in the browser (no downloads): one for each kind of artwork the tracer handles.
 */
import type { LoadedImage } from './decode';
import { hasTransparency } from '../core/preprocess';
import type { ModeId } from '../core/modes';

export interface Sample {
  id: string;
  label: string;
  mode: ModeId;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  w: number;
  h: number;
}

const blob = (ctx: CanvasRenderingContext2D, pts: [number, number][]) => {
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const [nx, ny] = pts[(i + 1) % pts.length];
    const mx = (x + nx) / 2;
    const my = (y + ny) / 2;
    if (i === 0) ctx.moveTo(mx, my);
    else ctx.quadraticCurveTo(x, y, mx, my);
  });
  const [x0, y0] = pts[0];
  const [x1, y1] = pts[1];
  ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  ctx.closePath();
};

export const SAMPLES: Sample[] = [
  {
    id: 'logo',
    label: 'Logo',
    mode: 'logo',
    w: 800,
    h: 560,
    draw: (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#6c47ff';
      c.beginPath();
      c.arc(250, 280, 170, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(195, 190);
      c.lineTo(345, 280);
      c.lineTo(195, 370);
      c.closePath();
      c.fill();
      c.fillStyle = '#111111';
      c.font = 'bold 150px Arial, sans-serif';
      c.fillText('Go', 455, 330);
      c.fillStyle = '#c6ff3d';
      c.fillRect(460, 360, 250, 28);
    },
  },
  {
    id: 'icon',
    label: 'Icon',
    mode: 'icon',
    w: 256,
    h: 256,
    draw: (c) => {
      c.clearRect(0, 0, 256, 256);
      c.fillStyle = '#ff5a36';
      c.beginPath();
      c.roundRect(28, 28, 200, 200, 48);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(128, 64);
      c.lineTo(146, 108);
      c.lineTo(194, 112);
      c.lineTo(158, 142);
      c.lineTo(170, 190);
      c.lineTo(128, 164);
      c.lineTo(86, 190);
      c.lineTo(98, 142);
      c.lineTo(62, 112);
      c.lineTo(110, 108);
      c.closePath();
      c.fill();
    },
  },
  {
    id: 'signature',
    label: 'Signature',
    mode: 'signature',
    w: 900,
    h: 360,
    draw: (c, w, h) => {
      // paper with a soft shadow on one side, so a fixed threshold would fail
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#fbf8f1');
      g.addColorStop(1, '#d9d3c4');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#1c2452';
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(90, 230);
      c.bezierCurveTo(120, 60, 200, 60, 170, 200);
      c.bezierCurveTo(150, 300, 230, 260, 260, 190);
      c.bezierCurveTo(290, 130, 300, 260, 340, 200);
      c.bezierCurveTo(380, 140, 390, 240, 430, 200);
      c.bezierCurveTo(470, 150, 480, 250, 530, 190);
      c.bezierCurveTo(560, 150, 600, 120, 590, 220);
      c.bezierCurveTo(585, 280, 650, 230, 700, 180);
      c.bezierCurveTo(740, 140, 800, 170, 820, 160);
      c.stroke();
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(120, 280);
      c.bezierCurveTo(350, 250, 600, 270, 800, 250);
      c.stroke();
    },
  },
  {
    id: 'sketch',
    label: 'Line drawing',
    mode: 'centerline',
    w: 700,
    h: 500,
    draw: (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#222222';
      c.lineWidth = 5;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      // a little house
      c.beginPath();
      c.moveTo(180, 420);
      c.lineTo(180, 240);
      c.lineTo(350, 110);
      c.lineTo(520, 240);
      c.lineTo(520, 420);
      c.closePath();
      c.moveTo(310, 420);
      c.lineTo(310, 320);
      c.lineTo(390, 320);
      c.lineTo(390, 420);
      c.moveTo(220, 270);
      c.rect(220, 270, 60, 50);
      c.moveTo(420, 270);
      c.rect(420, 270, 60, 50);
      c.moveTo(560, 140);
      c.arc(590, 110, 34, 0, Math.PI * 2);
      c.stroke();
    },
  },
  {
    id: 'pixel',
    label: 'Pixel art',
    mode: 'pixel',
    w: 24,
    h: 24,
    draw: (c) => {
      c.clearRect(0, 0, 24, 24);
      const rows = [
        '........XXXXXXXX........',
        '......XXRRRRRRRRXX......',
        '.....XRRRRRRRRRRRRX.....',
        '....XRRWWRRRRRRWWRRX....',
        '...XRRRWWRRRRRRWWRRRX...',
        '...XRRRRRRRRRRRRRRRRX...',
        '..XRRRRRRRRRRRRRRRRRRX..',
        '..XRRRRRRRRRRRRRRRRRRX..',
        '..XXXXXXXXXXXXXXXXXXXX..',
        '...XSSSSKSSSSSSKSSSSX...',
        '...XSSSSKSSSSSSKSSSSX...',
        '...XSSSSSSSSSSSSSSSSX...',
        '....XSSSSSSSSSSSSSSX....',
        '.....XXSSSSSSSSSSXX.....',
        '.......XXXXXXXXXX.......',
      ];
      const pal: Record<string, string> = { X: '#1d1b2e', R: '#e8413d', W: '#ffffff', S: '#f6d5b5', K: '#1d1b2e' };
      rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
          if (ch === '.') return;
          c.fillStyle = pal[ch];
          c.fillRect(x, y + 4, 1, 1);
        }),
      );
    },
  },
  {
    id: 'illustration',
    label: 'Illustration',
    mode: 'color',
    w: 800,
    h: 560,
    draw: (c, w, h) => {
      const sky = c.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#ffcf8a');
      sky.addColorStop(1, '#ff7b6b');
      c.fillStyle = sky;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff3c4';
      c.beginPath();
      c.arc(560, 210, 90, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#7c3a6b';
      blob(c, [
        [0, 420],
        [150, 250],
        [300, 380],
        [470, 230],
        [650, 360],
        [800, 300],
        [800, 560],
        [0, 560],
      ]);
      c.fill();
      c.fillStyle = '#3d1f4a';
      blob(c, [
        [0, 500],
        [220, 400],
        [420, 470],
        [620, 390],
        [800, 450],
        [800, 560],
        [0, 560],
      ]);
      c.fill();
    },
  },
];

export const renderSample = (s: Sample): LoadedImage => {
  const canvas = document.createElement('canvas');
  canvas.width = s.w;
  canvas.height = s.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  s.draw(ctx, s.w, s.h);
  const data = ctx.getImageData(0, 0, s.w, s.h).data;
  const raster = { width: s.w, height: s.h, data };
  return {
    raster,
    info: {
      name: `sample-${s.id}`,
      format: 'png',
      formatLabel: 'Sample',
      width: s.w,
      height: s.h,
      bytes: 0,
      hasAlpha: hasTransparency(raster),
      workWidth: s.w,
      workHeight: s.h,
      notes: ['Built-in sample image, drawn in your browser.'],
    },
  };
};
