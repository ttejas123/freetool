/**
 * Decorative 3D-style artwork for the "Build with us" hero card:
 * stacked glass slabs and a sphere, lit in the site's brand blue.
 * Pure SVG, so it stays sharp and needs no image download.
 */
export const HeroArtwork = () => (
  <svg
    viewBox="0 0 600 260"
    preserveAspectRatio="xMidYMid slice"
    className="absolute inset-0 w-full h-full"
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="ha-bg" cx="55%" cy="45%" r="75%">
        <stop offset="0%" stopColor="#14306b" />
        <stop offset="55%" stopColor="#081633" />
        <stop offset="100%" stopColor="#030712" />
      </radialGradient>
      <linearGradient id="ha-glass" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#93c5fd" stopOpacity="0.95" />
        <stop offset="35%" stopColor="#3b82f6" stopOpacity="0.85" />
        <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0.9" />
      </linearGradient>
      <linearGradient id="ha-dark" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#334155" />
        <stop offset="45%" stopColor="#0f172a" />
        <stop offset="100%" stopColor="#020617" />
      </linearGradient>
      <linearGradient id="ha-edge" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
        <stop offset="30%" stopColor="#ffffff" stopOpacity="0.7" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
      <radialGradient id="ha-sphere" cx="35%" cy="30%" r="75%">
        <stop offset="0%" stopColor="#dbeafe" />
        <stop offset="25%" stopColor="#60a5fa" />
        <stop offset="65%" stopColor="#2563eb" />
        <stop offset="100%" stopColor="#172554" />
      </radialGradient>
      <radialGradient id="ha-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
      </radialGradient>
      <filter id="ha-blur" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="14" />
      </filter>
    </defs>

    <rect width="600" height="260" fill="url(#ha-bg)" />

    {/* Floor glow / reflection */}
    <ellipse cx="320" cy="240" rx="240" ry="26" fill="url(#ha-glow)" filter="url(#ha-blur)" />

    <g transform="translate(0 6) skewY(-7)">
      {/* Back slab */}
      <rect x="70" y="58" width="300" height="104" rx="16" fill="url(#ha-glass)" opacity="0.8" />
      <rect x="70" y="58" width="300" height="104" rx="16" fill="none" stroke="#bfdbfe" strokeOpacity="0.5" strokeWidth="2" />
      <rect x="86" y="62" width="240" height="2" fill="url(#ha-edge)" />

      {/* Middle slab: dark glass */}
      <rect x="130" y="98" width="300" height="104" rx="16" fill="url(#ha-dark)" />
      <rect x="130" y="98" width="300" height="104" rx="16" fill="none" stroke="#94a3b8" strokeOpacity="0.45" strokeWidth="2" />
      <rect x="146" y="102" width="250" height="2" fill="url(#ha-edge)" />

      {/* Front slab */}
      <rect x="180" y="138" width="300" height="104" rx="16" fill="url(#ha-glass)" opacity="0.92" />
      <rect x="180" y="138" width="300" height="104" rx="16" fill="none" stroke="#dbeafe" strokeOpacity="0.6" strokeWidth="2" />
      <rect x="196" y="142" width="260" height="2" fill="url(#ha-edge)" />
    </g>

    {/* Sphere */}
    <circle cx="470" cy="150" r="58" fill="url(#ha-sphere)" />
    <ellipse cx="452" cy="126" rx="20" ry="12" fill="#ffffff" opacity="0.35" />
  </svg>
);
