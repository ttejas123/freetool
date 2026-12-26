'use client';

import { useInView } from '@/hooks/useInView';

/*
 * One ink drawing per coming tool, on the plain page (no tile, no colour). The lines draw themselves
 * once when they scroll into view (.ink-drawing in index.css); a new tool needs a drawing here.
 */

const paper = 'fill-white dark:fill-[#050505]';

/** Lines of a fixed page loosen, cross over and settle on a page you can type on. */
const PdfToWord = () => {
  const ends = [668, 640, 676, 622, 660, 676, 604, 668, 646, 676, 580];
  return (
    <>
      <rect x="110" y="70" width="230" height="318" className={paper} />
      <rect x="462" y="212" width="238" height="318" rx="3" className={paper} />
      {ends.map((x, i) => (
        <path key={i} style={{ '--i': i } as React.CSSProperties} d={`M138 ${112 + i * 23}H318C420 ${112 + i * 23} 390 ${254 + i * 23} 486 ${254 + i * 23}H${x}`} />
      ))}
      <path d="M592 472v24" strokeWidth="4" className="ink-caret" />
    </>
  );
};

/** Coins, stack by stack. */
const Wealth = () => (
  <>
    <path d="M70 500H730" />
    {[3, 6, 5, 10, 15, 22].map((n, s) =>
      Array.from({ length: n }, (_, i) => (
        <ellipse key={`${s}-${i}`} style={{ '--i': s * 2 + i * 0.6 } as React.CSSProperties} cx={138 + s * 105} cy={484 - i * 17} rx="45" ry="14" className={paper} />
      )),
    )}
  </>
);

/** A page cut in two, the lower half signed. */
const PdfToolkit = () => (
  <>
    <path d="M250 70H550V262L250 300Z" className={paper} />
    <path d="M286 118H512M286 150H512M286 182H452" />
    <path d="M272 338L572 300V530H272Z" className={paper} />
    <path d="M312 486H532" strokeDasharray="none" />
    <path
      style={{ '--i': 8 } as React.CSSProperties}
      strokeWidth="3"
      d="M322 462C346 398 372 372 376 392C380 416 340 476 352 478C368 480 386 424 398 426C408 428 388 468 400 468C414 468 420 430 432 432C442 434 426 466 438 466C454 466 456 428 470 432C480 436 470 462 486 460C500 458 512 446 530 434"
    />
  </>
);

/** The same frame, smaller and smaller. */
const Video = () => (
  <>
    {Array.from({ length: 9 }, (_, i) => {
      const w = 540 * 0.82 ** i;
      const h = w * 0.62;
      return <rect key={i} style={{ '--i': i } as React.CSSProperties} x={130 + (540 - w) * 0.86} y={120 + (335 - h) * 0.82} width={w} height={h} rx={10 * 0.82 ** i} className={paper} />;
    })}
    <path style={{ '--i': 10 } as React.CSSProperties} d="M562 376L590 393L562 410Z" className="fill-current" />
  </>
);

/** A long bill, torn at the end, with the total underlined. */
const Invoice = () => (
  <>
    <path d={`M270 60H530V520${Array.from({ length: 13 }, (_, i) => `L${520 - i * 20} ${i % 2 ? 520 : 534}`).join('')}L270 520Z`} className={paper} />
    <path d="M306 112H398" strokeWidth="5" />
    {[178, 214, 250, 286, 322].map((y, i) => (
      <path key={y} style={{ '--i': 2 + i } as React.CSSProperties} d={`M306 ${y}H${[424, 396, 440, 384, 412][i]}M462 ${y}H494`} />
    ))}
    <path d="M306 372H494" />
    <path style={{ '--i': 9 } as React.CSSProperties} strokeWidth="5" d="M306 420H352M438 420H494" />
    <path style={{ '--i': 11 } as React.CSSProperties} strokeWidth="2.5" d="M430 446C450 440 470 452 498 442" />
  </>
);

const DRAWINGS: Record<string, () => React.ReactElement> = {
  'pdf-to-word': PdfToWord,
  'crypto-portfolio': Wealth,
  'pdf-toolkit': PdfToolkit,
  'video-trimmer': Video,
  'invoice-maker': Invoice,
};

/** The frame every ink drawing shares; also used on /about. */
export const Ink = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => {
  const ref = useInView({ threshold: 0.25 });
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} className={`ink-drawing ${className}`} aria-hidden="true">
      <svg viewBox="60 40 680 520" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-full h-full">
        {children}
      </svg>
    </div>
  );
};

export const Drawing = ({ id, className }: { id: string; className?: string }) => {
  const Art = DRAWINGS[id];
  return Art ? (
    <Ink className={className}>
      <Art />
    </Ink>
  ) : null;
};
