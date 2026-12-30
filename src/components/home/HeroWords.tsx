/*
 * The hero line, one word at a time: each word turns to fine pixels, swaps, and sharpens into the next
 * (.hero-words in index.css). With reduced motion the three words simply sit side by side.
 */
const WORDS = ['Create.', 'Convert.', 'Optimize.'];
const PIXEL = 3; // block size, px (odd, so each block has a middle)

export const HeroWords = ({ className = '' }: { className?: string }) => (
  <p className={className}>
    <span className="sr-only">{WORDS.join(' ')}</span>
    <span className="hero-words" aria-hidden="true">
      {WORDS.map((w, i) => (
        <span key={w} style={{ '--i': i } as React.CSSProperties}>
          {w}
        </span>
      ))}
    </span>
    <svg className="absolute w-0 h-0" aria-hidden="true">
      {/* average the word, keep one dot per block, grow each dot to fill its block, then make it solid */}
      <filter id="hero-pixels" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation={PIXEL / 4} result="soft" />
        <feFlood x={(PIXEL - 1) / 2} y={(PIXEL - 1) / 2} width="1" height="1" result="dot" />
        <feOffset in="dot" x="0" y="0" width={PIXEL} height={PIXEL} />
        <feTile result="dots" />
        <feComposite in="soft" in2="dots" operator="in" />
        <feMorphology operator="dilate" radius={(PIXEL - 1) / 2} />
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 6 -1.5" />
      </filter>
    </svg>
  </p>
);
