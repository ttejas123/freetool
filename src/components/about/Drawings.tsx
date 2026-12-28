import { Ink } from '@/components/roadmap/Drawing';

/* Ink drawings for /about, in the same hand as the roadmap's. */

type Props = { className?: string };
const at = (i: number) => ({ '--i': i }) as React.CSSProperties;
const paper = 'fill-white dark:fill-[#050505]';

/**
 * One unbroken line across the whole window, drawn on a 1440 × 260 sheet. It draws itself on load.
 * On phones the whole sheet shows at the window's width (height follows), with a heavier stroke so it
 * still reads small; `className` sizes it from md up.
 */
export const LongLine = ({ d, className = '' }: Props & { d: string }) => (
  <div className={className}>
    <svg
      viewBox="0 0 1440 260"
      preserveAspectRatio="xMaxYMid slice"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      className="one-line block w-full h-auto md:h-full"
      aria-hidden="true"
    >
      <path pathLength={1} d={d} />
    </svg>
  </div>
);

/** A page, a picture, braces, a clock, a chart and, for "made with care", a heart. */
export const OneLine = ({ className }: Props) => (
  <LongLine
    className={className}
    d="M0 220H110V56H196L228 88V220H300V92H478V220H300L360 142L398 188L428 154L478 220H590C562 220 572 192 572 170C572 150 566 140 548 140C566 140 572 130 572 110C572 88 562 60 590 60H650C678 60 668 88 668 110C668 130 674 140 692 140C674 140 668 150 668 170C668 192 678 220 650 220H830A80 80 0 1 1 830.1 220V140L874 116L830 140V220H970V172H1006V220H1022V126H1058V220H1074V72H1110V220H1266C1190 168 1180 92 1222 84C1248 80 1266 104 1266 120C1266 104 1284 80 1310 84C1352 92 1342 168 1266 220H1440"
  />
);

/** One square per tool, each opening it. The square under the pointer (`active`) is filled in. */
export const Growing = ({
  tools,
  active,
  onActive,
  className,
}: Props & { tools: { id: string; name: string; path: string }[]; active: number; onActive: (i: number) => void }) => {
  const count = tools.length;
  const cols = Math.ceil(Math.sqrt(count * 1.3));
  const rows = Math.ceil(count / cols);
  const step = Math.min(640 / cols, 480 / rows);
  const left = 400 - (step * cols) / 2;
  const top = 300 - (step * rows) / 2;
  return (
    <Ink className={className}>
      {tools.map((t, i) => (
        // out of the tab order: the "See them all" link beside the drawing is the keyboard route
        <a key={t.id} href={`/${t.path}/`} tabIndex={-1} onMouseEnter={() => onActive(i)}>
          <rect
            style={at(i * 0.45)}
            x={left + (i % cols) * step + step * 0.13}
            y={top + Math.floor(i / cols) * step + step * 0.13}
            width={step * 0.74}
            height={step * 0.74}
            className={i === active ? 'fill-current' : 'fill-transparent'}
          />
        </a>
      ))}
    </Ink>
  );
};

/** A page that stays inside the browser window. */
export const Inside = ({ className }: Props) => (
  <Ink className={className}>
    <rect x="110" y="90" width="580" height="420" rx="14" />
    <path d="M110 142H690" />
    {[138, 160, 182].map((x) => (
      <ellipse key={x} cx={x} cy="116" rx="6" ry="6" />
    ))}
    <rect style={at(4)} x="310" y="186" width="180" height="250" className={paper} />
    <path style={at(8)} d="M336 226H464M336 252H464M336 278H440M336 304H464M336 330H420" />
  </Ink>
);

/** A door left open. */
export const Door = ({ className }: Props) => (
  <Ink className={className}>
    <path d="M110 500H690" />
    <path d="M300 500V90H520V500" />
    <path style={at(5)} d="M300 90L190 130V540L300 500Z" className={paper} />
    <ellipse style={at(9)} cx="212" cy="336" rx="5" ry="8" className="fill-current" />
    <path style={at(8)} d="M300 500L390 550H640L520 500" />
  </Ink>
);

/** A tangle that comes out as one straight line. */
export const Untangled = ({ className }: Props) => (
  <Ink className={className}>
    <path
      strokeWidth="2"
      d="M90 330C130 190 300 150 330 270C356 376 190 440 160 340C132 240 260 170 350 230C440 292 350 430 250 410C150 388 170 230 270 210C380 190 430 320 340 370C260 412 190 330 240 280C290 232 370 300 440 300H700"
    />
    <path style={at(14)} strokeWidth="2" d="M682 286L700 300L682 314" />
  </Ink>
);
