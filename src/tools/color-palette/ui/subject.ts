/*
 * Finds the main subject of a picture with the Background Remover's AI (U²-Netp, 4.6 MB, run in
 * this browser; the model is downloaded once and cached, the picture never leaves the device).
 * Used for "colours from the subject / background" and for recolouring only the subject.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AiClient, CancelledError } from '../../remove-background/worker/client';
import type { FocusMask } from '../engine/extract';

/** Longest side the AI sees; the mask is scaled to the picture afterwards. */
const AI_SIDE = 1024;

let shared: AiClient | null = null;
let users = 0;
/** One AI worker for the whole page, shared by the Image and Recolour tabs, one job at a time. */
let queue: Promise<unknown> = Promise.resolve();

export interface SubjectStatus {
  state: 'working' | 'ready' | 'error';
  /** 0–1 while downloading the model. */
  progress: number;
  note: string;
}

const rasterOf = (bmp: ImageBitmap) => {
  const k = Math.min(1, AI_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
};

/** Subject masks by picture id, found on request. */
export const useSubjects = () => {
  const [masks, setMasks] = useState<Record<string, FocusMask>>({});
  const [status, setStatus] = useState<Record<string, SubjectStatus>>({});
  const asked = useRef(new Set<string>());

  useEffect(() => {
    users++;
    return () => {
      users--;
      if (!users) {
        shared?.dispose();
        shared = null;
      }
    };
  }, []);

  const find = useCallback((id: string, bmp: ImageBitmap) => {
    if (asked.current.has(id)) return;
    asked.current.add(id);
    const set = (s: SubjectStatus) => setStatus((m) => ({ ...m, [id]: s }));
    set({ state: 'working', progress: 0, note: 'Getting ready…' });
    queue = queue.then(async () => {
      try {
        shared ??= new AiClient();
        shared.setImage(rasterOf(bmp));
        const r = await shared.run({ kind: 'auto', family: 'general', quality: 'fast' }, 'auto', (p) => {
          if (p.stage === 'download')
            set({ state: 'working', progress: p.total ? p.loaded / p.total : 0, note: p.fromCache ? 'Loading the subject finder…' : `Downloading the subject finder (${(p.total / 1e6 || 4.6).toFixed(1)} MB, once)…` });
          else set({ state: 'working', progress: 1, note: 'Finding the subject…' });
        });
        setMasks((m) => ({ ...m, [id]: { data: r.mask, width: r.width, height: r.height } }));
        let fg = 0;
        for (let i = 0; i < r.mask.length; i++) if (r.mask[i] >= 128) fg++;
        const share = fg / r.mask.length;
        set({
          state: 'ready',
          progress: 1,
          note: share < 0.01 ? 'No clear subject was found.' : share > 0.97 ? 'The subject fills almost the whole picture.' : `Subject found: ${Math.round(share * 100)}% of the picture.`,
        });
      } catch (e) {
        asked.current.delete(id);
        if (e instanceof CancelledError) return;
        set({ state: 'error', progress: 0, note: e instanceof Error ? e.message : 'The subject could not be found.' });
      }
    });
  }, []);

  const forget = useCallback((id: string) => {
    asked.current.delete(id);
    setMasks((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)));
    setStatus((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)));
  }, []);

  return { masks, status, find, forget };
};
export type Subjects = ReturnType<typeof useSubjects>;
