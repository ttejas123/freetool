import React from 'react';

/**
 * FREETOOL wordmark: thin geometric capitals with wide spacing.
 * Drawn as strokes so it stays crisp at any size and follows `currentColor`.
 * Brand rule: full wordmark at 180px wide or more; use <FMark /> below that.
 */
export const Wordmark = ({ className = '', title = 'FreeTool' }: { className?: string; title?: string }) => (
  <svg
    viewBox="-4 -4 932 108"
    className={className}
    role="img"
    aria-label={title}
    fill="none"
    stroke="currentColor"
    strokeWidth={5}
    strokeLinecap="butt"
    strokeLinejoin="miter"
  >
    {/* F */}
    <path d="M2.5 100V2.5H62M2.5 50H54" />
    {/* R */}
    <path d="M112.5 100V2.5H146a24.5 24.5 0 0 1 0 49H112.5M140 51.5L176 100" />
    {/* E */}
    <path d="M292 2.5H232.5V97.5H292M232.5 50H284" />
    {/* E */}
    <path d="M402 2.5H342.5V97.5H402M342.5 50H394" />
    {/* T */}
    <path d="M442 2.5H522M482 2.5V100" />
    {/* O */}
    <circle cx="620" cy="50" r="47.5" />
    {/* O */}
    <circle cx="766" cy="50" r="47.5" />
    {/* L */}
    <path d="M862.5 0V97.5H924" />
  </svg>
);

/** The F mark on an Ink tile, for small sizes (16px and up). */
export const FMark = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 64 64" className={className} role="img" aria-label="FreeTool">
    <rect width="64" height="64" rx="12" fill="#101113" />
    <path d="M23 48V16H43M23 31.5H40" fill="none" stroke="#F6F6F2" strokeWidth="3.5" />
  </svg>
);
