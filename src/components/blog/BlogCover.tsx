import type { BlogPost } from '@/data/blogs';

/*
 * Cover art for blog posts: one idea per post, drawn in ink hairlines on a pastel tile.
 *   orbit  work circling close to you      (local-first tools)
 *   arch   doorways down to one lit door   (privacy)
 *   braces { } inside { } inside { }       (nested JSON)
 * It moves a little when the link around it (class "group") is hovered. The middle band holds the
 * drawing, so the same art can be cropped wide on the article page.
 */
export type CoverArt = 'orbit' | 'arch' | 'braces';

const TONE: Record<CoverArt, string> = { orbit: 'bg-ft-lavender', arch: 'bg-ft-lime', braces: 'bg-ft-pink' };

const move = 'transition-transform duration-[1200ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none';
const line = { fill: 'none', stroke: '#141414', strokeWidth: 1.25 } as const;

const Orbit = () => (
  <>
    {Array.from({ length: 11 }, (_, i) => (
      <circle key={i} cx="600" cy="375" r={104 + i * 54} {...line} opacity={0.85 - i * 0.065} />
    ))}
    <circle cx="600" cy="375" r="62" fill="#141414" />
    <g className={`${move} origin-[600px_375px] group-hover:rotate-[50deg]`}>
      <circle cx="787" cy="263" r="17" fill="#5b2be0" />
    </g>
    <g className={`${move} origin-[600px_375px] group-hover:-rotate-[35deg]`}>
      <circle cx="274" cy="375" r="9" fill="#141414" />
      <circle cx="905" cy="604" r="9" fill="#141414" />
    </g>
  </>
);

const arch = (w: number, top: number) => `M${600 - w} 760V${top + w}a${w} ${w} 0 0 1 ${w * 2} 0V760`;
const Arch = () => (
  <>
    {Array.from({ length: 9 }, (_, i) => (
      <path key={i} d={arch(118 + i * 52, 226 - i * 44)} {...line} opacity={0.9 - i * 0.085} />
    ))}
    <path d={arch(70, 270)} fill="#141414" />
    <g className={`${move} origin-[600px_430px] group-hover:scale-125`}>
      <circle cx="600" cy="400" r="19" fill="#d4fbb6" />
      <path d="M593 408h14l9 58h-32z" fill="#d4fbb6" />
    </g>
  </>
);

const brace = (x: number, h: number, w: number) =>
  `M${x + w} ${375 - h}q${-w * 0.55} 0 ${-w * 0.55} ${w * 0.55}V${375 - w * 0.45}q0 ${w * 0.45} ${-w * 0.45} ${w * 0.45}q${w * 0.45} 0 ${w * 0.45} ${w * 0.45}V${375 + h - w * 0.55}q0 ${w * 0.55} ${w * 0.55} ${w * 0.55}`;
const Braces = () => (
  <>
    {[
      { side: '', shift: 'group-hover:-translate-x-4' },
      { side: 'matrix(-1 0 0 1 1200 0)', shift: 'group-hover:translate-x-4' },
    ].map(({ side, shift }) => (
      <g key={shift} className={`${move} ${shift}`}>
        <g transform={side || undefined}>
          {Array.from({ length: 8 }, (_, i) => (
            <path key={i} d={brace(424 - i * 58, 100 + i * 34, 66)} {...line} strokeWidth={i ? 1.25 : 7} opacity={i ? 0.9 - i * 0.09 : 1} />
          ))}
        </g>
      </g>
    ))}
    <circle cx="536" cy="375" r="13" fill="#141414" />
    <circle cx="600" cy="375" r="13" fill="#ff5a36" />
    <circle cx="664" cy="375" r="13" fill="#141414" />
  </>
);

const ART: Record<CoverArt, () => React.ReactElement> = { orbit: Orbit, arch: Arch, braces: Braces };

/** The drawing on its tile. With children (text), the tile grows downwards and the drawing keeps the space above them. */
export const BlogCover = ({ post, className = '', children }: { post: Pick<BlogPost, 'cover'>; className?: string; children?: React.ReactNode }) => {
  const Art = ART[post.cover];
  return (
    <div className={`relative flex flex-col overflow-hidden rounded-[18px] ${TONE[post.cover]} ${className}`}>
      <div className={`relative flex-1 ${children ? '[mask-image:linear-gradient(to_bottom,black_78%,transparent)]' : ''}`}>
        <svg viewBox="0 0 1200 750" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 w-full h-full">
          <Art />
        </svg>
      </div>
      {children}
    </div>
  );
};
