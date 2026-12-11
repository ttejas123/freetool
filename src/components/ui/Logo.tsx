/** FreeTool wordmark: a gliding bird above letter-spaced "FREETOOL". */
export const BirdMark = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 48 18" className={className} fill="currentColor" aria-hidden="true">
    <path d="M1 11.5C8 5.5 15.5 5.5 21.5 10.2 27.5 4.2 36 1 47 .6 37.5 3.4 31 7.4 27 12.2l3.6 1.9-5.3-.1c-1.6 1.3-3.6 1.4-5.2.2C15 9.6 8.6 9 1 11.5Z" />
  </svg>
);

export const Logo = ({ className = '' }: { className?: string }) => (
  <a href="/" className={`flex flex-col items-center gap-1 text-gray-900 dark:text-white ${className}`} aria-label="FreeTool home">
    <BirdMark className="w-12 h-auto" />
    <span className="text-[11px] font-medium tracking-[0.42em] pl-[0.42em] leading-none">FREETOOL</span>
  </a>
);
