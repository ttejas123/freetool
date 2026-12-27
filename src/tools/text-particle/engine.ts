/*
 * Particle text engine (our own code, no dependencies).
 *
 * Each particle has a home point inside the letters. It travels there during the intro,
 * floats around it afterwards, is pushed or pulled by the pointer, springs back after a burst,
 * and flows to new homes when the word changes.
 *
 * IMPORTANT: this function must stay fully self-contained (no imports, no outside constants,
 * no TypeScript-only runtime features). The tool's "embed code" ships it to other websites
 * through createParticleText.toString().
 */

export type Intro = 'gather' | 'rain' | 'swirl' | 'sweep' | 'spread' | 'rise' | 'fly' | 'scatter' | 'wave' | 'bounce';
export type Shape = 'dot' | 'square' | 'dash' | 'ring' | 'plus' | 'cross' | 'diamond' | 'triangle' | 'star' | 'heart';
export type Highlight = 'motion' | 'sweep';
export type Background = 'dark' | 'light' | 'none';
/** 'sans' | 'serif' | 'mono', or any font family name (web fonts must be on the page). */
export type Font = string;
export type MouseMode = 'push' | 'pull' | 'off';
export type ColorMode = 'two' | 'three' | 'rainbow';

export interface ParticleSettings {
  text: string;
  /** Treat the text as comma-separated words and flow from one to the next. */
  words: boolean;
  /** Seconds each word stays. */
  interval: number;
  font: Font;
  intro: Intro;
  colorMode: ColorMode;
  color: string;
  accent: string;
  third: string;
  highlight: Highlight;
  shape: Shape;
  size: number;
  gap: number;
  mouse: MouseMode;
  burst: boolean;
  float: boolean;
  glow: boolean;
  background: Background;
}

export interface ParticleEngine {
  replay: () => void;
  /** Draw the current frame at another pixel size (same shape as the preview). */
  renderAt: (width: number, height: number) => HTMLCanvasElement;
  destroy: () => void;
}

export function createParticleText(
  canvas: HTMLCanvasElement,
  source: ParticleSettings | (() => ParticleSettings),
): ParticleEngine {
  const get = typeof source === 'function' ? source : () => source;
  const wrap = canvas.parentElement as HTMLElement;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

  const TONES = 16;
  const MAX = 7000;
  const BG = { dark: '#17161c', light: '#faf9ff' } as Record<string, string>;
  const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
  const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
  const inOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const outBounce = (t: number) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  };
  // shapes drawn with lines; the rest are filled
  const STROKED: Record<string, boolean> = { dash: true, ring: true, plus: true, cross: true };
  const rgb = (hex: string) => {
    const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const mix = (a: number[], b: number[], t: number) =>
    'rgb(' + a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(',') + ')';
  const fontStack = (f: string) =>
    f === 'serif'
      ? 'Georgia, "Times New Roman", serif'
      : f === 'mono'
        ? 'ui-monospace, "SF Mono", Menlo, monospace'
        : f === 'sans' || !f
          ? getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif'
          : '"' + f.replace(/"/g, '') + '", system-ui, sans-serif';
  // a web font may still be downloading: draw with the fallback now, then rebuild once it is ready
  const fontsAsked: Record<string, boolean> = {};
  const whenFontReady = (font: string) => {
    const fonts = document.fonts;
    if (!fonts || fontsAsked[font] || fonts.check(font)) return;
    fontsAsked[font] = true;
    fonts.load(font).then(
      () => {
        layoutKey = '';
      },
      () => {},
    );
  };
  const wordsOf = (st: ParticleSettings) => {
    if (!st.words) return [st.text.trim() || ' '];
    const list = st.text.split(',').map((w) => w.trim()).filter(Boolean);
    return list.length ? list : [' '];
  };

  type P = {
    tx: number; ty: number; x: number; y: number; sx: number; sy: number;
    ox: number; oy: number; vx: number; vy: number;
    seed: number; depth: number; delay: number; r0: number; a0: number; angle: number;
  };

  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let particles: P[] = [];
  let homes: number[][][] = []; // per word: [x, y][] sorted by x
  let wordIndex = 0;
  let W = 0;
  let H = 0;
  let dpr = 1;
  let raf = 0;
  let last = 0;
  let layoutKey = '';
  let lastText = '';
  let moveStart = 0;
  let moving = false;
  let moveKind = 'intro';
  let shownAt = 0;
  let visible = true;
  let palette: string[] = [];
  const buckets: P[][] = [];
  for (let i = 0; i < TONES; i++) buckets.push([]);
  const ptr = { active: false, x: 0, y: 0, sx: 0, sy: 0 };

  const homesFor = (text: string, st: ParticleSettings) => {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const o = off.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    const family = fontStack(st.font);
    let size = H * 0.46;
    o.font = '800 ' + size + 'px ' + family;
    const width = o.measureText(text).width;
    if (width > W * 0.86) size = Math.max(12, size * ((W * 0.86) / width));
    o.font = '800 ' + size + 'px ' + family;
    whenFontReady('800 40px ' + family);
    const m = o.measureText(text);
    const ascent = m.actualBoundingBoxAscent || size * 0.75;
    const descent = m.actualBoundingBoxDescent || size * 0.2;
    o.textAlign = 'center';
    o.textBaseline = 'alphabetic';
    o.fillStyle = '#fff';
    o.fillText(text, W / 2, H / 2 + (ascent - descent) / 2);
    const data = o.getImageData(0, 0, W, H).data;
    const gap = Math.max(2, Math.round(st.gap));
    const out: number[][] = [];
    for (let y = 0; y < H; y += gap) {
      for (let x = 0; x < W; x += gap) {
        if (data[(y * W + x) * 4 + 3] > 110) out.push([x, y]);
      }
    }
    const stride = Math.max(1, Math.ceil(out.length / MAX));
    const kept = out.filter((_, i) => i % stride === 0);
    kept.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return kept;
  };

  // give every particle a home in `list`; sorted by x on both sides so dots travel sideways, not across
  const assign = (list: number[][]) => {
    if (!list.length) return;
    const order = particles.map((p, i) => i).sort((a, b) => particles[a].x - particles[b].x);
    const n = order.length;
    order.forEach((pi, k) => {
      const h = list[Math.min(list.length - 1, Math.floor((k * list.length) / n))];
      particles[pi].tx = h[0];
      particles[pi].ty = h[1];
    });
  };

  const build = (replay: boolean) => {
    const st = get();
    const rect = wrap.getBoundingClientRect();
    W = Math.max(1, Math.floor(rect.width));
    H = Math.max(1, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    homes = wordsOf(st).map((w) => homesFor(w, st));
    const count = Math.max(1, ...homes.map((h) => h.length));
    if (particles.length !== count) {
      particles = [];
      for (let i = 0; i < count; i++) {
        particles.push({
          tx: W / 2, ty: H / 2, x: Math.random() * W, y: Math.random() * H, sx: 0, sy: 0,
          ox: 0, oy: 0, vx: 0, vy: 0,
          seed: Math.random(), depth: 0.5 + Math.random() * 0.8, delay: 0, r0: 0, a0: 0, angle: -Math.PI / 4,
        });
      }
    }
    wordIndex = Math.min(wordIndex, homes.length - 1);
    if (replay) wordIndex = 0;
    assign(homes[wordIndex]);
    if (replay) startIntro();
    else {
      for (const p of particles) {
        p.x = p.tx;
        p.y = p.ty;
      }
      shownAt = performance.now();
    }
  };

  const startIntro = () => {
    const st = get();
    moveStart = performance.now();
    moving = !reduced;
    moveKind = 'intro';
    const cx = W / 2;
    const cy = H / 2;
    for (const p of particles) {
      p.ox = p.oy = p.vx = p.vy = 0;
      if (reduced) {
        p.x = p.tx;
        p.y = p.ty;
        continue;
      }
      p.r0 = Math.hypot(p.tx - cx, (p.ty - cy) * 2);
      p.a0 = Math.atan2((p.ty - cy) * 2, p.tx - cx);
      if (st.intro === 'rain') {
        p.sx = p.tx + (p.seed - 0.5) * 24;
        p.sy = -10 - p.seed * H * 0.5;
        p.delay = p.seed * 700;
      } else if (st.intro === 'swirl') {
        p.delay = p.seed * 350;
        const r = p.r0 * 1.5 + 60;
        const a = p.a0 + 2.6;
        p.sx = cx + Math.cos(a) * r;
        p.sy = cy + (Math.sin(a) * r) / 2;
      } else if (st.intro === 'sweep') {
        p.sx = p.tx + 6 + p.seed * 10;
        p.sy = p.ty + (p.seed - 0.5) * H * 0.9;
        p.delay = (p.tx / W) * 900 + p.seed * 80;
      } else if (st.intro === 'spread') {
        p.sx = cx + (p.seed - 0.5) * 8;
        p.sy = cy + (p.depth - 0.9) * 8;
        p.delay = p.seed * 250;
      } else if (st.intro === 'rise') {
        p.sx = p.tx + (p.seed - 0.5) * 24;
        p.sy = H + 10 + p.seed * H * 0.5;
        p.delay = p.seed * 700;
      } else if (st.intro === 'fly') {
        p.sx = cx + (p.tx - cx) * 5;
        p.sy = cy + (p.ty - cy) * 5;
        p.delay = p.seed * 200;
      } else if (st.intro === 'scatter') {
        p.sx = Math.random() * W;
        p.sy = Math.random() * H;
        p.delay = p.seed * 300;
      } else if (st.intro === 'wave') {
        p.sx = -20 - p.seed * 60;
        p.sy = p.ty;
        p.delay = (p.tx / W) * 700 + p.seed * 60;
      } else if (st.intro === 'bounce') {
        p.sx = p.tx;
        p.sy = -20 - p.seed * 40;
        p.delay = (p.tx / W) * 600 + p.seed * 120;
      } else {
        const a = p.seed * Math.PI * 2;
        const d = 120 + p.depth * 160;
        p.sx = p.tx + Math.cos(a) * d;
        p.sy = p.ty + Math.sin(a) * d;
        p.delay = p.seed * 450;
      }
      p.x = p.sx;
      p.y = p.sy;
    }
  };

  const morphTo = (i: number) => {
    wordIndex = i;
    for (const p of particles) {
      p.sx = p.x;
      p.sy = p.y;
      p.delay = p.seed * 260;
    }
    assign(homes[wordIndex]);
    moveKind = 'morph';
    moveStart = performance.now();
    moving = !reduced;
    if (reduced) for (const p of particles) { p.x = p.tx; p.y = p.ty; }
  };

  const burst = (bx: number, by: number) => {
    if (reduced || !get().burst) return;
    const R = 150;
    for (const p of particles) {
      const dx = p.x - bx;
      const dy = p.y - by;
      const d = Math.hypot(dx, dy);
      if (d > R) continue;
      const f = 1 - d / R;
      const power = 900 * (0.25 + 0.75 * f * f) * p.depth;
      const a = Math.atan2(dy, dx) + (p.seed - 0.5) * 0.8;
      p.vx += Math.cos(a) * power;
      p.vy += Math.sin(a) * power;
    }
  };

  const makePalette = (st: ParticleSettings, time: number) => {
    const out: string[] = [];
    const a = rgb(st.color);
    const b = rgb(st.accent);
    const c = rgb(st.third);
    for (let i = 0; i < TONES; i++) {
      const t = i / (TONES - 1);
      if (st.colorMode === 'rainbow') out.push('hsl(' + ((t * 300 + time * 40) % 360) + ',90%,66%)');
      else if (st.colorMode === 'three') out.push(t < 0.5 ? mix(a, b, t * 2) : mix(b, c, (t - 0.5) * 2));
      else out.push(mix(a, b, t));
    }
    return out;
  };

  // draw the particles in their current place onto `target`, scaled by `scale`
  const paint = (target: CanvasRenderingContext2D, scale: number, blurScale: number) => {
    const st = get();
    if (st.background === 'none') target.clearRect(0, 0, W * scale, H * scale);
    else {
      target.fillStyle = BG[st.background];
      target.fillRect(0, 0, W * scale, H * scale);
    }
    const size = st.size * scale;
    const dash = Math.max(3, st.size * 2.4) * scale;
    const accent = 'rgb(' + rgb(st.accent).join(',') + ')';
    const motionOnly = st.colorMode === 'two' && st.highlight === 'motion';
    const stroked = !!STROKED[st.shape];
    const r = size / 2;
    target.lineWidth = st.shape === 'dash' ? Math.max(1, size * 0.7) : Math.max(1, size * 0.22);
    target.lineCap = 'round';
    target.lineJoin = 'round';
    for (let tone = 0; tone < TONES; tone++) {
      const group = buckets[tone];
      if (!group.length) continue;
      const glow = st.glow && (!motionOnly || tone > 0);
      target.shadowBlur = glow ? (4 + st.size * 2.5) * blurScale : 0;
      target.shadowColor = glow ? (motionOnly ? accent : palette[tone]) : 'transparent';
      target.fillStyle = palette[tone];
      target.strokeStyle = palette[tone];
      target.beginPath();
      for (const p of group) {
        const x = p.x * scale;
        const y = p.y * scale;
        if (st.shape === 'dash') {
          const dx = (Math.cos(p.angle) * dash) / 2;
          const dy = (Math.sin(p.angle) * dash) / 2;
          target.moveTo(x - dx, y - dy);
          target.lineTo(x + dx, y + dy);
        } else if (st.shape === 'square' || size <= 1.5) {
          target.rect(x - r, y - r, size, size);
        } else if (st.shape === 'ring') {
          target.moveTo(x + r, y);
          target.arc(x, y, r, 0, Math.PI * 2);
        } else if (st.shape === 'plus') {
          target.moveTo(x - r, y);
          target.lineTo(x + r, y);
          target.moveTo(x, y - r);
          target.lineTo(x, y + r);
        } else if (st.shape === 'cross') {
          const k = r * 0.75;
          target.moveTo(x - k, y - k);
          target.lineTo(x + k, y + k);
          target.moveTo(x + k, y - k);
          target.lineTo(x - k, y + k);
        } else if (st.shape === 'diamond') {
          target.moveTo(x, y - r);
          target.lineTo(x + r * 0.8, y);
          target.lineTo(x, y + r);
          target.lineTo(x - r * 0.8, y);
          target.closePath();
        } else if (st.shape === 'triangle') {
          target.moveTo(x, y - r);
          target.lineTo(x + r * 0.9, y + r * 0.6);
          target.lineTo(x - r * 0.9, y + r * 0.6);
          target.closePath();
        } else if (st.shape === 'star') {
          for (let k = 0; k < 10; k++) {
            const a = -Math.PI / 2 + (k * Math.PI) / 5;
            const rr = k % 2 ? r * 0.45 : r * 1.1;
            if (k) target.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
            else target.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
          }
          target.closePath();
        } else if (st.shape === 'heart') {
          target.moveTo(x, y + r * 0.9);
          target.bezierCurveTo(x - r * 1.3, y - r * 0.1, x - r * 0.55, y - r * 1.15, x, y - r * 0.35);
          target.bezierCurveTo(x + r * 0.55, y - r * 1.15, x + r * 1.3, y - r * 0.1, x, y + r * 0.9);
          target.closePath();
        } else {
          target.moveTo(x + r, y);
          target.arc(x, y, r, 0, Math.PI * 2);
        }
      }
      if (st.shape === 'dash' || (stroked && size > 1.5)) target.stroke();
      else target.fill();
    }
    target.shadowBlur = 0;
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    const st = get();

    // rebuild when the words, font, spacing or size change; play the intro again only for new text
    const rect = wrap.getBoundingClientRect();
    const key = [st.text, st.words, st.font, st.gap, Math.floor(rect.width), Math.floor(rect.height)].join('|');
    if (key !== layoutKey) {
      const textChanged = st.text !== lastText || !particles.length;
      layoutKey = key;
      lastText = st.text;
      build(textChanged);
    }

    // next word
    if (st.words && homes.length > 1 && !moving && now - shownAt > Math.max(1, st.interval) * 1000) {
      morphTo((wordIndex + 1) % homes.length);
    }

    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    const frames = dt * 60;
    const follow = 1 - Math.pow(0.8, frames);
    const turn = 1 - Math.pow(0.75, frames);
    ptr.sx += (ptr.x - ptr.sx) * (1 - Math.pow(0.8, frames));
    ptr.sy += (ptr.y - ptr.sy) * (1 - Math.pow(0.8, frames));
    const mouse = ptr.active && !reduced ? st.mouse : 'off';
    const float = st.float && !reduced;
    const time = now / 1000;
    const RR = st.mouse === 'pull' ? 130 : 110;
    const tonal = st.colorMode !== 'two' || st.highlight === 'sweep';
    let done = true;

    palette = makePalette(st, time);
    for (const b of buckets) b.length = 0;

    for (const p of particles) {
      let bx = p.tx;
      let by = p.ty;
      let hidden = false;

      if (moving) {
        const dur = moveKind === 'morph' ? 1100 : st.intro === 'sweep' ? 550 : 1300;
        const t = clamp((now - moveStart - p.delay) / dur, 0, 1);
        if (t < 1) done = false;
        if (moveKind === 'intro' && st.intro === 'sweep' && t === 0) hidden = true;
        if (moveKind === 'intro' && st.intro === 'swirl') {
          const e = inOutQuad(t);
          const r0 = p.r0 * 1.5 + 60;
          const r = r0 + (p.r0 - r0) * e;
          const a = p.a0 + 2.6 * (1 - e);
          bx = W / 2 + Math.cos(a) * r;
          by = H / 2 + (Math.sin(a) * r) / 2;
        } else {
          const intro = moveKind === 'intro' ? st.intro : '';
          const e = intro === 'rain' || intro === 'rise' ? inOutQuad(t) : intro === 'bounce' ? outBounce(t) : outCubic(t);
          bx = p.sx + (p.tx - p.sx) * e;
          by = p.sy + (p.ty - p.sy) * e;
          if (intro === 'wave') by += Math.sin(t * Math.PI) * Math.sin(p.tx * 0.025 + t * 6) * H * 0.18;
        }
      } else if (float) {
        bx += Math.sin(time * 0.9 + p.seed * 12) * 0.9 * p.depth;
        by += Math.cos(time * 0.8 + p.depth * 9) * 0.9 * p.depth;
      }

      if (p.vx || p.vy || p.ox || p.oy) {
        p.vx += (-22 * p.ox - 6.5 * p.vx) * dt;
        p.vy += (-22 * p.oy - 6.5 * p.vy) * dt;
        p.ox += p.vx * dt;
        p.oy += p.vy * dt;
        if (Math.abs(p.ox) + Math.abs(p.oy) < 0.05 && Math.abs(p.vx) + Math.abs(p.vy) < 1) p.ox = p.oy = p.vx = p.vy = 0;
        bx += p.ox;
        by += p.oy;
      }

      if (mouse !== 'off') {
        const dx = bx - ptr.sx;
        const dy = by - ptr.sy;
        const d = Math.hypot(dx, dy);
        if (d > 0 && d < RR) {
          const f = Math.pow(1 - d / RR, 2);
          if (mouse === 'push') {
            bx += (dx / d) * f * 42;
            by += (dy / d) * f * 42;
          } else {
            const pull = Math.min(f * 40, d * 0.7);
            bx -= (dx / d) * pull;
            by -= (dy / d) * pull;
          }
        }
      }

      const mx = (bx - p.x) * (moving ? 1 : follow);
      const my = (by - p.y) * (moving ? 1 : follow);
      p.x += mx;
      p.y += my;

      if (st.shape === 'dash') {
        const speed = Math.hypot(mx, my) / Math.max(frames, 0.001);
        const aim = speed > 0.3 ? Math.atan2(my, mx) : -Math.PI / 4;
        const diff = ((((aim - p.angle) % Math.PI) + Math.PI * 1.5) % Math.PI) - Math.PI / 2;
        p.angle += diff * turn;
      }

      if (hidden) continue;
      const heat = tonal ? clamp(p.tx / W, 0, 1) : clamp((Math.hypot(p.x - p.tx, p.y - p.ty) - 2) / 36, 0, 1);
      buckets[Math.round(heat * (TONES - 1))].push(p);
    }
    if (moving && done) {
      moving = false;
      shownAt = now;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint(ctx, 1, dpr);
  };

  const locate = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const onEnter = (e: PointerEvent) => {
    const [x, y] = locate(e);
    ptr.active = true;
    ptr.x = ptr.sx = x;
    ptr.y = ptr.sy = y;
  };
  const onMove = (e: PointerEvent) => {
    const [x, y] = locate(e);
    ptr.active = true;
    ptr.x = x;
    ptr.y = y;
  };
  const onLeave = () => {
    ptr.active = false;
  };
  const onDown = (e: PointerEvent) => {
    const [x, y] = locate(e);
    burst(x, y);
  };
  canvas.addEventListener('pointerenter', onEnter);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerdown', onDown);

  const io = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    last = 0;
  });
  io.observe(wrap);
  raf = requestAnimationFrame(frame);

  return {
    replay: () => {
      wordIndex = 0;
      if (homes.length) assign(homes[0]);
      startIntro();
    },
    renderAt: (width: number, height: number) => {
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const o = out.getContext('2d') as CanvasRenderingContext2D;
      const scale = width / Math.max(1, W);
      paint(o, scale, scale);
      return out;
    },
    destroy: () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerdown', onDown);
    },
  };
}
