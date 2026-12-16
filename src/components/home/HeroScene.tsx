/*
 * Hero centrepiece: a surreal arch portal on a lavender plaza, an orange ribbon sweeping
 * behind it, and a sunset hill with one tree seen through the doorway.
 * Pure SVG in the site palette; the sun's slow drift is the only motion (off under reduced motion).
 */
export const HeroScene = ({ className = '' }: { className?: string }) => (
  <div className={`${className} group bg-ft-lavender`} aria-hidden="true">
    <svg viewBox="0 0 600 460" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 w-full h-full">
      <defs>
        <linearGradient id="hs-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e6dff8" />
          <stop offset="1" stopColor="#f3f1f8" />
        </linearGradient>
        <linearGradient id="hs-wall" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a777b0" />
          <stop offset="1" stopColor="#6e4784" />
        </linearGradient>
        <linearGradient id="hs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c8b6f9" />
          <stop offset="0.65" stopColor="#f3c3d6" />
          <stop offset="1" stopColor="#ffd2b8" />
        </linearGradient>
        <linearGradient id="hs-hill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9845f" />
          <stop offset="1" stopColor="#b9524a" />
        </linearGradient>
        <linearGradient id="hs-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b98bb5" />
          <stop offset="1" stopColor="#8f6299" />
        </linearGradient>
        <radialGradient id="hs-glow">
          <stop offset="0" stopColor="#fff3e6" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff3e6" stopOpacity="0" />
        </radialGradient>
        <clipPath id="hs-door">
          <path d="M200 420 V255 A100 100 0 0 1 400 255 V420 Z" />
        </clipPath>
      </defs>

      <rect width="600" height="460" fill="url(#hs-bg)" />

      {/* ribbon sweeping behind the arch */}
      <path
        d="M-60 430 C60 330 120 150 250 120 S470 160 520 70 S600 -10 660 -40"
        fill="none"
        stroke="#ff5a36"
        strokeWidth="58"
        strokeOpacity="0.92"
      />

      {/* plaza floor */}
      <path d="M0 400 H600 V460 H0 Z" fill="url(#hs-floor)" />

      {/* arch: outer wall, then a thin inner rim */}
      <path d="M150 460 V250 A150 150 0 0 1 450 250 V460 Z" fill="url(#hs-wall)" />
      <path d="M192 420 V255 A108 108 0 0 1 408 255 V420 Z" fill="#5a3a70" opacity="0.55" />

      {/* view through the doorway */}
      <g clipPath="url(#hs-door)">
        <rect x="200" y="150" width="200" height="280" fill="url(#hs-sky)" />
        <g className="motion-safe:animate-[hs-sun_9s_ease-in-out_infinite]">
          <circle cx="300" cy="300" r="70" fill="url(#hs-glow)" />
          <circle cx="300" cy="300" r="30" fill="#ff8a5c" />
        </g>
        <path d="M190 360 Q290 300 410 350 V430 H190 Z" fill="url(#hs-hill)" />
        {/* tree */}
        <path d="M300 340 V315" stroke="#5a2a30" strokeWidth="3" strokeLinecap="round" />
        <g fill="#8a2f4f">
          <circle cx="300" cy="306" r="13" />
          <circle cx="289" cy="312" r="9" />
          <circle cx="311" cy="312" r="9" />
          <circle cx="300" cy="295" r="9" />
        </g>
      </g>

      {/* pool on the plaza */}
      <ellipse cx="300" cy="432" rx="120" ry="16" fill="#e6dff8" />
      <ellipse cx="300" cy="433" rx="110" ry="12" fill="#8ec6c9" />
      <ellipse cx="300" cy="431" rx="70" ry="4" fill="#d4f1ef" opacity="0.7" />

      {/* light shafts falling across the floor */}
      <g fill="#fff" opacity="0.14">
        <path d="M20 460 L120 400 H160 L70 460 Z" />
        <path d="M470 460 L540 400 H580 L520 460 Z" />
      </g>
    </svg>
  </div>
);
