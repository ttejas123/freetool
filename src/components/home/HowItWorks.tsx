/*
 * How a tool works, as a line drawing in three steps: what goes in, what happens, what comes out. It draws
 * itself from left to right when it appears (.how in index.css); with reduced motion it is simply there.
 * Each step sits in its own third of a 480 × 120 sheet, around x = 80, 240 and 400.
 */

type Step = 0 | 1 | 2;
const START = [0, 0.7, 1.5]; // seconds at which each step begins
const wait = (step: Step, n = 0) => ({ animationDelay: `${START[step] + n * 0.12}s` });

/** One pen stroke; `n` is its turn within the step. */
const Ink = ({ d, step, n = 0, colour }: { d: string; step: Step; n?: number; colour?: string }) => (
  <path d={d} pathLength={1} className="how-ink" style={{ ...wait(step, n), stroke: colour }} />
);
/** A solid dot that pops in. */
const Dot = ({ x, y, r = 5, step, n = 0, colour = 'currentColor' }: { x: number; y: number; r?: number; step: Step; n?: number; colour?: string }) => (
  <circle cx={x} cy={y} r={r} className="how-dot" style={{ ...wait(step, n), fill: colour, stroke: 'none' }} />
);
const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0`;
const box = (x: number, y: number, w: number, h: number, r = 8) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}`;

/** The way from one step to the next. */
const Ways = ({ from = 134, to = 346, gap = 46 }: { from?: number; to?: number; gap?: number }) => (
  <>
    <Ink step={1} d={`M${from} 60H${240 - gap}m-7 -6l7 6l-7 6`} />
    <Ink step={2} d={`M${240 + gap} 60H${to}m-7 -6l7 6l-7 6`} />
  </>
);

const Page = ({ x, step, children }: { x: number; step: Step; children?: React.ReactNode }) => (
  <>
    <Ink step={step} d={`M${x - 30} 14h42l18 18v74h-60zM${x + 12} 14v18h18`} />
    {children}
  </>
);
const Braces = ({ x, step, w = 34 }: { x: number; step: Step; w?: number }) => (
  <>
    <Ink step={step} d={`M${x - w + 12} 14q-10 0 -10 10v26q0 10 -10 10q10 0 10 10v26q0 10 10 10`} />
    <Ink step={step} d={`M${x + w - 12} 14q10 0 10 10v26q0 10 10 10q-10 0 -10 10v26q0 10 -10 10`} />
  </>
);

type How = { words: [string, string, string]; art: React.ReactElement };

const HOW: Partial<Record<string, How>> = {
  'color-palette': {
    words: ['Pick a colour', 'It is mixed', 'Copy a shade'],
    art: (
      <>
        <Ink step={0} d="M80 14C102 44 112 58 112 74a32 32 0 0 1 -64 0C48 58 58 44 80 14z" />
        <Dot step={0} n={4} x={80} y={76} r={13} colour="#5b2be0" />
        <Ways to={330} gap={44} />
        <Ink step={1} n={2} d={ring(226, 60, 24)} />
        <Ink step={1} n={3} d={ring(254, 60, 24)} />
        {['#d6caf7', '#9f82ed', '#683be2', '#421ab2', '#28106b'].map((c, i) => (
          <g key={c}>
            <Dot step={2} n={i + 3} x={352 + i * 26} y={60} r={17} colour={c} />
            <Ink step={2} n={i + 2} d={ring(352 + i * 26, 60, 18)} />
          </g>
        ))}
      </>
    ),
  },
  'pipeline-builder': {
    words: ['Type your text', 'Each step runs', 'Get it clean'],
    art: (
      <>
        <Ink step={0} d="M28 42q8 -16 16 0t16 0t16 0t16 0t16 0t16 0" />
        <Ink step={0} n={2} d="M28 78q8 -16 16 0t16 0t16 0t16 0" />
        <Ink step={1} d="M134 60H172M200 60H226M254 60H280" />
        {[186, 240, 294].map((x, i) => (
          <g key={x}>
            <Ink step={1} n={i + 1} d={box(x - 14, 34, 28, 52)} />
            <Dot step={1} n={i + 3} x={x} y={60} colour="#ff5a36" />
          </g>
        ))}
        <Ink step={2} d="M308 60H346m-7 -6l7 6l-7 6" />
        <Ink step={2} n={2} d="M364 50H452" />
        <Ink step={2} n={3} d="M364 70H424" />
      </>
    ),
  },
  'json-formatter': {
    words: ['Paste messy JSON', 'It adds the lines', 'Read it easily'],
    art: (
      <>
        <Ink step={0} d="M26 60q5 -22 10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0t10 0" />
        <Ways to={340} gap={44} />
        <Ink step={1} n={2} d="M208 36H272" />
        <Ink step={1} n={3} d="M208 60H250" />
        <Ink step={1} n={4} d="M208 84H262" />
        <Braces step={2} x={404} w={52} />
        {[34, 25, 40].map((w, i) => (
          <g key={w}>
            <Ink step={2} n={i + 3} d={`M380 ${38 + i * 22}h14`} />
            <Ink step={2} n={i + 4} d={`M400 ${38 + i * 22}h${w - 6}`} colour="#5b2be0" />
          </g>
        ))}
      </>
    ),
  },
  'json-viewer': {
    words: ['Paste your JSON', 'It opens up', 'Walk the tree'],
    art: (
      <>
        <Braces step={0} x={80} />
        {[66, 80, 94].map((x, i) => <Dot key={x} step={0} n={i + 3} x={x} y={60} r={3.5} />)}
        <Ways to={338} gap={44} />
        <Ink step={1} n={2} d={ring(236, 56, 24)} />
        <Ink step={1} n={4} d="M253 73L272 92" />
        <Dot step={2} x={356} y={60} r={8} />
        {[16, 45, 75, 104].map((y, i) => (
          <g key={y}>
            <Ink step={2} n={i + 1} d={`M364 60C400 60 392 ${y} 428 ${y}`} />
            <Dot step={2} n={i + 4} x={434} y={y} r={5} colour={i === 1 ? '#5b2be0' : undefined} />
          </g>
        ))}
      </>
    ),
  },
  'qr-generator': {
    words: ['Type a link', 'It turns to dots', 'Scan the code'],
    art: (
      <>
        <Ink step={0} d={box(26, 42, 104, 36, 18)} />
        <Ink step={0} n={3} d="M44 60H104" />
        <Ways to={344} gap={40} />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Dot key={i} step={1} n={i / 2 + 1} x={220 + (i % 3) * 20} y={40 + Math.floor(i / 3) * 20} r={i % 2 ? 3 : 6} />)}
        {[[362, 18], [418, 18], [362, 74]].map(([x, y], i) => (
          <g key={i}>
            <Ink step={2} n={i + 1} d={box(x, y, 28, 28, 4)} />
            <Dot step={2} n={i + 3} x={x + 14} y={y + 14} r={6} />
          </g>
        ))}
        {[[424, 80], [440, 96], [424, 96], [440, 80], [404, 60], [440, 60]].map(([x, y], i) => <Dot key={i} step={2} n={i / 2 + 4} x={x} y={y} r={4} />)}
      </>
    ),
  },
};

/** Any other tool: a page goes in, the tool turns, a finished page comes out. */
const ANY: How = {
  words: ['Add yours', 'The tool works', 'Take the result'],
  art: (
    <>
      <Page step={0} x={80}>
        {[48, 64, 80].map((y, i) => <Ink key={y} step={0} n={i + 2} d={`M62 ${y}h${36 - i * 8}`} />)}
      </Page>
      <Ways to={356} />
      <Ink step={1} n={2} d={ring(240, 60, 32)} />
      <Ink step={1} n={4} d="M240 38V60L256 70" />
      <Page step={2} x={400}>
        <Ink step={2} n={4} d="M384 66l11 11l22 -24" colour="#5b2be0" />
      </Page>
    </>
  ),
};

export const HowItWorks = ({ id }: { id: string }) => {
  const { words, art } = HOW[id] ?? ANY;
  return (
    <div className="how flex h-full w-full max-w-[560px] flex-col justify-center gap-3 px-3 text-ft-ink md:gap-4">
      <svg viewBox="0 0 480 120" className="w-full overflow-visible" fill="none" stroke="currentColor" strokeWidth="1.75">
        {art}
      </svg>
      <ol className="grid grid-cols-3 gap-2 text-center text-[13px] leading-tight md:text-[15px]">
        {words.map((w, i) => (
          <li key={w} className="how-word" style={wait(i as Step)}>{w}</li>
        ))}
      </ol>
    </div>
  );
};
