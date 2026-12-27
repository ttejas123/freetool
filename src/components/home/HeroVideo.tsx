'use client';

import { useEffect, useRef } from 'react';

const SRC = '/video/hero-1.mp4';

/*
 * Hero centrepiece: the looping, muted hero video (public/video/hero-1.mp4, 1600 × 1000).
 * The tile is laid out at the video's own 16:10 shape (see HeroCollage), so the video simply
 * fills it. Decorative, so hidden from screen readers; stays on its first frame under
 * prefers-reduced-motion.
 */
export const HeroVideo = ({ className = '' }: { className?: string }) => {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      if (motion.matches) video.pause();
      else void video.play().catch(() => undefined);
    };
    sync();
    motion.addEventListener('change', sync);
    return () => motion.removeEventListener('change', sync);
  }, []);

  return (
    <div className={`${className} bg-ft-lavender`} aria-hidden="true">
      <video
        ref={ref}
        className="absolute inset-0 w-full h-full object-cover"
        src={SRC}
        muted
        loop
        playsInline
        preload="auto"
        disablePictureInPicture
        tabIndex={-1}
      />
    </div>
  );
};
