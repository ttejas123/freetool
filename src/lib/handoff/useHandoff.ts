'use client';
/* Picks up a hand-off for this tool once, when it opens (see ./client). */
import { useEffect, useRef } from 'react';
import { receiveHandoff, type Handoff, type HandoffTarget } from './client';

export const useHandoff = (to: HandoffTarget, onReceive: (h: Handoff) => void) => {
  const cb = useRef(onReceive);
  useEffect(() => {
    cb.current = onReceive;
  });
  useEffect(() => {
    let live = true;
    void receiveHandoff(to).then((h) => {
      if (live && h) cb.current(h);
    });
    return () => {
      live = false;
    };
  }, [to]);
};
