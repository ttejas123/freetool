'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

/*
 * "IN → OUT" scene for the hero's feature card. Each scene shows real input a tool takes,
 * a pixel arrow with a progress bar, then the real output it gives back. Scenes cycle on
 * their own, pause on hover/focus, and rest on the finished output under reduced motion.
 */

const V = '#c8b6f9'; // lavender
const O = '#ff5a36'; // orange
const Y = '#ffd27a'; // yellow
const G = '#8fe3a8'; // green
const W = '#ffffff';
const DIM = '#3a3a3a';

/* ─── helpers ────────────────────────────────────────────────────────────── */

const pop = (i: number, step = 45) => ({ animationDelay: `${i * step}ms` });

/** Absolutely positioned bar, in % of the panel. */
const Bar = ({ i, l, t, w, h = 6, c, r = 0 }: { i: number; l: number; t: number; w: number; h?: number; c: string; r?: number }) => (
  <span
    className="absolute anim-row-in"
    style={{ left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${h}%`, background: c, rotate: `${r}deg`, ...pop(i) }}
  />
);

const Mono = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <div className={`absolute inset-0 p-[12%] flex flex-col justify-center font-mono text-[10px] md:text-[11px] xl:text-[12px] leading-[1.7] ${className}`}>
    {children}
  </div>
);

const Line = ({ i, c = W, children }: { i: number; c?: string; children: React.ReactNode }) => (
  <div className="anim-row-in whitespace-nowrap" style={{ color: c, ...pop(i, 80) }}>
    {children}
  </div>
);

/** Small seeded PRNG so generated patterns are identical on server and client. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/* ─── scene artwork ──────────────────────────────────────────────────────── */

const JsonIn = () => (
  <>
    <Bar i={0} l={26} t={18} w={44} c={V} r={-6} />
    <Bar i={1} l={42} t={31} w={34} c={O} r={5} />
    <Bar i={2} l={14} t={41} w={58} c="#8a8a8a" r={-3} />
    <Bar i={3} l={22} t={53} w={44} c={O} r={4} />
    <Bar i={4} l={30} t={62} w={40} c={V} r={6} />
    <Bar i={5} l={18} t={72} w={50} c={O} r={-4} />
    <Bar i={6} l={50} t={84} w={24} c="#8a8a8a" r={3} />
  </>
);

const JsonOut = () => (
  <>
    <Bar i={0} l={14} t={13} w={8} h={8} c={O} />
    <Bar i={1} l={28} t={27} w={50} c={V} />
    <Bar i={2} l={28} t={40} w={34} c={W} />
    <Bar i={3} l={40} t={53} w={44} c={V} />
    <Bar i={4} l={28} t={66} w={44} c={W} />
    <Bar i={5} l={14} t={80} w={8} h={8} c={O} />
  </>
);

const MOSAIC = (() => {
  const r = rng(3);
  const colors = [V, O, Y, G, W, O, Y];
  return Array.from({ length: 49 }, (_, i) => {
    const x = i % 7;
    const y = Math.floor(i / 7);
    // a dark corner, like a photo with a shadow
    if ((x >= 5 && y <= 1) || (x === 6 && y === 2)) return '#141414';
    return colors[Math.floor(r() * colors.length)];
  });
})();

const PaletteIn = () => (
  <div className="absolute inset-[13%] grid grid-cols-7 grid-rows-7">
    {MOSAIC.map((c, i) => (
      <span key={i} className="anim-pixel-pop" style={{ background: c, ...pop(i, 12) }} />
    ))}
  </div>
);

const PaletteOut = () => (
  <div className="absolute inset-[11%] flex gap-[5%]">
    {[O, V, Y, G, W].map((c, i) => (
      <span key={c} className="flex-1 anim-bar-grow" style={{ background: c, ...pop(i, 90) }} />
    ))}
  </div>
);

const LockIn = () => (
  <svg viewBox="0 0 16 16" className="absolute inset-[14%] w-[72%] h-[72%]" shapeRendering="crispEdges" aria-hidden="true">
    <g className="anim-pixel-pop" style={pop(0)} fill={V}>
      <rect x="5" y="1" width="6" height="1" />
      <rect x="4" y="2" width="1" height="5" />
      <rect x="11" y="2" width="1" height="5" />
    </g>
    <g className="anim-pixel-pop" style={pop(3)}>
      <rect x="2" y="7" width="12" height="8" fill={O} />
      <rect x="7" y="9" width="2" height="4" fill="#141414" />
    </g>
  </svg>
);

const PasswordOut = () => (
  <svg viewBox="0 0 16 16" className="absolute inset-[8%] w-[84%] h-[84%]" shapeRendering="crispEdges" aria-hidden="true">
    {Array.from({ length: 8 }, (_, i) => (
      <rect key={i} x={0.4 + i * 1.95} y="5" width="1.2" height="1.2" fill={W} className="anim-pixel-pop" style={pop(i, 70)} />
    ))}
    {[
      [6, 10],
      [7, 11],
      [8, 10],
      [9, 9],
      [10, 8],
    ].map(([x, y], i) => (
      <rect key={`c${i}`} x={x} y={y} width="1" height="1" fill={G} className="anim-pixel-pop" style={pop(9 + i, 70)} />
    ))}
  </svg>
);

const CSV = [
  ['tejas', '20'],
  ['sneha', '12'],
  ['you', '9'],
  ['team', '41'],
];

const CsvIn = () => (
  <Mono>
    <Line i={0} c={O}>name,tools</Line>
    {CSV.map(([n, t], i) => (
      <Line key={n} i={i + 1}>
        {n},{t}
      </Line>
    ))}
  </Mono>
);

const TableOut = () => (
  <div className="absolute inset-[10%] flex flex-col justify-center font-mono text-[10px] md:text-[11px] xl:text-[12px]">
    {[['name', 'tools'], ...CSV].map(([n, t], i) => (
      <div
        key={n}
        className="grid grid-cols-2 gap-px anim-row-in"
        style={{ background: i === 0 ? O : i % 2 ? '#2f2f2f' : '#272727', ...pop(i, 80) }}
      >
        <span className={`px-[8%] py-[3%] ${i === 0 ? 'text-ft-ink' : 'text-white'}`}>{n}</span>
        <span className={`px-[8%] py-[3%] border-l border-[#1a1a1a] ${i === 0 ? 'text-ft-ink' : 'text-ft-violet'}`}>{t}</span>
      </div>
    ))}
  </div>
);

const CaseIn = () => (
  <Mono className="!text-[13px] md:!text-[15px] xl:!text-[17px] leading-[1.35]">
    <Line i={0}>hello</Line>
    <Line i={1}>world</Line>
  </Mono>
);

const CaseOut = () => (
  <Mono className="leading-[2]">
    <Line i={0} c={O}>HELLO_WORLD</Line>
    <Line i={1} c={V}>helloWorld</Line>
    <Line i={2}>hello-world</Line>
    <Line i={3} c={Y}>Hello World</Line>
  </Mono>
);

const LinkIn = () => (
  <Mono>
    <svg viewBox="0 0 10 5" className="w-[36%] mb-[10%] anim-pixel-pop" shapeRendering="crispEdges" fill={V} aria-hidden="true">
      <rect x="0" y="0" width="5" height="1.4" />
      <rect x="4" y="1.4" width="1.4" height="1" />
      <rect x="3" y="2.6" width="7" height="2" />
    </svg>
    <Line i={1}>freetool.shop</Line>
  </Mono>
);

/** QR-looking pattern: three finder squares plus seeded modules. */
const QR = (() => {
  const n = 17;
  const r = rng(11);
  const cells: Array<[number, number]> = [];
  const finder = (fx: number, fy: number, x: number, y: number) => {
    const dx = x - fx;
    const dy = y - fy;
    if (dx < 0 || dy < 0 || dx > 4 || dy > 4) return null;
    const ring = dx === 0 || dy === 0 || dx === 4 || dy === 4;
    const core = dx === 2 && dy === 2;
    return ring || core;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const f = finder(0, 0, x, y) ?? finder(n - 5, 0, x, y) ?? finder(0, n - 5, x, y);
      const nearFinder = (x <= 5 && y <= 5) || (x >= n - 6 && y <= 5) || (x <= 5 && y >= n - 6);
      if (f === true || (f === null && !nearFinder && r() > 0.52)) cells.push([x, y]);
    }
  }
  return { n, cells };
})();

const QrOut = () => (
  <div className="absolute inset-[9%] bg-white p-[7%] anim-pixel-pop">
    <svg viewBox={`0 0 ${QR.n} ${QR.n}`} className="w-full h-full" shapeRendering="crispEdges" aria-hidden="true">
      {QR.cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#141414" className="anim-pixel-pop" style={pop(x + y, 25)} />
      ))}
    </svg>
  </div>
);

const Photo = ({ className = '', i = 0 }: { className?: string; i?: number }) => (
  <svg viewBox="0 0 40 30" className={`anim-pixel-pop ${className}`} style={pop(i)} shapeRendering="crispEdges" aria-hidden="true">
    <rect width="40" height="30" fill={DIM} />
    <rect x="5" y="5" width="6" height="6" fill={Y} />
    <path d="M0 30 L0 24 L14 13 L22 21 L30 14 L40 22 L40 30 Z" fill={O} />
  </svg>
);

const ImageIn = () => (
  <div className="absolute inset-[12%] flex flex-col justify-center gap-[8%]">
    <Photo className="w-full" />
    <div className="font-mono text-[10px] md:text-[11px] xl:text-[12px] text-white anim-row-in" style={pop(3)}>
      4.2 MB
    </div>
  </div>
);

const ImageOut = () => (
  <div className="absolute inset-[12%] flex flex-col items-center justify-center gap-[6%]">
    <Photo className="w-[52%]" />
    <div className="font-mono text-[10px] md:text-[11px] xl:text-[12px] leading-tight text-center anim-row-in" style={{ color: G, ...pop(3) }}>
      0.8 MB
      <div className="text-[9px] opacity-80">−81%</div>
    </div>
  </div>
);

const Node = ({ i, l, t, c }: { i: number; l: number; t: number; c: string }) => (
  <span className="absolute w-[18%] h-[18%] anim-pixel-pop" style={{ left: `${l}%`, top: `${t}%`, background: c, ...pop(i, 90) }} />
);

const PipelineIn = () => (
  <>
    <Node i={0} l={14} t={16} c={V} />
    <Node i={1} l={60} t={30} c={O} />
    <Node i={2} l={26} t={64} c={W} />
    <Node i={3} l={64} t={70} c={Y} />
  </>
);

const PipelineOut = () => (
  <>
    <Bar i={4} l={30} t={39} w={14} h={4} c={G} />
    <Bar i={5} l={60} t={39} w={14} h={4} c={G} />
    <Bar i={6} l={49} t={50} w={4} h={14} c={G} />
    <Node i={0} l={12} t={32} c={V} />
    <Node i={1} l={42} t={32} c={O} />
    <Node i={2} l={72} t={32} c={W} />
    <Node i={3} l={42} t={64} c={Y} />
  </>
);

type Scene = { name: string; path: string; In: () => React.ReactElement; Out: () => React.ReactElement };

const SCENES: Scene[] = [
  { name: 'JSON Formatter', path: 'json-formatter', In: JsonIn, Out: JsonOut },
  { name: 'Color Palette', path: 'color-palette', In: PaletteIn, Out: PaletteOut },
  { name: 'Password Generator', path: 'password-generator', In: LockIn, Out: PasswordOut },
  { name: 'CSV to Table', path: 'data-visualizer', In: CsvIn, Out: TableOut },
  { name: 'Case Converter', path: 'text-case-converter', In: CaseIn, Out: CaseOut },
  { name: 'QR Code Generator', path: 'qr-generator', In: LinkIn, Out: QrOut },
  { name: 'Image Compressor', path: 'image-compressor', In: ImageIn, Out: ImageOut },
  { name: 'Pipeline Builder', path: 'pipeline-builder', In: PipelineIn, Out: PipelineOut },
];

/* ─── player ─────────────────────────────────────────────────────────────── */

type Phase = 'in' | 'run' | 'out';
const TIMING: Record<Phase, number> = { in: 900, run: 1300, out: 2800 };

const PixelArrow = () => (
  <svg viewBox="0 0 8 6" className="w-8 h-6" fill="#fff" shapeRendering="crispEdges" aria-hidden="true">
    <rect x="0" y="2" width="6" height="2" />
    <rect x="5" y="0" width="1" height="6" />
    <rect x="6" y="1" width="1" height="4" />
    <rect x="7" y="2" width="1" height="2" />
  </svg>
);

const REDUCED = '(prefers-reduced-motion: reduce)';
const subscribeReduced = (cb: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
const useReducedMotion = () =>
  useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false);

const column = 'w-[34%] max-w-[170px] flex flex-col items-center gap-2.5';
const panel = 'relative w-full aspect-square rounded-[14px] bg-[#262626] overflow-hidden';
const label = 'font-mono text-[10px] leading-none tracking-[0.2em]';

export const ToolScene = ({ className = '' }: { className?: string }) => {
  const [scene, setScene] = useState(0);
  const [step, setStep] = useState<Phase>('in');
  const [paused, setPaused] = useState(false);
  const still = useReducedMotion();
  const phase: Phase = still ? 'out' : step;

  useEffect(() => {
    if (paused || still) return;
    const id = window.setTimeout(() => {
      if (step === 'in') setStep('run');
      else if (step === 'run') setStep('out');
      else {
        setScene((s) => (s + 1) % SCENES.length);
        setStep('in');
      }
    }, TIMING[step]);
    return () => window.clearTimeout(id);
  }, [step, scene, paused, still]);

  const { name, path, In, Out } = SCENES[scene];
  const done = phase === 'out';

  return (
    <div
      className={`bg-ft-ink text-white ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      role="region"
      aria-roledescription="carousel"
      aria-label="Tools in action"
    >
      <a
        href={`/${path}/`}
        aria-label={`Open ${name}`}
        className="group absolute inset-0 pb-10 flex flex-col items-center justify-center gap-[6%]"
      >
        <div key={scene} className="w-full flex items-center justify-center gap-[5%] px-[6%]">
          <div className={column}>
            <span className={`${label} text-gray-400`}>IN</span>
            <div className={panel}>
              <In />
            </div>
          </div>

          <div className="flex flex-col items-center gap-3 w-[16%] max-w-[72px] pt-5">
            <PixelArrow />
            <div className="h-1 w-full bg-[#3a3a3a]">
              <div
                className={`h-full bg-ft-orange ${phase === 'run' ? 'transition-[width] duration-[1200ms] ease-linear' : ''}`}
                style={{ width: phase === 'in' ? '0%' : '100%' }}
              />
            </div>
          </div>

          <div className={column}>
            <span className={`${label} text-ft-orange`}>OUT</span>
            <div className={`${panel} transition-opacity duration-500 ${done ? 'opacity-100' : 'opacity-50'}`}>{done && <Out />}</div>
          </div>
        </div>

        <div className="font-mono text-[12px] md:text-[13px] uppercase tracking-[0.22em] transition-colors group-hover:text-ft-orange">
          {name}
        </div>
      </a>

      <div className="absolute inset-x-0 bottom-4 z-10 flex justify-center gap-1.5">
        {SCENES.map((sc, i) => (
          <button
            key={sc.name}
            onClick={() => {
              setScene(i);
              setStep('in');
            }}
            aria-label={`Show ${sc.name}`}
            aria-current={i === scene}
            className="py-1.5"
          >
            <span className={`block h-[3px] w-4 transition-colors duration-300 ${i === scene ? 'bg-ft-orange' : 'bg-[#3a3a3a] hover:bg-gray-500'}`} />
          </button>
        ))}
      </div>
    </div>
  );
};
