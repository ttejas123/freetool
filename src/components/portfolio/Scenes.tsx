import type { ReactNode } from 'react';
import type { SceneKind } from '@/data/portfolioTypes';

/*
 * Pictures for the projects that have no screenshot, drawn as the product would look: a chart with a spike
 * caught, a dashboard, a stack of caches. Each fills its box like a photo; what matters stays inside
 * y 90 to 710, because the wide picture at the top of the page cuts off the edges.
 */

const DARK = '#141414';
const PANEL = '#1f1f1f';
const RAISED = '#2b2b2b';
const EDGE = '#3a3a3a';
const MUTE = '#7a7a7a';
const INK = '#f7f7f7';
const CREAM = '#e9e6e1';
const SAND = '#d3cec6';
/** The accent of the drawings: a softer clay than the page's own orange. */
const HOT = '#dd8468';
const PEACH = '#e3d2c8';
const BLACK = '#0c0c0c';

const shadow = { filter: 'drop-shadow(0 30px 40px rgba(0,0,0,0.35))' };

/** A browser window: a bar with three dots, and whatever goes in it. */
const Frame = ({ x, y, w, h, light, children }: { x: number; y: number; w: number; h: number; light?: boolean; children?: ReactNode }) => (
  <g transform={`translate(${x} ${y})`}>
    <rect width={w} height={h} rx="18" fill={light ? INK : PANEL} style={shadow} />
    <path d={`M0 52H${w}`} stroke={light ? SAND : EDGE} />
    {[28, 50, 72].map((cx) => <circle key={cx} cx={cx} cy="26" r="6" fill={light ? SAND : EDGE} />)}
    {children}
  </g>
);

const Anomaly = () => {
  const line = 'M60 520C110 500 140 540 190 515S270 470 320 498 400 535 450 505 520 475 570 500 640 520 680 490C720 460 735 190 770 190S820 455 860 492 950 520 1000 496 1060 480 1100 492';
  return (
    <>
      <rect width="1160" height="800" fill={DARK} />
      {[190, 300, 410, 520].map((y) => <path key={y} d={`M60 ${y}H1100`} stroke="#242424" />)}
      <rect x="690" y="110" width="160" height="590" fill={HOT} opacity="0.13" />
      <path d={`${line}V700H60Z`} fill={INK} opacity="0.05" />
      <path d="M60 330H1100" stroke={MUTE} strokeWidth="2" strokeDasharray="8 10" />
      <path d={line} fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      {Array.from({ length: 40 }, (_, i) => {
        const near = i > 23 && i < 30;
        const h = near ? 60 + 34 * Math.sin(((i - 23.5) / 6) * Math.PI) : 22 + ((i * 37) % 29);
        return <rect key={i} x={62 + i * 26} y={700 - h} width="14" height={h} fill={near ? HOT : EDGE} />;
      })}
      <circle cx="770" cy="190" r="46" fill="none" stroke={HOT} strokeWidth="3" className="folio-ping" />
      <circle cx="770" cy="190" r="15" fill={HOT} stroke={DARK} strokeWidth="5" />
      <g transform="translate(286 128)">
        <rect width="392" height="104" rx="16" fill={INK} style={shadow} />
        <rect x="20" y="22" width="60" height="60" rx="14" fill={HOT} />
        <path d="M50 36v20M50 66v2" stroke={BLACK} strokeWidth="6" strokeLinecap="round" />
        <text x="100" y="48" fontSize="25" fontWeight="500" fill={BLACK}>Conversion spike found</text>
        <text x="100" y="79" fontSize="20" fill="#5a5a5a">Alert sent to the team</text>
      </g>
    </>
  );
};

const Dashboard = () => (
  <>
    <rect width="1160" height="800" fill={PEACH} />
    <g transform="rotate(-7 580 400)">
      <Frame x={130} y={130} w={1130} h={760} light>
        <rect x="0" y="53" width="150" height="707" fill={CREAM} />
        {[92, 140, 188, 236, 284].map((y, i) => <rect key={y} x="28" y={y} width={i % 2 ? 72 : 92} height="14" rx="7" fill={i === 1 ? HOT : SAND} />)}
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(${186 + i * 304} 88)`}>
            <rect width="280" height="130" rx="14" fill={i === 0 ? BLACK : CREAM} />
            <rect x="22" y="24" width="86" height="12" rx="6" fill={i === 0 ? MUTE : SAND} />
            <path d={['M22 100C60 96 70 70 110 78S170 50 200 58 240 34 258 38', 'M22 88C70 100 80 60 130 72S200 92 258 60', 'M22 62C60 58 90 90 130 84S210 76 258 98'][i]} fill="none" stroke={i === 0 ? HOT : BLACK} strokeWidth="5" strokeLinecap="round" />
          </g>
        ))}
        <rect x="186" y="246" width="584" height="330" rx="14" fill={CREAM} />
        {Array.from({ length: 14 }, (_, i) => {
          const h = [90, 130, 110, 160, 150, 200, 170, 220, 190, 236, 210, 250, 232, 264][i];
          return <rect key={i} x={214 + i * 38.5} y={548 - h} width="24" height={h} rx="4" fill={i === 11 ? HOT : BLACK} />;
        })}
        <rect x="794" y="246" width="280" height="330" rx="14" fill={BLACK} />
        <g fill="none" strokeWidth="34" transform="rotate(-90 934 411)">
          <circle cx="934" cy="411" r="82" stroke={RAISED} />
          <circle cx="934" cy="411" r="82" stroke={HOT} pathLength="100" strokeDasharray="62 100" />
          <circle cx="934" cy="411" r="82" stroke={INK} pathLength="100" strokeDasharray="22 100" strokeDashoffset="-64" />
        </g>
        {[620, 664, 708].map((y) => <path key={y} d={`M186 ${y}H1074`} stroke={SAND} strokeWidth="2" />)}
      </Frame>
    </g>
  </>
);

const Onboarding = () => (
  <>
    <rect width="1160" height="800" fill={CREAM} />
    {Array.from({ length: 15 }, (_, i) => {
      const [x, y] = [70 + (i % 5) * 104, 236 + Math.floor(i / 5) * 104];
      return (
        <g key={i}>
          <rect x={x} y={y} width="90" height="90" rx="12" fill="none" stroke={BLACK} strokeWidth="2" opacity="0.45" />
          <path d={`M${x + 16} ${y + 74}L${x + 74} ${y + 16}`} stroke={BLACK} strokeWidth="2" opacity="0.45" />
        </g>
      );
    })}
    <text x="68" y="196" fontSize="68" letterSpacing="-2" fill={BLACK} opacity="0.65">15 days</text>
    <path d="M600 385H668M646 363l22 22-22 22" fill="none" stroke={BLACK} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="894" cy="385" r="206" fill={HOT} />
    {Array.from({ length: 60 }, (_, i) => (
      <path key={i} d="M894 193v14" stroke={BLACK} strokeWidth={i % 5 ? 2 : 5} transform={`rotate(${i * 6} 894 385)`} />
    ))}
    <path d="M894 385V225A160 160 0 0 1 1032.6 465Z" fill={BLACK} />
    <circle cx="894" cy="385" r="9" fill={INK} />
    <text x="894" y="690" textAnchor="middle" fontSize="68" letterSpacing="-2" fill={BLACK}>20 minutes</text>
  </>
);

const Cache = () => {
  /** A flat slab seen from above and to the side, `y` at its middle. */
  const slab = (y: number, r: number, t: number, top: string, left: string, right: string) => (
    <g style={shadow}>
      <path d={`M${470 - r} ${y}L470 ${y + r / 2}V${y + r / 2 + t}L${470 - r} ${y + t}Z`} fill={left} />
      <path d={`M${470 + r} ${y}L470 ${y + r / 2}V${y + r / 2 + t}L${470 + r} ${y + t}Z`} fill={right} />
      <path d={`M470 ${y - r / 2}L${470 + r} ${y}L470 ${y + r / 2}L${470 - r} ${y}Z`} fill={top} />
    </g>
  );
  const name = (y: number, x: number, title: string, note: string) => (
    <g>
      <path d={`M${x} ${y}H800`} stroke={MUTE} strokeWidth="2" />
      <circle cx={x} cy={y} r="6" fill={INK} />
      <text x="820" y={y + 2} fontSize="32" letterSpacing="-0.6" fill={INK}>{title}</text>
      <text x="820" y={y + 34} fontSize="20" fill="#a5a5a5">{note}</text>
    </g>
  );
  return (
    <>
      <rect width="1160" height="800" fill={DARK} />
      {slab(560, 330, 56, '#3a3a3a', '#242424', '#1c1c1c')}
      {[0.4, 0.7].map((k) => <path key={k} d={`M470 ${560 - 165 * k}L${470 + 330 * k} 560L470 ${560 + 165 * k}L${470 - 330 * k} 560Z`} fill="none" stroke="#565656" strokeWidth="2" />)}
      {slab(385, 250, 46, INK, '#bdbab5', '#98958f')}
      {[-0.4, 0, 0.4].map((k) => <path key={k} d={`M${345 + 125 * k} ${447.5 + 62.5 * k}L${595 + 125 * k} ${322.5 + 62.5 * k}`} stroke={SAND} strokeWidth="2" />)}
      {slab(230, 160, 38, HOT, '#b0634a', '#8a4b37')}
      {name(230, 560, 'Local cache', 'Answers first')}
      {name(385, 650, 'Redis cluster', 'Shared by every service')}
      {name(560, 730, 'PostgreSQL', 'The source of truth')}
    </>
  );
};

const Mint = () => {
  /** Little coins and tokens, each made of a few plain shapes. */
  const art = (i: number, a: string, b: string) =>
    [
      <><circle cx="110" cy="110" r="72" fill={a} /><path d="M110 38a72 72 0 0 1 0 144Z" fill={b} /></>,
      <><path d="M110 30 190 110 110 190 30 110Z" fill={a} /><path d="M110 72 148 110 110 148 72 110Z" fill={b} /></>,
      <>{[0, 1, 2, 3].map((k) => <circle key={k} cx="110" cy="110" r={80 - k * 20} fill={k % 2 ? b : a} />)}</>,
      <><path d="M30 190V110a80 80 0 0 1 160 0v80Z" fill={a} /><circle cx="82" cy="118" r="15" fill={b} /><circle cx="138" cy="118" r="15" fill={b} /></>,
      <>{[0, 1, 2, 3, 4, 5].map((k) => <ellipse key={k} cx="110" cy="66" rx="19" ry="42" fill={a} transform={`rotate(${k * 60} 110 110)`} />)}<circle cx="110" cy="110" r="20" fill={b} /></>,
      <>{[0, 1, 2].map((k) => <path key={k} d={`M${36 + k * 50} 184V${120 - k * 34}h42V184Z`} fill={k === 1 ? b : a} />)}</>,
    ][i % 6];
  const looks = [[PANEL, INK, HOT], [CREAM, BLACK, HOT], [BLACK, HOT, CREAM], [INK, HOT, BLACK]];
  return (
    <>
      <rect width="1160" height="800" fill={DARK} />
      <g transform="rotate(-12 580 400) translate(-90 -190)">
        {Array.from({ length: 24 }, (_, i) => {
          const [bg, a, b] = looks[(i * 3 + Math.floor(i / 6)) % 4];
          const [x, y] = [(i % 6) * 236, Math.floor(i / 6) * 306];
          const chosen = i === 8;
          return (
            <g key={i} transform={`translate(${x} ${y})`}>
              <rect width="220" height="290" rx="18" fill={bg} stroke={chosen ? INK : 'none'} strokeWidth="6" style={chosen ? shadow : undefined} />
              {art(i, a, b)}
              <rect x="22" y="232" width="96" height="12" rx="6" fill={a} opacity="0.85" />
              <rect x="22" y="254" width="58" height="10" rx="5" fill={a} opacity="0.4" />
            </g>
          );
        })}
      </g>
    </>
  );
};

const Flags = () => (
  <>
    <rect width="1160" height="800" fill={CREAM} />
    <Frame x={150} y={100} w={860} h={600}>
      <text x="44" y="112" fontSize="34" letterSpacing="-0.8" fill={INK}>Feature flags</text>
      {[['New checkout', 1, 1], ['Faster search', 0.6, 1], ['Price test', 0.35, 1], ['Dark mode', 0, 0], ['Old cart', 0, 0]].map(([label, part, on], i) => {
        const y = 150 + i * 88;
        return (
          <g key={label}>
            <path d={`M44 ${y}H816`} stroke={EDGE} strokeWidth="2" />
            <text x="44" y={y + 53} fontSize="26" letterSpacing="-0.4" fill={on ? INK : '#a5a5a5'}>{label}</text>
            {Array.from({ length: 20 }, (_, k) => <circle key={k} cx={320 + k * 19} cy={y + 44} r="6" fill={k < 20 * Number(part) ? INK : EDGE} />)}
            <rect x="742" y={y + 23} width="74" height="42" rx="21" fill={on ? HOT : EDGE} />
            <circle cx={on ? 795 : 763} cy={y + 44} r="15" fill={on ? BLACK : MUTE} />
          </g>
        );
      })}
    </Frame>
  </>
);

const Stream = () => (
  <>
    <rect width="1160" height="800" fill={DARK} />
    <rect x="70" y="110" width="760" height="428" rx="18" fill={PANEL} />
    <clipPath id="folio-stream"><rect x="70" y="110" width="760" height="428" rx="18" /></clipPath>
    <g clipPath="url(#folio-stream)">
      <circle cx="610" cy="280" r="120" fill={HOT} />
      <path d="M40 560 260 330 400 470 520 380 860 600Z" fill="#383838" />
      <path d="M40 560 180 450 330 560Z" fill="#4a4a4a" />
    </g>
    <circle cx="450" cy="324" r="58" fill={INK} />
    <path d="M432 294v60l50-30Z" fill={BLACK} />
    {Array.from({ length: 16 }, (_, i) => (
      <rect key={i} x={70 + i * 64} y="580" width="56" height="90" rx="8" fill={i < 7 ? HOT : i < 11 ? '#5a5a5a' : RAISED} />
    ))}
    <path d="M522 560v130" stroke={INK} strokeWidth="5" strokeLinecap="round" />
    <g transform="translate(740 190)">
      <rect width="350" height="300" rx="18" fill={INK} style={shadow} />
      <text x="28" y="54" fontSize="25" fontWeight="500" fill={BLACK}>Streams found</text>
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(28 ${84 + i * 66})`}>
          <rect width="294" height="54" rx="10" fill={i ? CREAM : HOT} />
          <path d="M20 16v22l18-11Z" fill={BLACK} />
          <text x="54" y="35" fontSize="21" fill={BLACK}>{['master.m3u8', 'video.m3u8', 'audio.m3u8'][i]}</text>
        </g>
      ))}
    </g>
  </>
);

const Replay = () => (
  <>
    <rect width="1160" height="800" fill={PEACH} />
    <Frame x={120} y={96} w={920} h={480} light>
      <rect x="36" y="86" width="400" height="230" rx="12" fill={CREAM} />
      <circle cx="236" cy="201" r="62" fill={SAND} />
      {[100, 134, 168].map((y, i) => <rect key={y} x="476" y={y} width={[330, 290, 180][i]} height="18" rx="9" fill={i ? SAND : BLACK} />)}
      <rect x="476" y="232" width="170" height="56" rx="28" fill={BLACK} />
      {[0, 1, 2].map((i) => <rect key={i} x={36 + i * 290} y="348" width="268" height="100" rx="12" fill={CREAM} />)}
      <path d="M150 400C240 330 190 220 300 190S430 380 520 390 640 330 572 266" fill="none" stroke={HOT} strokeWidth="4" strokeDasharray="4 12" strokeLinecap="round" />
      {[[150, 400], [300, 190], [520, 390]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="13" fill={HOT} opacity="0.9" />)}
      <circle cx="572" cy="262" r="40" fill="none" stroke={HOT} strokeWidth="4" className="folio-ping" />
      <path d="M572 262l12 50 14-20 24-3Z" fill={BLACK} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
    </Frame>
    <rect x="120" y="606" width="920" height="92" rx="18" fill={BLACK} />
    <path d="M154 632v40l32-20Z" fill={INK} />
    <path d="M220 652H1000" stroke={EDGE} strokeWidth="6" strokeLinecap="round" />
    <path d="M220 652H690" stroke={HOT} strokeWidth="6" strokeLinecap="round" />
    {[262, 330, 352, 418, 520, 548, 634, 742, 810, 834, 930].map((x) => <path key={x} d={`M${x} 632v-10`} stroke={MUTE} strokeWidth="4" strokeLinecap="round" />)}
    <circle cx="690" cy="652" r="14" fill={INK} />
  </>
);

const SCENES: Record<SceneKind, () => ReactNode> = {
  anomaly: Anomaly,
  dashboard: Dashboard,
  onboarding: Onboarding,
  cache: Cache,
  mint: Mint,
  flags: Flags,
  stream: Stream,
  replay: Replay,
};

export const Scene = ({ kind }: { kind: SceneKind }) => {
  const Draw = SCENES[kind];
  return (
    <svg viewBox="0 0 1160 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 h-full w-full">
      <Draw />
    </svg>
  );
};
